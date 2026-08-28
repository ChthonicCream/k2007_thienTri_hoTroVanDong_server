# Socket.IO Events

Two namespaces: `/device` (ESP32) and `/` (browser frontend).

## ESP32 ↔ Backend (`/device`)

### ESP32 → Backend
| Event | Payload |
|---|---|
| `device_connected` | `{ id, name?, firmwareVersion?, capabilities? }` — registers/updates device, marks ONLINE, emits `device:status` to web |
| `device_heartbeat` | `{ id }` or `{}` (uses socket auth) — refreshes `last_seen` |
| `device_telemetry` | `{ deviceId?, sessionId?, state, motor1Speed, motor1Direction, motor1Running, motor2Speed, motor2Direction, motor2Running, exerciseId?, cycle?, totalCycles?, step?, phase?, rssi? }` — persisted + forwarded to web |
| `device_event` | `{ sessionId?, type, data? }` where `type ∈ { EXERCISE_STARTED, EXERCISE_PAUSED, EXERCISE_RESUMED, EXERCISE_STOPPED, EXERCISE_COMPLETED, EMERGENCY_STOP, ERROR, ... }` |
| `device_ack` | `{ commandId, status: "ack" }` — confirms a backend command was executed |
| `device_error` | `{ commandId?, code?, message? }` — recorded as command/event failure |

### Backend → ESP32
| Event | Payload |
|---|---|
| `exercise:start` | `{ commandId, exerciseId, cycles, steps: [{ phase, direction, speed, durationMs }], sessionId }` |
| `exercise:pause` | `{ commandId }` |
| `exercise:resume` | `{ commandId }` |
| `exercise:stop` | `{ commandId }` |
| `motor:control` | `{ commandId, motor, direction, speed }` |
| `motor:stop` | `{ commandId, motor? }` |
| `emergency:stop` | `{ commandId, reason }` |

**Auth:** ESP32 may pass `auth: { deviceId }` at connection for server-side identification.
Every delivered command waits for `device_ack`; on timeout (default `COMMAND_TIMEOUT_MS`=5000ms) it is
marked `TIMEOUT` and broadcast to the web UI. Device marked `OFFLINE` after `DEVICE_TIMEOUT_MS`=15000ms
without a heartbeat/telemetry.

## Frontend ↔ Backend (`/`)

### Frontend → Backend (commands, camelCase event)
| Event | Payload | Ack |
|---|---|---|
| `command:manual` | `{ commandId, deviceId, motor, direction, speed }` | `{ ok, commandId, ... }` |
| `exercise:start` | `{ commandId, deviceId, exerciseId }` | `{ ok, session: {...} }` |
| `exercise:pause` | `{ commandId, deviceId }` | `{ ok }` |
| `exercise:resume` | `{ commandId, deviceId }` | `{ ok }` |
| `exercise:stop` | `{ commandId, deviceId }` | `{ ok }` |
| `stop` | `{ commandId, deviceId }` | `{ ok }` |
| `emergency_stop` | `{ commandId, deviceId, reason? }` | `{ ok }` |

`commandId` is optional client-side but recommended for correlating `device:ack`.

### Backend → Frontend (state, kebab-case event)
| Event | Payload |
|---|---|
| `device:status` | full device object (status `ONLINE` / `OFFLINE` / `ERROR`) |
| `device:telemetry` | normalized telemetry sample (as received, always includes `deviceId`, `ts`) |
| `device:event` | `{ deviceId, sessionId?, type, data?, ts }` |
| `device:ack` | `{ commandId, status: "SENT"|"ACKED"|"TIMEOUT"|"REJECTED", ... }` |
| `exercise:started` | `{ deviceId, exerciseId, sessionId? }` |
| `exercise:updated` | `{ deviceId, cycle, totalCycles, phase, state, step? }` |
| `exercise:paused` / `exercise:resumed` / `exercise:completed` / `exercise:stopped` | `{ deviceId, sessionId? }` |
| `emergency:stopped` | `{ deviceId, sessionId?, reason }` |
| `session:created` | full session row (status RUNNING) |
| `session:updated` | full session row |

## Legacy compatibility (namespace `/`)
Existing pages still using old protocol keep working:
- `message` → served (ring buffer of last 100 payloads)
- `web-get-data` → ack with `{ ok, data }` buffer
- `servo1` / `servo2` → forwarded to ESP as `motor:control` compatible messages