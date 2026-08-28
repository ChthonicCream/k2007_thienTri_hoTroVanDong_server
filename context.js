'use strict';

module.exports = function createContext(overrides = {}) {
  const EventBus = require('./utils/eventBus');
  const logger = require('./utils/logger');
  const E = require('./socket/socketEvents');

  const db = overrides.db || require('./db/seed');

  const ctx = {
    db,
    logger,
    E,
    bus: new EventBus(),
    io: null, // set after server creation
    deviceNs: null,
    emitWeb: (event, payload) => {
      if (ctx.io) ctx.io.emit(event, payload);
    },
    sendToDevice: (deviceId, event, payload) => {
      if (!ctx.deviceNs) return false;
      if (!ctx.deviceService.isOnline(deviceId)) return false;
      const room = `device:${deviceId}`;
      ctx.deviceNs.to(room).emit(event, payload);
      return true;
    }
  };

  ctx.deviceRepository = overrides.deviceRepository || require('./repositories/deviceRepository');
  ctx.exerciseRepository = overrides.exerciseRepository || require('./repositories/exerciseRepository');
  ctx.sessionRepository = overrides.sessionRepository || require('./repositories/sessionRepository');
  ctx.telemetryRepository = overrides.telemetryRepository || require('./repositories/telemetryRepository');
  ctx.eventRepository = overrides.eventRepository || require('./repositories/eventRepository');
  ctx.commandRepository = overrides.commandRepository || require('./repositories/commandRepository');
  ctx.firmwareRepository = overrides.firmwareRepository || require('./repositories/firmwareRepository');
  ctx.otaRepository = overrides.otaRepository || require('./repositories/otaRepository');

  ctx.deviceService = overrides.deviceService || require('./services/deviceService')(ctx);
  ctx.exerciseService = overrides.exerciseService || require('./services/exerciseService')(ctx);
  ctx.telemetryService = overrides.telemetryService || require('./services/telemetryService')(ctx);
  ctx.commandService = overrides.commandService || require('./services/commandService')(ctx);
  ctx.sessionService = overrides.sessionService || require('./services/sessionService')(ctx);
  ctx.eventService = overrides.eventService || require('./services/eventService')(ctx);
  ctx.analyticsService = overrides.analyticsService || require('./services/analyticsService')(ctx);
  ctx.controlService = overrides.controlService || require('./services/controlService')(ctx);
  ctx.firmwareService = overrides.firmwareService || require('./services/firmwareService')(ctx);
  ctx.otaService = overrides.otaService || require('./services/otaService')(ctx);

  // devices from a previous run are OFFLINE until re-registered
  ctx.deviceService.setAllOffline();

  return ctx;
};
