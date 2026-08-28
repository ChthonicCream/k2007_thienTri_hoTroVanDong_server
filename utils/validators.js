'use strict';

const C = require('./constants');

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isInteger(v) {
  return typeof v === 'number' && Number.isInteger(v);
}

function checkSpeed(v) {
  if (!isInteger(v) || v < C.SPEED.MIN || v > C.SPEED.MAX) {
    return { ok: false, error: `speed must be an integer in [${C.SPEED.MIN}, ${C.SPEED.MAX}]` };
  }
  return { ok: true };
}

function checkDirection(v) {
  if (!Object.prototype.hasOwnProperty.call(C.DIRECTIONS, v)) {
    return { ok: false, error: `direction must be one of ${Object.values(C.DIRECTIONS).join(', ')}` };
  }
  return { ok: true };
}

function checkPhase(v) {
  if (!Object.prototype.hasOwnProperty.call(C.PHASES, v)) {
    return { ok: false, error: `phase must be one of ${Object.values(C.PHASES).join(', ')}` };
  }
  return { ok: true };
}

function checkDurationMs(v) {
  if (!isInteger(v) || v < C.LIMITS.MIN_DURATION_MS || v > C.LIMITS.MAX_DURATION_MS) {
    return { ok: false, error: `durationMs must be an integer in [${C.LIMITS.MIN_DURATION_MS}, ${C.LIMITS.MAX_DURATION_MS}]` };
  }
  return { ok: true };
}

function checkCycles(v) {
  if (!isInteger(v) || v < C.LIMITS.MIN_CYCLES || v > C.LIMITS.MAX_CYCLES) {
    return { ok: false, error: `cycles must be an integer in [${C.LIMITS.MIN_CYCLES}, ${C.LIMITS.MAX_CYCLES}]` };
  }
  return { ok: true };
}

function checkStep(step, index) {
  const where = `step[${index}]`;
  if (!isPlainObject(step)) return { ok: false, error: `${where} must be an object` };
  if (step.phase === undefined && step.direction === undefined) {
    return { ok: false, error: `${where} requires phase or direction` };
  }
  const phase = step.phase || step.direction;
  const direction = step.direction || (phase === 'REST' ? 'STOP' : phase);
  let r = checkPhase(phase);
  if (!r.ok) return r;
  r = checkDirection(direction);
  if (!r.ok) return r;
  const speed = step.speed === undefined ? (direction === 'STOP' ? 0 : C.SPEED.MAX) : step.speed;
  r = checkSpeed(speed);
  if (!r.ok) return r;
  if (direction === 'STOP' && speed !== 0) {
    return { ok: false, error: `${where}: speed must be 0 when direction is STOP` };
  }
  let durationMs = step.durationMs;
  if (durationMs === undefined) {
    durationMs = { FORWARD: 3000, REVERSE: 3000, REST: 1000, STOP: 1000 }[phase] || 1000;
  }
  r = checkDurationMs(durationMs);
  if (!r.ok) return r;
  return { ok: true, value: { phase, direction, speed, durationMs } };
}

function validateSteps(steps) {
  if (!Array.isArray(steps) || steps.length < C.LIMITS.MIN_STEPS || steps.length > C.LIMITS.MAX_STEPS) {
    return { ok: false, error: `steps must be an array of ${C.LIMITS.MIN_STEPS}..${C.LIMITS.MAX_STEPS} items` };
  }
  const out = [];
  for (let i = 0; i < steps.length; i++) {
    const r = checkStep(steps[i], i);
    if (!r.ok) return r;
    out.push(r.value);
  }
  return { ok: true, value: out };
}

function validateExercise(body, { partial = false } = {}) {
  if (!isPlainObject(body)) return { ok: false, error: 'invalid body' };

  if (!partial || body.name !== undefined) {
    if (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.trim().length > 100) {
      return { ok: false, error: 'name must be a string of 2..100 chars' };
    }
  }

  const idOk = !body.id || (typeof body.id === 'string' && /^[a-z0-9][a-z0-9-]{0,49}$/.test(body.id));
  if (!idOk) return { ok: false, error: 'id must be a slug (lowercase letters, digits, dashes, 1..50 chars)' };

  if (!partial || body.cycles !== undefined) {
    const r = checkCycles(body.cycles);
    if (!r.ok) return r;
  }

  let steps = null;
  if (body.steps !== undefined) {
    const r = validateSteps(body.steps);
    if (!r.ok) return r;
    steps = r.value;
  }

  if (body.description !== undefined && typeof body.description !== 'string') {
    return { ok: false, error: 'description must be a string' };
  }
  if (body.type !== undefined && typeof body.type !== 'string') {
    return { ok: false, error: 'type must be a string' };
  }

  return {
    ok: true,
    value: {
      id: body.id || null,
      name: body.name !== undefined ? body.name.trim() : undefined,
      description: body.description !== undefined ? (body.description || '') : undefined,
      type: body.type !== undefined ? (body.type || 'custom') : undefined,
      cycles: body.cycles !== undefined ? body.cycles : undefined,
      steps
    }
  };
}

function validateManual(body) {
  if (!isPlainObject(body)) return { ok: false, error: 'invalid body' };

  let motor = body.motor;
  if (motor === undefined) motor = 1;

  let motors;
  if (typeof motor === 'number') {
    if (!Number.isInteger(motor) || motor < 1 || motor > C.MOTOR.COUNT) {
      return { ok: false, error: `motor must be 1..${C.MOTOR.COUNT} or "all"` };
    }
    motors = [motor];
  } else if (motor === 'all') {
    motors = [1, 2];
  } else {
    return { ok: false, error: `motor must be 1..${C.MOTOR.COUNT} or "all"` };
  }

  const dirRes = checkDirection(body.direction);
  if (!dirRes.ok) return dirRes;
  if (body.direction === 'STOP') {
    return { ok: true, value: { motors, direction: 'STOP', speed: 0 } };
  }
  const speedRes = checkSpeed(body.speed);
  if (!speedRes.ok) return speedRes;
  return { ok: true, value: { motors, direction: body.direction, speed: body.speed } };
}

function validateExerciseId(v) {
  return typeof v === 'string' && v.length >= 1 && v.length <= 64;
}

module.exports = { validateExercise, validateManual, validateExerciseId, validateSteps, checkSpeed, checkDirection, isPlainObject, isInteger };