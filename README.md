# Editor Lỏ v3.2 Mobile: Real Speech AI Listening, Streamlined 3-Tab Flow & Full GPU Media3 1080p Exporter

[English](#english) | [Tiếng Việt](#tiếng-việt)

---

## English

### 3 Core Upgrades in Mobile v3.2
1. **Real Gemini Model Discovery + Direct Speech Listening:**
   - Removes fictional model names that caused 404 errors, automatically loads real models from your API key, and ranks them by capability: **Latest Pro / Thinking -> Latest Flash -> Flash-Lite**.
   - Compresses speech audio (`12kHz mono WAV`, up to 75s) and sends it alongside the 3-frame/clip Contact Sheet to Gemini Multimodal so AI **listens to real spoken dialogue**, cuts stumbles and retakes, selects the strongest **1.3-1.8s Hook**, and writes captions matching actual speech.
   - Upgrades the Offline Auto-Editor with a **Hook -> Dynamic Pacing -> Lingering Outro** curve and **Auto Beat-Cut** synced to drum beats when background music is selected.
2. **Streamlined 3-Tab Editing Flow (No Disconnected Tools Tab):**
   - **Tab 1 (`Edit` / `Dựng`):** Pick clips -> Aspect ratio / Style / Mute original audio -> Pick **Background Music & Auto Beat-Cut** -> **`AUTO EDIT VIDEO`** (plus **`Use External AI`** for Antigravity + Contact Sheet).
   - **Tab 2 (`Review & Edit` / `Xem & Sửa`):** Large preview player + quick action bar (**Color & LUT**, **Music & SFX** with volume, Auto-Ducking, Beat-Sync, custom SFX import, `-14 LUFS` voice cleanup, **Tidy up**, **Undo**) + **1080p Export card** (with **YouTube Publish Pack** & **9:16 Highlight Split** right below) + AI Agent Chat + clip list with **Move Up / Down** and **Duplicate Clip** buttons.
   - **Tab 3 (`Projects & PC` / `Dự án & PC`):** Save/reopen local projects + **PC/MacBook Remote Control (Wi-Fi / Tailscale)**.
3. **Upgraded AndroidX Media3 1080p Hardware Exporter (`native-android/EditorLoNativePlugin.java`):**
   - Applies **film color presets and brightness/contrast/saturation/temperature controls** via OpenGL GPU (`Contrast`, `HslAdjustment`, `RgbAdjustment`).
   - Applies **rhythm Zoom / Punch-in** via GPU (`ScaleAndRotateTransformation`).
   - Mixes a parallel audio track (**Auto-Ducked BGM + Peak-Aligned SFX + soft limiter**) inside Media3 1080p `Composition`, exports sharp MP4 straight to Gallery `Movies/EditorLo/`, and shares in 1 tap to CapCut.

### Live PWA & Downloads
- **Live Web App (PWA Auto-Update):** https://mintanmedia-cyber.github.io/editor-l-mobile-ver/
- **Direct Downloads (GitHub Releases):** Download `EditorLo-v3.2.0-Android.apk`, `EditorLo-v3.2.0-iOS-Unsigned.ipa`, and `Editor_Lo_v3.2_Mobile_Offline.html` directly from the GitHub Releases page.

---

## Tiếng Việt

### 3 Nâng cấp cốt lõi trong bản Mobile v3.2
1. **Sửa chọn model Gemini thật + Cho AI nghe trực tiếp lời thoại:**
   - Gỡ bỏ các tên model ảo gây lỗi 404, tự động nạp danh sách model thật từ API Key của bạn và xếp đúng thứ tự năng lực: **Bản Pro / Thinking mới nhất -> Flash mới nhất -> Flash-Lite**.
   - Nén nhẹ âm thanh thoại (`12kHz mono WAV`, tối đa 75s) gửi kèm Contact Sheet 3 khung/clip lên Gemini Multimodal -> AI **nghe rõ giọng nói tiếng Việt**, tự cắt bỏ câu nói vấp/nói lại (retake), nhặt câu đắt nhất làm **Hook 1.3-1.8s** và viết phụ đề khớp nội dung thật.
   - Nâng cấp bộ dựng Offline theo đường cong cảm xúc **Hook -> Nhịp biến thiên -> Kết có dư âm** và hỗ trợ **tự cắt bám phách trống (Auto Beat-Cut)** khi chọn nhạc nền.
2. **Dẹp tab "Công cụ" lạc loài, đưa từng tính năng về đúng luồng dựng:**
   - **Tab 1 (`Dựng`):** Chọn clip -> Khung hình/Kiểu dựng/Tắt tiếng gốc -> Chọn **Nhạc nền & Auto Beat-Cut** -> **`DỰNG VIDEO TỰ ĐỘNG`** (kèm nút **`Dùng AI ngoài`** cho Antigravity + Contact Sheet).
   - **Tab 2 (`Xem & Sửa`):** Màn hình xem trước lớn + thanh chỉnh nhanh **`Màu & LUT`**, **`Nhạc & SFX`** (chỉnh âm lượng, Auto-Ducking, chạy Beat-Sync, nhập SFX cá nhân, lọc giọng `-14 LUFS`), **`Dọn gọn`**, **`Hoàn tác`** + thẻ **Xuất 1080p** (kèm tái chế **Gói YouTube** & **Tách 9:16** ngay bên dưới) + Chat AI Agent + danh sách cảnh có nút đổi thứ tự **lên / xuống** và **Nhân đôi cảnh**.
   - **Tab 3 (`Dự án & PC`):** Lưu/mở lại dự án đã dựng trên máy + **Điều khiển PC/MacBook từ xa (Wi-Fi / Tailscale)**.
3. **Nâng cấp lõi xuất phần cứng AndroidX Media3 1080p (`native-android/EditorLoNativePlugin.java`):**
   - Áp thẳng **Màu phim & thanh chỉnh sáng/tương phản/bão hòa/nhiệt độ màu** bằng GPU OpenGL (`Contrast`, `HslAdjustment`, `RgbAdjustment`).
   - Áp **Zoom nhịp / Punch-in** bằng GPU (`ScaleAndRotateTransformation`).
   - Trộn **track âm thanh song song (Auto-Ducked BGM + SFX canh đỉnh Peak + soft limiter)** ngay trong `Composition` của Media3 1080p, xuất MP4 sắc nét lưu thẳng Thư viện `Movies/EditorLo/` và chia sẻ 1 chạm sang CapCut.

### Dùng trực tiếp & Tải cài đặt
- **Web App (PWA tự cập nhật trong 2 giây):** https://mintanmedia-cyber.github.io/editor-l-mobile-ver/
- **Tải trực tiếp (GitHub Releases):** Tải `EditorLo-v3.2.0-Android.apk`, `EditorLo-v3.2.0-iOS-Unsigned.ipa`, và `Editor_Lo_v3.2_Mobile_Offline.html` ngay tại trang Releases.
