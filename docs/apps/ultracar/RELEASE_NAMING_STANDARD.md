# Tiêu chuẩn đặt tên & phát hành APK (Owner Rule — Áp dụng toàn hệ thống)

## 1. Quy tắc đặt tên file APK xuất bản Google Drive
- Định dạng chuẩn duy nhất: `<AppName>_v<Major>.<Minor>.<Patch>.apk` (Ví dụ: `UltraCar_v1.2.53.apk`).
- **CHỈ TĂNG SỐ — TUYỆT ĐỐI KHÔNG** gắn text thừa phía sau file APK xuất bản (`_TEST`, `_r2`, `_signed`, `_STABLE`, `_BUILD_xxx`...).
- Nếu build lại bản sửa lỗi, phải tăng `versionCode` và tăng số `Patch`, không thêm hậu tố chữ.

## 2. Quy tắc versionName & versionCode
- `versionName`: Chỉ dùng dạng số thuần túy `1.2.53`. Không gắn thêm tiền tố dài dòng `TigerIQ_HCM_`.
- `apktool.yml` / `build.gradle`: Tăng `versionCode` và đồng bộ `versionName`.

## 3. An toàn Smali trong UpdateController
- Lệnh so sánh nhánh `if-eq` / `if-ne` trong Dalvik bắt buộc 2 toán hạng phải cùng kiểu (cả hai là số nguyên hoặc cả hai là tham chiếu object). Tuyệt đối không dùng chung thanh ghi giữa kiểu int và String/object dẫn tới `java.lang.VerifyError`.
