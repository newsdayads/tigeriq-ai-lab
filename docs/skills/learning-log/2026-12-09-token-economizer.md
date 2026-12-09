# TokenEconomizer — tiếp thu chọn lọc (2026-12-09)

OWNER_DIRECT=true | SCOPE=OFFLINE_SHADOW_CANARY | NO_RUNTIME_MUTATION=true

## Nguồn và quyết định
- Tham chiếu: https://github.com/microsoft/TokenEconomizer ; nghiên cứu: https://arxiv.org/abs/2610.22732 . Chỉ tiếp thu nguyên lý; không sao chép/cài plugin, không thực thi mã bên ngoài. Không tuyên bố đã thẩm định chuỗi cung ứng để cho phép cài đặt.
- KEEP: context-budget-compaction (Context Gateway); learn-from-failure (ứng viên có chứng cứ, chống trùng); skill-effectiveness (đo kết quả, chặn lặp); capability-aware-model-routing; external-skill-security-gate.
- IMPROVE: đo tổng token trên mỗi kết quả được nghiệm thu và đánh giá công cụ ít dùng ở chế độ tư vấn, không áp dụng deny-list. Micro-skills dùng đường học lỗi/danh mục hiện hữu, không lập registry khác. Không thay đổi Skill state.
- Không lặp hoặc mở lại #5814 — Nâng cấp trí thông minh thích nghi. Không sửa Core, PC01, host, quyền, ngân sách, hàng đợi hay Production. Playwright/Taste/GSAP thuộc phạm vi nghiên cứu giao diện riêng; không cài đặt.

## Sản phẩm nghiệm thu thử
- [Bộ kiểm tra độc lập](../context-budget-compaction/canary/token-economizer-shadow.mjs), Git blob fedbd1e80b0e958c08175f69c2d8460684995e50.
- Thực thi trực tiếp bằng JavaScript isolate: 18/18 ca tổng hợp đạt; đọc lại nội dung nhánh khớp. Không dùng GitHub Actions.
- 20 cặp dữ liệu giả lập 100→80 token: phép tính 20% đúng; KHÔNG phải số đo của TigerIQ.
- Bảo vệ công cụ bắt buộc/đã dùng; bác bỏ dữ liệu thiếu, trùng biên nhận, khác phiên bản danh mục, khác mô hình, thiếu chi phí phụ trợ, vượt phạm vi và trả phí. Các đầu vào verified là hợp đồng metadata; chưa nối bộ xác thực biên nhận Core, không nhận trace thô.
- Mốc thực: >=20 cặp cùng workload/mô hình/tiêu chí/danh mục, tổng token gồm chi phí phụ trợ, mục tiêu giảm >=15% trên mỗi kết quả nghiệm thu, không giảm chất lượng, không vượt phạm vi/chi phí. Đề xuất công cụ dựa trên >=5 phiên hoàn chỉnh đã nghiệm thu cùng phạm vi/danh mục, không tự động tắt. Đo thêm thời gian, retry, lỗi hồi quy. Thiếu chứng cứ: giữ nguyên hệ thống.
- SOURCE_CANARY=TESTED; LIVE_TOKEN_BASELINE=UNKNOWN; REAL_TOKEN_SAVING=NOT_MEASURED; TOOL_CONFIGURATION_CHANGED=false; RUNTIME_ACTIVATION=false; DRIVE_SYNC=NOT_REQUIRED (Loader unchanged).

## Cổng tiếp theo
Khi có đầu vào thực được phép và xác thực, nối đánh giá vào thành phần đo lường hiện hữu theo quyền một người ghi, kiểm thử cùng workload và kiểm chứng chất lượng trước khi đề xuất áp dụng. Không cài plugin vào ChatGPT/Codex/PC01, không tự đổi công cụ hoặc mở cổng bảo mật. Không tuyên bố hoàn tất triển khai live từ bằng chứng tổng hợp.
