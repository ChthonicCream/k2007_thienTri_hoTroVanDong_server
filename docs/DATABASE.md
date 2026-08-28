# Database Schema

SQLite via `better-sqlite3` (WAL mode, foreign keys ON). File: `rehab.db` (override with `DB_PATH` / `DATA_DIR` env). To reset: delete the file (schema auto-creates + `db/seed.js` seeds exercises).

## devices
| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | e.g. `dev-01` |
| name | TEXT | |
| firmware_version | TEXT | reported by device on connect; **overwritten by OTA confirmation** |
| hardware_model | TEXT | reported on connect; used for OTA compatibility (auto-migrated column) |
| protocol_version | TEXT | reported on connect; used for OTA compatibility (auto-migrated column) |
| status | TEXT | ONLINE / OFFLINE / ERROR |
| capabilities | TEXT | JSON string (e.g. `{"motors":2}`) |
| current_state | TEXT | JSON string (motors, state, cycle...) |
| connected_at / disconnected_at / last_seen | TEXT | ISO timestamps |

## exercises
| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | slug id, e.g. `basic-knee-01` |
| name | TEXT | required |
| description | TEXT | |
| type | TEXT | default `custom` |
| cycles | INTEGER | 1..999 |
| created_at / updated_at | TEXT | |

## exercise_steps
| Column | Type | Notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| exercise_id | TEXT FK → exercises, ON DELETE CASCADE | |
| step_index | INTEGER | 0-based ordering |
| phase | TEXT | FORWARD / REVERSE / REST / STOP |
| direction | TEXT | FORWARD / REVERSE / STOP |
| speed | INTEGER | 0..255 |
| duration_ms | INTEGER | 100..600000 |

## sessions
| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | `ses_...` |
| device_id | TEXT | |
| exercise_id | TEXT | |
| started_at | TEXT | |
| ended_at | TEXT | |
| status | TEXT | RUNNING / PAUSED / COMPLETED / STOPPED / EMERGENCY_STOP / ERROR |
| duration_ms | INTEGER | set on finish |
| total_cycles | INTEGER | from exercise |
| completed_cycles | INTEGER | tracked via telemetry cycle; set to total on EXERCISE_COMPLETED |

## telemetry
Sampled (default every 500ms) + always on phase/cycle/state change.
| Column | Type | Notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| session_id | TEXT | nullable (free telemetry) |
| device_id | TEXT NOT NULL | |
| ts | TEXT | ISO timestamp |
| state | TEXT | READY / MANUAL / EXERCISE / ERROR |
| motor1_speed / motor2_speed | INTEGER | 0..255 |
| motor1_direction / motor2_direction | TEXT | |
| motor1_running / motor2_running | INTEGER | 0/1 |
| exercise_id | TEXT | |
| cycle / total_cycles | INTEGER | exercise progress |
| step | INTEGER | |
| phase | TEXT | FORWARD / REVERSE / REST |

## events
| Column | Type | Notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| device_id / session_id | TEXT | |
| ts | TEXT | |
| type | TEXT | EXERCISE_STARTED, EXERCISE_PAUSED, EXERCISE_RESUMED, EXERCISE_STOPPED, EXERCISE_COMPLETED, EMERGENCY_STOP, ERROR, HEARTBEAT, ... |
| data | TEXT | JSON string |

## commands
| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | `cmd_...` |
| device_id / session_id | TEXT | |
| type | TEXT | EXERCISE_START, EXERCISE_PAUSE, MANUAL_CONTROL, MOTOR_STOP, EMERGENCY_STOP, ... |
| status | TEXT | PENDING / SENT / ACKED / EXECUTED / REJECTED / TIMEOUT |
| payload | TEXT | JSON string sent to device |
| created_at / sent_at / acked_at | TEXT | |
| rejected_reason | TEXT | |

## firmware (OTA)
| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | `fw_<uuid>` |
| version | TEXT UNIQUE | semver `major.minor.patch`; duplicates rejected (immutable records) |
| filename | TEXT | original upload name |
| size | INTEGER | bytes |
| sha256 | TEXT | computed server-side from the uploaded buffer |
| release_notes | TEXT | |
| hardware_model / protocol_version | TEXT | optional compatibility tags (empty = compatible with all) |
| status | TEXT | ACTIVE |
| created_at / updated_at | TEXT | |

Binary stored at `uploads/firmware/<id>/firmware.bin` (env `FIRMWARE_DIR`), not in DB.

## ota_updates (OTA)
| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | `ota_<uuid>` |
| command_id | TEXT | links to the `ota:start` command row |
| device_id / firmware_id | TEXT | |
| from_version / to_version | TEXT | device version before / target version |
| status | TEXT | PENDING / SENT / ACCEPTED / DOWNLOADING / VERIFYING / INSTALLING / REBOOTING / SUCCESS / FAILED / TIMEOUT |
| progress | INTEGER | 0-100 |
| error_code / error_message | TEXT | e.g. `OTA_HASH_MISMATCH`, `OTA_TIMEOUT`, `OTA_REVERTED` |
| confirmed_firmware_version | TEXT | set when the reconnected device reports the new version |
| started_at / completed_at / created_at | TEXT | |

## Seed data (`db/seed.js`)Runs at boot when the exercises table is empty:
- `basic-knee-01` — 10 cycles, 4 steps (FWD→REST→REV→REST)
- `slow-recovery-01` — 5 cycles, low speed 40
- `interval-knee-01` — 8 cycles, interval speed 0/140