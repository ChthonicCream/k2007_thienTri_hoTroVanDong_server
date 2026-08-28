# Backend API Reference

Base URL: `http://<host>:3000`. All endpoints return JSON.

Convention: success → `{ ok: true, ...data }`, error → `{ ok: false, error: "message" }` with 4xx/5xx status.

| Method | Route | Description |
|---|---|---|
| GET  | `/api/health` | Server health (`{ ok, name, time }`) |
| GET  | `/api/devices` | List registered devices |
| GET  | `/api/devices/:id` | Single device (includes `sessionId` when an exercise is active) |
| POST | `/api/devices/:id/manual` | Manual motor command |
| POST | `/api/devices/:id/stop` | Stop all motors |
| POST | `/api/devices/:id/emergency-stop` | Emergency stop |
| POST | `/api/devices/:id/exercise/start` | Start exercise |
| POST | `/api/devices/:id/exercise/pause` | Pause exercise |
| POST | `/api/devices/:id/exercise/resume` | Resume exercise |
| POST | `/api/devices/:id/exercise/stop` | Stop exercise |
| GET  | `/api/exercises` | List exercises (each has `step_count`) |
| GET  | `/api/exercises/:id` | Exercise detail with `steps` |
| POST | `/api/exercises` | Create exercise |
| PUT  | `/api/exercises/:id` | Update exercise |
| DELETE | `/api/exercises/:id` | Delete exercise |
| GET  | `/api/sessions` | List sessions (`limit`, `offset`, `deviceId`, `exerciseId`, `status` filters) |
| GET  | `/api/sessions/:id` | Session detail |
| GET  | `/api/sessions/:id/telemetry` | Telemetry samples for session (paginated) |
| GET  | `/api/sessions/:id/events` | Device events for session |
| GET  | `/api/sessions/:id/analytics` | Computed session analytics |
| GET  | `/api/telemetry` | Global raw telemetry (`limit`, `offset`, `deviceId`) |
| GET  | `/api/progress` | Progress stats + recent sessions chart data (`limit`) |
| POST | `/api/firmware` | Upload firmware (multipart: `firmware` file + `version`, `releaseNotes`, `hardwareModel`, `protocolVersion`) |
| GET  | `/api/firmware` | List firmware versions |
| GET  | `/api/firmware/:id` | Firmware detail (sha256, size, notes) |
| DELETE | `/api/firmware/:id` | Delete firmware (409 if an OTA is active) |
| GET  | `/firmware/:id/firmware.bin` | Download binary (header `X-Checksum-Sha256`) |
| POST | `/api/devices/:id/ota` | Start OTA, body `{ firmwareId }` → 202 (guards: offline/busy/incompatible/concurrent) |
| GET  | `/api/devices/:id/ota` | OTA history for device |
| GET  | `/api/ota` | All OTA history |
| GET  | `/api/ota/:id` | Single OTA record |

## Request bodies

### `POST /api/devices/:id/manual`
```json
{ "motor": 1, "direction": "FORWARD", "speed": 120 }
```
- `motor`: `1`, `2`, or `"all"` (default `1`)
- `direction`: `FORWARD` | `REVERSE` | `STOP`
- `speed`: integer `0..255`; must be `0` when `direction === "STOP"`

### `POST /api/exercises`
```json
{
  "name": "Slow Recovery",
  "description": "Gentle knee movement",
  "cycles": 10,
  "type": "custom",
  "steps": [
    { "phase": "FORWARD", "direction": "FORWARD", "speed": 80, "durationMs": 3000 },
    { "phase": "REST",    "direction": "STOP",   "speed": 0,  "durationMs": 1000 }
  ]
}
```
- Steps: 1..16 items; `phase`/`direction` in `FORWARD|REVERSE|REST` / `FORWARD|REVERSE|STOP`;
  `durationMs` 500..600000; if `phase` given alone, `direction` is derived (`REST→STOP`).
- `PUT` behaves like full update with the same shape.

### `POST /api/devices/:id/exercise/start`
```json
{ "exerciseId": "basic-knee-01" }
```

### `POST /api/devices/:id/emergency-stop`
```json
{ "reason": "USER_REQUEST" }
```

## Device object (`GET /api/devices`)
```json
{
  "id": "dev-01", "name": "Thien Tri K2007", "status": "ONLINE",
  "online": true, "firmware_version": "1.0.0", "capabilities_json": "{\"motors\":2}",
  "registered_at": "...", "last_seen": "...", "last_ip": "::1",
  "current_state_json": "{...}", "sessionId": "ses_..."  // sessionId only when active
}
```

## Exercise validation rules
- `name`: string 2..100 chars (required)
- `cycles`: integer 1..999 (required)
- `durationMs`: integer 100..600000
- `speed`: integer 0..255
- UPDATE: `exerciseService` merges existing fields, then re-validates the full object;
  when `steps` omitted, existing steps are preserved.

## OTA (Firmware Management)

Full protocol, state machine and error codes: see `docs/OTA.md`.

- Upload is multipart (`firmware` file field). Backend computes SHA-256, validates `.bin`,
  size > 0 and ≤ `FIRMWARE_MAX_SIZE` (default 8 MB, else `413 FILE_TOO_LARGE`).
- `version` must be semver `major.minor.patch`; numeric compare (`1.10.0 > 1.9.0`).
  Duplicate version → `409 DUPLICATE_VERSION`; firmware records are immutable.
- `POST /api/devices/:id/ota` server-side guards → error codes:
  `DEVICE_NOT_FOUND` (404), `DEVICE_OFFLINE` (409), `FIRMWARE_NOT_FOUND` (404/400),
  `FIRMWARE_INCOMPATIBLE` (409), `DEVICE_BUSY` (409, exercise/manual/motors active),
  `OTA_IN_PROGRESS` (409). Success → `202 { ok, ota, commandId }`.
- OTA only counts as SUCCESS after the device reboots, reconnects and reports the new
  `firmware_version` (`confirmed_firmware_version` on the ota record). A mismatch → `OTA_REVERTED`.