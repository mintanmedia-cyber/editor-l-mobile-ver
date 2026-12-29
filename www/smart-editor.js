/* ============================================================================
 * Editor Lo Mobile v3.7 — Deterministic Smart Edit Engine (www/smart-editor.js)
 * Replaces modulo/random cutting with story-driven logic:
 *   - Repeat-take selection & greeting boilerplate strip
 *   - Cold-open Hook <=3.5s ONLY for Review / Am thuc (Vlog stays chronological)
 *   - VAD phrase-boundary cuts (never blind 3.4s chops)
 *   - Semantic B-Roll matching (bilingual concept + filename + quality score)
 *   - Continuous A-roll voice underneath B-roll visuals in scripted & voice modes
 *   - Jump-cut punch-in zoom (only same-clip jump cuts)
 *   - Event-based SFX & section transitions (>=3.8s SFX cooldown, zero modulo)
 *   - Explainable Editorial Receipt (logic score + per-cut reason + dropped log)
 * ============================================================================ */
(function (global) {
  'use strict';

  const EditorLo = (global.EditorLo = global.EditorLo || {});

  const CONCEPT_SYNONYMS = {
    coffee: ['ca', 'phe', 'cafe', 'coffee', 'espresso', 'latte', 'pourover', 'pour', 'pha', 'phin', 'quan'],
    matcha: ['matcha', 'tra', 'xanh', 'tea', 'latte', 'uong', 'ly', 'coc'],
    food: ['mon', 'an', 'food', 'dish', 'eat', 'ngon', 'bep', 'nau', 'cook', 'nuong', 'pho', 'banh'],
    space: ['quan', 'khong', 'gian', 'view', 'goc', 'ban', 'ghe', 'decor', 'interior', 'space', 'room', 'shop'],
    detail: ['chi', 'tiet', 'detail', 'closeup', 'close', 'can', 'canh', 'chat', 'lieu'],
    unbox: ['mo', 'hop', 'unbox', 'box', 'phu', 'kien'],
    screen: ['man', 'hinh', 'screen', 'display', 'oled', 'sang', 'net'],
    camera: ['camera', 'cam', 'chup', 'anh', 'quay', 'video', 'lens', 'zoom'],
    battery: ['pin', 'battery', 'sac', 'charge', 'mah', 'trau'],
    audio: ['loa', 'speaker', 'tai', 'nghe', 'mic', 'am', 'thanh', 'bass'],
    hair: ['toc', 'hair', 'salon', 'uon', 'nhuom', 'cat', 'duoi'],
    travel: ['di', 'duong', 'pho', 'bien', 'nui', 'xe', 'travel', 'trip', 'vlog', 'sai', 'gon'],
    price: ['gia', 'tien', 're', 'dat', 'vnd', 'price', 'sale', 'giam', 'mua']
  };

  const TOKEN_TO_CONCEPTS = {};
  Object.keys(CONCEPT_SYNONYMS).forEach((cid) => {
    CONCEPT_SYNONYMS[cid].forEach((w) => {
      if (!TOKEN_TO_CONCEPTS[w]) TOKEN_TO_CONCEPTS[w] = [];
      if (!TOKEN_TO_CONCEPTS[w].includes(cid)) TOKEN_TO_CONCEPTS[w].push(cid);
    });
  });

  const STOPWORDS = new Set([
    'la', 'va', 'cua', 'cho', 'voi', 'nhung', 'cac', 'mot', 'nay', 'kia', 'day', 'thi', 'ma',
    'de', 'khi', 'luc', 'nhu', 'rat', 'qua', 'lam', 'duoc', 'khong', 'minh', 'ban', 'toi',
    'em', 'anh', 'chi', 'nguoi', 'roi', 'nhe', 'nha', 'cung', 'con', 'da', 'dang', 'se',
    'smooth', 'clean', 'good', 'shot', 'broll', 'aroll', 'hook', 'review', 'mp4', 'mov', 'clip'
  ]);

  const GREETING_PATTERNS = [
    'xin chao', 'chao cac ban', 'chao moi nguoi', 'hello moi nguoi', 'hello cac ban',
    'hi moi nguoi', 'hom nay minh se', 'chao mung cac ban', 'ok bat dau', '1 2 3', 'mot hai ba'
  ];
  const ABORT_MARKERS = ['noi lai', 'lam lai', 'quay lai', 'quen mat', 'nham roi', '1 2 3', 'mot hai ba', 'cat di'];
  const CTA_MARKERS = [
    'dang ky', 'subscribe', 'follow', 'theo doi', 'binh luan', 'comment', 'gio hang',
    'link', 'mua ngay', 'thu ngay', 'luu ngay', 'chia se', 'hen gap lai', 'cam on'
  ];
  const LIVE_DEMO_MARKERS = [
    'nhin nay', 'nhin ky', 'cho cac ban xem', 'cac ban nhin', 'nhin ly', 'nhin cai',
    'nhin phan', 'xem thu', 'tren tay minh', 'o day nay'
  ];
  const HOOK_MARKERS = [
    'tai sao', 'vi sao', 'co biet', 'co dang', 'bi quyet', 'su that', 'sai lam',
    'dung bao gio', 'khong ngo', 'bat ngo', 'an minh', 'it ai biet', 'top '
  ];
  const NUM_RE = /\b\d+(?:[.,]\d+)?\s*(?:%|k|tr|trieu|nghin|d|vnd|s|giay|phut|h|gb|mb|fps|x)?\b/i;

  function stripAccents(s) {
    return String(s || '')
      .replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function normTokensNoAccent(text) {
    return stripAccents(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter((t) => t.length >= 2);
  }

  function splitFilenameTokens(name) {
    const stem = String(name || '').replace(/\.[^.]+$/, '');
    const spaced = stem.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.\d]+/g, ' ');
    return normTokensNoAccent(spaced);
  }

  function expandConcepts(tokens) {
    const content = new Set();
    const concepts = new Set();
    tokens.forEach((t) => {
      if (!STOPWORDS.has(t) && t.length >= 2) {
        content.add(t);
        (TOKEN_TO_CONCEPTS[t] || []).forEach((c) => concepts.add(c));
      }
    });
    return { content, concepts };
  }

  function similarity(aText, bText) {
    const a = normTokensNoAccent(aText);
    const b = normTokensNoAccent(bText);
    if (!a.length || !b.length) return 0;
    let pref = 0;
    const m = Math.min(a.length, b.length);
    for (let i = 0; i < m; i++) {
      if (a[i] === b[i]) pref++; else break;
    }
    const setA = new Set(a);
    const setB = new Set(b);
    let inter = 0;
    setA.forEach((x) => { if (setB.has(x)) inter++; });
    const union = new Set([...a, ...b]).size || 1;
    return Math.max(pref / Math.max(1, m), inter / union);
  }

  function isGreetingBoilerplate(text) {
    const noAcc = normTokensNoAccent(text).join(' ');
    if (!noAcc) return true;
    if (GREETING_PATTERNS.some((g) => noAcc.includes(g))) {
      const hasNum = NUM_RE.test(noAcc);
      const hasHook = HOOK_MARKERS.some((h) => noAcc.includes(h)) || String(text).includes('?');
      if (!hasNum && !hasHook && noAcc.split(' ').length <= 16) return true;
    }
    return false;
  }

  function hasAbortMarker(text) {
    const noAcc = normTokensNoAccent(text).join(' ');
    return ABORT_MARKERS.some((a) => noAcc.includes(a));
  }

  function isLiveDemoText(text) {
    const noAcc = normTokensNoAccent(text).join(' ');
    return LIVE_DEMO_MARKERS.some((m) => noAcc.includes(m));
  }

  const TWIST_MARKERS = ['hoa ra', 'that ra', 'von di', 'chung to', 'bat ngo', 'su that la', 'ai ngo', 'tuong la'];

  function scoreHookPotential(text, durSec) {
    const noAcc = normTokensNoAccent(text).join(' ');
    if (!noAcc) return 0;
    let sc = 10;
    const wc = String(text || '').trim().split(/\s+/).filter(Boolean).length;
    if (String(text).includes('?') || HOOK_MARKERS.some((h) => noAcc.includes(h))) sc += 30;
    if (NUM_RE.test(noAcc)) sc += 22;
    const kws = (EditorLo.EditorialQC && EditorLo.EditorialQC.extractVietnameseKeywords(text, 3)) || [];
    sc += Math.min(22, kws.length * 11);
    if (wc >= 6 && wc <= 14 && durSec >= 1.2 && durSec <= 3.2) sc += 14;
    else if (durSec >= 1.2 && durSec <= 3.6) sc += 10;
    if (isGreetingBoilerplate(text)) sc -= 35;
    if (CTA_MARKERS.some((c) => noAcc.includes(c))) sc -= 30;
    return Math.max(0, Math.min(100, sc));
  }

  function classifyRole(text, idx, total, isDemo) {
    const noAcc = normTokensNoAccent(text).join(' ');
    if (idx === 0) return 'hook';
    if (total >= 3 && idx >= Math.max(1, total - Math.max(1, Math.floor(total / 4)))) {
      if (CTA_MARKERS.some((c) => noAcc.includes(c)) || idx === total - 1) return 'cta';
    }
    const posRatio = idx / Math.max(1, total - 1);
    if (total >= 4 && posRatio >= 0.55 && posRatio <= 0.90 && TWIST_MARKERS.some((tm) => noAcc.includes(tm))) {
      return 'twist';
    }
    if (isDemo) return 'proof';
    if (NUM_RE.test(noAcc)) return 'value';
    if (idx === 1 && total >= 4) return 'context';
    return 'value';
  }

  function allowColdOpenForTheme(themePackId) {
    const id = String(themePackId || 'auto').toLowerCase();
    return id === 'auto' || id === 'review' || id === 'am_thuc' || id === 'food_silent';
  }

  const VI_CLAUSE_BREAKERS = new Set(['va', 'nhung', 'ma', 'vi', 'de', 'khi', 'nen', 'roi', 'hay', 'hoac', 'lai', 'khien']);

  function pickCleanWindow(m, targetDur, timesUsed = 0, usedRanges = null, allowOverlap = false) {
    const fullDur = Math.max(0.6, Number(m.duration) || 4.0);
    if (m.type === 'image') return { start: 0, dur: Number(Math.min(3.0, targetDur).toFixed(2)) };
    const bq = m._brollQuality;
    let baseWindows = [];
    if (bq && bq.analyzed && Array.isArray(bq.cleanWindows) && bq.cleanWindows.length) {
      baseWindows = bq.cleanWindows
        .filter((cw) => cw && (Number(cw.end) - Number(cw.start)) >= 0.8)
        .map((cw) => ({ start: Math.max(0, Number(cw.start)), end: Math.min(fullDur, Number(cw.end)) }));
    }
    if (!baseWindows.length) {
      const safeHead = fullDur >= targetDur + 1.2 ? 0.45 : (fullDur >= targetDur + 0.6 ? 0.25 : 0);
      const safeTail = fullDur >= targetDur + 1.0 ? 0.35 : 0;
      const end = Math.max(safeHead + 0.6, fullDur - safeTail);
      baseWindows = [{ start: safeHead, end: Math.min(fullDur, end) }];
    }

    const used = Array.isArray(usedRanges) ? usedRanges : [];
    const minFresh = Math.min(1.1, Math.max(0.6, targetDur * 0.6));
    for (const w of baseWindows) {
      let free = [{ start: w.start, end: w.end }];
      for (const u of used) {
        const nextFree = [];
        for (const f of free) {
          if (u.end <= f.start + 0.05 || u.start >= f.end - 0.05) {
            nextFree.push(f);
          } else {
            if (u.start > f.start + 0.05) nextFree.push({ start: f.start, end: u.start });
            if (u.end < f.end - 0.05) nextFree.push({ start: u.end, end: f.end });
          }
        }
        free = nextFree;
      }
      free.sort((a, b) => (b.end - b.start) - (a.end - a.start));
      if (free.length && (free[0].end - free[0].start) >= minFresh) {
        const st = free[0].start;
        const avail = free[0].end - st;
        const dur = Math.min(avail, targetDur);
        return { start: Number(st.toFixed(2)), dur: Number(dur.toFixed(2)) };
      }
    }

    if (allowOverlap && baseWindows.length) {
      const w = baseWindows[0];
      const avail = Math.max(0.6, w.end - w.start);
      const st = (timesUsed > 0 && avail >= targetDur * 2) ? (w.start + targetDur + 0.25) : w.start;
      const clampedSt = Math.min(Math.max(w.start, w.end - 0.6), st);
      return {
        start: Number(clampedSt.toFixed(2)),
        dur: Number(Math.min(Math.max(0.6, w.end - clampedSt), targetDur).toFixed(2))
      };
    }
    return null;
  }

  function buildBrollPool(clips) {
    return clips.map((m) => {
      const toks = splitFilenameTokens(m.name || '');
      const { content, concepts } = expandConcepts(toks);
      const q = (m._brollQuality && typeof m._brollQuality.avgScore === 'number') ? m._brollQuality.avgScore : 72;
      return { media: m, content, concepts, quality: q, timesUsed: 0, usedRanges: [] };
    });
  }

  function matchSemanticBroll(text, pool, lastMediaId, requireSemantic = false) {
    if (!pool.length) return null;
    const { content: spC, concepts: spK } = expandConcepts(normTokensNoAccent(text));
    let best = null;
    let bestScore = -999;
    let bestHits = [];

    for (const item of pool) {
      if (item.media.id === lastMediaId && pool.length > 1) continue;
      const direct = [...spC].filter((x) => item.content.has(x));
      const conc = [...spK].filter((x) => item.concepts.has(x));
      if (requireSemantic && !direct.length && !conc.length && !item.media.pinned) continue;
      const sem = Math.min(45, direct.length * 20 + conc.length * 14);
      const qual = (item.quality / 100) * 26;
      const pin = item.media.pinned ? 18 : 0;
      const fresh = item.timesUsed * 36;
      const total = sem + qual + pin - fresh;
      if (total > bestScore) {
        bestScore = total;
        best = item;
        bestHits = direct.length ? direct.slice(0, 3) : conc.slice(0, 2);
      }
    }
    return best ? { item: best, score: Number(bestScore.toFixed(1)), hits: bestHits } : null;
  }

  function pickEventSfx(state, wanted, cursorSec, lastSfxSec, cooldownSec = 3.8) {
    if (state.sfxMode === 'none' || !state.enableSfx || !wanted || wanted === 'none') return null;
    if (cursorSec - lastSfxSec < cooldownSec) return null;
    if (state.sfxMode === 'custom') {
      const list = String(state.customSfx || '').split(/[,;\n]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (!list.length) return null;
      const found = list.find((x) => x.includes(wanted) || wanted.includes(x));
      return found || list[0];
    }
    return wanted;
  }

  function trimColdOpenClause(text, durSec) {
    const raw = String(text || '').trim();
    if (!raw || durSec <= 3.8) return { text: raw, duration: durSec };
    // Try natural punctuation boundary inside 1.8s..3.8s
    const words = raw.split(/\s+/).filter(Boolean);
    if (words.length <= 4) return { text: raw, duration: Math.min(4.2, durSec) };
    const secPerW = durSec / words.length;
    let cutIdx = -1;
    for (let wi = 0; wi < words.length; wi++) {
      const tEnd = (wi + 1) * secPerW;
      if (tEnd < 1.8 || tEnd > 3.8) continue;
      if (/[,.;:?!]$/.test(words[wi])) cutIdx = wi;
    }
    if (cutIdx === -1) {
      for (let wi = words.length - 1; wi >= 2; wi--) {
        const tEnd = wi * secPerW;
        const normW = stripAccents(words[wi]).toLowerCase().replace(/[^a-z]/g, '');
        if (tEnd >= 1.8 && tEnd <= 3.6 && VI_CLAUSE_BREAKERS.has(normW)) {
          cutIdx = wi - 1;
          break;
        }
      }
    }
    if (cutIdx >= 0) {
      const sub = words.slice(0, cutIdx + 1).join(' ').trim();
      return { text: sub, duration: Number(Math.max(1.6, Math.min(3.8, (cutIdx + 1) * secPerW)).toFixed(2)) };
    }
    if (durSec <= 4.4) return { text: raw, duration: Number(durSec.toFixed(2)) };
    const capW = Math.max(4, Math.floor(3.6 / secPerW));
    return { text: words.slice(0, capW).join(' ').trim(), duration: 3.6 };
  }

  function computeReceipt(scenes, dropped, engineLabel, themePackId) {
    const arolls = scenes.filter((s) => (s.track || 'a_roll') !== 'b_roll');
    const brolls = scenes.filter((s) => s.track === 'b_roll');
    const sfxs = scenes.filter((s) => s.sfx && s.sfx !== 'none');

    let hookScore = 90;
    if (scenes.length && scenes[0].duration > 4.6) hookScore -= 10;
    if (scenes.length && scenes[0].coldOpen) hookScore = Math.min(100, hookScore + 8);
    if (scenes.length && scenes[0].track === 'b_roll' && arolls.length > 0) hookScore -= 16;

    const microCuts = scenes.filter((s) => (Number(s.duration) || 0) < 0.45).length;
    const pacingScore = Math.max(50, 96 - microCuts * 15);

    const matchedB = brolls.filter((b) => Array.isArray(b._semanticHits) && b._semanticHits.length > 0).length;
    const brollScore = brolls.length ? Math.round(74 + (matchedB / brolls.length) * 24) : 82;

    // Check SFX cooldown hygiene
    let sfxTooDense = 0;
    let prevT = -10;
    sfxs.forEach((s) => {
      if ((Number(s.start) || 0) - prevT < 2.8) sfxTooDense++;
      prevT = Number(s.start) || 0;
    });
    const audioScore = Math.max(60, 96 - sfxTooDense * 10);

    const roles = new Set(scenes.map((s) => s.storyRole || '').filter(Boolean));
    let structScore = 78;
    if (roles.has('hook')) structScore += 8;
    if (roles.has('value') || roles.has('proof')) structScore += 7;
    if (roles.has('cta') || roles.has('ending')) structScore += 7;
    structScore = Math.min(100, structScore);

    const logicScore = Math.round(
      hookScore * 0.22 + pacingScore * 0.22 + brollScore * 0.20 + audioScore * 0.18 + structScore * 0.18
    );

    const cuts = scenes.map((s, idx) => ({
      index: idx + 1,
      track: s.track || 'a_roll',
      role: s.storyRole || (s.track === 'b_roll' ? 'broll' : 'a_roll'),
      startS: Number((s.start || 0).toFixed(2)),
      durS: Number((s.duration || 0).toFixed(2)),
      reason: s.editReason || 'Dựng logic theo câu chuyện'
    }));

    const totalDur = scenes.reduce((acc, s) => acc + (Number(s.duration) || 0), 0);
    return {
      engine: engineLabel,
      themePackId,
      logicScore,
      breakdown: { hook: hookScore, pacing: pacingScore, brollMatch: brollScore, audio: audioScore, structure: structScore },
      summaryVi: `Logic ${logicScore}/100 · ${scenes.length} cảnh (${totalDur.toFixed(1)}s)${brolls.length ? ` · ${brolls.length} B-Roll khớp ý` : ''}${dropped.length ? ` · loại ${dropped.length} đoạn thừa` : ''} · ${sfxs.length} SFX sự kiện`,
      cuts,
      dropped
    };
  }

  function buildSmartTimeline(state, speechMap, parsedScript) {
    const uid = () => (EditorLo.CapCutEngine ? EditorLo.CapCutEngine.uuid() : ('sc_' + Math.random().toString(36).slice(2, 10)));
    const allPlayable = (state.media || [])
      .filter((m) => (m.type === 'video' || m.type === 'image') && m.playable !== false && !m.excluded);
    const dropped = [];

    const shakyClips = [];
    const nonShaky = allPlayable.filter((m) => {
      if (m.pinned) return true;
      if (m._brollQuality && m._brollQuality.rejected) {
        shakyClips.push(m);
        return false;
      }
      return true;
    });
    let usablePool = nonShaky;
    if (nonShaky.length) {
      shakyClips.forEach((m) => {
        dropped.push({ clip: m.name, reason: `Loại clip rung/mờ (${Math.round((m._brollQuality && m._brollQuality.avgScore) || 0)}đ)` });
      });
    } else {
      usablePool = allPlayable.slice().sort((a, b) => ((b._brollQuality && b._brollQuality.avgScore) || 0) - ((a._brollQuality && a._brollQuality.avgScore) || 0));
    }
    if (!usablePool.length) return { scenes: [], receipt: computeReceipt([], dropped, 'smart_mobile_v1', state.themePackId) };

    const packId = state.themePackId === 'auto' ? 'review' : state.themePackId;
    const pack = (EditorLo.ThemePacks && EditorLo.ThemePacks.getPack(packId)) || { id: 'review', transitions: ['mix'], pacing: { maxSegSec: 3.5 } };
    const isFreePack = pack.id === 'none';
    const allowColdOpen = allowColdOpenForTheme(state.themePackId);
    const chapterTrans = isFreePack ? 'none' : ((pack.transitions && pack.transitions[0]) || 'fade');
    const useThemeOnly = state.noScriptMode || !parsedScript || parsedScript.mode === 'empty' || !(parsedScript.items && parsedScript.items.length);

    const scenes = [];
    let cursor = 0;
    let lastSfxSec = -10;

    // -------------------------------------------------------------------------
    // MODE A: SCRIPTED / SRT (Multi-clip A-Roll + Best-take + Story Roles + Semantic B-Roll + Continuous Voice!)
    // -------------------------------------------------------------------------
    if (!useThemeOnly) {
      const speechClips = usablePool.filter((m) => m.type === 'video' && speechMap && speechMap[m.id] && speechMap[m.id].hasSpeech);
      const orderedA = (speechClips.length ? speechClips : [usablePool[0]]).slice().sort(
        (a, b) => (Number(a.lastModified || 0) - Number(b.lastModified || 0)) || String(a.name || '').localeCompare(String(b.name || ''))
      );
      const aRollIdSet = new Set(orderedA.map((c) => c.id));
      const bRollPool = buildBrollPool(usablePool.filter((v) => !aRollIdSet.has(v.id)));

      // Pre-assign each script item to its real A-roll clip & source timestamp BEFORE Cold-Open reordering!
      const allSpeechSpans = [];
      orderedA.forEach((ac) => {
        const ranges = (speechMap && speechMap[ac.id] && speechMap[ac.id].keepRanges && speechMap[ac.id].keepRanges.length)
          ? speechMap[ac.id].keepRanges
          : [{ start: 0, end: Math.max(1, ac.duration || 10) }];
        ranges.forEach((r) => {
          if ((r.end || 0) - (r.start || 0) >= 0.4) {
            allSpeechSpans.push({ clip: ac, start: Number(r.start) || 0, end: Number(r.end) || (ac.duration || 10) });
          }
        });
      });
      if (!allSpeechSpans.length) {
        allSpeechSpans.push({ clip: orderedA[0], start: 0, end: Math.max(1, orderedA[0].duration || 10) });
      }

      let srtClipIdx = 0;
      let prevSrtStart = -1;
      let plainSpanIdx = 0;
      let plainSpanOff = allSpeechSpans[0].start;

      // 1. Map source clip + clean fillers + dedup repeat takes
      const rawItems = [];
      parsedScript.items.forEach((it) => {
        const rawT = String(it.text || '').trim();
        const durEst = Math.max(0.7, Number(it.duration) || 2.4);

        // Resolve true A-roll clip and sourceStart for this script item
        let aClip = orderedA[srtClipIdx] || orderedA[0];
        let aSrcStart = 0;
        if (parsedScript.mode === 'srt' && typeof it.start === 'number') {
          if (prevSrtStart >= 0 && it.start < prevSrtStart - 0.5 && srtClipIdx + 1 < orderedA.length) {
            srtClipIdx += 1;
            aClip = orderedA[srtClipIdx];
          }
          // Also handle cumulative SRT timestamps spanning multiple A-roll clips
          let relStart = it.start;
          const curDur = Math.max(0.6, aClip.duration || 10);
          if (relStart >= curDur - 0.1 && orderedA.length > 1) {
            let acc = 0;
            for (let ci = 0; ci < orderedA.length; ci++) {
              const cd = Math.max(0.6, orderedA[ci].duration || 10);
              if (it.start < acc + cd || ci === orderedA.length - 1) {
                aClip = orderedA[ci];
                srtClipIdx = ci;
                relStart = Math.max(0, it.start - acc);
                break;
              }
              acc += cd;
            }
          }
          const maxA = Math.max(0.6, aClip.duration || 5);
          aSrcStart = Number(Math.min(Math.max(0, maxA - Math.min(maxA, durEst)), Math.max(0, relStart)).toFixed(2));
          prevSrtStart = it.start;
        } else {
          let sp = allSpeechSpans[plainSpanIdx % allSpeechSpans.length];
          if (plainSpanOff + durEst > sp.end + 0.15) {
            plainSpanIdx = (plainSpanIdx + 1) % allSpeechSpans.length;
            sp = allSpeechSpans[plainSpanIdx];
            plainSpanOff = sp.start;
          }
          aClip = sp.clip;
          const maxA = Math.max(0.6, aClip.duration || 5);
          aSrcStart = Number(Math.min(Math.max(0, maxA - Math.min(maxA, durEst)), Math.max(0, plainSpanOff)).toFixed(2));
          plainSpanOff += durEst;
        }

        if (!rawT) return;
        if (hasAbortMarker(rawT)) {
          dropped.push({ clip: aClip.name, reason: `Bỏ đoạn nói lại ("${rawT.slice(0, 40)}")` });
          return;
        }
        let cleanT = rawT;
        let fCnt = 0;
        if (EditorLo.EditorialQC && typeof EditorLo.EditorialQC.cleanVietnameseFillersText === 'function') {
          const r = EditorLo.EditorialQC.cleanVietnameseFillersText(rawT);
          cleanT = r.cleaned || '';
          fCnt = (r.removed || []).length;
        }
        if (cleanT.length < 2) {
          dropped.push({ clip: aClip.name, reason: `Bỏ từ đệm ("${rawT.slice(0, 35)}")` });
          return;
        }
        rawItems.push({
          ...it,
          aClip,
          aSrcStart,
          rawText: rawT,
          text: cleanT,
          fillerCount: fCnt,
          duration: durEst,
          isDemo: isLiveDemoText(cleanT),
          hookScore: scoreHookPotential(cleanT, durEst),
          tags: []
        });
      });

      const kept = [];
      let i = 0;
      while (i < rawItems.length) {
        const cluster = [rawItems[i]];
        let j = i + 1;
        while (j < rawItems.length && j - i <= 3) {
          if (cluster.some((c) => similarity(c.text, rawItems[j].text) >= 0.55)) {
            cluster.push(rawItems[j]);
            j++;
          } else break;
        }
        if (cluster.length === 1) {
          kept.push(cluster[0]);
        } else {
          let bestIdx = 0, bestSc = -9999;
          cluster.forEach((c, ci) => {
            const wc = c.text.split(/\s+/).length;
            const sc = (wc >= 5 ? 25 : 0) + Math.min(20, wc * 2) + ci * 14 - c.fillerCount * 12;
            if (sc > bestSc) { bestSc = sc; bestIdx = ci; }
          });
          cluster[bestIdx].tags.push(`Chọn take tốt nhất #${bestIdx + 1}/${cluster.length}`);
          kept.push(cluster[bestIdx]);
          cluster.forEach((c, ci) => {
            if (ci !== bestIdx) dropped.push({ clip: c.aClip.name, reason: `Bỏ take lặp ("${c.rawText.slice(0, 40)}")` });
          });
        }
        i = j;
      }

      // 2. Strip opening greeting boilerplate if >=3 sentences remain
      while (kept.length >= 3 && isGreetingBoilerplate(kept[0].text)) {
        const g = kept.shift();
        dropped.push({ clip: g.aClip.name, reason: `Bỏ câu chào rườm ("${g.rawText.slice(0, 40)}")` });
      }

      // 3. Assign story roles
      kept.forEach((it, idx) => {
        it.storyRole = classifyRole(it.text, idx, kept.length, it.isDemo);
      });

      // 4. Clause-aware Cold-open Hook ONLY for Review / Am thuc (Vlog stays strictly chronological!)
      if (allowColdOpen && kept.length >= 3) {
        const firstSc = kept[0].hookScore;
        let bestIdx = -1, bestSc = firstSc + 14;
        for (let k = 1; k < kept.length; k++) {
          if (kept[k].storyRole === 'cta') continue;
          if (kept[k].hookScore >= 42 && kept[k].hookScore > bestSc) {
            bestSc = kept[k].hookScore;
            bestIdx = k;
          }
        }
        if (bestIdx > 0 && ((firstSc < 35 && bestSc >= 48) || (firstSc < 60 && bestSc >= 70 && bestSc >= firstSc + 15))) {
          const estTotalSec = kept.reduce((acc, x) => acc + (Number(x.duration) || 2), 0);
          const trimmed = trimColdOpenClause(kept[bestIdx].text, kept[bestIdx].duration);
          const co = {
            ...kept[bestIdx],
            text: trimmed.text,
            duration: trimmed.duration,
            storyRole: 'hook',
            coldOpen: true,
            tags: [estTotalSec < 35
              ? `Cold-open Hook (${bestSc}đ) đưa lên mở đầu trọn câu (không lặp lại)`
              : `Cold-open Hook (${bestSc}đ) kéo lên đầu theo ranh giới mệnh đề`]
          };
          if (estTotalSec < 35) kept.splice(bestIdx, 1);
          kept[0].storyRole = 'context';
          kept.unshift(co);
        }
      }

      // 5. Place A-roll + Semantic B-roll overlays (clamped to cleanWindow, keeping continuous A-roll voice!)
      let prevMediaId = null;
      let prevRole = '';
      let prevZoom = 1.0;
      let lastBrollEnd = -1;
      let lastBrollMediaId = null;

      kept.forEach((item, idx) => {
        const aClip = item.aClip || orderedA[0];
        const maxA = Math.max(0.6, aClip.duration || 5);
        const dur = Number(Math.min(maxA, Math.max(0.6, item.duration)).toFixed(2));
        const aSrcStart = Number(Math.min(Math.max(0, maxA - dur), Math.max(0, Number(item.aSrcStart) || 0)).toFixed(2));

        const role = item.storyRole;
        const canOverlayBroll = (
          bRollPool.length > 0
          && role !== 'hook'
          && role !== 'cta'
          && !item.isDemo
          && cursor >= 2.2
          && idx < kept.length - 1
          && cursor >= lastBrollEnd + 1.0
        );

        let placedBroll = false;
        if (canOverlayBroll) {
          const freshPool = bRollPool.filter((itB) => pickCleanWindow(itB.media, Math.min(dur, 3.4), itB.timesUsed, itB.usedRanges, false) !== null);
          const matched = matchSemanticBroll(item.text, freshPool, lastBrollMediaId, true);
          if (matched) {
            const win = pickCleanWindow(matched.item.media, Math.min(dur, 3.4), matched.item.timesUsed, matched.item.usedRanges, false);
            if (win && win.dur >= 1.0) {
              const bDur = Number(Math.min(dur, win.dur).toFixed(2));
              const remDur = Number((dur - bDur).toFixed(2));
              const visMedia = matched.item.media;
              const hitLbl = matched.hits.length ? `khớp từ khóa '${matched.hits.join(', ')}'` : `ghim ưu tiên (${Math.round(matched.item.quality)}đ)`;
              const bReason = item.tags.concat([`B-roll ${hitLbl} · giữ tiếng thoại A-roll`]).join(' · ');
              const textRole = isFreePack ? 'emphasis_caption'
                : (NUM_RE.test(item.text) ? 'stat_metric' : 'emphasis_caption');
              const chosenSfx = pickEventSfx(state, role === 'twist' ? 'impact' : 'swish', cursor, lastSfxSec) || 'none';
              if (chosenSfx !== 'none') lastSfxSec = cursor;
              const kws = (EditorLo.EditorialQC && EditorLo.EditorialQC.extractVietnameseKeywords(item.text, 2)) || [];

              scenes.push({
                id: uid(),
                mediaId: visMedia.id,
                sourceStart: win.start,
                audioMediaId: aClip.id,
                audioSourceStart: aSrcStart,
                start: Number(cursor.toFixed(2)),
                duration: bDur,
                subtitle: item.text,
                keywords: kws,
                textRole,
                storyRole: role,
                bgmDropout: role === 'twist',
                sfxLevel: role === 'twist' ? 'hit' : 'soft',
                coldOpen: Boolean(item.coldOpen),
                _semanticHits: matched.hits,
                editReason: bReason,
                sfx: chosenSfx,
                transition: 'none',
                zoom: 1.0,
                mute: Boolean(state.muteOriginalAudio),
                volume: state.muteOriginalAudio ? 0.0 : 1.0,
                fadeMs: 30,
                track: 'b_roll'
              });
              matched.item.timesUsed++;
              matched.item.usedRanges.push({ start: win.start, end: Number((win.start + bDur).toFixed(2)) });
              cursor += bDur;
              lastBrollEnd = cursor;
              lastBrollMediaId = visMedia.id;
              prevMediaId = visMedia.id;
              prevRole = role;
              prevZoom = 1.0;

              // If A-roll sentence continues past B-roll cleanWindow, seamlessly return to A-roll for the remainder!
              if (remDur >= 0.6) {
                scenes.push({
                  id: uid(),
                  mediaId: aClip.id,
                  sourceStart: Number((aSrcStart + bDur).toFixed(2)),
                  audioMediaId: aClip.id,
                  audioSourceStart: Number((aSrcStart + bDur).toFixed(2)),
                  start: Number(cursor.toFixed(2)),
                  duration: remDur,
                  subtitle: item.text,
                  keywords: kws,
                  textRole,
                  storyRole: role,
                  coldOpen: false,
                  _semanticHits: [],
                  editReason: `Quay lại mặt Host trọn câu (${role.toUpperCase()})`,
                  sfx: 'none',
                  transition: 'none',
                  zoom: 1.0,
                  mute: Boolean(state.muteOriginalAudio),
                  volume: state.muteOriginalAudio ? 0.0 : 1.0,
                  fadeMs: 30,
                  track: 'a_roll'
                });
                cursor += remDur;
                prevMediaId = aClip.id;
              }
              placedBroll = true;
            }
          }
        }

        if (!placedBroll) {
          const reasonParts = item.tags.slice();
          reasonParts.push(`Vai trò ${role.toUpperCase()}`);
          if (item.isDemo) reasonParts.push('Giữ mặt Host (đang demo)');

          const isJumpCut = (prevMediaId === aClip.id && !item.coldOpen);
          const zoom = isJumpCut ? (prevZoom <= 1.01 ? 1.07 : 1.0) : 1.0;
          if (isJumpCut && zoom > 1.01) reasonParts.push('Zoom 107% che jump-cut');

          const trans = (idx === 1 && kept[0].coldOpen)
            ? chapterTrans
            : ((idx > 0 && role !== prevRole && (role === 'value' || role === 'cta') && !isJumpCut) ? chapterTrans : 'none');

          const textRole = isFreePack ? 'emphasis_caption'
            : (role === 'hook' ? 'hook_title'
              : (role === 'cta' ? 'cta_badge'
                : ((role === 'twist' || NUM_RE.test(item.text)) ? 'stat_metric' : 'emphasis_caption')));

          let wantedSfx = 'none';
          let sfxLevel = 'accent';
          if (role === 'hook' && idx === 0) { wantedSfx = 'pop'; sfxLevel = 'accent'; }
          else if (role === 'twist') { wantedSfx = 'impact'; sfxLevel = 'hit'; }
          else if (idx === 1 && kept[0].coldOpen) { wantedSfx = 'whoosh'; sfxLevel = 'soft'; }
          else if (textRole === 'stat_metric') { wantedSfx = 'ding'; sfxLevel = 'accent'; }
          else if (role === 'cta') { wantedSfx = 'pop'; sfxLevel = 'soft'; }

          const chosenSfx = pickEventSfx(state, wantedSfx, cursor, lastSfxSec) || 'none';
          if (chosenSfx !== 'none') lastSfxSec = cursor;

          const kws = (EditorLo.EditorialQC && EditorLo.EditorialQC.extractVietnameseKeywords(item.text, 2)) || [];
          scenes.push({
            id: uid(),
            mediaId: aClip.id,
            sourceStart: aSrcStart,
            audioMediaId: aClip.id,
            audioSourceStart: aSrcStart,
            start: Number(cursor.toFixed(2)),
            duration: dur,
            subtitle: item.text,
            keywords: kws,
            textRole,
            storyRole: role,
            bgmDropout: role === 'twist',
            sfxLevel,
            coldOpen: Boolean(item.coldOpen),
            _semanticHits: [],
            editReason: reasonParts.join(' · '),
            sfx: chosenSfx,
            transition: trans,
            zoom,
            mute: Boolean(state.muteOriginalAudio),
            volume: state.muteOriginalAudio ? 0.0 : 1.0,
            fadeMs: 30,
            track: 'a_roll'
          });
          cursor += dur;
          prevMediaId = aClip.id;
          prevRole = role;
          prevZoom = zoom;
        }
      });

      return { scenes, receipt: computeReceipt(scenes, dropped, 'smart_mobile_script', pack.id) };
    }

    // -------------------------------------------------------------------------
    // MODE B: NO-SCRIPT VOICE A-ROLL + B-ROLL OVERLAY (VAD phrase boundaries, clamped cleanWindow!)
    // -------------------------------------------------------------------------
    const aRollClips = state.muteOriginalAudio
      ? []
      : usablePool.filter((m) => m.type === 'video' && speechMap && speechMap[m.id] && speechMap[m.id].hasSpeech);
    const bRollClips = usablePool.filter((m) => !aRollClips.includes(m));

    if (aRollClips.length > 0) {
      const bRollPool = buildBrollPool(bRollClips);
      const orderedA = aRollClips.slice().sort((a, b) => (Number(a.lastModified || 0) - Number(b.lastModified || 0)) || String(a.name || '').localeCompare(String(b.name || '')));
      const phraseSegs = [];

      orderedA.forEach((am) => {
        const ranges = (speechMap[am.id] && speechMap[am.id].keepRanges && speechMap[am.id].keepRanges.length)
          ? speechMap[am.id].keepRanges
          : [{ start: 0, end: am.duration || 4 }];
        ranges.forEach((r) => {
          const len = (r.end || 0) - (r.start || 0);
          if (len < 0.45) return;
          if (len > 5.8 && bRollPool.length > 0) {
            const mid = r.start + len * 0.5;
            phraseSegs.push({ media: am, start: r.start, dur: mid - r.start });
            phraseSegs.push({ media: am, start: mid, dur: r.end - mid });
          } else {
            phraseSegs.push({ media: am, start: r.start, dur: len });
          }
        });
      });

      const totalSpeechDur = phraseSegs.reduce((a, b) => a + b.dur, 0);
      let prevMediaId = null;
      let prevZoom = 1.0;
      let lastBrollEnd = -1;
      let lastBrollId = null;

      phraseSegs.forEach((seg, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === phraseSegs.length - 1 && phraseSegs.length > 1;
        const role = isFirst ? 'hook' : (isLast ? 'cta' : 'value');
        const dur = Number(Math.max(0.45, seg.dur).toFixed(2));
        const aSrcStart = Number(seg.start.toFixed(2));

        const canBroll = (
          bRollPool.length > 0
          && !isFirst
          && !isLast
          && cursor >= 2.5
          && (totalSpeechDur - cursor) >= 2.2
          && dur >= 1.5
          && cursor >= lastBrollEnd + 1.2
        );

        let placedB = false;
        if (canBroll) {
          const ovDur = Math.min(dur, 3.2);
          const freshPool = bRollPool.filter((itB) => pickCleanWindow(itB.media, ovDur, itB.timesUsed, itB.usedRanges, false) !== null);
          const matched = matchSemanticBroll(seg.media.name || '', freshPool, lastBrollId, false);
          if (matched) {
            const win = pickCleanWindow(matched.item.media, ovDur, matched.item.timesUsed, matched.item.usedRanges, false);
            if (win && win.dur >= 1.1) {
              // Strictly clamp B-roll duration to win.dur so it NEVER overruns cleanWindow.end!
              const bDur = Number(Math.min(dur, win.dur).toFixed(2));
              const remDur = Number((dur - bDur).toFixed(2));
              const visMedia = matched.item.media;
              const chosenSfx = pickEventSfx(state, 'swish', cursor, lastSfxSec) || 'none';
              if (chosenSfx !== 'none') lastSfxSec = cursor;
              scenes.push({
                id: uid(),
                mediaId: visMedia.id,
                sourceStart: win.start,
                audioMediaId: seg.media.id,
                audioSourceStart: aSrcStart,
                start: Number(cursor.toFixed(2)),
                duration: bDur,
                subtitle: '',
                textRole: 'emphasis_caption',
                storyRole: role,
                _semanticHits: matched.hits,
                editReason: `B-roll chất lượng ${Math.round(matched.item.quality)}đ (${win.start}-${(win.start + bDur).toFixed(1)}s) · giữ nguyên thoại A-roll`,
                sfx: chosenSfx,
                transition: 'none',
                zoom: 1.0,
                mute: Boolean(state.muteOriginalAudio),
                volume: state.muteOriginalAudio ? 0.0 : 1.0,
                fadeMs: 30,
                track: 'b_roll'
              });
              matched.item.timesUsed++;
              matched.item.usedRanges.push({ start: win.start, end: Number((win.start + bDur).toFixed(2)) });
              cursor += bDur;
              lastBrollEnd = cursor;
              lastBrollId = visMedia.id;
              prevMediaId = visMedia.id;
              prevZoom = 1.0;

              if (remDur >= 0.55) {
                scenes.push({
                  id: uid(),
                  mediaId: seg.media.id,
                  sourceStart: Number((aSrcStart + bDur).toFixed(2)),
                  audioMediaId: seg.media.id,
                  audioSourceStart: Number((aSrcStart + bDur).toFixed(2)),
                  start: Number(cursor.toFixed(2)),
                  duration: remDur,
                  subtitle: '',
                  textRole: 'emphasis_caption',
                  storyRole: role,
                  _semanticHits: [],
                  editReason: 'Quay lại mặt người nói tiếp nối mạch thoại VAD',
                  sfx: 'none',
                  transition: 'none',
                  zoom: 1.0,
                  mute: Boolean(state.muteOriginalAudio),
                  volume: state.muteOriginalAudio ? 0.0 : 1.0,
                  fadeMs: 30,
                  track: 'a_roll'
                });
                cursor += remDur;
                prevMediaId = seg.media.id;
              }
              placedB = true;
            }
          }
        }

        if (!placedB) {
          let reason = isFirst ? 'Hook mở đầu · giữ mặt người nói (cắt theo nhịp thở VAD)'
            : (isLast ? 'Đoạn kết CTA · giữ mặt người nói' : 'Giữ trọn câu nói theo ranh giới im lặng VAD');
          const isJumpCut = (prevMediaId === seg.media.id);
          const zoom = isJumpCut ? (prevZoom <= 1.01 ? 1.07 : 1.0) : 1.0;
          if (isJumpCut && zoom > 1.01) reason += ' · Zoom 107% che jump-cut';

          const wantedSfx = isFirst ? 'pop' : (isLast ? 'pop' : 'none');
          const chosenSfx = pickEventSfx(state, wantedSfx, cursor, lastSfxSec) || 'none';
          if (chosenSfx !== 'none') lastSfxSec = cursor;

          scenes.push({
            id: uid(),
            mediaId: seg.media.id,
            sourceStart: aSrcStart,
            audioMediaId: seg.media.id,
            audioSourceStart: aSrcStart,
            start: Number(cursor.toFixed(2)),
            duration: dur,
            subtitle: '',
            textRole: isFirst ? 'hook_title' : (isLast ? 'cta_badge' : 'emphasis_caption'),
            storyRole: role,
            _semanticHits: [],
            editReason: reason,
            sfx: chosenSfx,
            transition: (isLast && !isJumpCut) ? chapterTrans : 'none',
            zoom,
            mute: Boolean(state.muteOriginalAudio),
            volume: state.muteOriginalAudio ? 0.0 : 1.0,
            fadeMs: 30,
            track: 'a_roll'
          });
          cursor += dur;
          prevMediaId = seg.media.id;
          prevZoom = zoom;
        }
      });

      return { scenes, receipt: computeReceipt(scenes, dropped, 'smart_mobile_voice', pack.id) };
    }

    // -------------------------------------------------------------------------
    // MODE C: VISUAL / SILENT MONTAGE (Chronological + Cold-Open Hero ONLY for Review/Am thuc)
    // -------------------------------------------------------------------------
    const chronological = usablePool.slice().sort((a, b) => (Number(a.lastModified || 0) - Number(b.lastModified || 0)) || String(a.name || '').localeCompare(String(b.name || '')));
    const storyList = [];
    if (allowColdOpen && chronological.length >= 2) {
      const hero = chronological.slice().sort((a, b) => {
        const pd = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
        if (pd !== 0) return pd;
        return ((b._brollQuality && b._brollQuality.avgScore) || 65) - ((a._brollQuality && a._brollQuality.avgScore) || 65);
      })[0];
      if (hero.id !== chronological[0].id) {
        storyList.push({ media: hero, role: 'hook', coldOpen: true, reason: `Cold-open cảnh đẹp nhất (${Math.round((hero._brollQuality && hero._brollQuality.avgScore) || 75)}đ)` });
        chronological.forEach((m) => {
          if (m.id !== hero.id) storyList.push({ media: m, role: 'value', coldOpen: false, reason: 'Mạch thời gian quay · đoạn mượt nhất' });
        });
      } else {
        chronological.forEach((m, idx) => {
          storyList.push({ media: m, role: idx === 0 ? 'hook' : (idx === chronological.length - 1 ? 'ending' : 'value'), coldOpen: false, reason: idx === 0 ? 'Cảnh mở đầu sắc nét' : 'Mạch thời gian quay' });
        });
      }
    } else {
      chronological.forEach((m, idx) => {
        storyList.push({ media: m, role: idx === 0 ? 'hook' : (idx === chronological.length - 1 ? 'ending' : 'value'), coldOpen: false, reason: 'Giữ đúng thứ tự thời gian quay' });
      });
    }

    const beatMarks = Array.isArray(state._beatCutDurs) && state._beatCutDurs.length ? state._beatCutDurs : null;
    storyList.forEach((entry, idx) => {
      const isLast = idx === storyList.length - 1 && storyList.length > 1;
      const role = isLast ? 'ending' : entry.role;
      const qScore = (entry.media._brollQuality && entry.media._brollQuality.avgScore) || 70;
      const targetDur = beatMarks ? beatMarks[idx % beatMarks.length]
        : (role === 'hook' ? 1.85 : (role === 'ending' ? 2.9 : (qScore >= 82 ? 2.4 : 1.9)));
      const win = pickCleanWindow(entry.media, targetDur, 0, null, true) || { start: 0, dur: Math.min(2.4, entry.media.duration || 2.0) };
      const dur = Number(Math.max(0.8, win.dur).toFixed(2));
      const trans = (idx === 1 && storyList[0].coldOpen) ? chapterTrans : 'none';
      const wantedSfx = (idx === 1 && storyList[0].coldOpen) ? 'whoosh' : (idx === 0 ? 'pop' : 'none');
      const chosenSfx = pickEventSfx(state, wantedSfx, cursor, lastSfxSec) || 'none';
      if (chosenSfx !== 'none') lastSfxSec = cursor;

      scenes.push({
        id: uid(),
        mediaId: entry.media.id,
        sourceStart: win.start,
        audioMediaId: entry.media.id,
        audioSourceStart: win.start,
        start: Number(cursor.toFixed(2)),
        duration: dur,
        subtitle: '',
        textRole: role === 'hook' ? 'hook_title' : (role === 'ending' ? 'cta_badge' : 'emphasis_caption'),
        storyRole: role,
        coldOpen: entry.coldOpen,
        editReason: beatMarks ? `${entry.reason} · khớp beat nhạc` : entry.reason,
        sfx: chosenSfx,
        transition: trans,
        zoom: role === 'hook' || role === 'ending' ? 1.04 : 1.0,
        mute: Boolean(state.muteOriginalAudio),
        volume: state.muteOriginalAudio ? 0.0 : 0.8,
        fadeMs: 30,
        track: 'a_roll'
      });
      cursor += dur;
    });

    return { scenes, receipt: computeReceipt(scenes, dropped, 'smart_mobile_montage', pack.id) };
  }

  function refineMobileScenes(scenes, state, engineLabel = 'gemini+smart_guard') {
    let list = Array.isArray(scenes) ? scenes.map((s) => ({ ...s })) : [];
    const dropped = [];
    const mediaMap = new Map(((state && state.media) || []).map((m) => [m.id, m]));

    if (EditorLo.EditorialQC && list.length) {
      const dw = EditorLo.EditorialQC.applyDeadWeightTrimToScenes(list);
      list = dw.scenes || list;
      const removedCnt = Number(dw.removedScenes || 0);
      if (removedCnt > 0) dropped.push({ clip: 'Timeline', reason: `Loại ${removedCnt} take lặp / đoạn thừa` });
    }

    // Estimate total duration for Hook/CTA protection
    const estTotal = list.reduce((acc, s) => acc + Math.max(0.45, Number(s.duration) || 1.5), 0);
    const hasAroll = list.some((s) => (s.track || 'a_roll') !== 'b_roll');
    let lastSfxSec = -10;
    let cursor = 0;
    let prevMediaId = null;
    let prevZoom = 1.0;
    const refined = [];

    list.forEach((sc, idx) => {
      const dur = Number(Math.max(0.45, Number(sc.duration) || 1.5).toFixed(2));
      const m = mediaMap.get(sc.mediaId);
      const isB = sc.track === 'b_roll';
      const isLast = idx === list.length - 1 && list.length > 2;
      const role = sc.storyRole || (idx === 0 ? 'hook' : (isLast ? 'cta' : (isB ? 'broll' : 'value')));
      const out = { ...sc, storyRole: role };

      if (!out.locked) {
        // Guardrail 1: Drop excluded or low-quality shaky B-roll (or revert to A-roll voice clip if carrying speech)
        if (isB && m && !m.pinned && (m.excluded || (m._brollQuality && m._brollQuality.rejected))) {
          if (out.audioMediaId && out.audioMediaId !== out.mediaId) {
            out.mediaId = out.audioMediaId;
            out.sourceStart = Number(out.audioSourceStart || 0);
            out.track = 'a_roll';
            out.editReason = 'Chuyển về mặt Host (B-roll mờ/bị loại)';
            dropped.push({ clip: m.name, reason: 'Gỡ B-roll mờ/bị loại khỏi lớp phủ' });
          } else {
            dropped.push({ clip: m.name, reason: 'Loại cảnh B-roll mờ/bị loại' });
            return;
          }
        }
        // Guardrail 2: Protect Hook (<2.5s), CTA (last 2.0s), and Live-Demo speech from B-roll covering speaker face
        const protectHost = hasAroll && out.track === 'b_roll' && (
          (cursor < 2.5 && estTotal > 5.0)
          || (estTotal > 7.0 && cursor >= estTotal - 2.0)
          || isLiveDemoText(out.subtitle || '')
        );
        if (protectHost && out.audioMediaId && out.audioMediaId !== out.mediaId) {
          out.mediaId = out.audioMediaId;
          out.sourceStart = Number(out.audioSourceStart || 0);
          out.track = 'a_roll';
          out.editReason = 'Giữ mặt Host (bảo vệ Hook/Demo/CTA)';
          dropped.push({ clip: (m && m.name) || 'B-roll', reason: 'Gỡ B-roll che mặt ở Hook/Demo/CTA' });
        }
        // Guardrail 3: Clamp B-roll duration to media duration so it never freezes past EOF
        const curM = mediaMap.get(out.mediaId);
        if (curM && curM.type === 'video' && curM.duration > 0) {
          const maxAvail = Math.max(0.45, curM.duration - (Number(out.sourceStart) || 0));
          if (out.track === 'b_roll' && dur > maxAvail + 0.05) {
            out.duration = Number(maxAvail.toFixed(2));
          }
        }
        // Guardrail 4: Jump-cut punch-in zoom on consecutive same-clip A-roll cuts
        if (out.track !== 'b_roll' && prevMediaId === out.mediaId && Number(out.zoom || 1) === 1 && !out.coldOpen) {
          out.zoom = prevZoom <= 1.01 ? 1.07 : 1.0;
        }
      }

      const finalDur = Number(Math.max(0.45, Number(out.duration) || dur).toFixed(2));
      const kws = (EditorLo.EditorialQC && EditorLo.EditorialQC.extractVietnameseKeywords(out.subtitle || '', 2)) || [];
      let sfxVal = out.sfx || 'none';
      if (state.sfxMode === 'none' || !state.enableSfx) {
        sfxVal = 'none';
      } else if (sfxVal !== 'none') {
        if (cursor - lastSfxSec < 3.5) sfxVal = 'none';
        else lastSfxSec = cursor;
      }

      out.start = Number(cursor.toFixed(2));
      out.duration = finalDur;
      out.keywords = kws;
      out.sfx = sfxVal;
      out.editReason = out.editReason || 'Đã kiểm duyệt bởi Smart Guard';

      refined.push(out);
      cursor += finalDur;
      prevMediaId = out.mediaId;
      prevZoom = Number(out.zoom || 1);
    });

    const receipt = computeReceipt(refined, dropped, engineLabel, state.themePackId || 'auto');
    return { scenes: refined, receipt };
  }

  EditorLo.SmartEditor = {
    buildSmartTimeline,
    refineMobileScenes,
    computeReceipt
  };
})(typeof window !== 'undefined' ? window : globalThis);
