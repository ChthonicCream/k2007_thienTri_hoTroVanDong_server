'use strict';

const express = require('express');
const multer = require('multer');

module.exports = function createFirmwareRouter(ctx) {
  const router = express.Router();
  const firmwareService = ctx.firmwareService;
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: firmwareService.MAX_SIZE }
  });

  router.get('/', (req, res) => {
    res.json({ ok: true, firmware: firmwareService.list() });
  });

  router.get('/:id', (req, res) => {
    const fw = firmwareService.get(req.params.id);
    if (!fw) return res.status(404).json({ ok: false, error: 'FIRMWARE_NOT_FOUND' });
    res.json({ ok: true, firmware: fw });
  });

  router.post('/', upload.single('firmware'), (req, res) => {
    const out = firmwareService.upload(
      {
        version: (req.body.version || '').trim(),
        releaseNotes: (req.body.releaseNotes || req.body.release_notes || '').trim(),
        hardwareModel: (req.body.hardwareModel || req.body.hardware_model || '').trim(),
        protocolVersion: (req.body.protocolVersion || req.body.protocol_version || '').trim()
      },
      req.file
    );
    if (!out.ok) {
      return res.status(out.code || 400).json({
        ok: false,
        error: out.error,
        message: out.message,
        maxBytes: out.maxBytes
      });
    }
    res.status(201).json({ ok: true, firmware: out.firmware });
  });

  router.delete('/:id', (req, res) => {
    const out = firmwareService.remove(req.params.id);
    if (!out.ok) return res.status(out.code || 400).json({ ok: false, error: out.error, message: out.message });
    res.json({ ok: true });
  });

  // eslint-disable-next-line no-unused-vars
  router.use((err, req, res, next) => {
    if (err && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ ok: false, error: 'FILE_TOO_LARGE', maxBytes: firmwareService.MAX_SIZE });
    }
    if (err && err.name === 'MulterError') {
      return res.status(400).json({ ok: false, error: 'UPLOAD_ERROR', message: err.message });
    }
    next(err);
  });

  return router;
};