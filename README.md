# Editor Lỏ v3.4 Mobile: Smart Filmstrip UI, WebCodecs Fast MP4, Karaoke Captions, Scene Lock & Multi-Track Media3 1080p

[English](#english) | [Tiếng Việt](#tiếng-việt)

---

## English

### What's New in Mobile v3.4 (Core + Smart UI/UX Upgrade, Original Palette Preserved)
1. **Smarter, Friendlier Mobile UI/UX (100% Original Dark/Light Color Palette):**
   - **Sticky 1-Thumb Bottom Action Bar (Tab 1):** As soon as clips are loaded, a sleek floating **`Dựng ngay`** bar appears above the bottom tabs showing clip count & active AI engine (no endless scrolling).
   - **Smart Context Guidance Bar:** Automatically detects footage type (no API key / silent clips / talking clips) and offers 1-tap smart presets (e.g., enable Beat-Cut music or Karaoke word captions).
   - **CapCut-Style Horizontal Filmstrip Timeline + AI Edit Receipt (Tab 2):** Proportional thumbnail strip with color-coded A-Roll vs B-Roll borders, 1-tap **Filmstrip / List** view toggle, and a concise **AI Edit Receipt** summarizing silences cut, B-Roll overlays, and rejected shaky clips.
2. **Scene Lock (`🔒`) Across Manual Edits, AI Agent Chat & Tidy Up:**
   - Lock any finished scene with 1 tap on the Filmstrip, List, or Scene Inspector; both **Gemini AI Agent** and **Offline Local Agent / Tidy Up** strictly preserve locked scenes.
3. **WebCodecs + Mp4Muxer Fast Hardware Export (`www/webcodecs-exporter.js`):**
   - Deterministic 30fps frame-by-frame MP4 export directly in Safari/iOS/Chrome Web browsers with offline mixed audio (A-Roll voice + Auto-Ducked BGM + Peak-Aligned SFX), automatically falling back to `MediaRecorder` when unavailable (Android APK continues using **AndroidX Media3 Multi-Track 1080p**).
4. **Karaoke Word-by-Word Captions & Breath-Margin Speech-Band VAD:**
   - New **Karaoke (`karaoke_word`)** caption style highlights the active spoken word in bright yellow over crisp white text.
   - Upgraded VAD adds a 240Hz speech-band highpass + zero-crossing speech filter + Auto-Editor style `160ms/180ms` breath margins so Vietnamese word endings are never clipped.
5. **All v3.3 Core Features Included:** 2-Pass Gemini Director (Pass 1 Source Logger -> Pass 2 360p Video Proxy via Gemini File API -> Visual Judge V2 + QC Gate), Multi-Track Media3 1080p Exporter, Native HEVC/HDR/4K Hardware Audio VAD, and live GitHub OTA update checker on Android APK.

### Live PWA & Downloads
- **Live Web App (PWA Auto-Update):** https://mintanmedia-cyber.github.io/editor-l-mobile-ver/
- **Direct Downloads (GitHub Releases):** Download `EditorLo-v3.4.0-Android.apk`, `EditorLo-v3.4.0-iOS-Unsigned.ipa`, and `Editor_Lo_v3.4_Mobile_Offline.html` directly from the GitHub Releases page.

---

## Tiếng Việt

### Mới trong bản Mobile v3.4 (Nâng cấp Lõi + Giao diện thông minh, giữ nguyên 100% bảng màu gốc)
1. **Giao diện thân thiện & thông minh hơn (Giữ nguyên bảng màu Dark/Light quen thuộc):**
   - **Thanh bấm nổi 1 ngón cái (Tab 1 `Dựng`):** Ngay khi chọn clip xong, thanh **`▶ Dựng ngay`** tự nổi ngay trên thanh điều hướng dưới kèm trạng thái AI/số clip, không cần cuộn xuống cuối trang.
   - **Gợi ý thông minh theo nguồn clip (Smart Context Bar):** Tự nhận diện footage (chưa gắn API / clip không tiếng / clip có lời thoại) để gợi ý bật nhanh Nhạc + Beat-Cut hoặc Phụ đề Karaoke chỉ bằng 1 chạm.
   - **Thanh Filmstrip ngang kiểu CapCut Mobile + Thẻ "AI vừa dựng" (Tab 2 `Xem & Sửa`):** Hiển thị dải ảnh thumbnail tỷ lệ theo thời lượng từng cảnh, phân màu viền A-Roll / B-Roll rõ ràng, chuyển đổi linh hoạt **Phim / Danh sách** và hiện thẻ tóm tắt số giây im lặng đã cắt, B-Roll đã phủ và clip rung đã loại.
2. **Khóa cảnh (`🔒`) chống AI sửa đè:**
   - Bấm `🔒` ngay trên Filmstrip, Danh sách hoặc bảng Sửa cảnh; cả **Chat AI Agent (Gemini)** lẫn **Agent cục bộ / Dọn gọn** đều tuyệt đối giữ nguyên các cảnh bạn đã khóa.
3. **Xuất MP4 WebCodecs + Mp4Muxer siêu nhanh trên iOS/Web (`www/webcodecs-exporter.js`):**
   - Xuất MP4 chuẩn 30fps mượt cứng không rớt frame kèm trộn âm thanh offline (Thoại A-Roll + BGM Auto-Duck + SFX canh đỉnh), tự chuyển mượt về `MediaRecorder` nếu trình duyệt cũ không hỗ trợ (bản Android APK tiếp tục dùng **AndroidX Media3 Multi-Track 1080p**).
4. **Phụ đề Karaoke sáng từng từ & VAD đệm thở kiểu `auto-editor`:**
   - Thêm kiểu phụ đề **Karaoke sáng từng từ (CapCut/Hormozi)** tô vàng đúng từ đang nói.
   - Nâng cấp bộ cắt im lặng với bộ lọc dải giọng nói 240Hz + lọc tạp âm ZCR + đệm thở `160ms/180ms` để không bao giờ cắt cụt chữ cuối tiếng Việt.
5. **Đầy đủ lõi v3.3:** Đạo diễn AI 2 vòng + Video Proxy 360p qua Gemini File API + Judge V2 có mắt + QC Gate, Media3 Multi-Track 1080p giữ tiếng A-Roll dưới B-Roll, giải mã phần cứng HEVC/HDR/4K và kiểm tra cập nhật OTA thật từ GitHub trên APK.

### Dùng trực tiếp & Tải cài đặt
- **Web App (PWA tự cập nhật trong 2 giây):** https://mintanmedia-cyber.github.io/editor-l-mobile-ver/
- **Tải trực tiếp (GitHub Releases):** Tải `EditorLo-v3.4.0-Android.apk`, `EditorLo-v3.4.0-iOS-Unsigned.ipa`, và `Editor_Lo_v3.4_Mobile_Offline.html` ngay tại trang Releases.
