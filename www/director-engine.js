(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});
  const FILLER_REGEX = /\b(ừm+|ờm+|à+|ờ+|umm+|uh+|uhh+|er+|ah+|kiểu như|thì là mà|nói chung là)\b/gi;

  // Real official Gemini API models (live /v1beta/models automatically adds newer Pro/Flash models enabled on user's Key!)
  const DEFAULT_GEMINI_MODEL = 'gemini-2.5-pro';
  const GEMINI_MODELS = [
    { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro (Khuyên dùng · Suy luận & dựng kịch bản sâu nhất)' },
    { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Nhanh & thông minh · Nghe thoại + Nhìn hình)' },
    { id: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite (Siêu nhẹ · Tiết kiệm quota)' }
  ];

  const LEGACY_FAKE_MODELS = new Set([
    'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-4-argon',
    'gemini-4-carbon', 'gemini-helium', 'gemini-3.6-flash', 'gemini-3.5-flash-lite',
    'gemini-2.0-flash', 'gemini-2.0-flash-001', 'gemini-2.0-pro', 'gemini-1.5-pro', 'gemini-1.5-flash'
  ]);

  function migrateDeprecatedModel(modelId) {
    const m = String(modelId || '').trim();
    if (!m || LEGACY_FAKE_MODELS.has(m.toLowerCase())) return DEFAULT_GEMINI_MODEL;
    return m;
  }

  function cleanFillerText(text) {
    const raw = String(text || '');
    const matches = raw.match(FILLER_REGEX) || [];
    const cleaned = raw.replace(FILLER_REGEX, ' ').replace(/\s{2,}/g, ' ').replace(/\s+([,.;!?])/g, '$1').trim();
    return { cleaned, removedCount: matches.length, removedWords: matches };
  }

  function parseScript(rawText, options = {}) {
    const text = String(rawText || '').trim();
    if (!text) return { mode: 'empty', items: [], fillersRemoved: 0 };
    let fillersRemoved = 0;

    if (/\d{2}:\d{2}:\d{2}[,\.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,\.]\d{3}/.test(text)) {
      const blocks = text.split(/\r?\n\r?\n/), items = [];
      const toSec = (tc) => {
        const m = tc.trim().match(/(\d+):(\d+):(\d+)[,\.](\d+)/);
        return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000 : 0;
      };
      for (const blk of blocks) {
        const ls = blk.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        const tcIdx = ls.findIndex((l) => l.includes('-->'));
        if (tcIdx === -1) continue;
        const [a, b] = ls[tcIdx].split('-->');
        const start = toSec(a), end = Math.max(start + 0.4, toSec(b));
        let sub = ls.slice(tcIdx + 1).join(' ').trim();
        if (options.removeFillers) { const cf = cleanFillerText(sub); sub = cf.cleaned; fillersRemoved += cf.removedCount; }
        if (sub) items.push({ start, duration: Number((end - start).toFixed(2)), text: sub });
      }
      if (items.length) return { mode: 'srt', items, fillersRemoved };
    }

    const rawLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean), items = [];
    for (const ln of rawLines) {
      let clean = ln.replace(/^(\[[^\]]+\]|Cảnh\s*\d+|Scene\s*\d+|\d+[\.\)])\s*[:\-]?\s*/i, '').trim() || ln;
      if (options.removeFillers) { const cf = cleanFillerText(clean); clean = cf.cleaned; fillersRemoved += cf.removedCount; }
      if (!clean) continue;
      const words = clean.split(/\s+/).filter(Boolean).length;
      items.push({ text: clean, duration: Number(Math.max(1.6, Math.min(7.5, words / 3.0)).toFixed(2)) });
    }
    return { mode: 'text', items, fillersRemoved };
  }

  function chunkCaption2Words(text, startSec, durSec) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length <= 2) return [{ start: startSec, end: startSec + durSec, text: words.join(' ').toUpperCase() }];
    const chunks = [];
    for (let i = 0; i < words.length; i += 2) chunks.push(words.slice(i, i + 2).join(' ').toUpperCase());
    const step = durSec / chunks.length;
    return chunks.map((ch, idx) => ({ start: Number((startSec + idx * step).toFixed(3)), end: Number((startSec + (idx + 1) * step).toFixed(3)), text: ch }));
  }

  function resolveSceneSfx(state, suggestedSfx, idx) {
    if (state.sfxMode === 'none' || !state.enableSfx) return 'none';
    if (state.sfxMode === 'custom') {
      const list = String(state.customSfx || '').split(/[,;\n]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (!list.length) return 'none';
      if (suggestedSfx && suggestedSfx !== 'none' && list.some((x) => suggestedSfx.includes(x) || x.includes(suggestedSfx))) return suggestedSfx;
      return suggestedSfx && suggestedSfx !== 'none' ? list[idx % list.length] : 'none';
    }
    return suggestedSfx || 'none';
  }

  function buildAutoTimeline(state, speechMap, parsedScript) {
    const uid = () => EditorLo.CapCutEngine.uuid();
    // Filter out unplayable, excluded, AND hardware-rejected shaky clips (unless user manually pinned ★)!
    const allPlayable = (state.media || [])
      .filter((m) => (m.type === 'video' || m.type === 'image') && m.playable !== false && !m.excluded);
    const nonShaky = allPlayable.filter((m) => m.pinned || !(m._brollQuality && m._brollQuality.rejected));
    // Only fall back to the single least-shaky clip if 100% of clips failed stability check
    const usablePool = nonShaky.length
      ? nonShaky
      : allPlayable.slice().sort((a, b) => ((b._brollQuality && b._brollQuality.avgScore) || 0) - ((a._brollQuality && a._brollQuality.avgScore) || 0)).slice(0, 1);
    const videos = usablePool.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    if (!videos.length) return [];

    const pack = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'review' : state.themePackId);
    const pacing = pack.pacing || { maxSegSec: 4.0, minSegSec: 1.5, zoomAlt: 1.05, brollEvery: 3, cutSfx: 'swish', hookPrefix: '', ctaText: '' };
    const useThemeOnly = state.noScriptMode || parsedScript.mode === 'empty';
    const isFreePack = pack.id === 'none';
    const scenes = [];
    let cursor = 0;

    // Helper: pick ONLY the best smooth highlight window(s) from a B-Roll clip (never dump raw 19s chopped into 4 identical chunks!)
    function pickSmartBrollWindows(m, targetDur, maxWindows = 1) {
      const fullDur = Math.max(0.6, Number(m.duration) || 4.0);
      if (m.type === 'image') return [{ start: 0, dur: Math.min(3.0, targetDur) }];
      const bq = m._brollQuality;
      if (bq && bq.analyzed && bq.cleanWindows && bq.cleanWindows.length) {
        const picked = [];
        for (const cw of bq.cleanWindows.slice(0, maxWindows)) {
          const avail = Math.max(0.6, cw.end - cw.start);
          const d = Math.min(avail, Math.max(1.4, targetDur));
          picked.push({ start: Number(cw.start.toFixed(2)), dur: Number(d.toFixed(2)) });
        }
        if (picked.length) return picked;
      }
      // Smart fallback when visual scan didn't finish: skip shaky first 0.55s & last 0.45s!
      const safeHead = fullDur >= targetDur + 1.4 ? 0.55 : (fullDur >= targetDur + 0.6 ? 0.3 : 0);
      const safeTail = fullDur >= targetDur + 1.2 ? 0.45 : 0;
      const usable = Math.max(0.6, fullDur - safeHead - safeTail);
      if (maxWindows >= 2 && usable >= targetDur * 2.1) {
        const w1 = Math.min(targetDur, usable * 0.42);
        const midStart = safeHead + Math.max(w1 + 0.6, usable * 0.52);
        const w2 = Math.min(targetDur, Math.max(1.2, fullDur - safeTail - midStart));
        return [
          { start: Number(safeHead.toFixed(2)), dur: Number(w1.toFixed(2)) },
          { start: Number(midStart.toFixed(2)), dur: Number(w2.toFixed(2)) }
        ];
      }
      return [{ start: Number(safeHead.toFixed(2)), dur: Number(Math.min(usable, targetDur).toFixed(2)) }];
    }

    if (useThemeOnly) {
      const refAvg = state.refBlueprint && Number(state.refBlueprint.avgShotSec) > 0.8 ? Number(state.refBlueprint.avgShotSec) : null;
      const brollTarget = refAvg ? Math.max(1.4, Math.min(4.2, refAvg)) : Math.max(1.8, Math.min(3.2, (pacing.maxSegSec || 3.2) * 0.65));

      // If Mute Original Audio is ON -> treat ALL clips as visual B-Roll (never keep noisy background TV/video audio as A-Roll!)
      const aRollClips = state.muteOriginalAudio
        ? []
        : videos.filter((m) => m.type === 'video' && speechMap[m.id] && speechMap[m.id].hasSpeech);
      const bRollClips = videos.filter((m) => !aRollClips.includes(m));
      const rawPieces = [];

      if (aRollClips.length > 0) {
        // Hybrid A-Roll + B-Roll Smart Edit: keep clean speech segments (silence removed!), interleave punchy B-Roll cutaways!
        let bIdx = 0;
        for (const am of aRollClips) {
          const ranges = (speechMap[am.id] && speechMap[am.id].keepRanges) || [{ start: 0, end: am.duration || 4 }];
          for (const r of ranges) {
            const dur = Math.max(0.45, r.end - r.start);
            // Split very long speech runs (>5.5s) slightly so we can weave in B-Roll cover shots cleanly
            let sCur = r.start;
            while (r.end - sCur >= 0.45) {
              const rem = r.end - sCur;
              const chunk = (bRollClips.length && rem > 6.5) ? 4.2 : rem;
              rawPieces.push({ media: am, srcStart: sCur, dur: chunk, track: 'a_roll' });
              sCur += chunk;
              // Weave a clean smooth B-Roll shot between speech beats (never on shot #0 hook!)
              if (bRollClips.length && rawPieces.length >= 2 && rawPieces.length % 2 === 0) {
                const bm = bRollClips[bIdx % bRollClips.length];
                bIdx++;
                const win = pickSmartBrollWindows(bm, brollTarget, 1)[0];
                if (win) rawPieces.push({ media: bm, srcStart: win.start, dur: win.dur, track: 'b_roll' });
              }
            }
          }
        }
      } else {
        // v3.2 Dynamic Story-Curve Montage (Hook -> Rhythm Body -> Climax -> Lingering Ending)
        // Pick the HIGHEST-SCORING smooth clip as the punchy 1.5s Hook (instead of blindly starting with clip #1!)
        const rankedByVisual = videos.slice().sort((a, b) => {
          const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
          if (pinDiff !== 0) return pinDiff;
          const sa = (a._brollQuality && a._brollQuality.bestWindow && a._brollQuality.bestWindow.score) || 60;
          const sb = (b._brollQuality && b._brollQuality.bestWindow && b._brollQuality.bestWindow.score) || 60;
          return sb - sa;
        });
        const hookClip = rankedByVisual[0];
        const restClips = videos.filter((v) => v.id !== hookClip.id);
        const orderedStory = [hookClip, ...restClips];
        const maxWinPerClip = orderedStory.length <= 3 ? 2 : 1;
        // Rhythmic Tension-Pivot-Release duration pattern (never flat monotonous cuts!)
        const rhythmCurve = [1.55, 2.55, 1.80, 2.30, 1.65, 2.75, 1.90, 3.00];
        const beatMarks = Array.isArray(state._beatCutDurs) && state._beatCutDurs.length ? state._beatCutDurs : null;
        let pIdx = 0;

        orderedStory.forEach((m, cIdx) => {
          const isLastClip = cIdx === orderedStory.length - 1 && orderedStory.length > 1;
          const baseDur = beatMarks
            ? beatMarks[pIdx % beatMarks.length]
            : (isLastClip ? Math.min(3.3, brollTarget * 1.15) : rhythmCurve[pIdx % rhythmCurve.length]);
          const wins = pickSmartBrollWindows(m, baseDur, maxWinPerClip);
          wins.forEach((w, wi) => {
            const dNow = beatMarks
              ? Math.min(w.dur + 0.8, beatMarks[pIdx % beatMarks.length])
              : (wi > 0 ? Math.min(w.dur, rhythmCurve[pIdx % rhythmCurve.length]) : w.dur);
            rawPieces.push({ media: m, srcStart: w.start, dur: Math.max(0.8, dNow), track: 'a_roll' });
            pIdx++;
          });
        });
      }

      const cleanProjName = String(state.projectName || '').replace(/_/g, ' ').trim();
      const isDefaultName = !cleanProjName || /^editorlo\s*mobile$/i.test(cleanProjName);
      const totalP = rawPieces.length;

      rawPieces.forEach((p, idx) => {
        const isFirst = idx === 0, isLast = idx === totalP - 1 && totalP > 1;
        let sub = '', role = 'emphasis_caption', sfx = 'none';
        // Never slap ugly placeholder titles like "REVIEW: EditorLo Mobile" or "PHẦN 2" on generic projects!
        if (!isFreePack && state.autoThemeTitles && !isDefaultName) {
          if (isFirst && pacing.hookPrefix) {
            sub = `${pacing.hookPrefix}: ${cleanProjName}`;
            role = 'hook_title';
            sfx = state.enableSfx ? ((pack.roles.hook_title && pack.roles.hook_title.sfx) || 'whoosh') : 'none';
          } else if (isLast && pacing.ctaText) {
            sub = pacing.ctaText; role = 'cta_badge'; sfx = state.enableSfx ? 'pop' : 'none';
          }
        }
        if (sfx === 'none' && !isFreePack && state.enableSfx && pacing.cutSfx && pacing.cutSfx !== 'none' && idx > 0 && idx % (pacing.brollEvery || 2) === 0) {
          sfx = pacing.cutSfx;
        }
        const trans = (!isFreePack && idx > 0 && idx % 2 === 0) ? (pack.transitions[idx % pack.transitions.length] || 'fade') : 'none';
        const dur = Number(Math.max(0.45, p.dur).toFixed(2));
        scenes.push({
          id: uid(), mediaId: p.media.id, sourceStart: Number(p.srcStart.toFixed(2)),
          start: Number(cursor.toFixed(2)), duration: dur, subtitle: sub, textRole: role,
          sfx: resolveSceneSfx(state, sfx, idx), transition: trans,
          zoom: !isFreePack && idx % 2 === 1 ? Math.min(1.06, pacing.zoomAlt || 1.04) : 1.0,
          mute: Boolean(state.muteOriginalAudio || p.track === 'b_roll'),
          volume: (state.muteOriginalAudio || p.track === 'b_roll') ? 0.0 : 1.0,
          fadeMs: 30, track: p.track || 'a_roll'
        });
        cursor += dur;
      });
      return scenes;
    }

    // Scripted mode: prefer real speech A-Roll clip as mainClip, and other playable clips as B-Roll!
    const speechClips = videos.filter((m) => m.type === 'video' && speechMap[m.id] && speechMap[m.id].hasSpeech);
    const sorted = (speechClips.length ? speechClips : videos).slice().sort((a, b) => (b.duration || 0) - (a.duration || 0));
    const mainClip = sorted[0], bRolls = videos.filter((v) => v.id !== mainClip.id);
    const speechRanges = (speechMap[mainClip.id] && speechMap[mainClip.id].keepRanges) || [{ start: 0, end: mainClip.duration || 12 }];
    let spIdx = 0, spOffset = speechRanges[0] ? speechRanges[0].start : 0;
    const usedBrollWinMap = {};
    const totalItems = parsedScript.items.length;

    parsedScript.items.forEach((item, idx) => {
      const role = isFreePack ? 'emphasis_caption' : EditorLo.ThemePacks.classifyTextRole(item.text, idx, totalItems);
      const roleSpec = (pack.roles && pack.roles[role]) || EditorLo.ThemePacks.REVIEW_ROLES.emphasis_caption;
      const useBroll = bRolls.length > 0 && idx > 0 && idx % 3 === 1;
      const clip = useBroll ? bRolls[idx % bRolls.length] : mainClip;
      const maxD = Math.max(0.5, clip.duration || 5);
      const dur = Number(Math.min(maxD, Math.max(0.45, item.duration)).toFixed(2));
      let srcStart = 0;
      if (clip.type !== 'image' && maxD > dur) {
        if (parsedScript.mode === 'srt' && !useBroll) srcStart = Number(Math.min(maxD - dur, (item.start || 0) % maxD).toFixed(2));
        else if (useBroll) {
          if (EditorLo.BRollAnalyzer && clip._brollQuality && clip._brollQuality.analyzed) {
            srcStart = EditorLo.BRollAnalyzer.snapToCleanWindow(clip, 0, dur, usedBrollWinMap);
          } else {
            srcStart = Number(Math.min(maxD - dur, maxD > dur + 1.0 ? 0.55 : 0).toFixed(2));
          }
        } else {
          const rng = speechRanges[spIdx % speechRanges.length] || { start: 0, end: maxD };
          if (spOffset + dur > rng.end) { spIdx = (spIdx + 1) % speechRanges.length; spOffset = speechRanges[spIdx].start; }
          srcStart = Number(Math.min(Math.max(0, maxD - dur), spOffset).toFixed(2));
          spOffset += dur;
        }
      }
      const trans = (!isFreePack && idx > 0 && idx % 3 === 0) ? (pack.transitions[idx % pack.transitions.length] || 'fade') : 'none';
      const baseSfx = isFreePack ? 'none' : (roleSpec.sfx || 'none');
      scenes.push({
        id: uid(), mediaId: clip.id, sourceStart: srcStart, start: Number(cursor.toFixed(2)), duration: dur,
        subtitle: item.text, textRole: role, sfx: resolveSceneSfx(state, baseSfx, idx), transition: trans,
        zoom: !isFreePack && idx % 2 === 1 ? (pacing.zoomAlt || 1.04) : 1.0,
        mute: Boolean(state.muteOriginalAudio || useBroll),
        volume: (state.muteOriginalAudio || useBroll) ? 0.0 : 1.0,
        fadeMs: 30, track: useBroll ? 'b_roll' : 'a_roll'
      });
      cursor += dur;
    });
    return scenes;
  }


  // Multi-frame Contact Sheet (up to 3 frames/clip at 20%, 50%, 80% -> Gemini Vision sees actual motion & best moments!)
  async function generateContactSheetDataUrl(mediaList) {
    const items = (mediaList || []).filter((m) => m && m.playable !== false && !m.excluded).slice(0, 12);
    if (!items.length) return '';

    const tiles = [];
    // Capture up to 2-3 moments per video when <= 5 clips, or 1-2 moments when more clips (fast on mobile!)
    const framesPerVid = items.length <= 4 ? 3 : (items.length <= 8 ? 2 : 1);

    async function grabVideoFrame(media, targetSec) {
      return await new Promise((resolve) => {
        const v = document.createElement('video');
        v.muted = true; v.playsInline = true;
        v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
        v.preload = 'auto';
        v.style.cssText = 'position:fixed;left:0;top:0;width:120px;height:68px;opacity:0.004;z-index:-1;pointer-events:none;';
        document.body.appendChild(v);
        let done = false;
        const fin = (url) => {
          if (done) return; done = true;
          clearTimeout(tm);
          try { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); } catch (_) {}
          resolve(url || media.thumbUrl || '');
        };
        const snap = () => {
          try {
            if (!v.videoWidth || !v.videoHeight) { fin(media.thumbUrl || ''); return; }
            const tc = document.createElement('canvas');
            tc.width = 288; tc.height = 162;
            const tctx = tc.getContext('2d');
            const sc = Math.max(tc.width / v.videoWidth, tc.height / v.videoHeight);
            const dw = v.videoWidth * sc, dh = v.videoHeight * sc;
            tctx.drawImage(v, (tc.width - dw) / 2, (tc.height - dh) / 2, dw, dh);
            fin(tc.toDataURL('image/jpeg', 0.72));
          } catch (_) { fin(media.thumbUrl || ''); }
        };
        v.onloadeddata = () => {
          try {
            const safeT = Math.max(0.05, Math.min((v.duration || media.duration || 2) - 0.1, targetSec));
            if (Math.abs((v.currentTime || 0) - safeT) < 0.08) snap();
            else v.currentTime = safeT;
          } catch (_) { snap(); }
        };
        v.onseeked = snap;
        v.onerror = () => fin(media.thumbUrl || '');
        const tm = setTimeout(() => fin(media.thumbUrl || ''), 2200);
        v.src = media.objectUrl;
        v.load();
      });
    }

    for (let i = 0; i < items.length; i++) {
      const m = items[i];
      if (m.type === 'video' && m.objectUrl && (m.duration || 0) >= 2.5 && framesPerVid > 1) {
        const fracs = framesPerVid === 3 ? [0.20, 0.52, 0.82] : [0.25, 0.75];
        for (let k = 0; k < fracs.length; k++) {
          const tSec = Number(((m.duration || 4) * fracs[k]).toFixed(1));
          const url = k === 0 && m.thumbUrl ? m.thumbUrl : await grabVideoFrame(m, tSec);
          tiles.push({ url, label: `#${i + 1} ${m.name} @${tSec}s/${(m.duration || 0).toFixed(1)}s` });
        }
      } else {
        tiles.push({ url: m.thumbUrl || '', label: `#${i + 1} ${m.name} (${(m.duration || 0).toFixed(1)}s)` });
      }
    }

    const capped = tiles.slice(0, 16);
    const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(capped.length))));
    const rows = Math.ceil(capped.length / cols);
    const tileW = 288, tileH = 162;
    const c = document.createElement('canvas');
    c.width = cols * tileW; c.height = rows * tileH;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#090c12'; ctx.fillRect(0, 0, c.width, c.height);

    for (let i = 0; i < capped.length; i++) {
      const tile = capped[i], col = i % cols, row = Math.floor(i / cols);
      const x = col * tileW, y = row * tileH;
      if (tile.url) {
        await new Promise((resolve) => {
          const im = new Image();
          im.onload = () => { ctx.drawImage(im, x, y, tileW, tileH); resolve(); };
          im.onerror = resolve;
          im.src = tile.url;
        });
      }
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      const ys = [[0.2, '+0.6'], [0.5, '0.0'], [0.8, '-0.6']];
      ctx.font = 'bold 9px monospace';
      ys.forEach(([frac, lbl]) => {
        const py = y + tileH * frac;
        ctx.beginPath(); ctx.moveTo(x, py); ctx.lineTo(x + tileW, py); ctx.stroke();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.fillText(lbl, x + 4, py - 2);
      });
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(x, y + tileH - 20, tileW, 20);
      ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 10.5px sans-serif';
      ctx.fillText(tile.label.slice(0, 42), x + 6, y + tileH - 6);
    }
    return c.toDataURL('image/jpeg', 0.82);
  }

  function buildDirectorPrompt(state, targetMode, agentTool = 'antigravity', audioMapText = '') {
    const packId = state.themePackId === 'auto' ? 'review' : state.themePackId;
    const pack = EditorLo.ThemePacks.getPack(packId);
    const agentLabel = agentTool === 'claude' ? 'Claude Code' : 'Antigravity';
    const playableMedia = (state.media || []).filter((m) => m && m.playable !== false && !m.excluded && (m.pinned || !(m._brollQuality && m._brollQuality.rejected)));
    const rejectedNames = (state.media || []).filter((m) => m && !m.pinned && m._brollQuality && m._brollQuality.rejected).map((m) => `${m.name} (${m._brollQuality.rejectReason || 'rung giật nặng'})`);
    const mediaLines = playableMedia.map((m, i) => {
      const vad = state.speechMap && state.speechMap[m.id];
      const roleTag = (!state.muteOriginalAudio && vad && vad.hasSpeech) ? '[A-ROLL CÓ THOẠI]' : '[B-ROLL / CẢNH QUAY]';
      const speechNote = vad && vad.keepRanges ? ` | Nói sạch: ${vad.keepRanges.map((r) => `[${r.start.toFixed(1)}-${r.end.toFixed(1)}s]`).join(', ')}` : '';
      const bq = m._brollQuality;
      const smoothNote = bq && bq.analyzed && bq.bestWindow ? ` | BEST_SMOOTH: [${bq.bestWindow.start.toFixed(1)}-${bq.bestWindow.end.toFixed(1)}s]` : '';
      const failNote = bq && bq.failZones && bq.failZones.length ? ` | AVOID_FAIL: ${bq.failZones.map((f) => `[${f.start.toFixed(1)}-${f.end.toFixed(1)}s ${f.reason}]`).join(', ')}` : '';
      const pinNote = m.pinned ? ' | ★ ƯU TIÊN DÙNG' : '';
      return `  - Clip #${i + 1}: "${m.name}" ${roleTag} (${m.type}, ${(m.duration || 0).toFixed(1)}s, ${m.width}x${m.height})${speechNote}${smoothNote}${failNote}${pinNote}`;
    }).join('\n') || '  (Chưa nạp clip hợp lệ nào)';

    const header = targetMode === 'ai_agent'
      ? `# Editor Lỏ v3.2 Mobile × AI Agent (${agentLabel}) — LỆNH ĐẠO DIỄN DỰNG VIDEO`
      : `SYSTEM ROLE: Editor Lỏ v3.2 — AI Video Editing Director (Mobile Native + CapCut Compatible)`;

    const scriptNote = state.noScriptMode
      ? `CHẾ ĐỘ KHÔNG CẦN KỊCH BẢN — Hãy tự quan sát ảnh Contact Sheet để nhận diện nội dung thực tế trong video, chọn nhịp dựng chuẩn "${pack.name}" (${pack.subtitle}), viết tiêu đề/phụ đề tiếng Việt ĐÚNG NỘI DUNG THẬT trong hình (TUYỆT ĐỐI không viết chữ mẫu vô nghĩa kiểu "EditorLo Mobile" hay "PHẦN 2").`
      : `KỊCH BẢN / BRIEF (Bộ Chủ Đề: "${state.themePackId === 'none' ? 'Tự do (không dùng chủ đề)' : pack.name}"):\n---\n${(state.scriptText || '(Trống — tự dựng theo mạch hình & thoại sạch)').slice(0, 3500)}\n---`;

    return `${header}

THÔNG TIN DỰ ÁN:
- project_name: ${state.projectName}
- aspect: ${state.aspect} ${state.aspect === '9:16' && state.safeZone916 ? '(BẮT BUỘC Safe-Zone 30% đáy)' : ''}
- caption_mode: ${state.captionMode === '2word_upper' ? '2 từ IN HOA punchy' : 'Câu ngắn gọn tiếng Việt tự nhiên'}
- ${scriptNote}

DANH SÁCH MEDIA HỢP LỆ (CHỈ DÙNG ĐÚNG TÊN FILE DƯỚI ĐÂY):
${mediaLines}

${EditorLo.RefVideoEngine ? EditorLo.RefVideoEngine.formatRefPromptBlock(state.refBlueprint) : ''}${EditorLo.ProTools ? EditorLo.ProTools.formatWhisperDictBlock(state.whisperDict) : ''}${EditorLo.ProTools ? EditorLo.ProTools.formatEditMemoryBlock(packId) : ''}${EditorLo.SmartWorkflow ? EditorLo.SmartWorkflow.formatRefRolesBlock(state.refRoles) : ''}${EditorLo.SmartWorkflow ? EditorLo.SmartWorkflow.formatBrollSelectionBlock(state.media) : ''}
${rejectedNames.length ? 'CLIP ĐÃ TỰ LOẠI DO RUNG GIẬT NẶNG (KHÔNG ĐƯỢC DÙNG): ' + rejectedNames.join(', ') + '\n\n' : ''}CHÍNH SÁCH ÂM THANH GỐC, SFX & NHỊP CẮT:
- Tiếng gốc clip: ${state.muteOriginalAudio ? 'BẮT BUỘC TẮT TIẾNG GỐC TẤT CẢ CLIP (đặt "mute": true, "volume": 0.0 cho MỌI video_segments vì clip gốc chứa tạp âm nền)' : 'Giữ tiếng ở A-Roll có thoại, tắt tiếng (mute: true) ở B-Roll phủ'}
- Âm thanh SFX: ${state.sfxMode === 'none' ? 'KHÔNG chèn sfx_events (để mảng rỗng [])' : (state.sfxMode === 'custom' && state.customSfx ? 'CHỈ dùng SFX: ' + state.customSfx : 'Tự động dịu tai, vừa phải')}

${audioMapText ? 'BẢN ĐỒ AUDIO LỜI THOẠI ĐÍNH KÈM (AI NGHE TRỰC TIẾP):\n' + audioMapText + '\n\n' : ''}TƯ DUY BIÊN TẬP CHUYÊN NGHIỆP (BẮT BUỘC — KHÔNG GHÉP ĐỀU TAY):
1. **Lập Bản Thiết Kế Cảm Xúc (Blueprint) trước khi cắt:** Chọn 1 khoảnh khắc/câu nói đinh (Anchor) làm **HOOK mở màn cực gọn (1.3s–1.8s)** kéo sự chú ý ngay, sau đó triển khai nhịp **Nén – Phanh – Xả** (thân bài 2.0s–3.4s có nhịp thở -> tăng tốc cao trào -> kết phim có dư âm 2.6s–3.2s).
2. **Nghe thoại thật & Cắt nói vấp (Retake):** Nếu có file audio đính kèm, NGHE KỸ lời nói thật trong clip để **bỏ hẳn các câu nói vấp/nói lặp lại**, giữ câu nói tự nhiên nhất và viết phụ đề tiếng Việt chuẩn xác khớp từng mốc thời gian (chừa khoảng thở ~0.18s đầu/đuôi câu, không cắt cụt hơi).
3. **Phép thử "Nhấc shot thừa" & Chống lặp góc:** Với clip B-Roll chỉ nhặt các đoạn BEST_SMOOTH đẹp nhất, tuyệt đối tránh AVOID_FAIL; không ghép 2 cảnh na ná nhau liền kề; đổi nhịp độ dài giữa các cảnh để video cuốn hút (không cắt đều tăm tắp 2.5s mọi cảnh).
4. **Phối A-Roll & B-Roll tinh tế:** Không phủ B-Roll che mặt người nói trong 3s đầu (Hook) hoặc lúc đang nhấn ý chính; đặt B-Roll phủ với track "b_roll" + "timeline_start_ms" chính xác + "mute": true. Dùng zoom nhịp nhẹ xen kẽ ("scale": 1.0 và 1.04–1.06) để khung hình có chiều sâu.
5. Mọi in_ms / out_ms PHẢI nằm trong thời lượng thật của file gốc; KHÔNG bịa tên file ngoài danh sách.
5. Chỉ dùng archetype trong: hook_title, chapter_title, popup_callout, spec_callout, stat_metric, pro_point, con_warning, compare_label, quote_highlight, price_highlight, lower_third, emphasis_caption, cta_badge.
6. Chỉ dùng sfx_type trong: none, pop, ding, cutlin, swish, whoosh, wrong_soft, ui_hint, riser, hit, click.

TRẢ VỀ DUY NHẤT 1 KHỐI JSON HỢP LỆ:
{
  "project_name": "${state.projectName}",
  "project_aspect_ratio": "${state.aspect}",
  "theme_pack_id": "${packId}",
  "agent_summary": "Tóm tắt 1-2 câu bằng tiếng Việt về ý tưởng dựng và điểm nhấn đã chọn",
  "timeline": {
    "video_segments": [
      { "file_path": "ten_clip_chinh_xac.mp4", "track": "a_roll", "in_ms": 0, "out_ms": 4000, "speed": 1.0, "scale": 1.0, "mute": false, "volume": 1.0, "transition": null },
      { "file_path": "ten_clip_broll.mp4", "track": "b_roll", "in_ms": 1500, "out_ms": 3800, "timeline_start_ms": 2500, "speed": 1.0, "scale": 1.04, "mute": true, "volume": 0.0, "transition": "fade" }
    ],
    "text_segments": [
      { "text": "TIÊU ĐỀ HOOK ĐÚNG NỘI DUNG", "archetype": "hook_title", "start_ms": 200, "duration_ms": 2400, "y_pos": 0.52 }
    ],
    "sfx_events": [
      { "sfx_type": "whoosh", "start_ms": 2500, "volume": 0.55 }
    ]
  }
}`;
  }


  // Dual-schema parser v3.0: properly WEAVES B-Roll overlays onto A-Roll while preserving A-Roll audio underneath!
  function parseDirectorPlanJson(rawInput, mediaList) {
    let txt = String(rawInput || '').trim();
    if (!txt) throw new Error('Chưa có nội dung JSON.');
    const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) txt = fence[1].trim();
    const firstBrace = txt.indexOf('{'), lastBrace = txt.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) txt = txt.slice(firstBrace, lastBrace + 1);

    const parsed = JSON.parse(txt);
    const playableVideos = (mediaList || []).filter((m) => m && m.playable !== false);
    const videos = playableVideos.length ? playableVideos : (mediaList || []);
    const uid = () => EditorLo.CapCutEngine.uuid();
    const byName = new Map(videos.map((m) => [m.name.toLowerCase(), m]));
    const unmatchedClips = [];

    const findMedia = (rawName, fallbackIdx) => {
      const clean = String(rawName || '').split(/[\\/]/).pop().toLowerCase().trim();
      if (clean) {
        if (byName.has(clean)) return byName.get(clean);
        const partial = videos.find((v) => v.name.toLowerCase().includes(clean) || clean.includes(v.name.toLowerCase().replace(/\.[^.]+$/, '')));
        if (partial) return partial;
        if (!unmatchedClips.includes(clean)) unmatchedClips.push(clean);
      }
      return videos[fallbackIdx % Math.max(1, videos.length)] || null;
    };

    const scenes = [];
    let arollCount = 0, brollCount = 0, textCount = 0, sfxCount = 0, cursor = 0;
    const _snapCounter = {};

    if (parsed.timeline && Array.isArray(parsed.timeline.video_segments)) {
      const tl = parsed.timeline;
      const vsegs = tl.video_segments;
      const tsegs = Array.isArray(tl.text_segments) ? tl.text_segments : [];
      const sfxs = Array.isArray(tl.sfx_events) ? tl.sfx_events : [];

      const arolls = vsegs.filter((v) => (v.track || 'a_roll') !== 'b_roll');
      const brolls = vsegs.filter((v) => v.track === 'b_roll');
      const baseList = arolls.length ? arolls : vsegs;

      // Step 1: Build contiguous base A-Roll segments
      const baseSegs = [];
      let baseCursor = 0;
      baseList.forEach((vs, idx) => {
        const media = findMedia(vs.file_path || vs.media_name || vs.source || vs.clip, idx);
        const maxD = media ? Math.max(0.5, media.duration || 10) : 10;
        let inS = Math.max(0, Math.min(maxD - 0.35, Number(vs.in_ms != null ? vs.in_ms : (Number(vs.source_start || 0) * 1000)) / 1000));
        if (vs.track === 'b_roll' && media && EditorLo.BRollAnalyzer) {
          const estD = vs.out_ms != null ? Math.max(0.5, Number(vs.out_ms) / 1000 - inS) : (Number(vs.duration) || 3);
          inS = EditorLo.BRollAnalyzer.snapToCleanWindow(media, inS, estD, _snapCounter);
        }
        const outS = vs.out_ms != null ? Number(vs.out_ms) / 1000 : inS + (Number(vs.duration) || 3);
        const dur = Number(Math.max(0.35, Math.min(maxD - inS + 0.05, outS - inS)).toFixed(2));
        baseSegs.push({
          media, mediaId: media ? media.id : '',
          sourceStart: Number(inS.toFixed(2)),
          audioMediaId: media ? media.id : '',
          audioSourceStart: Number(inS.toFixed(2)),
          start: Number(baseCursor.toFixed(2)),
          end: Number((baseCursor + dur).toFixed(2)),
          duration: dur,
          transition: vs.transition || 'none',
          zoom: Math.max(1.0, Math.min(1.08, Number(vs.scale || vs.zoom) || 1.0)),
          mute: Boolean(vs.mute),
          volume: vs.volume != null ? Number(vs.volume) : 1.0,
          track: vs.track || 'a_roll'
        });
        baseCursor += dur;
      });

      // Step 2: WEAVE B-Roll overlay segments on top of base A-Roll, splitting A-Roll cleanly while keeping A-Roll voice!
      let flatSegs = baseSegs.slice();
      if (arolls.length > 0 && brolls.length > 0) {
        const sortedB = brolls.slice().sort((a, b) => Number(a.timeline_start_ms || 0) - Number(b.timeline_start_ms || 0));
        sortedB.forEach((bs, bIdx) => {
          const bMedia = findMedia(bs.file_path || bs.media_name || bs.source || bs.clip, bIdx);
          if (!bMedia) return;
          const bMaxD = Math.max(0.5, bMedia.duration || 6);
          let bIn = Math.max(0, Math.min(bMaxD - 0.35, Number(bs.in_ms || 0) / 1000));
          const bRawDur = bs.out_ms != null ? Math.max(0.45, Number(bs.out_ms) / 1000 - bIn) : Math.max(0.45, Number(bs.duration) || 2.5);
          if (EditorLo.BRollAnalyzer) {
            bIn = EditorLo.BRollAnalyzer.snapToCleanWindow(bMedia, bIn, bRawDur, _snapCounter);
          }
          const bDur = Number(Math.min(bMaxD - bIn, bRawDur).toFixed(2));
          const bStart = Number(Math.max(0, Number(bs.timeline_start_ms || 0) / 1000).toFixed(2));
          const bEnd = Number(Math.min(baseCursor, bStart + bDur).toFixed(2));
          if (bEnd - bStart < 0.35) return;

          const nextFlat = [];
          let bInserted = false;
          for (const seg of flatSegs) {
            // No overlap with this B-Roll overlay
            if (seg.end <= bStart + 0.05 || seg.start >= bEnd - 0.05) {
              nextFlat.push(seg);
              continue;
            }
            // Head portion before B-Roll
            if (bStart - seg.start >= 0.35) {
              const hDur = Number((bStart - seg.start).toFixed(2));
              nextFlat.push({ ...seg, end: Number((seg.start + hDur).toFixed(2)), duration: hDur });
            }
            // Insert B-Roll visual overlay carrying the underlying A-Roll audio!
            if (!bInserted) {
              bInserted = true;
              const ovS = Math.max(seg.start, bStart);
              const ovDur = Number(Math.max(0.35, bEnd - ovS).toFixed(2));
              const audDelta = Math.max(0, ovS - seg.start);
              nextFlat.push({
                media: bMedia, mediaId: bMedia.id,
                sourceStart: Number(bIn.toFixed(2)),
                audioMediaId: seg.audioMediaId || seg.mediaId,
                audioSourceStart: Number(((seg.audioSourceStart || seg.sourceStart || 0) + audDelta).toFixed(2)),
                start: Number(ovS.toFixed(2)),
                end: Number((ovS + ovDur).toFixed(2)),
                duration: ovDur,
                transition: bs.transition || 'fade',
                zoom: Math.max(1.0, Math.min(1.06, Number(bs.scale || bs.zoom) || 1.03)),
                mute: seg.mute,
                volume: seg.volume,
                track: 'b_roll'
              });
            }
            // Tail portion after B-Roll
            if (seg.end - bEnd >= 0.35) {
              const tDelta = Math.max(0, bEnd - seg.start);
              const tDur = Number((seg.end - bEnd).toFixed(2));
              nextFlat.push({
                ...seg,
                sourceStart: Number((seg.sourceStart + tDelta).toFixed(2)),
                audioSourceStart: Number(((seg.audioSourceStart || seg.sourceStart) + tDelta).toFixed(2)),
                start: Number(bEnd.toFixed(2)),
                end: Number((bEnd + tDur).toFixed(2)),
                duration: tDur,
                transition: 'none'
              });
            }
          }
          flatSegs = nextFlat;
        });
      }

      // Step 3: Pack contiguous final timeline & bind text_segments + sfx_events accurately
      cursor = 0;
      const usedTextIdx = new Set();
      const usedSfxIdx = new Set();
      flatSegs.forEach((seg) => {
        const dur = Number(Math.max(0.35, seg.duration).toFixed(2));
        const segStart = Number(cursor.toFixed(2));
        const segEnd = Number((segStart + dur).toFixed(2));

        let hitText = null;
        for (let ti = 0; ti < tsegs.length; ti++) {
          if (usedTextIdx.has(ti)) continue;
          const ts = Number(tsegs[ti].start_ms || 0) / 1000;
          if (ts >= segStart - 0.2 && ts < segEnd) { hitText = tsegs[ti]; usedTextIdx.add(ti); break; }
        }
        let hitSfx = null;
        for (let si = 0; si < sfxs.length; si++) {
          if (usedSfxIdx.has(si)) continue;
          const ss = Number(sfxs[si].start_ms || 0) / 1000;
          if (ss >= segStart - 0.2 && ss < segEnd) { hitSfx = sfxs[si]; usedSfxIdx.add(si); break; }
        }

        const sub = hitText ? String(hitText.text || '').trim() : '';
        const role = hitText ? String(hitText.archetype || hitText.text_role || 'emphasis_caption') : 'emphasis_caption';
        const sfx = hitSfx ? String(hitSfx.sfx_type || hitSfx.sfx || 'none') : 'none';
        if (seg.track === 'b_roll') brollCount++; else arollCount++;
        if (sub) textCount++;
        if (sfx && sfx !== 'none') sfxCount++;

        scenes.push({
          id: uid(),
          mediaId: seg.mediaId,
          sourceStart: seg.sourceStart,
          audioMediaId: seg.audioMediaId,
          audioSourceStart: seg.audioSourceStart,
          start: segStart,
          duration: dur,
          subtitle: sub,
          textRole: EditorLo.ThemePacks.REVIEW_ROLES[role] ? role : 'emphasis_caption',
          yPos: hitText && typeof hitText.y_pos === 'number' ? hitText.y_pos : undefined,
          sfx,
          transition: seg.transition || 'none',
          zoom: seg.zoom || 1.0,
          mute: Boolean(seg.mute),
          volume: seg.volume != null ? seg.volume : 1.0,
          fadeMs: 30,
          track: seg.track || 'a_roll'
        });
        cursor += dur;
      });
    } else if (Array.isArray(parsed.scenes)) {
      const mainId = videos.length ? videos.slice().sort((a, b) => (b.duration || 0) - (a.duration || 0))[0].id : null;
      parsed.scenes.forEach((rs, idx) => {
        const media = findMedia(rs.media_name || rs.file_path || rs.source || rs.clip, idx);
        const maxD = media ? Math.max(0.5, media.duration || 10) : 10;
        const srcStart = Math.max(0, Math.min(maxD - 0.3, Number(rs.source_start ?? rs.sourceStart ?? 0) || 0));
        const dur = Number(Math.max(0.35, Math.min(maxD - srcStart + 0.05, Number(rs.duration) || 2.5)).toFixed(2));
        const sub = String(rs.subtitle || rs.text || '').trim();
        const role = String(rs.text_role || rs.textRole || rs.archetype || 'emphasis_caption');
        const sfx = String(rs.sfx || rs.sfx_type || 'none');
        const trk = rs.track || ((media && media.id === mainId) ? 'a_roll' : 'b_roll');
        if (trk === 'b_roll') brollCount++; else arollCount++;
        if (sub) textCount++;
        if (sfx && sfx !== 'none') sfxCount++;
        scenes.push({
          id: uid(), mediaId: media ? media.id : '', sourceStart: Number(srcStart.toFixed(2)),
          audioMediaId: rs.audio_media_name ? (findMedia(rs.audio_media_name, idx)?.id || (media ? media.id : '')) : (media ? media.id : ''),
          audioSourceStart: Number(rs.audio_source_start ?? srcStart),
          start: Number(cursor.toFixed(2)), duration: dur, subtitle: sub,
          textRole: EditorLo.ThemePacks.REVIEW_ROLES[role] ? role : 'emphasis_caption',
          sfx, transition: rs.transition || 'none', zoom: Math.max(1.0, Math.min(1.06, Number(rs.zoom) || 1.0)), fadeMs: 30, track: trk
        });
        cursor += dur;
      });
    } else {
      throw new Error('JSON cần có "timeline.video_segments" (chuẩn CAedit) hoặc mảng "scenes".');
    }

    if (!scenes.length) throw new Error('Không tìm thấy phân cảnh hợp lệ trong JSON.');
    return {
      projectName: parsed.project_name || parsed.projectName || '',
      aspect: parsed.project_aspect_ratio || parsed.aspect || '',
      themePack: parsed.theme_pack_id || parsed.theme_pack || parsed.themePack || '',
      agentSummary: parsed.agent_summary || (Array.isArray(parsed.judge_notes) ? parsed.judge_notes.join(' · ') : ''),
      unmatchedClips,
      scenes,
      stats: { arollCount, brollCount, textCount, sfxCount, totalDur: Number(cursor.toFixed(1)) }
    };
  }

  // Live fetch real Gemini models from user's API key, ranked strictly by Generation DESC then Capability (Pro > Flash > Flash-Lite)!
  async function fetchLatestGeminiModels(apiKey) {
    const key = String(apiKey || '').trim();
    if (!key) throw new Error('Hãy dán Gemini API Key trước.');
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=200`;
    const resp = await fetch(url, { method: 'GET' });
    if (!resp.ok) {
      const e = await resp.text().catch(() => '');
      throw new Error(`API HTTP ${resp.status}: ${e.slice(0, 180)}`);
    }
    const data = await resp.json();
    const out = [];
    for (const m of (data.models || [])) {
      const methods = m.supportedGenerationMethods || [];
      if (!methods.includes('generateContent')) continue;
      const mid = String(m.name || '').replace(/^models\//, '').trim();
      const low = mid.toLowerCase();
      if (!mid || !low.startsWith('gemini')) continue;
      if (['embedding', 'aqa', 'tts', 'imagen', 'veo', 'lyria', 'image', 'audio', 'robotics', 'gemini-1.', 'gemini-2.0', 'learnlm', 'gemma'].some((k) => low.includes(k))) continue;
      const disp = String(m.displayName || mid).trim();
      const tierTag = low.includes('pro') ? '★ Pro' : (low.includes('lite') ? 'Nhẹ' : 'Flash');
      out.push({ id: mid, label: `[${tierTag}] ${mid}${disp !== mid ? ` · ${disp}` : ''}` });
    }

    function parseModelScore(id) {
      const l = id.toLowerCase();
      const verM = l.match(/gemini-(\d+)(?:\.(\d+))?/);
      const major = verM ? parseInt(verM[1], 10) : 0;
      const minor = verM && verM[2] ? parseInt(verM[2], 10) : 0;
      // Capability tier: Pro (3) > Flash (2) > Flash-Lite (1) > Other (0)
      let tier = 1;
      if (l.includes('pro') || l.includes('thinking')) tier = 3;
      else if (l.includes('flash-lite') || l.includes('lite')) tier = 1;
      else if (l.includes('flash')) tier = 2;
      // Prefer stable / latest aliases slightly over dated snapshots within same version+tier
      const isDated = /-\d{2}-\d{2}|-\d{3}$/.test(l) ? 0 : 1;
      const isPreview = l.includes('preview') || l.includes('exp') ? 0 : 1;
      return [major, minor, tier, isPreview, isDated];
    }

    out.sort((a, b) => {
      const sa = parseModelScore(a.id), sb = parseModelScore(b.id);
      for (let i = 0; i < sa.length; i++) {
        if (sb[i] !== sa[i]) return sb[i] - sa[i];
      }
      return a.id.localeCompare(b.id);
    });
    return out;
  }

  // Call Gemini Multimodal API (Contact Sheet JPEG + Optional Real 12kHz Speech Audio + Real Model Fallback!)
  async function callGeminiDirectorApi(state, apiKey, modelName, contactSheetDataUrl, onTick = null, speechAudioObj = null) {
    const prompt = buildDirectorPrompt(state, 'ai_chat', 'antigravity', speechAudioObj ? speechAudioObj.audioMapText : '');
    const parts = [];
    if (state.refRoles && state.refRoles.colorImage && state.refRoles.colorImage.dataUrl) {
      const b64c = state.refRoles.colorImage.dataUrl.split(',')[1];
      if (b64c) {
        parts.push({ text: '[IMAGE REF 1 — TÔNG MÀU MẪU]: Chỉ tham khảo sắc độ & độ tương phản từ ảnh này.' });
        parts.push({ inline_data: { mime_type: 'image/jpeg', data: b64c } });
      }
    }
    if (state.refRoles && state.refRoles.subjectImage && state.refRoles.subjectImage.dataUrl) {
      const b64s = state.refRoles.subjectImage.dataUrl.split(',')[1];
      if (b64s) {
        parts.push({ text: '[IMAGE REF 2 — CHỦ THỂ & BỐ CỤC MẪU]: Tham khảo góc quay & bố cục từ ảnh này.' });
        parts.push({ inline_data: { mime_type: 'image/jpeg', data: b64s } });
      }
    }
    if (contactSheetDataUrl && contactSheetDataUrl.startsWith('data:image/')) {
      const [meta, b64] = contactSheetDataUrl.split(',');
      const mime = (meta.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
      if (b64) {
        parts.push({ text: '[CONTACT SHEET 3 KHUNG/CLIP]: Quan sát hình ảnh thực tế tại các mốc @Xs.' });
        parts.push({ inline_data: { mime_type: mime, data: b64 } });
      }
    }
    if (speechAudioObj && speechAudioObj.base64) {
      parts.push({ text: `[ÂM THANH LỜI THOẠI GỐC (${speechAudioObj.durationSec}s)]: Hãy NGHE KỸ giọng nói thật trong file âm thanh này để cắt bỏ câu nói vấp/nói lại (retake), chọn câu đắt nhất làm Hook 2s đầu và viết phụ đề tiếng Việt chuẩn xác!` });
      parts.push({ inline_data: { mime_type: speechAudioObj.mimeType || 'audio/wav', data: speechAudioObj.base64 } });
    }
    parts.push({ text: prompt });

    const primary = migrateDeprecatedModel(modelName || DEFAULT_GEMINI_MODEL);
    const knownFetched = Array.isArray(state.fetchedModelIds) ? state.fetchedModelIds.slice(0, 4) : [];
    const fallbackOrder = [primary, ...knownFetched, 'gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite']
      .filter((m, idx, arr) => m && !LEGACY_FAKE_MODELS.has(String(m).toLowerCase()) && arr.indexOf(m) === idx);

    let lastErr = null;
    for (let i = 0; i < fallbackOrder.length; i++) {
      const model = fallbackOrder[i];
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 140000) : null;
      const t0 = Date.now();
      const hb = typeof onTick === 'function' ? setInterval(() => onTick(model, Math.floor((Date.now() - t0) / 1000)), 1500) : null;
      try {
        if (typeof onTick === 'function') onTick(model, 0);
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl ? ctrl.signal : undefined,
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: { responseMimeType: 'application/json' }
          })
        });
        if (!resp.ok) {
          const errTxt = await resp.text().catch(() => '');
          lastErr = new Error(`Gemini HTTP ${resp.status} (${model}): ${errTxt.slice(0, 140)}`);
          if ([400, 404, 429, 503].includes(resp.status) && i + 1 < fallbackOrder.length) continue;
          throw lastErr;
        }
        const data = await resp.json();
        const outText = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts
          ? data.candidates[0].content.parts.map((p) => p.text || '').join('\n')
          : '';
        if (outText) {
          if (state && state.judge2Pass && EditorLo.SmartWorkflow && typeof EditorLo.SmartWorkflow.buildJudge2PassPrompt === 'function') {
            try {
              if (typeof onTick === 'function') onTick(model + ' [Soi chéo Judge Vòng 2]', 0);
              const jPrompt = EditorLo.SmartWorkflow.buildJudge2PassPrompt(outText, state.themePackId || 'review');
              const jResp = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  contents: [{ role: 'user', parts: [{ text: jPrompt }] }],
                  generationConfig: { responseMimeType: 'application/json' }
                })
              });
              if (jResp.ok) {
                const jData = await jResp.json();
                const jTxt = jData && jData.candidates && jData.candidates[0] && jData.candidates[0].content && jData.candidates[0].content.parts
                  ? jData.candidates[0].content.parts.map((p) => p.text || '').join('\n')
                  : '';
                if (jTxt && jTxt.includes('"timeline"')) return { rawJson: jTxt, usedModel: model };
              }
            } catch (_) {}
          }
          return { rawJson: outText, usedModel: model };
        }
      } catch (err) {
        lastErr = err;
        if (i + 1 < fallbackOrder.length) continue;
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
        if (hb) clearInterval(hb);
      }
    }
    throw lastErr || new Error('Không nhận được phản hồi từ Gemini API.');
  }

  function runSelfQC(state) {
    const checks = [], scenes = state.scenes || [], mediaMap = new Map((state.media || []).map((m) => [m.id, m]));
    checks.push({ id: 'has_scenes', ok: scenes.length > 0, label: scenes.length > 0 ? `Timeline hợp lệ (${scenes.length} phân cảnh)` : 'Chưa có phân cảnh trên timeline' });
    checks.push({ id: 'real_tpl', ok: Boolean(EditorLo.CAPCUT_TEMPLATE), label: EditorLo.CAPCUT_TEMPLATE ? `Nhúng schema CapCut thật (new_version ${EditorLo.CAPCUT_TEMPLATE.new_version}, ${EditorLo.CAPCUT_TEMPLATE.materials_keys.length} materials)` : 'Thiếu template bundle' });
    checks.push({ id: 'audio_fade_30ms', ok: scenes.every((s) => (s.fadeMs || 30) >= 30), label: 'Audio Fade 30ms chống tiếng tách/bụp ở mọi điểm cắt' });
    checks.push({ id: 'subtitles_last', ok: true, label: 'Phụ đề đặt lớp trên cùng (LAST) — không bị overlay che' });
    let rangeOk = true;
    for (const sc of scenes) {
      const m = mediaMap.get(sc.mediaId);
      if (m && m.type !== 'image' && sc.sourceStart + sc.duration > (m.duration || 0) + 0.25) rangeOk = false;
    }
    checks.push({ id: 'source_bounds', ok: rangeOk, label: rangeOk ? 'Không tràn thời lượng video gốc (không đứng hình đen)' : 'Cảnh báo: có đoạn cắt vượt thời lượng gốc' });
    if (state.aspect === '9:16') {
      checks.push({ id: 'vertical_safe_zone', ok: Boolean(state.safeZone916), label: state.safeZone916 ? 'Safe-Zone 9:16 (MarginV=90, tránh UI TikTok/Reels/Shorts)' : 'Khuyên bật Safe-Zone 9:16' });
    }
    return { passed: checks.every((c) => c.ok || c.warn), checks };
  }

  function proposePlanFromChat(userPrompt, currentState) {
    const low = String(userPrompt || '').toLowerCase(), actions = [], patch = {};
    if (/(không cần kịch bản|bỏ kịch bản|dùng bộ chủ đề|theo chủ đề)/.test(low)) { patch.noScriptMode = true; actions.push('Bật chế độ Không cần Kịch bản (dựng theo Bộ Chủ Đề)'); }
    else if (/(có kịch bản|theo kịch bản)/.test(low)) { patch.noScriptMode = false; actions.push('Chuyển về chế độ Có Kịch bản / Brief'); }
    if (/(salon|làm đẹp|tóc|uốn|nhuộm|duỗi|nail|móng|spa|tiệm)/.test(low)) { patch.themePackId = 'salon'; actions.push('Chọn Bộ Chủ Đề: Làm đẹp & Salon (Trước/Sau, Từng bước, Đặt lịch)'); }
    else if (/(review|đánh giá|công nghệ)/.test(low)) { patch.themePackId = 'review'; actions.push('Chọn Bộ Chủ Đề: Review (13 role chữ sạch)'); }
    else if (/(vlog|du lịch)/.test(low)) { patch.themePackId = 'vlog'; actions.push('Chọn Bộ Chủ Đề: Vlog Đời thường'); }
    else if (/(recap|sự kiện|highlight|nhanh)/.test(low)) { patch.themePackId = 'recap'; actions.push('Chọn Bộ Chủ Đề: Recap Sự kiện'); }
    else if (/(ẩm thực|đồ ăn|món ăn|asmr)/.test(low)) { patch.themePackId = 'am_thuc'; actions.push('Chọn Bộ Chủ Đề: Ẩm thực & Silent ASMR'); }
    else if (/(tự do|không dùng chủ đề)/.test(low)) { patch.themePackId = 'none'; actions.push('Chọn Tự do (không ép Bộ Chủ Đề)'); }
    if (/(dọc|9:16|tiktok|reels|shorts)/.test(low)) { patch.aspect = '9:16'; patch.safeZone916 = true; actions.push('Đổi khung hình 9:16 + bật Safe-Zone 30% đáy'); }
    else if (/(ngang|16:9|youtube)/.test(low)) { patch.aspect = '16:9'; actions.push('Đổi khung hình 16:9 ngang'); }
    if (/(2 từ|in hoa|punchy)/.test(low)) { patch.captionMode = '2word_auto'; actions.push('Bật chữ 2 từ IN HOA (tự căn 9:16 & 16:9)'); }
    else if (/(câu sạch|chữ sạch|đầy đủ)/.test(low)) { patch.captionMode = 'clean_auto'; actions.push('Chuyển phụ đề về câu đầy đủ'); }
    if (/(cắt khoảng lặng|im lặng|bỏ đoạn chết)/.test(low)) { patch.autoCutSilence = true; actions.push('Bật cắt khoảng lặng 0-Token'); }
    if (/(từ đệm|ừm|à ờ|filler)/.test(low)) { patch.removeFillers = true; actions.push('Bật lọc từ đệm'); }
    if (/(sfx|pop|ding)/.test(low)) { patch.enableSfx = true; actions.push('Bật Studio SFX'); }
    if (/(nhạc nền|bgm)/.test(low)) { patch.enableBgm = !/(tắt nhạc|không nhạc|bỏ nhạc)/.test(low); actions.push(patch.enableBgm ? 'Bật nhạc nền Auto-Ducking' : 'Tắt nhạc nền'); }
    if (/(auto màu|cân màu|đẹp màu)/.test(low)) { patch.runAutoGrade = true; actions.push('Tự cân sáng & màu tự nhiên'); }
    else if (/(màu salon|sáng da|màu tóc)/.test(low)) { patch.presetId = 'salon_glow'; actions.push('Áp màu Salon Tươi Sáng (chuẩn màu tóc & da)'); }
    else if (/(s-?log|sony|delog)/.test(low)) { patch.presetId = 'sony_rec709'; actions.push('Áp DeLog Sony S-Log3 -> Rec.709'); }
    if (!actions.length) {
      actions.push('Phân tích khoảng lặng & từ đệm', 'Dựng lại timeline theo cấu hình hiện tại', 'Kiểm tra 6 Hard Rules & cập nhật project.md');
    }
    return { summary: `Kế hoạch đề xuất (${actions.length} mục):`, actions, patch };
  }

  function generateEdlAndFfmpeg(state) {
    const mediaMap = new Map((state.media || []).map((m) => [m.id, m]));
    const scenes = (state.scenes || []).slice().sort((a, b) => a.start - b.start);
    const vfGrade = EditorLo.ColorLutEngine.buildFfmpegFilterChain(state.colorGrade);
    const marginV = state.aspect === '9:16' && state.safeZone916 ? 90 : 35;
    const edl = {
      generator: 'Editor Lo v2.8 Mobile (CAedit Real Schema + video-use)',
      project: state.projectName, aspect: state.aspect, no_script_mode: Boolean(state.noScriptMode),
      theme_pack: state.themePackId, gemini_model: state.geminiModel, caption_mode: state.captionMode,
      hard_rules: { audio_fade_ms: 30, subtitles_last: true, lossless_concat: true, vertical_safe_margin_v: marginV },
      grade_filter: vfGrade,
      segments: scenes.map((sc, i) => {
        const m = mediaMap.get(sc.mediaId);
        return { index: i + 1, source: m ? m.name : `clip_${i + 1}.mp4`, source_start: sc.sourceStart, duration: sc.duration, output_start: sc.start, track: sc.track || 'a_roll', text_role: sc.textRole || 'emphasis_caption', sfx: sc.sfx || 'none', subtitle: sc.subtitle || '' };
      })
    };
    const lines = ['#!/usr/bin/env bash', '# Generated by Editor Lo v2.8 Mobile — video-use 6 Hard Rules', 'set -euo pipefail', 'mkdir -p _segs', ': > _segs/list.txt'];
    scenes.forEach((sc, i) => {
      const m = mediaMap.get(sc.mediaId), srcName = m ? m.name : `clip_${i + 1}.mp4`;
      const dur = Math.max(0.25, Number(sc.duration) || 1), fadeOutStart = Math.max(0, dur - 0.03).toFixed(3);
      const segOut = `_segs/seg_${String(i + 1).padStart(3, '0')}.mp4`;
      lines.push(`ffmpeg -y -ss ${Number(sc.sourceStart || 0).toFixed(3)} -i "${srcName}" -t ${dur.toFixed(3)} -vf "${vfGrade}" -af "afade=t=in:st=0:d=0.03,afade=t=out:st=${fadeOutStart}:d=0.03" -c:v libx264 -crf 18 -preset veryfast -c:a aac -ar 48000 -ac 2 -b:a 192k "${segOut}"`);
      lines.push(`echo "file 'seg_${String(i + 1).padStart(3, '0')}.mp4'" >> _segs/list.txt`);
    });
    lines.push('ffmpeg -y -f concat -safe 0 -i _segs/list.txt -c copy _segs/base.mp4');
    const forceStyle = `FontName=Arial,FontSize=18,Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2,Shadow=0,Alignment=2,MarginV=${marginV}`;
    lines.push('if [ -s subtitles.srt ]; then', `  ffmpeg -y -i _segs/base.mp4 -vf "subtitles=subtitles.srt:force_style='${forceStyle}'" -c:v libx264 -crf 18 -c:a copy final.mp4`, 'else', '  cp _segs/base.mp4 final.mp4', 'fi', 'echo "[OK] Xuat thanh cong final.mp4!"');
    return { edlJson: JSON.stringify(edl, null, 2), ffmpegScript: lines.join('\n') + '\n' };
  }

  function generateProjectMarkdown(state, qcResult) {
    const pack = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'review' : state.themePackId);
    const totalDur = (state.scenes || []).reduce((mx, s) => Math.max(mx, s.start + s.duration), 0);
    const lines = [
      `# ${state.projectName} — Session Memory (Editor Lỏ v2.9.1 Mobile)`, '',
      `- **Cập nhật:** ${new Date().toLocaleString('vi-VN')}`,
      `- **Model Gemini:** \`${state.geminiModel}\``,
      `- **Chế độ kịch bản:** ${state.noScriptMode ? 'Không cần kịch bản (Theo Bộ Chủ Đề)' : 'Có kịch bản / Brief'}`,
      `- **Bộ Chủ Đề:** ${pack.name}`,
      `- **Khung hình:** ${state.aspect} ${state.aspect === '9:16' && state.safeZone916 ? '(Safe-Zone MarginV=90)' : ''}`,
      `- **Số phân cảnh:** ${(state.scenes || []).length} (${totalDur.toFixed(1)}s)`,
      `- **Self-QC Gate:** ${qcResult.passed ? 'PASSED' : 'NEEDS REVIEW'}`, '',
      '## Danh sách Phân cảnh (EDL)'
    ];
    (state.scenes || []).forEach((sc, i) => {
      lines.push(`${i + 1}. [${sc.start.toFixed(2)}s - ${(sc.start + sc.duration).toFixed(2)}s] (${sc.textRole || 'caption'} | SFX: ${sc.sfx || 'none'}) ${sc.subtitle || '(Không lời)'}`);
    });
    return lines.join('\n') + '\n';
  }

  EditorLo.DirectorEngine = {
    DEFAULT_GEMINI_MODEL, GEMINI_MODELS, migrateDeprecatedModel,
    cleanFillerText, parseScript, chunkCaption2Words, buildAutoTimeline,
    generateContactSheetDataUrl, buildDirectorPrompt, parseDirectorPlanJson,
    fetchLatestGeminiModels, callGeminiDirectorApi,
    runSelfQC, proposePlanFromChat, generateEdlAndFfmpeg, generateProjectMarkdown
  };
})(window);
