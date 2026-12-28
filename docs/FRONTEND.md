# Dashboard

Express serves [the HTML shell](../public/views/index.html) at `/` with [rehab.css](../public/stylesheets/rehab.css), vanilla JavaScript, Chart.js from a CDN, and the Socket.IO client from the server.

| View | Purpose |
| --- | --- |
| Dashboard | Device selection, live motors, exercise progress, a 240-point chart, and available firmware |
| Exercises | Create, reorder, edit, delete, and start exercises |
| Manual | Per-motor controls, stop all, and command log |
| Raw Data | Filtered telemetry, pagination, and CSV export |
| Sessions and Progress | History, events, analytics, and completion charts |
| Firmware | Uploads, versions, device history, update progress, and rollback |

[app.js](../public/javascripts/app.js) routes views and presents a token sign-in modal when `API_TOKEN` is enabled (with a `Sign out` button in the sidebar footer). [store.js](../public/javascripts/store.js) holds state and [socket.js](../public/javascripts/socket.js) maps events into it and tracks command acknowledgements. [firmware.js](../public/javascripts/views/firmware.js) shares the confirmation dialog and progress overlay with Dashboard and exposes `Rollback to <version>` when an older compatible build is available.

The top bar exposes emergency stop. During OTA, the UI disables exercise start, pause, resume, and manual motion controls. See [OTA](OTA.md) for the checks the server applies when starting an update.
