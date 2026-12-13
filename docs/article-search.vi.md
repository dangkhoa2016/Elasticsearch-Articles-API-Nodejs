# Hợp đồng REST tìm kiếm bài viết

> 🌐 Language / Ngôn ngữ: [English](article-search.md) | **Tiếng Việt**

`GET /api/search/articles`; các route CRUD SQLite không đổi. Tham số là chuỗi đơn; từ chối tham số trùng lặp, không xác định hoặc chứa ký tự điều khiển ASCII. Server tự xây dựng DSL.

| Tham số | Ý nghĩa |
| --- | --- |
| q | Trim, tối đa 200 ký tự, bỏ trống nghĩa là match all |
| scope | all (mặc định), title, abstract, content, comments |
| category | Nhãn category chính xác, phân biệt hoa thường, tối đa 256 ký tự |
| author | Tên đầy đủ chính xác (authors.full_name.raw), tối đa 511 ký tự |
| from / to | YYYY-MM-DD hợp lệ, bao gồm hai ngày theo UTC |
| min_shares | Số nguyên an toàn không âm |
| sort | relevance (mặc định), newest, oldest, shares |
| page / size | Số nguyên dương, mặc định 1/20, size tối đa 50, page*size tối đa 10000 |

Dùng match/multi_match đã phân tích, các từ OR (không phải phrase/query_string).
Scope all kết hợp trọng số title/abstract/content và nested comment body (điểm nested lớn nhất).
q trống match all; bộ lọc AND. Không suy ra ID author/category/comment từ nhãn.
Ngày thiếu xếp cuối; tie-break ID giảm dần cho newest, tăng dần ở các sort khác.
Điểm relevance do engine quyết định, không chuẩn hóa. Offset chỉ ổn định khi index/query không đổi; không phải snapshot.
Trang hợp lệ nhưng rỗng hoặc vượt phạm vi trả data=[] và tổng chính xác; cửa sổ 10000, không cursor.

Ví dụ với bộ tối giản (1 kết quả): `/api/search/articles?q=invented&scope=comments&sort=relevance&page=1&size=10`.

Response: `{data:[{id,title,published_on,shares,score,highlights}],total,page,size,took}`.
Giữ nullable; score null khi không sort relevance. took là ms của engine, không bao gồm readiness và HTTP.
highlights chứa các mảng fragment theo title/abstract/content/comments; mỗi fragment là mảng `{text,matched}`.
Chỉ render text bằng interpolation/textContent, không raw HTML. Tối đa hai comment khớp và hai fragment mỗi comment;
link article cha, không bịa ID comment. Projection không trả toàn bộ nội dung, comment hoặc relation.

400 INVALID_SEARCH_QUERY: yêu cầu không hợp lệ. 503 SEARCH_UNAVAILABLE: engine/index không sẵn sàng,
pending ID, mapping sai, số root không khớp, timeout, partial shard hoặc response sai.
Không lộ lỗi engine, không fallback SQL. Cache-Control: no-store. Search được serialize cùng writer để tránh race nội bộ.
Chỉ mục riêng trên engine được bảo vệ, policy từ chối tự tạo chỉ mục đó; timeout engine 5s, transport 8s không retry; guard và thời gian chờ writer tính riêng.
Không bảo đảm chống hỏng index từ bên ngoài, operator đồng thời hoặc nhiều API process.
