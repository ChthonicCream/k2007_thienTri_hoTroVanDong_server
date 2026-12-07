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

Run `npm test` for the integration and firmware suites. They use simulated devices, loopback servers, in-memory SQLite, and temporary firmware storage.

See the [project guide](docs/readme.md) for configuration and protocol links.
