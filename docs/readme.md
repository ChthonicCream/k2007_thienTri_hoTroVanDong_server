# K2007 Thiên Trí · Hỗ trợ vận động

ESP32-C3 kết nối qua Socket.IO `/device`. Express phục vụ REST, Socket.IO `/` và dashboard HTML/CSS/JS. SQLite lưu phiên tập, telemetry và lịch sử cập nhật firmware. [Chạy và kiểm thử tại máy](../README.md).

| Tài liệu | Nội dung |
| --- | --- |
| [REST API](API.md) | Endpoint, request và validation |
| [Socket.IO](SOCKET_EVENTS.md) | Sự kiện, payload và giao thức cũ |
| [Tích hợp ESP32](INTEGRATION.md) | Vòng đời thiết bị và phiên tập |
| [OTA](OTA.md) | Upload, cập nhật và xác nhận firmware |
| [SQLite](DATABASE.md) | Lưu trữ, migration và dữ liệu mẫu |
| [Frontend](FRONTEND.md) | Dashboard, các view và trạng thái |

`bin/www` khởi động server. `app.js` gắn route, `context.js` kết nối services và repositories, còn `socket/` xử lý giao tiếp thời gian thực.

## Cấu hình

| Biến | Mặc định | Công dụng |
| --- | --- | --- |
| `HOST` · `PORT` | Mọi giao diện · `4000` | Địa chỉ và cổng lắng nghe. Dùng `127.0.0.1` khi chạy thử tại máy |
| `DATA_DIR` · `DB_PATH` | Thư mục dự án · `<DATA_DIR>/rehab.db` | `DB_PATH` ghi đè đường dẫn SQLite |
| `DEVICE_TIMEOUT_MS` · `DEVICE_STATE_PERSIST_MS` | `15000` · `2000` | Timeout thiết bị và khoảng ghi trạng thái |
| `COMMAND_TIMEOUT_MS` | `5000` | Thời gian chờ ack |
| `TELEMETRY_SAMPLE_MS` | `500` | Khoảng ghi mẫu telemetry |
| `FIRMWARE_DIR` · `FIRMWARE_MAX_SIZE` | `uploads/firmware` · `8388608` byte | Nơi lưu và giới hạn upload firmware |
| `OTA_TIMEOUT_MS` · `PUBLIC_BASE_URL` | `300000` · origin của request | Timeout OTA và origin tải firmware dành cho thiết bị |
| `CORS_ORIGIN` · `LOG_LEVEL` | `*` · `info` | Origin được phép cho Socket.IO và mức log |

REST và Socket.IO chưa có xác thực hoặc phân quyền. Dùng môi trường mạng tin cậy. Khi triển khai lại, lưu SQLite và firmware trên ổ đĩa bền vững.
