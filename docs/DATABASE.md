# SQLite storage

Node's built-in SQLite driver uses WAL and foreign keys. The default file is `rehab.db`. Use [database configuration](readme.md#configuration) to select another file. [The schema and startup migrations](../db/database.js) are the column reference.

| Table | Role |
| --- | --- |
| `devices` | Registration, firmware/hardware/protocol versions, latest battery %, voltage, status, JSON capabilities and state, last-seen timestamps |
| `exercises`, `exercise_steps` | Exercise metadata and zero-based steps. Deleting an exercise cascades to its steps |
| `sessions` | Exercise lifecycle and cycle counts. Completion sets completed cycles to the total |
| `telemetry` | Samples linked to a device and, when available, a session (including `rssi`, `battery_pct`, `battery_voltage`). State, phase, step, or cycle changes bypass the sampling interval |
| `events`, `commands` | Lifecycle events, command payloads, acknowledgment status, and timestamps |
| `firmware`, `ota_updates` | Unique version and binary metadata, update history, progress, errors, and confirmed version |

Startup adds missing hardware and protocol columns to older device tables. When the exercise table is empty, the [seed](../db/seed.js) inserts `basic-knee-01` (10 cycles), `slow-recovery-01` (5), and `interval-knee-01` (8).

The firmware binary lives under `FIRMWARE_DIR/<id>/firmware.bin` (defaulting to `<DATA_DIR>/firmware` when `DATA_DIR` is set, otherwise `uploads/firmware`) and the database stores its checksum and metadata. Back up both stores to preserve OTA history and downloads.
