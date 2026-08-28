# OTA Firmware Management

Hệ thống cập nhật firmware OTA (Over-The-Air) cho ESP32-C3. Binary KHÔNG truyền qua Socket.IO — chỉ command/status/progress/result. ESP32 tải `.bin` qua HTTP từ chính server này.

## Luồng tổng thể

```
Frontend ──HTTP POST /api/firmware (multipart)──▶ Backend: validate + SHA-256 + lưu uploads/firmware/<id>/firmware.bin + metadata DB
Frontend ──POST /api/devices/:id/ota──▶ Backend kiểm tra: online, tương thích, không busy, không OTA khác
       ◀── 202 { ota, commandId }
Backend ──Socket.IO 'ota:start' {commandId, version, url, sha256, size}──▶ ESP32
ESP32  ──command_ack──▶ Backend (ota: ACCEPTED)
ESP32  ──ota:progress / ota:verifying / ota:installing / ota:rebooting──▶ Backend (realtime)
ESP32  ──HTTP GET url──▶ Backend trả .bin (header X-Checksum-Sha256)
ESP32: verify SHA-256 → flash → reboot
ESP32  ──ota:completed──▶ Backend (status SUCCESS, chờ xác nhận)
ESP32 reconnect ──device_connected {firmwareVersion}──▶ Backend so với to_version:
        khớp  → ota:success (confirmed) — ĐIỀU KIỆN THÀNH CÔNG THỰC SỰ
        lệch  → OTA_REVERTED (failed)
```

**Lưu ý an toàn:** `ota:completed` một mình KHÔNG đủ để coi là thành công. Chỉ khi thiết bị reboot, kết nối lại và báo đúng `firmwareVersion` mới, OTA mới được xác nhận (`confirmed_firmware_version`).

## OTA state machine

```
PENDING → SENT → ACCEPTED → DOWNLOADING → VERIFYING → INSTALLING → REBOOTING → SUCCESS
                │                                                              │
                └────────────── FAILED / TIMEOUT ở bất kỳ bước nào ─────────────┘
```

- `PENDING/SENT` — chờ device ack command (ACK timeout riêng 5s → `OTA_COMMAND_TIMEOUT`).
- `SUCCESS` — thiết bị báo `ota:completed`; vẫn chờ reconnect để confirm.
- Timeout tổng: `OTA_TIMEOUT_MS` (mặc định 300000 = 5 phút) → `OTA_TIMEOUT`.
- Timeout command ack: `COMMAND_TIMEOUT_MS` (mặc định 5000) → `OTA_COMMAND_TIMEOUT`.

## REST API

| Method | Path | Mô tả |
|---|---|---|
| POST | `/api/firmware` | Upload firmware (multipart, field `firmware` = file .bin; fields: `version`, `releaseNotes`, `hardwareModel`, `protocolVersion`) |
| GET | `/api/firmware` | Danh sách firmware (mới nhất trước) |
| GET | `/api/firmware/:id` | Chi tiết 1 firmware |
| DELETE | `/api/firmware/:id` | Xoá (409 nếu đang có OTA chạy) |
| GET | `/firmware/:id/firmware.bin` | Tải binary (header `X-Checksum-Sha256`) |
| POST | `/api/devices/:deviceId/ota` | Bắt đầu OTA, body `{ firmwareId }` → 202 |
| GET | `/api/devices/:deviceId/ota` | Lịch sử OTA của thiết bị |
| GET | `/api/ota` | Toàn bộ lịch sử OTA |
| GET | `/api/ota/:id` | Chi tiết 1 bản ghi OTA |

### Upload validation (backend là nguồn chân lý)

- Extension `.bin`, size > 0, size ≤ `FIRMWARE_MAX_SIZE` (mặc định 8 MB) — lỗi trả `FILE_TOO_LARGE` 413.
- `version` phải là semver `major.minor.patch` — so sánh số (`1.10.0 > 1.9.0`), không so chuỗi.
- Trùng `version` → `409 DUPLICATE_VERSION` (bản ghi firmware bất biến).
- SHA-256 được tính bởi backend từ buffer nhận được — không tin filename hay Content-Type.

### Điều kiện bắt đầu OTA (backend tự kiểm tra, không dựa frontend)

| Lỗi | Code | Điều kiện |
|---|---|---|
| `DEVICE_NOT_FOUND` | 404 | Thiết bị chưa từng kết nối |
| `DEVICE_OFFLINE` | 409 | Không online |
| `FIRMWARE_NOT_FOUND` | 404/400 | firmwareId thiếu hoặc không tồn tại |
| `FIRMWARE_INCOMPATIBLE` | 409 | `hardware_model` hoặc `protocol_version` của firmware khác thiết bị (chỉ áp dụng khi cả hai bên khai báo) |
| `DEVICE_BUSY` | 409 | Đang EXERCISE/MANUAL hoặc motor chạy, hoặc có session active |
| `OTA_IN_PROGRESS` | 409 | Đã có OTA đang chạy cho thiết bị này |

## Socket.IO protocol

### Backend → ESP32 (namespace `/device`)

```json
// ota:start
{ "commandId": "cmd_...", "type": "ota:start", "version": "1.1.0",
  "url": "http://<host>/firmware/<fwId>/firmware.bin",
  "sha256": "<64 hex>", "size": 123456,
  "hardwareModel": "esp32-c3", "protocolVersion": "1" }
```

### ESP32 → Backend (namespace `/device`)

| Event | Payload | Ý nghĩa |
|---|---|---|
| `command_ack` | `{commandId, status:"ack"\|"rejected", message?}` | Nhận/từ chối lệnh |
| `ota:started` | `{}` | Bắt đầu quá trình |
| `ota:progress` | `{progress: 0-100}` hoặc `{downloadedBytes, totalBytes}` | Đang tải |
| `ota:verifying` | `{}` | Đang kiểm tra SHA-256 |
| `ota:installing` | `{}` | Đang flash |
| `ota:rebooting` | `{}` | Chuẩn bị reboot |
| `ota:completed` | `{}` | Flash xong (chưa confirm) |
| `ota:failed` | `{errorCode, errorMessage?}` | Lỗi — xem bảng mã lỗi |

### Backend → Frontend (namespace `/`)

| Event | Payload |
|---|---|
| `ota:status` | `{ ota }` — mọi thay đổi trạng thái/progress |
| `ota:success` | `{ ota, deviceId, confirmedFirmwareVersion }` — đã confirm sau reconnect |
| `ota:failed` | `{ ota, deviceId }` |

### Mã lỗi từ thiết bị (`ota:failed.errorCode`)

`OTA_HASH_MISMATCH` (sai SHA-256), `OTA_NETWORK_ERROR` (tải fail), `OTA_FLASH_ERROR` (ghi flash lỗi), `OTA_INSUFFICIENT_SPACE`, `OTA_STORAGE_ERROR`, hoặc mã tuỳ ý khác.

Server-side codes: `OTA_TIMEOUT`, `OTA_COMMAND_TIMEOUT`, `OTA_REJECTED`, `OTA_SEND_FAILED`, `OTA_REVERTED` (reconnect nhưng version không khớp).

## ENV

| Biến | Mặc định | Mô tả |
|---|---|---|
| `FIRMWARE_DIR` | `<root>/uploads/firmware` | Nơi lưu binary |
| `FIRMWARE_MAX_SIZE` | 8388608 (8 MB) | Giới hạn upload |
| `OTA_TIMEOUT_MS` | 300000 | Timeout tổng của 1 OTA |
| `PUBLIC_BASE_URL` | (từ request) | Host ESP32 dùng để tải firmware (hữu ích khi server sau proxy) |

## DB

- Bảng `firmware`: id, version (UNIQUE), filename, size, sha256, release_notes, hardware_model, protocol_version, status, timestamps.
- Bảng `ota_updates`: id, command_id, device_id, firmware_id, from_version, to_version, status, progress, error_code/message, confirmed_firmware_version, timestamps.
- Cột mới trên `devices`: `hardware_model`, `protocol_version` (tự migrate khi boot).
- Xem chi tiết: `docs/DATABASE.md`.

## Frontend

- Trang **Firmware** (nav): form upload, bảng phiên bản (SHA-256, size, notes), lịch sử OTA theo thiết bị, nút **OTA** từng bản.
- **Dashboard**: thẻ Device State hiển thị Firmware + "Update available" + nút Update → confirm modal → overlay tiến trình (Queued → Command sent → Accepted → Downloading % → Verifying → Flashing → Rebooting → Awaiting reconnect → Success/Failed).
- Trong lúc OTA (`Store.otaActive`): nút Start/Pause/Resume exercise và Manual control bị vô hiệu hoá (frontend) — backend vẫn chặn độc lập.

## ESP32-C3 phải làm gì (tóm tắt cho firmware dev)

1. Nhận `ota:start` → trả `command_ack {status:"ack"}` (hoặc `rejected` + message).
2. Emit `ota:started`, tải `url` bằng HTTP (HTTPClient), emit `ota:progress` định kỳ.
3. Tính SHA-256 trên dữ liệu nhận được, so với `sha256`; lệch → `ota:failed {errorCode:"OTA_HASH_MISMATCH"}` và KHÔNG flash.
4. Emit `ota:verifying` → `ota:installing` → ghi partition OTA → `ota:rebooting` → reboot.
5. (Tuỳ chọn nhưng nên có) trước khi reboot set boot partition mới; nếu boot fail, rollback về partition cũ.
6. Sau reboot: kết nối lại `/device` và gửi `device_connected { firmwareVersion: "<mới>" }` — server sẽ confirm OTA.

## Kiểm thử

```powershell
node scripts/ota-test.js        # 37 checks: upload/download/flow/guards/reconnect-confirm
node scripts/integration-test.js  # regression
# e2e: $env:PORT="3457"; node bin/www; rồi: node scripts/e2e-test.js
```

## Giới hạn đã biết

- Chưa có authentication/authorization (cả REST lả Socket.IO) — ai truy cập được mạng đều có thể upload/trigger OTA. Khuyến nghị chạy trong mạng LAN tin cậy hoặc thêm reverse-proxy auth.
- Binary lưu local (`uploads/`) — mất khi redeploy container/ephemeral FS; cấu hình `FIRMWARE_DIR` sang volume bền nếu cần.
- Không tự rollback từ phía server — rollback là trách nhiệm của bootloader ESP32 (partition OTA trước).
