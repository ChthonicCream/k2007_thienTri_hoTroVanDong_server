'use strict';

const express = require('express');

module.exports = function createSessionsRouter(ctx) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const sessions = ctx.sessionRepository.list({
      limit: req.query.limit,
      offset: req.query.offset,
      deviceId: req.query.deviceId,
      exerciseId: req.query.exerciseId,
      status: req.query.status
    });
    const total = ctx.sessionRepository.count({
      deviceId: req.query.deviceId,
      exerciseId: req.query.exerciseId,
      status: req.query.status
    });
    res.json({ sessions, total });
  });

  router.get('/:id', (req, res) => {
    const session = ctx.sessionRepository.get(req.params.id);
    if (!session) return res.status(404).json({ ok: false, error: 'Session not found' });
    res.json(session);
  });

  router.get('/:id/telemetry', (req, res) => {
    const session = ctx.sessionRepository.get(req.params.id);
    if (!session) return res.status(404).json({ ok: false, error: 'Session not found' });
    const list = ctx.telemetryRepository.listBySession(req.params.id, {
      limit: req.query.limit,
      offset: req.query.offset
    });
    const total = ctx.telemetryRepository.countBySession(req.params.id);
    res.json({ telemetry: list, total });
  });

  router.get('/:id/events', (req, res) => {
    const session = ctx.sessionRepository.get(req.params.id);
    if (!session) return res.status(404).json({ ok: false, error: 'Session not found' });
    res.json({ events: ctx.eventRepository.listBySession(req.params.id) });
  });

  router.get('/:id/analytics', (req, res) => {
    const session = ctx.sessionRepository.get(req.params.id);
    if (!session) return res.status(404).json({ ok: false, error: 'Session not found' });
    const analytics = ctx.analyticsService.computeSessionAnalytics(req.params.id);
    res.json(analytics);
  });

  return router;
};