# Đồng bộ và khôi phục tìm kiếm

> 🌐 Language / Ngôn ngữ: [English](search-synchronization.md) | **Tiếng Việt**

SQLite là nguồn dữ liệu chính, OpenSearch là chỉ mục dẫn xuất; giữ mapping và payload REST hiện có.

## Hợp đồng ghi

Mutation article/comment/authorship và update/delete author/category ảnh hưởng article ghi ID vào
search_pending_articles cùng giao dịch SQLite. ID article đã xóa là tombstone, do đó bảng pending không có khóa ngoại.
Sequelize tạo bảng pending mà không thay thế sáu bảng nghiệp vụ.

Sau commit, một API writer serialize đồng bộ, đọc article mới nhất qua serializer, index hoặc delete theo ID.
Chuyển comment/authorship ghi cả cha cũ/mới; deduplicate ID. Chờ refresh, kiểm tra bulk đầy đủ.
Chỉ xóa pending sau khi mọi thao tác đồng bộ thành công.

Nếu SQL commit nhưng sync/xóa pending thất bại, HTTP 503 SEARCH_SYNC_PENDING có sqlCommitted=true,
retryMutation=false, resource, id, articleIds. Không lặp mutation tự động; đọc lại record theo ID.
Replay idempotent ở cấp search document, không phải idempotency chung của POST.
Parent không hợp lệ hoặc authorship trùng bị từ chối trước commit (400/409).

## Khởi tạo và phục hồi

Khai báo ELASTICSEARCH_URL HTTPS được duyệt và defaultIndex cụ thể (phân biệt hoa thường).
Với Bonsai managed, giữ credentials riêng và giới hạn quyền đúng index. Không dùng index test
cho production. Với cặp SQLite/index đã nghiệm thu, không reseed, reimport hay tạo index mới
khi triển khai thông thường. Chỉ với index mới rỗng được duyệt, dừng API/writer rồi chạy:

    yarn search:import

Import đọc SQLite đã cấu hình, bulk có kiểm tra, không xóa document dư. Root count sai làm lệnh thất bại;
không phải công cụ sửa mọi lỗi index. Export env theo [security](security.vi.md).

Startup tạo schema, kiểm tra policy/mapping, replay pending và so count với SQLite trước khi listen.
Thiếu index/engine hoặc count sai chặn startup. Count bằng nhau không chứng minh toàn bộ payload đúng.

Khôi phục thủ công khi mọi writer đã dừng:

    node src/manual/reconcile-search.js

CLI yêu cầu endpoint/index tường minh, từ chối index thiếu. Chỉ replay ID pending, không lặp SQL mutation.
Exit khác 0 giữ lại pending chưa xử lý; sau khi khắc phục chạy lại, lần thứ hai khi queue rỗng trả reconciled=0.

## Giới hạn và policy

Một writer process, không distributed lock, background worker, distributed transaction hay nhiều instance.
SQL có thể hiển thị trước index; không claim atomic giữa hai store. Không import/replay đồng thời với writer.
Không polling tự động hoặc idempotency key. Vue nhận biết committed/pending và outcome không chắc chắn.
Xem [Search REST](article-search.vi.md), [Security](security.vi.md). Production cần nghiệm thu riêng.

Trước import, policy action.auto_create_index hiệu lực phải từ chối tự tạo chỉ mục riêng không thuộc hệ thống.
Hỗ trợ false hoặc danh sách pattern đơn giản có thứ tự, phân cách bằng dấu phẩy: rule khớp đầu tiên quyết định,
không khớp thì từ chối; cú pháp không hiểu được bị chặn. Ứng dụng kiểm tra policy hiệu lực
(transient > persistent > defaults) và mapping trước ghi/startup/replay. Chỉ import được tạo index thiếu.
Không thay đổi policy cluster dùng chung hay xóa/tạo lại index khi writer hoạt động.
Khi mất index, dừng writer, import SQLite vào target đúng, reconcile và kiểm tra payload parity.

Với index mới cô lập, nâng cấp từ trước chuẩn hóa tên tác giả có thể cần import được phê duyệt riêng và kiểm tra payload. Không áp dụng cho managed index đã nghiệm thu; điều tra drift và xin phê duyệt phục hồi riêng. Chỉ kiểm tra số lượng bản ghi không phát hiện khác biệt tên tác giả.
