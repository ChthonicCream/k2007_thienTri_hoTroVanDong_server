# Socket.IO events

ESP32 connects to `/device`, optionally supplying `auth: { deviceId, token? }` (`token` is required when `DEVICE_TOKEN` is set). The browser connects to `/` (requiring `API_TOKEN` when enabled). See [firmware events](OTA.md#socketio).

## Device to server

| Event | Payload |
| --- | --- |
| `device_connected` | `{ id, name?, firmwareVersion?, hardwareModel?, protocolVersion?, capabilities?, rssi?, batteryPct?, batteryVoltage? }` |
| `device_heartbeat` | Optional heartbeat metadata such as `rssi`, `batteryPct`, `batteryVoltage` |
| `device_telemetry` | `{ state?, motor1Speed?, motor1Direction?, motor1Running?, motor2Speed?, motor2Direction?, motor2Running?, sessionId?, exerciseId?, cycle?, totalCycles?, step?, phase?, rssi?, batteryPct?, batteryVoltage? }` |
| `device_event` | `{ sessionId?, type, data? }`, e.g. `EXERCISE_COMPLETED` |
| `device_ack`, `command_ack` | `{ commandId, status, message? }`. Status is `ack`, `executed`, or `rejected` |
| `device_error` | `{ commandId?, code?, message? }` |

The server marks the device offline on disconnect or the [presence timeout](readme.md#configuration). It records a command timeout if the device fails to acknowledge in time.

## Server to device

| Event | Payload |
| --- | --- |
| `exercise:start` | `{ commandId, exerciseId, name, cycles, steps: [{ phase, direction, speed, durationMs }] }` |
| `exercise:pause`, `exercise:resume`, `exercise:stop` | `{ commandId }` |
| `motor:control` | `{ commandId, motor, direction, speed }` |
| `motor:stop` | `{ commandId, motor: "all", speed: 0 }` |
| `emergency:stop` | `{ commandId, reason }` |
| `ota:start` | [Firmware update command](OTA.md#socketio) |

## Browser namespace

Send `command:manual` with motor, direction, and speed. Send `exercise:start` with `exerciseId`, or `exercise:pause`, `exercise:resume`, `exercise:stop`, `stop`, or `emergency_stop` with an optional reason for emergency stop. Supply `deviceId`, an optional `commandId`, and an acknowledgment callback for any command. Exercise start acknowledges with the created session.

| Server event | Payload |
| --- | --- |
| `device:status`, `device:telemetry` | Device snapshot or normalized sample with `deviceId` and `ts` |
| `device:event` | `{ deviceId, sessionId?, type, data?, ts }` |
| `device:ack` | `{ commandId, status, ... }`. Status includes `SENT`, `ACKED`, `EXECUTED`, `TIMEOUT`, and `REJECTED` |
| `exercise:updated` | `{ deviceId, exerciseId, cycle, totalCycles, phase, state, step }` |
| `session:created`, `session:updated` | Session row |
| `ota:status`, `ota:success`, `ota:failed` | [Firmware update notifications](OTA.md#socketio) |

Legacy browser clients can send `message` to add to the 100-entry sensor buffer, or request it with `web-get-data` and receive `web-send-data`. `servo1` and `servo2` forward to a connected device.
