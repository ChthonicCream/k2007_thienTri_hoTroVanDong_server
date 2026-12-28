'use strict';

const C = require('../utils/constants');
const { nowIso } = require('../utils/time');
const { newId, isValidCommandId } = require('../utils/id');
const auth = require('../utils/auth');
const semver = require('../utils/version');

const OTA_STATUS = {
  PENDING: 'PENDING',
  SENT: 'SENT',
  ACCEPTED: 'ACCEPTED',
  DOWNLOADING: 'DOWNLOADING',
  VERIFYING: 'VERIFYING',
  INSTALLING: 'INSTALLING',
  REBOOTING: 'REBOOTING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  TIMEOUT: 'TIMEOUT'
};

const TERMINAL = new Set([OTA_STATUS.SUCCESS, OTA_STATUS.FAILED, OTA_STATUS.TIMEOUT]);
const ACTIVE = new Set([OTA_STATUS.PENDING, OTA_STATUS.SENT, OTA_STATUS.ACCEPTED, OTA_STATUS.DOWNLOADING, OTA_STATUS.VERIFYING, OTA_STATUS.INSTALLING, OTA_STATUS.REBOOTING]);
// After these phases a device reboot + reconnect is expected to confirm the new firmware.
const REBOOT_PHASES = new Set([OTA_STATUS.INSTALLING, OTA_STATUS.REBOOTING, OTA_STATUS.SUCCESS]);

const DEFAULT_TIMEOUT_MS = parseInt(process.env.OTA_TIMEOUT_MS, 10) || 5 * 60 * 1000;

module.exports = function createOtaService(ctx) {
  const { logger, otaRepository, firmwareRepository, E } = ctx;
  const timers = new Map(); // otaId -> timeout timer

  function isDeviceBusy(deviceId) {
    const activeSession = ctx.sessionService.getActiveForDevice(deviceId);
    if (activeSession) return true;
    const live = ctx.deviceService.getLive(deviceId);
    const mode = live && live.currentState && (live.currentState.mode || live.currentState.state);
    if (mode === C.DEVICE_MODES.EXERCISE || mode === C.DEVICE_MODES.MANUAL) return true;
    const motors = live && live.currentState && live.currentState.motors;
    if (motors) {
      for (const k of Object.keys(motors)) {
        if (motors[k] && motors[k].running) return true;
      }
    }
    return false;
  }

  function cleanCommandId(raw) {
    if (raw === undefined || raw === null || raw === '') return null;
    return isValidCommandId(raw) ? raw : null;
  }

  function buildUrl(fw, baseUrl) {
    const rawRel = ctx.firmwareService.getDownloadUrl(fw);
    const rel = (auth.isApiAuthEnabled() || auth.isDeviceAuthEnabled())
      ? auth.signFirmwareUrl(rawRel, DEFAULT_TIMEOUT_MS + 60000)
      : rawRel;
    if (baseUrl) {
      const b = String(baseUrl).replace(/\/+$/, '');
      return `${b}${rel}`;
    }
    const host = `${process.env.PUBLIC_BASE_URL || 'http://localhost'}`.replace(/\/+$/, '');
    return `${host}${rel}`;
  }

  function emitStatus(ota) {
    ctx.emitWeb(E.WEB_OTA_STATUS, { ota });
  }

  function fail(ota, { code, message }, { recordEvent = true } = {}) {
    const up = otaRepository.update(ota.id, {
      status: OTA_STATUS.FAILED,
      error_code: code,
      error_message: message || code,
      completedAt: nowIso()
    });
    clearTimer(ota.id);
    ctx.deviceService.setLiveState(ota.device_id, { mode: C.DEVICE_MODES.READY, state: 'READY' }, { emit: false });
    if (recordEvent) {
      ctx.eventService.recordSystem(ota.device_id, 'OTA_FAILED', {
        otaId: ota.id,
        commandId: ota.command_id,
        errorCode: code,
        errorMessage: message || code
      });
    }
    ctx.emitWeb(E.WEB_OTA_FAILED, { ota: up, deviceId: ota.device_id });
    logger.warn(`OTA ${ota.id} FAILED device=${ota.device_id} code=${code} ${message || ''}`);
    return up;
  }

  function clearTimer(otaId) {
    const t = timers.get(otaId);
    if (t) {
      clearTimeout(t);
      timers.delete(otaId);
    }
  }

  function armTimeout(ota) {
    clearTimer(ota.id);
    timers.set(
      ota.id,
      setTimeout(() => {
        const cur = otaRepository.get(ota.id);
        if (!cur || !ACTIVE.has(cur.status)) return;
        if (cur.id === ota.id) fail(cur, { code: 'OTA_TIMEOUT', message: 'OTA did not complete within the allowed window' });
      }, DEFAULT_TIMEOUT_MS)
    );
  }

  function request(deviceId, { firmwareId, commandId, baseUrl } = {}) {
    if (!deviceId || typeof deviceId !== 'string') {
      return { ok: false, code: 400, error: 'DEVICE_NOT_FOUND', message: 'deviceId is required' };
    }
    const device = ctx.deviceService.getById(deviceId);
    if (!device) return { ok: false, code: 404, error: 'DEVICE_NOT_FOUND', message: 'Device not found' };
    if (!ctx.deviceService.isOnline(deviceId)) {
      return { ok: false, code: 409, error: 'DEVICE_OFFLINE', message: 'Device is offline' };
    }
    const fw = firmwareRepository.get(firmwareId);
    if (!fw) return { ok: false, code: 404, error: 'FIRMWARE_NOT_FOUND', message: 'Firmware not found' };
    if (!ctx.firmwareService.isCompatible(device, fw)) {
      return { ok: false, code: 409, error: 'FIRMWARE_INCOMPATIBLE', message: 'Firmware is not compatible with this device' };
    }
    if (isDeviceBusy(deviceId)) {
      return { ok: false, code: 409, error: 'DEVICE_BUSY', message: 'Device is busy (running exercise/manual). Stop it first.' };
    }
    if (otaRepository.getActiveForDevice(deviceId)) {
      return { ok: false, code: 409, error: 'OTA_IN_PROGRESS', message: 'An OTA is already in progress for this device' };
    }

    const otaId = newId('ota'); // -> ota_<uuid>
    const ota = otaRepository.insert({
      id: otaId,
      commandId: null,
      deviceId,
      firmwareId: fw.id,
      fromVersion: device.firmware_version || '',
      toVersion: fw.version
    });

    const command = cleanCommandId(commandId) || null;
    const payload = {
      type: 'ota:start',
      version: fw.version,
      url: buildUrl(fw, baseUrl),
      sha256: fw.sha256,
      size: fw.size,
      hardwareModel: fw.hardware_model || device.hardware_model || undefined,
      protocolVersion: fw.protocol_version || device.protocol_version || undefined
    };

    const r = ctx.commandService.send(deviceId, 'OTA_START', E.OTA_START, payload, { commandId: command });
    if (!r.sent) {
      fail(ota, { code: r.error === 'device_offline' ? 'DEVICE_OFFLINE' : 'OTA_SEND_FAILED', message: 'Command could not be sent to device' });
      return { ok: false, code: 409, error: r.error === 'device_offline' ? 'DEVICE_OFFLINE' : 'OTA_SEND_FAILED', message: 'OTA command could not be sent to device', ota: otaRepository.get(ota.id) };
    }

    const updated = otaRepository.update(ota.id, { command_id: r.command.id, status: OTA_STATUS.SENT });
    ctx.deviceService.setLiveState(deviceId, { mode: C.DEVICE_MODES.OTA, state: 'OTA', motors: {
      '1': { speed: 0, direction: 'STOP', running: false },
      '2': { speed: 0, direction: 'STOP', running: false }
    } });
    ctx.eventService.recordSystem(deviceId, 'OTA_REQUESTED', {
      otaId: ota.id,
      commandId: r.command.id,
      firmwareId: fw.id,
      toVersion: fw.version
    });
    armTimeout(updated);
    emitStatus(updated);
    logger.info(`OTA ${ota.id} requested device=${deviceId} ${updated.from_version || ''}->${fw.version}`);

    return {
      ok: true,
      ota: updated,
      commandId: r.command.id,
      payload: { event: E.OTA_START, ...payload }
    };
  }

  // command_ack / device_ack for the ota:start command
  function onCommandAck(deviceId, ack) {
    if (!ack || !ack.commandId) return null;
    const ota = otaRepository.getByCommandId(ack.commandId);
    if (!ota) return null;
    const mode = String(ack.status || 'ack').toLowerCase();
    if (mode === 'rejected' || mode === 'error' || mode === 'fail') {
      return fail(ota, { code: 'OTA_REJECTED', message: ack.message || 'Device rejected OTA' });
    }
    if (!ACTIVE.has(ota.status)) return ota;
    const up = otaRepository.update(ota.id, { status: OTA_STATUS.ACCEPTED });
    emitStatus(up);
    logger.info(`OTA ${ota.id} accepted device=${deviceId}`);
    return up;
  }

  function transition(ota, status) {
    if (!ota || TERMINAL.has(ota.status)) return ota;
    return otaRepository.update(ota.id, { status });
  }

  // ESP32 -> Backend OTA flow events
  function onEspEvent(deviceId, { type, data = {} }) {
    const active = otaRepository.getActiveForDevice(deviceId);
    if (!active) {
      logger.warn(`[ota] ${type} with no active OTA device=${deviceId}`);
      return null;
    }
    const p = data || {};
    switch (type) {
      case E.OTA_STARTED: {
        const up = transition(active, OTA_STATUS.ACCEPTED);
        emitStatus(up);
        ctx.eventService.recordSystem(deviceId, 'OTA_STARTED', { otaId: up.id, commandId: up.command_id });
        logger.info(`OTA ${up.id} started device=${deviceId}`);
        return up;
      }
      case E.OTA_PROGRESS: {
        let progress = 0;
        if (typeof p.progress === 'number') progress = Math.round(clamp(p.progress, 0, 100));
        else if (p.downloadedBytes && p.totalBytes) progress = Math.round((p.downloadedBytes / p.totalBytes) * 100);
        const up = otaRepository.update(active.id, { status: OTA_STATUS.DOWNLOADING, progress: clamp(progress, 0, 100) });
        ctx.emitWeb(E.WEB_OTA_STATUS, { ota: { ...up, downloadedBytes: p.downloadedBytes, totalBytes: p.totalBytes } });
        return up;
      }
      case E.OTA_VERIFYING: {
        const up = otaRepository.update(active.id, { status: OTA_STATUS.VERIFYING, progress: 100 });
        emitStatus(up);
        ctx.eventService.recordSystem(deviceId, 'OTA_VERIFYING', { otaId: up.id });
        return up;
      }
      case E.OTA_INSTALLING: {
        const up = otaRepository.update(active.id, { status: OTA_STATUS.INSTALLING, progress: 100 });
        emitStatus(up);
        ctx.eventService.recordSystem(deviceId, 'OTA_INSTALLING', { otaId: up.id });
        return up;
      }
      case E.OTA_REBOOTING: {
        const up = otaRepository.update(active.id, { status: OTA_STATUS.REBOOTING, progress: 100 });
        emitStatus(up);
        ctx.eventService.recordSystem(deviceId, 'OTA_REBOOTING', { otaId: up.id });
        logger.info(`OTA ${up.id} rebooting device=${deviceId}`);
        return up;
      }
      case E.OTA_COMPLETED: {
        // Device reports it flashed + rebooted successfully. The final confirmation
        // happens when the device reconnects and reports the new firmware version.
        const up = transition(active, OTA_STATUS.SUCCESS);
        emitStatus(up);
        ctx.eventService.recordSystem(deviceId, 'OTA_COMPLETED', { otaId: up.id, toVersion: up.to_version });
        logger.info(`OTA ${up.id} completed (awaiting reconnect confirm) device=${deviceId}`);
        return up;
      }
      case E.OTA_FAILED: {
        return fail(active, {
          code: p.errorCode || 'OTA_FAILED',
          message: p.errorMessage || mapError(p.errorCode)
        });
      }
      default:
        return null;
    }
  }

  // Called on device_connected (after register). Confirms the OTA outcome from the
  // firmware version the device reports after reboot.
  function onDeviceReconnect(deviceId, reportedVersion) {
    const latest = otaRepository.getLatestForDevice(deviceId);
    if (!latest) return null;
    if (latest.status === OTA_STATUS.SUCCESS && latest.confirmed_firmware_version) return latest;

    if (REBOOT_PHASES.has(latest.status)) {
      clearTimer(latest.id);
      if (reportedVersion && reportedVersion === latest.to_version) {
        const up = otaRepository.update(latest.id, {
          status: OTA_STATUS.SUCCESS,
          confirmed_firmware_version: reportedVersion,
          completedAt: nowIso(),
          progress: 100
        });
        ctx.deviceService.setLiveState(deviceId, { mode: C.DEVICE_MODES.READY, state: 'READY' });
        ctx.eventService.recordSystem(deviceId, 'OTA_CONFIRMED', {
          otaId: latest.id,
          confirmedFirmware: reportedVersion,
          fromVersion: latest.from_version
        });
        ctx.emitWeb(E.WEB_OTA_SUCCESS, { ota: up, deviceId, confirmedFirmwareVersion: reportedVersion });
        logger.info(`OTA ${latest.id} confirmed device=${deviceId} now on ${reportedVersion}`);
        return up;
      }
      if (reportedVersion) {
        return fail(latest, {
          code: 'OTA_REVERTED',
          message: `Device reconnected with firmware ${reportedVersion} (expected ${latest.to_version})`
        });
      }
    }
    return latest;
  }

  function history(deviceId) {
    return otaRepository.list({ deviceId });
  }

  function list() {
    return otaRepository.list({});
  }

  function get(otaId) {
    return otaRepository.get(otaId);
  }

  function getActiveForDevice(deviceId) {
    return otaRepository.getActiveForDevice(deviceId);
  }

  // listen for the initial ota:start command ack timeout (command layer, shorter TTL)
  ctx.bus.on('command:timeout', (command) => {
    if (command.type !== 'OTA_START') return;
    const ota = otaRepository.getByCommandId(command.id);
    if (ota && ACTIVE.has(ota.status) && ota.status === OTA_STATUS.SENT) {
      fail(ota, { code: 'OTA_COMMAND_TIMEOUT', message: 'Device did not acknowledge the OTA command' });
    }
  });

  // Temporary socket loss during reboot is expected; surface it to the frontend.
  ctx.bus.on('device:offline', ({ deviceId }) => {
    const active = otaRepository.getActiveForDevice(deviceId);
    if (active && REBOOT_PHASES.has(active.status)) {
      ctx.emitWeb(E.WEB_OTA_STATUS, { ota: { ...active, reconnecting: true } });
    }
  });

  function rollback(deviceId, { firmwareId, baseUrl } = {}) {
    if (!deviceId || typeof deviceId !== 'string') {
      return { ok: false, code: 400, error: 'DEVICE_NOT_FOUND', message: 'deviceId is required' };
    }
    const device = ctx.deviceService.getById(deviceId);
    if (!device) return { ok: false, code: 404, error: 'DEVICE_NOT_FOUND', message: 'Device not found' };
    if (!ctx.deviceService.isOnline(deviceId)) {
      return { ok: false, code: 409, error: 'DEVICE_OFFLINE', message: 'Device is offline' };
    }
    if (isDeviceBusy(deviceId)) {
      return { ok: false, code: 409, error: 'DEVICE_BUSY', message: 'Device is busy (running exercise/manual). Stop it first.' };
    }
    if (otaRepository.getActiveForDevice(deviceId)) {
      return { ok: false, code: 409, error: 'OTA_IN_PROGRESS', message: 'An OTA is already in progress for this device' };
    }

    let targetFw = null;
    if (firmwareId) {
      targetFw = firmwareRepository.get(firmwareId);
    } else {
      const currentVer = device.firmware_version || '';
      const hist = otaRepository.list({ deviceId });
      for (const rec of hist) {
        if (rec.from_version && rec.from_version !== currentVer) {
          const candidate = firmwareRepository.getByVersion(rec.from_version);
          if (candidate && ctx.firmwareService.isCompatible(device, candidate)) {
            targetFw = candidate;
            break;
          }
        }
      }
      if (!targetFw) {
        const candidates = firmwareRepository.list()
          .filter((fw) => ctx.firmwareService.isCompatible(device, fw))
          .filter((fw) => currentVer ? semver.compare(fw.version, currentVer) < 0 : false)
          .sort((a, b) => semver.compare(b.version, a.version));
        targetFw = candidates[0] || null;
      }
    }

    if (!targetFw) {
      return {
        ok: false,
        code: 404,
        error: 'ROLLBACK_TARGET_NOT_FOUND',
        message: 'No previous compatible firmware version available for rollback'
      };
    }
    if (!ctx.firmwareService.fileExists(targetFw.id)) {
      return {
        ok: false,
        code: 410,
        error: 'FIRMWARE_FILE_MISSING',
        message: 'Rollback firmware binary is missing from storage'
      };
    }

    const out = request(deviceId, { firmwareId: targetFw.id, baseUrl });
    if (out.ok) {
      ctx.eventService.recordSystem(deviceId, 'OTA_ROLLBACK_REQUESTED', {
        otaId: out.ota.id,
        commandId: out.commandId,
        firmwareId: targetFw.id,
        fromVersion: device.firmware_version || '',
        toVersion: targetFw.version
      });
    }
    return out;
  }

  return {
    OTA_STATUS,
    request,
    rollback,
    onCommandAck,
    onEspEvent,
    onDeviceReconnect,
    history,
    list,
    get,
    getActiveForDevice,
    isDeviceBusy
  };
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function mapError(code) {
  return {
    OTA_HASH_MISMATCH: 'Firmware SHA-256 verification failed',
    OTA_NETWORK_ERROR: 'Firmware download failed',
    OTA_FLASH_ERROR: 'Firmware flash write failed',
    OTA_INSUFFICIENT_SPACE: 'Not enough storage for the new firmware',
    OTA_STORAGE_ERROR: 'Firmware storage read failed'
  }[code] || 'OTA failed on the device';
}