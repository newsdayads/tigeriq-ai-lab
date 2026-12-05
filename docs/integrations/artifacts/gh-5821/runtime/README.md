# TigerIQ — Trình xem bằng chứng vận hành

Ứng dụng HTML độc lập để xem sơ đồ kiến trúc, bằng chứng sự cố #5820, dòng thời gian ba cảnh và các cổng nghiệm thu R05.

## Chạy ứng dụng
1. Mở trực tiếp `index.html` bằng Microsoft Edge hoặc Google Chrome.
2. Không cần cài Node.js, Bun, Python, tiện ích mở rộng, máy chủ nền hoặc kết nối mạng.

## Chức năng
- Bốn màn hình: Tổng quan, Bằng chứng sự cố, Dòng thời gian, Điều kiện chạy thật.
- Điều hướng ba cảnh tương tác, cập nhật tiêu đề và trạng thái lựa chọn.
- Xuất báo cáo Markdown cục bộ.
- Giao diện thích ứng màn hình lớn và điện thoại.

## Ranh giới
Đây là trình xem bằng chứng ngoại tuyến. Nó không cài/chạy HyperFrames, không gọi OpenSRE, không tạo lịch nền, không sửa GitHub và không tự sửa hệ thống. HyperFrames vẫn `DEFAULT_DENY` cho tới khi các cổng R05 được nghiệm thu.

Nguồn trạng thái: GitHub `newsdayads/tigeriq-ai-lab`, Work Order #5821, incident #5820 và PR #5822.
