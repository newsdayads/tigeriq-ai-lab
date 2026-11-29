# TigerIQ Auto Business — Kế hoạch tự chủ 24/7
Owner directive: 2026-11-29 — lập dự án riêng, đưa vào hệ thống tự nhận và thực hiện.
Project ID: tigeriq-auto-business. Trạng thái: đề xuất nguồn, chưa triển khai hay nghiệm thu.
## Mục tiêu
Từ một mục tiêu dài hạn, tự phát hiện cơ hội mới, kiểm chứng, chọn, tạo sản phẩm, kiểm thử, tiếp thị, xử lý đơn hàng, giao hàng, đối soát và tối ưu; không dùng thao tác thủ công mỗi ngày. Không giới hạn ở các sản phẩm Owner đang vận hành. Sáu định hướng Owner gửi là năng lực thường trực, không phải sáu prompt thủ công.
## Kiến trúc
Một TigerIQ Core, một hàng đợi, một khóa ghi mỗi phạm vi. Dùng bộ điều phối chiến dịch, bộ tạo gói thực thi, định tuyến năng lực, phân tích nguyên nhân lỗi và PostgreSQL hiện có; dùng Ollama hiện có nếu đạt chất lượng. Phân hệ nghiệp vụ biệt lập, dữ liệu giả lập, hạn mức tài nguyên; không lập scheduler/registry/worker pool thứ hai. Không khôi phục Revenue Lab/Apify, Paperclip hoặc Phone Farm đã đóng. Không GitHub Actions; không Vercel mới. Không chạm App Chrome hay vận hành chính thức.
## Vòng lặp
Quan sát nguồn công khai hợp lệ -> lưu nguồn/thời điểm -> lọc cơ hội (nhu cầu, cạnh tranh, quyền sở hữu, khả năng tự động, biên lợi nhuận giả định) -> chọn tối đa một thử nghiệm -> tạo sản phẩm cô lập -> kiểm thử chức năng/chất lượng/bản quyền -> mô phỏng tiếp thị và giao dịch -> ghi nhận chi phí, kết quả -> giữ/cải tiến/loại bỏ -> lên lần chạy tiếp theo. Không gọi doanh thu mô phỏng là tiền thật. Không dùng nguồn dữ liệu mật hoặc giả tương tác.
## Nghiệm thu tuần tự
G0: Đăng ký manifest và danh mục hiện hữu; kiểm tra parser, định tuyến, quyền, tài nguyên, đường dẫn và chống trùng. Chỉ một Work Order thực thi tại một thời điểm.
G1: Một tín hiệu định kỳ qua Core hiện hữu tạo được hồ sơ cơ hội có nguồn và chọn một thử nghiệm mới; tự tiếp tục không cần chat. Bằng chứng: ID, URL nguồn, thời điểm, quyết định, nhật ký, biên nhận khóa. Dùng nguồn hợp lệ và giới hạn tần suất; không mở quyền.
G2: Một sản phẩm mới có tệp thực, kiểm thử và biên nhận chất lượng; chạy trong môi trường biệt lập. Không phát hành công khai.
G3: Dây chuyền bán hàng mô phỏng hoàn chỉnh: danh mục, giá, đơn, webhook có chữ ký giả lập, thanh toán giả, giao hàng, hỗ trợ, sổ đối soát. Kiểm tra sự kiện trùng, sai chữ ký, thứ tự đảo, hoàn tiền, lỗi giao hàng. Không dùng tiền thật hoặc thông tin khách thật.
G4: Khôi phục khi tiến trình chết, mất mạng, lỗi AI, timeout, giới hạn tài nguyên và lỗi giao dịch. Lưu checkpoint, lease/fencing, idempotency, retry tối đa 2 lần cho cùng lỗi; dừng khi không có tiến bộ, chờ tín hiệu mới. Không khởi động lại PC01 hoặc dịch vụ thật để kiểm thử.
G5: Nghiệm thu 168 giờ trên môi trường cô lập sau phê duyệt môi trường thử. Không giao việc thủ công; đo số chu kỳ, can thiệp, lỗi/khôi phục, tác vụ trùng, chi phí, tài nguyên và bằng chứng từng bước. Không báo PASS trước khi đủ thời gian và dữ liệu.
G6: Cổng riêng Owner cho pháp lý, bản quyền, tài khoản, dữ liệu cá nhân, đăng công khai, thanh toán, chi phí và giao dịch thật. Chỉ thiết kế ở phạm vi hiện tại. Không phát hành hoặc cam kết tài chính.
## Chính sách thực thi
P2 đề xuất, không lấn các P0/P1 hiện hữu. Chỉ nhiệm vụ đầu tiên được đưa hàng đợi; sau nghiệm thu bằng chứng thật mới tạo/chuyển bước kế tiếp qua cơ chế canonical, chống trùng. Không tự tạo nhóm công việc hàng loạt. Không giả người nhận; kiểm tra nhận việc thật/lease/biên nhận. Quyền ghi dự án riêng, không mở rộng quyền hoặc thay đổi production. GitHub branch -> PR -> local verification đúng revision -> merge chỉ theo quyền hiện hành; nếu thiếu quyền ghi/kiểm thử thì dừng bước tương ứng. Không chạy workflow GitHub Actions. Không tạo chi phí mới; ghi nhận chi phí tài nguyên thực thay vì gọi hoàn toàn miễn phí. Ưu tiên giới hạn 1 thử nghiệm và tải nền thấp; mọi ngân sách tiền thật mặc định 0.
## Cổng dừng
Không có quyền, nguồn, tài nguyên hoặc chứng cứ mới; lỗi lặp hai lần; có dấu hiệu vượt phạm vi, dữ liệu nhạy cảm hoặc phát sinh chi phí; tiếp tục được phần an toàn độc lập. Tách chỉ số kỹ thuật khỏi doanh thu thực. Chưa đo 168h/đơn hàng thật = chưa nghiệm thu kinh doanh.
## Nguồn nền
bootstrap/00_TIGERIQ_LOADER.md; docs/PROJECT_ISOLATION_AND_COLLABORATION_V1.md; docs/skills/domain-packs/sales-marketing.md; apps/tigeriq-core/campaign-runner.mjs; apps/tigeriq-core/task-prompt-compiler.mjs; apps/tigeriq-core/autonomous-rca.mjs.
