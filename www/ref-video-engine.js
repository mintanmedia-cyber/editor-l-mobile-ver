(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  function isYoutubeUrl(str) {
    return /(youtube\.com\/(watch|shorts|embed)|youtu\.be\/)/i.test(String(str || '').trim());
  }

  async function analyzeYoutubeLink(url, note = '') {
    const clean = String(url || '').trim();
    if (!isYoutubeUrl(clean)) throw new Error('Link chưa đúng định dạng YouTube (youtube.com hoặc youtu.be).');
    const isShorts = /\/shorts\//i.test(clean);
    let title = '', channel = '', thumb = '';
    try {
      const resp = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(clean));
      if (resp.ok) {
        const d = await resp.json();
        title = String(d.title || '').trim();
        channel = String(d.author_name || '').trim();
        thumb = String(d.thumbnail_url || '').trim();
      }
    } catch (_) {}

    const low = (title + ' ' + note).toLowerCase();
    let avgShotSec = isShorts ? 2.6 : 4.2;
    let pacingLabel = isShorts ? 'Nhanh gọn chuẩn Shorts/Reels' : 'Cân bằng mượt chuẩn YouTube';
    let smoothnessHint = isShorts
      ? 'Mở đầu hook nhanh 2-3 giây, chuyển góc đều tay, cắt gọn câu nói.'
      : 'Chuyển cảnh mượt theo ý câu, xen cảnh phụ mỗi 3.5-4.5 giây, giữ nhịp dễ xem.';

    if (/(nhanh|recap|highlight|trend|giật|fast)/.test(low)) {
      avgShotSec = 2.2;
      pacingLabel = 'Nhanh dứt khoát (Hook mạnh, cắt sát nhịp)';
      smoothnessHint = 'Cắt sát nhịp 1.8-2.5s/cảnh, phóng nhẹ xen kẽ để giữ sự chú ý.';
    } else if (/(mượt|chậm|chill|cinematic|salon|làm đẹp|tóc|spa|vlog|asmr)/.test(low)) {
      avgShotSec = 4.8;
      pacingLabel = 'Mượt mà, êm mắt (Hợp Salon / Vlog / Kể chuyện)';
      smoothnessHint = 'Giữ cú máy mượt 4-5.5s, dùng chuyển cảnh hòa tan/mờ nhẹ, tránh giật cục.';
    }

    return {
      source: clean,
      sourceType: 'youtube',
      title: title || clean,
      channel,
      thumbnailUrl: thumb,
      userNote: String(note || '').trim(),
      measuredPacing: false,
      avgShotSec,
      cutsPerMin: Number((60 / avgShotSec).toFixed(1)),
      pacingLabel,
      smoothnessHint,
      aspectHint: isShorts ? '9:16' : '16:9'
    };
  }

  // Real on-device scene-cut detector for local reference video (.mp4/.mov) using lightweight 64x36 canvas frame diff
  async function analyzeLocalRefVideo(file, note = '', onProgress = () => {}) {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    try {
      await new Promise((res, rej) => {
        v.onloadedmetadata = res;
        v.onerror = () => rej(new Error('Không đọc được file video mẫu này.'));
        setTimeout(() => rej(new Error('Hết thời gian đọc video mẫu.')), 6000);
        v.src = url;
      });
      const dur = Math.min(60, Math.max(2, Number(v.duration) || 10));
      const c = document.createElement('canvas');
      c.width = 64; c.height = 36;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      const stepSec = 0.45;
      let prev = null;
      const cuts = [0];

      for (let t = 0; t < dur; t += stepSec) {
        await new Promise((res) => {
          const ok = () => { v.removeEventListener('seeked', ok); res(); };
          v.addEventListener('seeked', ok);
          setTimeout(res, 650);
          try { v.currentTime = Math.min(dur - 0.05, t); } catch (_) { res(); }
        });
        ctx.drawImage(v, 0, 0, 64, 36);
        const px = ctx.getImageData(0, 0, 64, 36).data;
        if (prev) {
          let diff = 0;
          for (let i = 0; i < px.length; i += 4) {
            diff += Math.abs(px[i] - prev[i]) + Math.abs(px[i + 1] - prev[i + 1]) + Math.abs(px[i + 2] - prev[i + 2]);
          }
          const meanDiff = diff / (64 * 36 * 3 * 255);
          if (meanDiff > 0.16 && t - cuts[cuts.length - 1] >= 0.8) {
            cuts.push(Number(t.toFixed(2)));
          }
        }
        prev = new Uint8ClampedArray(px);
        onProgress(Math.min(99, Math.round((t / dur) * 100)));
      }
      if (dur - cuts[cuts.length - 1] >= 0.4) cuts.push(Number(dur.toFixed(2)));

      const durs = [];
      for (let i = 0; i < cuts.length - 1; i++) {
        const d = Number((cuts[i + 1] - cuts[i]).toFixed(2));
        if (d >= 0.4) durs.push(d);
      }
      const avgShotSec = durs.length ? Number((durs.reduce((a, b) => a + b, 0) / durs.length).toFixed(2)) : Number(dur.toFixed(2));
      const cutsPerMin = Number(((Math.max(0, durs.length - 1) / Math.max(1, dur)) * 60).toFixed(1));
      let pacingLabel = 'Cân bằng linh hoạt (Mượt & giữ nhịp tốt)';
      let smoothnessHint = 'Xen kẽ cảnh mượt mỗi 3-4.5s, dùng chuyển cảnh mờ nhẹ (dissolve/fade).';
      if (avgShotSec <= 2.4) {
        pacingLabel = 'Nhanh dứt khoát (Hook mạnh, đổi góc liên tục)';
        smoothnessHint = 'Cắt nhanh sát nhịp nói, dùng zoom nhẹ xen kẽ.';
      } else if (avgShotSec > 4.5) {
        pacingLabel = 'Mượt mà, thong thả (Kể chuyện / Salon)';
        smoothnessHint = 'Giữ cú máy dài 4.5-6.5s mượt mà, hạn chế cắt giật cục.';
      }

      return {
        source: file.name,
        sourceType: 'local_file',
        title: file.name,
        channel: '',
        userNote: String(note || '').trim(),
        measuredPacing: true,
        avgShotSec,
        cutsPerMin,
        firstShotsSec: durs.slice(0, 10),
        pacingLabel,
        smoothnessHint,
        aspectHint: (v.videoHeight > v.videoWidth) ? '9:16' : '16:9'
      };
    } finally {
      v.removeAttribute('src'); v.load();
      try { URL.revokeObjectURL(url); } catch (_) {}
    }
  }

  function formatRefPromptBlock(bp) {
    if (!bp || !bp.source) return '';
    const lines = ['VIDEO THAM KHẢO (HỌC NHỊP CẮT & ĐỘ MƯỢT):'];
    lines.push(`- Video mẫu: ${bp.title || bp.source}${bp.channel ? ' (Kênh: ' + bp.channel + ')' : ''}`);
    if (bp.avgShotSec) lines.push(`- Nhịp cắt mục tiêu: ~${bp.avgShotSec}s/cảnh (~${bp.cutsPerMin || Math.round(60 / bp.avgShotSec)} lần cắt/phút)`);
    if (bp.firstShotsSec && bp.firstShotsSec.length) lines.push(`- Nhịp các cảnh đầu: ${bp.firstShotsSec.join('s -> ')}s`);
    if (bp.pacingLabel) lines.push(`- Phong cách & độ mượt: ${bp.pacingLabel} — ${bp.smoothnessHint || ''}`);
    if (bp.userNote) lines.push(`- Ghi chú học theo: ${bp.userNote}`);
    lines.push('- HÃY căn thời lượng mỗi cảnh và chuyển cảnh bám sát nhịp & độ mượt của video tham khảo trên.');
    return lines.join('\n') + '\n';
  }

  EditorLo.RefVideoEngine = { isYoutubeUrl, analyzeYoutubeLink, analyzeLocalRefVideo, formatRefPromptBlock };
})(window);
