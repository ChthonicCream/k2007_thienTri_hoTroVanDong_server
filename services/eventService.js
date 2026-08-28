'use strict';

const { nowIso } = require('../utils/time');

module.exports = function createEventService(ctx) {
  const { logger, eventRepository, E } = ctx;

  function record(deviceId, { sessionId, type, data, ts }, { route = true, emit = true } = {}) {
    let sId = sessionId || null;
    if (!sId) {
      const active = ctx.sessionRepository.getActiveForDevice(deviceId);
      sId = active ? active.id : null;
    }
    const row = {
      deviceId,
      sessionId: sId,
      type,
      data: data || null,
      ts: ts || nowIso()
    };
    eventRepository.insert(row);
    if (emit) {
      ctx.emitWeb(E.WEB_DEVICE_EVENT, {
        id: row.id,
        deviceId,
        sessionId: sId,
        type,
        data: data || null,
        ts: row.ts
      });
    }
    if (route && sId) {
      ctx.sessionService.applyDeviceEvent(type, { deviceId, sessionId: sId, data });
    }
    return { id: row.id, deviceId, sessionId: sId, type, data: data || null, ts: row.ts };
  }

  function recordSystem(deviceId, type, data) {
    return record(deviceId, { type, data }, { route: false, emit: true });
  }

  function listForSession(sessionId) {
    return eventRepository.listBySession(sessionId);
  }

  return { record, recordSystem, listForSession };
};