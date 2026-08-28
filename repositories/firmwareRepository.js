'use strict';

const db = require('../db/database');
const { nowIso } = require('../utils/time');

function mapRow(r) {
  if (!r) return null;
  return { ...r };
}

function list() {
  return db.prepare('SELECT * FROM firmware ORDER BY created_at DESC').all().map(mapRow);
}

function get(id) {
  return mapRow(db.prepare('SELECT * FROM firmware WHERE id = ?').get(id));
}

function getByVersion(version) {
  return mapRow(db.prepare('SELECT * FROM firmware WHERE version = ?').get(version));
}

function insert(fw) {
  const now = nowIso();
  db.prepare(
    `INSERT INTO firmware (id, version, filename, size, sha256, release_notes, hardware_model, protocol_version, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
  ).run(fw.id, fw.version, fw.filename, fw.size, fw.sha256, fw.releaseNotes, fw.hardwareModel, fw.protocolVersion, now, now);
  return get(fw.id);
}

function update(id, fields) {
  const sets = ['updated_at = ?'];
  const params = [nowIso()];
  for (const key of ['release_notes', 'hardware_model', 'protocol_version', 'status']) {
    if (fields[key] !== undefined) {
      sets.push(`${key} = ?`);
      params.push(fields[key]);
    }
  }
  params.push(id);
  db.prepare(`UPDATE firmware SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return get(id);
}

function remove(id) {
  db.prepare('DELETE FROM firmware WHERE id = ?').run(id);
}

module.exports = { list, get, getByVersion, insert, update, remove };