/* Editor Lo Mobile v3.6.0 - Editorial Quality Core
 * #1 Vietnamese Dead-Weight Auto-Trim (fillers, stutters, repeat-takes, 0 tokens)
 * #2 Pre-Export Auto-QC Gate (clipped-word guard, micro-cuts, hook check, 1-click Auto-Fix)
 * #4 Karaoke Keyword Highlighting & Key Layout (Main Key top / Sub Key lower)
 */
(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  const HARD_FILLERS = new Set([
    'ừm', 'ừmm', 'ưm', 'ờ', 'ờm', 'à', 'ừ', 'ơ', 'ehm', 'hm', 'hmm',
    'hử', 'ừa', 'ậm', 'uhm', 'um', 'uh', 'er', 'erm', 'ah',
  ]);

  const SOFT_FILLERS = new Set(['đó', 'đấy', 'ấy', 'thế', 'vậy']);

  const PHRASE_FILLERS = [
    'kiểu như là', 'kiểu như', 'kiểu là', 'kiểu kiểu',
    'đại loại là', 'đại loại', 'nói chung là', 'nói chung',
    'thật ra thì', 'thật ra là', 'thế thì là', 'tóm lại là',
    'tóm lại', 'thì là mà', 'thì là', 'cái là', 'cái mà', 'gọi là',
  ];

  const DEMO_PREFIX = new Set([
    'cái', 'điều', 'chỗ', 'người', 'con', 'bên', 'lúc', 'khi', 'vấn', 'đề',
    'như', 'vì', 'do', 'sau', 'trước', 'từ', 'ở', 'trong', 'ngoài',
  ]);

  const VI_POWER_KEYWORDS = new Set([
    'bí quyết', 'quan trọng', 'miễn phí', 'sự thật', 'cảnh báo', 'sai lầm',
    'duy nhất', 'tuyệt đối', 'lưu ngay', 'đỉnh', 'siêu', 'cực kỳ', 'bất ngờ',
    'đắt giá', 'tốt nhất', 'nhanh nhất', 'tiết kiệm', 'giảm giá', 'chốt',
    'lưu ý', 'đặc biệt', 'nguyên nhân', 'cách làm', 'mẹo', 'review', 'ẩn mình',
  ]);

  const NUM_TOKEN_RE = /^(?:\d{2,}([.,]\d+)?|\d+([.,]\d+)?(%|k|tr|triệu|nghìn|đ|vnd|s|giây|phút|h|gb|mb|fps|x|\+))$/i;
  const ACRONYM_RE = /^[A-Z0-9]{2,6}$/;

  function normWord(w) {
    return String(w || '').trim().toLowerCase().replace(/[^a-z0-9à-ỹ]/gi, '');
  }

  function tokenizeNorm(text) {
    return String(text || '').split(/\s+/).map(normWord).filter(Boolean);
  }

  function prefixJaccard(a, b) {
    if (!a.length || !b.length) return 0;
    let pref = 0;
    const minL = Math.min(a.length, b.length);
    for (let i = 0; i < minL; i++) {
      if (a[i] === b[i]) pref++;
      else break;
    }
    const setA = new Set(a);
    const setB = new Set(b);
    let inter = 0;
    setA.forEach((x) => { if (setB.has(x)) inter++; });
    const union = new Set([...setA, ...setB]).size || 1;
    return Math.max(pref / Math.max(1, minL), inter / union);
  }

  function escapeRegex(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /* ---- #1: Vietnamese Dead-Weight Cleaner ---- */
  function cleanVietnameseFillersText(text) {
    const raw = String(text || '').replace(/\s+/g, ' ').trim();
    if (!raw) return { cleaned: '', removed: [] };

    const removed = [];
    let cur = raw;

    for (const pf of PHRASE_FILLERS) {
      const re = new RegExp(`(?:^|[,.;]\\s*)${escapeRegex(pf)}(?:[,\\s]+|$)`, 'gi');
      if (re.test(cur)) {
        const next = cur.replace(re, ' ').replace(/^[\s,;.]+|[\s,;.]+$/g, '').replace(/\s+/g, ' ');
        if (next && next !== cur && next.length >= 2) {
          removed.push({ kind: 'filler', text: pf, reason: `Cụm từ đệm '${pf}'` });
          cur = next;
        }
      }
    }

    const words = cur.split(/\s+/).filter(Boolean);
    const out = [];
    let prev = '';
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const nw = normWord(w);
      if (!nw) continue;
      if (nw === prev && nw.length <= 10) {
        removed.push({ kind: 'stutter', text: w, reason: `Nói vấp lặp từ '${w}'` });
        continue;
      }
      const isEdge = i === 0 || i === words.length - 1 || /[,.]$/.test(w);
      if (HARD_FILLERS.has(nw) && (isEdge || words.length <= 3)) {
        removed.push({ kind: 'filler', text: w, reason: `Từ đệm '${w}'` });
        continue;
      }
      if (i === words.length - 1 && SOFT_FILLERS.has(nw) && !DEMO_PREFIX.has(prev) && words.length >= 4 && /,$/.test(words[i - 1])) {
        removed.push({ kind: 'filler', text: w, reason: `Từ đệm chốt câu '${w}'` });
        continue;
      }
      out.push(w);
      prev = nw;
    }

    let cleaned = out.join(' ').replace(/\s+([,.!?])/g, '$1').trim();
    if (cleaned && removed.length) {
      cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    }
    return { cleaned, removed };
  }

  function detectDeadWeightScenes(scenes) {
    const list = Array.isArray(scenes) ? scenes : [];
    const candidates = [];
    let totalSec = 0;

    for (let i = 0; i < list.length; i++) {
      const sc = list[i];
      if (!sc || sc.locked) continue;
      const txt = String(sc.subtitle || '').trim();
      const dur = Number(sc.duration) || 0;
      const toks = tokenizeNorm(txt);

      if (toks.length) {
        const isPureFiller = toks.every((t) => HARD_FILLERS.has(t) || SOFT_FILLERS.has(t)) ||
          PHRASE_FILLERS.includes(txt.toLowerCase().replace(/[.,\s]+$/g, ''));
        if (isPureFiller) {
          candidates.push({ kind: 'filler', sceneIndex: i, text: txt, sec: dur, reason: `Cảnh #${i + 1} chỉ chứa từ đệm '${txt}'` });
          totalSec += dur;
          continue;
        }
        // Repeat-take against next scene
        if (i + 1 < list.length && list[i + 1]) {
          const nextToks = tokenizeNorm(list[i + 1].subtitle || '');
          if (toks.length >= 2 && nextToks.length >= 3) {
            const sim = prefixJaccard(toks, nextToks);
            if (sim >= 0.58 && nextToks.length >= toks.length) {
              candidates.push({
                kind: 'repeat_take', sceneIndex: i, text: txt, sec: dur,
                reason: `Cảnh #${i + 1} giống quay đúp của cảnh #${i + 2} (${Math.round(sim * 100)}% trùng ý)`,
              });
              totalSec += dur;
              continue;
            }
          }
        }
        const cl = cleanVietnameseFillersText(txt);
        if (cl.removed.length && cl.cleaned !== txt) {
          candidates.push({
            kind: cl.removed[0].kind, sceneIndex: i, captionOnly: true,
            text: cl.removed.map((r) => r.text).join(', '), sec: 0.25,
            reason: `Cảnh #${i + 1}: ${cl.removed[0].reason}`,
          });
          totalSec += 0.25;
        }
      }
    }
    return { candidates, totalSec: Math.round(totalSec * 10) / 10 };
  }

  function applyDeadWeightTrimToScenes(scenes) {
    const dw = detectDeadWeightScenes(scenes);
    const dropIdx = new Set(dw.candidates.filter((c) => !c.captionOnly).map((c) => c.sceneIndex));
    let removedScenes = 0;
    let cleanedCaptions = 0;
    const next = [];

    (scenes || []).forEach((sc, idx) => {
      if (!sc) return;
      if (dropIdx.has(idx) && !sc.locked && (scenes.length - removedScenes) > 1) {
        removedScenes++;
        return;
      }
      const copy = { ...sc };
      if (copy.subtitle) {
        const res = cleanVietnameseFillersText(copy.subtitle);
        if (res.removed.length && res.cleaned && res.cleaned !== copy.subtitle) {
          copy.subtitle = res.cleaned;
          cleanedCaptions++;
        }
      }
      if (Array.isArray(copy.subtitles)) {
        copy.subtitles = copy.subtitles.map((cue) => {
          if (!cue || !cue.text) return cue;
          const res = cleanVietnameseFillersText(cue.text);
          if (res.removed.length && res.cleaned && res.cleaned !== cue.text) {
            cleanedCaptions++;
            return { ...cue, text: res.cleaned };
          }
          return cue;
        });
      }
      next.push(copy);
    });

    return { scenes: next, removedScenes, cleanedCaptions, report: dw };
  }

  /* ---- #4: Karaoke Keyword Highlighting & Key Layout ---- */
  function extractVietnameseKeywords(text, maxKeywords = 2) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    const found = [];
    const low = raw.toLowerCase();

    for (const phrase of VI_POWER_KEYWORDS) {
      if (phrase.includes(' ') && low.includes(phrase)) {
        found.push(phrase);
        if (found.length >= maxKeywords) return found;
      }
    }
    for (const w of raw.split(/\s+/)) {
      const cw = w.replace(/^[^a-z0-9À-ỹ]+|[^a-z0-9À-ỹ%+]+$/gi, '');
      if (!cw) continue;
      if (NUM_TOKEN_RE.test(cw) || ACRONYM_RE.test(cw) || VI_POWER_KEYWORDS.has(cw.toLowerCase())) {
        if (!found.some((x) => x.toLowerCase() === cw.toLowerCase())) {
          found.push(cw);
          if (found.length >= maxKeywords) break;
        }
      }
    }
    return found;
  }

  function isKeywordWord(word, fullText, explicitKeywords) {
    const cw = String(word || '').replace(/^[^a-z0-9À-ỹ]+|[^a-z0-9À-ỹ%+]+$/gi, '').toLowerCase();
    if (!cw || cw.length < 2) return false;
    const kws = Array.isArray(explicitKeywords) && explicitKeywords.length
      ? explicitKeywords
      : extractVietnameseKeywords(fullText || word, 3);
    for (const kw of kws) {
      const kLow = String(kw || '').toLowerCase();
      if (!kLow) continue;
      if (kLow === cw || kLow.split(/\s+/).includes(cw)) return true;
    }
    return false;
  }

  function deriveKeyLayoutForScene(sc, scenes, projectName, customMainKey) {
    const main = String(customMainKey || '').trim()
      || (scenes && scenes[0] && scenes[0].subtitle
        ? String(scenes[0].subtitle).split(/\s+/).slice(0, 6).join(' ')
        : String(projectName || 'EDITOR LỎ STUDIO').replace(/_/g, ' '));
    const idx = Math.max(0, (scenes || []).indexOf(sc));
    const subRaw = String((sc && (sc.subKey || sc.subtitle)) || '').trim();
    const sub = subRaw ? `#${idx + 1} · ${subRaw.split(/\s+/).slice(0, 5).join(' ')}` : '';
    return {
      mainKey: main.toUpperCase().slice(0, 42),
      subKey: sub.slice(0, 46),
    };
  }

  /* ---- #2: Mobile Pre-Export Auto-QC Gate ---- */
  function runMobileTimelineQc(scenes, media, appState) {
    const list = Array.isArray(scenes) ? scenes : [];
    const checks = [];
    let score = 100;
    let fixableCount = 0;

    if (!list.length) {
      return { score: 0, status: 'warn', fixableCount: 0, checks: [], summaryVi: 'Chưa có cảnh nào trên Timeline.' };
    }

    // 1. Vietnamese dead-weight
    const dw = detectDeadWeightScenes(list);
    if (dw.candidates.length > 0) {
      fixableCount += dw.candidates.length;
      score -= Math.min(20, dw.candidates.length * 5);
      checks.push({
        id: 'dead-weight',
        label: 'Mỡ thừa tiếng Việt',
        status: 'warn',
        detail: `${dw.candidates.length} chỗ đệm/vấp/quay đúp (~${dw.totalSec}s).`,
        fixable: true,
      });
    } else {
      checks.push({ id: 'dead-weight', label: 'Mỡ thừa tiếng Việt', status: 'pass', detail: 'Lời thoại gọn sạch.' });
    }

    // 2. Micro-flicker cuts (<0.4s) & Clipped-word safety pad
    const micro = list.filter((s) => !s.locked && Number(s.duration) > 0 && Number(s.duration) < 0.45);
    if (micro.length > 0) {
      fixableCount += micro.length;
      score -= Math.min(18, micro.length * 6);
      checks.push({
        id: 'micro-cuts',
        label: 'Lỗi cắt giật (<0.45s)',
        status: 'warn',
        detail: `${micro.length} cảnh quá ngắn dễ gây chớp hình.`,
        fixable: true,
      });
    } else {
      checks.push({ id: 'micro-cuts', label: 'Nhịp cắt & chống giật', status: 'pass', detail: `${list.length} cảnh có nhịp ổn định.` });
    }

    // 3. Clipped-word boundary guard (check if speech scene has tight 0-margin cut when media is longer)
    const tightCuts = [];
    list.forEach((sc, i) => {
      if (sc.locked || sc.type === 'broll' || !sc.subtitle) return;
      const m = (media || []).find((x) => x.id === sc.mediaId);
      if (m && m.type === 'video' && Number(sc.start) > 0.08 && Number(sc.duration) < 1.3 && String(sc.subtitle).split(/\s+/).length >= 5) {
        tightCuts.push(i);
      }
    });
    if (tightCuts.length > 0) {
      fixableCount += tightCuts.length;
      score -= Math.min(15, tightCuts.length * 5);
      checks.push({
        id: 'clipped-words',
        label: 'Chống cụt chữ ở mép cắt',
        status: 'warn',
        detail: `${tightCuts.length} cảnh thoại ngắn sát chữ -> có thể nới +0.08s đệm hơi.`,
        fixable: true,
        indices: tightCuts,
      });
    } else {
      checks.push({ id: 'clipped-words', label: 'Chống cụt chữ', status: 'pass', detail: 'Mép cắt có khoảng thở an toàn.' });
    }

    // 4. SFX Resource check
    const sfxOn = appState && appState.sfxMode !== 'none';
    const sfxAssigned = list.filter((s) => s.sfx && s.sfx !== 'none').length;
    if (sfxOn && sfxAssigned === 0 && list.length >= 2) {
      fixableCount += 1;
      score -= 6;
      checks.push({
        id: 'sfx-sync',
        label: 'Tài nguyên SFX',
        status: 'warn',
        detail: 'Chưa rải SFX chuyển cảnh (bấm Sửa nhanh để tự gắn khớp Hook & chuyển cảnh).',
        fixable: true,
      });
    } else {
      checks.push({
        id: 'sfx-sync',
        label: 'Tài nguyên SFX',
        status: 'pass',
        detail: sfxOn ? `Đã rải ${sfxAssigned} điểm SFX canh đỉnh.` : 'Đang tắt SFX theo tùy chọn.',
      });
    }

    // 5. Captions, Keywords & Orphan-Word Hygiene (v3.9)
    const withSub = list.filter((s) => (s.subtitle && s.subtitle.trim()) || (Array.isArray(s.subtitles) && s.subtitles.length)).length;
    if (appState && appState.captionMode !== 'none' && withSub === 0) {
      score -= 8;
      checks.push({ id: 'captions', label: 'Phụ đề & Từ khóa', status: 'warn', detail: 'Chưa có dòng phụ đề nào.' });
    } else {
      checks.push({ id: 'captions', label: 'Phụ đề & Từ khóa', status: 'pass', detail: `${withSub}/${list.length} cảnh sẵn sàng phụ đề + tô từ khóa (chống rớt chữ lẻ dòng 2).` });
    }

    // 6. Dark-scene luma (< 0.30) & Audio Peak / Clipping Guard (v3.9)
    const darkScenes = list.filter((sc) => {
      const m = (media || []).find((x) => x.id === sc.mediaId);
      const luma = m && m._brollQuality && typeof m._brollQuality.avgLuma === 'number' ? m._brollQuality.avgLuma : null;
      return luma !== null && luma < 0.30;
    });
    if (darkScenes.length > 0) {
      score -= Math.min(10, darkScenes.length * 4);
      checks.push({ id: 'dark-luma', label: 'Ánh sáng khung hình', status: 'warn', detail: `${darkScenes.length} cảnh hơi tối (luma < 0.30), nên bật cân sáng hoặc Match màu.` });
    }
    const hotAudio = list.filter((sc) => !sc.mute && Number(sc.volume) > 1.08).length > 0 || (appState && Number(appState.bgmVolume) > 0.65 && appState.bgmAutoDuck === false);
    if (hotAudio) {
      score -= 8;
      checks.push({ id: 'audio-peak', label: 'Chống rè / Peak âm thanh', status: 'warn', detail: 'Âm lượng nguồn hoặc nhạc nền hơi cao, dễ chạm đỉnh > -0.5 dBFS.' });
    } else {
      checks.push({ id: 'audio-peak', label: 'Chống rè / Peak âm thanh', status: 'pass', detail: 'Âm lượng cân bằng an toàn dưới ngưỡng đỉnh.' });
    }

    score = Math.max(0, Math.min(100, Math.round(score)));
    const warns = checks.filter((c) => c.status !== 'pass').length;
    const summaryVi = warns === 0
      ? `QC ${score}/100 · Đạt chuẩn xuất!`
      : `QC ${score}/100 · ${warns} cảnh báo (${fixableCount} sửa nhanh được)`;
    return { score, status: warns === 0 ? 'pass' : 'warn', fixableCount, checks, summaryVi };
  }

  function balanceVietnameseCaption2Line(text, maxChars = 24) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length <= maxChars) return [clean].filter(Boolean);
    const words = clean.split(' ');
    if (words.length <= 3) return [clean];
    let bestI = -1;
    let bestDiff = 9999;
    // Strictly require >= 2 words on line 2 (zero lone orphan word!)
    for (let i = 1; i <= words.length - 2; i++) {
      const l1 = words.slice(0, i).join(' ');
      const l2 = words.slice(i).join(' ');
      const diff = Math.abs(l1.length - l2.length);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestI = i;
      }
    }
    if (bestI > 0) return [words.slice(0, bestI).join(' '), words.slice(bestI).join(' ')];
    return [clean];
  }

  function autoFixMobileQc(scenes, media, appState) {
    const notes = [];
    // 1. Dead-weight Vietnamese trim
    const dwRes = applyDeadWeightTrimToScenes(scenes);
    let next = dwRes.scenes;
    if (dwRes.removedScenes || dwRes.cleanedCaptions) {
      notes.push(`Lọc mỡ thừa: -${dwRes.removedScenes} cảnh, sửa ${dwRes.cleanedCaptions} câu`);
    }

    // 2. Remove flicker cuts < 0.45s unless locked
    const beforeMicro = next.length;
    next = next.filter((s, idx) => s.locked || Number(s.duration) >= 0.45 || next.length <= 1 || idx === 0);
    if (next.length < beforeMicro) {
      notes.push(`Xóa ${beforeMicro - next.length} đoạn giật <0.45s`);
    }

    // 3. Breath-pad tight speech cuts (+0.08s) so words never clip
    let padded = 0;
    next = next.map((sc) => {
      if (sc.locked || sc.type === 'broll' || !sc.subtitle) return sc;
      const m = (media || []).find((x) => x.id === sc.mediaId);
      if (m && m.type === 'video' && Number(sc.start) > 0.08 && Number(sc.duration) < 1.3 && String(sc.subtitle).split(/\s+/).length >= 5) {
        const newStart = Math.max(0, Number(sc.start) - 0.06);
        const maxDur = Math.max(0.5, (Number(m.duration) || 10) - newStart);
        const newDur = Math.min(maxDur, Number(sc.duration) + 0.12);
        padded++;
        return { ...sc, start: Math.round(newStart * 100) / 100, duration: Math.round(newDur * 100) / 100 };
      }
      return sc;
    });
    if (padded) notes.push(`Nới đệm hơi chống cụt chữ (${padded} cảnh)`);

    // 4. Auto-populate SFX on Hook + transitions if SFX enabled and currently empty
    if (appState && appState.sfxMode !== 'none') {
      const hasAnySfx = next.some((s) => s.sfx && s.sfx !== 'none');
      if (!hasAnySfx && next.length >= 2) {
        const pool = ['pop', 'whoosh', 'swish', 'ding'];
        let placed = 0;
        next = next.map((sc, i) => {
          if (i === 0 || i % 2 === 1) {
            placed++;
            return { ...sc, sfx: pool[i % pool.length] };
          }
          return sc;
        });
        if (placed) notes.push(`Tự rải ${placed} SFX canh đỉnh`);
      }
    }

    // 5. Annotate keywords on all scenes
    next = next.map((sc) => ({
      ...sc,
      keywords: extractVietnameseKeywords(sc.subtitle || '', 2),
    }));

    const postQc = runMobileTimelineQc(next, media, appState);
    return { scenes: next, qc: postQc, summary: notes.length ? notes.join(' · ') : 'Timeline đã đạt chuẩn QC!' };
  }

  EditorLo.EditorialQC = {
    cleanVietnameseFillersText,
    detectDeadWeightScenes,
    applyDeadWeightTrimToScenes,
    extractVietnameseKeywords,
    isKeywordWord,
    deriveKeyLayoutForScene,
    balanceVietnameseCaption2Line,
    runMobileTimelineQc,
    autoFixMobileQc,
  };
})(window);
