(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  function parseQuickCommand(rawText) {
    const s = String(rawText || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!s) return { ok: false, error: 'Chưa nhập câu lệnh.' };
    const changes = {}, actions = [], notes = [];

    if (/salon|làm đẹp|lam dep|tóc|toc|spa|nail/.test(s)) { changes.themePackId = 'salon'; notes.push('Chế độ: Salon'); }
    else if (/ẩm thực|am thuc|đồ ăn|food|asmr/.test(s)) { changes.themePackId = 'food_silent'; notes.push('Chế độ: Ẩm thực'); }
    else if (/recap|sự kiện|su kien|cưới|event/.test(s) && !/tách|tach/.test(s)) { changes.themePackId = 'recap'; notes.push('Chế độ: Recap'); }
    else if (/vlog|đời sống|nhật ký/.test(s)) { changes.themePackId = 'vlog'; notes.push('Chế độ: Vlog'); }
    else if (/review|đánh giá|công nghệ/.test(s)) { changes.themePackId = 'review'; notes.push('Chế độ: Review'); }

    if (/9:16|9x16|dọc|doc|tiktok|reels|shorts/.test(s)) { changes.aspect = '9:16'; notes.push('Khung: 9:16'); }
    else if (/16:9|16x9|ngang|clip dài|video dài/.test(s)) { changes.aspect = '16:9'; notes.push('Khung: 16:9'); }
    else if (/1:1|vuông|vuong/.test(s)) { changes.aspect = '1:1'; notes.push('Khung: 1:1'); }

    if (/tắt sfx|tat sfx|không sfx|bỏ sfx|no sfx/.test(s)) { changes.sfxMode = 'off'; notes.push('SFX: Tắt'); }
    else if (/bật sfx|bat sfx|auto sfx/.test(s)) { changes.sfxMode = 'auto'; notes.push('SFX: Tự động'); }

    if (/tắt lọc|tắt -14|không lọc/.test(s)) { changes.voiceClean = false; notes.push('Lọc -14 LUFS: Tắt'); }
    else if (/-14|14 lufs|lufs|lọc ồn|loc on|lọc giọng|sạch giọng/.test(s)) { changes.voiceClean = true; notes.push('Lọc -14 LUFS: Bật'); }

    if (/bật judge|soi chéo|vòng 2|2 vòng/.test(s)) { changes.judge2Pass = true; notes.push('Soi chéo Judge: Bật'); }
    else if (/tắt judge|1 vòng/.test(s)) { changes.judge2Pass = false; notes.push('Soi chéo Judge: Tắt'); }

    if (/không kịch bản|tự do|no script/.test(s)) { changes.noScriptMode = true; notes.push('Tự do'); }
    else if (/có kịch bản|theo kịch bản/.test(s)) { changes.noScriptMode = false; notes.push('Theo kịch bản'); }

    if (/chạy chuỗi|chay chuoi|auto chain|trọn gói|chạy hết/.test(s)) { actions.push('auto_chain'); notes.push('Chạy chuỗi 1 chạm'); }
    else {
      if (/dọn gọn|don gon|tidy|bỏ trùng|lọc trùng/.test(s)) { actions.push('tidy'); notes.push('Dọn gọn Timeline'); }
      if (/tách highlight|tách 9:16|cắt dọc/.test(s)) { actions.push('highlights'); notes.push('Tách 9:16'); }
      if (/gói youtube|chapters|tiêu đề youtube/.test(s)) { actions.push('youtube'); notes.push('Gói YouTube'); }
      if (/xuất xml|davinci|premiere/.test(s)) { actions.push('xml'); notes.push('Xuất XML'); }
      if (/dựng|chạy ai|tự động|bắt đầu/.test(s)) { actions.push('run_auto'); notes.push('Dựng tự động'); }
    }

    if (!Object.keys(changes).length && !actions.length) {
      return { ok: false, error: "Chưa hiểu lệnh. Thử: 'dựng salon 9:16 tắt sfx bật -14 lufs' hoặc 'chạy chuỗi trọn gói'." };
    }
    return { ok: true, changes, actions, summary: notes.join(' · ') };
  }

  function resizeImageFileToDataUrl(file, maxDim = 800, quality = 0.78) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve({ name: file.name, dataUrl: c.toDataURL('image/jpeg', quality) });
        } catch (e) { reject(e); }
        finally { URL.revokeObjectURL(url); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được ảnh tham chiếu.')); };
      img.src = url;
    });
  }

  function formatRefRolesBlock(refRoles) {
    if (!refRoles) return '';
    const lines = [];
    if (refRoles.colorImage && refRoles.colorImage.name) {
      lines.push(`- Image Ref 1 (TÔNG MÀU & ÁNH SÁNG MẪU: ${refRoles.colorImage.name}): học bảng màu & độ tương phản, không sao chép vật thể.`);
    }
    if (refRoles.subjectImage && refRoles.subjectImage.name) {
      lines.push(`- Image Ref 2 (CHỦ THỂ & BỐ CỤC MẪU: ${refRoles.subjectImage.name}): ưu tiên góc máy & bố cục tương đồng.`);
    }
    if (!lines.length) return '';
    return `TÀI LIỆU THAM CHIẾU GẮN VAI TRÒ:\n${lines.join('\n')}\n`;
  }

  function formatBrollSelectionBlock(mediaList) {
    const pinned = (mediaList || []).filter((m) => m.pinned).map((m) => m.name);
    const excluded = (mediaList || []).filter((m) => m.excluded).map((m) => m.name);
    const lines = [];
    if (pinned.length) lines.push(`- ƯU TIÊN DÙNG CÁC CẢNH ĐÃ GHIM (TOP PICK): ${pinned.join(', ')}`);
    if (excluded.length) lines.push(`- TUYỆT ĐỐI BỎ QUA (KHÔNG DÙNG): ${excluded.join(', ')}`);
    if (!lines.length) return '';
    return `LỰA CHỌN B-ROLL THỦ CÔNG:\n${lines.join('\n')}\n`;
  }

  function tidyMobileScenes(state) {
    const scenes = (state.scenes || []).slice();
    if (!scenes.length) return { ok: false, error: 'Timeline đang trống.' };
    const mediaMap = new Map((state.media || []).map((m) => [m.id, m]));

    let removedExcluded = 0, removedGlitch = 0, removedDup = 0;
    const seenWin = [];
    const kept = [];

    for (const sc of scenes) {
      if (sc.locked) { kept.push({ ...sc }); continue; }
      const m = mediaMap.get(sc.mediaId);
      if (m && m.excluded) { removedExcluded++; continue; }
      const dur = Number(sc.duration || 0);
      if (dur < 0.35) { removedGlitch++; continue; }
      const s0 = Number(sc.sourceStart || 0), s1 = s0 + dur;
      const isDup = sc.track === 'b_roll' && seenWin.some((w) => w.id === sc.mediaId && !(s1 <= w.s0 + 0.5 || s0 >= w.s1 - 0.5));
      if (isDup) { removedDup++; continue; }
      if (sc.track === 'b_roll') seenWin.push({ id: sc.mediaId, s0, s1 });
      kept.push({ ...sc, subtitle: String(sc.subtitle || '').trim() });
    }

    let cur = 0;
    for (const sc of kept) {
      sc.start = Number(cur.toFixed(2));
      cur += Number(sc.duration || 1);
    }

    const parts = [];
    if (removedExcluded) parts.push(`bỏ ${removedExcluded} cảnh đã loại`);
    if (removedDup) parts.push(`bỏ ${removedDup} B-Roll trùng`);
    if (removedGlitch) parts.push(`xóa ${removedGlitch} đoạn lỗi <0.35s`);
    return {
      ok: true,
      scenes: kept,
      summary: parts.length ? `Đã dọn gọn Timeline: ${parts.join(', ')}.` : 'Timeline đã sạch gọn, không có cảnh trùng hay lỗi!'
    };
  }

  function buildJudge2PassPrompt(rawDraftJson, mode, sourceLogBlock = '') {
    const ctxBlock = sourceLogBlock ? ('NGỮ CẢNH BÓC THOẠI & CẢNH QUAY GỐC (TẦNG 1):\n' + String(sourceLogBlock) + '\n') : '';
    return (
      `Bạn là HỘI ĐỒNG KIỂM DUYỆT BIÊN TẬP (Vòng 2 - Soi chéo A-Roll / B-Roll / Nhịp cắt) cho CapCut (chế độ ${mode || 'review'}).\n` +
      ctxBlock +
      'Rà soát bản nháp JSON dưới đây (đối chiếu với ảnh Contact Sheet & ngữ cảnh thoại/cảnh quay) rồi trả về DUY NHẤT 1 JSON ĐÃ TINH CHỈNH (giữ đúng cấu trúc gốc, không bịa tên file mới):\n' +
      '1) A-Roll Judge: Không che mặt người nói ở 3s mở đầu (Hook) hay đoạn nhấn mạnh; bỏ câu nói vấp; giữ khoảng thở tự nhiên (~0.2s) & dư âm cuối câu.\n' +
      '2) B-Roll Judge: Bỏ B-Roll lặp góc liền nhau, loại đoạn cắt lỗi <0.5s, đảm bảo B-Roll khớp đúng ý lời thoại tại mốc đó.\n' +
      '3) Chữ & Nhịp Judge: Không để chữ trùng lặp/rỗng hay đè nhau; thêm trường "judge_notes": ["..."] ngắn gọn bằng tiếng Việt.\n\n' +
      'BẢN NHÁP JSON:\n' + String(rawDraftJson || '')
    );
  }

  EditorLo.SmartWorkflow = {
    parseQuickCommand, resizeImageFileToDataUrl,
    formatRefRolesBlock, formatBrollSelectionBlock, tidyMobileScenes,
    buildJudge2PassPrompt
  };
})(window);
