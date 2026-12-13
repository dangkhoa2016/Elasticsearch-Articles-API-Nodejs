# Bộ dữ liệu synthetic quản lý nội dung

> 🌐 Language / Ngôn ngữ: [English](README.md) | **Tiếng Việt**

Bản ghi hư cấu tái tạo từ mẫu chủ đề và câu văn AI soạn, không corpus ngoài, mạng, dịch vụ AI, Faker, API key hay GPU.
Đây là tình huống tưởng tượng, không phải bài báo độc lập, số đo hay ý kiến người thật. Tên/địa điểm hư cấu,
URL dùng example.invalid. Không dùng làm nguồn sự thật hay benchmark relevance.

| File được tạo | Số dòng |
| --- | ---: |
| articles.jsonl | 5.000 |
| authors.csv | 500 |
| categories.csv | 50 |
| comments.jsonl | 20.000 |
| authorships.csv | 7.000 |
| articles_categories.csv | 10.000 |
| Tổng | 42.550 |

Mười nhóm chủ đề, 50 danh mục, 500 chủ đề cụ thể với bài tập chuyên ngành riêng, tám kiểu bài và mười tình huống giả lập. Mỗi chủ đề có 10 bài; danh mục phụ thuộc cùng nhóm chủ đề. Có 1.000 bài không bình luận, tối đa 14 bình luận/bài. 5.000 bài và 20.000 nested comments tương ứng khoảng 25.000 Lucene documents chính, chưa tính bản sao hoặc tài liệu đã xóa. CSV trường đơn giản không quote, JSONL một object mỗi dòng.
ID chỉ dùng trong demo. Seed: 20261214.

Tại root, sau khi cài dependencies:

    yarn seed:full

Dữ liệu sinh trong thư mục tạm riêng và import transaction vào SQLite mới, không commit dữ liệu sinh ra.
Để xuất sáu file vào thư mục mặc định mới hoặc thư mục tuyệt đối đã tồn tại và rỗng:

    yarn seed:generate

    # Thư mục rỗng đã tồn tại
    yarn seed:generate /absolute/path/to/empty-directory

Thư mục export mặc định là `datasets/synthetic/generated/` và phải chưa tồn tại. Database full mặc định ở `src/database/full-demo.sqlite3`; dùng `yarn seed:full /absolute/new.sqlite3` để chọn file mới khác. Production yêu cầu đích tường minh.

Kiểm tra bằng [SHA256SUMS](SHA256SUMS). Generator và native regression kiểm tra sáu SHA-256 mới và khả năng tái tạo từng byte.
Xem [LICENSE](LICENSE) về giấy phép dữ liệu đề xuất.
