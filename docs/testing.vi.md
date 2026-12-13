# Kiểm thử và khả năng tái tạo

> 🌐 Language / Ngôn ngữ: [English](testing.md) | **Tiếng Việt**

Dùng Node 24, Yarn Classic 1.22.22; tại checkout sạch:

    yarn install --frozen-lockfile
    yarn run check
    yarn test:coverage

Tests tự tạo và dọn SQLite fixture tạm độc lập; không cần database development hay seed trước. `yarn syntax` kiểm tra JavaScript và JSON, `yarn lint` chạy ESLint, `yarn test` chạy unit và integration tests, `yarn test:coverage` báo cáo coverage native. Native tests kiểm tra transport, mapping/policy guard,
hợp đồng search, phân quyền Express/SQLite loopback thật và khởi tạo synthetic.
Search mô phỏng trong HTTP native tests, không phải nghiệm thu TLS engine thật.
Sáu hash nguồn và các dòng database logic có thể tái tạo.
Chạy integration OpenSearch thật riêng với engine dùng một lần, không dùng index chung.
HTTPS production, engine persistent, quyền tối thiểu và deployment cần nghiệm thu live.

Workflow (`.github/workflows/check.yml`) GitHub Actions kiểm tra cú pháp, lint và native suite kèm coverage.
Chưa tuyên bố hosted CI hoặc production deployment cho đến khi quan sát trên revision công bố.
