# Nhật ký thay đổi

Tất cả thay đổi đáng chú ý của dự án sẽ được ghi lại trong tệp này.

Định dạng dựa theo [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
dự án tuân theo [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> 🌐 Language / Ngôn ngữ: [English](CHANGELOG.md) | **Tiếng Việt**

## [1.0.0] - 2026-12-20

Bản phát hành đầu tiên có tag.

### Thêm mới

- API REST Express có xác thực, CRUD có phân trang cho bài viết, tác giả, danh mục, bình luận và quan hệ tác giả, kèm truy vấn quan hệ.
- Tìm kiếm toàn văn bài viết và bình luận (`GET /api/search/articles`) với phạm vi, lọc theo tác giả, danh mục, ngày và lượt chia sẻ, sắp xếp và tô sáng. Truy vấn được server xây dựng từ allowlist nghiêm ngặt; tìm kiếm từ chối an toàn (fail-closed) khi engine trả phản hồi một phần hoặc không nhất quán.
- Phân quyền theo vai trò (viewer, editor, admin), phiên đăng nhập một giờ, tạo tài khoản ngoại tuyến, CORS rõ ràng, giới hạn tần suất và nhật ký lỗi an toàn.
- SQLite là nguồn dữ liệu, bản ghi chỉ mục chờ được ghi theo giao dịch; `yarn search:import` và `node src/manual/reconcile-search.js` đồng bộ chỉ mục tìm kiếm, và trả `503 SEARCH_SYNC_PENDING` khi chỉ mục chưa kịp đồng bộ.
- Bộ dữ liệu synthetic xác định gồm 42.550 bản ghi hư cấu, có kiểm tra SHA-256 và hai profile `yarn seed:minimal` / `yarn seed:full`; xem [tài liệu dataset](datasets/synthetic/README.vi.md).
- Docker image multi-stage chạy non-root, `yarn check` (cú pháp, ESLint, test), CI trên Node.js 24 và Dependabot.
- Tài liệu song ngữ Anh/Việt, các tệp cộng đồng và mẫu issue/pull-request.

### Engine đã kiểm chứng

- Elasticsearch 8.19.26 / 9.6.0 (client 8.19.2)
- OpenSearch 2.19.0 / 3.9.0 (client 3.10.0)

Đã kiểm thử trên engine cô lập; TLS/auth của managed provider và nghiệm thu triển khai được đánh giá riêng. Chưa có deployment nào được công bố.

[1.0.0]: https://github.com/dangkhoa2016/Elasticsearch-Articles-API-Nodejs/releases/tag/v1.0.0
