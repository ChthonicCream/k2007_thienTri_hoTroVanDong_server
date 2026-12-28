'use strict';

const express = require('express');

module.exports = function createOtaRouter(ctx) {
  const router = express.Router({ mergeParams: true });
  const { otaService } = ctx;

  function buildBaseUrl(req) {
    if (process.env.PUBLIC_BASE_URL) return String(process.env.PUBLIC_BASE_URL);
    return `${req.protocol}://${req.get('host')}`;
  }

  // GET /api/ota            -> list all
  // GET /api/devices/:id/ota -> device history
  router.get('/', (req, res) => {
    if (req.params.deviceId) {
      return res.json({ ok: true, ota: otaService.history(req.params.deviceId), deviceId: req.params.deviceId });
    }
    res.json({ ok: true, ota: otaService.list() });
  });

  // POST /api/devices/:deviceId/ota  { firmwareId }
  router.post('/', (req, res) => {
    const deviceId = req.params.deviceId;
    if (!deviceId) return res.status(400).json({ ok: false, error: 'DEVICE_NOT_FOUND', message: 'deviceId is required' });
    const firmwareId = req.body && req.body.firmwareId;
    if (!firmwareId) return res.status(400).json({ ok: false, error: 'FIRMWARE_NOT_FOUND', message: 'firmwareId is required' });
    const out = otaService.request(deviceId, { firmwareId, baseUrl: buildBaseUrl(req) });
    if (!out.ok) return res.status(out.code || 400).json({ ok: false, error: out.error, message: out.message });
    res.status(202).json({ ok: true, ota: out.ota, commandId: out.commandId });
  });

  // POST /api/devices/:deviceId/ota/rollback  { firmwareId? }
  router.post('/rollback', (req, res) => {
    const deviceId = req.params.deviceId;
    if (!deviceId) return res.status(400).json({ ok: false, error: 'DEVICE_NOT_FOUND', message: 'deviceId is required' });
    const firmwareId = req.body && req.body.firmwareId;
    const out = otaService.rollback(deviceId, { firmwareId, baseUrl: buildBaseUrl(req) });
    if (!out.ok) return res.status(out.code || 400).json({ ok: false, error: out.error, message: out.message });
    res.status(202).json({ ok: true, ota: out.ota, commandId: out.commandId });
  });

  // GET /api/ota/:id
  router.get('/:id', (req, res) => {
    const ota = otaService.get(req.params.id);
    if (!ota) return res.status(404).json({ ok: false, error: 'OTA_NOT_FOUND' });
    res.json({ ok: true, ota });
  });

  return router;
};