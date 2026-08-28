'use strict';

const { nowIso } = require('../utils/time');

const SAMPLE_MS = parseInt(process.env.TELEMETRY_SAMPLE_MS, 10) || 500;
const RING_SIZE = parseInt(process.env.TELEMETRY_RING_SIZE, 10) || 600;

module.exports = function createTelemetryService(ctx) {
  const { logger, telemetryRepository } = ctx;

  const ring = new Map(); // deviceId -> sample[]
  const lastPersist = new Map(); // deviceId -> ms
  const lastSignificant = new Map(); // deviceId -> {cycle, step, phase, state}

  function bl(v) {
    return v === true || v === 1 ? true : v === false || v === 0 ? false : null;
  }

  function numOrNull(v) {
    return Number.isFinite(v) ? v : null;
  }

  function normalize(raw, deviceId) {
    const ts = nowIso();
    const motorsArr = Array.isArray(raw.motors) ? raw.motors : null;
    const m1 = motorsArr ? motorsArr[0] || {} : {};
    const m2 = motorsArr ? motorsArr[1] || {} : {};
    const motor1Speed = numOrNull(raw.motor1Speed ?? raw.motor1_speed ?? m1.speed);
    const motor1Direction = raw.motor1Direction ?? raw.motor1_direction ?? m1.direction ?? 'STOP';
    const motor1Running = bl(raw.motor1Running ?? raw.motor1_running ?? m1.running);
    const motor2Speed = numOrNull(raw.motor2Speed ?? raw.motor2_speed ?? m2.speed);
    const motor2Direction = raw.motor2Direction ?? raw.motor2_direction ?? m2.direction ?? 'STOP';
    const motor2Running = bl(raw.motor2Running ?? raw.motor2_running ?? m2.running);

    return {
      ts,
      deviceId,
      state: typeof raw.state === 'string' ? raw.state.toUpperCase() : null,
      governorState: typeof raw.governorState === 'string' ? raw.governorState.toUpperCase() : raw.state, // RUNNING/PAUSED
      motor1Speed,
      motor1Direction,
      motor1Running,
      motor2Speed,
      motor2Direction,
      motor2Running,
      exerciseId: typeof raw.exerciseId === 'string' ? raw.exerciseId : null,
      cycle: numOrNull(raw.cycle),
      totalCycles: numOrNull(raw.totalCycles),
      step: numOrNull(raw.step),
      phase: typeof raw.phase === 'string' ? raw.phase.toUpperCase() : null,
      rssi: numOrNull(raw.rssi),
      sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : null
    };
  }

  function pushRing(deviceId, sample) {
    let arr = ring.get(deviceId);
    if (!arr) {
      arr = [];
      ring.set(deviceId, arr);
    }
    arr.push(sample);
    if (arr.length > RING_SIZE) arr.splice(0, arr.length - RING_SIZE);
  }

  function sayChanged(prev, s) {
    if (!prev) return true;
    return prev.cycle !== s.cycle || prev.step !== s.step || prev.phase !== s.phase || prev.state !== s.state;
  }

  function handletTelemetry(deviceId, raw) {
    const s = normalize(raw, deviceId);
    logger.debug(`telemetry in device=${deviceId} m1=${s.motor1Speed}`);
    ctx.deviceService.onTelemetryBeat(deviceId);

    const prevSig = lastSignificant.get(deviceId);
    const changed = sayChanged(prevSig, s);
    const nowMs = Date.now();
    const last = lastPersist.get(deviceId) || 0;
    const shouldPersist = changed || nowMs - last >= SAMPLE_MS;
    if (changed) lastSignificant.set(deviceId, { cycle: s.cycle, step: s.step, phase: s.phase, state: s.state });

    const activeSessionId = ctx.deviceService.getActiveSessionId(deviceId);
    const sessionId = s.sessionId || activeSessionId || null;

    if (shouldPersist) {
      lastPersist.set(deviceId, nowMs);
      telemetryRepository.insert({ ...s, sessionId });
    }

    pushRing(deviceId, s);
    ctx.deviceService.updateLiveTelemetry(deviceId, s, sessionId);

    logger.debug(`telemetry emit device=${deviceId} web=${!!ctx.io}`);
    ctx.emitWeb(ctx.E.WEB_DEVICE_TELEMETRY, {
      deviceId,
      ts: s.ts,
      state: s.state,
      motor1Speed: s.motor1Speed,
      motor1Direction: s.motor1Direction,
      motor1Running: s.motor1Running,
      motor2Speed: s.motor2Speed,
      motor2Direction: s.motor2Direction,
      motor2Running: s.motor2Running,
      exerciseId: s.exerciseId,
      cycle: s.cycle,
      totalCycles: s.totalCycles,
      step: s.step,
      phase: s.phase,
      rssi: s.rssi
    });

    if (changed && s.state) {
      ctx.emitWeb(ctx.E.WEB_EXERCISE_UPDATED, {
        deviceId,
        state: s.governorState || s.state,
        exerciseId: s.exerciseId,
        cycle: s.cycle,
        totalCycles: s.totalCycles,
        step: s.step,
        phase: s.phase
      });
    }

    if (sessionId && s.cycle !== null && s.cycle !== undefined) {
      ctx.sessionService.updateCycleIfNew(sessionId, s.cycle, s.totalCycles);
    }
    return s;
  }

  function getRecent(deviceId, limit = 200) {
    const arr = ring.get(deviceId) || [];
    return arr.slice(-limit);
  }

  function lastPersistedTs(deviceId) {
    const row = telemetryRepository.lastPersistedForDevice(deviceId);
    return row ? row.ts : null;
  }

  return { handletTelemetry, getRecent, lastPersistedTs };
};