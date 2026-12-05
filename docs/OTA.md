# Cập nhật firmware OTA

Thiết bị nhận lệnh qua Socket.IO và tải binary qua HTTP. [REST API](API.md) liệt kê endpoint. [Cấu hình](readme.md#cấu-hình) ghi thư mục, giới hạn dung lượng và timeout.

1. Upload file `.bin` có dữ liệu. Server tính SHA-256 và lưu binary riêng với metadata. `version` dùng `major.minor.patch` và được so sánh theo số. Trùng version trả `409 DUPLICATE_VERSION`. Quá dung lượng trả `413 FILE_TOO_LARGE`.
2. Yêu cầu cập nhật bằng `firmwareId`. Server kiểm tra thiết bị online, rảnh, tương thích và chưa có OTA đang chạy. Trường hardware hoặc protocol chỉ được so sánh khi cả hai bên khai báo.
3. Thiết bị nhận `ota:start`, ack, tải binary, kiểm tra SHA-256, báo tiến trình và khởi động lại. Nếu checksum sai, gửi `OTA_HASH_MISMATCH` và dừng trước khi ghi flash.
4. `ota:completed` chuyển bản ghi sang `SUCCESS` tạm thời. Xác nhận hoàn tất khi `device_connected` báo đúng version mới và server lưu `confirmed_firmware_version`. Version lệch trả `OTA_REVERTED`. Bootloader chịu trách nhiệm rollback.

Luồng trạng thái thường gặp là `PENDING → SENT → ACCEPTED → DOWNLOADING → VERIFYING → INSTALLING → REBOOTING → SUCCESS`. Lỗi và timeout chuyển sang `FAILED` hoặc `TIMEOUT`.

## Socket.IO

Server gửi `ota:start` trên `/device` với `{ commandId, type: "ota:start", version, url, sha256, size, hardwareModel?, protocolVersion? }`.

| Thiết bị gửi | Payload |
| --- | --- |
| `command_ack` | `{ commandId, status, message? }` với `ack` hoặc `rejected` |
| `ota:started`, `ota:verifying`, `ota:installing`, `ota:rebooting`, `ota:completed` | `{}` |
| `ota:progress` | `{ progress }` từ 0–100 hoặc `{ downloadedBytes, totalBytes }` |
| `ota:failed` | `{ errorCode, errorMessage? }` |

Trên `/`, UI nhận `ota:status { ota }`, `ota:success { ota, deviceId, confirmedFirmwareVersion }` hoặc `ota:failed { ota, deviceId }`.

## Lỗi

- Bắt đầu OTA trả 400 khi thiếu ID, 404 khi thiết bị hoặc firmware không tồn tại và 409 khi offline, bận, không tương thích hoặc đã có OTA đang chạy.
- Server có các mã `OTA_COMMAND_TIMEOUT`, `OTA_TIMEOUT`, `OTA_REJECTED`, `OTA_SEND_FAILED` và `OTA_REVERTED`.
- Thiết bị có thể báo `OTA_HASH_MISMATCH`, `OTA_NETWORK_ERROR`, `OTA_FLASH_ERROR`, `OTA_INSUFFICIENT_SPACE`, `OTA_STORAGE_ERROR` hoặc mã riêng.
