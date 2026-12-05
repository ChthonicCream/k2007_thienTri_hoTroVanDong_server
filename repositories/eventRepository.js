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
}

function listBySession(sessionId) {
  return db.prepare('SELECT * FROM events WHERE session_id = ? ORDER BY id ASC').all(sessionId);
}

module.exports = { insert, listBySession };