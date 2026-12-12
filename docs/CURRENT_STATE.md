# LIVE STATE CHECKPOINT — 2026-12-07 — REGISTRY V80 / BOOTSTRAP SYNC

REGISTRY=#335 V80
SCOPE=NEW_P1_P5_GITHUB_WORK_ORDERS_ONLY
CURRENT_MAPPING=NV02_PRIMARY_GITHUB_CODER_EXECUTOR|NV03_INDEPENDENT_REVIEW_QA_PRIMARY
NV02_NEW_WORK_IMPLEMENTATION=true|NV03_NEW_WORK_IMPLEMENTATION=false|NV03_REVIEW_ONLY_FOR_NEW_WORK=true
EXISTING_ASSIGNMENTS_UNCHANGED=#5935 NV02 executor/NV03 reviewer; #5821 NV03 writer/NV02 reviewer; #5955 NV02 executor/NV03 reviewer; #5853 NV02 executor/NV03 QA
ONE_RESOURCE_SCOPE_ONE_WRITER=true|REVIEWER_MUST_NOT_MUTATE_REVIEWED_WORK=true|SELF_REVIEW_FORBIDDEN=true
P0_OWNER_VY_ONLY=true|OWNER_HOLD_AND_HARD_GATES=PRESERVED
NO_DIRECT_MAIN=true|NO_GITHUB_ACTIONS=true|NO_PAID_COST=true
NO_CREDENTIAL_CHANGE=true|NO_SECURITY_BOUNDARY_CHANGE=true|NO_DESTRUCTIVE_IRREVERSIBLE=true|NO_PRODUCTION_BYPASS=true
NV02_SELF_PULL_AUTHORIZED=false|NV02_SELF_PULL_ACTIVE=false|NV03_SELF_PULL_AUTHORIZED=false|NV03_SELF_PULL_ACTIVE=false
RUNTIME_BINDING=NOT_VERIFIED|REPOSITORY_WRITE_PERMISSION=NOT_GRANTED_BY_ROLE_POLICY|PC01_RDC_AND_NATIVE_DISPATCH=NOT_VERIFIED
CORE_LEASE=REQUIRED_WHERE_WORK_ORDER_CONTRACT_REQUIRES
PR_V79=#5971_OPEN_DRAFT_UNMERGED_SUPERSEDED_DO_NOT_MERGE
PR_V80=#5972_OPEN_READY_FOR_REVIEW_UNMERGED
BOOTSTRAP_V80_SYNC=PR_OPEN_READY_FOR_REVIEW|BRANCH=vy/registry-v80-bootstrap-sync-20261207|ASSERTIONS=9_OF_9|INDEPENDENT_REVIEW=NOT_PERFORMED|OWNER_WAIVER=EXISTS_CANONICAL_REPO_SCOPE|WAIVER_APPLICABILITY_TO_BOOTSTRAP_DOCS=NOT_VERIFIED|MERGE=NOT_PERFORMED

- V80 is the current Registry authority for NEW P1–P5 role mapping only. It does not alter existing Work Orders, leases, branches, PRs, writers or RESOURCE_SCOPE.
- Issue #504 contains an Owner review waiver for eligible canonical-repository source work; its recorded runtime acceptance is scoped to Coding Lane/Foundation Test Path. This documentation-only Bootstrap PR is not proven to fall within that runtime scope. Do not claim an independent review, and do not impose NV03 review as a blocker without checking the actual GitHub protected-branch requirements.
- `mergeable=true` and an empty status list do not prove branch-protection requirements are satisfied. Merge remains unperformed pending a fresh GitHub merge-gate/branch-protection readback.
- Role designation does not grant repository write permission, runtime binding, self-pull, native dispatch, PC01/RDC access or Core lease.
- The prior V73 checkpoint below is historical evidence and is not the current role mapping.

---

# HISTORICAL CHECKPOINT — 2026-12-06 — REGISTRY V73 / CODING READINESS

RDC_DECISION=NO_RDC | REASON=GitHub source and open-queue readback only; no PC01/native action | WORK_ORDER=#280
- Registry #335 V73 is authoritative for NEW P1–P5 Work Orders: NV03 (ChatGPT Go) coder/executor; NV02 (ChatGPT Plus) independent reviewer/QA. Existing Work Orders remain grandfathered: #5935 NV02 executor/NV03 reviewer; #5821 NV03 writer/NV02 reviewer; #5955 NV02 executor/NV03 reviewer; #5853 NV02 executor/NV03 QA.
- Bootstrap sync PR #5966 merged by PR path at commit 4908288cd95afa580d6a4d718ea44b26be513b70. Exact PR HEAD 0bdd87159a24347587c17a9240c773cb0d59358b. Source assertions 15/15; post-merge main readback 9/9. Main Workflow blob 1d68597b0036e9c41658aae7ca9a6fe347bf3d85; Employee Model blob 3814aa61c2760bf354c943107d3a7b3d578a40d1. Owner review waiver #504 comment 6180609154 applied as OWNER_WAIVED_NOT_INDEPENDENT_PASS; no independent APPROVED review is claimed.
- Role mapping does not grant runtime binding, repository permission, self-pull, native dispatch, PC01/RDC access or Core lease. NV03_SELF_PULL_AUTHORIZED=false; NV03_SELF_PULL_ACTIVE=false; NV02 self-pull flags also false. CORE_LEASE=REQUIRED_WHERE_WORK_ORDER_CONTRACT_REQUIRES.
- Current-session open-queue audit: #5935 remains NV02-owned and native typed-dispatch/lease blocked; #5955 remains NV02-owned and native S7/Core admission blocked; #5821 remains NV03 writer/NV02 reviewer with TIGERIQ_EXECUTABLE=false and R05 external wait; #5853 requires PC01 typed signer inventory; #5833 requires authenticated PC01 exact-source/WPF/device acceptance; #5827 waits native G01 admission/lease; #5779 waits Blender/PC01 exclusive writer handoff; #5818 is terminal-blocked; OWNER_HOLD/deferred/P0 work remains excluded.
- No callable PC01/RDC/native claim/lease action is exposed in this session. No eligible independent coding mutation with verified execution surface and required admission/lease was found in the current open queue. No source-code, runtime, device, Production, credential, paid or security-boundary mutation was made.
- GitHub Actions remain retired and were not used. Loader unchanged; DRIVE_SYNC=NOT_REQUIRED.

RESULT=BOOTSTRAP_V73_MERGED_AND_MAIN_READBACK_VERIFIED
CURRENT_SESSION=NO_ELIGIBLE_SAFE_MUTATION_VERIFIED
NEXT=Resume on authenticated PC01/native capability or a newly assigned executable Work Order with its required claim/lease and exact scope.
DONE=BOOTSTRAP_SOURCE_SYNC_ONLY

---

# LIVE STATE CHECKPOINT â€” 2026-12-02 â€” PC01 CORE RELEASE & AGENT DISPATCH (#280 / #5814)

- PR #5921 merged to `main` (`ac15264e88a97b5363b80044ef0b4ff9e0294636`).
- PC01 Core release attempt `OWNER-PROJECT-ac15264e88a97b5363b80044ef0b4ff9e0294636` recovered cleanly to `ROLLED_BACK` (`CoreSource HEAD` = `d883728a01f835a5191d07b9a0599af39b006ffe`).
- Advancing `main` head for clean `OWNER_PROJECT_AUTONOMY_V2` PC01 release (`NV09` Polystrata canary PASS: `NV09-POLYSTRATA-CANARY-cb051a71-e833-4a1a-a322-9983989dbb83`).
- **Active P1 Work Order #5821 remains OPEN / NOT DONE:** static Offline Viewer pilot is merged, but HyperFrames runtime remains `DEFAULT_DENY` and `TIGERIQ_EXECUTABLE=false`. NV03 merged R05 evidence-only PRs #5923â€“#5926; latest exact R05 report blob is `f0244218e0b83f614fec8ce2148eea7e94f26c76`. New evidence records the unresolved `adm-zip@0.6.1` advisory and unmerged upstream PR #588 defect; corroborates `ws@8.23.1` SRI while the HyperFrames lock remains `8.22.1`; and identifies Bun 1.4.4 Windows SHA-256 plus detached-manifest signer fingerprint. No dependency lock mutation, Bun execution/frozen dry-run, native Windows acceptance, or qualified LGPL legal approval is complete. Keep `R05=OPEN`, `DONE=false`.

------

# LIVE STATE OVERRIDE â€” 2026-11-30 â€” TIGERIQ SHOWCASE LIVE / TECHNICAL ACCEPTANCE COMPLETE

Authority: Work Order #5662, source PR #5869, merge commit `329612010803899ffcedbb60eb350d977026106f`, PC01 release receipt #7277654012.

- **Production deployment is complete.** PC01 exact-main release verified the merged MAIN commit as an ancestor and the deployed showcase tree `5e2b29f9ea6295d6a79dec39301a3217db52cc24` matched the tested archive.
- **Backup and rollback:** fresh pre-release backup contains 7 original files; SHA-256 `dcdb6b8705a051175f58bad9b4fbf19c41a6f8558135af53703592179676b65b`. Runtime release changed only the intended website files; 9/9 runtime files match target.
- **Process:** existing scheduled task restarted PID `9664 â†’ 181264`.
- **Loopback:** 6/6 routes PASS.
- **Public HTTPS:** 6/6 routes HTTP 200, exact content verified for all 5 static routes; versioned SVG URLs 2/2 exact HTTP 200.
- **Live Chromium:** 1440/390/320 viewport checks 3/3 PASS; no horizontal overflow or page JS exceptions. Header/About/footer images loaded with approved asset URLs and dimensions 300Ã—107 / 150Ã—150 / 300Ã—107; hero and favicon references verified.
- **Approved asset bytes:** icon SHA-256 `98c0f7ca47ffdbf578258c6273164691f2714a281723f29b3c580503e4d63645`; logo SHA-256 `b84097ea7cdb1a5e8d84ef660e6dfc0f9095d95c53fe05e403b1223620a515f5`.
- **Node/archive receipts retained:** exact-head Node 7/7 PASS; archive 15/15 exact blobs. GitHub Actions remain RETIRED; no Actions were run.
- No DNS/Tunnel/Vercel/credential/Actions changes. Existing CSP was not weakened to allow a Cloudflare-injected analytics beacon.
- **Acceptance basis:** the required logo/icon match is verified by exact approved original asset bytes (SHA-256 above), correct asset URLs, successful Chromium image loads and expected rendered dimensions at live header/About/footer locations. No separate subjective/manual aesthetic opinion is asserted; the defined technical source-match and live-render criteria are satisfied.

Evidence: PR #5869 comment #7277654012 (PC01 backup, hashes, process, loopback, HTTPS, Chromium, screenshots/report); prior test receipt #7277401795.

RESULT=SOURCE_MERGED|PC01_RELEASE_COMMITTED|BACKUP_VERIFIED|LOOPBACK_6_OF_6_PASS|HTTPS_6_OF_6_PASS|CHROMIUM_3_OF_3_PASS|APPROVED_ASSETS_VERIFIED|TECHNICAL_LIVE_ACCEPTANCE_COMPLETE|APPROVED_SOURCE_MATCH_AND_LIVE_RENDER_VERIFIED|DONE=true|PAYMENT_GATE=false

------

# LIVE STATE OVERRIDE â€” 2026-11-15 â€” ULTRACAR HCM V1.2.23 (BUILD 369) GOLDEN STABLE & ACCEPTED
Authority: Direct Owner Acceptance ("Ok. ÄÆ°á»£c rá»“i nha. LÆ°u báº£n chuáº©n nÃ y láº¡i. LÆ°u tráº¡ng thÃ¡i má»›i nháº¥t lÃªn há»‡ thá»‘ng luÃ´n.") + Issue #5129.

1. **PhÃ¡t hÃ nh & LÆ°u báº£n chuáº©n UltraCar HCM v1.2.23 (Build 369):**
   - Package: `com.tigeriq.dexsplit` | `versionCode`: `369` | `versionName`: `1.2.23`
   - File Drive: `G:\Drive cá»§a tÃ´i\TigerIQ UltraCar\UltraCar_v1.2.23.apk` (35,219,958 bytes)
   - Backup Golden Stable: `G:\Drive cá»§a tÃ´i\TigerIQ UltraCar\Backup\UltraCar_v1.2.23_369_GOLDEN_STABLE.apk`
   - SHA-256: `07FA280005D71C0D4E38C085C3077ED01B66497E1E3EB54B0C2ED4D7999F038E`
   - Chá»¯ kÃ½: `D:\TigerIQ\Tools\debug.keystore` chuáº©n (cert SHA-256 `71617043eace89e5f220ea9168b0a9592808111b0f17eaa219f5e6eceb569558`), APK Signature v2/v3 PASS.
   - OTA & GitHub: `version.json` trÃªn `main`, nhá»‹ phÃ¢n `UltraCar_latest.apk` trÃªn nhÃ¡nh `apk-dist`, GitHub Release `v1.2.23`, Issue `#5129` (`OWNER_ACCEPTED=true`, `DONE=true`).

2. **Ná»™i dung ká»¹ thuáº­t chÃ­nh trong v1.2.22 â†’ v1.2.23 (Build 369):**
   - **Sá»­a triá»‡t Ä‘á»ƒ lá»—i dÆ° khÃºc bÃªn trÃ¡i trÃªn DeX Android 13:** thÃªm `ya1.getDexDensity(Context)` Ä‘á»ƒ `gz2.g()`, `gz2.A()`, `gz2.f()` láº¥y Ä‘Ãºng `density` cá»§a mÃ n hÃ¬nh DeX (thay vÃ¬ `Application` density trÃªn Ä‘iá»‡n thoáº¡i Z Fold 2), Ä‘á»“ng thá»i khá»›p mÃ©p `0.18f` trong `gz2.e()` vÃ  bá» cá»™ng `halfGap` á»Ÿ mÃ©p trÃ¡i trong `hp5.toAbsoluteRect()`.
   - **Sá»­a lá»—i thanh dock Ä‘Ã¨ Ä‘Ã¡y cá»­a sá»• con:** chuyá»ƒn `MainActivity.onWindowFocusChanged(Z)` sang `V44UiBridge.onWindowFocusChanged(Z)` Ä‘á»ƒ áº©n `FloatingQuickBar` khi Ä‘ang thao tÃ¡c trÃªn cá»­a sá»• con, giÃºp cá»­a sá»• con trÃ n sÃ¡t mÃ©p taskbar DeX.
   - **Nghiá»‡m thu:** Anh SÆ¡n Ä‘Ã£ xÃ¡c nháº­n Ä‘áº¡t trÃªn Z Fold 2 / DeX ngÃ y 2026-11-15.

---

# LIVE STATE OVERRIDE â€” 2026-11-12 â€” ULTRACAR HCM V1.2.13 (BUILD 359) PUBLISHED & SYNCED
Authority: Direct Owner Instruction ("Cáº­p nháº­t tráº¡ng thÃ¡i má»›i nháº¥t cá»§a App lÃªn Github vÃ  Dashbroad TigerIQ. ÄÃ£ lÃ  báº£n má»›i 1.2.13 rá»“i mÃ  trÃªn nÃ y váº«n cÃ²n tráº¡ng thÃ¡i V73") + Issue #5129 + Issue #504.

1. **PhÃ¡t hÃ nh UltraCar HCM v1.2.13 (Build 359) trÃªn Drive, GitHub & OTA:**
   - Package: `com.tigeriq.dexsplit` | `versionCode`: `359` | `versionName`: `1.2.13`
   - File Drive: `G:\Drive cá»§a tÃ´i\TigerIQ UltraCar\UltraCar_v1.2.13.apk` (35,203,574 bytes)
   - SHA-256: `8D2142788569B5E158456415A6ABC30A7BFF4667A99796429D1847CBFF3BDC00`
   - Chá»¯ kÃ½: `debug.keystore` chuáº©n (cert SHA-256 `71617043eace89e5f220ea9168b0a9592808111b0f17eaa219f5e6eceb569558`), APK Signature v2/v3 PASS.
   - OTA & GitHub: `version.json` trÃªn `main`, nhá»‹ phÃ¢n `UltraCar_latest.apk` trÃªn nhÃ¡nh `apk-dist`, mÃ£ nguá»“n & unit test táº¡i `apps/ultracarhcm-v1/src` & `apps/ultracarhcm-v1/tests`.

2. **Ná»™i dung ká»¹ thuáº­t chÃ­nh tá»« V74 â†’ v1.2.13 (Build 359):**
   - **Váº¡ch lÃ¹i OEM Vector Canvas (`NativeGuideWarpView`, `ReversePathGeometry`, `MotionSteeringEstimator`):** dáº£i bÃ¡nh chuyá»ƒn sáº¯c xanh lÃ¡ â†’ vÃ ng â†’ Ä‘á» theo kÃ­ch thÆ°á»›c 0.5m / 1.0m / 1.5m sÃ¡t mÃ©p lá» Ä‘Æ°á»ng, lá»c rung Ä‘á»™ng khi Ä‘Ã¡nh lÃ¡i.
   - **Remote Bluetooth vÃ´ lÄƒng (`RemoteKeyAccessibilityService`, `RemoteKeyShortcutEngine`):** nháº¥n giá»¯ phÃ­m < 2 giÃ¢y báº­t/táº¯t trá»±c tiáº¿p Camera Popup giá»‘ng nÃºt ná»•i Camera `[R]`, khÃ´ng cÃ²n áº©n nháº§m app UltraCar.
   - **Äá»“ng bá»™ tá»± Ä‘á»™ng GitHub â†” Dashboard TigerIQ (`#5129`):** workflow `.github/workflows/ultracar-version-dashboard-sync.yml` + `apps/ultracarhcm-v1/release/sync-ultracar-status.mjs` tá»± cáº­p nháº­t Issue `#5129` (vÃ  Dashboard `ai.tigeriq.io.vn`) má»—i khi `version.json` / `current-release.json` cáº­p nháº­t lÃªn `main`.
   - **Tráº¡ng thÃ¡i QA thiáº¿t bá»‹ tháº­t:** Unit test Java (`GuideEngineUnitTest`, `RemoteKeyShortcutUnitTest`) PASS; kiá»ƒm thá»­ thá»±c táº¿ trÃªn Z Fold 2 / Samsung DeX Ä‘ang á»Ÿ tráº¡ng thÃ¡i **CHá»œ ANH SÆ N** nghiá»‡m thu.

---

# LIVE STATE OVERRIDE â€” 2026-11-02 â€” ULTRACAR HCM V1.0.74 (BUILD 315) VERIFIED & PUBLISHED
Authority: Direct Owner Instruction ("Gá»™p láº¡i lÃ  1 App. Duyá»‡t thá»±c hiá»‡n Ä‘i. TÃ´i cáº§n App chuyÃªn nghiá»‡p") + Issue #504.

1. **Há»£p nháº¥t thÃ nh 1 App duy nháº¥t: UltraCar HCM v1.0.74 (Code 315):**
   - File Drive: `UltraCar_v1.0.74_TEST.apk`
   - ÄÆ°á»ng dáº«n Drive: `G:\Drive cá»§a tÃ´i\TigerIQ UltraCar\UltraCar_v1.0.74_TEST.apk`
   - Dung lÆ°á»£ng: 35,187,101 bytes | SHA-256: `82D07423353E25FF4BCBC5742BAB0E6650C8B2AC7B69CDF94878EEE706BA837E`
   - Chá»¯ kÃ½: `debug.keystore` chuáº©n (SHA-256 cert `71617043eace89e5f220ea9168b0a9592808111b0f17eaa219f5e6eceb569558`), APK Signature v2/v3 PASS.
   - VersionCode: `315` | VersionName: `TigerIQ_HCM_v1.0.74`.

2. **CÃ¡c cáº£i tiáº¿n ká»¹ thuáº­t toÃ n diá»‡n trong V74 theo Ä‘Ãºng 5 yÃªu cáº§u tá»« anh SÆ¡n:**
   - **1. Gá»™p lÃ m 1 App duy nháº¥t:** Há»£p nháº¥t toÃ n bá»™ Camera UVC, váº¡ch káº» cÄƒn lÃ¹i, nÃºt ná»•i vÃ  mÃ n hÃ¬nh cÃ i Ä‘áº·t trá»±c tiáº¿p vÃ o UltraCar HCM (`com.tigeriq.dexsplit`). Chuyá»ƒn toÃ n bá»™ cÃ¡c báº£n APK dÆ° thá»«a (`TigerIQ_Camera_*.apk`, V73 cÅ©) vÃ o thÆ° má»¥c `Backup` trÃªn Google Drive. Khi cáº¯m USB khÃ´ng cÃ²n bá»‹ Android há»i chá»n app.
   - **2. Sá»­a triá»‡t Ä‘á»ƒ lá»—i báº¥m icon gÃ¢y táº¯t App:** Thay tháº¿ cÆ¡ cháº¿ reflection Compose cÅ© báº±ng `CameraBridge` Ä‘iá»u phá»‘i chuáº©n xÃ¡c:
     + Cháº¡m nhanh (Tap < 0.5s): Báº­t / Táº¯t cá»­a sá»• Camera an toÃ n, khÃ´ng crash launcher.
     + Báº¥m giá»¯ (Long-press >= 0.5s): Má»Ÿ trá»±c tiáº¿p Báº£ng CÃ i Äáº·t Camera (`CameraSettingsActivity`).
   - **3. Äá»™ng cÆ¡ Váº¡ch CÄƒn LÃ¹i Vector Canvas 100%:** Loáº¡i bá» hoÃ n toÃ n phÆ°Æ¡ng phÃ¡p cáº¯t 44 lÃ¡t raster (`reverse_guidelines.png`) gÃ¢y rÄƒng cÆ°a, nham nhá»Ÿ vÃ  cáº¯t khÃºc. Chuyá»ƒn sang váº½ trá»±c tiáº¿p báº±ng `Path` vÃ  `Paint` (Anti-aliasing) vá»›i Ä‘Æ°á»ng cong BÃ©zier mÆ°á»£t mÃ , sáº¯c nÃ©t tuyá»‡t Ä‘á»‘i á»Ÿ má»i Ä‘á»™ phÃ¢n giáº£i (DeX / Fold 2).
   - **4. Cung cáº¥p 3 Máº«u Váº¡ch Káº» ChuyÃªn Nghiá»‡p & TÃ¹y Chá»‰nh:**
     + **Máº«u 1 (Sport Racing):** Dáº£i neon cyan & Ä‘á» thá»ƒ thao, cÃ¡nh khÃ­ Ä‘á»™ng há»c, nhÃ£n khoáº£ng cÃ¡ch 0.5m / 1.0m / 1.5m ná»•i báº­t.
     + **Máº«u 2 (Luxury OEM):** Phong cÃ¡ch Mercedes / BMW vá»›i Ä‘Æ°á»ng ray vÃ ng Ä‘Ã´i tinh táº¿ vÃ  váº¡ch phÃ¢n Ä‘oáº¡n.
     + **Máº«u 3 (Minimalist Modern):** ÄÆ°á»ng nÃ©t thanh máº£nh hiá»‡n Ä‘áº¡i, tá»‘i Ä‘a hÃ³a táº§m nhÃ¬n máº·t Ä‘Æ°á»ng ban Ä‘Ãªm.
     + **Báº» lÃ¡i Ä‘á»™ng & Äáº£o chiá»u:** Uá»‘n cong mÆ°á»£t mÃ  theo gÃ³c Ä‘Ã¡nh lÃ¡i / cáº£m biáº¿n, tÃ­ch há»£p cÃ´ng táº¯c Ä‘áº£o chiá»u báº» lÃ¡i trong CÃ i Ä‘áº·t.
   - **5. Tá»± Ä‘á»™ng hÃ³a Sá»‘ LÃ¹i (Gear R):**
     + Vá» sá»‘ R: Báº¯t buá»™c má»Ÿ cá»­a sá»• Camera náº±m trÃªn cÃ¹ng (z-order top, `FLAG_KEEP_SCREEN_ON`).
     + Vá» P, D, N: Láº­p tá»©c áº©n/táº¯t cá»­a sá»• ngay (0 giÃ¢y), tráº£ láº¡i toÃ n mÃ n hÃ¬nh cho Google Maps / Launcher.
   - **6. Giao diá»‡n CÃ i Ä‘áº·t Camera dáº¡ng LÆ°á»›i 2-3 tháº» / hÃ ng:** Bá»‘ cá»¥c tháº» cÃ¢n xá»©ng trÃªn mÃ n hÃ¬nh ngang DeX, Ä‘áº§y Ä‘á»§ cÃ´ng táº¯c tá»± Ä‘á»™ng hÃ³a, tÃ¹y chá»n máº«u váº¡ch, Ä‘áº£o chiá»u lÃ¡i vÃ  cáº¥p quyá»n USB.

---

# LIVE STATE OVERRIDE â€” 2026-11-02 â€” TIGERIQ CAMERA V1.0.3 VERIFIED & PUBLISHED
Authority: Direct Owner Instruction + Samsung DeX Z Fold 2 In-Car Verified + Issue #504.

