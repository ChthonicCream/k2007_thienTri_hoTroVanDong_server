# Assistive Mobility Support Frame

Experimental ESP32 mobility-support prototype with a dashboard for control, telemetry, and firmware.

## Run locally

PowerShell with Node.js 24.4 or newer.

```powershell
npm ci
$env:HOST = '127.0.0.1'
npm start
```

Open [the dashboard](http://127.0.0.1:4000). Use `npm run dev` to restart on edits.

## Test

Run `npm test` for the integration, OTA firmware, and auth/storage/rollback suites. They use simulated devices, loopback servers, in-memory or temporary SQLite, and temporary firmware storage.

See the [project guide](docs/readme.md) for configuration and protocol links, or [ESP32 firmware](arduino/README.md) for the sketch and C++ motion tests.
