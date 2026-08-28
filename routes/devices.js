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

  return router;
};