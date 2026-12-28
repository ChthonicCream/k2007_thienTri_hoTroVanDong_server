'use strict';

const express = require('express');

module.exports = function createProgressRouter(ctx) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const stats = ctx.analyticsService.getProgressStats({
      limit: req.query.limit,
      deviceId: req.query.deviceId || undefined
    });
    res.json(stats);
  });

  return router;
};