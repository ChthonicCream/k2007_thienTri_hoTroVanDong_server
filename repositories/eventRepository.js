'use strict';

const db = require('../db/database');
const { nowIso } = require('../utils/time');

function insert(row) {
  db.prepare('INSERT INTO events (device_id, session_id, ts, type, data) VALUES (?, ?, ?, ?, ?)').run(
    row.deviceId ?? null,
    row.sessionId ?? null,
    row.ts || nowIso(),
    row.type,
    row.data ? JSON.stringify(row.data) : null
  );
  return db.prepare('SELECT * FROM events WHERE ts = ? ORDER BY id DESC LIMIT 1').get(row.ts || nowIso());
}

function lastId() {
  return db.prepare('SELECT MAX(id) AS m FROM events').get().m || 0;
}

function listBySession(sessionId) {
  return db.prepare('SELECT * FROM events WHERE session_id = ? ORDER BY id ASC').all(sessionId);
}

function listByDevice(deviceId, { limit = 200 } = {}) {
  return db.prepare('SELECT * FROM events WHERE device_id = ? ORDER BY id DESC LIMIT ?').all(
    deviceId,
    Math.min(Math.max(Number(limit) || 200, 1), 2000)
  );
}

function countByType(types) {
  const marks = types.map(() => '?').join(',');
  const rows = db.prepare(`SELECT type, COUNT(*) AS c FROM events WHERE type IN (${marks}) GROUP BY type`).all(...types);
  const map = {};
  for (const r of rows) map[r.type] = r.c;
  return map;
}

module.exports = { insert, lastId, listBySession, listByDevice, countByType };