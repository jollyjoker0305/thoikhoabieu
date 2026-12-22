# Lớp 6A01 — Standalone Sync Server & Portal (`sync-server/`)

Máy chủ tự lưu trữ (self-hosted) giúp đồng bộ lịch sử ôn tập từ mọi thiết bị học sinh về máy tính cá nhân (**không cần `npm install`**, chạy hoàn toàn bằng Node.js built-in).

> Standalone, zero-dependency Node.js sync server + Vietnamese web portal with automatic MC primary / Jolly backup failover and one-click Jolly → MC migration.

---

## 1. Kiến trúc & Ánh xạ Cloudflared (Ports & Cloudflared Alignment)

| Vai trò (Role) | Tên miền Cloudflared | Local URL | Cổng mặc định | Tệp dữ liệu mặc định |
| --- | --- | --- | --- | --- |
| **MC** (`--role mc`) — Máy chính | `https://mc.versehub.io` | `http://localhost:25565` | `25565` | `sync-server/data/mc-history.json` |
| **Jolly** (`--role jolly`) — Máy dự phòng | `https://jolly.versehub.io` | `http://localhost:3323` | `3323` | `sync-server/data/jolly-history.json` |

- Trình duyệt của học sinh tự động đồng bộ ngầm về `https://mc.versehub.io/api/study-sync` trước; nếu máy MC đang tắt hoặc không phản hồi, trình duyệt tự động chuyển sang máy dự phòng `https://jolly.versehub.io/api/study-sync`.
- Dữ liệu được ghi **atomic** (`*.tmp` → `renameSync`) nên tắt máy đột ngột không làm hỏng file JSON.
- Toàn bộ bài làm được gộp **idempotent** theo `attempt.id`: không bao giờ trùng lặp và không mất bài cũ ngay cả khi `localStorage` của trình duyệt chỉ giữ 30 bài gần nhất.

---

## 2. Khởi chạy nhanh (Quick Start)

Yêu cầu: **Node.js 18+** (khuyến nghị Node 20/22). Không cần cài thêm gói npm nào.

### Trên máy MC (Máy chính — cổng `25565`)
- Cách 1: Nháy đúp file [`start-mc.bat`](./start-mc.bat)
- Cách 2: Chạy bằng dòng lệnh:
  ```bash
  node sync-server/server.mjs --role mc
  ```
- Mở cổng quản trị trên trình duyệt: `http://localhost:25565` (hoặc `https://mc.versehub.io`).

### Trên máy Jolly (Máy dự phòng — cổng `3323`)
- Cách 1: Nháy đúp file [`start-jolly.bat`](./start-jolly.bat)
- Cách 2: Chạy bằng dòng lệnh:
  ```bash
  node sync-server/server.mjs --role jolly
  ```
- Mở cổng quản trị trên trình duyệt: `http://localhost:3323` (hoặc `https://jolly.versehub.io`).

---

## 3. Bảo mật & Đăng nhập Cổng quản trị (Authentication)

Vì `mc.versehub.io` và `jolly.versehub.io` được mở qua Cloudflared, cổng quản trị và toàn bộ API quản trị/migrate đều yêu cầu xác thực:

- **Tài khoản mặc định** (trùng với trang chính để dễ nhớ):
  - Tài khoản: `ad`
  - Mật khẩu: `6a01`
- **Tự động đọc `.env.local` / `.env`**: Máy chủ tự động đọc các biến `ADMIN_USER`, `ADMIN_PASSWORD`, `AUTH_SECRET` (hoặc `PORTAL_USER`, `PORTAL_PASSWORD`, `MIGRATE_SECRET`) từ `.env.local` / `.env` ở thư mục gốc dự án (hoặc `sync-server/.env.local`) mà không cần cấu hình trùng lặp. Biến môi trường đặt trực tiếp trong shell luôn có độ ưu tiên cao nhất.
- **Xác thực đẩy dữ liệu Jolly → MC (`X-Migrate-Key`)**:
  - Khi **không** đặt `MIGRATE_SECRET`, khóa mặc định được tạo từ `sha256(portalUser + ":" + portalPassword + ":study-sync-migrate-v1")` — **độc lập hoàn toàn với `AUTH_SECRET`**. Nhờ vậy, máy MC (dù có `AUTH_SECRET` riêng trong `.env.local`) và máy Jolly (không có `.env.local`) vẫn tự khớp khóa miễn là dùng chung tài khoản/mật khẩu đăng nhập.
  - Nếu 2 máy dùng khác mật khẩu, có thể đặt cùng một giá trị `MIGRATE_SECRET` trên cả MC và Jolly, hoặc nhập trực tiếp Khóa Migrate / mật khẩu MC vào ô **🔑 Khóa Migrate tùy chọn** trên giao diện Jolly.
  - Khi đẩy dữ liệu, Jolly gửi khóa qua cả header `X-Migrate-Key` và trường `migrateKey` trong JSON body (phòng trường hợp proxy/redirect lọc header tùy chỉnh). Khi khởi động và khi có yêu cầu, máy chủ in log có thời gian kèm mã vân tay khóa 8 ký tự (`fp=...`, không bao giờ in mật khẩu/khóa gốc) và danh sách tệp `.env` đã nạp (`Env Loaded`).
- **Phân quyền route**:
  - **Công khai (Public)**: `GET /` (hiển thị form đăng nhập, không nhúng dữ liệu học sinh), `OPTIONS /api/*`, `GET /api/health` (chỉ trả `{ ok, role, serverName }` khi chưa đăng nhập), `POST /api/study-sync` (bật CORS để trình duyệt tại `https://a01.versehub.io` tự động báo cáo lịch sử), và `/api/auth/*`.
  - **Yêu cầu cookie phiên đăng nhập (`study_portal_session`, HttpOnly)**: `GET /api/history`, `GET /api/attempt`, `GET /api/export`, `POST /api/device-label`, `POST /api/check-target`, `POST /api/migrate-to-mc`.
  - **Xác thực server-to-server (`X-Migrate-Key` hoặc cookie phiên)**: `POST /api/migrate-receive`.

---

## 4. Tùy chọn CLI & Biến môi trường (CLI Flags & Env Vars)

| Cờ CLI | Biến môi trường | Mặc định | Mô tả |
| --- | --- | --- | --- |
| `--role mc\|jolly` | `ROLE` | `mc` | Chọn vai trò máy chủ (`mc` hoặc `jolly`) |
| `--port <num>` | `PORT` | `25565` (mc) / `3323` (jolly) | Cổng lắng nghe HTTP |
| `--data <path>` | `DATA_FILE` | `sync-server/data/<role>-history.json` | Đường dẫn file JSON lưu dữ liệu |
| `--target <url>` | `MIGRATE_TARGET` | `https://mc.versehub.io` | Địa chỉ máy MC đích khi đẩy dữ liệu từ Jolly |
| — | `PORTAL_USER` / `ADMIN_USER` | `ad` | Tài khoản đăng nhập cổng quản trị |
| — | `PORTAL_PASSWORD` / `ADMIN_PASSWORD` | `6a01` | Mật khẩu đăng nhập cổng quản trị |
| — | `AUTH_SECRET` | *(default)* | Khóa ký HMAC cho cookie phiên `study_portal_session` (độc lập với khóa Migrate) |
| — | `MIGRATE_SECRET` | `sha256(user:pass:study-sync-migrate-v1)` | Khóa dùng chung (`X-Migrate-Key`) giữa Jolly và MC |

Ví dụ chạy tùy chỉnh trên cổng và file riêng:
```bash
node sync-server/server.mjs --role jolly --port 3324 --data ./scratch-jolly.json --target http://localhost:25566
```

---

## 5. Sử dụng Cổng quản trị & Đẩy dữ liệu Jolly → MC

1. **Xem lịch sử & gắn tên thiết bị**:
   - Mở `http://localhost:25565` (MC) hoặc `http://localhost:3323` (Jolly).
   - Bấm **✏️ Đặt tên** trên thẻ thiết bị (ví dụ: `iPad Lớp 6A01`, `Điện thoại của mẹ`) để dễ nhận diện thay cho mã UUID.
   - Bấm vào thẻ thiết bị hoặc dùng bộ lọc (Thiết bị, 9 môn Lớp 6, Đề minh họa / Đề ngẫu nhiên) để lọc bài làm.
   - Bấm **Xem chi tiết** trên từng lượt thi để xem đầy đủ từng câu hỏi, đáp án học sinh chọn, giải thích, ảnh chụp bài tự luận Toán (nếu có), nhận xét AI, chữ AI đọc được (`recognizedText`) và bài chữa mẫu (`improvedAnswer`).
   - Bấm **⬇️ Xuất JSON** để tải bản sao lưu toàn bộ dữ liệu bất cứ lúc nào.

2. **Đẩy dữ liệu từ Jolly sang MC khi máy MC bật lại**:
   - Mở trang quản trị của **Jolly** (`https://jolly.versehub.io` hoặc `http://localhost:3323`).
   - Trong khung **🚀 Đẩy dữ liệu dự phòng từ Jolly sang MC**:
     - Địa chỉ đích mặc định là `https://mc.versehub.io` (có thể sửa thành địa chỉ LAN nếu cần).
     - Bấm **🔍 Kiểm tra kết nối MC** để chắc chắn máy MC đã online.
     - (Tùy chọn) Tích **"Xóa bản tạm trên Jolly sau khi đẩy thành công"** nếu muốn dọn gọn bản tạm trên Jolly sau khi MC xác nhận lưu xong.
     - Bấm **🚀 Đẩy toàn bộ dữ liệu sang MC**. Mọi thiết bị, tên thiết bị, ý đã thuộc, điểm cao nhất và toàn bộ bài làm sẽ được gộp sang MC mà không tạo bản trùng lặp.

---

## 6. Danh sách API (Endpoints Reference)

- `GET /` — Giao diện quản trị tiếng Việt (`portal.html`, hiển thị màn hình đăng nhập khi chưa xác thực).
- `GET /api/health` — Công khai (chỉ trả `{ ok, role, serverName }` khi chưa đăng nhập; trả đầy đủ số liệu khi có cookie phiên hoặc `X-Migrate-Key`).
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` — Đăng nhập/đăng xuất bằng cookie `HttpOnly` ký HMAC (`study_portal_session`).
- `POST /api/study-sync` — Công khai (CORS `*`), nhận gói đồng bộ từ trình duyệt học sinh (tối đa 15 MB, `OPTIONS` → `204`).
- `GET /api/history` *(Auth)* — Trả về thống kê và danh sách thiết bị + tóm tắt bài làm (đã lược `examSnapshot` & `essayImages` để tải nhanh).
- `GET /api/attempt?deviceId=...&attemptId=...` *(Auth)* — Trả về toàn bộ `ExamAttemptRecord` cho cửa sổ Xem chi tiết.
- `POST /api/device-label` *(Auth)* — Cập nhật tên gợi nhớ (`nickname`) cho một `deviceId`.
- `POST /api/check-target` *(Auth)* — Kiểm tra máy chủ MC đích có đang hoạt động hay không.
- `POST /api/migrate-receive` *(`X-Migrate-Key` hoặc Auth)* — Nhận và gộp toàn bộ thiết bị/bài làm từ máy chủ khác (idempotent).
- `POST /api/migrate-to-mc` *(Auth)* — Đẩy toàn bộ dữ liệu hiện tại sang MC đích kèm header `X-Migrate-Key` (timeout 15s, trả về HTTP `502` nếu MC đang tắt).
- `GET /api/export` *(Auth)* — Tải xuống toàn bộ file JSON sao lưu.
