(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  function cloneScenes(scenes) {
    return (scenes || []).map((s) => ({ ...s }));
  }

  function repackTimeline(scenes) {
    let cur = 0;
    return (scenes || []).map((s) => {
      const dur = Number(Math.max(0.35, Number(s.duration) || 1.5).toFixed(2));
      const out = { ...s, start: Number(cur.toFixed(2)), duration: dur };
      cur += dur;
      return out;
    });
  }

  function serializeTimelineForAgent(state) {
    const mMap = new Map((state.media || []).map((m) => [m.id, m]));
    return {
      project_name: state.projectName,
      project_aspect_ratio: state.aspect,
      theme_pack_id: state.themePackId,
      scenes: (state.scenes || []).map((sc, i) => {
        const m = mMap.get(sc.mediaId);
        const am = sc.audioMediaId ? mMap.get(sc.audioMediaId) : null;
        return {
          index: i + 1,
          locked: Boolean(sc.locked),
          media_name: m ? m.name : '',
          source_start: Number(sc.sourceStart || 0),
          duration: Number(sc.duration || 2),
          track: sc.track || 'a_roll',
          audio_media_name: am && am.id !== (m && m.id) ? am.name : undefined,
          audio_source_start: am && am.id !== (m && m.id) ? Number(sc.audioSourceStart || 0) : undefined,
          subtitle: sc.subtitle || '',
          text_role: sc.textRole || 'emphasis_caption',
          sfx: sc.sfx || 'none',
          transition: sc.transition || 'none',
          zoom: Number(sc.zoom || 1.0)
        };
      })
    };
  }

  async function callGeminiAgentEdit(state, userInstruction, onStatus = () => {}) {
    const apiKey = String(state.geminiApiKey || '').trim();
    if (apiKey.length <= 10) throw new Error('NO_API_KEY');

    const playable = (state.media || []).filter((m) => m && m.playable !== false && !m.excluded);
    const mediaCatalog = playable.map((m, i) => {
      const vad = state.speechMap && state.speechMap[m.id];
      const bq = m._brollQuality;
      return `  #${i + 1} "${m.name}" (${m.type}, ${(m.duration || 0).toFixed(1)}s${vad && vad.hasSpeech ? ', CÓ THOẠI' : ', B-ROLL'}${bq && bq.bestWindow ? `, mượt [${bq.bestWindow.start}-${bq.bestWindow.end}s]` : ''})`;
    }).join('\n');

    const currentTl = serializeTimelineForAgent(state);
    const lockedByIndex = new Map();
    (state.scenes || []).forEach((sc, idx) => {
      if (sc && sc.locked) lockedByIndex.set(idx, { ...sc });
    });
    const lockedHint = lockedByIndex.size
      ? `- CẢNH ĐÃ KHÓA (locked: true): Các cảnh #${Array.from(lockedByIndex.keys()).map((i) => i + 1).join(', #')} đã được người dùng chỉnh tay và khóa 🔒 — TUYỆT ĐỐI GIỮ NGUYÊN vị trí, thời lượng, media và phụ đề của chúng!\n`
      : '';
    const sourceLogBlock = (state._lastSourceLog && EditorLo.DirectorEngine && typeof EditorLo.DirectorEngine.formatSourceLogForPrompt === 'function')
      ? EditorLo.DirectorEngine.formatSourceLogForPrompt(state._lastSourceLog)
      : '';
    const prompt = `BẠN LÀ AI AGENT BIÊN TẬP VIDEO CHỦ ĐỘNG (Editor Lỏ v3.4 Mobile - CÓ MẮT XEM HÌNH & TAI ĐỌC THOẠI).
Người dùng vừa ra lệnh chỉnh sửa trực tiếp timeline hiện tại:
"${userInstruction}"

KHO MEDIA HỢP LỆ TRÊN MÁY:
${mediaCatalog}

${sourceLogBlock}TIMELINE HIỆN TẠI (${currentTl.scenes.length} cảnh):
${JSON.stringify(currentTl, null, 2)}

NHIỆM VỤ:
- Quan sát ảnh Contact Sheet đính kèm + Bản Bóc Thoại & Nhật ký cảnh quay để thực hiện CHÍNH XÁC yêu cầu chỉnh sửa của người dùng (cắt ngắn/rút gọn, xóa cảnh, đổi thứ tự, chèn B-Roll khớp đúng hình ảnh, cắt câu nói vấp, viết lại phụ đề tiếng Việt bắt mắt hơn, đổi nhịp nhanh/chậm, đổi SFX hoặc khung hình).
${lockedHint}- Nếu phủ B-Roll lên lời thoại A-Roll, GIỮ NGUYÊN "audio_media_name" và "audio_source_start" để không làm đứt tiếng người nói!
- Giữ đúng tên file trong KHO MEDIA HỢP LỆ, không để source_start + duration vượt quá thời lượng file gốc, không tạo cảnh lỗi <0.45s.
- Trả về DUY NHẤT 1 KHỐI JSON hợp lệ gồm:
{
  "agent_reply": "Giải thích ngắn gọn bằng tiếng Việt (1-3 câu) những gì bạn vừa chỉnh sửa trên timeline",
  "project_aspect_ratio": "${state.aspect}",
  "theme_pack_id": "${state.themePackId}",
  "scenes": [
    {
      "media_name": "ten_file_chinh_xac.mp4",
      "source_start": 0.5,
      "duration": 2.4,
      "track": "a_roll",
      "audio_media_name": "ten_clip_thoai_neu_phu_broll.mp4",
      "audio_source_start": 2.0,
      "subtitle": "Câu chữ tiếng Việt ngắn gọn",
      "text_role": "hook_title",
      "sfx": "whoosh",
      "transition": "fade",
      "zoom": 1.03
    }
  ]
}`;

    const parts = [];
    const sheets = Array.isArray(state._lastContactSheets) ? state._lastContactSheets : [];
    sheets.slice(0, 2).forEach((sUrl, idx) => {
      if (!sUrl || !sUrl.startsWith('data:image/')) return;
      const [meta, b64] = sUrl.split(',');
      const mime = (meta.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
      if (b64) {
        parts.push({ text: `[CONTACT SHEET #${idx + 1}]: Quan sát hình ảnh thực tế trong từng clip.` });
        parts.push({ inline_data: { mime_type: mime, data: b64 } });
      }
    });
    parts.push({ text: prompt });

    const primary = EditorLo.DirectorEngine.migrateDeprecatedModel(state.geminiModel || EditorLo.DirectorEngine.DEFAULT_GEMINI_MODEL);
    const fetched = Array.isArray(state.fetchedModelIds) ? state.fetchedModelIds.slice(0, 3) : [];
    const models = [primary, ...fetched, 'gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].filter((m, idx, arr) => m && arr.indexOf(m) === idx);
    let lastErr = null;

    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      onStatus(`AI Agent (${model}) đang xem hình & sửa timeline...`);
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      });
      if (!resp.ok) {
        lastErr = new Error(`HTTP ${resp.status} (${model})`);
        if ([400, 404, 429, 503].includes(resp.status) && i + 1 < models.length) continue;
        throw lastErr;
      }
      const data = await resp.json();
      const rawTxt = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts
        ? data.candidates[0].content.parts.map((p) => p.text || '').join('\n')
        : '';
      if (!rawTxt) continue;
      let clean = rawTxt.trim();
      const fence = clean.match(/```(?:json)?\s*([\s\S]*?)```/i);
      if (fence) clean = fence[1].trim();
      const fb = clean.indexOf('{'), lb = clean.lastIndexOf('}');
      if (fb !== -1 && lb > fb) clean = clean.slice(fb, lb + 1);
      const parsedObj = JSON.parse(clean);
      const planRes = EditorLo.DirectorEngine.parseDirectorPlanJson(clean, state.media);
      // Deterministically protect user-locked scenes so AI NEVER overwrites manual edits!
      if (lockedByIndex.size && Array.isArray(planRes.scenes)) {
        const merged = planRes.scenes.slice();
        lockedByIndex.forEach((origSc, idx) => {
          if (idx < merged.length) merged[idx] = { ...origSc, locked: true };
          else merged.push({ ...origSc, locked: true });
        });
        planRes.scenes = repackTimeline(merged);
      }
      return {
        ok: true,
        via: 'gemini',
        model,
        reply: parsedObj.agent_reply || `Đã chỉnh sửa xong (${planRes.scenes.length} cảnh, ${planRes.stats.totalDur}s).`,
        planRes
      };
    }
    throw lastErr || new Error('AI Agent không nhận được phản hồi hợp lệ.');
  }

  // Smart Offline Local Agent Editor (respects 🔒 locked scenes!)
  function runLocalAgentEdit(state, userInstruction) {
    const low = String(userInstruction || '').toLowerCase().trim();
    let scenes = cloneScenes(state.scenes || []);
    const actions = [];
    const patch = {};
    let mutatedTimeline = false;

    // 1. Delete specific scene number: "xóa cảnh 2", "bỏ cảnh 3", "xóa cảnh cuối", "bỏ cảnh đầu"
    const mDel = low.match(/(?:xóa|xoa|bỏ|bo)\s*(?:cảnh|canh|đoạn|doan)\s*(\d+|cuối|cuoi|đầu|dau)/);
    if (mDel && scenes.length > 1) {
      const arg = mDel[1];
      let idx = -1;
      if (arg === 'cuối' || arg === 'cuoi') idx = scenes.length - 1;
      else if (arg === 'đầu' || arg === 'dau') idx = 0;
      else idx = Math.max(0, Math.min(scenes.length - 1, parseInt(arg, 10) - 1));
      if (idx >= 0 && idx < scenes.length) {
        if (scenes[idx].locked) {
          actions.push(`Cảnh #${idx + 1} đang khóa 🔒 (hãy mở khóa trước khi xóa)`);
        } else {
          scenes.splice(idx, 1);
          scenes = repackTimeline(scenes);
          mutatedTimeline = true;
          actions.push(`Đã xóa cảnh #${idx + 1} (còn ${scenes.length} cảnh)`);
        }
      }
    }

    // 2. Swap two scenes: "đảo cảnh 1 và 3" / "đổi cảnh 2 với 4"
    const mSwap = low.match(/(?:đảo|dao|đổi|doi)\s*(?:cảnh|canh)\s*(\d+)\s*(?:và|va|với|voi|sang|-)\s*(?:cảnh|canh)?\s*(\d+)/);
    if (mSwap && scenes.length >= 2) {
      const a = parseInt(mSwap[1], 10) - 1, b = parseInt(mSwap[2], 10) - 1;
      if (a >= 0 && b >= 0 && a < scenes.length && b < scenes.length && a !== b) {
        if (scenes[a].locked || scenes[b].locked) {
          actions.push('Không đổi vị trí cảnh đang khóa 🔒');
        } else {
          const tmp = scenes[a]; scenes[a] = scenes[b]; scenes[b] = tmp;
          scenes = repackTimeline(scenes);
          mutatedTimeline = true;
          actions.push(`Đã đổi vị trí cảnh #${a + 1} ↔ cảnh #${b + 1}`);
        }
      }
    }

    // 3. Target duration trim: "còn 15 giây", "rút gọn 20s", "ngắn lại 12 giây"
    const mDur = low.match(/(?:còn|con|rút gọn|rut gon|ngắn|ngan|tối đa|toi da)\s*(?:khoảng|tam|tầm)?\s*(\d{1,3})\s*(?:giây|giay|s\b)/);
    if (mDur && scenes.length > 0) {
      const targetSec = Math.max(5, Math.min(180, parseInt(mDur[1], 10)));
      const curDur = scenes.reduce((s, x) => s + (Number(x.duration) || 1), 0);
      if (curDur > targetSec + 0.5) {
        const ratio = targetSec / curDur;
        const trimmed = [];
        let acc = 0;
        for (const sc of scenes) {
          if (sc.locked) { trimmed.push({ ...sc }); acc += Number(sc.duration) || 1.5; continue; }
          const nd = Number(Math.max(0.9, (Number(sc.duration) || 2) * ratio).toFixed(2));
          if (acc + nd > targetSec + 0.6 && trimmed.length >= 2) break;
          trimmed.push({ ...sc, duration: nd });
          acc += nd;
        }
        scenes = repackTimeline(trimmed);
        mutatedTimeline = true;
        actions.push(`Đã rút gọn timeline từ ${curDur.toFixed(1)}s → ${acc.toFixed(1)}s`);
      }
    }

    // 4. Faster / Slower pacing (skips locked scenes!)
    if (/(nhịp nhanh|nhip nhanh|cắt nhanh|cat nhanh|gấp hơn|nhanh hơn)/.test(low) && scenes.length > 0) {
      scenes = repackTimeline(scenes.map((sc) => sc.locked ? sc : ({ ...sc, duration: Number(Math.max(0.85, Math.min(2.0, (Number(sc.duration) || 2) * 0.72)).toFixed(2)) })));
      mutatedTimeline = true;
      actions.push('Đã đẩy nhịp cắt nhanh & gọn hơn (giữ nguyên cảnh khóa 🔒)');
    } else if (/(nhịp chậm|nhip cham|chậm hơn|cham hon|thư giãn|chill)/.test(low) && scenes.length > 0) {
      scenes = repackTimeline(scenes.map((sc) => sc.locked ? sc : ({ ...sc, duration: Number(Math.min(5.0, (Number(sc.duration) || 2) * 1.25).toFixed(2)) })));
      mutatedTimeline = true;
      actions.push('Đã giãn nhịp cắt êm & chậm hơn (+25%, giữ nguyên cảnh khóa 🔒)');
    }

    // 5. Clear all subtitles / Tidy up
    if (/(xóa phụ đề|xoa phu de|bỏ chữ|bo chu|tắt chữ|tat chu)/.test(low) && scenes.length > 0) {
      scenes = scenes.map((sc) => sc.locked ? sc : ({ ...sc, subtitle: '', subtitles: [] }));
      patch.captionMode = 'none';
      mutatedTimeline = true;
      actions.push('Đã xóa phụ đề các cảnh chưa khóa');
    }
    if (/(dọn gọn|don gon|tidy|bỏ trùng|lọc trùng|xóa mờ)/.test(low) && scenes.length > 0 && EditorLo.SmartWorkflow) {
      const td = EditorLo.SmartWorkflow.tidyMobileScenes({ ...state, scenes });
      if (td.ok) { scenes = td.scenes; mutatedTimeline = true; actions.push(td.summary); }
    }

    // 6. Also merge standard settings patches from proposePlanFromChat (mode, aspect, color, SFX, BGM)
    const basePlan = EditorLo.DirectorEngine.proposePlanFromChat(userInstruction, state);
    Object.assign(patch, basePlan.patch || {});
    if (Object.keys(basePlan.patch || {}).length) {
      basePlan.actions.forEach((a) => { if (!actions.includes(a)) actions.push(a); });
    }

    return {
      ok: true,
      via: 'local',
      mutatedTimeline,
      scenes,
      patch,
      needsRebuild: !mutatedTimeline && Object.keys(patch).length > 0,
      reply: actions.length
        ? actions.join(' · ') + (!state.geminiApiKey ? ' (Gắn Gemini API Key ở ⚙ API để AI Agent tự viết lại phụ đề & biên tập sáng tạo sâu hơn!)' : '')
        : 'Chưa nhận diện rõ lệnh sửa cụ thể. Thử: "rút gọn còn 15 giây", "xóa cảnh 2", "nhịp nhanh hơn", hoặc gắn Gemini API Key để ra lệnh tự do!'
    };
  }

  EditorLo.AIAgent = {
    cloneScenes,
    repackTimeline,
    serializeTimelineForAgent,
    callGeminiAgentEdit,
    runLocalAgentEdit
  };
})(window);
