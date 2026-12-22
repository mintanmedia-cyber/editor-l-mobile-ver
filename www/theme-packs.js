(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  const REVIEW_ROLES = {
    hook_title: { label: 'Tiêu đề mở đầu (Hook)', font: 'iCiel Panton Black', color: '#FFFFFF', accent: '#38BDF8', size: 11.5, y: 0.15, anim: 'zoom_pop', sfx: 'whoosh', bgPill: false },
    chapter_title: { label: 'Tiêu đề Bước / Phần', font: 'Oswald-Bold', color: '#F8FAFC', accent: '#38BDF8', size: 10.5, y: 0.0, anim: 'slide_up', sfx: 'swish', bgPill: false },
    popup_callout: { label: 'Chữ nhấn nổi bật', font: 'iCiel Panton Black', color: '#FDE047', accent: '#38BDF8', size: 9.5, y: -0.25, anim: 'bounce_in', sfx: 'pop', bgPill: false },
    spec_callout: { label: 'Tên dịch vụ / Thông số', font: 'Oswald-SemiBold', color: '#E2E8F0', accent: '#38BDF8', size: 8.8, y: -0.35, anim: 'wipe_lr', sfx: 'cutlin', bgPill: false },
    stat_metric: { label: 'Con số nổi bật', font: 'Oswald-Bold', color: '#38BDF8', accent: '#FFFFFF', size: 12.0, y: 0.08, anim: 'mini_zoom', sfx: 'ding', bgPill: false },
    pro_point: { label: 'Hiệu quả / Ưu điểm', font: 'iCiel Panton Black', color: '#34D399', accent: '#10B981', size: 9.2, y: -0.30, anim: 'bounce_in', sfx: 'ding', bgPill: false },
    con_warning: { label: 'Lưu ý / Nhược điểm', font: 'iCiel Panton Black', color: '#FB7185', accent: '#F43F5E', size: 9.2, y: -0.30, anim: 'slam_in', sfx: 'wrong_soft', bgPill: false },
    compare_label: { label: 'So sánh (Trước / Sau)', font: 'Oswald-Bold', color: '#FBBF24', accent: '#FFFFFF', size: 9.2, y: 0.54, anim: 'showing_right', sfx: 'swish', bgPill: false },
    quote_highlight: { label: 'Lời khuyên / Chốt ý', font: 'iCiel Panton Black Italic', color: '#FFFFFF', accent: '#FBBF24', size: 9.2, y: -0.20, anim: 'fade_smooth', sfx: 'ui_hint', bgPill: false },
    price_highlight: { label: 'Giá bán / Combo', font: 'Oswald-Bold', color: '#FBBF24', accent: '#F59E0B', size: 12.5, y: 0.05, anim: 'zoom_pop', sfx: 'ding', bgPill: false },
    lower_third: { label: 'Chú thích góc dưới', font: 'iCiel Panton Light', color: '#E2E8F0', accent: '#38BDF8', size: 7.2, y: -0.68, anim: 'fade_smooth', sfx: 'none', bgPill: false },
    emphasis_caption: { label: 'Phụ đề chính', font: 'iCiel Panton Black', color: '#FFFFFF', accent: '#FDE047', size: 8.5, y: -0.58, anim: 'popup', sfx: 'none', bgPill: false },
    cta_badge: { label: 'Kêu gọi Đặt lịch / CTA', font: 'iCiel Panton Black', color: '#38BDF8', accent: '#FFFFFF', size: 9.8, y: -0.42, anim: 'bounce_in', sfx: 'pop', bgPill: false }
  };

  const SALON_ROLES = {
    ...REVIEW_ROLES,
    hook_title: { label: 'Mở đầu Tình trạng tóc/da', font: 'iCiel Panton Black', color: '#FFFDF9', accent: '#FDE68A', size: 11.2, y: 0.50, anim: 'fade_smooth', sfx: 'swish', bgPill: false },
    chapter_title: { label: 'Bước quy trình (Bước 1, 2...)', font: 'Oswald-Bold', color: '#FDE68A', accent: '#FFFFFF', size: 10.6, y: 0.55, anim: 'slide_up', sfx: 'ding', bgPill: false },
    compare_label: { label: 'Nhãn TRƯỚC / SAU', font: 'Oswald-Bold', color: '#FDE68A', accent: '#FFFFFF', size: 10.5, y: 0.60, anim: 'fade_smooth', sfx: 'swish', bgPill: false },
    spec_callout: { label: 'Tên kiểu tóc / Dịch vụ', font: 'Oswald-SemiBold', color: '#FFFDF9', accent: '#FDE68A', size: 9.0, y: -0.42, anim: 'wipe_lr', sfx: 'ui_hint', bgPill: false },
    pro_point: { label: 'Hiệu quả sau làm', font: 'iCiel Panton Black', color: '#A7F3D0', accent: '#34D399', size: 9.2, y: -0.38, anim: 'bounce_in', sfx: 'ding', bgPill: false },
    con_warning: { label: 'Lưu ý chăm sóc cho khách', font: 'iCiel Panton Black', color: '#FBCFE8', accent: '#F472B6', size: 9.2, y: -0.38, anim: 'fade_smooth', sfx: 'ui_hint', bgPill: false },
    cta_badge: { label: 'Đặt lịch / Tư vấn', font: 'iCiel Panton Black', color: '#F9A8D4', accent: '#FFFDF9', size: 9.8, y: -0.44, anim: 'bounce_in', sfx: 'pop', bgPill: false }
  };

  const THEME_PACKS = [
    {
      id: 'salon',
      name: 'Làm đẹp & Salon (Tóc / Nail / Spa)',
      shortName: 'Salon',
      subtitle: 'Quay tại tiệm làm đẹp · Chữ thanh lịch dễ hiểu cho khách (Trước/Sau, Từng bước, Chăm sóc, Đặt lịch), màu da & tóc trong trẻo',
      defaultLut: 'salon_glow',
      bgmStyle: 'vlog',
      transitions: ['dissolve', 'fade'],
      pacing: { maxSegSec: 5.0, minSegSec: 1.6, zoomAlt: 1.04, brollEvery: 2, cutSfx: 'swish', hookPrefix: 'TRƯỚC & SAU', ctaText: 'INBOX ĐẶT LỊCH TƯ VẤN NGAY' },
      keywords: ['salon', 'tóc', 'cắt tóc', 'uốn', 'nhuộm', 'duỗi', 'tẩy', 'layer', 'balayage', 'highlight', 'phục hồi', 'keratin', 'gội đầu', 'dưỡng sinh', 'hấp dầu', 'nail', 'móng', 'mi', 'nối mi', 'spa', 'da', 'làm đẹp', 'trước sau', 'before', 'after', 'đặt lịch', 'kiểu tóc', 'sóng lơi', 'khách', 'tiệm'],
      roles: SALON_ROLES
    },
    {
      id: 'review',
      name: 'Review Công nghệ & Sản phẩm',
      shortName: 'Review',
      subtitle: '13 kiểu chữ sạch (iCiel Panton & Oswald), ít đóng khung, âm Pop/Ding dịu tai · Nhịp cắt gọn gàng',
      defaultLut: 'tech_crisp',
      bgmStyle: 'tech',
      transitions: ['fade', 'zoom_in', 'slide_left'],
      pacing: { maxSegSec: 5.5, minSegSec: 1.4, zoomAlt: 1.06, brollEvery: 3, cutSfx: 'swish', hookPrefix: 'TRÊN TAY & ĐÁNH GIÁ', ctaText: 'CẢM ƠN ĐÃ XEM • ĐĂNG KÝ KÊNH' },
      keywords: ['review', 'đánh giá', 'trên tay', 'mở hộp', 'unbox', 'so sánh', 'pin', 'camera', 'chip', 'giá', 'ưu điểm', 'nhược điểm', 'thông số', 'test', 'loa', 'tai nghe', 'màn hình', 'điện thoại', 'laptop'],
      roles: REVIEW_ROLES
    },
    {
      id: 'vlog',
      name: 'Vlog Đời thường & Du lịch',
      shortName: 'Vlog',
      subtitle: 'Chữ thoáng nhẹ nhàng, tông màu ấm tự nhiên, nhịp cắt mượt giữ cảm xúc',
      defaultLut: 'bright_vlog',
      bgmStyle: 'vlog',
      transitions: ['fade', 'dissolve'],
      pacing: { maxSegSec: 7.0, minSegSec: 2.0, zoomAlt: 1.03, brollEvery: 2, cutSfx: 'swish', hookPrefix: 'VLOG HÔM NAY', ctaText: 'HẸN GẶP LẠI Ở VLOG SAU' },
      keywords: ['vlog', 'du lịch', 'đi chơi', 'hôm nay', 'sáng nay', 'cuối tuần', 'hành trình', 'khám phá', 'cà phê', 'dạo phố'],
      roles: {
        ...REVIEW_ROLES,
        hook_title: { label: 'Tiêu đề Vlog', font: 'iCiel Panton Black', color: '#FFFBEB', accent: '#FBBF24', size: 11.0, y: 0.12, anim: 'fade_smooth', sfx: 'swish', bgPill: false },
        emphasis_caption: { label: 'Phụ đề Vlog', font: 'iCiel Panton Black', color: '#FFFFFF', accent: '#FDE68A', size: 8.2, y: -0.58, anim: 'fade_smooth', sfx: 'none', bgPill: false }
      }
    },
    {
      id: 'recap',
      name: 'Recap Sự kiện & Highlight',
      shortName: 'Recap',
      subtitle: 'Nhịp nhanh dứt khoát (1.8–3.2s), chữ Oswald Bold cỡ lớn, hiệu ứng chuyển cảnh mạnh',
      defaultLut: 'cinematic_teal',
      bgmStyle: 'viral',
      transitions: ['zoom_in', 'slide_left', 'fade'],
      pacing: { maxSegSec: 3.2, minSegSec: 1.2, zoomAlt: 1.09, brollEvery: 2, cutSfx: 'whoosh', hookPrefix: 'HIGHLIGHT RECAP', ctaText: 'HẸN GẶP LẠI SỰ KIỆN SAU' },
      keywords: ['recap', 'sự kiện', 'event', 'ra mắt', 'launch', 'khai trương', 'highlight', 'tổng kết', 'cưới', 'lễ', 'show'],
      roles: {
        ...REVIEW_ROLES,
        hook_title: { label: 'Tiêu đề Recap', font: 'Oswald-Bold', color: '#FFFFFF', accent: '#F59E0B', size: 13.0, y: 0.08, anim: 'slam_in', sfx: 'hit', bgPill: false },
        chapter_title: { label: 'Mốc Sự Kiện', font: 'Oswald-Bold', color: '#FBBF24', accent: '#FFFFFF', size: 11.2, y: 0.0, anim: 'zoom_pop', sfx: 'riser', bgPill: false }
      }
    },
    {
      id: 'am_thuc',
      name: 'Ẩm thực & Silent ASMR',
      shortName: 'Ẩm thực',
      subtitle: 'Tông ấm kích thích vị giác, giữ âm thanh tự nhiên, chữ tinh tế không che món ăn',
      defaultLut: 'kodak_warm',
      bgmStyle: 'cinematic',
      transitions: ['dissolve', 'fade'],
      pacing: { maxSegSec: 6.0, minSegSec: 2.2, zoomAlt: 1.02, brollEvery: 2, cutSfx: 'none', hookPrefix: 'HƯƠNG VỊ HÔM NAY', ctaText: 'CHÚC NGON MIỆNG' },
      keywords: ['ăn', 'món', 'ngon', 'quán', 'bếp', 'nấu', 'vị', 'bánh', 'phở', 'trà', 'cà phê', 'asmr', 'nướng', 'lẩu', 'ẩm thực'],
      roles: {
        ...REVIEW_ROLES,
        hook_title: { label: 'Tên Món Ăn', font: 'iCiel Panton Black', color: '#FEF3C7', accent: '#F59E0B', size: 11.0, y: 0.25, anim: 'fade_smooth', sfx: 'none', bgPill: false },
        emphasis_caption: { label: 'Cảm nhận hương vị', font: 'iCiel Panton Black Italic', color: '#FFFBEB', accent: '#FBBF24', size: 8.2, y: -0.62, anim: 'fade_smooth', sfx: 'none', bgPill: false }
      }
    },
    {
      id: 'none',
      name: 'Không dùng Bộ Chủ Đề (Tự do)',
      shortName: 'Tự do',
      subtitle: 'Chỉ cắt gọn theo kịch bản hoặc khoảng lặng, không ép kiểu chữ hay màu cố định',
      defaultLut: 'none',
      bgmStyle: 'tech',
      transitions: ['none'],
      pacing: { maxSegSec: 12.0, minSegSec: 0.8, zoomAlt: 1.0, brollEvery: 0, cutSfx: 'none', hookPrefix: '', ctaText: '' },
      keywords: [],
      roles: REVIEW_ROLES
    }
  ];

  function getPack(id) { return THEME_PACKS.find((p) => p.id === id) || THEME_PACKS[0]; }

  function autoMatchPack(scriptText) {
    const low = String(scriptText || '').toLowerCase();
    if (!low.trim()) return THEME_PACKS[0];
    let best = THEME_PACKS[0], bestScore = -1;
    for (const p of THEME_PACKS) {
      if (p.id === 'none') continue;
      let score = 0;
      for (const kw of p.keywords) if (low.includes(kw)) score += 1;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    return best;
  }

  function classifyTextRole(text, idx, total) {
    const t = String(text || '').trim();
    const low = t.toLowerCase();
    if (!t) return 'emphasis_caption';
    if (idx === 0) return 'hook_title';
    if (idx === total - 1 && /(đặt lịch|inbox|nhắn tin|tư vấn|đăng ký|subscribe|follow|bình luận|link|mua ngay|ghé tiệm)/.test(low)) return 'cta_badge';
    if (/(\d+[\.,]?\d*\s*(triệu|nghìn|ngàn|k|đ|vnđ|usd|\$|rm|myr)|combo|ưu đãi|giảm giá)/.test(low)) return 'price_highlight';
    if (/(trước khi|sau khi|before|after|so sánh|hơn hẳn|so với|vs\.?)/.test(low)) return 'compare_label';
    if (/(lưu ý|kiêng|tránh|nhược điểm|điểm trừ|khô xơ|hư tổn|gãy rụng|không nên|cảnh báo|tiếc là)/.test(low)) return 'con_warning';
    if (/(bóng mượt|mềm mượt|giữ nếp|bền màu|tự nhiên|ưu điểm|điểm cộng|rất ngon|cực tốt|xứng đáng|sắc nét)/.test(low)) return 'pro_point';
    if (/(\d+\s*(tháng|tuần|ngày|phút|giờ|mah|hz|gb|tb|mp|w|fps|%|mm|cm))/.test(low)) return 'stat_metric';
    if (/^(bước|phần|chương|mục|\d+\.|top\s*\d+)/i.test(t) || (t.length <= 24 && idx % 5 === 0)) return 'chapter_title';
    if (/(uốn|nhuộm|duỗi|layer|balayage|keratin|phục hồi|gội|nail|mi|spa|thông số|cấu hình|chip|ống kính)/.test(low)) return 'spec_callout';
    if (t.length <= 28 && /[!?.]$/.test(t)) return 'popup_callout';
    return 'emphasis_caption';
  }

  
  const FONT_CATALOG = [
    { id: 'auto', label: 'Font: Tự động đa dạng (Theo chủ đề)', css: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', capcutName: 'iCiel Panton Black' },
    { id: 'iCiel Panton Black', label: 'iCiel Panton Black (Tròn hiện đại)', css: '"Montserrat", "Segoe UI", -apple-system, sans-serif', capcutName: 'iCiel Panton Black' },
    { id: 'Oswald-Bold', label: 'Oswald Bold (Cao gọn, tiêu đề)', css: '"Oswald", "Arial Narrow", Impact, sans-serif', capcutName: 'Oswald-Bold' },
    { id: 'Montserrat-Bold', label: 'Montserrat Bold (Sang trọng Salon/Review)', css: '"Montserrat", "Helvetica Neue", Arial, sans-serif', capcutName: 'Montserrat-Bold' },
    { id: 'Be Vietnam Pro', label: 'Be Vietnam Pro (Chuẩn tiếng Việt)', css: '"Be Vietnam Pro", "Segoe UI", Roboto, sans-serif', capcutName: 'Be Vietnam Pro' },
    { id: 'Quicksand-Bold', label: 'Quicksand Bold (Mềm mại Làm đẹp/Vlog)', css: '"Quicksand", "Trebuchet MS", sans-serif', capcutName: 'Quicksand-Bold' },
    { id: 'Playfair Display', label: 'Playfair Display (Có chân thanh lịch Salon)', css: '"Playfair Display", Georgia, "Times New Roman", serif', capcutName: 'Playfair Display' },
    { id: 'Anton', label: 'Anton (Đậm dày mạnh mẽ Hook/Recap)', css: '"Anton", Impact, "Arial Black", sans-serif', capcutName: 'Anton' },
    { id: 'Barlow Condensed', label: 'Barlow Condensed (Gọn sắc nét)', css: '"Barlow Condensed", "Arial Narrow", sans-serif', capcutName: 'Barlow Condensed' },
    { id: 'Roboto-Bold', label: 'Roboto Bold (Sạch dễ đọc)', css: 'Roboto, "Helvetica Neue", Arial, sans-serif', capcutName: 'Roboto-Bold' },
    { id: 'Inter-Bold', label: 'Inter Bold (Tối giản Apple)', css: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif', capcutName: 'Inter-Bold' },
    { id: 'SVN-Gilroy', label: 'SVN-Gilroy (Việt hóa CapCut)', css: '"Gilroy", "Avenir Next", "Segoe UI", sans-serif', capcutName: 'SVN-Gilroy' }
  ];

  function getFontSpec(id) {
    return FONT_CATALOG.find((f) => f.id === id) || FONT_CATALOG[0];
  }

  EditorLo.ThemePacks = { THEME_PACKS, REVIEW_ROLES, SALON_ROLES, FONT_CATALOG, getFontSpec, getPack, autoMatchPack, classifyTextRole };
})(window);
