'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { randomUUID } = require('crypto');
const { nowIso } = require('../utils/time');
const semver = require('../utils/version');

module.exports = function createFirmwareService(ctx) {
  const { logger, firmwareRepository } = ctx;

  const FIRMWARE_DIR = path.resolve(
    process.env.FIRMWARE_DIR ||
    (process.env.DATA_DIR
      ? path.join(process.env.DATA_DIR, 'firmware')
      : path.join(__dirname, '..', 'uploads', 'firmware'))
  );
  const MAX_SIZE = parseInt(process.env.FIRMWARE_MAX_SIZE, 10) || 8 * 1024 * 1024; // 8 MB
  const ALLOWED_EXT = '.bin';

  fs.mkdirSync(FIRMWARE_DIR, { recursive: true });

  if (process.env.NODE_ENV === 'production' && !process.env.DATA_DIR && !process.env.FIRMWARE_DIR) {
    logger.warn('NODE_ENV=production without DATA_DIR or FIRMWARE_DIR; firmware binaries are stored in local uploads/firmware and may be lost on redeploy.');
  }

  function storageDir(id) {
    return path.join(FIRMWARE_DIR, id);
  }

  function storagePath(id) {
    return path.join(storageDir(id), 'firmware.bin');
  }

  function getDownloadUrl(fw) {
    return `/firmware/${encodeURIComponent(fw.id)}/firmware.bin`;
  }

  function toPublic(fw) {
    if (!fw) return null;
    return { ...fw, downloadUrl: getDownloadUrl(fw) };
  }

  function validateBinary(file) {
    if (!file || !file.buffer) return { ok: false, error: 'NO_FILE' };
    if (file.size <= 0) return { ok: false, error: 'EMPTY_FILE' };
    if (file.size > MAX_SIZE) return { ok: false, error: 'FILE_TOO_LARGE', maxBytes: MAX_SIZE };
    const ext = file.originalname ? path.extname(file.originalname).toLowerCase() : '';
    if (ext !== ALLOWED_EXT) return { ok: false, error: 'INVALID_EXTENSION', allowed: ALLOWED_EXT };
    return { ok: true };
  }

  function upload({ version, releaseNotes, hardwareModel, protocolVersion }, file) {
    const bin = validateBinary(file);
    if (!bin.ok) {
      return { ok: false, code: 400, error: bin.error, message: mapMessage(bin.error), maxBytes: bin.maxBytes };
    }
    const v = semver.isValid(version) ? version : null;
    if (!v) return { ok: false, code: 400, error: 'INVALID_VERSION', message: 'version must be semantic (major.minor.patch)' };
    if (firmwareRepository.getByVersion(v)) {
      return { ok: false, code: 409, error: 'DUPLICATE_VERSION', message: `Firmware version ${v} already exists` };
    }

    const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
    const id = `fw_${randomUUID()}`;
    const rec = {
      id,
      version: v,
      filename: file.originalname || `${v}.bin`,
      size: file.size,
      sha256,
      releaseNotes: releaseNotes || '',
      hardwareModel: hardwareModel || '',
      protocolVersion: protocolVersion ? String(protocolVersion) : '',
      status: 'ACTIVE'
    };

    try {
      fs.mkdirSync(storageDir(id), { recursive: true });
      fs.writeFileSync(storagePath(id), file.buffer);
    } catch (e) {
      logger.error(`firmware storage write failed id=${id}:`, e.message);
      return { ok: false, code: 500, error: 'STORAGE_WRITE_FAILED', message: 'Could not store firmware file' };
    }

    const fw = firmwareRepository.insert(rec);
    logger.info(`firmware ${fw.id} uploaded version=${fw.version} size=${fw.size} sha256=${sha256.slice(0, 12)}...`);
    return { ok: true, firmware: toPublic(fw) };
  }

  function list() {
    return firmwareRepository.list().map(toPublic);
  }

  function get(id) {
    return toPublic(firmwareRepository.get(id));
  }

  function getById(id) {
    return firmwareRepository.get(id);
  }

  function getByVersion(version) {
    return firmwareRepository.getByVersion(version);
  }

  function isCompatible(device, fw) {
    if (!device || !fw) return false;
    const dModel = (device.hardware_model || device.hardwareModel || '').trim();
    const fModel = (fw.hardware_model || '').trim();
    if (fModel && dModel && fModel !== dModel) return false;
    const dProto = (device.protocol_version || device.protocolVersion || '').trim();
    const fProto = (fw.protocol_version || '').trim();
    if (fProto && dProto && fProto !== dProto) return false;
    return true;
  }

  // Firmware with a version strictly greater than the device's and compatible with it.
  function availableUpdates(device) {
    if (!device) return { latest: null, updates: [] };
    const updates = firmwareRepository.list().filter((fw) => {
      if (!isCompatible(device, fw)) return false;
      return semver.isGreater(fw.version, device.firmware_version || '');
    });
    updates.sort((a, b) => semver.compare(b.version, a.version) || (a.created_at < b.created_at ? -1 : 1));
    return { latest: updates.length ? toPublic(updates[0]) : null, updates: updates.map(toPublic) };
  }

  function remove(id) {
    const fw = firmwareRepository.get(id);
    if (!fw) return { ok: false, code: 404, error: 'FIRMWARE_NOT_FOUND' };
    const inUse = ctx.otaRepository.getActiveForAnyFirmware(id);
    if (inUse) {
      return { ok: false, code: 409, error: 'FIRMWARE_IN_USE', message: 'Firmware has an OTA in progress' };
    }
    try {
      fs.rmSync(storageDir(id), { recursive: true, force: true });
    } catch (e) {
      logger.error(`firmware file cleanup failed id=${id}:`, e.message);
    }
    firmwareRepository.remove(id);
    logger.info(`firmware ${id} (${fw.version}) deleted`);
    return { ok: true };
  }

  function fileExists(id) {
    return fs.existsSync(storagePath(id));
  }

  function verifyIntegrity() {
    const all = firmwareRepository.list();
    const missing = [];
    for (const fw of all) {
      if (!fileExists(fw.id)) {
        missing.push({ id: fw.id, version: fw.version, path: storagePath(fw.id) });
      }
    }
    if (missing.length > 0) {
      logger.warn(`firmware integrity check found ${missing.length} missing file(s): ${missing.map((m) => m.version).join(', ')}`);
    }
    return { total: all.length, missing };
  }

  function getStorageSummary() {
    return {
      persistentDataDir: Boolean(process.env.DATA_DIR || process.env.FIRMWARE_DIR),
      missingFiles: verifyIntegrity().missing.length
    };
  }

  verifyIntegrity();

  return {
    FIRMWARE_DIR,
    MAX_SIZE,
    upload,
    list,
    get,
    getById,
    getByVersion,
    isCompatible,
    availableUpdates,
    getDownloadUrl,
    storagePath,
    remove,
    fileExists,
    verifyIntegrity,
    getStorageSummary,
    nowIso
  };
};

function mapMessage(code) {
  return {
    NO_FILE: 'No firmware file provided',
    EMPTY_FILE: 'Firmware file is empty',
    FILE_TOO_LARGE: 'Firmware file exceeds maximum allowed size',
    INVALID_EXTENSION: 'Only .bin files are accepted',
    INVALID_VERSION: 'version must be semantic (major.minor.patch)',
    DUPLICATE_VERSION: 'This firmware version already exists'
  }[code] || code;
}