# Xử lý sự cố

> 🌐 Language / Ngôn ngữ: [English](troubleshooting.md) | **Tiếng Việt**

| Triệu chứng | Cách xử lý an toàn |
| --- | --- |
| Không load SQLite native module | Dùng image Node 24 / Debian Trixie; kiểm tra libc, không downgrade tùy tiện |
| Startup exit | Kiểm tra DB, user file riêng, credential HTTPS engine, CA, policy, mapping và count |
| Thiếu index | Dừng writer, import tường minh vào index cụ thể đúng |
| SEARCH_SYNC_PENDING | SQL đã commit; không lặp mutation. Dừng writer và reconcile |
| SEARCH_UNAVAILABLE | Kiểm tra engine, mapping, pending và document parity |
| 401 sau restart | Đăng nhập lại, session chỉ ở RAM |
| 403 trên browser | Kiểm tra role và origin CORS chính xác, không wildcard |
| Initializer từ chối | Chọn path database tuyệt đối mới, không ghi đè |

Xem [bảo mật](security.vi.md), [khôi phục](search-synchronization.vi.md) và [triển khai](deployment.vi.md).
Báo revision chính xác và log đã loại bỏ dữ liệu nhạy cảm; không chia sẻ secrets.
