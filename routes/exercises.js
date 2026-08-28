'use strict';

const express = require('express');

module.exports = function createExercisesRouter(ctx) {
  const router = express.Router();

  router.get('/', (req, res) => {
    res.json(ctx.exerciseService.list());
  });

  router.get('/:id', (req, res) => {
    const ex = ctx.exerciseService.get(req.params.id);
    if (!ex) return res.status(404).json({ ok: false, error: 'Exercise not found' });
    res.json(ex);
  });

  router.post('/', (req, res) => {
    const result = ctx.exerciseService.create(req.body);
    if (!result.ok) return res.status(result.code || 400).json(result);
    res.status(201).json(result);
  });

  router.put('/:id', (req, res) => {
    const result = ctx.exerciseService.update(req.params.id, req.body);
    if (!result.ok) return res.status(result.code || 400).json(result);
    res.json(result);
  });

  router.delete('/:id', (req, res) => {
    const result = ctx.exerciseService.remove(req.params.id);
    if (!result.ok) return res.status(result.code || 400).json(result);
    res.json(result);
  });

  return router;
};