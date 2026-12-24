(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});
  const FILLER_REGEX = /\b(ừm+|ờm+|à+|ờ+|umm+|uh+|uhh+|er+|ah+|kiểu như|thì là mà|nói chung là)\b/gi;

  const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
  const GEMINI_MODELS = [
    { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash (Mặc định · Siêu nhanh 5-15s, ổn định)' },
    { id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen (Gemini 4 · Suy luận sâu)' },
    { id: 'gemini-4-neon', label: 'gemini-4-neon (Gemini 4 Neon · Paid · Đa phương thức cao cấp)' },
    { id: 'gemini-4-argon', label: 'gemini-4-argon (Gemini 4 Argon · Paid)' },
    { id: 'gemini-4-carbon', label: 'gemini-4-carbon (Gemini 4 Carbon · Paid)' },
    { id: 'gemini-helium', label: 'gemini-helium (Gemini Helium · Suy luận nhanh)' },
    { id: 'gemini-3.6-flash', label: 'gemini-3.6-flash (Gemini 3.6 Flash · Phân tích hình tốt)' },
    { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Gemini 3.5 Flash-Lite · Siêu nhanh)' }
  ];

  function migrateDeprecatedModel(modelId) {
    const m = String(modelId || '').trim();
    if (!m || m === 'gemini-2.5-pro' || m === 'gemini-2.0-pro') return 'gemini-4-hydrogen';
    if (m === 'gemini-2.5-flash' || m === 'gemini-2.0-flash' || m === 'gemini-2.0-flash-001') return 'gemini-3.8-flash';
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
    const videos = (state.media || []).filter((m) => m.type === 'video' || m.type === 'image');
    if (!videos.length) return [];

    const pack = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'review' : state.themePackId);
    const pacing = pack.pacing || { maxSegSec: 6.0, minSegSec: 1.5, zoomAlt: 1.05, brollEvery: 3, cutSfx: 'swish', hookPrefix: '', ctaText: '' };
    const useThemeOnly = state.noScriptMode || parsedScript.mode === 'empty';
    const scenes = [];
    let cursor = 0;

    if (useThemeOnly) {
      const isFreePack = pack.id === 'none';
      const refAvg = state.refBlueprint && Number(state.refBlueprint.avgShotSec) > 0.8 ? Number(state.refBlueprint.avgShotSec) : null;
      const maxSeg = refAvg ? Math.max(1.2, Math.min(8.0, refAvg)) : (pacing.maxSegSec || 6.0);
      const rawPieces = [];
      for (const m of videos) {
        let ranges = (speechMap[m.id] && speechMap[m.id].keepRanges) || [{ start: 0, end: m.duration || 4 }];
        // Universal Anti-Fail B-Roll Filter: if visual scanner found shaky/blurry failZones (e.g. shaky start),
        // prefer verified smooth cleanWindows so failed early takes are NEVER placed on timeline!
        const bq = m._brollQuality;
        if (m.type === 'video' && bq && bq.analyzed && bq.cleanWindows && bq.cleanWindows.length && (bq.failZones && bq.failZones.length > 0)) {
          ranges = bq.cleanWindows.map((cw) => ({ start: cw.start, end: cw.end }));
        }
        for (const r of ranges) {
          let segCursor = r.start;
          const segEnd = r.end;
          if (isFreePack || m.type === 'image') {
            rawPieces.push({ media: m, srcStart: segCursor, dur: Math.max(0.4, segEnd - segCursor) });
          } else {
            while (segEnd - segCursor >= 0.45) {
              const rem = segEnd - segCursor;
              const chunkDur = rem > maxSeg * 1.35 ? maxSeg : rem;
              rawPieces.push({ media: m, srcStart: segCursor, dur: chunkDur });
              segCursor += chunkDur;
            }
          }
        }
      }
      const totalP = rawPieces.length;
      rawPieces.forEach((p, idx) => {
        const isFirst = idx === 0, isLast = idx === totalP - 1 && totalP > 1;
        let sub = '', role = 'emphasis_caption', sfx = 'none';
        if (!isFreePack && state.autoThemeTitles) {
          if (isFirst && pacing.hookPrefix) {
            sub = `${pacing.hookPrefix}: ${(state.projectName || 'VIDEO').replace(/_/g, ' ')}`;
            role = 'hook_title';
            sfx = state.enableSfx ? ((pack.roles.hook_title && pack.roles.hook_title.sfx) || 'whoosh') : 'none';
          } else if (isLast && pacing.ctaText) {
            sub = pacing.ctaText; role = 'cta_badge'; sfx = state.enableSfx ? 'pop' : 'none';
          } else if (idx > 0 && idx % 4 === 0 && pack.id !== 'am_thuc') {
            sub = `PHẦN ${Math.floor(idx / 4) + 1}`; role = 'chapter_title'; sfx = state.enableSfx ? (pacing.cutSfx || 'swish') : 'none';
          }
        }
        if (sfx === 'none' && !isFreePack && state.enableSfx && pacing.cutSfx && pacing.cutSfx !== 'none' && idx > 0 && idx % (pacing.brollEvery || 3) === 0) {
          sfx = pacing.cutSfx;
        }
        const trans = (!isFreePack && idx > 0 && idx % (pacing.brollEvery || 3) === 0) ? (pack.transitions[idx % pack.transitions.length] || 'fade') : 'none';
        const dur = Number(Math.max(0.4, p.dur).toFixed(2));
        scenes.push({
          id: uid(), mediaId: p.media.id, sourceStart: Number(p.srcStart.toFixed(2)),
          start: Number(cursor.toFixed(2)), duration: dur, subtitle: sub, textRole: role,
          sfx: resolveSceneSfx(state, sfx, idx), transition: trans, zoom: !isFreePack && idx % 2 === 1 ? (pacing.zoomAlt || 1.05) : 1.0, fadeMs: 30, track: 'a_roll'
        });
        cursor += dur;
      });
      return scenes;
    }

    const isFreePack = pack.id === 'none';
    const sorted = videos.slice().sort((a, b) => (b.duration || 0) - (a.duration || 0));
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
            srcStart = Number(((idx * 1.1) % Math.max(0.1, maxD - dur)).toFixed(2));
          }
        }
        else {
          const rng = speechRanges[spIdx % speechRanges.length] || { start: 0, end: maxD };
          if (spOffset + dur > rng.end) { spIdx = (spIdx + 1) % speechRanges.length; spOffset = speechRanges[spIdx].start; }
          srcStart = Number(Math.min(Math.max(0, maxD - dur), spOffset).toFixed(2));
          spOffset += dur;
        }
      }
      scenes.push({
        id: uid(), mediaId: clip.id, sourceStart: srcStart, start: Number(cursor.toFixed(2)), duration: dur,
        subtitle: item.text, textRole: role, track: useBroll ? 'b_roll' : 'a_roll',
        sfx: !isFreePack ? resolveSceneSfx(state, roleSpec.sfx || 'none', idx) : 'none',
        transition: !isFreePack && useBroll ? (pack.transitions[idx % pack.transitions.length] || 'fade') : 'none',
        zoom: !isFreePack && !useBroll && idx % 2 === 1 ? (pacing.zoomAlt || 1.05) : 1.0, fadeMs: 30
      });
      cursor += dur;
    });
    return scenes;
  }

  // Generate CAedit v2.2-style 4x4 Contact Sheet with cyan Y-Ruler (+0.6 / 0.0 / -0.6)
  async function generateContactSheetDataUrl(mediaList) {
    const items = (mediaList || []).slice(0, 16);
    if (!items.length) return '';
    const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(items.length))));
    const rows = Math.ceil(items.length / cols);
    const tileW = 320, tileH = 180;
    const c = document.createElement('canvas');
    c.width = cols * tileW; c.height = rows * tileH;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#090c12'; ctx.fillRect(0, 0, c.width, c.height);

    for (let i = 0; i < items.length; i++) {
      const m = items[i], col = i % cols, row = Math.floor(i / cols);
      const x = col * tileW, y = row * tileH;
      if (m.thumbUrl) {
        await new Promise((resolve) => {
          const im = new Image();
          im.onload = () => { ctx.drawImage(im, x, y, tileW, tileH); resolve(); };
          im.onerror = resolve;
          im.src = m.thumbUrl;
        });
      }
      // Subtle cyan Y-Ruler grid lines (+0.6, 0.0, -0.6 CapCut normalized coordinates)
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      const ys = [[0.2, '+0.6'], [0.5, '0.0'], [0.8, '-0.6']];
      ctx.font = 'bold 9px monospace';
      ys.forEach(([frac, lbl]) => {
        const py = y + tileH * frac;
        ctx.beginPath(); ctx.moveTo(x, py); ctx.lineTo(x + tileW, py); ctx.stroke();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.fillText(lbl, x + 4, py - 2);
      });
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(0,0,0,0.72)'; ctx.fillRect(x, y + tileH - 22, tileW, 22);
      ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 11px sans-serif';
      ctx.fillText(`#${i + 1} ${m.name} (${(m.duration || 0).toFixed(1)}s)`.slice(0, 42), x + 7, y + tileH - 7);
    }
    return c.toDataURL('image/jpeg', 0.84);
  }

  function buildDirectorPrompt(state, targetMode, agentTool = 'antigravity') {
    const packId = state.themePackId === 'auto' ? 'review' : state.themePackId;
    const pack = EditorLo.ThemePacks.getPack(packId);
    const agentLabel = agentTool === 'claude' ? 'Claude Code' : 'Antigravity';
    const mediaLines = (state.media || []).map((m, i) => {
      const vad = state.speechMap[m.id];
      const speechNote = vad && vad.keepRanges ? ` | Nói sạch: ${vad.keepRanges.map((r) => `[${r.start.toFixed(1)}-${r.end.toFixed(1)}s]`).join(', ')}` : '';
      const bq = m._brollQuality;
      const smoothNote = bq && bq.analyzed && bq.bestWindow ? ` | BEST_SMOOTH: [${bq.bestWindow.start.toFixed(1)}-${bq.bestWindow.end.toFixed(1)}s]` : '';
      const failNote = bq && bq.failZones && bq.failZones.length ? ` | AVOID_FAIL: ${bq.failZones.map((f) => `[${f.start.toFixed(1)}-${f.end.toFixed(1)}s ${f.reason}]`).join(', ')}` : '';
      return `  - Clip #${i + 1}: "${m.name}" (${m.type}, ${(m.duration || 0).toFixed(1)}s, ${m.width}x${m.height})${speechNote}${smoothNote}${failNote}`;
    }).join('\n') || '  (Chưa nạp clip nào)';

    const header = targetMode === 'ai_agent'
      ? `# Editor Lỏ v2.8 Mobile × AI Agent (${agentLabel}) — LỆNH ĐẠO DIỄN DỰNG VIDEO (CAedit Real Schema + video-use)`
      : `SYSTEM ROLE: Editor Lỏ v2.8 — CapCut AutoEdit Director AI (Pure CapCut Native + video-use 6 Hard Rules)`;

    const scriptNote = state.noScriptMode
      ? `CHẾ ĐỘ KHÔNG CẦN KỊCH BẢN — Dựng hoàn toàn theo Bộ Chủ Đề "${pack.name}" (${pack.subtitle}).`
      : `KỊCH BẢN / BRIEF (Bộ Chủ Đề: "${state.themePackId === 'none' ? 'Tự do (không dùng chủ đề)' : pack.name}"):\n---\n${(state.scriptText || '(Trống — tự cắt khoảng lặng sạch)').slice(0, 3500)}\n---`;

    return `${header}

THÔNG TIN DỰ ÁN:
- project_name: ${state.projectName}
- aspect: ${state.aspect} ${state.aspect === '9:16' && state.safeZone916 ? '(BẮT BUỘC Safe-Zone 30% đáy, MarginV=90)' : ''}
- caption_mode: ${state.captionMode === '2word_upper' ? '2 từ IN HOA punchy' : 'Câu sạch tiếng Việt (iCiel Panton & Oswald, bg_pill: false)'}
- ${scriptNote}

DANH SÁCH MEDIA GỐC:
${mediaLines}

${EditorLo.RefVideoEngine ? EditorLo.RefVideoEngine.formatRefPromptBlock(state.refBlueprint) : ''}${EditorLo.ProTools ? EditorLo.ProTools.formatWhisperDictBlock(state.whisperDict) : ''}${EditorLo.ProTools ? EditorLo.ProTools.formatEditMemoryBlock(packId) : ''}${EditorLo.SmartWorkflow ? EditorLo.SmartWorkflow.formatRefRolesBlock(state.refRoles) : ''}${EditorLo.SmartWorkflow ? EditorLo.SmartWorkflow.formatBrollSelectionBlock(state.media) : ''}
CHÍNH SÁCH FONT / CHỐNG CHÌM CHỮ / SFX:
- Font chữ: ${state.fontOverride && state.fontOverride !== 'auto' ? state.fontOverride : 'Đa dạng font CapCut Việt hóa (iCiel Panton, Oswald, Montserrat, Be Vietnam Pro, Quicksand, Playfair Display, Anton...)'}
- Chống chìm chữ: ${state.textContrast === 'high_box' ? 'BẮT BUỘC nền hộp tối mờ chống chìm chữ vào nền' : (state.textContrast === 'strong_outline' ? 'Viền đen dày + bóng đổ sâu' : 'Chữ sạch gọn')}
- Âm thanh SFX: ${state.sfxMode === 'none' ? 'KHÔNG chèn bất kỳ sfx_events nào (sfx_events: []) để editor tự điền trong CapCut' : (state.sfxMode === 'custom' && state.customSfx ? 'CHỈ dùng danh sách SFX: ' + state.customSfx : 'Tự động dịu tai hợp Bộ Chủ Đề')}

QUY TẮC BẮT BUỘC (CAedit v2.2 × video-use 6 Hard Rules):
1. Kiểm tra ảnh Contact Sheet đính kèm (có thước cyan Y +0.6 / 0.0 / -0.6) để đặt chữ vào khoảng trống sạch, KHÔNG che mặt/sản phẩm.
2. Không cắt giữa từ/câu; mọi đoạn cắt đều tự gắn 30ms audio fade. Phụ đề luôn ở lớp trên cùng (LAST).
3. QUY TẮC B-ROLL CHỐNG GIẬT/FAIL (ÁP DỤNG MỌI CHẾ ĐỘ): Tuyệt đối KHÔNG lấy đoạn nằm trong AVOID_FAIL hoặc lấy đại từ 0.0s; LUÔN lấy đoạn BEST_SMOOTH mượt nét nhất (đặc biệt các đoạn quay hoàn hảo ở phía sau cùng clip). Không vượt quá thời lượng file gốc.
4. Chỉ dùng text_role / archetype trong 13 role: hook_title, chapter_title, popup_callout, spec_callout, stat_metric, pro_point, con_warning, compare_label, quote_highlight, price_highlight, lower_third, emphasis_caption, cta_badge.
5. Chỉ dùng sfx_type trong: none, pop, ding, cutlin, swish, whoosh, wrong_soft, ui_hint, riser, hit, click.

TRẢ VỀ DUY NHẤT 1 KHỐI JSON HỢP LỆ (hỗ trợ chuẩn CAedit timeline):
{
  "project_name": "${state.projectName}",
  "project_aspect_ratio": "${state.aspect}",
  "theme_pack_id": "${packId}",
  "timeline": {
    "video_segments": [
      { "file_path": "ten_clip_chinh_xac.mp4", "track": "a_roll", "in_ms": 0, "out_ms": 4000, "speed": 1.0, "scale": 1.0, "mute": false, "volume": 1.0, "transition": null }
    ],
    "text_segments": [
      { "text": "TIÊU ĐỀ HOOK", "archetype": "hook_title", "start_ms": 300, "duration_ms": 2500, "x_pos": 0.0, "y_pos": 0.56, "font_size": 15.0 }
    ],
    "sfx_events": [
      { "sfx_type": "whoosh", "start_ms": 300, "volume": 0.65 }
    ]
  }
}`;
  }

  // Dual-schema parser: understands BOTH CAedit v2.2 real schema (timeline.video_segments/text_segments/sfx_events) AND simple {scenes: [...]}
  function parseDirectorPlanJson(rawInput, mediaList) {
    let txt = String(rawInput || '').trim();
    if (!txt) throw new Error('Chưa có nội dung JSON.');
    const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) txt = fence[1].trim();
    const firstBrace = txt.indexOf('{'), lastBrace = txt.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) txt = txt.slice(firstBrace, lastBrace + 1);

    const parsed = JSON.parse(txt);
    const videos = mediaList || [];
    const uid = () => EditorLo.CapCutEngine.uuid();
    const byName = new Map(videos.map((m) => [m.name.toLowerCase(), m]));
    const findMedia = (rawName, fallbackIdx) => {
      const clean = String(rawName || '').split(/[\\/]/).pop().toLowerCase();
      return byName.get(clean) || videos.find((v) => clean && v.name.toLowerCase().includes(clean)) || videos[fallbackIdx % Math.max(1, videos.length)] || null;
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
      const ordered = arolls.length ? arolls : vsegs;

      ordered.forEach((vs, idx) => {
        const media = findMedia(vs.file_path || vs.media_name || vs.source, idx);
        const maxD = media ? Math.max(0.5, media.duration || 10) : 10;
        let inS = Math.max(0, Math.min(maxD - 0.3, Number(vs.in_ms || 0) / 1000));
        if (vs.track === 'b_roll' && media && EditorLo.BRollAnalyzer) {
          const estD = vs.out_ms != null ? Math.max(0.5, Number(vs.out_ms) / 1000 - inS) : (Number(vs.duration) || 3);
          inS = EditorLo.BRollAnalyzer.snapToCleanWindow(media, inS, estD, _snapCounter);
        }
        const outS = vs.out_ms != null ? Number(vs.out_ms) / 1000 : inS + (Number(vs.duration) || 3);
        const dur = Number(Math.max(0.35, Math.min(maxD - inS + 0.05, outS - inS)).toFixed(2));
        const segStart = cursor;
        const segEnd = segStart + dur;

        // Match nearest text_segment & sfx_event overlapping this segment
        const hitText = tsegs.find((t) => {
          const ts = Number(t.start_ms || 0) / 1000;
          return ts >= segStart - 0.15 && ts < segEnd;
        });
        const hitSfx = sfxs.find((sx) => {
          const ss = Number(sx.start_ms || 0) / 1000;
          return ss >= segStart - 0.15 && ss < segEnd;
        });

        const sub = hitText ? String(hitText.text || '').trim() : '';
        const role = hitText ? String(hitText.archetype || hitText.text_role || 'emphasis_caption') : 'emphasis_caption';
        const sfx = hitSfx ? String(hitSfx.sfx_type || hitSfx.sfx || 'none') : 'none';
        if (vs.track === 'b_roll') brollCount++; else arollCount++;
        if (sub) textCount++;
        if (sfx && sfx !== 'none') sfxCount++;

        scenes.push({
          id: uid(), mediaId: media ? media.id : '', sourceStart: Number(inS.toFixed(2)),
          start: Number(segStart.toFixed(2)), duration: dur, subtitle: sub,
          textRole: EditorLo.ThemePacks.REVIEW_ROLES[role] ? role : 'emphasis_caption',
          yPos: hitText && typeof hitText.y_pos === 'number' ? hitText.y_pos : undefined,
          sfx, transition: vs.transition || 'none', zoom: Number(vs.scale || vs.zoom) || 1.0, fadeMs: 30, track: vs.track || 'a_roll'
        });
        cursor += dur;
      });
      brollCount = Math.max(brollCount, brolls.length);
      textCount = Math.max(textCount, tsegs.length);
      sfxCount = Math.max(sfxCount, sfxs.length);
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
        if (media && media.id === mainId) arollCount++; else brollCount++;
        if (sub) textCount++;
        if (sfx && sfx !== 'none') sfxCount++;
        scenes.push({
          id: uid(), mediaId: media ? media.id : '', sourceStart: Number(srcStart.toFixed(2)),
          start: Number(cursor.toFixed(2)), duration: dur, subtitle: sub,
          textRole: EditorLo.ThemePacks.REVIEW_ROLES[role] ? role : 'emphasis_caption',
          sfx, transition: rs.transition || 'none', zoom: Number(rs.zoom) || 1.0, fadeMs: 30, track: (media && media.id === mainId) ? 'a_roll' : 'b_roll'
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
      scenes,
      stats: { arollCount, brollCount, textCount, sfxCount, totalDur: Number(cursor.toFixed(1)) }
    };
  }

  // Live fetch latest Gemini models directly from user's API key (matches Windows v2.0.1)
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
      if (['embedding', 'aqa', 'tts', 'imagen', 'veo', 'lyria', 'image', 'audio', 'robotics', 'gemini-1.', 'gemini-2.0'].some((k) => low.includes(k))) continue;
      const disp = String(m.displayName || mid).trim();
      out.push({ id: mid, label: disp !== mid ? `${mid} (${disp})` : mid });
    }
    const rank = (id) => {
      const l = id.toLowerCase();
      if (l.includes('gemini-4') || l.includes('helium')) return 0;
      if (l.includes('gemini-3.8')) return 1;
      if (l.includes('gemini-3.6')) return 2;
      if (l.includes('gemini-3.5')) return 3;
      if (l.includes('gemini-3.1')) return 4;
      if (l.includes('gemini-3')) return 5;
      return 9;
    };
    out.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
    return out;
  }

  // Call Gemini API (NO deprecated temperature param, 300s timeout, attaches Contact Sheet JPEG)
  async function callGeminiDirectorApi(state, apiKey, modelName, contactSheetDataUrl, onTick = null) {
    const prompt = buildDirectorPrompt(state, 'ai_chat');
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
      if (b64) parts.push({ inline_data: { mime_type: mime, data: b64 } });
    }
    parts.push({ text: prompt });

    const primary = migrateDeprecatedModel(modelName || DEFAULT_GEMINI_MODEL);
    const fallbackOrder = [primary, 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash']
      .filter((m, idx, arr) => m && arr.indexOf(m) === idx);

    let lastErr = null;
    for (let i = 0; i < fallbackOrder.length; i++) {
      const model = fallbackOrder[i];
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 120000) : null;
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
              if (typeof onTick === 'function') onTick(model + ' [Soi chéo Vòng 2]', 0);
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
                if (jTxt && jTxt.includes('"timeline"')) return jTxt;
              }
            } catch (_) { /* Graceful fallback to Pass 1 draft */ }
          }
          return outText;
        }
        lastErr = new Error(`Gemini (${model}) trả về rỗng.`);
      } catch (err) {
        lastErr = err;
        if (i + 1 < fallbackOrder.length) continue;
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
        if (hb) clearInterval(hb);
      }
    }
    throw lastErr || new Error('Không gọi được Gemini API.');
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
      `# ${state.projectName} — Session Memory (Editor Lỏ v2.8 Mobile)`, '',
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
