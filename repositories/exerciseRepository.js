'use strict';

const db = require('../db/database');
const withTransaction = require('../db/withTransaction');
const { nowIso } = require('../utils/time');

function list() {
  return db.prepare(`
    SELECT e.*,
      (SELECT COUNT(*) FROM exercise_steps s WHERE s.exercise_id = e.id) AS step_count
    FROM exercises e ORDER BY e.created_at ASC
  `).all();
}

function get(id) {
  return db.prepare('SELECT * FROM exercises WHERE id = ?').get(id) || null;
}

function getSteps(exerciseId) {
  return db.prepare('SELECT * FROM exercise_steps WHERE exercise_id = ? ORDER BY step_index ASC').all(exerciseId);
}

function getWithSteps(id) {
  const ex = get(id);
  if (!ex) return null;
  return { ...ex, steps: getSteps(id) };
}

function insert(exercise, steps) {
  const now = nowIso();
  const insertEx = db.prepare(
    'INSERT INTO exercises (id, name, description, type, cycles, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const insertStep = db.prepare(
    'INSERT INTO exercise_steps (exercise_id, step_index, phase, direction, speed, duration_ms) VALUES (?, ?, ?, ?, ?, ?)'
  );
  withTransaction(db, () => {
    insertEx.run(exercise.id, exercise.name, exercise.description, exercise.type, exercise.cycles, now, now);
    steps.forEach((step, i) => insertStep.run(exercise.id, i, step.phase, step.direction, step.speed, step.durationMs));
  });
  return getWithSteps(exercise.id);
}

function update(id, fields, steps) {
  const now = nowIso();
  const sets = ['updated_at = ?'];
  const params = [now];
  for (const key of ['name', 'description', 'type', 'cycles']) {
    if (fields[key] !== undefined) {
      sets.push(`${key} = ?`);
      params.push(fields[key]);
    }
  }
  params.push(id);
  withTransaction(db, () => {
    db.prepare(`UPDATE exercises SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    if (Array.isArray(steps)) {
      db.prepare('DELETE FROM exercise_steps WHERE exercise_id = ?').run(id);
      const insertStep = db.prepare(
        'INSERT INTO exercise_steps (exercise_id, step_index, phase, direction, speed, duration_ms) VALUES (?, ?, ?, ?, ?, ?)'
      );
      steps.forEach((step, i) => insertStep.run(id, i, step.phase, step.direction, step.speed, step.durationMs));
    }
  });
  return getWithSteps(id);
}

function remove(id) {
  db.prepare('DELETE FROM exercises WHERE id = ?').run(id);
}

module.exports = { list, get, getSteps, getWithSteps, insert, update, remove };
