'use strict';

const db = require('../db/database');
const { nowIso } = require('../utils/time');

function insert(command) {
  db.prepare(`
    INSERT INTO commands (id, device_id, session_id, type, status, payload, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(command.id, command.deviceId ?? null, command.sessionId ?? null, command.type, command.status, command.payload || null, command.createdAt);
  return get(command.id);
}

function get(id) {
  return db.prepare('SELECT * FROM commands WHERE id = ?').get(id) || null;
}

function updateStatus(id, status, extra = {}) {
  const sets = ['status = ?'];
  const params = [status];
  if (extra.sentAt !== undefined) {
    sets.push('sent_at = ?');
    params.push(extra.sentAt);
  }
  if (extra.ackedAt !== undefined) {
    sets.push('acked_at = ?');
    params.push(extra.ackedAt);
  }
  if (extra.rejectedReason !== undefined) {
    sets.push('rejected_reason = ?');
    params.push(extra.rejectedReason);
  }
  params.push(id);
  db.prepare(`UPDATE commands SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return get(id);
}

module.exports = { insert, get, updateStatus };