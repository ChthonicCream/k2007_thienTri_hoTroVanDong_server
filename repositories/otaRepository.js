'use strict';

const db = require('../db/database');
const { nowIso } = require('../utils/time');

const ACTIVE_STATUSES = ['PENDING', 'SENT', 'ACCEPTED', 'DOWNLOADING', 'VERIFYING', 'INSTALLING', 'REBOOTING'];

function list({ limit = 100, offset = 0, deviceId } = {}) {
  const params = [];
  let where = '';
  if (deviceId) {
    where = 'WHERE device_id = ?';
    params.push(deviceId);
  }
  params.push(Math.min(Math.max(Number(limit) || 100, 1), 500), Math.max(Number(offset) || 0, 0));
  return db.prepare(`
    SELECT o.*, f.version AS firmware_version, f.hardware_model AS firmware_hardware_model
    FROM ota_updates o
    LEFT JOIN firmware f ON f.id = o.firmware_id
    ${where}
    ORDER BY o.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params);
}

function get(id) {
  return db.prepare(`
    SELECT o.*, f.version AS firmware_version, f.hardware_model AS firmware_hardware_model
    FROM ota_updates o LEFT JOIN firmware f ON f.id = o.firmware_id
    WHERE o.id = ?
  `).get(id) || null;
}

function getByCommandId(commandId) {
  return db.prepare('SELECT * FROM ota_updates WHERE command_id = ?').get(commandId) || null;
}

function getActiveForDevice(deviceId) {
  const placeholders = ACTIVE_STATUSES.map(() => '?').join(', ');
  return db.prepare(
    `SELECT * FROM ota_updates WHERE device_id = ? AND status IN (${placeholders}) ORDER BY created_at DESC LIMIT 1`
  ).get(deviceId, ...ACTIVE_STATUSES) || null;
}

function getActiveForAnyFirmware(firmwareId) {
  const placeholders = ACTIVE_STATUSES.map(() => '?').join(', ');
  return db.prepare(
    `SELECT * FROM ota_updates WHERE firmware_id = ? AND status IN (${placeholders}) ORDER BY created_at DESC LIMIT 1`
  ).get(firmwareId, ...ACTIVE_STATUSES) || null;
}

function getLatestForDevice(deviceId) {
  return db.prepare(
    'SELECT * FROM ota_updates WHERE device_id = ? ORDER BY created_at DESC LIMIT 1'
  ).get(deviceId) || null;
}

function insert(rec) {
  const now = nowIso();
  db.prepare(
    `INSERT INTO ota_updates (id, command_id, device_id, firmware_id, from_version, to_version, status, progress, created_at, started_at)
     VALUES (?, ?, ?, ?, ?, ?, 'PENDING', 0, ?, ?)`
  ).run(rec.id, rec.commandId, rec.deviceId, rec.firmwareId, rec.fromVersion, rec.toVersion, now, now);
  return get(rec.id);
}

function update(id, fields) {
  const sets = [];
  const params = [];
  for (const key of [
    'command_id', 'status', 'progress', 'error_code', 'error_message', 'confirmed_firmware_version'
  ]) {
    if (fields[key] !== undefined) {
      sets.push(`${key} = ?`);
      params.push(fields[key]);
    }
  }
  if (fields.completedAt !== undefined) {
    sets.push('completed_at = ?');
    params.push(fields.completedAt);
  }
  if (!sets.length) return get(id);
  params.push(id);
  db.prepare(`UPDATE ota_updates SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return get(id);
}

module.exports = {
  ACTIVE_STATUSES,
  list,
  get,
  getByCommandId,
  getActiveForDevice,
  getActiveForAnyFirmware,
  getLatestForDevice,
  insert,
  update
};