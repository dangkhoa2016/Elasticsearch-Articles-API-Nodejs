# Chính sách bảo mật

> 🌐 Language / Ngôn ngữ: [English](SECURITY.md) | **Tiếng Việt**

Báo lỗ hổng riêng qua GitHub private vulnerability reporting nếu bật, hoặc email i.am@dangkhoa.dev
kèm revision, thành phần, tái hiện tối thiểu và tác động. Không đăng secret, dữ liệu riêng hay chi tiết khai thác lên issue public.

Bản sửa nhắm main và release được hỗ trợ khi phù hợp; không bảo đảm backport commit lịch sử.
Ranh giới chính: CORS chính xác, bearer opaque, RBAC server, giới hạn input, OpenSearch TLS private,
policy index cụ thể, SQLite một writer và log an toàn. Xem [hợp đồng bảo mật](../docs/security.vi.md).
