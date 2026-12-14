# Elasticsearch Articles API — Node.js

> 🌐 Language / Ngôn ngữ: [English](README.md) | **Tiếng Việt**

<p align="center">
  <a href=".github/workflows/ci.yml"><img alt="CI" src="https://github.com/dangkhoa2016/Elasticsearch-Articles-API-Nodejs/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-green.svg"></a>
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white">
  <img alt="Express" src="https://img.shields.io/badge/Express-5.3-404040?logo=express">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-persistent-003B57?logo=sqlite&logoColor=white">
  <img alt="Elasticsearch" src="https://img.shields.io/badge/Elasticsearch-8.19%20%2F%209.6-005571?logo=elasticsearch">
  <img alt="OpenSearch" src="https://img.shields.io/badge/OpenSearch-managed%20%2F%20local-005EB8?logo=opensearch">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-non--root-2496ED?logo=docker&logoColor=white">
  <img alt="Version" src="https://img.shields.io/badge/package-1.0.0-orange">
  <img alt="Docs" src="https://img.shields.io/badge/Docs-EN%20%7C%20VI-informational">
</p>

API REST Express có xác thực quản lý bài viết, tác giả, danh mục, bình luận và quan hệ tác giả. SQLite là cơ sở dữ liệu nguồn; Elasticsearch hoặc OpenSearch là chỉ mục tìm kiếm được xây dựng từ dữ liệu đó. Bảng điều khiển Vue 3 chỉ giao tiếp qua REST.

## Tổng quan

| Thành phần | Cấu hình |
| --- | --- |
| Môi trường chạy | Node.js 24, Express 5.3 |
| ORM / cơ sở dữ liệu | Sequelize 6, SQLite 3 driver |
| Công cụ tìm kiếm | Elasticsearch 8.19.26 / 9.6.0; OpenSearch 2.19.0 / 3.9.0 (runtime cô lập thực tế; clients 8.19.2 / 3.10.0) |
| Xác thực | Token ngẫu nhiên, phân quyền viewer/editor/admin |
| Dữ liệu minh họa | 42.550 bản ghi hư cấu, sinh theo yêu cầu |
| Triển khai | Docker non-root; dự kiến Render một writer, SQLite dùng riêng cho demo hư cấu |
| Trạng thái | Đã gắn tag phiên bản 1.0.0; chưa xác nhận môi trường triển khai thực tế |

## Kiến trúc

```mermaid
flowchart LR
    A[Vue 3] -->|REST| B[Express API]
    B --> C[(SQLite)]
    C --> D[Pending index IDs]
    D --> E[(Elasticsearch or OpenSearch)]
    B --> E
```

Xem [Kiến trúc](docs/architecture.vi.md) và [Cấu hình search engine](docs/search-engines.vi.md). Mặc định OpenSearch, vẫn hỗ trợ ELASTICSEARCH_* và defaultIndex cũ. Chọn elasticsearch rõ ràng, với namespace riêng và quyền đọc template.

## Tính năng

- Thêm, đọc, sửa, xóa dữ liệu có phân trang; truy vấn quan hệ, phân quyền và kiểm tra đầu vào.
- Tìm kiếm toàn văn bài viết và bình luận lồng nhau, lọc chính xác theo tác giả/danh mục, ngày và lượt chia sẻ; sắp xếp và tô sáng kết quả an toàn.
- Tạo tài khoản ngoại tuyến; phiên đăng nhập có hiệu lực một giờ, giới hạn CORS theo nguồn được phép và thông báo lỗi không lộ dữ liệu.
- Ghi hàng đợi đồng bộ trong cùng giao dịch SQL; chủ động nhập và đồng bộ lại chỉ mục; từ chối tìm kiếm khi không thể bảo đảm tính nhất quán.

## Khởi chạy cục bộ

Cần Node.js 24, Yarn Classic 1.22.22 và Docker cho ví dụ OpenSearch cô lập cục bộ (baseline 2.19.0). Triển khai managed dự kiến dùng generation index cô lập và SQLite dùng riêng cho demo; không seed/import vào một index được bảo vệ đã có sẵn như managed production target (xem [chuẩn bị triển khai managed](docs/deployment.vi.md)). Checkout revision đã công bố.

1. **Clone và cài đặt:**

   ```sh
   git clone https://github.com/dangkhoa2016/Elasticsearch-Articles-API-Nodejs.git
   cd Elasticsearch-Articles-API-Nodejs
   yarn install --frozen-lockfile
   ```

2. **Chọn một bộ dữ liệu** để khởi tạo cơ sở dữ liệu mới. Bộ tối giản dùng cho truy vấn thử đầu tiên; native tests tự tạo fixture. Bộ đầy đủ phù hợp để trải nghiệm (5.000 bài viết, 500 tác giả, 50 danh mục và 20.000 bình luận).

   ```sh
   # Tối giản (truy vấn thử đầu tiên)
   yarn seed:minimal
   # HOẶC đầy đủ (trải nghiệm)
   # yarn seed:full
   ```

3. **Xác định database cho API.** Đặt `SQLITE_DATABASE_PATH` theo cơ sở dữ liệu đã chọn trước khi nhập vào OpenSearch và khởi động API. Cả hai chế độ từ chối ghi đè dữ liệu cũ và Git bỏ qua database được tạo. Bộ đầy đủ sinh CSV/JSONL hư cấu có thể tái tạo, không cần dịch vụ AI hay API key và không chứa bài báo thật; xem [tài liệu dataset](datasets/synthetic/README.vi.md). Có thể dùng database tương thích mà bạn có quyền sử dụng. Dùng `yarn seed:generate` để xuất sáu file CSV/JSONL đã xác minh vào `datasets/synthetic/generated/`. Lệnh seed mặc định dùng `src/database/development.sqlite3` (minimal) hoặc `src/database/full-demo.sqlite3` (full); truyền đường dẫn tuyệt đối mới cho lệnh seed để thay đổi. Môi trường triển khai thực tế yêu cầu đường dẫn rõ ràng.

4. **Khởi động một OpenSearch riêng** với policy `action.auto_create_index` hiệu lực từ chối tự tạo chỉ mục đó (`false` hoặc danh sách pattern có thứ tự được hỗ trợ). Xem [đồng bộ tìm kiếm](docs/search-synchronization.vi.md). Ví dụ **chỉ để test cục bộ**:

   ```sh
   docker run -d --name content-demo-opensearch \
     -p 127.0.0.1:9200:9200 --memory 1800m \
     -e discovery.type=single-node \
     -e action.auto_create_index=false \
     -e node.store.allow_mmap=false \
     -e DISABLE_SECURITY_PLUGIN=true \
     -e OPENSEARCH_JAVA_OPTS="-Xms512m -Xmx512m" \
     opensearchproject/opensearch:2.19.0
   ```

   Không chuyển tiếp cổng hoặc công khai OpenSearch thử nghiệm này. Kiểm tra bằng `curl --fail --silent --show-error "http://127.0.0.1:9200/_cluster/health?wait_for_status=yellow&timeout=30s"`; đợi trạng thái yellow hoặc green và `timed_out: false`.

5. **Chọn chỉ mục chưa dùng, khai báo biến môi trường, tạo tài khoản, import và chạy** (Bash):

   ```sh
   export NODE_ENV=development
   export HOST=127.0.0.1 PORT=8080
   export SEARCH_ENGINE=opensearch
   export SEARCH_URL=http://127.0.0.1:9200
   export SEARCH_INDEX=content_demo_articles
   # Với full demo, dùng "$PWD/src/database/full-demo.sqlite3" thay thế.
   export SQLITE_DATABASE_PATH="$PWD/src/database/development.sqlite3"
   umask 077
   private_dir=$(mktemp -d)
   export AUTH_USERS_FILE="$private_dir/users.json"
   export CORS_ALLOWED_ORIGINS=http://127.0.0.1:5173
   read -r -s -p "Choose a password: " password; printf "\n"
   printf "%s\n" "$password" | node src/manual/provision-user.js local-admin admin
   unset password
   yarn search:import
   node bin/www
   ```

   Chỉ import vào index mới rỗng được duyệt rõ ràng, cùng database tương ứng và writer đã dừng; không reimport vào index managed mà một deployment hiện có đang dùng. Mật khẩu dài 12–256 byte UTF-8. Giữ tệp tài khoản riêng tư để dùng khi khởi động lại. Có thể tạo tài khoản viewer/editor bằng cùng công cụ ngoại tuyến. Không tạo lại cơ sở dữ liệu khi khởi động lại. `node bin/www` chạy ở chế độ foreground; `yarn dev` tự tải lại khi sửa mã nguồn. `yarn start` yêu cầu cấu hình triển khai thực tế.

### Thử API

Mở terminal thứ hai, chạy `curl --fail http://127.0.0.1:8080/`. Kết quả mong đợi là HTTP 200 và `Content Management API`. Nếu đã cài Python 3, ví dụ dưới đây hỏi mật khẩu, giữ token trong bộ nhớ, lấy danh sách bài viết, tìm kiếm bộ dữ liệu tối giản rồi đăng xuất. Với bộ đầy đủ, truy vấn không có bộ lọc trả tổng 5.000 bài viết; ví dụ chỉ in số lượng, không in thông tin đăng nhập.

```sh
python3 - <<'PYAPI'
import getpass, json, urllib.request

base = "http://127.0.0.1:8080/api"
def request(path, token=None, payload=None, method="GET"):
    headers = {"Authorization": "Bearer " + token} if token else {}
    body = None
    if payload is not None:
        body = json.dumps(payload).encode()
        headers["Content-Type"] = "application/json"
    with urllib.request.urlopen(
        urllib.request.Request(base + path, data=body, headers=headers, method=method),
        timeout=15,
    ) as response:
        raw = response.read()
        return json.loads(raw) if raw else None

token = request("/auth/login", payload={
    "username": "local-admin", "password": getpass.getpass("Password: ")
}, method="POST")["token"]
try:
    print("Articles:", request("/articles?take=1&showTotal=true", token)["total"])
    print("All search:", request("/search/articles?size=1", token)["total"])
    print("Comment matches:", request("/search/articles?q=invented&scope=comments", token)["total"])
finally:
    request("/auth/logout", token, method="POST")
PYAPI
```

Với bộ tối giản, cả ba số đều là 1. Khi dùng xong, dừng API bằng Ctrl+C và chạy `docker stop content-demo-opensearch`. Dashboard Vue 3 là ứng dụng riêng, không cần thiết để thử API.

## REST API

Trừ GET / (health), các đường dẫn có prefix /api.

| Method | Path | Quyền |
| --- | --- | --- |
| POST | /auth/login | Công khai, JSON username/password |
| GET | /auth/me | Đã xác thực |
| POST | /auth/logout | Đã xác thực |
| GET, HEAD | /{resource}, /{resource}/:id | Viewer, editor, admin |
| POST | /{resource} | Editor, admin |
| PUT, PATCH | /{resource}/:id | Editor, admin, payload chỉnh sửa đầy đủ |
| DELETE | /{resource}/:id | Admin |
| GET | /authors/:id/articles, /categories/:id/articles | Đã xác thực |
| GET | /articles/:id/comments | Đã xác thực |
| GET | /search/articles | Đã xác thực |

Resource: articles, authors, categories, comments, authorships. Request bảo vệ cần Authorization Bearer. PUT/PATCH đều là replacement; quan hệ article là mảng ID số. GET/HEAD và PUT/PATCH hợp lệ với bản ghi không tồn tại trả HTTP 404 NOT_FOUND; DELETE vẫn có tính lặp an toàn (không có đường dẫn GET để xóa). Danh sách hỗ trợ skip, take (1–50), showTotal và lọc riêng.

Xem [Tìm kiếm](docs/article-search.vi.md), [Bảo mật](docs/security.vi.md) và [Đồng bộ](docs/search-synchronization.vi.md). HTTP 503 SEARCH_SYNC_PENDING nghĩa là giao dịch SQL đã hoàn tất: không gửi lại yêu cầu ghi dữ liệu. Dừng tiến trình ghi và chạy node src/manual/reconcile-search.js với cùng cấu hình.

## Kiểm thử và triển khai

```sh
yarn run check
yarn test:coverage
```

Quality checks gồm kiểm tra cú pháp, ESLint và unit/integration tests độc lập. Không cần seed database local. Coverage được báo cáo riêng bằng công cụ native Node.js.

Bộ kiểm thử dùng SQLite tạm và kết nối tìm kiếm mô phỏng. Runtime thực tế đã PASS cả bốn phiên bản chính xác ở trên; TLS/auth managed provider và deployment cần nghiệm thu riêng. Ứng dụng chỉ chạy một tiến trình ghi; phiên đăng nhập và giới hạn tần suất nằm trong bộ nhớ. Triển khai Render dự kiến cần HTTPS, SQLite dùng riêng cho demo, TLS managed search được xác thực, quyền tối thiểu và log an toàn. Xem [chuẩn bị triển khai managed](docs/deployment.vi.md) để bootstrap có kiểm soát; chưa nghiệm thu production. Kiểm thử cục bộ không thay thế kiểm chứng trên môi trường triển khai thực tế.

## Tài liệu và đóng góp

- [Tất cả hướng dẫn](docs/README.vi.md) — kiến trúc, search, bảo mật và dữ liệu.
- [Kiểm thử](docs/testing.vi.md) · [Docker và triển khai](docs/deployment.vi.md) · [Xử lý sự cố](docs/troubleshooting.vi.md).
- [Đóng góp](.github/CONTRIBUTING.vi.md) · [Hỗ trợ](.github/SUPPORT.vi.md) · [Chính sách bảo mật](.github/SECURITY.vi.md).
- [Nhật ký thay đổi](CHANGELOG.vi.md). Đã gắn tag phiên bản 1.0.0; chưa có deployment được công bố.

**Tác giả:** Đăng Khoa ([dangkhoa2016](https://github.com/dangkhoa2016)) · i.am@dangkhoa.dev.

## Giấy phép và dữ liệu

Mã ứng dụng: [MIT](LICENSE). Dependency giữ giấy phép riêng. Không phân phối corpus bài viết/bình luận bên thứ ba. Xem [Chính sách dữ liệu](docs/data-policy.vi.md).
