# Assistive Mobility Support Frame

ESP32-C3 devices connect over Socket.IO `/device`. Express serves the REST API, Socket.IO `/`, and the HTML/CSS/JS dashboard. SQLite stores sessions, telemetry, and firmware update history. See [local setup and testing](../README.md).

| Document | Contents |
| --- | --- |
| [REST API](API.md) | Endpoints, requests, and validation |
| [Socket.IO](SOCKET_EVENTS.md) | Events, payloads, and legacy protocol |
| [ESP32 integration](INTEGRATION.md) | Device lifecycle and exercise sessions |
| [OTA](OTA.md) | Firmware uploads, updates, rollback, and confirmation |
| [SQLite](DATABASE.md) | Schema, migrations, and seed data |
| [Frontend](FRONTEND.md) | Dashboard views, auth prompt, and state |
| [ESP32 firmware](../arduino/README.md) | Arduino sketch, dry-run setup, and C++ motion tests |

`bin/www` starts the server. `app.js` mounts routes, `context.js` wires services and repositories, and `socket/` handles real-time communication.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` · `PORT` | All interfaces · `4000` | Listen address and port. Use `127.0.0.1` for local testing |
| `DATA_DIR` · `DB_PATH` | Project directory · `<DATA_DIR>/rehab.db` | `DB_PATH` overrides the SQLite file path |
| `DEVICE_TIMEOUT_MS` · `DEVICE_STATE_PERSIST_MS` | `15000` · `2000` | Device presence timeout and state persist interval |
| `COMMAND_TIMEOUT_MS` | `5000` | Command acknowledgment timeout |
| `TELEMETRY_SAMPLE_MS` | `500` | Telemetry sampling interval |
| `FIRMWARE_DIR` · `FIRMWARE_MAX_SIZE` | `<DATA_DIR>/firmware` or `uploads/firmware` · `8388608` bytes | Firmware binary directory and max upload size |
| `OTA_TIMEOUT_MS` · `PUBLIC_BASE_URL` | `300000` · request origin | OTA timeout and download origin sent to devices |
| `API_TOKEN` · `DEVICE_TOKEN` | Empty (auth disabled) | Protects REST + web Socket.IO `/` (`API_TOKEN`) and `/device` (`DEVICE_TOKEN`) |
| `CORS_ORIGIN` · `LOG_LEVEL` | `*` · `info` | Allowed Socket.IO origin and log level |

Authentication is disabled by default for local compatibility. Set `API_TOKEN` and/or `DEVICE_TOKEN` to enforce token auth (the dashboard prompts for sign-in, and OTA download URLs are automatically signed with HMAC-SHA256 `exp` + `sig` parameters). When `DATA_DIR` is set, SQLite and firmware binaries share the same persistent volume and startup checks binary integrity (exposed via `GET /api/health`). Server-side OTA rollback is available at `POST /api/devices/:deviceId/ota/rollback`.
