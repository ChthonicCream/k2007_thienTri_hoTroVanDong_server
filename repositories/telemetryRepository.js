'use strict';

const db = require('../db/database');

function insert(row) {
  db.prepare(`
    INSERT INTO telemetry (
      session_id, device_id, ts, state,
      motor1_speed, motor1_direction, motor1_running,
      motor2_speed, motor2_direction, motor2_running,
      exercise_id, cycle, total_cycles, step, phase,
      rssi, battery_pct, battery_voltage
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.sessionId ?? null,
    row.deviceId,
    row.ts,
    row.state ?? null,
    row.motor1Speed ?? null,
    row.motor1Direction ?? null,
    row.motor1Running === null || row.motor1Running === undefined ? null : (row.motor1Running ? 1 : 0),
    row.motor2Speed ?? null,
    row.motor2Direction ?? null,
    row.motor2Running === null || row.motor2Running === undefined ? null : (row.motor2Running ? 1 : 0),
    row.exerciseId ?? null,
    row.cycle ?? null,
    row.totalCycles ?? null,
    row.step ?? null,
    row.phase ?? null,
    row.rssi ?? null,
    row.batteryPct ?? null,
    row.batteryVoltage ?? null
  );
}

function listBySession(sessionId, { limit = 200, offset = 0 } = {}) {
  return db.prepare(`
    SELECT * FROM telemetry
    WHERE session_id = ?
    ORDER BY id DESC LIMIT ? OFFSET ?
  `).all(sessionId, Math.min(Math.max(Number(limit) || 200, 1), 2000), Math.max(Number(offset) || 0, 0));
}

function listBySessionAsc(sessionId, { limit = 20000 } = {}) {
  return db.prepare(`
    SELECT * FROM telemetry WHERE session_id = ? ORDER BY id ASC LIMIT ?
  `).all(sessionId, Math.min(Math.max(Number(limit) || 20000, 1), 50000));
}

function countBySession(sessionId) {
  return db.prepare('SELECT COUNT(*) AS c FROM telemetry WHERE session_id = ?').get(sessionId).c;
}

function listRecentByDevice(deviceId, { limit = 200, offset = 0 } = {}) {
  if (!deviceId) {
    return db.prepare(`SELECT * FROM telemetry ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(Math.min(Math.max(Number(limit) || 200, 1), 2000), Math.max(Number(offset) || 0, 0));
  }
  return db.prepare(`
    SELECT * FROM telemetry WHERE device_id = ? ORDER BY id DESC LIMIT ? OFFSET ?
  `).all(deviceId, Math.min(Math.max(Number(limit) || 200, 1), 2000), Math.max(Number(offset) || 0, 0));
}

function countByDevice(deviceId) {
  return db.prepare('SELECT COUNT(*) AS c FROM telemetry WHERE device_id = ?').get(deviceId).c;
}

function countAll() {
  return db.prepare('SELECT COUNT(*) AS c FROM telemetry').get().c;
}

function listHealthHistory(deviceId, { limit = 120 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 120, 1), 500);
  return db.prepare(`
    SELECT ts, rssi, battery_pct, battery_voltage
    FROM (
      SELECT id, ts, rssi, battery_pct, battery_voltage
      FROM telemetry
      WHERE device_id = ? AND (rssi IS NOT NULL OR battery_pct IS NOT NULL OR battery_voltage IS NOT NULL)
      ORDER BY id DESC
      LIMIT ?
    )
    ORDER BY id ASC
  `).all(deviceId, safeLimit);
}

module.exports = {
  insert,
  listBySession,
  listBySessionAsc,
  countBySession,
  listRecentByDevice,
  countByDevice,
  countAll,
  listHealthHistory
};
