# Kiểm thử và khả năng tái tạo

> 🌐 Language / Ngôn ngữ: [English](testing.md) | **Tiếng Việt**

Dùng Node 24, Yarn Classic 1.22.22; tại checkout sạch:

    yarn install --frozen-lockfile
    yarn seed:minimal
    yarn test

Kiểm thử HTTP yêu cầu đúng tệp `src/database/development.sqlite3`; bộ dữ liệu đầy đủ không thay thế tệp này. Chỉ khởi tạo nếu chưa có. Native tests kiểm tra transport, mapping/policy guard,
hợp đồng search, phân quyền Express/SQLite loopback thật và khởi tạo synthetic.
Search mô phỏng trong HTTP native tests, không phải nghiệm thu TLS engine thật.
Sáu hash nguồn và các dòng database logic có thể tái tạo.
Chạy integration OpenSearch thật riêng với engine dùng một lần, không dùng index chung.
HTTPS production, engine persistent, quyền tối thiểu và deployment cần nghiệm thu live.

[Workflow](../.github/workflows/check.yml) GitHub Actions chạy native suite.
Chưa tuyên bố hosted CI hoặc production deployment cho đến khi quan sát trên revision công bố.
