# Triển khai backend

> 🌐 Language / Ngôn ngữ: [English](deployment.md) | **Tiếng Việt**

Dockerfile phục vụ đóng gói; chưa triển khai production. Chốt hosting, ngân sách, domain, bản vá OpenSearch
và chính sách truy cập trước khi cấp tài nguyên. Thiết kế REST một writer không đổi.

## Topology

Một VPS Linux (đề xuất ban đầu 4 vCPU, 8 GiB RAM, 75+ GB đĩa cho synthetic demo, không phải benchmark).
Host hỗ trợ Docker và engine riêng với vm.max_map_count >= 262144; không đổi kernel host dùng chung.
Hệ điều hành được hỗ trợ, cập nhật bảo mật, firewall, SSH hạn chế và backup.

- Chỉ reverse proxy HTTPS tin cậy public. API bind loopback cho proxy trên host hoặc network container private.
- Một container API, một process writer, không replica hay release chồng lấn. Dừng writer cũ trước khi thay thế/import/replay.
- SQLite và sidecar nằm trong persistent directory ghi được, không nằm trong layer. File user riêng mode 0600, UID 1000 (node).
- OpenSearch network riêng, không publish 9200/9300/9600; data persistent; bật Security plugin, TLS certificate riêng,
  CA tin cậy, xác minh hostname. Không demo cert/user, tắt TLS verification hoặc dùng cluster chung.
- Backup SQLite là nguồn chính. Dừng writer để backup offline nhất quán (gồm sidecar nếu có), hoặc dùng backup API.
  Giữ file tài khoản riêng và test restore; index có thể rebuild từ SQL. Git bundle không phải backup runtime.

Chọn bản OpenSearch 2.19.x đã vá và review advisory hiện hành. Kết quả kiểm thử 2.19.0 chỉ áp dụng bản đó.
2.19.8 đã được nhà phát triển công bố để sửa lỗi bảo mật cuối 2026; chốt bản vá và digest rồi test scoped
tương thích và TLS riêng.

## Build

Từ checkout sạch có Dockerfile và .dockerignore:

    docker build -t content-api:local .

Multi-stage Node 24 Debian Trixie, Yarn 1.22.22 frozen, production dependency, non-root;
build kiểm tra load native SQLite. Không chứa private file trong build context. Khi deploy dùng digest đã kiểm tra,
ghi source revision và digest base image. Build local không push image.

## Runtime configuration

    NODE_ENV=production
    HOST=0.0.0.0
    PORT=8080
    SQLITE_DATABASE_PATH=/data/full-demo.sqlite3
    AUTH_USERS_FILE=/data/users.json
    ELASTICSEARCH_URL=https://opensearch:9200
    defaultIndex=content_articles
    ELASTICSEARCH_CA_FILE=/trust/root-ca.pem

Inject ELASTICSEARCH_USERNAME/PASSWORD riêng; CORS_ALLOWED_ORIGINS gồm origin frontend được duyệt chính xác,
hoặc rỗng trước frontend. Không đưa secrets vào VITE, Git, image, URL, log. Mount CA read-only, không chia CA key
hay admin certificate/key cho API. Quyền runtime giới hạn index cụ thể và đọc cluster settings; identity provision riêng.

Các lệnh sau là mẫu, chưa cấp tài nguyên. Khai báo IMAGE, DATA_DIR, TRUST_DIR, PRIVATE_NETWORK, RUNTIME_ENV, IMPORT_ENV.
Env file mode 0600; DATA_DIR persistent mode 0700, UID 1000. TRUST_DIR chỉ chứa CA công khai phù hợp.
Hai env cùng DB/index/search host HTTPS; import identity có quyền provision riêng.

Khởi tạo một lần khi API dừng, đường dẫn mới:

    docker run --rm --network none \
      --mount "type=bind,src=$DATA_DIR,dst=/data" "$IMAGE" \
      yarn seed:full /data/full-demo.sqlite3

Tạo tài khoản ngoại tuyến qua stdin theo [bảo mật](security.vi.md); ví dụ admin cục bộ:

    read -r -s -p "Choose a password: " password; printf "\n"
    printf "%s\n" "$password" | docker run --rm -i --network none \
      -e AUTH_USERS_FILE=/data/users.json \
      --mount "type=bind,src=$DATA_DIR,dst=/data" "$IMAGE" \
      node src/manual/provision-user.js local-admin admin
    unset password

Không tài khoản mặc định hoặc tạo lại DB khi restart.
Khi engine TLS riêng đã cấu hình action.auto_create_index=false, dừng API và import:

    docker run --rm --network "$PRIVATE_NETWORK" --env-file "$IMPORT_ENV" \
      --mount "type=bind,src=$DATA_DIR,dst=/data" \
      --mount "type=bind,src=$TRUST_DIR,dst=/trust,readonly" "$IMAGE" \
      yarn search:import

Chạy một API container với runtime identity và mount tương tự sau reverse proxy. Không expose API trực tiếp;
proxy trên host chỉ publish 127.0.0.1:8080:8080, hoặc dùng ingress network riêng.
Ví dụ proxy trên host (bỏ tùy chọn -p nếu proxy cùng mạng container riêng):

    docker run -d --name content-api --init \
      --network "$PRIVATE_NETWORK" --env-file "$RUNTIME_ENV" \
      -p 127.0.0.1:8080:8080 \
      --mount "type=bind,src=$DATA_DIR,dst=/data" \
      --mount "type=bind,src=$TRUST_DIR,dst=/trust,readonly" "$IMAGE"

Dùng --init và dừng container cũ trước thay thế. Kiểm tra drain request thực tế; bin/www chưa có custom drain handler.

GET / là liveness; startup đợi kiểm tra SQL/index trước listen, không phải continuous readiness.
Search thật kiểm tra phụ thuộc. Không restart-loop khi thiếu index/pending lỗi. Dừng writer, reconcile-search.js
cùng cấu hình rồi kiểm tra parity; không retry mutation đã commit.

## Nghiệm thu trước khi deploy frontend

1. Duyệt provider, ngân sách, region, hostname API, access policy; xác minh filesystem persistent, JVM và kernel.
2. Xác minh image, context sạch, TLS chain/hostname, search port không public, quyền tối thiểu, HTTPS ingress thật.
3. Khởi tạo dữ liệu synthetic mới 14.530 dòng, import, kiểm tra root/nested/relation parity và pending=0.
4. Test auth/RBAC/CORS allow/deny, health, CRUD, nested search; denied không ghi, log không secrets.
5. Dừng writer, test restart/replacement/persistence DB, user file và engine, pending/recovery không lặp mutation,
   restore offline và shutdown an toàn.
6. Ghi kết quả kiểm thử, phiên bản mã nguồn/image, endpoint và giới hạn. Chỉ khi backend PASS mới cấu hình HTTPS base và origin frontend,
   build/deploy Vue 3 riêng.

Tham khảo: [OpenSearch Docker](https://docs.opensearch.org/latest/install-and-configure/install-opensearch/docker/),
[OVHcloud VPS](https://www.ovhcloud.com/asia/vps/), [Oracle Free Tier](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).
