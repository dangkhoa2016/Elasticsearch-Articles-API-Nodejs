# Hợp đồng xác thực và bảo mật backend

> 🌐 Language / Ngôn ngữ: [English](security.md) | **Tiếng Việt**

## Provision và cấu hình runtime

Không tài khoản mặc định hay đăng ký công khai. Provision offline khi API dừng, một operator,
file ngoài source, thư mục riêng, đường dẫn tuyệt đối, mode 0600. Utility đọc mật khẩu từ stdin
(12–256 byte UTF-8), tạo salt ngẫu nhiên và scrypt hash, từ chối username trùng.
Không truyền mật khẩu qua tham số, commit user file hoặc đặt trong biến frontend. Bash tắt tracing:

    export AUTH_USERS_FILE=/absolute/private/path/to/users.json
    read -r -s -p 'Password: ' password; printf '\n'
    printf '%s\n' "$password" | node src/manual/provision-user.js chosen-user viewer
    unset password

Role: viewer, editor, admin. Đổi/thu hồi offline và restart để reload và revoke session.
Utility chỉ thêm user, không phải dịch vụ quản lý tài khoản. Không chỉnh file đồng thời.
Không đưa password/hash vào evidence.

| Biến | Hợp đồng |
| --- | --- |
| AUTH_USERS_FILE | Bắt buộc khi startup; JSON riêng tối đa 100 user/64 KiB |
| SQLITE_DATABASE_PATH | File tuyệt đối đã tồn tại; bắt buộc production; default local là seed phát sinh |
| CORS_ALLOWED_ORIGINS | Origin HTTP(S) chính xác phân cách dấu phẩy; không wildcard; rỗng là không cross-origin |
| HOST / PORT | Mặc định 127.0.0.1 / 8080 |
| ELASTICSEARCH_URL | HTTPS tường minh ở production; HTTP loopback chỉ nonproduction |
| defaultIndex | Index cụ thể chữ thường, bắt buộc production; tên biến phân biệt hoa thường |
| ELASTICSEARCH_USERNAME / ELASTICSEARCH_PASSWORD | Cả hai bắt buộc production; inject riêng, không nhúng URL |
| ELASTICSEARCH_CA_FILE | CA tin cậy tuyệt đối tùy chọn cho TLS private |

Dùng bản runtime SQLite riêng; export env trước API/import/replay. bin/www và import đọc .env.local
ở development; replay đọc env export; production không tự đọc .env.local.
Chỉ import khi index mới rỗng được duyệt và API đã dừng. Với cặp SQLite/index managed
đã nghiệm thu, không reimport/reseed; chỉ startup khi policy/mapping/pending/count PASS.
Xem [đồng bộ](search-synchronization.vi.md).
OpenSearch HTTP loopback không bảo mật chỉ dùng cục bộ ngoài production (ví dụ NODE_ENV=development hoặc test); không chuyển tiếp cổng.
Production cần TLS xác thực, endpoint được bảo vệ (managed HTTPS hoặc network engine riêng),
quyền trên index và đọc cluster settings cho guard;
identity provision index riêng. Cần nghiệm thu handshake và quyền theo môi trường thực tế.

## HTTP API

POST /api/auth/login JSON chỉ gồm username/password, trả token opaque, expiresAt (Unix ms), user gồm username/role.
Authorization: Bearer cho request bảo vệ. GET /api/auth/me trả user; POST /api/auth/logout trả 204 và revoke.
Không lưu token trong URL, localStorage, log, cache key, analytics hoặc truyền qua đổi endpoint/redirect.
Dùng HTTPS ingress tin cậy (ví dụ proxy managed của Render), API bind đúng interface
hosting yêu cầu. Không cookie auth.

Cả năm resource và search yêu cầu auth. Mọi role GET/HEAD; editor/admin POST/PUT/PATCH; chỉ admin DELETE.
Editor được sửa quan hệ qua update hợp lệ. Method khác bị từ chối; không GET/HEAD delete alias.
CORS không thay auth: origin chính xác, preflight, không ambient cookie; no-store cho API.
401 session/login lỗi; 403 role/origin; 400 input; 415 media type; 413 body lớn; 429 login limit (Retry-After: 60).
503 SEARCH_SYNC_PENDING sau commit không được retry mutation; đọc ID và reconcile.

POST dùng field đã validate/default. PUT/PATCH là replacement đầy đủ, thiếu relation array bị từ chối,
array rỗng chủ ý unlink. ID nguyên dương an toàn; giới hạn pagination/body, từ chối key trùng/không biết.
Login JSON 4 KiB, content 1 MiB, không compressed body. Article content 500.000 ký tự, abstract/comment 100.000,
label 255, tối đa 1.000 ID quan hệ duy nhất. CRUD skip tối đa 1.000.000, take tối đa 50.
Xem [search](article-search.vi.md).

## Giới hạn vận hành

Một process: session một giờ, tối đa 1.024, restart mất session. Chỉ lưu digest trong RAM.
Login limit global 30/min, hai KDF đồng thời; client xấu có thể tiêu thụ quota.
Không rate limit phân tán, quản lý tài khoản, refresh token, MFA/SSO.
Nhật ký yêu cầu chỉ ghi phương thức HTTP, mã trạng thái và thời gian xử lý; cảnh báo đồng bộ chỉ ghi thông báo cố định. Không ghi URL, query, header/body, lỗi transport hoặc SQL. Proxy không log authorization, password hay query nhạy cảm.
Manual tool chỉ operator; không công khai. Không secrets trong source/evidence.

`yarn test` gồm HTTP loopback và SQLite thật nhưng search mô phỏng trong security tests.
Không thay thế nghiệm thu TLS OpenSearch và production. Frontend dùng authenticated transport.

GET/HEAD và PUT/PATCH hợp lệ với bản ghi không tồn tại trả 404 NOT_FOUND; yêu cầu ghi này không commit SQL. DELETE vẫn lặp an toàn.
