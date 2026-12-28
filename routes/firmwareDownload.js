'use strict';

const express = require('express');
const fs = require('fs');
const auth = require('../utils/auth');

module.exports = function createFirmwareDownloadRouter(ctx) {
  const router = express.Router();
  const firmwareService = ctx.firmwareService;

  router.get('/:id/firmware.bin', auth.requireFirmwareDownloadAuth, (req, res) => {
    const fw = firmwareService.getById(req.params.id);
    if (!fw) return res.status(404).json({ ok: false, error: 'FIRMWARE_NOT_FOUND' });
    const path = firmwareService.storagePath(fw.id);
    if (!fs.existsSync(path)) {
      return res.status(410).json({ ok: false, error: 'FIRMWARE_FILE_MISSING' });
    }
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(fw.size),
      'Content-Disposition': `attachment; filename="firmware-${fw.version}.bin"`,
      'X-Checksum-Sha256': fw.sha256,
      'Cache-Control': 'no-store'
    });
    res.sendFile(path);
  });

  return router;
};