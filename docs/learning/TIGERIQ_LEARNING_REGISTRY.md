# TigerIQ App & Engineering Learning Registry
# Tự động cập nhật sau mỗi phiên làm việc để không lặp lại lỗi cũ

## [2026-11-08] - Chuẩn hóa đặt tên bản phát hành và an toàn Smali
- **Vấn đề:** 
  1. Tên file APK bị gắn đuôi `_TEST` và `_334`/`_335` rườm rà.
  2. Tên phiên bản hiển thị trong màn hình Hồ sơ không đồng bộ giữa các file ngôn ngữ (values-en, values-ko,...).
  3. Bấm Update bị văng app do lỗi Dalvik Verifier (`args to if-eq/if-ne must both be references or integral`).
- **Bài học & Quy tắc chuẩn:**
  1. Tên file APK xuất bản lên Google Drive chỉ gồm tên và số phiên bản thuần túy: `UltraCar_v1.0.X.apk` (không có chữ `TEST` hay `BUILD`).
  2. `versionName` trong mã nguồn chỉ để dạng số `1.0.X` (không có tiền tố `TigerIQ_HCM_`).
  3. Khi đổi `prof_subtitle`, phải cập nhật đồng loạt cả 7 tệp `strings.xml` đa ngôn ngữ (`values`, `values-en`, `values-id`, `values-in`, `values-ko`, `values-th`, `values-zh-rCN`).
  4. Trong Smali bytecode, tuyệt đối không dùng lệnh so sánh kiểu nguyên bản (`int`) với kiểu tham chiếu (`Object`/`String`) trên cùng một thanh ghi.
