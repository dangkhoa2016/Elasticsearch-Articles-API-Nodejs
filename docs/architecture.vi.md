# Kiến trúc

> 🌐 Language / Ngôn ngữ: [English](architecture.md) | **Tiếng Việt**

```mermaid
flowchart LR
    UI[Dashboard Vue 3] -->|HTTPS REST và bearer| API[API Express 5]
    API -->|Một writer| DB[(SQLite)]
    DB -->|Pending ID cùng transaction| SYNC[Đồng bộ tìm kiếm]
    SYNC -->|TLS private xác thực| OS[(OpenSearch)]
    API -->|Search đã validate| OS
```

| Tầng | Trách nhiệm |
| --- | --- |
| HTTP | Validate JSON, CORS chính xác, no-store, bearer và RBAC |
| SQL | Articles, authors, categories, comments, authorships, quan hệ article-category |
| Đồng bộ | Pending ID cùng transaction, index serialize và tombstone |
| Tìm kiếm | Tham số chặt chẽ, comment nested và highlight an toàn |
| Vận hành | Khởi tạo, provision, import và reconcile offline tường minh |

SQLite là nguồn chính, OpenSearch là projection dẫn xuất. Startup kiểm tra index cụ thể,
mapping, auto-create policy, replay pending và số root trước listen. Không tự tạo index hay fallback dữ liệu cũ.
Một writer và session RAM không bảo đảm phân tán.

Xem [REST search](article-search.vi.md), [đồng bộ](search-synchronization.vi.md),
bảo mật (`security.vi.md`) và triển khai (`deployment.vi.md`). Browser không truy cập SQLite/OpenSearch trực tiếp.
