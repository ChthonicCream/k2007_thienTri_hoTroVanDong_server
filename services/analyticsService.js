'use strict';

const { spanMs, nowIso, isoToMs } = require('../utils/time');

const EVENT_TYPES_INTEREST = ['EXERCISE_PAUSED', 'EXERCISE_STOPPED', 'EMERGENCY_STOP', 'ERROR'];

module.exports = function createAnalyticsService(ctx) {
  const { logger, sessionRepository, telemetryRepository, eventRepository } = ctx;

  function motorOf(sample, n) {
    const speed = n === 1 ? sample.motor1_speed : sample.motor2_speed;
    const dir = n === 1 ? sample.motor1_direction : sample.motor2_direction;
    const running = n === 1 ? sample.motor1_running : sample.motor2_running;
    return { speed, direction: dir, running: !!running };
  }

  function computeSessionAnalytics(sessionId) {
    const session = sessionRepository.get(sessionId);
    if (!session) return null;

    const samples = telemetryRepository.listBySessionAsc(sessionId, { limit: 50000 });

    let activeMs = 0;
    let forwardMs = 0;
    let reverseMs = 0;
    let maxSpeed = 0;
    let sumSpeed = 0;
    let speedSamples = 0;

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const deltaMs = i + 1 < samples.length ? (isoToMs(samples[i + 1].ts) - isoToMs(s.ts)) : 0;
      if (!(deltaMs > 0)) continue;

      let anyActive = false;
      for (const n of [1, 2]) {
        const m = motorOf(s, n);
        if (m.running || m.speed > 0) {
          anyActive = true;
          sumSpeed += m.speed || 0;
          speedSamples++;
          if ((m.speed || 0) > maxSpeed) maxSpeed = m.speed || 0;
        }
        if (m.direction === 'FORWARD' && (m.running || m.speed > 0)) forwardMs += deltaMs;
        if (m.direction === 'REVERSE' && (m.running || m.speed > 0)) reverseMs += deltaMs;
      }
      if (anyActive) activeMs += deltaMs;
    }

    const endedAtIso = session.ended_at || nowIso();
    const durationMs = session.duration_ms ?? spanMs(session.started_at, endedAtIso) ?? 0;
    const restMs = Math.max(0, durationMs - activeMs);

    const events = eventRepository.listBySession(sessionId);
    const counts = { pauses: 0, stops: 0, emergencyStops: 0, errors: 0 };
    for (const e of events) {
      if (!EVENT_TYPES_INTEREST.includes(e.type)) continue;
      if (e.type === 'EXERCISE_PAUSED') counts.pauses++;
      if (e.type === 'EXERCISE_STOPPED') counts.stops++;
      if (e.type === 'EMERGENCY_STOP') counts.emergencyStops++;
      if (e.type === 'ERROR') counts.errors++;
    }

    const totalCycles = session.total_cycles || null;
    const completedCycles = session.completed_cycles || 0;
    let completionRate = null;
    if (totalCycles && totalCycles > 0) {
      completionRate = Math.min(100, Math.round((completedCycles / totalCycles) * 1000) / 10);
    }

    return {
      sessionId: session.id,
      deviceId: session.device_id,
      exerciseId: session.exercise_id,
      status: session.status,
      startedAt: session.started_at,
      endedAt: session.ended_at,
      durationMs,
      activeMs,
      restMs,
      totalCycles,
      completedCycles,
      completionRate,
      averageMotorCommand: speedSamples ? Math.round(sumSpeed / speedSamples) : 0,
      maximumMotorCommand: maxSpeed,
      forwardMs,
      reverseMs,
      pauseCount: counts.pauses,
      stopCount: counts.stops,
      emergencyStopCount: counts.emergencyStops,
      errorCount: counts.errors,
      sampleCount: samples.length
    };
  }

  function getProgressStats({ limit = 30, deviceId } = {}) {
    const query = { limit: 500, offset: 0 };
    if (deviceId) query.deviceId = deviceId;
    const sessions = sessionRepository.list(query);
    const totalSessions = sessions.length;
    const completedSessions = sessions.filter((s) => s.status === 'COMPLETED').length;
    const totalExerciseMs = sessions.reduce((acc, s) => acc + (s.duration_ms || 0), 0);
    const totalCycles = sessions.reduce((acc, s) => acc + (s.completed_cycles || 0), 0);

    let avgCompletion = null;
    const withCycles = sessions.filter((s) => s.total_cycles && s.total_cycles > 0);
    if (withCycles.length) {
      avgCompletion =
        Math.round(
          (withCycles.reduce((acc, s) => acc + Math.min(1, (s.completed_cycles || 0) / s.total_cycles), 0) /
            withCycles.length) * 1000
        ) / 10;
    }

    const recent = sessions.slice(0, Math.min(Math.max(Number(limit) || 30, 1), 200)).reverse();
    const chart = recent.map((s) => {
      const a = computeSessionAnalytics(s.id) || {};
      return {
        sessionId: s.id,
        exerciseName: s.exercise_name || s.exercise_id,
        startedAt: s.started_at,
        status: s.status,
        durationMs: a.durationMs || s.duration_ms || 0,
        totalCycles: a.totalCycles,
        completedCycles: a.completedCycles,
        completionRate: a.completionRate,
        averageMotorCommand: a.averageMotorCommand || 0,
        maximumMotorCommand: a.maximumMotorCommand || 0,
        activeMs: a.activeMs || 0,
        restMs: a.restMs || 0
      };
    });

    return {
      totalSessions,
      completedSessions,
      totalExerciseMs,
      totalCycles,
      averageCompletionRate: avgCompletion,
      sessions: chart
    };
  }

  function getDeviceAnalytics(deviceId, { limit = 120 } = {}) {
    const device = ctx.deviceService.getById(deviceId);
    if (!device) return null;

    const sessions = sessionRepository.list({ deviceId, limit: 500, offset: 0 });
    const totalSessions = sessions.length;
    const completedSessions = sessions.filter((s) => s.status === 'COMPLETED').length;
    const totalExerciseMs = sessions.reduce((acc, s) => acc + (s.duration_ms || 0), 0);
    const totalCycles = sessions.reduce((acc, s) => acc + (s.completed_cycles || 0), 0);

    let totalActiveMs = 0;
    let sumAvgCmd = 0;
    let cmdCount = 0;
    let maxCmd = 0;
    let emergencyStopCount = 0;
    let errorCount = 0;

    for (const s of sessions) {
      const a = computeSessionAnalytics(s.id);
      if (!a) continue;
      totalActiveMs += a.activeMs || 0;
      if (a.averageMotorCommand > 0) {
        sumAvgCmd += a.averageMotorCommand;
        cmdCount++;
      }
      if (a.maximumMotorCommand > maxCmd) maxCmd = a.maximumMotorCommand;
      emergencyStopCount += a.emergencyStopCount || 0;
      errorCount += a.errorCount || 0;
    }

    let completionRate = null;
    const withCycles = sessions.filter((s) => s.total_cycles && s.total_cycles > 0);
    if (withCycles.length) {
      completionRate =
        Math.round(
          (withCycles.reduce((acc, s) => acc + Math.min(1, (s.completed_cycles || 0) / s.total_cycles), 0) /
            withCycles.length) * 1000
        ) / 10;
    }

    const rawHistory = telemetryRepository.listHealthHistory(deviceId, { limit });
    const rssiValues = rawHistory.map((r) => r.rssi).filter((v) => Number.isFinite(v));
    const batteryValues = rawHistory.map((r) => r.battery_pct).filter((v) => Number.isFinite(v));
    const voltageValues = rawHistory.map((r) => r.battery_voltage).filter((v) => Number.isFinite(v));

    const history = rawHistory.map((r) => ({
      ts: r.ts,
      rssi: r.rssi ?? null,
      batteryPct: r.battery_pct ?? null,
      batteryVoltage: r.battery_voltage ?? null
    }));

    return {
      deviceId,
      name: device.name || deviceId,
      firmwareVersion: device.firmware_version || '',
      online: !!device.online,
      totalSessions,
      completedSessions,
      completionRate,
      totalExerciseMs,
      totalActiveMs,
      totalCycles,
      averageMotorCommand: cmdCount ? Math.round(sumAvgCmd / cmdCount) : 0,
      maximumMotorCommand: maxCmd,
      emergencyStopCount,
      errorCount,
      otaCount: ctx.otaRepository ? ctx.otaRepository.list({ deviceId }).length : 0,
      latestRssi: rssiValues.length ? rssiValues[rssiValues.length - 1] : (device.rssi ?? null),
      averageRssi: rssiValues.length ? Math.round(rssiValues.reduce((a, b) => a + b, 0) / rssiValues.length) : null,
      minRssi: rssiValues.length ? Math.min(...rssiValues) : null,
      latestBatteryPct: batteryValues.length ? batteryValues[batteryValues.length - 1] : (device.batteryPct ?? null),
      minBatteryPct: batteryValues.length ? Math.min(...batteryValues) : null,
      latestBatteryVoltage: voltageValues.length ? voltageValues[voltageValues.length - 1] : (device.batteryVoltage ?? null),
      history
    };
  }

  return { computeSessionAnalytics, getProgressStats, getDeviceAnalytics };
};