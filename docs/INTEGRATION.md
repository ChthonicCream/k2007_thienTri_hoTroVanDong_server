# ESP32 integration

[Socket.IO events](SOCKET_EVENTS.md) defines message fields. [OTA](OTA.md) covers the firmware flow.

The [Arduino sketch and boardless test guide](../arduino/README.md) cover the ESP32 implementation in this repository.

1. Connect to namespace `/device`. The bundled sketch uses `/socket.io/?EIO=4&transport=websocket` and opens the namespace after Engine.IO connects, waiting for the namespace reply before sending `device_connected` with its ID and metadata. Other Socket.IO clients can pass `auth: { deviceId }` (and `token` when `DEVICE_TOKEN` is configured) for identification.
2. Send telemetry about every 500 ms and on state, phase, cycle, step, or motor changes. Heartbeat or telemetry refreshes presence. A disconnect or heartbeat timeout marks the device offline.
3. Acknowledge each command with its `commandId`. Report exercise start, pause, resume, stop, completion, and errors through device events. Send `device_error` for motor faults.

## Exercise lifecycle

1. The browser starts an exercise over Socket.IO or [REST](API.md). The server checks presence and conflicts, creates a session and a command, then sends the ordered steps to the device.
2. The device acknowledges the command and reports cycle progress. The server samples telemetry, broadcasts state, and calculates analytics from the session and saved samples.
3. Send `device_event` with `{ type: "EXERCISE_COMPLETED", data: { cycles } }`. If `sessionId` is omitted, the server uses the device's active session. It records completion, fills the total cycle count, and broadcasts the updated session.

Each device can have one running or paused session. Manual motion requires an appropriate idle state. Emergency stop bypasses the busy-state guard and requires a reachable device. Keep the device's direction convention consistent with its reported telemetry.
