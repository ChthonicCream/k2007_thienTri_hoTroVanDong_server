# K2007 Thiên Trí — Hệ thống Hỗ trợ Vận động Phục hồi Chức năng

Nền tảng điều khiển & giám sát thiết bị phục hồi chức năng chân: **ESP32-C3 ↔ Socket.IO ↔ Express Backend ↔ SQLite ↔ Frontend (vanilla JS)**.

> Toàn bộ tài liệu chi tiết nằm trong thư mục này:
> [API](API.md) · [SOCKET_EVENTS](SOCKET_EVENTS.md) · [DATABASE](DATABASE.md) · [OTA](OTA.md) · [INTEGRATION](INTEGRATION.md) · [FRONTEND](FRONTEND.md)

---

## 1. Kiến trúc tổng thể

```
┌──────────────┐  Socket.IO /device   ┌───────────────────────────────┐  HTTP REST   ┌──────────────┐
│   ESP32-C3   │◄────────────────────►│   Express Backend (Node.js)   │◄────────────►│   Frontend   │
│  firmware    │  exercise/motor/ota  │  Socket.IO / (web) + REST API │  Socket.IO / │  HTML+CSS+JS │
└──────┬───────┘  commands + ack      │         + SQLite (WAL)        │   realtime   │  + Chart.js  │
       │ HTTP GET .bin (OTA)          └───────────────┬───────────────┘              └──────────────┘
       └──────────────────────────────────────────────┘
                                     uploads/firmware/<id>/firmware.bin
```

- **1 nguồn sự thật**: backend tự kiểm tra mọi điều kiện an toàn (online, busy, tương thích firmware, OTA trùng) — frontend chỉ là UI.
- **Context (`ctx`)**: toàn bộ repos/services/io/bus được wire trong `context.js`; mọi layer dùng chung.
- **Namespaces**: `/device` cho ESP32, `/` cho browser. `ctx.emitWeb` / `ctx.sendToDevice`.
- **Command pattern**: mọi lệnh điều khiển có `commandId`, lưu bảng `commands`, chờ `device_ack` (timeout 5s), phát realtime `device:ack` lên web.

### Cấu trúc thư mục

```
bin/www                 server bootstrap (PORT env, default 3000)
app.js                  Express app + mounts
context.js              wiring repos/services/bus/io
db/database.js          schema (CREATE IF NOT EXISTS + migration cột)
db/seed.js              mở DB + seed exercises mặc định
utils/                  constants, validators, version (semver), time, id, logger, eventBus
repositories/           device, exercise, session, telemetry, event, command, firmware, ota
services/               device, exercise, session, telemetry, event, command, control, analytics, firmware, ota
socket/                 socketEvents, index, deviceSocket (ESP32), webSocket (browser/legacy)
routes/                 devices, controls, exercises, sessions, telemetry, progress, firmware, ota, firmwareDownload
public/                 SPA (views/index.html, stylesheets/rehab.css, javascripts/*)
uploads/firmware/       binary firmware (gitignored, env FIRMWARE_DIR)
scripts/                integration-test, e2e-test, ota-test
docs/                   tài liệu
```

---

## 2. Tính năng

### Điều khiển thiết bị
- **Exercise**: start/pause/resume/stop theo bài tập có nhiều bước (phase FORWARD/REVERSE/REST, direction, speed PWM 0-255, duration), cycles 1-999. Session tự tạo khi start, hoàn thành khi nhận `EXERCISE_COMPLETED` (đúng `completed_cycles = total`).
- **Manual control**: điều khiển từng motor forward/reverse/stop + speed.
- **Emergency stop**: nút toàn cục (topbar) + REST + Socket; luôn khả dụng.
- **Realtime**: trạng thái thiết bị, telemetry 250ms (buffer 240 điểm vẽ chart), event, ack — tất cả đẩy web qua Socket.IO.

### Quản lý bài tập
- CRUD exercise + **step builder** trên frontend (thêm/xoá/sắp xếp bước, edit fetch chi tiết đầy đủ).
- Validation chặt: name 2-100, cycles 1-999, durationMs 100-600000, speed 0-255, steps 1-64.
- Seed sẵn: `basic-knee-01` (10 cycles), `slow-recovery-01` (5 cycles), `interval-knee-01` (8 cycles).

### Dữ liệu & phân tích
- Ghi `telemetry` + `events` + `commands` đầy đủ (audit trail).
- **Session analytics**: completion rate, duration, avg/min/max motor command, phase breakdown — tính on-demand.
- **Progress**: thống kê tổng quan + chart hoàn thành theo session.
- **Raw Data**: bảng telemetry global, filter theo device, pagination, xuất CSV.

### OTA Firmware Management (chi tiết: [OTA.md](OTA.md))
- Upload `.bin` qua HTTP multipart → backend tự tính **SHA-256**, validate semver, cấm trùng version (bản ghi bất biến).
- Metadata DB: version, filename, size, sha256, release notes, hardware_model, protocol_version.
- `ota:start` qua Socket.IO (chỉ command/status/progress/result — **không truyền binary qua socket**); ESP32 tự tải `.bin` qua HTTP từ server.
- State machine: `PENDING → SENT → ACCEPTED → DOWNLOADING → VERIFYING → INSTALLING → REBOOTING → SUCCESS / FAILED / TIMEOUT`.
- **Xác nhận 2 lớp**: `ota:completed` chỉ là "chờ xác nhận" — thành công thật khi ESP32 reboot, kết nối lại và báo đúng `firmwareVersion` mới (`confirmed_firmware_version`); lệch version → `OTA_REVERTED`.
- Timeout tổng 5 phút (`OTA_TIMEOUT_MS`), ack timeout 5s → `OTA_COMMAND_TIMEOUT`.
- Guard chặt: offline, đang EXERCISE/MANUAL/motor chạy, hardware/protocol không tương thích, đang có OTA khác → đều 409/404 với error code rõ ràng.
- Frontend: trang Firmware (upload/list/history), dashboard hiện "Update available", confirm modal → overlay tiến trình từng pha; khoá nút Start/Pause/Manual khi OTA đang chạy.

---

## 3. REST API (tóm tắt — đầy đủ: [API.md](API.md))

| Nhóm | Endpoint |
|---|---|
| Health | `GET /api/health` |
| Devices | `GET /api/devices`, `GET /api/devices/:id` |
| Controls | `POST /api/devices/:id/manual` · `/stop` · `/emergency-stop` · `/exercise/start|pause|resume|stop` |
| Exercises | `GET/POST /api/exercises`, `GET/PUT/DELETE /api/exercises/:id` |
| Sessions | `GET /api/sessions` (filter `deviceId`,`exerciseId`,`status`, pagination), `GET /api/sessions/:id`, `/:id/telemetry`, `/:id/events`, `/:id/analytics` |
| Telemetry | `GET /api/telemetry` (`deviceId`, pagination) |
| Progress | `GET /api/progress` |
| Firmware | `POST /api/firmware` (multipart) · `GET /api/firmware[/:id]` · `DELETE /api/firmware/:id` · `GET /firmware/:id/firmware.bin` |
| OTA | `POST /api/devices/:id/ota` · `GET /api/devices/:id/ota` · `GET /api/ota[/:id]` |

Convention: thành công `{ ok: true, ... }`, lỗi `{ ok: false, error, message? }` + HTTP status 4xx/5xx.

---

## 4. Socket.IO (tóm tắt — đầy đủ: [SOCKET_EVENTS.md](SOCKET_EVENTS.md))

| Hướng | Event chính |
|---|---|
| ESP32 → Backend | `device_connected` (kèm `firmwareVersion`, `hardwareModel`, `protocolVersion`), `device_heartbeat`, `device_telemetry`, `device_event`, `device_ack`/`command_ack`, `device_error`, `ota:started/progress/verifying/installing/rebooting/completed/failed` |
| Backend → ESP32 | `exercise:start/pause/resume/stop`, `motor:control`, `motor:stop`, `emergency:stop`, `ota:start {commandId, version, url, sha256, size}` |
| Frontend → Backend | `command:manual`, `exercise:*`, `stop`, `emergency_stop` (đều có `commandId` + ack callback) |
| Backend → Frontend | `device:status/telemetry/event/ack`, `exercise:*`, `session:created/updated`, `emergency:stopped`, `ota:status/success/failed` |

Heartbeat/telemetry giữ thiết bị ONLINE; im 15s (`DEVICE_TIMEOUT_MS`) → OFFLINE. Legacy protocol (`message`, `servo1/2`, `web-get-data`) vẫn hoạt động.

---

## 5. Database (SQLite, WAL — đầy đủ: [DATABASE.md](DATABASE.md))

`devices` · `exercises` · `exercise_steps` · `sessions` · `telemetry` · `events` · `commands` · `firmware` · `ota_updates`

- File `rehab.db` (env `DB_PATH`/`DATA_DIR`), đã gitignore cùng `-shm`/`-wal`.
- Migration nhẹ tự chạy khi boot (vd. thêm cột `hardware_model`, `protocol_version` vào `devices`).
- Reset: xoá file DB → schema tự tạo + seed exercises.

---

## 6. Chạy dự án

```powershell
npm install

npm start            # server tại http://localhost:3000 (env PORT)
npm run dev          # nodemon
```

Frontend mở ngay tại `/` (SPA). Không cần build step.

### Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PORT` | 3000 | Cổng HTTP |
| `DB_PATH` / `DATA_DIR` | `./rehab.db` | Vị trí database |
| `DEVICE_TIMEOUT_MS` | 15000 | Heartbeat timeout → OFFLINE |
| `COMMAND_TIMEOUT_MS` | 5000 | Ack timeout cho lệnh điều khiển |
| `TELEMETRY_SAMPLE_MS` | 500 | Khuyến nghị tần suất gửi telemetry của ESP32 |
| `FIRMWARE_DIR` | `./uploads/firmware` | Nơi lưu binary OTA |
| `FIRMWARE_MAX_SIZE` | 8388608 (8MB) | Giới hạn upload firmware |
| `OTA_TIMEOUT_MS` | 300000 | Timeout tổng 1 phiên OTA |
| `PUBLIC_BASE_URL` | (theo request) | Host ESP32 dùng tải firmware (khi đứng sau proxy) |

---

## 7. Kiểm thử

```powershell
node scripts/integration-test.js   # in-process: boot app thật + mock ESP32 + web client   (10 checks)
node scripts/ota-test.js           # OTA end-to-end: upload/download/flow/guards/reconnect (37 checks)

$env:PORT="3457"; node bin/www     # terminal 1: server thật
node scripts/e2e-test.js           # terminal 2: e2e test                           (11 checks)
```

Toàn bộ PASS: integration 10/10 · OTA 37/37 · e2e 11/11.

---

## 8. ESP32-C3 cần làm gì (đầy đủ: [INTEGRATION.md](INTEGRATION.md))

1. Kết nối `ws://<server>/device` với `auth: { deviceId }`.
2. Gửi `device_connected` `{ id, name?, firmwareVersion?, hardwareModel?, protocolVersion?, capabilities? }`.
3. Gửi `device_telemetry` ~500ms/lần và mỗi khi đổi state.
4. **Ack mọi lệnh**: `device_ack { commandId, status: "ack" }`.
5. Gửi `device_event` cho các chuyển trạng thái (`EXERCISE_COMPLETED` kèm `{ data: { cycles } }`...).
6. **OTA**: nhận `ota:start` → ack → tải `url` (HTTP) + `ota:progress` → verify SHA-256 (lệch → `ota:failed {errorCode:"OTA_HASH_MISMATCH"}`, không flash) → `ota:verifying/installing/rebooting` → reboot → kết nối lại và báo **firmwareVersion mới**.

---

## 9. Giới hạn đã biết

- **Chưa có authentication/authorization** (REST + Socket.IO) — khuyến nghị chạy trong mạng LAN tin cậy hoặc đặt reverse-proxy auth phía trước.
- Binary firmware lưu local (`uploads/`) — không bền khi redeploy; dùng `FIRMWARE_DIR` trỏ sang volume nếu cần.
- Rollback OTA là trách nhiệm bootloader ESP32 (OTA partition), server không tự rollback.
- Windows: không dùng PowerShell `Get-Content`/`Set-Content` để sửa file JS (hỏng encoding) — dùng editor/tool.
