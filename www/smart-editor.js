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

  function scoreHookPotential(text, durSec) {
    const noAcc = normTokensNoAccent(text).join(' ');
    if (!noAcc) return 0;
    let sc = 10;
    if (String(text).includes('?') || HOOK_MARKERS.some((h) => noAcc.includes(h))) sc += 30;
    if (NUM_RE.test(noAcc)) sc += 22;
    const kws = (EditorLo.EditorialQC && EditorLo.EditorialQC.extractVietnameseKeywords(text, 3)) || [];
    sc += Math.min(22, kws.length * 11);
    if (durSec >= 1.2 && durSec <= 3.6) sc += 10;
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
    if (isDemo) return 'proof';
    if (NUM_RE.test(noAcc)) return 'value';
    if (idx === 1 && total >= 4) return 'context';
    return 'value';
  }

  function allowColdOpenForTheme(themePackId) {
    const id = String(themePackId || 'auto').toLowerCase();
    return id === 'auto' || id === 'review' || id === 'am_thuc' || id === 'food_silent';
  }

  function pickCleanWindow(m, targetDur, timesUsed = 0) {
    const fullDur = Math.max(0.6, Number(m.duration) || 4.0);
    if (m.type === 'image') return { start: 0, dur: Math.min(3.0, targetDur) };
    const bq = m._brollQuality;
    if (bq && bq.analyzed && bq.cleanWindows && bq.cleanWindows.length) {
      const cw = bq.cleanWindows[Math.min(timesUsed, bq.cleanWindows.length - 1)];
      const avail = Math.max(0.6, cw.end - cw.start);
      let st = cw.start;
      if (timesUsed > 0 && avail >= targetDur * 2) {
        st = cw.start + Math.min(avail - targetDur, targetDur + 0.3);
      }
      return {
        start: Number(st.toFixed(2)),
        dur: Number(Math.min(cw.end - st, Math.max(1.2, targetDur)).toFixed(2))
      };
    }
    const safeHead = fullDur >= targetDur + 1.2 ? 0.45 : (fullDur >= targetDur + 0.6 ? 0.25 : 0);
    const safeTail = fullDur >= targetDur + 1.0 ? 0.35 : 0;
    const usable = Math.max(0.6, fullDur - safeHead - safeTail);
    const st = (timesUsed > 0 && usable >= targetDur * 2) ? (safeHead + targetDur + 0.25) : safeHead;
    return {
      start: Number(Math.min(Math.max(0, fullDur - 0.8), st).toFixed(2)),
      dur: Number(Math.min(Math.max(0.6, fullDur - st - safeTail), targetDur).toFixed(2))
    };
  }

  function buildBrollPool(clips) {
    return clips.map((m) => {
      const toks = splitFilenameTokens(m.name || '');
      const { content, concepts } = expandConcepts(toks);
      const q = (m._brollQuality && typeof m._brollQuality.avgScore === 'number') ? m._brollQuality.avgScore : 72;
      return { media: m, content, concepts, quality: q, timesUsed: 0 };
    });
  }

  function matchSemanticBroll(text, pool, lastMediaId) {
    if (!pool.length) return null;
    const { content: spC, concepts: spK } = expandConcepts(normTokensNoAccent(text));
    let best = null;
    let bestScore = -999;
    let bestHits = [];

    for (const item of pool) {
      if (item.media.id === lastMediaId && pool.length > 1) continue;
      const direct = [...spC].filter((x) => item.content.has(x));
      const conc = [...spK].filter((x) => item.concepts.has(x));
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
      // All clips flagged (e.g. handheld shoot or dark/minimal scenes): keep all sorted by stability rather than collapsing to 1 clip!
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
    // MODE A: SCRIPTED / SRT (Best-take selection + Story Roles + Semantic B-Roll + Continuous Voice!)
    // -------------------------------------------------------------------------
    if (!useThemeOnly) {
      const speechClips = usablePool.filter((m) => m.type === 'video' && speechMap && speechMap[m.id] && speechMap[m.id].hasSpeech);
      const sortedA = (speechClips.length ? speechClips : usablePool).slice().sort((a, b) => (b.duration || 0) - (a.duration || 0));
      const mainClip = sortedA[0];
      const bRollPool = buildBrollPool(usablePool.filter((v) => v.id !== mainClip.id));

      // 1. Clean fillers + dedup repeat takes
      const rawItems = [];
      parsedScript.items.forEach((it) => {
        const rawT = String(it.text || '').trim();
        if (!rawT) return;
        if (hasAbortMarker(rawT)) {
          dropped.push({ clip: mainClip.name, reason: `Bỏ đoạn nói lại ("${rawT.slice(0, 40)}")` });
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
          dropped.push({ clip: mainClip.name, reason: `Bỏ từ đệm ("${rawT.slice(0, 35)}")` });
          return;
        }
        rawItems.push({
          ...it,
          rawText: rawT,
          text: cleanT,
          fillerCount: fCnt,
          duration: Math.max(0.7, Number(it.duration) || 2.4),
          isDemo: isLiveDemoText(cleanT),
          hookScore: scoreHookPotential(cleanT, Number(it.duration) || 2.4),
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
            if (ci !== bestIdx) dropped.push({ clip: mainClip.name, reason: `Bỏ take lặp ("${c.rawText.slice(0, 40)}")` });
          });
        }
        i = j;
      }

      // 2. Strip opening greeting boilerplate if >=3 sentences remain
      while (kept.length >= 3 && isGreetingBoilerplate(kept[0].text)) {
        const g = kept.shift();
        dropped.push({ clip: mainClip.name, reason: `Bỏ câu chào rườm ("${g.rawText.slice(0, 40)}")` });
      }

      // 3. Assign story roles
      kept.forEach((it, idx) => {
        it.storyRole = classifyRole(it.text, idx, kept.length, it.isDemo);
      });

      // 4. Cold-open Hook ONLY for Review / Am thuc (Vlog stays strictly chronological!)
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
          const co = {
            ...kept[bestIdx],
            duration: Math.min(3.5, kept[bestIdx].duration),
            storyRole: 'hook',
            coldOpen: true,
            tags: [`Cold-open Hook (${bestSc}đ) kéo lên đầu <=3.5s`]
          };
          kept[0].storyRole = 'context';
          kept.unshift(co);
        }
      }

      // 5. Place A-roll + Semantic B-roll overlays (keeping continuous A-roll voice underneath!)
      const speechRanges = (speechMap && speechMap[mainClip.id] && speechMap[mainClip.id].keepRanges) || [{ start: 0, end: mainClip.duration || 12 }];
      let spIdx = 0;
      let spOff = speechRanges[0] ? speechRanges[0].start : 0;
      let prevMediaId = null;
      let prevRole = '';
      let prevZoom = 1.0;
      let lastBrollEnd = -1;
      let lastBrollMediaId = null;

      kept.forEach((item, idx) => {
        const maxA = Math.max(0.6, mainClip.duration || 5);
        const dur = Number(Math.min(maxA, Math.max(0.6, item.duration)).toFixed(2));
        let aSrcStart = 0;
        if (parsedScript.mode === 'srt' && typeof item.start === 'number') {
          aSrcStart = Number(Math.min(Math.max(0, maxA - dur), item.start).toFixed(2));
        } else {
          const rng = speechRanges[spIdx % speechRanges.length] || { start: 0, end: maxA };
          if (spOff + dur > rng.end) { spIdx = (spIdx + 1) % speechRanges.length; spOff = speechRanges[spIdx].start; }
          aSrcStart = Number(Math.min(Math.max(0, maxA - dur), spOff).toFixed(2));
          if (!item.coldOpen) spOff += dur;
        }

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

        let visMedia = mainClip;
        let visSrcStart = aSrcStart;
        let track = 'a_roll';
        let semanticHits = [];
        let reasonParts = item.tags.slice();

        if (canOverlayBroll) {
          const matched = matchSemanticBroll(item.text, bRollPool, lastBrollMediaId);
          if (matched) {
            const win = pickCleanWindow(matched.item.media, dur, matched.item.timesUsed);
            visMedia = matched.item.media;
            visSrcStart = win.start;
            track = 'b_roll';
            semanticHits = matched.hits;
            matched.item.timesUsed++;
            lastBrollEnd = cursor + dur;
            lastBrollMediaId = visMedia.id;
            const hitLbl = semanticHits.length ? `khớp từ khóa '${semanticHits.join(', ')}'` : `chất lượng cao (${Math.round(matched.item.quality)}đ)`;
            reasonParts.push(`B-roll ${hitLbl} · giữ tiếng thoại A-roll`);
          }
        }

        if (track === 'a_roll') {
          reasonParts.push(`Vai trò ${role.toUpperCase()}`);
          if (item.isDemo) reasonParts.push('Giữ mặt Host (đang demo)');
        }

        const isJumpCut = (track === 'a_roll' && prevMediaId === mainClip.id && !item.coldOpen);
        const zoom = isJumpCut ? (prevZoom <= 1.01 ? 1.07 : 1.0) : 1.0;
        if (isJumpCut && zoom > 1.01) reasonParts.push('Zoom 107% che jump-cut');

        const trans = (idx === 1 && kept[0].coldOpen)
          ? chapterTrans
          : ((idx > 0 && role !== prevRole && (role === 'value' || role === 'cta') && track === 'a_roll' && !isJumpCut) ? chapterTrans : 'none');

        const textRole = isFreePack ? 'emphasis_caption'
          : (role === 'hook' ? 'hook_title'
            : (role === 'cta' ? 'cta_badge'
              : (NUM_RE.test(item.text) ? 'stat_metric' : 'emphasis_caption')));

        let wantedSfx = 'none';
        if (role === 'hook' && idx === 0) wantedSfx = 'pop';
        else if (idx === 1 && kept[0].coldOpen) wantedSfx = 'whoosh';
        else if (track === 'b_roll') wantedSfx = 'swish';
        else if (textRole === 'stat_metric') wantedSfx = 'ding';
        else if (role === 'cta') wantedSfx = 'pop';

        const chosenSfx = pickEventSfx(state, wantedSfx, cursor, lastSfxSec) || 'none';
        if (chosenSfx !== 'none') lastSfxSec = cursor;

        const kws = (EditorLo.EditorialQC && EditorLo.EditorialQC.extractVietnameseKeywords(item.text, 2)) || [];
        scenes.push({
          id: uid(),
          mediaId: visMedia.id,
          sourceStart: visSrcStart,
          audioMediaId: mainClip.id,
          audioSourceStart: aSrcStart,
          start: Number(cursor.toFixed(2)),
          duration: dur,
          subtitle: item.text,
          keywords: kws,
          textRole,
          storyRole: role,
          coldOpen: Boolean(item.coldOpen),
          _semanticHits: semanticHits,
          editReason: reasonParts.join(' · '),
          sfx: chosenSfx,
          transition: trans,
          zoom,
          mute: Boolean(state.muteOriginalAudio),
          volume: state.muteOriginalAudio ? 0.0 : 1.0,
          fadeMs: 30,
          track
        });
        cursor += dur;
        prevMediaId = visMedia.id;
        prevRole = role;
        prevZoom = zoom;
      });

      return { scenes, receipt: computeReceipt(scenes, dropped, 'smart_mobile_script', pack.id) };
    }

    // -------------------------------------------------------------------------
    // MODE B: NO-SCRIPT VOICE A-ROLL + B-ROLL OVERLAY (VAD phrase boundaries, NOT 3.4s chops!)
    // -------------------------------------------------------------------------
    const aRollClips = state.muteOriginalAudio
      ? []
      : usablePool.filter((m) => m.type === 'video' && speechMap && speechMap[m.id] && speechMap[m.id].hasSpeech);
    const bRollClips = usablePool.filter((m) => !aRollClips.includes(m));

    if (aRollClips.length > 0) {
      const bRollPool = buildBrollPool(bRollClips);
      // Chronological order by file lastModified / name
      const orderedA = aRollClips.slice().sort((a, b) => (Number(a.lastModified || 0) - Number(b.lastModified || 0)) || String(a.name || '').localeCompare(String(b.name || '')));
      const phraseSegs = [];

      orderedA.forEach((am) => {
        const ranges = (speechMap[am.id] && speechMap[am.id].keepRanges && speechMap[am.id].keepRanges.length)
          ? speechMap[am.id].keepRanges
          : [{ start: 0, end: am.duration || 4 }];
        ranges.forEach((r) => {
          const len = (r.end || 0) - (r.start || 0);
          if (len < 0.45) return;
          // Respect natural VAD phrase boundaries; only split very long uninterrupted runs > 5.8s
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

        // Only place B-roll over middle talking segments (>2.5s Hook, before last 2.0s CTA, >=1.2s breathing gap)
        const canBroll = (
          bRollPool.length > 0
          && !isFirst
          && !isLast
          && cursor >= 2.5
          && (totalSpeechDur - cursor) >= 2.2
          && dur >= 1.5
          && cursor >= lastBrollEnd + 1.2
        );

        let visMedia = seg.media;
        let visSrcStart = Number(seg.start.toFixed(2));
        let track = 'a_roll';
        let semanticHits = [];
        let reason = isFirst ? 'Hook mở đầu · giữ mặt người nói (cắt theo nhịp thở VAD)'
          : (isLast ? 'Đoạn kết CTA · giữ mặt người nói' : 'Giữ trọn câu nói theo ranh giới im lặng VAD');

        if (canBroll) {
          const matched = matchSemanticBroll(seg.media.name || '', bRollPool, lastBrollId);
          if (matched) {
            const ovDur = Math.min(dur, 3.2);
            const win = pickCleanWindow(matched.item.media, ovDur, matched.item.timesUsed);
            if (win.dur >= 1.1) {
              visMedia = matched.item.media;
              visSrcStart = win.start;
              track = 'b_roll';
              semanticHits = matched.hits;
              matched.item.timesUsed++;
              lastBrollEnd = cursor + dur;
              lastBrollId = visMedia.id;
              reason = `B-roll chất lượng ${Math.round(matched.item.quality)}đ (${win.start}s) · giữ nguyên thoại A-roll`;
            }
          }
        }

        const isJumpCut = (track === 'a_roll' && prevMediaId === seg.media.id);
        const zoom = isJumpCut ? (prevZoom <= 1.01 ? 1.07 : 1.0) : 1.0;
        if (isJumpCut && zoom > 1.01) reason += ' · Zoom 107% che jump-cut';

        const wantedSfx = isFirst ? 'pop' : (track === 'b_roll' ? 'swish' : (isLast ? 'pop' : 'none'));
        const chosenSfx = pickEventSfx(state, wantedSfx, cursor, lastSfxSec) || 'none';
        if (chosenSfx !== 'none') lastSfxSec = cursor;

        scenes.push({
          id: uid(),
          mediaId: visMedia.id,
          sourceStart: visSrcStart,
          audioMediaId: seg.media.id,
          audioSourceStart: Number(seg.start.toFixed(2)),
          start: Number(cursor.toFixed(2)),
          duration: dur,
          subtitle: '',
          textRole: isFirst ? 'hook_title' : (isLast ? 'cta_badge' : 'emphasis_caption'),
          storyRole: role,
          _semanticHits: semanticHits,
          editReason: reason,
          sfx: chosenSfx,
          transition: (isLast && track === 'a_roll' && !isJumpCut) ? chapterTrans : 'none',
          zoom,
          mute: Boolean(state.muteOriginalAudio),
          volume: state.muteOriginalAudio ? 0.0 : 1.0,
          fadeMs: 30,
          track
        });
        cursor += dur;
        prevMediaId = visMedia.id;
        prevZoom = zoom;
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
      let targetDur = beatMarks ? beatMarks[idx % beatMarks.length]
        : (role === 'hook' ? 1.85 : (role === 'ending' ? 2.9 : (qScore >= 82 ? 2.4 : 1.9)));
      const win = pickCleanWindow(entry.media, targetDur, 0);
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
    if (EditorLo.EditorialQC && list.length) {
      const dw = EditorLo.EditorialQC.applyDeadWeightTrimToScenes(list);
      list = dw.scenes || list;
      if (dw.droppedCount > 0) dropped.push({ clip: 'Timeline', reason: `Loại ${dw.droppedCount} take lặp / đoạn thừa` });
    }
    let lastSfxSec = -10;
    let cursor = 0;
    list = list.map((sc, idx) => {
      const dur = Number(Math.max(0.45, Number(sc.duration) || 1.5).toFixed(2));
      const kws = (EditorLo.EditorialQC && EditorLo.EditorialQC.extractVietnameseKeywords(sc.subtitle || '', 2)) || [];
      let sfxVal = sc.sfx || 'none';
      if (state.sfxMode === 'none' || !state.enableSfx) {
        sfxVal = 'none';
      } else if (sfxVal !== 'none') {
        if (cursor - lastSfxSec < 3.5) {
          sfxVal = 'none';
        } else {
          lastSfxSec = cursor;
        }
      }
      const out = {
        ...sc,
        start: Number(cursor.toFixed(2)),
        duration: dur,
        keywords: kws,
        sfx: sfxVal,
        storyRole: sc.storyRole || (idx === 0 ? 'hook' : (idx === list.length - 1 && list.length > 2 ? 'cta' : (sc.track === 'b_roll' ? 'broll' : 'value'))),
        editReason: sc.editReason || 'Đã kiểm duyệt bởi Smart Guard'
      };
      cursor += dur;
      return out;
    });
    const receipt = computeReceipt(list, dropped, engineLabel, state.themePackId || 'auto');
    return { scenes: list, receipt };
  }

  EditorLo.SmartEditor = {
    buildSmartTimeline,
    refineMobileScenes,
    computeReceipt
  };
})(window);
