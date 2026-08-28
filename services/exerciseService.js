'use strict';

const validators = require('../utils/validators');
const { newId } = require('../utils/id');
const { nowIso } = require('../utils/time');

module.exports = function createExerciseService(ctx) {
  const { logger, exerciseRepository } = ctx;

  function list() {
    return exerciseRepository.list();
  }

  function get(id) {
    return exerciseRepository.getWithSteps(id);
  }

  function create(body) {
    const v = validators.validateExercise(body || {});
    if (!v.ok) return { ok: false, code: 400, error: v.error };
    const id = v.value.id || newId('ex');
    const exercise = exerciseRepository.insert(
      {
        id,
        name: v.value.name,
        description: v.value.description || '',
        type: v.value.type || 'custom',
        cycles: v.value.cycles
      },
      v.value.steps
    );
    logger.info(`exercise ${id} created`);
    return { ok: true, exercise };
  }

  function update(id, body) {
    const existing = exerciseRepository.get(id);
    if (!existing) return { ok: false, code: 404, error: 'Exercise not found' };
    const merged = { ...(existing || {}), ...(body || {}) };
    merged.id = existing.id;
    merged.name = body.name !== undefined ? body.name : existing.name;
    merged.description = body.description !== undefined ? body.description : existing.description;
    merged.type = body.type !== undefined ? body.type : existing.type;
    merged.cycles = body.cycles !== undefined ? body.cycles : existing.cycles;
    merged.steps = body.steps !== undefined ? body.steps : existing.steps ? exerciseRepository.getSteps(id) : null;

    const v = validators.validateExercise(merged);
    if (!v.ok) return { ok: false, code: 400, error: v.error };
    const exercise = exerciseRepository.update(
      id,
      {
        name: v.value.name,
        description: v.value.description || '',
        type: v.value.type || 'custom',
        cycles: v.value.cycles,
        updatedAt: nowIso()
      },
      v.value.steps
    );
    logger.info(`exercise ${id} updated`);
    return { ok: true, exercise };
  }

  function remove(id) {
    const existing = exerciseRepository.get(id);
    if (!existing) return { ok: false, code: 404, error: 'Exercise not found' };
    exerciseRepository.remove(id);
    logger.info(`exercise ${id} deleted`);
    return { ok: true };
  }

  return { list, get, create, update, remove };
};