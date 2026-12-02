# LIVE STATE CHECKPOINT — 2026-12-02 — PC01 CORE RELEASE & AGENT DISPATCH (#280 / #5814)

- PR #5921 merged to `main` (`ac15264e88a97b5363b80044ef0b4ff9e0294636`).
- PC01 Core release attempt `OWNER-PROJECT-ac15264e88a97b5363b80044ef0b4ff9e0294636` recovered cleanly to `ROLLED_BACK` (`CoreSource HEAD` = `d883728a01f835a5191d07b9a0599af39b006ffe`).
- Advancing `main` head for clean `OWNER_PROJECT_AUTONOMY_V2` PC01 release and live agent canary verification.
- **Active P1 Work Order #5821 remains OPEN / NOT DONE:** static Offline Viewer pilot is merged, but HyperFrames runtime remains `DEFAULT_DENY` and `TIGERIQ_EXECUTABLE=false`. NV03 merged R05 evidence-only PRs #5923–#5926; latest exact R05 report blob is `f0244218e0b83f614fec8ce2148eea7e94f26c76`. New evidence records the unresolved `adm-zip@0.6.1` advisory and unmerged upstream PR #588 defect; corroborates `ws@8.23.1` SRI while the HyperFrames lock remains `8.22.1`; and identifies Bun 1.4.4 Windows SHA-256 plus detached-manifest signer fingerprint. No dependency lock mutation, Bun execution/frozen dry-run, native Windows acceptance, or qualified LGPL legal approval is complete. Keep `R05=OPEN`, `DONE=false`.

------

# LIVE STATE OVERRIDE — 2026-11-30 — TIGERIQ SHOWCASE LIVE / TECHNICAL ACCEPTANCE COMPLETE

Authority: Work Order #5662, source PR #5869, merge commit `329612010803899ffcedbb60eb350d977026106f`, PC01 release receipt #7277654012.

- **Production deployment is complete.** PC01 exact-main release verified the merged MAIN commit as an ancestor and the deployed showcase tree `5e2b29f9ea6295d6a79dec39301a3217db52cc24` matched the tested archive.
- **Backup and rollback:** fresh pre-release backup contains 7 original files; SHA-256 `dcdb6b8705a051175f58bad9b4fbf19c41a6f8558135af53703592179676b65b`. Runtime release changed only the intended website files; 9/9 runtime files match target.
- **Process:** existing scheduled task restarted PID `9664 → 181264`.
- **Loopback:** 6/6 routes PASS.
- **Public HTTPS:** 6/6 routes HTTP 200, exact content verified for all 5 static routes; versioned SVG URLs 2/2 exact HTTP 200.
- **Live Chromium:** 1440/390/320 viewport checks 3/3 PASS; no horizontal overflow or page JS exceptions. Header/About/footer images loaded with approved asset URLs and dimensions 300×107 / 150×150 / 300×107; hero and favicon references verified.
- **Approved asset bytes:** icon SHA-256 `98c0f7ca47ffdbf578258c6273164691f2714a281723f29b3c580503e4d63645`; logo SHA-256 `b84097ea7cdb1a5e8d84ef660e6dfc0f9095d95c53fe05e403b1223620a515f5`.
- **Node/archive receipts retained:** exact-head Node 7/7 PASS; archive 15/15 exact blobs. GitHub Actions remain RETIRED; no Actions were run.
- No DNS/Tunnel/Vercel/credential/Actions changes. Existing CSP was not weakened to allow a Cloudflare-injected analytics beacon.
- **Acceptance basis:** the required logo/icon match is verified by exact approved original asset bytes (SHA-256 above), correct asset URLs, successful Chromium image loads and expected rendered dimensions at live header/About/footer locations. No separate subjective/manual aesthetic opinion is asserted; the defined technical source-match and live-render criteria are satisfied.

Evidence: PR #5869 comment #7277654012 (PC01 backup, hashes, process, loopback, HTTPS, Chromium, screenshots/report); prior test receipt #7277401795.

RESULT=SOURCE_MERGED|PC01_RELEASE_COMMITTED|BACKUP_VERIFIED|LOOPBACK_6_OF_6_PASS|HTTPS_6_OF_6_PASS|CHROMIUM_3_OF_3_PASS|APPROVED_ASSETS_VERIFIED|TECHNICAL_LIVE_ACCEPTANCE_COMPLETE|APPROVED_SOURCE_MATCH_AND_LIVE_RENDER_VERIFIED|DONE=true|PAYMENT_GATE=false

------

# LIVE STATE OVERRIDE — 2026-11-15 — ULTRACAR HCM V1.2.23 (BUILD 369) GOLDEN STABLE & ACCEPTED
Authority: Direct Owner Acceptance ("Ok. Được rồi nha. Lưu bản chuẩn này lại. Lưu trạng thái mới nhất lên hệ thống luôn.") + Issue #5129.

1. **Phát hành & Lưu bản chuẩn UltraCar HCM v1.2.23 (Build 369):**
   - Package: `com.tigeriq.dexsplit` | `versionCode`: `369` | `versionName`: `1.2.23`
   - File Drive: `G:\Drive của tôi\TigerIQ UltraCar\UltraCar_v1.2.23.apk` (35,219,958 bytes)
   - Backup Golden Stable: `G:\Drive của tôi\TigerIQ UltraCar\Backup\UltraCar_v1.2.23_369_GOLDEN_STABLE.apk`
   - SHA-256: `07FA280005D71C0D4E38C085C3077ED01B66497E1E3EB54B0C2ED4D7999F038E`
   - Chữ ký: `D:\TigerIQ\Tools\debug.keystore` chuẩn (cert SHA-256 `71617043eace89e5f220ea9168b0a9592808111b0f17eaa219f5e6eceb569558`), APK Signature v2/v3 PASS.
   - OTA & GitHub: `version.json` trên `main`, nhị phân `UltraCar_latest.apk` trên nhánh `apk-dist`, GitHub Release `v1.2.23`, Issue `#5129` (`OWNER_ACCEPTED=true`, `DONE=true`).

2. **Nội dung kỹ thuật chính trong v1.2.22 → v1.2.23 (Build 369):**
   - **Sửa triệt để lỗi dư khúc bên trái trên DeX Android 13:** thêm `ya1.getDexDensity(Context)` để `gz2.g()`, `gz2.A()`, `gz2.f()` lấy đúng `density` của màn hình DeX (thay vì `Application` density trên điện thoại Z Fold 2), đồng thời khớp mép `0.18f` trong `gz2.e()` và bỏ cộng `halfGap` ở mép trái trong `hp5.toAbsoluteRect()`.
   - **Sửa lỗi thanh dock đè đáy cửa sổ con:** chuyển `MainActivity.onWindowFocusChanged(Z)` sang `V44UiBridge.onWindowFocusChanged(Z)` để ẩn `FloatingQuickBar` khi đang thao tác trên cửa sổ con, giúp cửa sổ con tràn sát mép taskbar DeX.
   - **Nghiệm thu:** Anh Sơn đã xác nhận đạt trên Z Fold 2 / DeX ngày 2026-11-15.

---

# LIVE STATE OVERRIDE — 2026-11-12 — ULTRACAR HCM V1.2.13 (BUILD 359) PUBLISHED & SYNCED
Authority: Direct Owner Instruction ("Cập nhật trạng thái mới nhất của App lên Github và Dashbroad TigerIQ. Đã là bản mới 1.2.13 rồi mà trên này vẫn còn trạng thái V73") + Issue #5129 + Issue #504.

1. **Phát hành UltraCar HCM v1.2.13 (Build 359) trên Drive, GitHub & OTA:**
   - Package: `com.tigeriq.dexsplit` | `versionCode`: `359` | `versionName`: `1.2.13`
   - File Drive: `G:\Drive của tôi\TigerIQ UltraCar\UltraCar_v1.2.13.apk` (35,203,574 bytes)
   - SHA-256: `8D2142788569B5E158456415A6ABC30A7BFF4667A99796429D1847CBFF3BDC00`
   - Chữ ký: `debug.keystore` chuẩn (cert SHA-256 `71617043eace89e5f220ea9168b0a9592808111b0f17eaa219f5e6eceb569558`), APK Signature v2/v3 PASS.
   - OTA & GitHub: `version.json` trên `main`, nhị phân `UltraCar_latest.apk` trên nhánh `apk-dist`, mã nguồn & unit test tại `apps/ultracarhcm-v1/src` & `apps/ultracarhcm-v1/tests`.

2. **Nội dung kỹ thuật chính từ V74 → v1.2.13 (Build 359):**
   - **Vạch lùi OEM Vector Canvas (`NativeGuideWarpView`, `ReversePathGeometry`, `MotionSteeringEstimator`):** dải bánh chuyển sắc xanh lá → vàng → đỏ theo kích thước 0.5m / 1.0m / 1.5m sát mép lề đường, lọc rung động khi đánh lái.
   - **Remote Bluetooth vô lăng (`RemoteKeyAccessibilityService`, `RemoteKeyShortcutEngine`):** nhấn giữ phím < 2 giây bật/tắt trực tiếp Camera Popup giống nút nổi Camera `[R]`, không còn ẩn nhầm app UltraCar.
   - **Đồng bộ tự động GitHub ↔ Dashboard TigerIQ (`#5129`):** workflow `.github/workflows/ultracar-version-dashboard-sync.yml` + `apps/ultracarhcm-v1/release/sync-ultracar-status.mjs` tự cập nhật Issue `#5129` (và Dashboard `ai.tigeriq.io.vn`) mỗi khi `version.json` / `current-release.json` cập nhật lên `main`.
   - **Trạng thái QA thiết bị thật:** Unit test Java (`GuideEngineUnitTest`, `RemoteKeyShortcutUnitTest`) PASS; kiểm thử thực tế trên Z Fold 2 / Samsung DeX đang ở trạng thái **CHỜ ANH SƠN** nghiệm thu.

---

# LIVE STATE OVERRIDE — 2026-11-02 — ULTRACAR HCM V1.0.74 (BUILD 315) VERIFIED & PUBLISHED
Authority: Direct Owner Instruction ("Gộp lại là 1 App. Duyệt thực hiện đi. Tôi cần App chuyên nghiệp") + Issue #504.

1. **Hợp nhất thành 1 App duy nhất: UltraCar HCM v1.0.74 (Code 315):**
   - File Drive: `UltraCar_v1.0.74_TEST.apk`
   - Đường dẫn Drive: `G:\Drive của tôi\TigerIQ UltraCar\UltraCar_v1.0.74_TEST.apk`
   - Dung lượng: 35,187,101 bytes | SHA-256: `82D07423353E25FF4BCBC5742BAB0E6650C8B2AC7B69CDF94878EEE706BA837E`
   - Chữ ký: `debug.keystore` chuẩn (SHA-256 cert `71617043eace89e5f220ea9168b0a9592808111b0f17eaa219f5e6eceb569558`), APK Signature v2/v3 PASS.
   - VersionCode: `315` | VersionName: `TigerIQ_HCM_v1.0.74`.

2. **Các cải tiến kỹ thuật toàn diện trong V74 theo đúng 5 yêu cầu từ anh Sơn:**
   - **1. Gộp làm 1 App duy nhất:** Hợp nhất toàn bộ Camera UVC, vạch kẻ căn lùi, nút nổi và màn hình cài đặt trực tiếp vào UltraCar HCM (`com.tigeriq.dexsplit`). Chuyển toàn bộ các bản APK dư thừa (`TigerIQ_Camera_*.apk`, V73 cũ) vào thư mục `Backup` trên Google Drive. Khi cắm USB không còn bị Android hỏi chọn app.
   - **2. Sửa triệt để lỗi bấm icon gây tắt App:** Thay thế cơ chế reflection Compose cũ bằng `CameraBridge` điều phối chuẩn xác:
     + Chạm nhanh (Tap < 0.5s): Bật / Tắt cửa sổ Camera an toàn, không crash launcher.
     + Bấm giữ (Long-press >= 0.5s): Mở trực tiếp Bảng Cài Đặt Camera (`CameraSettingsActivity`).
   - **3. Động cơ Vạch Căn Lùi Vector Canvas 100%:** Loại bỏ hoàn toàn phương pháp cắt 44 lát raster (`reverse_guidelines.png`) gây răng cưa, nham nhở và cắt khúc. Chuyển sang vẽ trực tiếp bằng `Path` và `Paint` (Anti-aliasing) với đường cong Bézier mượt mà, sắc nét tuyệt đối ở mọi độ phân giải (DeX / Fold 2).
   - **4. Cung cấp 3 Mẫu Vạch Kẻ Chuyên Nghiệp & Tùy Chỉnh:**
     + **Mẫu 1 (Sport Racing):** Dải neon cyan & đỏ thể thao, cánh khí động học, nhãn khoảng cách 0.5m / 1.0m / 1.5m nổi bật.
     + **Mẫu 2 (Luxury OEM):** Phong cách Mercedes / BMW với đường ray vàng đôi tinh tế và vạch phân đoạn.
     + **Mẫu 3 (Minimalist Modern):** Đường nét thanh mảnh hiện đại, tối đa hóa tầm nhìn mặt đường ban đêm.
     + **Bẻ lái động & Đảo chiều:** Uốn cong mượt mà theo góc đánh lái / cảm biến, tích hợp công tắc đảo chiều bẻ lái trong Cài đặt.
   - **5. Tự động hóa Số Lùi (Gear R):**
     + Về số R: Bắt buộc mở cửa sổ Camera nằm trên cùng (z-order top, `FLAG_KEEP_SCREEN_ON`).
     + Về P, D, N: Lập tức ẩn/tắt cửa sổ ngay (0 giây), trả lại toàn màn hình cho Google Maps / Launcher.
   - **6. Giao diện Cài đặt Camera dạng Lưới 2-3 thẻ / hàng:** Bố cục thẻ cân xứng trên màn hình ngang DeX, đầy đủ công tắc tự động hóa, tùy chọn mẫu vạch, đảo chiều lái và cấp quyền USB.

---

# LIVE STATE OVERRIDE — 2026-11-02 — TIGERIQ CAMERA V1.0.3 VERIFIED & PUBLISHED
Authority: Direct Owner Instruction + Samsung DeX Z Fold 2 In-Car Verified + Issue #504.
