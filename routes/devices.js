'use strict';

const express = require('express');

module.exports = function createDevicesRouter(ctx) {
  const router = express.Router();

  router.get('/', (req, res) => {
    res.json(ctx.deviceService.listDevices());
  });

  router.get('/:id', (req, res) => {
    const device = ctx.deviceService.getById(req.params.id);
    if (!device) return res.status(404).json({ ok: false, error: 'Device not found' });
    res.json(device);
  });

  router.get('/:id/analytics', (req, res) => {
    const analytics = ctx.analyticsService.getDeviceAnalytics(req.params.id, { limit: req.query.limit });
    if (!analytics) return res.status(404).json({ ok: false, error: 'Device not found' });
    res.json(analytics);
  });

  return router;
};