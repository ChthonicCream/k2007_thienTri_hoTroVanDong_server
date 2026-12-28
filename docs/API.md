# REST API

The server defaults to port 4000. Read endpoints return JSON arrays, objects, or the envelopes listed below. Errors return an HTTP status and typically `{ ok: false, error, message? }`.

| Method | Route | Result or input |
| --- | --- | --- |
| GET | `/api/health` | `{ ok, name, time, storage }` (always public) |
| GET | `/api/auth/status` | `{ ok, authEnabled, authenticated }` (always public) |
| POST | `/api/auth/login` | `{ token }` sets the `auth_token` cookie when `API_TOKEN` is enabled |
| POST | `/api/auth/logout` | Clears the `auth_token` cookie |
| GET | `/api/devices`, `/api/devices/:id` | Device array or detail. An active session appears as `sessionId` (includes `rssi`, `batteryPct`, `batteryVoltage`) |
| GET | `/api/devices/:id/analytics` | Per-device session totals, RSSI/battery summary, OTA count, and `{ history }` (`?limit=120`) |
| POST | `/api/devices/:id/manual`, `/:id/stop`, `/:id/emergency-stop` | Manual motor command, stop all, emergency stop |
| POST | `/api/devices/:id/exercise/start`, `/:id/exercise/pause`, `/:id/exercise/resume`, `/:id/exercise/stop` | Exercise controls. Start requires `exerciseId` |
| GET | `/api/exercises`, `/api/exercises/:id` | List items include `step_count`. Detail includes `steps` |
| POST | `/api/exercises` | Create, returns HTTP 201 |
| PUT, DELETE | `/api/exercises/:id` | Update or delete |
| GET | `/api/sessions` | `{ sessions, total }`. Filters are `deviceId`, `exerciseId`, `status`, `limit`, `offset` |
| GET | `/api/sessions/:id`, `/:id/analytics`, `/:id/events`, `/:id/telemetry` | Detail, analytics, `{ events }`, or paginated `{ telemetry, total }` |
| GET | `/api/telemetry` | `{ telemetry, total }`. Filters are `deviceId`, `limit`, `offset` |
| GET | `/api/progress` | Aggregate stats and recent sessions. Accepts `limit` and optional `deviceId` |
| POST | `/api/firmware` | Multipart upload. File field `firmware`, text fields `version`, `releaseNotes`, `hardwareModel`, `protocolVersion` |
| GET, DELETE | `/api/firmware/:id` | Metadata or delete. Active OTA blocks deletion |
| GET | `/api/firmware`, `/firmware/:id/firmware.bin` | Firmware list or binary with `X-Checksum-Sha256` |
| POST | `/api/devices/:id/ota` | Start with `{ firmwareId }`. HTTP 202 returns `{ ok, ota, commandId }` |
| POST | `/api/devices/:id/ota/rollback` | Roll back to previous compatible firmware (optional `{ firmwareId }`). HTTP 202 |
| GET | `/api/devices/:id/ota`, `/api/ota`, `/api/ota/:id` | Device history, all updates, or one update |

Paths shortened to `/:id/…` in a row share that row's prefix.

## Inputs

- Manual control accepts `motor` (`1` by default, `2`, or `"all"`), `direction` (`FORWARD`, `REVERSE`, `STOP`), and integer `speed` (0–255). Manual `STOP` forces speed to zero.
- Emergency stop accepts an optional `reason`, defaulting to `USER_REQUEST`.
- Exercise creation requires a 2–100 character name, 1–999 cycles, and 1–64 steps. Optional fields include `id` (lowercase slug, up to 50 characters), `description`, and `type`.
- Each step supplies a phase or direction. Phases are `FORWARD`, `REVERSE`, `REST`, `STOP`. Directions use the same list except `REST`, which derives `STOP`. Speed is 0–255 and must be zero for a stop step. Duration is 100–600000 ms. The [validator](../utils/validators.js) defines omitted-field defaults.
- Exercise updates require `steps` and preserve the existing values of other fields when omitted.
- [OTA upload and start validation](OTA.md) covers version checks, state guards, and error codes.
