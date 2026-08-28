# Frontend & Testing Notes

## Stack
Pure static frontend: HTML + CSS (vanilla) + Chart.js 4 (CDN) + socket.io-client (served by server).
No framework build step. Files under `public/`:
- `views/index.html` — SPA shell
- `stylesheets/rehab.css` — all styles for the new UI
- `javascripts/` — `util.js`, `api.js`, `store.js`, `socket.js`, `app.js` (router shell) + `views/*.js`

The old sensor dashboard page is preserved in `views/index copy.html` for reference; the new SPA
replaces `views/index.html` and is served at `/` (Express `GET /` → `views/index.html`).

## Pages
| Route (view) | Contents |
|---|---|
| Dashboard | device selector + status, Motor 1/2 live cards, current exercise + progress bar + Pause/Resume/Stop, live per-motor command chart |
| Exercises | list + Detail modal + Edit/Delete + Start + **custom step builder** (add/remove/reorder, phase/direction/speed/duration) |
| Manual | per-motor FORWARD/REVERSE/STOP + speed slider, Stop All, Emergency Stop, command log |
| Raw Data | telemetry table with device filter, pagination, CSV export |
| Sessions | filtered session history |
| Session Detail | session + analytics + events + latest telemetry |
| Firmware | upload form (.bin + semver + notes + hw/proto), version table (sha256/size), per-version OTA + Delete, device update-available card, OTA history |
| Progress | stat cards + completion bar chart + per-session detail table |

Global: EMERGENCY STOP button in the top bar (confirm + always available), device online badge
updated from `device:status`.

## Key frontend modules
- `store.js`: `Store` (devices, live motor state, series buffer for charts), tiny pub/sub `bus`.
- `socket.js`: single io() client; maps `device:status|telemetry|event|ack`, `exercise:*`, `session:*`
  into `Store` updates and `bus` events; `Socket.sendCommand(event, payload)` adds `commandId`,
  waits for server ack, rejects on reject/timeout.
- `views/dashboard.js`: ring-buffer series (capped 240 pts), Chart.js line for Motor1/2, throttled draw.
- `views/firmware.js`: Firmware page + global `OtaUi` (confirm modal → progress overlay driven by
  `ota:status` / `ota:success` / `ota:failed`; window global so Dashboard update buttons reuse it).
- OTA safety: `Store.otaActive` (true until the update is confirmed after reconnect) disables
  exercise Start/Pause/Resume and Manual control buttons; the backend enforces the same rules.

## Commands & scripts
- `npm start` / `node bin/www` — production server (default port 3000, `PORT` env).
- Tests:
  - `node scripts/integration-test.js` — in-process boot, mock ESP32 on `/device` + web client;
    verifies register→status, telemetry forward, start → session create → ack ACKED →
    completion → COMPLETED → offline, analytics completion 100%. (uses the real `rehab.db`).
  - `node scripts/e2e-test.js` — needs server running on port 3457
    (e.g. `$env:PORT=3457; node bin/www` then run). Same assertions against real process.
- `node --check` on any frontend/backend JS file for syntax.

## Notes / pitfalls
- Do not edit JS with PowerShell `Get-Content`/`Set-Content` (encoding corrupts UTF-8). Use a text
  editor or the opencode edit/write tools.
- Telemetry persists on a sample interval + on changes; very short sessions (<1s) may have zero
  persisted samples → completion may compute before first sample lands; send at least one
  `device_telemetry` with `sessionId` during a test run.
- Analytics: completion rate = completedCycles/totalCycles (bumped to 100% on EXERCISE_COMPLETED).
- CORS: not configured; serve the UI from the same origin (`/`), it is the only supported client.