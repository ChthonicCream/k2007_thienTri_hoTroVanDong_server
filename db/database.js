'use strict';

const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const withTransaction = require('./withTransaction');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..');
const dbPath = process.env.DB_PATH || path.join(dataDir, 'rehab.db');

if (!fs.existsSync(path.dirname(dbPath))) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
}

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS devices (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL DEFAULT '',
  firmware_version TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'OFFLINE',
  capabilities     TEXT NOT NULL DEFAULT '{}',
  current_state    TEXT NOT NULL DEFAULT '{}',
  connected_at     TEXT,
  disconnected_at  TEXT,
  last_seen        TEXT
);

CREATE TABLE IF NOT EXISTS exercises (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type        TEXT NOT NULL DEFAULT 'custom',
  cycles      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exercise_steps (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  exercise_id TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  step_index  INTEGER NOT NULL,
  phase       TEXT NOT NULL,
  direction   TEXT NOT NULL,
  speed       INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_exercise_steps_exercise ON exercise_steps(exercise_id);

CREATE TABLE IF NOT EXISTS sessions (
  id               TEXT PRIMARY KEY,
  device_id        TEXT,
  exercise_id      TEXT,
  started_at       TEXT NOT NULL,
  ended_at         TEXT,
  status           TEXT NOT NULL DEFAULT 'RUNNING',
  duration_ms      INTEGER,
  total_cycles     INTEGER,
  completed_cycles INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sessions_device   ON sessions(device_id);
CREATE INDEX IF NOT EXISTS idx_sessions_started  ON sessions(started_at);
CREATE INDEX IF NOT EXISTS idx_sessions_status   ON sessions(status);

CREATE TABLE IF NOT EXISTS telemetry (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id      TEXT,
  device_id       TEXT NOT NULL,
  ts              TEXT NOT NULL,
  state           TEXT,
  motor1_speed    INTEGER,
  motor1_direction TEXT,
  motor1_running  INTEGER,
  motor2_speed    INTEGER,
  motor2_direction TEXT,
  motor2_running  INTEGER,
  exercise_id     TEXT,
  cycle           INTEGER,
  total_cycles    INTEGER,
  step            INTEGER,
  phase           TEXT
);
CREATE INDEX IF NOT EXISTS idx_telemetry_session ON telemetry(session_id);
CREATE INDEX IF NOT EXISTS idx_telemetry_device  ON telemetry(device_id);
CREATE INDEX IF NOT EXISTS idx_telemetry_ts      ON telemetry(ts);

CREATE TABLE IF NOT EXISTS events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id  TEXT,
  session_id TEXT,
  ts         TEXT NOT NULL,
  type       TEXT NOT NULL,
  data       TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id);
CREATE INDEX IF NOT EXISTS idx_events_device  ON events(device_id);
CREATE INDEX IF NOT EXISTS idx_events_ts      ON events(ts);

CREATE TABLE IF NOT EXISTS commands (
  id              TEXT PRIMARY KEY,
  device_id       TEXT,
  session_id      TEXT,
  type            TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'PENDING',
  payload         TEXT,
  created_at      TEXT NOT NULL,
  sent_at         TEXT,
  acked_at        TEXT,
  rejected_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_commands_device ON commands(device_id);
CREATE INDEX IF NOT EXISTS idx_commands_status ON commands(status);

CREATE TABLE IF NOT EXISTS firmware (
  id               TEXT PRIMARY KEY,
  version          TEXT NOT NULL UNIQUE,
  filename         TEXT NOT NULL,
  size             INTEGER NOT NULL,
  sha256           TEXT NOT NULL,
  release_notes    TEXT NOT NULL DEFAULT '',
  hardware_model   TEXT NOT NULL DEFAULT '',
  protocol_version TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_firmware_version ON firmware(version);

CREATE TABLE IF NOT EXISTS ota_updates (
  id                       TEXT PRIMARY KEY,
  command_id               TEXT,
  device_id                TEXT NOT NULL,
  firmware_id              TEXT NOT NULL,
  from_version             TEXT,
  to_version               TEXT NOT NULL,
  status                   TEXT NOT NULL DEFAULT 'PENDING',
  progress                 INTEGER NOT NULL DEFAULT 0,
  error_code               TEXT,
  error_message            TEXT,
  started_at               TEXT,
  completed_at             TEXT,
  created_at               TEXT NOT NULL,
  confirmed_firmware_version TEXT
);
CREATE INDEX IF NOT EXISTS idx_ota_device ON ota_updates(device_id);
CREATE INDEX IF NOT EXISTS idx_ota_status ON ota_updates(status);
CREATE INDEX IF NOT EXISTS idx_ota_created ON ota_updates(created_at);
`);

// lightweight migrations for columns added after the initial schema
withTransaction(db, () => {
  function ensureColumn(table, column, ddl) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    }
  }
  ensureColumn('devices', 'hardware_model', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('devices', 'protocol_version', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('devices', 'battery_pct', 'REAL');
  ensureColumn('devices', 'battery_voltage', 'REAL');
  ensureColumn('telemetry', 'rssi', 'INTEGER');
  ensureColumn('telemetry', 'battery_pct', 'REAL');
  ensureColumn('telemetry', 'battery_voltage', 'REAL');
});

module.exports = db;
