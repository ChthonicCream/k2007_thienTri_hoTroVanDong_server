# OTA Firmware Updates

Devices receive update commands over Socket.IO and download binaries over HTTP. See [REST API](API.md) for endpoints and [Configuration](readme.md#configuration) for storage, size limits, and timeouts.

1. Upload a non-empty `.bin` file. The server computes SHA-256 and stores the binary separately from its metadata. `version` uses `major.minor.patch` numeric comparison. Duplicate versions return `409 DUPLICATE_VERSION`, and oversize files return `413 FILE_TOO_LARGE`.
2. Request an update with `firmwareId`. The server verifies the device is online, idle, compatible, and has no active OTA. Hardware and protocol fields are checked only when both sides declare them.
3. The device receives `ota:start`, acknowledges it, downloads the binary, verifies SHA-256, reports progress, and reboots. On checksum mismatch, it sends `OTA_HASH_MISMATCH` and aborts before flashing.
4. `ota:completed` moves the record to provisional `SUCCESS`. Confirmation completes when `device_connected` reports the expected new version, which is stored in `confirmed_firmware_version`. A version mismatch marks the update `OTA_REVERTED`.

Typical status transitions: `PENDING -> SENT -> ACCEPTED -> DOWNLOADING -> VERIFYING -> INSTALLING -> REBOOTING -> SUCCESS`. Errors and timeouts transition to `FAILED` or `TIMEOUT`.

## Socket.IO

The server emits `ota:start` on `/device` with `{ commandId, type: "ota:start", version, url, sha256, size, hardwareModel?, protocolVersion? }`.

| Device event | Payload |
| --- | --- |
| `command_ack` | `{ commandId, status, message? }` where status is `ack` or `rejected` |
| `ota:started`, `ota:verifying`, `ota:installing`, `ota:rebooting`, `ota:completed` | `{}` |
| `ota:progress` | `{ progress }` (0–100) or `{ downloadedBytes, totalBytes }` |
| `ota:failed` | `{ errorCode, errorMessage? }` |

On `/`, the dashboard receives `ota:status { ota }`, `ota:success { ota, deviceId, confirmedFirmwareVersion }`, or `ota:failed { ota, deviceId }`.

## Errors

- Starting an OTA returns `400` for missing IDs, `404` for unknown device or firmware, and `409` if offline, busy, incompatible, or already updating.
- Server error codes: `OTA_COMMAND_TIMEOUT`, `OTA_TIMEOUT`, `OTA_REJECTED`, `OTA_SEND_FAILED`, and `OTA_REVERTED`.
- Device error codes include `OTA_HASH_MISMATCH`, `OTA_NETWORK_ERROR`, `OTA_FLASH_ERROR`, `OTA_INSUFFICIENT_SPACE`, `OTA_STORAGE_ERROR`, or custom codes.

## Security, Storage, and Rollback

- **Authentication (optional):** When `API_TOKEN` or `DEVICE_TOKEN` is set, download URLs in `ota:start` are automatically signed with HMAC-SHA256 (`exp` + `sig`) so devices can fetch firmware without holding admin tokens.
- **Persistent storage:** Set `DATA_DIR` to keep SQLite and firmware binaries (`<DATA_DIR>/firmware`) on the same persistent volume. Startup runs an integrity check and logs warnings for missing binaries or `NODE_ENV=production` without `DATA_DIR`/`FIRMWARE_DIR`.
- **Server-side rollback:** Call `POST /api/devices/:deviceId/ota/rollback` (optionally with `{ firmwareId }`) or click `Rollback to <version>` in the Firmware view to push the most recent compatible `from_version` or highest lower compatible version. Bootloader-level power-loss rollback remains the responsibility of the ESP32 OTA partition bootloader.
