# Editor Lỏ v3.0 Mobile: Zero-Flicker Video Export & Autonomous AI Agent (PWA, Android APK & iOS IPA)

[English](#english) | [Tiếng Việt](#tiếng-việt)

---

## English

### Major Upgrades in v3.0 Mobile
1. **Zero-Flicker Video Export Fix (`www/mobile-exporter.js` v3.0):**
   - **Separated Video & Audio Pipelines:** All `<video>` elements in the pool (up to 6 clips placed inside the viewport so Android Chromium never throttles decoding) run with `muted = true`, eliminating Android WebView / iOS Safari autoplay blocks (`vid.play()`) that previously caused frozen still frames.
   - **Pre-Decoded Web Audio Master Mix:** Decodes each clip's `AudioBuffer` ahead of time (keeping A-Roll speech intact while B-Roll overlays play on top), stitches with millisecond precision, applies 30ms fades, `-14 LUFS` voice cleanup, BGM, peak-aligned SFX, and a master soft limiter.
   - **Pause/Resume MediaRecorder on Cut + Anti-Flicker Frame Buffer (`lastGoodCanvas`):** Pauses recording while seeking the next clip and resumes only after the real decoded frame is ready (0% black flashes, 0% frozen cuts), plus smooth Ken Burns motion and `0.22s` crossfades.
   - **Fixed B-Roll Overlay Parsing (`parseDirectorPlanJson`):** No longer drops `track: "b_roll"` segments from Antigravity/Gemini JSON; automatically separates A-Roll and overlays B-Roll while keeping A-Roll dialogue underneath.
   - **Smooth Mobile Preview (`syncVideoSourceAndDraw`):** Eliminates stuttering during clip transitions on mobile playback.
2. **Autonomous AI Agent Upgrade (`www/ai-agent-engine.js` + Tab `3. AI Director`):**
   - **Restored & Upgraded 3-Frame/Clip Contact Sheet:** Lets Gemini Vision inspect real motion inside every clip.
   - **4-Step Autonomous AI Agent with Live Progress Panel:** *(1) Smooth VAD & B-Roll scan + 3-frame Contact Sheet -> (2) AI Director script & B-Roll plan -> (3) Judge cross-check & Tidy up + QC -> (4) Load timeline ready to export*.
   - **AI Agent Timeline Chat:** Give free-form commands (e.g., shorten to 15s, delete clip 2, swap clip 1 and 3, punchier captions, faster pacing). Uses Gemini API directly when configured, or falls back to a smart local timeline editor without an API key.
   - **1-Click Undo (`Undo`):** Stores up to 8 history checkpoints before every AI Agent edit.

### Live PWA & Downloads
- **Live Web App (PWA Auto-Update):** https://mintanmedia-cyber.github.io/editor-l-mobile-ver/
- **Direct Downloads (Releases):** Download `EditorLo-v3.0.0-Android.apk`, `EditorLo-v3.0.0-iOS-Unsigned.ipa`, and `Editor_Lo_v3.0_Mobile_Offline.html` directly from the GitHub Releases page.

---

## Tiếng Việt

### Nâng cấp lớn ở v3.0 Mobile
1. **Fix triệt để lỗi xuất video bị "chớp chớp giật giật, ảnh tĩnh chạy qua lại" (`www/mobile-exporter.js` v3.0):**
   - **Tách riêng luồng Video & Audio:** Toàn bộ `<video>` trong pool (tối đa 6 clip đặt sẵn trong viewport để Android Chromium không throttle giải mã) chạy ở chế độ `muted = true` -> **không bao giờ bị Android WebView / iOS Safari chặn autoplay (`vid.play()`) gây đứng hình thành ảnh tĩnh**.
   - **Âm thanh giải mã trước bằng Web Audio Master Mix:** Giải mã trước AudioBuffer từng clip (kể cả giữ nguyên tiếng A-Roll khi đang phủ hình B-Roll), ghép chính xác từng mili-giây với fade 30ms, lọc giọng `-14 LUFS`, nhạc nền BGM, SFX canh đỉnh Peak và master limiter.
   - **Pause/Resume MediaRecorder khi chuyển cảnh + Đệm khung chống chớp đen (`lastGoodCanvas`):** Tạm dừng ghi khi đang seek clip kế tiếp, chờ đúng khung hình thật đã giải mã xong mới ghi tiếp -> **0% chớp đen, 0% đứng hình lúc cắt**, thêm zoom mượt (Ken Burns) và chuyển cảnh crossfade `0.22s`.
   - **Sửa nhận B-Roll overlay từ JSON (`parseDirectorPlanJson`):** Không còn bỏ rơi các đoạn `track: "b_roll"` trong JSON từ Antigravity/Gemini; tự tách A-Roll và phủ B-Roll lên trên mà vẫn giữ nguyên lời thoại A-Roll bên dưới.
   - **Sửa lỗi khựng xem trước (`syncVideoSourceAndDraw`):** Chuyển clip mượt khi bấm Phát xem trước trên điện thoại.
2. **Nâng cấp AI Agent Tự Chủ (`www/ai-agent-engine.js` + Tab `3. Đạo diễn AI`):**
   - **Khôi phục & nâng cấp Contact Sheet 3 khung/clip** để Gemini Vision nhìn rõ chuyển động thật trong từng video.
   - **AI Agent tự chủ 4 bước có bảng theo dõi trực tiếp:** *(1) Quét VAD & B-Roll mượt + Contact Sheet 3 khung -> (2) AI Đạo diễn lập kịch bản & phối B-Roll -> (3) Soi chéo Judge & Dọn gọn (Tidy up + QC) -> (4) Nạp Timeline sẵn sàng xuất*.
   - **Chat AI Agent sửa trực tiếp Timeline:** Ra lệnh tự do bằng tiếng Việt (*"rút gọn còn 15 giây"*, *"xóa cảnh 2"*, *"đảo cảnh 1 và 3"*, *"viết lại phụ đề bắt mắt hơn"*, *"nhịp nhanh hơn"*). Có Gemini API Key sẽ sửa trực tiếp bằng AI; không có key vẫn chạy được bộ sửa cục bộ thông minh.
   - **Nút Hoàn tác 1 chạm** lưu tối đa 8 mốc lịch sử trước mỗi lần AI Agent chỉnh sửa.

### Dùng trực tiếp & Tải cài đặt
- **Web App (PWA tự cập nhật trong 2 giây):** https://mintanmedia-cyber.github.io/editor-l-mobile-ver/
- **Tải trực tiếp (GitHub Releases):** Tải `EditorLo-v3.0.0-Android.apk`, `EditorLo-v3.0.0-iOS-Unsigned.ipa`, và `Editor_Lo_v3.0_Mobile_Offline.html` ngay tại trang Releases.
