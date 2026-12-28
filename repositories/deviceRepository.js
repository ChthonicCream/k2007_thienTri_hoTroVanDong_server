'use strict';

const db = require('../db/database');
const { nowIso } = require('../utils/time');
const C = require('../utils/constants');

function list() {
  const rows = db.prepare('SELECT * FROM devices ORDER BY last_seen DESC').all();
  return rows.map((r) => withParsed(r));
}

function get(id) {
  const row = db.prepare('SELECT * FROM devices WHERE id = ?').get(id);
  return row ? withParsed(row) : null;
}

function registerIfMissing(id, meta) {
  const now = nowIso();
  const existing = db.prepare('SELECT * FROM devices WHERE id = ?').get(id);
  if (existing) {
    db.prepare(
      'UPDATE devices SET name = COALESCE(?, name), firmware_version = COALESCE(?, firmware_version), hardware_model = COALESCE(?, hardware_model), protocol_version = COALESCE(?, protocol_version), capabilities = ?, status = ?, current_state = ?, last_seen = ?, disconnected_at = NULL WHERE id = ?'
    ).run(
      meta.name || null,
      meta.firmwareVersion || null,
      meta.hardwareModel || null,
      meta.protocolVersion || null,
      JSON.stringify(meta.capabilities || existing.capabilitiesParsed || {}),
      C.DEVICE_STATUS.ONLINE,
      JSON.stringify(meta.currentState || existing.currentStateParsed || {}),
      now,
      id
    );
  } else {
    db.prepare(
      'INSERT INTO devices (id, name, firmware_version, hardware_model, protocol_version, status, capabilities, current_state, connected_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      id,
      meta.name || id,
      meta.firmwareVersion || '',
      meta.hardwareModel || '',
      meta.protocolVersion || '',
      C.DEVICE_STATUS.ONLINE,
      JSON.stringify(meta.capabilities || {}),
      JSON.stringify(meta.currentState || {}),
      now,
      now
    );
  }
  return get(id);
}

function updateStatus(id, status, extra = {}) {
  const now = extra.lastSeen || nowIso();
  const sets = ['status = ?', 'last_seen = ?'];
  const params = [status, now];
  if (extra.connectedAt !== undefined) {
    sets.push('connected_at = ?');
    params.push(extra.connectedAt);
  }
  if (extra.disconnectedAt !== undefined) {
    sets.push('disconnected_at = ?');
    params.push(extra.disconnectedAt);
  }
  if (extra.name !== undefined) {
    sets.push('name = ?');
    params.push(extra.name);
  }
  if (extra.firmwareVersion !== undefined) {
    sets.push('firmware_version = ?');
    params.push(extra.firmwareVersion);
  }
  params.push(id);
  db.prepare(`UPDATE devices SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return get(id);
}

function updateCurrentState(id, currentState, lastSeen) {
  db.prepare('UPDATE devices SET current_state = ?, last_seen = ? WHERE id = ?').run(
    JSON.stringify(currentState || {}),
    lastSeen || nowIso(),
    id
  );
  return get(id);
}

function updateBattery(id, { batteryPct, batteryVoltage } = {}) {
  const sets = [];
  const params = [];
  if (batteryPct !== undefined && batteryPct !== null) {
    sets.push('battery_pct = ?');
    params.push(batteryPct);
  }
  if (batteryVoltage !== undefined && batteryVoltage !== null) {
    sets.push('battery_voltage = ?');
    params.push(batteryVoltage);
  }
  if (!sets.length) return get(id);
  params.push(id);
  db.prepare(`UPDATE devices SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return get(id);
}

function setAllOffline() {
  db.prepare("UPDATE devices SET status = ?, disconnected_at = ? WHERE status != ?").run(
    C.DEVICE_STATUS.OFFLINE,
    nowIso(),
    C.DEVICE_STATUS.OFFLINE
  );
}

function withParsed(row) {
  const out = { ...row };
  try {
    out.capabilities = JSON.parse(row.capabilities || '{}');
  } catch {
    out.capabilities = {};
  }
  try {
    out.currentState = JSON.parse(row.current_state || '{}');
  } catch {
    out.currentState = {};
  }
  delete out.capabilitiesRaw;
  out.capabilities_raw = row.capabilities;
  out.current_state_raw = row.current_state;
  return out;
}

module.exports = { list, get, registerIfMissing, updateStatus, updateCurrentState, updateBattery, setAllOffline };