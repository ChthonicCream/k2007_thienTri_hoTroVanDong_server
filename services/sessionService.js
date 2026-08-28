'use strict';

const C = require('../utils/constants');
const { nowIso, spanMs } = require('../utils/time');
const { newId } = require('../utils/id');

module.exports = function createSessionService(ctx) {
  const { logger, sessionRepository } = ctx;

  const FINISHABLE = new Set(['RUNNING', 'PAUSED']);

  function createSession(deviceId, exerciseId, { totalCycles, status } = {}) {
    const session = sessionRepository.insert({
      id: newId('ses'),
      deviceId,
      exerciseId,
      startedAt: nowIso(),
      status: status || C.SESSION_STATUS.RUNNING,
      totalCycles: totalCycles || null,
      completedCycles: 0
    });
    ctx.deviceService.setActiveSession(deviceId, session.id);
    ctx.emitWeb(ctx.E.WEB_SESSION_CREATED, session);
    ctx.emitWeb(ctx.E.WEB_SESSION_UPDATED, session);
    logger.info(`session ${session.id} created device=${deviceId} exercise=${exerciseId}`);
    return session;
  }

  function getSession(sessionId) {
    return sessionRepository.get(sessionId);
  }

  function getActiveForDevice(deviceId) {
    return sessionRepository.getActiveForDevice(deviceId);
  }

  function setStatus(sessionId, status) {
    const s = sessionRepository.update(sessionId, { status });
    if (s) ctx.emitWeb(ctx.E.WEB_SESSION_UPDATED, s);
    return s;
  }

  function updateCycleIfNew(sessionId, cycle, totalCycles) {
    const s = sessionRepository.get(sessionId);
    if (!s || cycle === null || cycle === undefined) return s;
    const completed = Math.max(s.completed_cycles, Math.max(0, cycle - 1));
    if (completed !== s.completed_cycles) {
      const up = sessionRepository.setCompletedCycles(sessionId, completed);
      ctx.emitWeb(ctx.E.WEB_SESSION_UPDATED, up);
      return up;
    }
    return s;
  }

  function finish(sessionId, status) {
    const s = sessionRepository.get(sessionId);
    if (!s) return null;
    if (!FINISHABLE.has(s.status)) return s; // idempotent
    const endedAt = nowIso();
    const durationMs = spanMs(s.started_at, endedAt) ?? 0;
    const fin = sessionRepository.finish(sessionId, status, endedAt, durationMs);
    ctx.deviceService.clearActiveSession(s.device_id);
    ctx.emitWeb(ctx.E.WEB_SESSION_UPDATED, fin);
    logger.info(`session ${sessionId} finished status=${status} duration=${durationMs}ms`);
    return fin;
  }

  function applyDeviceEvent(type, payload) {
    const deviceId = payload.deviceId;
    let sessionId = payload.sessionId || null;
    let session = sessionId ? sessionRepository.get(sessionId) : null;
    if (!session) session = ctx.sessionRepository.getActiveForDevice(deviceId);
    if (!session) return null;

    switch (type) {
      case 'EXERCISE_COMPLETED':
        if (session.total_cycles) {
          sessionRepository.setCompletedCycles(session.id, session.total_cycles);
        }
        return finish(session.id, C.SESSION_STATUS.COMPLETED);
      case 'EXERCISE_STOPPED':
        return finish(session.id, C.SESSION_STATUS.STOPPED);
      case 'EMERGENCY_STOP':
        return finish(session.id, C.SESSION_STATUS.EMERGENCY_STOP);
      case 'EXERCISE_PAUSED':
        return setStatus(session.id, C.SESSION_STATUS.PAUSED);
      case 'EXERCISE_RESUMED':
        return setStatus(session.id, C.SESSION_STATUS.RUNNING);
      case 'EXERCISE_STARTED':
        return setStatus(session.id, C.SESSION_STATUS.RUNNING);
      default:
        return session;
    }
  }

  return {
    createSession,
    getSession,
    getActiveForDevice,
    setStatus,
    updateCycleIfNew,
    finish,
    applyDeviceEvent
  };
};