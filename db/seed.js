'use strict';

const db = require('./database');
const withTransaction = require('./withTransaction');

const SEED_EXERCISES = [
  {
    id: 'basic-knee-01',
    name: 'Basic Knee Exercise',
    description:
      'Exercise cơ bản cho khớp gối: gấp - nghỉ - duỗi - nghỉ lặp lại theo chu kỳ. Dùng tốc độ vừa phải.',
    type: 'recovery',
    cycles: 10,
    steps: [
      { phase: 'FORWARD', direction: 'FORWARD', speed: 100, durationMs: 3000 },
      { phase: 'REST', direction: 'STOP', speed: 0, durationMs: 1000 },
      { phase: 'REVERSE', direction: 'REVERSE', speed: 100, durationMs: 3000 },
      { phase: 'REST', direction: 'STOP', speed: 0, durationMs: 1000 }
    ]
  },
  {
    id: 'slow-recovery-01',
    name: 'Slow Recovery',
    description:
      'Tốc độ chậm, thời gian nghỉ dài. Phù hợp giai đoạn đầu phục hồi, tránh gắng sức.',
    type: 'recovery',
    cycles: 5,
    steps: [
      { phase: 'FORWARD', direction: 'FORWARD', speed: 60, durationMs: 5000 },
      { phase: 'REST', direction: 'STOP', speed: 0, durationMs: 2500 },
      { phase: 'REVERSE', direction: 'REVERSE', speed: 60, durationMs: 5000 },
      { phase: 'REST', direction: 'STOP', speed: 0, durationMs: 2500 }
    ]
  },
  {
    id: 'interval-knee-01',
    name: 'Interval Knee',
    description:
      'Chu kỳ nhanh - chậm xen kẽ để tăng dần khả năng vận động theo thời gian.',
    type: 'interval',
    cycles: 8,
    steps: [
      { phase: 'FORWARD', direction: 'FORWARD', speed: 120, durationMs: 2500 },
      { phase: 'REST', direction: 'STOP', speed: 0, durationMs: 2000 },
      { phase: 'REVERSE', direction: 'REVERSE', speed: 120, durationMs: 2500 },
      { phase: 'REST', direction: 'STOP', speed: 0, durationMs: 2000 },
      { phase: 'FORWARD', direction: 'FORWARD', speed: 80, durationMs: 3500 },
      { phase: 'REST', direction: 'STOP', speed: 0, durationMs: 1500 },
      { phase: 'REVERSE', direction: 'REVERSE', speed: 80, durationMs: 3500 },
      { phase: 'REST', direction: 'STOP', speed: 0, durationMs: 1500 }
    ]
  }
];

function seed() {
  const now = new Date().toISOString();
  const insertExercise = db.prepare(
    'INSERT INTO exercises (id, name, description, type, cycles, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const insertStep = db.prepare(
    'INSERT INTO exercise_steps (exercise_id, step_index, phase, direction, speed, duration_ms) VALUES (?, ?, ?, ?, ?, ?)'
  );

  withTransaction(db, () => {
    const count = db.prepare('SELECT COUNT(*) AS c FROM exercises').get().c;
    if (count > 0) return;
    for (const ex of SEED_EXERCISES) {
      insertExercise.run(ex.id, ex.name, ex.description, ex.type, ex.cycles, now, now);
      ex.steps.forEach((step, i) => {
        insertStep.run(ex.id, i, step.phase, step.direction, step.speed, step.durationMs);
      });
    }
  });
}

seed();

module.exports = db;
