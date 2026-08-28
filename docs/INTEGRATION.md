# ESP32 ↔ Server ↔ Database ↔ Frontend Integration

## What the ESP32 MUST implement

1. **Connect** to `ws://<server>/device` with `auth: { deviceId }`.
2. On boot send `device_connected` `{ id, name?, firmwareVersion?, capabilities? }`.
3. Periodically send `device_telemetry` (recommended ≥ every 500ms) AND at every change of state/phase/cycle/step/motor speed:
   ```json
   {
     "state": "EXERCISE",
     "motor1Speed": 120, "motor1Direction": "FORWARD", "motor1Running": true,
     "motor2Speed": 0,   "motor2Direction": "STOP",   "motor2Running": false,
     "exerciseId": "basic-knee-01", "cycle": 3, "totalCycles": 10, "step": 1, "phase": "FORWARD"
   }
   ```
4. Execute commands received from server and reply `device_ack` `{ commandId, status: "ack" }` **every time** a command is received (this keeps ack tracking accurate).
5. Send `device_event` for state transitions:
   `EXERCISE_STARTED`, `EXERCISE_START_FAILED`, `EXERCISE_PAUSED`, `EXERCISE_RESUMED`,
   `EXERCISE_STOPPED`, `EXERCISE_COMPLETED` (`{ sessionId, type, data: { cycles } }`), `EMERGENCY_STOP`, `ERROR`.
6. On motor over-current / failure send `device_error` `{ commandId?, code?, message? }`.
7. **OTA support** (optional but recommended; full spec in `docs/OTA.md`):
   - handle `ota:start` `{ commandId, version, url, sha256, size }` → reply `command_ack`
     (`ack` or `rejected`), emit `ota:started`, download `url` via HTTP emitting `ota:progress`,
     verify SHA-256 (`ota:failed { errorCode: "OTA_HASH_MISMATCH" }` on mismatch, do NOT flash),
     then `ota:verifying` → `ota:installing` → `ota:rebooting` → reboot.
   - after reboot reconnect and report the NEW `firmwareVersion` in `device_connected` —
     the server only marks the OTA SUCCESS after this confirmation.
   - report `hardwareModel` / `protocolVersion` in `device_connected` so the server can block
     incompatible firmware.

## Data flow

```
Browser ──command:manual / exercise:start|pause|resume|stop / stop / emergency_stop──▶ Backend
    ◀── device:status|telemetry|event|ack, exercise:*, session:* ──────────────────── Backend

ESP32/device ◀── exercise:start|pause|resume|stop / motor:control / motor:stop / emergency:stop ── Backend
    ── device_connected|heartbeat|telemetry|event|ack|error ─────────────────────────────────────▶ Backend

Backend → exercises/seed → sessions (started create) → telemetry/events/commands log →
      analytics computed on demand (GET /api/sessions/:id/analytics, GET /api/progress)
```

### Lifecycle of a start-exercise command
1. Web emits `exercise:start { deviceId, exerciseId }` (or `POST /api/devices/:id/exercise/start`).
2. `controlService` validates: device exists, **device online** (else reject), no conflicts.
   Creates a `sessions` row (status RUNNING) and a `commands` row, broadcasts `session:created`.
3. Server emits `exercise:start` with `{ commandId, exerciseId, cycles, steps[], sessionId }` to the device room.
4. Device ACKs → command status ACKED; device prevents 2nd simultaneous session (validation).
5. Device drives motors step-by-step; reports `device_telemetry` (server persists + broadcasts
   `device:telemetry` and computes `exercise:updated`) and `device_telemetry` steers cycle progress.
6. On completion device sends `device_event EXERCISE_COMPLETED` → session status COMPLETED,
   `completed_cycles = total_cycles`, `ended_at/duration_ms` set, broadcasts `session:updated`.
7. During the run the browser can `exercise:pause`, `exercise:resume`, `exercise:stop`
   (or `emergency_stop` for a hard stop). All are logged as `device_event` + persisted in `commands`.

## Device ↔ web status mapping
- `device_connected` → devices.row status ONLINE, `device:status` = ONLINE
- `device_heartbeat` / `device_telemetry` → refresh `last_seen`
- heartbeat timeout (15s) or socket disconnect → status OFFLINE, `device:status` = OFFLINE
- `device_error` → status ERROR, recorded as event + command REJECTED/failure

## Expectations / rules enforced by the server
- Exercise cannot start while device is OFFLINE (web UI disables Start; server rejects request).
- Only ONE active session per device (RUNNING/PAUSED check).
- Manual control only in READY/MANUAL state; cannot run during exercise.
- `emergency_stop` is always allowed regardless of state.
- Speed range 0..255; STOP/REST steps force speed 0 (validation error otherwise).
- All telemetry persisted on sample interval + on state/phase/cycle/step change so analytics stay meaningful.

## Calibration notes for the physical device
- Motor speed is expressed as PWM 0..255. The stepping distance/impedance of the knee device is
  hardware-specific: tune the `speed` per step in the exercise builder on the frontend.
- Direction FORWARD = flexion, REVERSE = extension (configurable interpretation; choose convention
  and keep telemetry `direction` consistent with it).