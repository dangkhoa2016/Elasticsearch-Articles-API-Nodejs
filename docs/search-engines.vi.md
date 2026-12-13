# Cấu hình search engine

> 🌐 Language / Ngôn ngữ: [English](search-engines.md) | **Tiếng Việt**

Candidate tương thích độc lập chọn đúng một search engine cho mỗi tiến trình
backend. SQLite vẫn là nguồn dữ liệu nghiệp vụ chính. Giữ OpenSearch client
3.10.0, bổ sung Elasticsearch client chính thức 8.19.2. Chỉ công bố hỗ trợ
phiên bản server đã kiểm thử thực tế, không suy diễn từ client compatibility.

SEARCH_ENGINE nhận opensearch (mặc định) hoặc elasticsearch. Ưu tiên SEARCH_URL,
SEARCH_USERNAME, SEARCH_PASSWORD, SEARCH_INDEX và SEARCH_CA_FILE. Các biến
ELASTICSEARCH_* và defaultIndex cũ vẫn hoạt động; từ chối cấu hình mâu thuẫn.
Production yêu cầu HTTPS, thông tin xác thực và kiểm tra chứng chỉ.

Elasticsearch yêu cầu namespace riêng không khớp composable hoặc legacy index
template, đồng thời action.auto_create_index phải cấm tự tạo index trong
namespace đó. Cần quyền đọc template; lỗi quyền hoặc response không hợp lệ
phải dừng an toàn. Provision registry chính xác theo engine đã chọn.
Không dùng historical index làm generation ghi dữ liệu, không đổi engine khi
runtime đang hoạt động, không dual-write hay tự động chuyển hosting.
Giữ nguyên generation contract hiện tại của OpenSearch.
