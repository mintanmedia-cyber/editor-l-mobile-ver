# Editor Lỏ v2.3 Mobile (Android APK • iOS IPA • Offline HTML)

## Điểm mới ở v2.3 (Áp dụng chung cho MỌI chế độ: Review, Vlog, Recap, Ẩm thực, Salon, Tự do)
1. **Bộ lọc B-Roll chống giật/mờ — ưu tiên đoạn mượt nét phía sau (`www/broll-analyzer.js`)**: tự quét toàn bộ thời lượng từng clip B-Roll, đánh dấu vùng giật/rung mạnh/mờ (`AVOID_FAIL`), chấm điểm theo **khung thời gian liên tục** thay vì 1 khung hình lẻ, và tự động chọn đoạn mượt hoàn hảo nhất (ưu tiên đoạn quay mượt phía sau nếu đoạn đầu bị giật/fail).
2. **Mọi tính năng đều áp dụng đồng nhất cho TẤT CẢ tình huống**: mặc định Bộ Chủ Đề là `Tự động` (không khóa cứng Salon); chống chìm chữ (Hộp nền mờ / Viền đen dày), bộ 12+ Font CapCut, tùy chọn SFX (Tự động / Tự nhập / Không chèn), Video tham khảo (YouTube / File mẫu), phụ đề 9:16 & 16:9, và xuất trực tiếp gửi CapCut điện thoại đều hoạt động cho mọi thể loại video.
3. **Sửa lỗi đóng gói file CI/CD**: đã kiểm tra đầy đủ workflow GitHub Actions (`.github/workflows/build-mobile.yml`) và `scripts/build_ios.sh` không bị rỗng để build xanh cả Android `.apk` và iOS `.ipa`.
