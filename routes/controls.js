'use strict';

const express = require('express');

module.exports = function createControlsRouter(ctx) {
  const router = express.Router();

  const respond = (result, res) => {
    if (!result || !result.ok) return res.status(result && result.code ? result.code : 400).json(result || { ok: false, error: 'Invalid command' });
    res.json(result);
  };

  router.post('/:id/manual', (req, res) => {
    respond(ctx.controlService.manualControl(req.params.id, req.body || {}), res);
  });

  router.post('/:id/stop', (req, res) => {
    respond(ctx.controlService.stopAll(req.params.id, { commandId: (req.body || {}).commandId }), res);
  });

  router.post('/:id/emergency-stop', (req, res) => {
    respond(
      ctx.controlService.emergencyStop(req.params.id, {
        commandId: (req.body || {}).commandId,
        reason: (req.body || {}).reason || 'USER_REQUEST'
      }),
      res
    );
  });

  router.post('/:id/exercise/start', (req, res) => {
    respond(
      ctx.controlService.startExercise(req.params.id, (req.body || {}).exerciseId, {
        commandId: (req.body || {}).commandId
      }),
      res
    );
  });

  for (const [path, fn] of [
    ['/pause', (id, b) => ctx.controlService.pauseExercise(id, { commandId: (b || {}).commandId })],
    ['/resume', (id, b) => ctx.controlService.resumeExercise(id, { commandId: (b || {}).commandId })],
    ['/stop', (id, b) => ctx.controlService.stopExercise(id, { commandId: (b || {}).commandId })]
  ]) {
    router.post(`/:id/exercise${path}`, (req, res) => {
      respond(fn(req.params.id, req.body), res);
    });
  }

  return router;
};