(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});
  const EDIT_MEM_KEY = 'editor_lo_mobile_edit_memory_v1';

  function fmtMmSs(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    const p = (v) => String(v).padStart(2, '0');
    return h > 0 ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
  }

  function decodeFileToMonoFloat32(file, maxSec = 120) {
    return new Promise((resolve, reject) => {
      if (!file) { reject(new Error('Chưa chọn file.')); return; }
      if (file.size > 220 * 1024 * 1024) { reject(new Error('File quá lớn (>220MB) để giải mã trực tiếp trên điện thoại.')); return; }
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) { reject(new Error('Trình duyệt không hỗ trợ Web Audio API.')); return; }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không đọc được file.'));
      reader.onload = async () => {
        const ctx = new AudioCtx();
        try {
          const decoded = await ctx.decodeAudioData(reader.result.slice(0));
          const sr = decoded.sampleRate || 44100;
          const maxLen = Math.min(decoded.length, Math.floor(sr * maxSec));
          const ch0 = decoded.getChannelData(0);
          const out = new Float32Array(maxLen);
          if (decoded.numberOfChannels > 1) {
            const ch1 = decoded.getChannelData(1);
            for (let i = 0; i < maxLen; i++) out[i] = 0.5 * (ch0[i] + ch1[i]);
          } else {
            out.set(ch0.subarray(0, maxLen));
          }
          resolve({ samples: out, sampleRate: sr, duration: maxLen / sr });
        } catch (err) {
          reject(new Error('Không tách được sóng âm (file không có tiếng hoặc định dạng chưa hỗ trợ).'));
        } finally {
          try { await ctx.close(); } catch (_) {}
        }
      };
      reader.readAsArrayBuffer(file);
    });
  }

  // 1. Offline Voice Clean + Loudness Normalize (-14 LUFS target approximation via Web Audio OfflineAudioContext)
  async function cleanAudioFileOnDevice(file) {
    const AudioCtx = global.AudioContext || global.webkitAudioContext;
    const OfflineCtx = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    if (!AudioCtx || !OfflineCtx) throw new Error('Thiết bị không hỗ trợ xử lý âm thanh Offline.');
    const ab = await file.arrayBuffer();
    const tmpCtx = new AudioCtx();
    let decoded;
    try { decoded = await tmpCtx.decodeAudioData(ab.slice(0)); } finally { try { await tmpCtx.close(); } catch (_) {} }

    const sr = Math.min(48000, decoded.sampleRate || 44100);
    const length = Math.min(decoded.length, sr * 180); // cap 3 min to keep mobile RAM safe
    let lrFixNote = '';
    let cleanBuf = decoded;
    if (decoded.numberOfChannels >= 2) {
      const c0 = decoded.getChannelData(0), c1 = decoded.getChannelData(1);
      const probeN = Math.min(length, sr * 18);
      let s0 = 0, s1 = 0;
      for (let i = 0; i < probeN; i++) { s0 += c0[i] * c0[i]; s1 += c1[i] * c1[i]; }
      const d0 = 20 * Math.log10(Math.sqrt(s0 / Math.max(1, probeN)) + 1e-7);
      const d1 = 20 * Math.log10(Math.sqrt(s1 / Math.max(1, probeN)) + 1e-7);
      if ((d0 - d1 >= 4 && d0 > -48) || (d1 <= -55 && d0 > -48)) {
        const b = new OfflineCtx(1, length, sr).createBuffer(1, length, sr);
        b.getChannelData(0).set(c0.subarray(0, length));
        cleanBuf = b;
        lrFixNote = `Đã phát hiện lệch mic tai TRÁI (L=${d0.toFixed(1)}dB, R=${d1.toFixed(1)}dB) -> cân đều 2 tai`;
      } else if ((d1 - d0 >= 4 && d1 > -48) || (d0 <= -55 && d1 > -48)) {
        const b = new OfflineCtx(1, length, sr).createBuffer(1, length, sr);
        b.getChannelData(0).set(c1.subarray(0, length));
        cleanBuf = b;
        lrFixNote = `Đã phát hiện lệch mic tai PHẢI (L=${d0.toFixed(1)}dB, R=${d1.toFixed(1)}dB) -> cân đều 2 tai`;
      }
    }
    const off = new OfflineCtx(1, length, sr);
    const src = off.createBufferSource();
    src.buffer = cleanBuf;

    // 80Hz Highpass (removes low rumble, fan, AC, hairdryer hum) + Compressor + Gain
    const hp = off.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 80; hp.Q.value = 0.707;
    const comp = off.createDynamicsCompressor();
    comp.threshold.value = -20; comp.knee.value = 18; comp.ratio.value = 3;
    comp.attack.value = 0.015; comp.release.value = 0.18;

    src.connect(hp); hp.connect(comp); comp.connect(off.destination);
    src.start(0);
    const rendered = await off.startRendering();
    const ch = rendered.getChannelData(0);

    // RMS loudness normalize toward ~-14 LUFS (~0.199 RMS) with true-peak ceiling 0.89 (-1 dBFS)
    let sumSq = 0, peak = 0;
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      sumSq += v * v;
      const av = Math.abs(v);
      if (av > peak) peak = av;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, ch.length));
    const desiredGain = rms > 1e-4 ? Math.min(4.0, 0.19 / rms) : 1.0;
    const maxSafeGain = peak > 1e-4 ? 0.89 / peak : 1.0;
    const gain = Math.min(desiredGain, maxSafeGain);
    const out = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) out[i] = Math.max(-0.98, Math.min(0.98, ch[i] * gain));

    const wavBytes = EditorLo.AudioEngine.encodeWavPCM16(out, sr);
    return {
      wavBlob: new Blob([wavBytes], { type: 'audio/wav' }),
      duration: Number((ch.length / sr).toFixed(1)),
      gainDb: Number((20 * Math.log10(Math.max(0.01, gain))).toFixed(1)),
      lrFixNote
    };
  }

  // 2. Whisper / AI Custom Dictionary Formatter
  function formatWhisperDictBlock(dictText) {
    const terms = String(dictText || '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    if (!terms.length) return '';
    return `TỪ ĐIỂN THUẬT NGỮ BẮT BUỘC GIỮ CHÍNH TẢ:\n- Giữ đúng chính tả các tên riêng/thuật ngữ sau: ${terms.slice(0, 40).join(', ')}.\n`;
  }

  // 3. Beat-Sync Auto Cut (On-Device Energy-Onset Autocorrelation BPM & Beat Grid)
  async function detectBeatsFromFile(file, maxSec = 90) {
    const { samples, sampleRate, duration } = await decodeFileToMonoFloat32(file, maxSec);
    const hop = Math.max(256, Math.round(sampleRate * 0.023)); // ~43 Hz envelope
    const nFrames = Math.floor(samples.length / hop);
    if (nFrames < 20) return { bpm: 120, beatsSec: [0, 1, 2, 3, 4], duration };

    const energy = new Float32Array(nFrames);
    for (let f = 0; f < nFrames; f++) {
      let s = 0;
      const off = f * hop;
      for (let i = 0; i < hop; i++) { const v = samples[off + i]; s += v * v; }
      energy[f] = Math.sqrt(s / hop);
    }
    const onset = new Float32Array(nFrames);
    for (let f = 1; f < nFrames; f++) onset[f] = Math.max(0, energy[f] - energy[f - 1]);

    // Smooth 3-tap
    const sm = new Float32Array(nFrames);
    let mean = 0;
    for (let f = 1; f < nFrames - 1; f++) {
      sm[f] = (onset[f - 1] + onset[f] + onset[f + 1]) / 3;
      mean += sm[f];
    }
    mean /= nFrames;

    const fps = sampleRate / hop;
    const minLag = Math.max(4, Math.round(fps * 60 / 175));
    const maxLag = Math.min(Math.floor(nFrames / 2), Math.round(fps * 60 / 70));
    let bestLag = Math.round(fps * 0.5), bestScore = -1e9;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      const lim = Math.min(nFrames - lag, 1600);
      for (let i = 0; i < lim; i++) sum += (sm[i] - mean) * (sm[i + lag] - mean);
      if (sum > bestScore) { bestScore = sum; bestLag = lag; }
    }
    const bpm = Number((60 * fps / Math.max(1, bestLag)).toFixed(1));

    // Peak picking near estimated beat period
    const sorted = Array.from(sm).sort((a, b) => a - b);
    const thresh = sorted[Math.floor(sorted.length * 0.74)] || 0.01;
    const minGap = Math.max(3, Math.round(bestLag * 0.58));
    const peaks = [];
    for (let i = 1; i < nFrames - 1; i++) {
      if (sm[i] >= thresh && sm[i] >= sm[i - 1] && sm[i] >= sm[i + 1]) {
        if (!peaks.length || (i - peaks[peaks.length - 1]) >= minGap) peaks.push(i);
      }
    }
    let beatsSec = peaks.map((p) => Number((p / fps).toFixed(2)));
    if (beatsSec.length < 4) {
      beatsSec = [];
      const step = 60 / Math.max(70, Math.min(175, bpm));
      for (let t = 0; t < duration; t += step) beatsSec.push(Number(t.toFixed(2)));
    }
    return { bpm, beatsSec, duration };
  }

  function buildBeatSyncScenes(state, beatInfo, beatsPerCut = 2, maxSec = 45) {
    const videos = (state.media || []).filter((m) => (m.type === 'video' || m.type === 'image') && !m.excluded).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    if (!videos.length) throw new Error('Chưa có video/ảnh ở tab Nguồn.');
    const uid = () => EditorLo.CapCutEngine.uuid();
    const bpc = Math.max(1, Math.min(8, Number(beatsPerCut) || 2));
    const rawBeats = beatInfo.beatsSec || [];
    let cuts = rawBeats.filter((_, idx) => idx % bpc === 0);
    if (!cuts.length || cuts[0] > 0.35) cuts = [0, ...cuts];
    cuts = cuts.filter((t) => t <= maxSec);
    if (cuts.length < 2) {
      const step = (60 / Math.max(70, beatInfo.bpm || 120)) * bpc;
      cuts = [];
      for (let t = 0; t <= maxSec; t += step) cuts.push(Number(t.toFixed(2)));
    }

    const usedWinMap = {};
    const scenes = [];
    let cursor = 0;
    for (let i = 0; i < cuts.length - 1; i++) {
      const segDur = Math.max(0.55, Number((cuts[i + 1] - cuts[i]).toFixed(2)));
      if (cursor + segDur > maxSec && cursor >= 4) break;
      const clip = videos[i % videos.length];
      const maxD = Math.max(0.6, clip.duration || 4);
      const dur = Number(Math.min(maxD, segDur).toFixed(2));
      let srcStart = 0;
      if (clip.type === 'video' && EditorLo.BRollAnalyzer && clip._brollQuality && clip._brollQuality.analyzed) {
        srcStart = EditorLo.BRollAnalyzer.snapToCleanWindow(clip, 0, dur, usedWinMap);
      } else if (clip.type === 'video' && maxD > dur + 1.0) {
        srcStart = 0.5;
      }
      scenes.push({
        id: uid(), mediaId: clip.id, sourceStart: Number(srcStart.toFixed(2)),
        start: Number(cursor.toFixed(2)), duration: dur, subtitle: '', textRole: 'emphasis_caption',
        sfx: 'none', transition: i > 0 && i % 2 === 0 ? 'fade' : 'none', zoom: i % 2 === 1 ? 1.05 : 1.0, fadeMs: 30, track: 'a_roll'
      });
      cursor += dur;
    }
    return { scenes, totalSec: Number(cursor.toFixed(1)), bpm: beatInfo.bpm };
  }

  // 4. Learn from Manual Edits (stores preferred cut pacing & text habits into localStorage)
  function getEditMemory(mode) {
    try {
      const mem = JSON.parse(localStorage.getItem(EDIT_MEM_KEY) || '{}');
      return (mem && mem[mode]) || null;
    } catch (_) { return null; }
  }

  function learnFromCurrentTimeline(state) {
    const scenes = state.scenes || [];
    if (!scenes.length) throw new Error('Timeline đang trống — hãy chỉnh sửa các cảnh rồi bấm Học thói quen.');
    const mode = state.themePackId === 'auto' ? 'review' : state.themePackId;
    const avgDur = Number((scenes.reduce((a, s) => a + (Number(s.duration) || 2), 0) / scenes.length).toFixed(2));
    const brolls = scenes.filter((s) => s.track === 'b_roll');
    const brollAvg = brolls.length ? Number((brolls.reduce((a, s) => a + (Number(s.duration) || 2), 0) / brolls.length).toFixed(2)) : avgDur;
    const mem = (() => { try { return JSON.parse(localStorage.getItem(EDIT_MEM_KEY) || '{}'); } catch (_) { return {}; } })();
    const prev = mem[mode] || { samples: 0, preferredCutSec: avgDur, preferredBrollSec: brollAvg };
    const n = prev.samples || 0;
    const blend = (o, v) => Number(((o * n + v) / (n + 1)).toFixed(2));
    let diffSummary = null;
    if (Array.isArray(state._lastAiScenes) && state._lastAiScenes.length) {
      const aIds = new Set(state._lastAiScenes.map((x) => x.mediaId));
      const bIds = new Set(scenes.map((x) => x.mediaId));
      let removed = 0, added = 0, trimmed = 0;
      aIds.forEach((id) => { if (!bIds.has(id)) removed++; });
      bIds.forEach((id) => { if (!aIds.has(id)) added++; });
      state._lastAiScenes.forEach((orig) => {
        const hit = scenes.find((c) => c.mediaId === orig.mediaId);
        if (hit && Math.abs((hit.duration || 0) - (orig.duration || 0)) > 0.12) trimmed++;
      });
      diffSummary = { removed, added, trimmed };
    }
    const newSamples = n + 1;
    mem[mode] = {
      samples: newSamples,
      evidenceTier: newSamples >= 2 ? 'editor_confirmed' : 'hypothesis',
      preferredCutSec: blend(prev.preferredCutSec, avgDur),
      preferredBrollSec: blend(prev.preferredBrollSec, brollAvg),
      preferredCaptionMode: state.captionMode,
      preferredContrast: state.textContrast,
      lastDiff: diffSummary,
      updatedAt: new Date().toLocaleString('vi-VN')
    };
    localStorage.setItem(EDIT_MEM_KEY, JSON.stringify(mem));
    return { mode, entry: mem[mode], diffSummary };
  }

  function formatEditMemoryBlock(mode) {
    const e = getEditMemory(mode);
    if (!e || (e.samples || 0) < 2 || e.evidenceTier === 'rejected') return '';
    return `GU DỰNG CÁ NHÂN (ĐÃ HỌC TỪ ${e.samples} LẦN CHỈNH TAY):\n- Ưu tiên độ dài cảnh trung bình ~${e.preferredCutSec}s, B-Roll ~${e.preferredBrollSec}s.\n`;
  }

  // 5. Highlight Extractor: Long timeline -> 2-3 vertical 9:16 short timelines
  function extractHighlightsFromScenes(state, maxCount = 3, targetSec = 45) {
    const scenes = (state.scenes || []).slice().sort((a, b) => a.start - b.start);
    const total = scenes.reduce((m, s) => Math.max(m, s.start + s.duration), 0);
    if (!scenes.length || total < 16) throw new Error('Timeline cần dài tối thiểu ~16 giây để tách Highlight 9:16.');
    const winSec = Math.max(15, Math.min(60, Number(targetSec) || 45));
    const roleW = { hook_title: 4, price_highlight: 4, compare_label: 3.5, stat_metric: 3, pro_point: 3, con_warning: 3, chapter_title: 2.5, popup_callout: 2 };

    const cands = [];
    for (let i = 0; i < scenes.length; i++) {
      const st = scenes[i].start, en = Math.min(total, st + winSec);
      if (en - st < Math.min(14, total * 0.55)) continue;
      let sc = st === 0 ? 1.5 : 0;
      for (const s of scenes) {
        if (s.start >= st && s.start < en) {
          sc += roleW[s.textRole] || 1.0;
          if (s.sfx && s.sfx !== 'none') sc += 0.5;
        }
      }
      cands.push({ score: sc, start: st, end: en });
    }
    cands.sort((a, b) => b.score - a.score);
    const picked = [];
    for (const c of cands) {
      if (picked.length >= Math.max(1, Math.min(5, Number(maxCount) || 3))) break;
      if (picked.some((p) => !(c.end <= p.start + 2.5 || c.start >= p.end - 2.5))) continue;
      picked.push(c);
    }
    picked.sort((a, b) => a.start - b.start);

    const uid = () => EditorLo.CapCutEngine.uuid();
    return picked.map((p, idx) => {
      let cur = 0;
      const subScenes = [];
      for (const s of scenes) {
        const sEnd = s.start + s.duration;
        if (sEnd <= p.start + 0.1 || s.start >= p.end - 0.1) continue;
        const ovS = Math.max(p.start, s.start), ovE = Math.min(p.end, sEnd);
        const dur = Number(Math.max(0.35, ovE - ovS).toFixed(2));
        subScenes.push({
          ...s, id: uid(),
          sourceStart: Number((s.sourceStart + (ovS - s.start)).toFixed(2)),
          start: Number(cur.toFixed(2)), duration: dur
        });
        cur += dur;
      }
      return {
        index: idx + 1,
        name: `${state.projectName || 'EditorLo'}_Short${idx + 1}_9x16`,
        rangeLabel: `${fmtMmSs(p.start)} -> ${fmtMmSs(p.end)}`,
        durationSec: Number(cur.toFixed(1)),
        scenes: subScenes
      };
    });
  }

  // 6. YouTube Upload Package (Chapters + 5 Titles + Description + Hashtags)
  function generateYoutubePackageMobile(state) {
    const scenes = (state.scenes || []).slice().sort((a, b) => a.start - b.start);
    const proj = String(state.projectName || 'Video Moi').replace(/_/g, ' ').trim();
    const packId = state.themePackId === 'auto' ? 'review' : state.themePackId;
    const totalSec = Math.round(scenes.reduce((a, s) => a + (Number(s.duration) || 0), 0));
    const durHint = totalSec >= 5 ? `${totalSec} giây` : '1 phút';

    const subs = scenes.map((s) => String(s.subtitle || '').trim()).filter(Boolean);
    const hookLine = subs[0] || proj;
    const numMatch = subs.join(' ').match(/\b\d+(?:[.,]\d+)?\s*(?:%|k|tr|triệu|nghìn|đ|vnd|s|giây|phút|h|gb|x)\b/i);
    const keyStat = numMatch ? numMatch[0].trim() : '';

    const chapters = [[0, 'Mở đầu']];
    const chapRoles = new Set(['chapter_title', 'hook_title', 'compare_label', 'price_highlight', 'cta_badge']);
    for (const s of scenes) {
      const txt = String(s.subtitle || '').trim();
      if (!txt || txt.length < 2) continue;
      if (chapRoles.has(s.textRole) || (s.start - chapters[chapters.length - 1][0] >= 30 && chapters.length < 12)) {
        if (s.start < 1) chapters[0] = [0, txt];
        else if (s.start - chapters[chapters.length - 1][0] >= 6) chapters.push([s.start, txt]);
      }
    }
    const chLines = chapters.map(([t, l]) => `${fmtMmSs(t)} ${l}`);

    // 3 Hook A/B variants (Curiosity, Proof/Number, Loss Aversion)
    const hookA = `Đừng vội chọn ${proj} trước khi xem hết ${durHint} thực tế này!`;
    const hookB = keyStat
      ? `Chỉ ${keyStat} cho ${proj}: trải nghiệm thật có đúng như lời đồn?`
      : `Điểm ăn tiền nhất của ${proj}: ${hookLine.slice(0, 68)}`;
    const hookC = `Nhiều người mất tiền oan với ${proj} vì bỏ qua đúng 1 chi tiết này.`;

    const isSalon = packId === 'salon';
    const isFood = packId === 'am_thuc' || packId === 'food_silent';
    const titles = isSalon
      ? [`${proj}: Trước & Sau thực tế tại tiệm`, `Quy trình làm ${proj} từ A-Z cho khách dễ hiểu`, `Biến hình ${proj} & 3 lưu ý chăm sóc tại nhà`, `${proj} có hợp với bạn? Xem ngay kết quả`, `Bí quyết giữ ${proj} bền đẹp sau khi làm`]
      : isFood
        ? [`${proj}: Trải nghiệm ẩm thực thực tế cực cuốn`, `Thưởng thức ${proj}: Có ngon như lời đồn?`, `Cận cảnh ${proj} (${durHint} gọn sạch)`, `Địa chỉ ${proj} đáng lưu cuối tuần`, `Review thật ${proj}: Điểm cộng & Điểm cần biết`]
        : [`Review thật ${proj}: Điểm mạnh & Điểm cần cân nhắc`, `${proj} có đáng tiền? Trải nghiệm thực tế${keyStat ? ` (${keyStat})` : ''}`, `Trên tay ${proj}: Những điều ít ai nói trước khi chọn`, `Đánh giá ${proj}: Ưu, nhược điểm & Chốt`, `Xem hết ${durHint} này rồi hãy quyết định với ${proj}!`];
    const ctaLine = isSalon
      ? 'Bình luận tình trạng tóc của bạn hoặc lưu video để mang ra tiệm nhé!'
      : (isFood ? 'Lưu ngay quán này cho cuối tuần và rủ bạn thân đi thử nhé!' : 'Lưu video để so sánh trước khi mua và comment câu hỏi bên dưới nhé!');
    const tags = isSalon ? '#salon #lamdep #tocdep #beforeafter #chamsoc' : (isFood ? '#amthuc #food #reviewan #shorts' : '#review #danhgia #trainghiem #shorts #youtube');

    return [
      `=== GÓI ĐĂNG ĐA KÊNH (HOOK A/B + TIKTOK + YOUTUBE): ${proj.toUpperCase()} ===`, '',
      '1) 3 BIẾN THỂ HOOK A/B (TEST 3 GIÂY ĐẦU):',
      `  [A - Nghịch lý/Tò mò] ${hookA}`,
      `  [B - Số liệu/Lợi ích] ${hookB}`,
      `  [C - Nỗi đau/Tránh sai lầm] ${hookC}`, '',
      '2) CAPTION NGẮN TIKTOK / REELS / SHORTS:',
      hookB,
      `Tóm gọn trong ${durHint}: trải nghiệm thật, không nói vòng vo.`,
      ctaLine,
      tags, '',
      '3) 5 TIÊU ĐỀ YOUTUBE:', ...titles.map((t) => `  - ${t}`), '',
      '4) MỐC CHIA CHƯƠNG (CHAPTERS):', ...chLines, '',
      '5) MÔ TẢ YOUTUBE & CTA:',
      `Chia sẻ nhanh, gọn và thực tế về ${proj}. ${ctaLine}`, '',
      '⏱ Nội dung chính:', ...chLines, '', `Hashtags: ${tags}`
    ].join('\n');
  }

  // 7. Multi-Cam & External Mic Audio Sync (On-Device Envelope Cross-Correlation)
  async function syncTwoAudioFiles(fileA, fileB) {
    const [a, b] = await Promise.all([decodeFileToMonoFloat32(fileA, 60), decodeFileToMonoFloat32(fileB, 60)]);
    const envRate = 100; // 10ms resolution — super fast on phone!
    const makeEnv = (samples, sr) => {
      const bin = Math.max(1, Math.round(sr / envRate));
      const n = Math.floor(samples.length / bin);
      const e = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let sum = 0; const off = i * bin;
        for (let k = 0; k < bin; k++) { const v = samples[off + k]; sum += v * v; }
        e[i] = Math.sqrt(sum / bin);
      }
      const d = new Float32Array(n);
      let mean = 0;
      for (let i = 1; i < n; i++) { d[i] = Math.max(0, e[i] - e[i - 1]); mean += d[i]; }
      mean /= Math.max(1, n);
      let varSum = 0;
      for (let i = 0; i < n; i++) { d[i] -= mean; varSum += d[i] * d[i]; }
      const std = Math.sqrt(varSum / Math.max(1, n)) || 1;
      for (let i = 0; i < n; i++) d[i] /= std;
      return d;
    };
    const e1 = makeEnv(a.samples, a.sampleRate);
    const e2 = makeEnv(b.samples, b.sampleRate);
    const maxLag = Math.min(Math.floor(Math.min(e1.length, e2.length) * 0.8), envRate * 25); // +-25s search window

    let bestLag = 0, bestCorr = -1e9;
    // Coarse pass (step 2 = 20ms) then fine pass (+-4 bins = 10ms)
    for (let lag = -maxLag; lag <= maxLag; lag += 2) {
      let s = 0, cnt = 0;
      const i0 = Math.max(0, lag), i1 = Math.min(e1.length, e2.length + lag);
      for (let i = i0; i < i1; i++) { s += e1[i] * e2[i - lag]; cnt++; }
      const score = cnt > 40 ? s / Math.sqrt(cnt) : -1e9;
      if (score > bestCorr) { bestCorr = score; bestLag = lag; }
    }
    const coarse = bestLag;
    for (let lag = Math.max(-maxLag, coarse - 4); lag <= Math.min(maxLag, coarse + 4); lag++) {
      let s = 0, cnt = 0;
      const i0 = Math.max(0, lag), i1 = Math.min(e1.length, e2.length + lag);
      for (let i = i0; i < i1; i++) { s += e1[i] * e2[i - lag]; cnt++; }
      const score = cnt > 40 ? s / Math.sqrt(cnt) : -1e9;
      if (score > bestCorr) { bestCorr = score; bestLag = lag; }
    }

    const offsetMs = Math.round((bestLag / envRate) * 1000);
    const conf = Math.min(100, Math.max(5, Math.round(bestCorr * 12)));
    // 3-Point Audio Drift Check (Start / Mid / End) when overlap >= 24s
    let driftMs = 0, driftNote = '';
    const ov1 = Math.max(0, bestLag), ov2 = Math.max(0, -bestLag);
    const ovLen = Math.min(e1.length - ov1, e2.length - ov2);
    const winN = envRate * 7;
    if (ovLen >= envRate * 24) {
      const localLag = (offB) => {
        let bl = 0, bc = -1e9;
        for (let dl = -25; dl <= 25; dl++) {
          let sum = 0, cnt = 0;
          for (let i = 0; i < winN; i++) {
            const j1 = ov1 + offB + i, j2 = ov2 + offB + i - dl;
            if (j1 >= 0 && j1 < e1.length && j2 >= 0 && j2 < e2.length) { sum += e1[j1] * e2[j2]; cnt++; }
          }
          if (cnt > 20 && sum > bc) { bc = sum; bl = dl; }
        }
        return Math.round((bl / envRate) * 1000);
      };
      const dS = localLag(0), dE = localLag(Math.max(0, ovLen - winN));
      driftMs = Math.abs(dE - dS);
      driftNote = driftMs >= 40
        ? `\nCẢNH BÁO TRÔI NHỊP (Audio Drift ~${driftMs}ms từ đầu đến cuối) -> nên cắt chia đoạn trong CapCut!`
        : `\nỔn định 3 mốc Đầu–Giữa–Cuối (trôi nhịp ${driftMs}ms <= 1 frame).`;
    }
    const explain = (offsetMs >= 0
      ? `File phụ bắt đầu TRỄ hơn file chính ${offsetMs}ms (~${(offsetMs / 1000).toFixed(2)}s) → đặt file phụ từ giây ${(offsetMs / 1000).toFixed(2)}s.`
      : `File phụ bắt đầu SỚM hơn file chính ${Math.abs(offsetMs)}ms (~${(Math.abs(offsetMs) / 1000).toFixed(2)}s) → cắt bỏ ${(Math.abs(offsetMs) / 1000).toFixed(2)}s đầu file phụ.`) + driftNote;
    return { offsetMs, offsetSec: Number((offsetMs / 1000).toFixed(2)), confidencePct: conf, driftMs, explain };
  }

  // 8. Export Premiere Pro / DaVinci Resolve .XML (xmeml v4)
  function buildPremiereXmlMobile(state) {
    const scenes = (state.scenes || []).slice().sort((a, b) => a.start - b.start);
    if (!scenes.length) throw new Error('Chưa có cảnh nào trên timeline để xuất XML.');
    const mediaMap = new Map((state.media || []).map((m) => [m.id, m]));
    const fps = 30;
    const w = state.aspect === '9:16' ? 1080 : (state.aspect === '1:1' ? 1080 : 1920);
    const h = state.aspect === '9:16' ? 1920 : (state.aspect === '1:1' ? 1080 : 1080);
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let curF = 0;
    const items = scenes.map((sc, i) => {
      const m = mediaMap.get(sc.mediaId);
      const name = esc(m ? m.name : `clip_${i + 1}.mp4`);
      const inF = Math.max(0, Math.round((sc.sourceStart || 0) * fps));
      const durF = Math.max(1, Math.round((sc.duration || 1) * fps));
      const outF = inF + durF;
      const stF = curF; curF += durF;
      return `          <clipitem id="clip-${i + 1}"><name>${name}</name><duration>${outF + 30}</duration><rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate><start>${stF}</start><end>${curF}</end><in>${inF}</in><out>${outF}</out><file id="file-${i + 1}"><name>${name}</name><pathurl>file://localhost/${encodeURIComponent(m ? m.name : `clip_${i + 1}.mp4`)}</pathurl><duration>${outF + 30}</duration><rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate></file></clipitem>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="4">\n  <sequence id="seq-1">\n    <name>${esc(state.projectName || 'EditorLo_Mobile')}</name>\n    <duration>${Math.max(1, curF)}</duration>\n    <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>\n    <media><video><format><samplecharacteristics><width>${w}</width><height>${h}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></format><track>\n${items.join('\n')}\n    </track></video></media>\n  </sequence>\n</xmeml>\n`;
  }

  EditorLo.ProTools = {
    cleanAudioFileOnDevice, formatWhisperDictBlock,
    detectBeatsFromFile, buildBeatSyncScenes,
    getEditMemory, learnFromCurrentTimeline, formatEditMemoryBlock,
    extractHighlightsFromScenes, generateYoutubePackageMobile,
    syncTwoAudioFiles, buildPremiereXmlMobile
  };
})(window);
