'use strict';

const express = require('express');

module.exports = function createTelemetryRouter(ctx) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 2000);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const deviceId = req.query.deviceId ? String(req.query.deviceId) : null;
    const list = ctx.telemetryRepository.listRecentByDevice(deviceId, { limit, offset });
    const total = deviceId
      ? ctx.telemetryRepository.countByDevice(deviceId)
      : ctx.telemetryRepository.countAll();
    res.json({ telemetry: list, total });
  });

  return router;
};