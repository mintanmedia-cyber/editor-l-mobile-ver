# Editor Lỏ v3.1 Mobile: Minimal 3-Tab UI & AndroidX Media3 Hardware 1080p Exporter (PWA, Android APK & iOS IPA)

[English](#english) | [Tiếng Việt](#tiếng-việt)

---

## English

### Two Major Breakthroughs in v3.1 Mobile (Track A+B)
1. **Track B: Ground-Up Output Quality Upgrade (`native-android/EditorLoNativePlugin.java`):**
   - Integrates the official **AndroidX Media3 Transformer 1.4.1** hardware engine directly inside the Android APK (automatically injected during GitHub Actions build via `scripts/inject_android_native.mjs`, adding only ~3MB without Maven FFmpegKit failures).
   - **Reads all phone & camera video formats reliably** (including **HEVC 10-bit, Dolby Vision HDR, 4K60**) via hardware `MediaMetadataRetriever`, eliminating `EL` placeholder / `00:10.0` errors.
   - **Exports Full HD 1080p MP4 (H.264 + AAC)** using hardware GPU/MediaCodec, **auto Tone-Maps HDR -> SDR** so colors never wash out, burns sharp Vietnamese anti-fade subtitles, **saves straight to Gallery (`Movies/EditorLo/`)**, and opens the 1-tap Share sheet to **CapCut Mobile** (no Base64 RAM crashes or WebView flicker).
   - **PWA / iOS Web Exporter** also upgraded with a **1080p Full HD (`9.6 Mbps`)** zero-flicker export option.
2. **Track A: Streamlined Minimal 3-Tab UI (60% Clutter Removed, Light / Dark Mode):**
   - **Single compact 50px header:** Logo + export engine badge (`Media3 1080p` / `Web HD`) + Settings + `Export MP4`.
   - **Tab 1 (`Edit` / `Dựng`):** Pick clips -> pick aspect ratio & style -> tap **`AUTO EDIT VIDEO`** (all advanced controls tucked cleanly inside the `Advanced options` drawer).
   - **Tab 2 (`Review & Edit` / `Xem & Sửa`):** Large preview player, Color & LUT Bottom Sheet, prominent **1080p Video Export card**, AI Agent Chat with Voice Mic to edit the timeline directly (with 1-tap `Undo`), and a tap-to-edit clip list.
   - **Tab 3 (`Tools` / `Công cụ`):** **PC/Mac Remote Control card (Wi-Fi / Tailscale)** + clean 6-tool grid opening in Bottom Sheets.

### Live PWA & Downloads
- **Live Web App (PWA Auto-Update):** https://mintanmedia-cyber.github.io/editor-l-mobile-ver/
- **Direct Downloads (GitHub Releases):** Download `EditorLo-v3.1.0-Android.apk`, `EditorLo-v3.1.0-iOS-Unsigned.ipa`, and `Editor_Lo_v3.1_Mobile_Offline.html` directly from the GitHub Releases page.

---

## Tiếng Việt

### Hai nâng cấp đột phá ở v3.1 Mobile (Hướng A+B)
1. **Hướng B: Cải thiện tận gốc chất lượng đầu ra (`native-android/EditorLoNativePlugin.java`):**
   - Tích hợp lõi phần cứng chính chủ **AndroidX Media3 Transformer 1.4.1** ngay trong bản Android APK (tự động nhúng khi build trên GitHub Actions qua `scripts/inject_android_native.mjs`, chỉ thêm ~3MB, không dính lỗi Maven FFmpegKit).
   - **Đọc chuẩn mọi định dạng video điện thoại & máy ảnh** (kể cả **HEVC 10-bit, Dolby Vision HDR, 4K60**) bằng `MediaMetadataRetriever` phần cứng -> hết sạch lỗi logo `EL` / `00:10.0`.
   - **Xuất thẳng MP4 Full HD 1080p (H.264 + AAC)** bằng GPU/MediaCodec phần cứng, **tự động Tone-Map HDR -> SDR** để màu không bị bệt/xám, đốt phụ đề tiếng Việt chống chìm sắc nét, **lưu thẳng vào Thư viện (`Movies/EditorLo/`)** và mở bảng Chia sẻ 1 chạm sang **CapCut Mobile** (không còn lỗi tràn RAM Base64 hay giật/chớp của WebView).
   - Bản **PWA / iOS** cũng được nâng cấp bộ xuất Web lên tùy chọn **1080p Full HD (`9.6 Mbps`)** không chớp đen.
2. **Hướng A: Tinh gọn 60% giao diện về đúng 3 Tab tối giản (Sáng / Tối):**
   - **1 thanh tiêu đề gọn duy nhất (50px):** Logo + badge lõi xuất (`Media3 1080p` / `Web HD`) + nút Cài đặt + nút `Xuất MP4`.
   - **Tab 1 (`Dựng`):** Chọn clip -> Chọn khung hình & kiểu dựng -> Bấm **`DỰNG VIDEO TỰ ĐỘNG`** (tự ẩn toàn bộ tùy chọn nâng cao vào ngăn kéo `Tùy chỉnh nâng cao`).
   - **Tab 2 (`Xem & Sửa`):** Khung xem trước lớn, bộ chỉnh Màu & LUT dạng Bottom Sheet, **thẻ Xuất Video 1080p nổi bật**, ô Chat AI Agent kèm Micro sửa trực tiếp timeline (có nút Hoàn tác), và danh sách cảnh chạm để sửa nhanh từng cảnh.
   - **Tab 3 (`Công cụ`):** Thẻ **Điều khiển PC/Mac từ xa (Wi-Fi / Tailscale)** + lưới 6 công cụ gọn gàng mở dạng Bottom Sheet.

### Dùng trực tiếp & Tải cài đặt
- **Web App (PWA tự cập nhật trong 2 giây):** https://mintanmedia-cyber.github.io/editor-l-mobile-ver/
- **Tải trực tiếp (GitHub Releases):** Tải `EditorLo-v3.1.0-Android.apk`, `EditorLo-v3.1.0-iOS-Unsigned.ipa`, và `Editor_Lo_v3.1_Mobile_Offline.html` ngay tại trang Releases.
