# Triển khai backend

> 🌐 Language / Ngôn ngữ: [English](deployment.md) | **Tiếng Việt**

Trạng thái: chuẩn bị triển khai managed, chưa deploy production.
Việc cấp tài nguyên, mở quyền truy cập, tạo tài khoản và phục hồi runtime cần
phê duyệt riêng. Tài liệu này không cấp quyền thay đổi search cluster.

## Kiến trúc managed

Một Render Docker web service, một Node.js writer và chỉ mục Bonsai managed
OpenSearch 3.9.0 hiện có qua HTTPS được xác thực. SQLite là nguồn chính;
Vue 3 chỉ gọi API. Không self-host engine, tạo thêm index, VPS, chỉnh JVM
hoặc dựng reverse proxy riêng.

| Cấu hình Render | Giá trị dự kiến |
| --- | --- |
| Compute | Starter (tên cũ), 0.5c-512mb: 0,5 CPU, RAM 512 MB |
| Region | Virginia (gần search endpoint US East hiện có) |
| Instances | 1, không autoscale |
| Persistent disk | 1 GB tại /var/data |
| Auto-deploy | Tắt; chỉ deploy đúng revision được duyệt |
| Health check | GET / |
| Ingress | HTTPS Render; origin frontend được duyệt |

Giá niêm yết dự kiến: $7 compute + $0,25 disk/tháng, chưa gồm thuế,
phí workspace/usage và Bonsai. Kiểm tra checkout trước khi cấp tài nguyên;
RAM, độ trễ và bandwidth cần đo thực tế. Free storage tạm không phù hợp SQLite ghi được.
Disk chỉ mount ở service runtime, không có trong build, pre-deploy hay one-off job.
Khi redeploy có disk, Render dừng instance cũ trước instance mới;
chấp nhận downtime thay vì writer chồng lấn.

## Build và cấu hình

Render build Dockerfile hiện có từ Git revision đã duyệt. Build local tùy chọn,
không push image. Ghi nhận revision và image identity thực tế khi triển khai.
Không đưa secrets/file runtime vào Git, build arguments được Dockerfile sử dụng,
image layers, log hoặc frontend.

    NODE_ENV=production
    HOST=0.0.0.0
    SQLITE_DATABASE_PATH=/var/data/content.sqlite3
    AUTH_USERS_FILE=/var/data/auth-users.json
    ELASTICSEARCH_URL=https://your-bonsai-host
    defaultIndex=<existing-approved-index>

Dùng PORT do Render cấp. Inject ELASTICSEARCH_USERNAME/PASSWORD riêng,
không nhúng vào HTTPS origin; ELASTICSEARCH_CA_FILE chỉ khi cần CA tin cậy riêng.
CORS_ALLOWED_ORIGINS gồm origin chính xác đã duyệt (rỗng trước khi duyệt frontend).
Giữ TLS verification, guard policy/mapping và index cụ thể hiện có.
Xem [bảo mật](security.vi.md).

## Khởi động lần đầu: bootstrap có kiểm soát với dataset hiện có

Entrypoint yêu cầu SQLite và file account đã tồn tại, kiểm tra index trước khi listen.
Không seed disk rỗng hay import vào Bonsai.

Trước khi provision, nghiệm thu Docker image cục bộ: runtime user node (UID 1000),
thư mục .ssh trong home thuộc node, mode 0700 và shell hoạt động. Nếu không đạt,
dừng và nghiệm thu thay đổi packaging được phê duyệt riêng trước. Kiểm tra local
không chứng minh kết nối SSH/SCP Render thực tế.

1. Sau phê duyệt hosting riêng, tạo một service có disk, dùng Docker Command
   override tạm thời: HTTP maintenance process tối thiểu trên PORT được cấp,
   không load app, DB hoặc search client. Health của bootstrap không phải nghiệm thu API.
   Không chạy writer khác.
2. Xác minh SSH/SCP Render thực tế vào đúng instance đang chạy và mount ghi được
   bởi UID 1000. Dừng trước khi transfer nếu một trong hai kiểm tra không đạt.
3. Khi mọi business writer đã dừng, truyền accepted SQLite snapshot riêng tư
   vào đường dẫn tạm mới dưới /var/data bằng SCP/SFTP xác thực và kiểm tra host.
   Không upload snapshot nguồn công khai. Xác minh SHA-256, SQLite integrity,
   foreign keys, 42.550 business rows, 5.000 articles, pending=0 và projection identity
   đã nghiệm thu; xác nhận target/count index hiện có mà không ghi.
   Đặt bản sao đã kiểm tra vào /var/data/content.sqlite3 chỉ khi file đích chưa tồn tại.
4. Tạo tài khoản được duyệt offline qua stdin (xem bảo mật), không tài khoản mặc định.
   DB và account mode 0600, runtime non-root đọc/ghi được; thư mục riêng và ghi được.
5. Bỏ command override để dùng node bin/www. Dừng trước khi kích hoạt API nếu thiếu
   file, target drift, pending khác 0 hoặc guard lỗi. Không import, reseed hay replay
   thủ công chỉ để startup PASS. Không coi bootstrap là API thực tế.

Snapshot đã nghiệm thu bất biến; chỉ bản sao runtime độc lập được API đã duyệt ghi.
Không dùng SQLite cũ với index hiện tại. Xác nhận quyền writer độc quyền trước kích hoạt.

## Persistence, backup và nghiệm thu

GET / là liveness, không phải readiness search liên tục. Kiểm tra HTTPS startup thật,
auth/RBAC, CORS allow/deny, đọc resource và search đại diện, persistence qua restart,
session invalidation, shutdown và log an toàn. Không ghi fixture khi chưa có phê duyệt
và kiểm tra quota riêng. Entrypoint chưa có custom drain handler; cần nghiệm thu shutdown.

Backup SQLite nhất quán qua SQLite Backup API hoặc sao chép offline kèm sidecar cần thiết,
backup file account riêng; lưu ngoài disk an toàn và thử phục hồi độc lập.
Snapshot hằng ngày của Render chỉ bổ sung; không dùng raw disk restore để khôi phục DB.
Git bundle chỉ bảo vệ source, không phải dữ liệu runtime. Dừng writer và kiểm tra
SQL/index consistency trước restore; không tự rollback hoặc mutation index.
Không lặp SQL mutation đã commit. Chỉ dùng quy trình pending recovery khi được duyệt
riêng cho target hiện tại.

Ghi revision, endpoint, chi phí, resource/bandwidth, kết quả và giới hạn thực tế.
Chỉ deploy Vue 3 sau khi API PASS; duyệt origin CORS và access/data policy riêng.

Tham khảo:
- https://render.com/pricing
- https://render.com/docs/compute-plans
- https://render.com/docs/regions
- https://render.com/docs/disks
- https://render.com/docs/docker
- https://render.com/docs/ssh

### Demo Free chỉ đọc (kích hoạt riêng)

Với demo ephemeral đã được phê duyệt, đặt Docker Command là
`node bin/free-demo.cjs`, cấp riêng `CONTENT_DEMO_USERNAME` và
`CONTENT_DEMO_PASSWORD` cùng cấu hình search hiện hữu. Không đặt
SQLITE_DATABASE_PATH hoặc AUTH_USERS_FILE. Mỗi lần khởi động tạo SQLite riêng
từ bộ sinh dữ liệu hư cấu, kiểm tra số bản ghi, integrity, khóa ngoại và pending
bằng 0, rồi tạo duy nhất tài khoản viewer. SQLite runtime chỉ đọc; startup không
replay pending, transport search chỉ cho phép guard, count và search trên index
hiện hữu. Cần xác nhận riêng identity và parity của index trước khi kích hoạt.
Session mất khi restart; không ghi nội dung, dùng persistent disk hoặc import
search trong chế độ này.
