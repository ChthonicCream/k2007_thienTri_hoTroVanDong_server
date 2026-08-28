'use strict';

const db = require('../db/database');

function list({ limit = 100, offset = 0, deviceId, exerciseId, status } = {}) {
  const where = [];
  const params = [];
  if (deviceId) {
    where.push('device_id = ?');
    params.push(deviceId);
  }
  if (exerciseId) {
    where.push('exercise_id = ?');
    params.push(exerciseId);
  }
  if (status) {
    where.push('status = ?');
    params.push(status);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  params.push(Math.min(Math.max(Number(limit) || 100, 1), 500), Math.max(Number(offset) || 0, 0));
  return db.prepare(`
    SELECT s.*, e.name AS exercise_name
    FROM sessions s
    LEFT JOIN exercises e ON e.id = s.exercise_id
    ${whereSql}
    ORDER BY s.started_at DESC
    LIMIT ? OFFSET ?
  `).all(...params);
}

function count({ deviceId, exerciseId, status } = {}) {
  const where = [];
  const params = [];
  if (deviceId) {
    where.push('device_id = ?');
    params.push(deviceId);
  }
  if (exerciseId) {
    where.push('exercise_id = ?');
    params.push(exerciseId);
  }
  if (status) {
    where.push('status = ?');
    params.push(status);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return db.prepare(`SELECT COUNT(*) AS c FROM sessions ${whereSql}`).get(...params).c;
}

function get(id) {
  return db.prepare(`
    SELECT s.*, e.name AS exercise_name
    FROM sessions s LEFT JOIN exercises e ON e.id = s.exercise_id
    WHERE s.id = ?
  `).get(id) || null;
}

function insert(session) {
  db.prepare(`
    INSERT INTO sessions (id, device_id, exercise_id, started_at, status, total_cycles, completed_cycles)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(session.id, session.deviceId, session.exerciseId, session.startedAt, session.status, session.totalCycles, session.completedCycles || 0);
  return get(session.id);
}

function update(id, fields) {
  const sets = [];
  const params = [];
  for (const key of ['deviceId', 'exerciseId', 'status', 'endedAt', 'durationMs', 'totalCycles', 'completedCycles']) {
    if (fields[key] !== undefined) {
      sets.push(`${key} = ?`);
      params.push(fields[key]);
    }
  }
  if (!sets.length) return get(id);
  params.push(id);
  db.prepare(`UPDATE sessions SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return get(id);
}

function finish(id, status, endedAt, durationMs) {
  db.prepare('UPDATE sessions SET status = ?, ended_at = ?, duration_ms = ? WHERE id = ?').run(status, endedAt, durationMs, id);
  return get(id);
}

function getActiveForDevice(deviceId) {
  return db.prepare("SELECT * FROM sessions WHERE device_id = ? AND status IN ('RUNNING','PAUSED') ORDER BY started_at DESC LIMIT 1").get(deviceId) || null;
}

function setCompletedCycles(id, completedCycles) {
  db.prepare('UPDATE sessions SET completed_cycles = ? WHERE id = ?').run(completedCycles, id);
  return get(id);
}

module.exports = { list, count, get, insert, update, finish, getActiveForDevice, setCompletedCycles };