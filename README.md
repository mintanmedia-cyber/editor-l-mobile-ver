# Editor Lỏ v3.3 Mobile: 2-Pass AI Director, 360p Video Proxy, Multi-Track Media3 1080p & Native HEVC Speech Audio

[English](#english) | [Tiếng Việt](#tiếng-việt)

---

## English

### Core Editorial & Engine Upgrades in Mobile v3.3 (Phase 1 + Phase 2)
1. **True Multi-Track A-Roll + B-Roll Media3 1080p Exporter (`native-android/EditorLoNativePlugin.java`):**
   - Fixes B-Roll voice dropouts: when B-Roll visual overlays play over A-Roll speech, AndroidX Media3 now renders **Sequence 0 (Video + GPU Color + GPU Zoom + Dynamic Multi-Cue Subtitles)** independently alongside **Sequence 1 (Continuous A-Roll Speech Audio)** and **Sequence 2 (Auto-Ducked BGM + Peak-Aligned SFX)**.
   - Dynamic multi-cue subtitles: long talking scenes keep **all** timed subtitle cues instead of freezing only the first sentence, synced across Live Preview, Web Exporter, and Android Media3 Hardware Export.
   - Offline Auto-Edit also overlays B-Roll visually on top of A-Roll audio instead of interrupting speech.
2. **Native Hardware Audio Decode & Multi-Sheet Contact Sheets (HEVC / HDR / 4K Safe):**
   - Decodes phone clips directly via Android `MediaExtractor` + `MediaCodec` into native Adaptive VAD (`speechMap`) and `12kHz mono WAV` speech audio, preventing WebView `AudioContext` silent failures on HEVC 10-bit / Dolby Vision HDR / large 4K clips.
   - Expands Contact Sheets from 16 tiles to **up to 3 sheets (36 tiles, 4 frames/clip)** so Gemini clearly sees action progression across every clip.
3. **2-Pass AI Director + Real 360p Video Proxy + Visual Judge V2 & QC Gate:**
   - **Pass 1 (Source Logger):** Fast Gemini Flash pass extracts exact Vietnamese `transcript` timestamps and per-clip `shot_log` (`shot_type`, `subject`, `energy`, `best_in_ms`, `best_out_ms`).
   - **Pass 2 (Master Director + 360p Video Proxy):** On Android APK, Media3 builds a compact labeled `360p H.264` proxy video and streams it to the Gemini File API so AI watches **real motion and speech** (with automatic fallback to Multi-Sheet Contact Sheets + 12kHz WAV on Web/iOS or large files, and automatic cleanup after editing).
   - **Visual & Context-Aware Judge V2 + Deterministic QC Gate:** Judge V2 inspects the blueprint together with the Pass 1 transcript/shot log and Contact Sheet, followed by deterministic QC clamping clip durations, removing `<0.45s` glitches, and deduplicating consecutive B-Roll windows.
   - **Visual AI Agent Chat:** Follow-up chat edits now attach the Contact Sheets and Pass 1 source log while preserving A-Roll voice underneath B-Roll overlays.

### Live PWA & Downloads
- **Live Web App (PWA Auto-Update):** https://mintanmedia-cyber.github.io/editor-l-mobile-ver/
- **Direct Downloads (GitHub Releases):** Download `EditorLo-v3.3.1-Android.apk`, `EditorLo-v3.3.1-iOS-Unsigned.ipa`, and `Editor_Lo_v3.3.1_Mobile_Offline.html` directly from the GitHub Releases page (v3.3.1 also fixes in-app GitHub OTA version checking on Android APK with 1-tap APK download).

---

## Tiếng Việt

### Nâng cấp cốt lõi về chất lượng dựng phim trên Mobile v3.3 (Chặng 1 + Chặng 2)
1. **Lõi xuất đa kênh AndroidX Media3 Multi-Track 1080p (`native-android/EditorLoNativePlugin.java`):**
   - Khắc phục triệt để lỗi mất tiếng người nói khi chèn cảnh phụ B-Roll: khi B-Roll phủ lên trên A-Roll, Media3 tách riêng **Track 0 (Hình ảnh + Màu GPU + Zoom GPU + Phụ đề đa câu động)** chạy song song với **Track 1 (Tiếng A-Roll liên tục không đứt quãng)** và **Track 2 (Nhạc nền Auto-Duck + SFX canh đỉnh)**.
   - Phụ đề động nhiều câu trong cùng 1 cảnh: giữ đủ toàn bộ các câu thoại theo đúng thời điểm thay vì chỉ bám 1 câu đầu, đồng bộ cả Xem trước, Xuất Web và Xuất phần cứng Media3.
   - Bộ dựng Offline cũng tự phủ hình B-Roll lên trên tiếng A-Roll thay vì cắt ngang lời nói.
2. **Giải mã âm thoại phần cứng (HEVC / HDR / 4K) & Contact Sheet đa tờ:**
   - Giải mã trực tiếp âm thanh bằng `MediaExtractor` + `MediaCodec` của Android để chạy VAD cắt im lặng và nén `12kHz WAV` chuẩn xác ngay cả với clip 4K, HEVC 10-bit hay Dolby Vision HDR (vốn hay bị WebView bỏ qua).
   - Mở rộng Contact Sheet từ 16 ô lên **tối đa 3 tờ (36 ô, 4 khung hình/clip)** giúp Gemini nhìn rõ diễn biến hành động của từng clip.
3. **Đạo diễn AI 2 vòng + Video Proxy 360p thật + Judge V2 có mắt & QC Gate:**
   - **Vòng 1 (Source Logger):** Gemini Flash chạy nhanh để lập bảng `transcript` lời thoại kèm mốc giây và `shot_log` từng clip (góc máy, chủ thể, nhịp năng lượng, đoạn đẹp nhất).
   - **Vòng 2 (Master Director + Video Proxy 360p):** Trên bản APK Android, Media3 tự nén video proxy `360p H.264` có gắn nhãn số thứ tự từng clip rồi nạp thẳng lên Gemini File API giúp AI **xem chuyển động thật và nghe tiếng thật** (tự động chuyển sang Contact Sheet đa tờ + WAV 12kHz trên Web/iOS hoặc khi file lớn, và tự xóa file tạm sau khi dựng xong).
   - **Judge V2 có ngữ cảnh + Bộ lọc lỗi kỹ thuật QC Gate:** Vòng soi chéo Judge V2 được cấp cả `shot_log` + Contact Sheet để bắt lỗi chèn B-Roll sai ngữ cảnh, tiếp theo QC Gate tự kẹp mốc cắt an toàn, loại cảnh chớp `<0.45s` và bỏ trùng B-Roll liên tiếp.
   - **Chat AI Agent nhìn được hình & nhớ thoại:** Khi ra lệnh sửa timeline bằng chat, AI được gửi kèm Contact Sheet + Source Log và giữ nguyên giọng A-Roll dưới lớp phủ B-Roll.
4. **Sửa lỗi kiểm tra cập nhật OTA trên APK Android (v3.3.1):**
   - Kiểm tra trực tiếp phiên bản mới nhất trên GitHub thay vì đọc file `version.json` cục bộ trong gói APK, tự hiển thị thanh thông báo kèm nút **Tải APK mới** 1 chạm.

### Dùng trực tiếp & Tải cài đặt
- **Web App (PWA tự cập nhật trong 2 giây):** https://mintanmedia-cyber.github.io/editor-l-mobile-ver/
- **Tải trực tiếp (GitHub Releases):** Tải `EditorLo-v3.3.1-Android.apk`, `EditorLo-v3.3.1-iOS-Unsigned.ipa`, và `Editor_Lo_v3.3.1_Mobile_Offline.html` ngay tại trang Releases.
