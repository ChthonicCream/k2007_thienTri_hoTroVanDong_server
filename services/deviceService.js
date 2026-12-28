'use strict';

const C = require('../utils/constants');
const { nowIso } = require('../utils/time');

const DEFAULT_TIMEOUT_MS = parseInt(process.env.DEVICE_TIMEOUT_MS, 10) || 15000;
const STATE_PERSIST_MS = parseInt(process.env.DEVICE_STATE_PERSIST_MS, 10) || 2000;

module.exports = function createDeviceService(ctx) {
  const { logger, deviceRepository, E } = ctx;

  const live = new Map(); // deviceId -> { socketId, connected, lastSeenAt, sessionId, currentState, heartbeatTimer, lastStatePersist }
  const socketToDevice = new Map(); // socketId -> deviceId

  function armHeartbeatTimer(deviceId) {
    const l = live.get(deviceId);
    if (!l) return;
    if (l.heartbeatTimer) clearTimeout(l.heartbeatTimer);
    l.heartbeatTimer = setTimeout(() => {
      const cur = live.get(deviceId);
      if (!cur || !cur.connected) return;
      logger.warn(`device ${deviceId} heartbeat timeout -> OFFLINE`);
      markOffline(deviceId, 'heartbeat_timeout');
    }, DEFAULT_TIMEOUT_MS);
  }

  function snapshot(deviceId) {
    const row = deviceRepository.get(deviceId);
    if (!row) return null;
    const l = live.get(deviceId);
    if (!l) return row;
    return {
      ...row,
      socketId: l.socketId || null,
      online: l.connected,
      sessionId: l.sessionId || null,
      currentState: l.currentState || row.currentState || {},
      rssi: l.rssi ?? null,
      batteryPct: l.batteryPct ?? row.battery_pct ?? null,
      batteryVoltage: l.batteryVoltage ?? row.battery_voltage ?? null,
      last_seen: l.lastSeenAt || row.lastSeen,
      status: l.connected ? C.DEVICE_STATUS.ONLINE : C.DEVICE_STATUS.OFFLINE
    };
  }

  function onDeviceConnected(socket, info) {
    const deviceId = info.id;
    if (!deviceId || typeof deviceId !== 'string') return null;
    const now = nowIso();

    const existing = live.get(deviceId);
    if (existing && existing.heartbeatTimer) clearTimeout(existing.heartbeatTimer);
    if (existing) {
      // the previous socket for this device is being replaced
      if (socketToDevice.get(existing.socketId) === deviceId) {
        socketToDevice.delete(existing.socketId);
      }
    }

    const device = deviceRepository.registerIfMissing(deviceId, {
      name: info.name,
      firmwareVersion: info.firmwareVersion,
      hardwareModel: info.hardwareModel,
      protocolVersion: info.protocolVersion,
      capabilities: info.capabilities || {}
    });

    live.set(deviceId, {
      socketId: socket.id,
      connected: true,
      lastSeenAt: now,
      sessionId: existing ? existing.sessionId : null,
      currentState: existing ? existing.currentState : device.currentState || {},
      rssi: info.rssi ?? null,
      batteryPct: info.batteryPct ?? device.battery_pct ?? null,
      batteryVoltage: info.batteryVoltage ?? device.battery_voltage ?? null,
      heartbeatTimer: null,
      lastStatePersist: 0
    });
    if (info.batteryPct != null || info.batteryVoltage != null) {
      deviceRepository.updateBattery(deviceId, {
        batteryPct: info.batteryPct,
        batteryVoltage: info.batteryVoltage
      });
    }
    socketToDevice.set(socket.id, deviceId);
    armHeartbeatTimer(deviceId);

    const snap = snapshot(deviceId);
    ctx.emitWeb(E.WEB_DEVICE_STATUS, snap);
    ctx.bus.emit('device:online', { deviceId });
    logger.info(`device ${deviceId} connected (socket ${socket.id})`);
    return snap;
  }

  function onHeartbeat(deviceId, info = {}) {
    const l = live.get(deviceId);
    if (!l) return null;
    const wasConnected = l.connected;
    l.connected = true;
    l.lastSeenAt = nowIso();
    if (info.rssi !== undefined) l.rssi = info.rssi;
    if (info.batteryPct !== undefined && info.batteryPct !== null) l.batteryPct = info.batteryPct;
    if (info.batteryVoltage !== undefined && info.batteryVoltage !== null) l.batteryVoltage = info.batteryVoltage;
    if (info.batteryPct != null || info.batteryVoltage != null) {
      deviceRepository.updateBattery(deviceId, {
        batteryPct: info.batteryPct,
        batteryVoltage: info.batteryVoltage
      });
    }
    armHeartbeatTimer(deviceId);
    if (!wasConnected) {
      const snap = snapshot(deviceId);
      ctx.emitWeb(E.WEB_DEVICE_STATUS, snap);
    }
    deviceRepository.updateStatus(deviceId, C.DEVICE_STATUS.ONLINE, { lastSeen: l.lastSeenAt });
    return snapshot(deviceId);
  }

  function onTelemetryBeat(deviceId) {
    const l = live.get(deviceId);
    if (!l) return;
    l.lastSeenAt = nowIso();
    armHeartbeatTimer(deviceId);
  }

  function markOffline(deviceId, reason) {
    const l = live.get(deviceId);
    if (!l) return;
    l.connected = false;
    if (l.heartbeatTimer) clearTimeout(l.heartbeatTimer);
    l.heartbeatTimer = null;
    deviceRepository.updateStatus(deviceId, C.DEVICE_STATUS.OFFLINE, {
      disconnectedAt: nowIso(),
      lastSeen: l.lastSeenAt
    });
    const snap = snapshot(deviceId);
    ctx.emitWeb(E.WEB_DEVICE_STATUS, snap);
    ctx.bus.emit('device:offline', { deviceId, reason });
    logger.warn(`device ${deviceId} OFFLINE (${reason})`);
  }

  function onSocketDisconnected(socketId) {
    const deviceId = socketToDevice.get(socketId);
    socketToDevice.delete(socketId);
    if (!deviceId) return deviceId ?? null;
    const l = live.get(deviceId);
    if (!l) return deviceId;
    if (l.socketId !== socketId) return deviceId; // stale socket, device still connected via a newer socket
    markOffline(deviceId, 'socket_disconnected');
    return deviceId;
  }

  function markError(deviceId, message) {
    const l = live.get(deviceId);
    if (l) {
      if (l.heartbeatTimer) clearTimeout(l.heartbeatTimer);
      l.connected = false;
      l.heartbeatTimer = null;
    }
    deviceRepository.updateStatus(deviceId, C.DEVICE_STATUS.ERROR, { lastSeen: nowIso() });
    const snap = snapshot(deviceId);
    ctx.emitWeb(E.WEB_DEVICE_STATUS, snap);
    ctx.bus.emit('device:offline', { deviceId, reason: 'error' });
    logger.error(`device ${deviceId} ERROR: ${message}`);
    return snap;
  }

  function isOnline(deviceId) {
    const l = live.get(deviceId);
    return !!(l && l.connected);
  }

  function getById(deviceId) {
    return snapshot(deviceId);
  }

  function getLive(deviceId) {
    return live.get(deviceId) || null;
  }

  function listDevices() {
    const rows = deviceRepository.list();
    return rows.map((r) => {
      const l = live.get(r.id);
      return l
        ? {
            ...r,
            online: l.connected,
            socketId: l.socketId,
            sessionId: l.sessionId,
            rssi: l.rssi ?? null,
            batteryPct: l.batteryPct ?? r.battery_pct ?? null,
            batteryVoltage: l.batteryVoltage ?? r.battery_voltage ?? null,
            status: l.connected ? C.DEVICE_STATUS.ONLINE : r.status
          }
        : {
            ...r,
            online: false,
            socketId: null,
            sessionId: null,
            rssi: null,
            batteryPct: r.battery_pct ?? null,
            batteryVoltage: r.battery_voltage ?? null
          };
    });
  }

  function getActiveSessionId(deviceId) {
    const l = live.get(deviceId);
    if (l && l.sessionId) return l.sessionId;
    return ctx.sessionRepository.getActiveForDevice(deviceId)?.id || null;
  }

  function setActiveSession(deviceId, sessionId) {
    const l = live.get(deviceId);
    if (l) l.sessionId = sessionId;
  }

  function clearActiveSession(deviceId) {
    const l = live.get(deviceId);
    if (l) l.sessionId = null;
  }

  function setLiveState(deviceId, partialState, { emit = true, persist = true } = {}) {
    const l = live.get(deviceId);
    if (!l) return null;
    l.currentState = { ...(l.currentState || {}), ...partialState, updatedAt: nowIso() };
    const persistNow = persist && Date.now() - l.lastStatePersist >= STATE_PERSIST_MS;
    if (persistNow) {
      l.lastStatePersist = Date.now();
      deviceRepository.updateCurrentState(deviceId, l.currentState, nowIso());
    }
    if (emit) ctx.emitWeb(E.WEB_DEVICE_STATUS, snapshot(deviceId));
    return l.currentState;
  }

  function updateLiveTelemetry(deviceId, sample, sessionId) {
    const l = live.get(deviceId);
    if (!l) return;
    l.currentState = {
      ...(l.currentState || {}),
      mode: sample.state || l.currentState.mode,
      exerciseId: sample.exerciseId || l.currentState.exerciseId || null,
      cycle: sample.cycle ?? l.currentState.cycle,
      totalCycles: sample.totalCycles ?? l.currentState.totalCycles,
      step: sample.step ?? l.currentState.step,
      phase: sample.phase ?? l.currentState.phase,
      state: sample.governorState || l.currentState.state,
      motors: {
        '1': { speed: sample.motor1Speed, direction: sample.motor1Direction, running: sample.motor1Running },
        '2': { speed: sample.motor2Speed, direction: sample.motor2Direction, running: sample.motor2Running }
      },
      sessionId: sessionId || l.currentState.sessionId || null,
      rssi: sample.rssi ?? l.rssi ?? null,
      batteryPct: sample.batteryPct ?? l.batteryPct ?? null,
      batteryVoltage: sample.batteryVoltage ?? l.batteryVoltage ?? null,
      updatedAt: nowIso()
    };
    if (sample.rssi !== undefined && sample.rssi !== null) l.rssi = sample.rssi;
    if (sample.batteryPct !== undefined && sample.batteryPct !== null) l.batteryPct = sample.batteryPct;
    if (sample.batteryVoltage !== undefined && sample.batteryVoltage !== null) l.batteryVoltage = sample.batteryVoltage;
    const persistNow = Date.now() - l.lastStatePersist >= STATE_PERSIST_MS;
    if (persistNow) {
      l.lastStatePersist = Date.now();
      deviceRepository.updateCurrentState(deviceId, l.currentState, l.lastSeenAt);
      if (l.batteryPct != null || l.batteryVoltage != null) {
        deviceRepository.updateBattery(deviceId, {
          batteryPct: l.batteryPct,
          batteryVoltage: l.batteryVoltage
        });
      }
    }
  }

  function setAllOffline() {
    deviceRepository.setAllOffline();
  }

  return {
    onDeviceConnected,
    onHeartbeat,
    onTelemetryBeat,
    onSocketDisconnected,
    markOffline,
    markError,
    isOnline,
    getById,
    getLive,
    listDevices,
    getActiveSessionId,
    setActiveSession,
    clearActiveSession,
    setLiveState,
    updateLiveTelemetry,
    setAllOffline
  };
};