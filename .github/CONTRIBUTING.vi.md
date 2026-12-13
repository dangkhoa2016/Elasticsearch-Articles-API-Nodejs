# Đóng góp

> 🌐 Language / Ngôn ngữ: [English](CONTRIBUTING.md) | **Tiếng Việt**

Giữ thay đổi tập trung, tái tạo, dễ review. Bảo toàn REST, single writer, quyền dữ liệu và attribution.
Commit nhỏ theo logic, timestamp chính xác; không làm yếu fail-closed chỉ để test PASS.

Chạy [native checks](../docs/testing.vi.md) trên SQLite synthetic sạch và `git diff --check`.
Thay đổi search, TLS, persistence hoặc deploy cần integration test phù hợp riêng.
Không commit credentials, corpus riêng, runtime database hay log nội bộ.

Dùng issue template và mô tả thay đổi, tác động migration, kiểm thử và giới hạn.

Lịch sử ban đầu được tái dựng từ phiên bản cũ; ngày giờ của các commit tái dựng không đại diện cho thời điểm phát triển ban đầu. Giữ timestamp thực cho các đóng góp mới.

Khi mở PR trên GitHub, thêm tham số `template=vietnamese.md` vào URL tạo PR để chọn mẫu tiếng Việt; mẫu mặc định là tiếng Anh.
