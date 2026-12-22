(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'editor_lo_mobile_v2_3';

  const state = {
    projectName: 'EditorLo_Mobile',
    aspect: '9:16',
    noScriptMode: false,
    themePackId: 'auto',
    autoThemeTitles: true,
    directorTarget: 'auto_gemini',
    agentTool: 'antigravity',
    geminiApiKey: '',
    geminiModel: 'gemini-4-hydrogen',
    captionMode: '2word_auto',
    burnSubMobile: true,
    safeZone916: true,
    autoCutSilence: true,
    removeFillers: true,
    enableSfx: true,
    sfxMode: 'auto',
    customSfx: '',
    textContrast: 'high_box',
    fontOverride: 'auto',
    refBlueprint: null,
    enableBgm: false,
    windowsBaseDir: '',
    scriptText: '',
    sourceFolderName: '',
    media: [],
    activeMediaId: null,
    speechMap: {},
    scenes: [],
    selectedSceneId: null,
    colorGrade: { presetId: 'none', customLut: null, lutStrength: 100, brightness: 0, contrast: 0, saturation: 0, temperature: 0, highlights: 0, shadows: 0, vignette: 0 },
    chatLog: [{ role: 'ai', text: 'Chào bạn! Nạp video/ảnh, chọn Bộ Chủ Đề (có sẵn Làm đẹp / Salon, Review, Vlog...) rồi bấm Dựng Tự Động — xong xuất thẳng video mở bằng CapCut điện thoại!' }],
    pendingPlan: null,
    playhead: 0, isPlaying: false, bypassColor: false, showSafeGuide: false, mutedPreview: false,
    isExportingVideo: false, exportAbortRef: null,
    rafId: null, lastTs: 0, loadedVideoUrl: '', modalDownloadName: 'output.txt'
  };

  function toast(msg) {
    const el = $('toastEl');
    if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 3400);
  }
  function escapeHtml(s) { return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function fmtTime(sec) { const s = Math.max(0, Number(sec) || 0); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`; }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        theme: document.documentElement.getAttribute('data-theme') || 'dark',
        projectName: state.projectName, aspect: state.aspect, noScriptMode: state.noScriptMode,
        themePackId: state.themePackId, autoThemeTitles: state.autoThemeTitles,
        directorTarget: state.directorTarget, agentTool: state.agentTool,
        geminiApiKey: state.geminiApiKey, geminiModel: state.geminiModel,
        captionMode: state.captionMode, burnSubMobile: state.burnSubMobile, safeZone916: state.safeZone916,
        autoCutSilence: state.autoCutSilence, removeFillers: state.removeFillers,
        enableSfx: state.enableSfx, sfxMode: state.sfxMode, customSfx: state.customSfx, textContrast: state.textContrast, fontOverride: state.fontOverride, refBlueprint: state.refBlueprint, enableBgm: state.enableBgm,
        windowsBaseDir: state.windowsBaseDir, scriptText: state.scriptText,
        chatLog: state.chatLog.slice(-16), colorGrade: { ...state.colorGrade, customLut: null }
      }));
    } catch (_) {}
  }

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!p) return;
      if (p.theme) document.documentElement.setAttribute('data-theme', p.theme);
      ['projectName', 'aspect', 'themePackId', 'directorTarget', 'agentTool', 'geminiApiKey', 'geminiModel', 'captionMode', 'sfxMode', 'customSfx', 'textContrast', 'fontOverride', 'windowsBaseDir', 'scriptText'].forEach((k) => {
        if (typeof p[k] === 'string') state[k] = p[k];
      });
      ['noScriptMode', 'autoThemeTitles', 'burnSubMobile', 'safeZone916', 'autoCutSilence', 'removeFillers', 'enableSfx', 'enableBgm'].forEach((k) => {
        if (typeof p[k] === 'boolean') state[k] = p[k];
      });
      if (Array.isArray(p.chatLog) && p.chatLog.length) state.chatLog = p.chatLog;
      if (p.colorGrade && typeof p.colorGrade === 'object') state.colorGrade = { ...state.colorGrade, ...p.colorGrade, customLut: null };
      if (p.refBlueprint && typeof p.refBlueprint === 'object') state.refBlueprint = p.refBlueprint;
      state.geminiModel = EditorLo.DirectorEngine.migrateDeprecatedModel(state.geminiModel);
    } catch (_) {}
  }

  function populateModelSelect(modelsList) {
    const sel = $('selectGeminiModel');
    sel.innerHTML = '';
    modelsList.forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m.id; opt.textContent = m.label || m.id;
      sel.appendChild(opt);
    });
    const customOpt = document.createElement('option');
    customOpt.value = '__custom__'; customOpt.textContent = 'Tự nhập mã Model ID khác...';
    sel.appendChild(customOpt);
    setModelControlValue(state.geminiModel);
  }

  function setModelControlValue(modelId) {
    const m = EditorLo.DirectorEngine.migrateDeprecatedModel(modelId);
    const sel = $('selectGeminiModel'), customInp = $('inputCustomModel');
    const exists = Array.from(sel.options).some((o) => o.value === m && m !== '__custom__');
    if (exists) { sel.value = m; customInp.style.display = 'none'; customInp.value = ''; }
    else { sel.value = '__custom__'; customInp.style.display = 'block'; customInp.value = m; }
  }

  function getTotalDuration() {
    if (state.scenes.length) return state.scenes.reduce((mx, sc) => Math.max(mx, sc.start + sc.duration), 0);
    const m = getPreviewMediaFallback();
    return m ? (m.duration || 4) : 0;
  }
  function getPreviewMediaFallback() { return state.media.length ? (state.media.find((m) => m.id === state.activeMediaId) || state.media[0]) : null; }
  function getActiveSceneAt(t) {
    if (!state.scenes.length) return null;
    for (const sc of state.scenes) if (t >= sc.start && t < sc.start + sc.duration) return sc;
    return state.scenes[state.scenes.length - 1];
  }
  function syncCanvasAspect() {
    const c = $('previewCanvas');
    if (state.aspect === '9:16') { c.width = 540; c.height = 960; }
    else if (state.aspect === '1:1') { c.width = 720; c.height = 720; }
    else { c.width = 960; c.height = 540; }
  }
  function classifyFileExt(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'cube') return 'cube';
    if (ext === 'srt' || ext === 'txt' || ext === 'md') return 'script';
    if ((file.type && file.type.startsWith('image/')) || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) return 'image';
    if ((file.type && file.type.startsWith('video/')) || ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi', 'mts'].includes(ext)) return 'video';
    return 'other';
  }

  function probeAndThumbnail(file, objectUrl, type) {
    return new Promise((resolve) => {
      if (type === 'image') {
        const img = new Image();
        img.onload = () => resolve({ duration: 4.0, width: img.naturalWidth || 1080, height: img.naturalHeight || 1920, thumbUrl: objectUrl, imgEl: img });
        img.onerror = () => resolve({ duration: 4.0, width: 1080, height: 1920, thumbUrl: '', imgEl: null });
        img.src = objectUrl; return;
      }
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      let done = false;
      const finish = (thumb) => {
        if (done) return; done = true;
        resolve({ duration: Number.isFinite(v.duration) && v.duration > 0 ? Number(v.duration.toFixed(2)) : 10, width: v.videoWidth || 1080, height: v.videoHeight || 1920, thumbUrl: thumb || '', imgEl: null });
        v.removeAttribute('src'); v.load();
      };
      const capture = () => {
        try { const c = document.createElement('canvas'); c.width = 240; c.height = 135; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); finish(c.toDataURL('image/jpeg', 0.72)); } catch (_) { finish(''); }
      };
      v.onloadeddata = () => { try { const t = Math.min(0.4, Math.max(0, (v.duration || 1) * 0.1)); if (Math.abs(v.currentTime - t) > 0.05) v.currentTime = t; else capture(); } catch (_) { capture(); } };
      v.onseeked = capture; v.onerror = () => finish(''); setTimeout(() => finish(''), 4000); v.src = objectUrl;
    });
  }

  async function addMediaFiles(fileList, fromFolder = false) {
    const allFiles = Array.from(fileList || []).filter((f) => f && f.name && !f.name.startsWith('.'));
    if (!allFiles.length) return;
    allFiles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    const mediaFiles = [];
    let foundScript = null, foundCube = null;
    for (const f of allFiles) {
      const k = classifyFileExt(f);
      if (k === 'video' || k === 'image') mediaFiles.push({ file: f, kind: k });
      else if (k === 'script' && !foundScript) foundScript = f;
      else if (k === 'cube' && !foundCube) foundCube = f;
    }
    if (!mediaFiles.length) { toast('Không tìm thấy file video/ảnh hợp lệ.'); return; }

    if (fromFolder) {
      const rel = mediaFiles[0].file.webkitRelativePath || '';
      const fn = rel.includes('/') ? rel.split('/')[0] : '';
      if (fn) {
        state.sourceFolderName = fn;
        if (state.projectName === 'EditorLo_Mobile') { state.projectName = fn.replace(/[<>:"/\\|?*]+/g, '_'); $('inputProjectName').value = state.projectName; }
        $('folderBadge').style.display = 'block'; $('folderBadge').textContent = `Thư mục: ${fn} (${mediaFiles.length} file)`;
      }
    }

    $('runStatus').textContent = `Đang đọc ${mediaFiles.length} file...`;
    for (const { file, kind } of mediaFiles) {
      const objectUrl = URL.createObjectURL(file);
      const meta = await probeAndThumbnail(file, objectUrl, kind);
      state.media.push({ id: EditorLo.CapCutEngine.uuid(), name: file.name, type: kind, duration: meta.duration, width: meta.width, height: meta.height, fileObj: file, objectUrl, thumbUrl: meta.thumbUrl, imgEl: meta.imgEl });
      if (!state.activeMediaId) state.activeMediaId = state.media[0].id;
    }
    const extras = [];
    if (foundScript && !state.scriptText.trim()) { try { state.scriptText = await foundScript.text(); $('inputScript').value = state.scriptText; extras.push(foundScript.name); } catch (_) {} }
    if (foundCube && !state.colorGrade.customLut) { try { state.colorGrade.customLut = EditorLo.ColorLutEngine.parseCubeFile(await foundCube.text(), foundCube.name); syncColorControlsToState(); extras.push(foundCube.name); } catch (_) {} }

    renderMediaGrid(); renderWaveform(); refreshQC(); syncVideoSourceAndDraw(true); savePrefs();
    const note = extras.length ? ` (tự nạp ${extras.join(', ')})` : '';
    $('runStatus').textContent = `Đã nạp ${state.media.length} file${note}.`;
    toast(`Đã thêm ${mediaFiles.length} file${note}`);
  }

  function renderMediaGrid() {
    const grid = $('mediaGrid');
    if (!state.media.length) { grid.innerHTML = ''; return; }
    grid.innerHTML = state.media.map((m) => `
      <div class="media-card ${m.id === state.activeMediaId ? 'active' : ''}" data-mid="${m.id}">
        <img src="${m.thumbUrl || './icons/icon-192.png'}" alt="${escapeHtml(m.name)}" />
        <span class="media-dur">${m.type === 'image' ? 'ẢNH' : fmtTime(m.duration)}</span>
        <div class="media-meta">${escapeHtml(m.name)}</div>
      </div>`).join('');
    grid.querySelectorAll('.media-card').forEach((el) => el.addEventListener('click', () => {
      state.activeMediaId = el.dataset.mid; renderMediaGrid(); renderWaveform(); syncVideoSourceAndDraw(true);
    }));
  }

  // Unified subtitle drawer supporting BOTH 9:16 vertical (above TikTok/Reels UI) AND 16:9 landscape (clean YouTube bottom)
  function drawSubtitleOverlay(ctx, cw, ch, sc, currentT) {
    if (!sc || !sc.subtitle || !sc.subtitle.trim() || state.captionMode === 'none') return;
    const pack = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'review' : state.themePackId);
    const roleSpec = (pack.roles && pack.roles[sc.textRole]) || EditorLo.ThemePacks.REVIEW_ROLES.emphasis_caption;

    const is2Word = String(state.captionMode || '').startsWith('2word');
    let displayTxt = sc.subtitle.trim();
    if (is2Word) {
      const chunks = EditorLo.DirectorEngine.chunkCaption2Words(displayTxt, sc.start, sc.duration);
      const hit = chunks.find((c) => currentT >= c.start && currentT <= c.end) || chunks[chunks.length - 1];
      displayTxt = hit ? hit.text : displayTxt.toUpperCase();
    }

    const isVerticalLayout = state.captionMode.endsWith('_916') || (!state.captionMode.endsWith('_169') && state.aspect === '9:16');
    const fontSize = Math.round(cw * (isVerticalLayout ? (is2Word ? 0.062 : 0.048) : (is2Word ? 0.040 : 0.032)));
    ctx.save();
    const fontSpec = EditorLo.ThemePacks.getFontSpec(state.fontOverride || 'auto');
    ctx.font = `800 ${fontSize}px ${fontSpec.css}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

    let yPx;
    if (typeof sc.yPos === 'number') {
      const clampedY = isVerticalLayout && state.safeZone916 ? Math.max(-0.46, sc.yPos) : sc.yPos;
      yPx = ch * (0.5 - clampedY * 0.44);
    } else if (sc.textRole === 'hook_title' || sc.textRole === 'compare_label' || sc.textRole === 'chapter_title') {
      yPx = ch * (isVerticalLayout ? 0.24 : 0.18);
    } else if (isVerticalLayout) {
      yPx = ch * (state.safeZone916 ? 0.67 : 0.80);
    } else {
      yPx = ch * 0.86;
    }

    const maxW = cw * 0.88;
    const contrast = state.textContrast || 'high_box';
    if (contrast === 'high_box') {
      const m = ctx.measureText(displayTxt);
      const textW = Math.min(maxW, m.width);
      const padX = Math.round(fontSize * 0.55), padY = Math.round(fontSize * 0.34);
      const bx = (cw - textW) / 2 - padX, by = yPx - fontSize / 2 - padY;
      const bw = textW + padX * 2, bh = fontSize + padY * 2, rad = Math.min(18, Math.round(bh * 0.32));
      ctx.fillStyle = 'rgba(8, 11, 18, 0.80)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(bx, by, bw, bh, rad);
      else ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.lineWidth = Math.max(3, Math.round(fontSize * 0.12));
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.strokeText(displayTxt, cw / 2, yPx, maxW);
      ctx.fillStyle = roleSpec.color || '#FFFFFF';
      ctx.fillText(displayTxt, cw / 2, yPx, maxW);
    } else if (contrast === 'strong_outline') {
      ctx.lineWidth = Math.max(6, Math.round(fontSize * 0.24));
      ctx.strokeStyle = 'rgba(0,0,0,0.96)';
      ctx.shadowColor = 'rgba(0,0,0,0.90)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 3;
      ctx.strokeText(displayTxt, cw / 2, yPx, maxW);
      ctx.fillStyle = roleSpec.color || '#FFFFFF';
      ctx.fillText(displayTxt, cw / 2, yPx, maxW);
    } else {
      ctx.lineWidth = Math.max(4, Math.round(fontSize * 0.16));
      ctx.strokeStyle = 'rgba(0,0,0,0.88)'; ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 8;
      ctx.strokeText(displayTxt, cw / 2, yPx, maxW);
      ctx.fillStyle = roleSpec.color || '#FFFFFF';
      ctx.fillText(displayTxt, cw / 2, yPx, maxW);
    }
    ctx.restore();
  }

  function drawSafeZoneOverlay(ctx, cw, ch) {
    if (!state.showSafeGuide) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.58)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 2;
    const isVert = state.aspect === '9:16';
    const lineY = isVert ? ch * 0.72 : ch * 0.91;
    ctx.beginPath(); ctx.moveTo(0, lineY); ctx.lineTo(cw, lineY); ctx.stroke();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.9)'; ctx.font = '600 12px sans-serif';
    ctx.fillText(isVert ? 'Giới hạn chữ 9:16 (tránh nút TikTok/Reels)' : 'Giới hạn chữ 16:9 Ngang (YouTube)', 12, lineY - 8);
    ctx.restore();
  }

  // Reusable frame drawer for BOTH live preview AND on-device CapCut Mobile video export
  function renderSceneToCanvas(targetCanvas, srcEl, sc, currentT, includeSubtitles = true) {
    const ctx = targetCanvas.getContext('2d');
    const zoom = sc ? (sc.zoom || 1.0) : 1.0;
    EditorLo.ColorLutEngine.renderGradedFrame(targetCanvas, srcEl, state.colorGrade, state.bypassColor, zoom);
    if (includeSubtitles && sc) drawSubtitleOverlay(ctx, targetCanvas.width, targetCanvas.height, sc, currentT);
  }

  function drawCurrentFrame() {
    const canvas = $('previewCanvas'), ctx = canvas.getContext('2d'), vid = $('hiddenVideo');
    const sc = getActiveSceneAt(state.playhead);
    const media = sc ? (state.media.find((m) => m.id === sc.mediaId) || getPreviewMediaFallback()) : getPreviewMediaFallback();
    if (!media) {
      ctx.fillStyle = '#07090d'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#64748b'; ctx.font = '600 15px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Chọn video/ảnh ở tab Nguồn để xem trước', canvas.width / 2, canvas.height / 2);
      return;
    }
    const srcEl = media.type === 'image' ? media.imgEl : (vid.readyState >= 2 ? vid : null);
    renderSceneToCanvas(canvas, srcEl, sc, state.playhead, true);
    drawSafeZoneOverlay(ctx, canvas.width, canvas.height);
  }

  function syncVideoSourceAndDraw(forceSeek = false) {
    const vid = $('hiddenVideo'), sc = getActiveSceneAt(state.playhead);
    const media = sc ? (state.media.find((m) => m.id === sc.mediaId) || getPreviewMediaFallback()) : getPreviewMediaFallback();
    const total = getTotalDuration();
    $('timeReadout').textContent = `${fmtTime(state.playhead)} / ${fmtTime(total)}`;
    $('rngScrub').value = total > 0 ? Math.round((state.playhead / total) * 1000) : 0;
    if (!media || media.type === 'image') { if (!vid.paused) vid.pause(); drawCurrentFrame(); return; }
    if (state.loadedVideoUrl !== media.objectUrl) { state.loadedVideoUrl = media.objectUrl; vid.src = media.objectUrl; vid.muted = state.mutedPreview; vid.load(); }
    const desired = sc ? Math.max(0, Math.min((media.duration || 10) - 0.05, sc.sourceStart + (state.playhead - sc.start))) : Math.max(0, Math.min((media.duration || 10) - 0.05, state.playhead));
    if (forceSeek || Math.abs((vid.currentTime || 0) - desired) > 0.28) { try { vid.currentTime = desired; } catch (_) {} }
    drawCurrentFrame();
  }

  function tickPlay(ts) {
    if (!state.isPlaying) return;
    if (!state.lastTs) state.lastTs = ts;
    state.playhead += Math.min(0.1, (ts - state.lastTs) / 1000); state.lastTs = ts;
    if (state.playhead >= getTotalDuration()) { state.playhead = 0; stopPlayback(); syncVideoSourceAndDraw(true); renderWaveform(); return; }
    syncVideoSourceAndDraw(false); renderWaveform();
    state.rafId = requestAnimationFrame(tickPlay);
  }
  function startPlayback() {
    if (!state.media.length) { toast('Nạp video/ảnh trước đã.'); return; }
    state.isPlaying = true; state.lastTs = 0; $('btnPlayPause').textContent = '⏸ Dừng';
    const vid = $('hiddenVideo'); vid.muted = state.mutedPreview; if (vid.src) vid.play().catch(() => {});
    state.rafId = requestAnimationFrame(tickPlay);
  }
  function stopPlayback() {
    state.isPlaying = false; $('btnPlayPause').textContent = '▶ Phát';
    if (state.rafId) cancelAnimationFrame(state.rafId);
    const vid = $('hiddenVideo'); if (!vid.paused) vid.pause();
  }

  function renderWaveform() {
    const c = $('waveformCanvas'), ctx = c.getContext('2d'), w = c.width, h = c.height;
    ctx.clearRect(0, 0, w, h);
    const activeM = getPreviewMediaFallback(), vad = activeM ? state.speechMap[activeM.id] : null;
    if (!vad) {
      ctx.fillStyle = '#64748b'; ctx.font = '500 12px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Bấm Dựng Tự Động để hiện sóng âm & đoạn im lặng đã cắt', w / 2, h / 2 + 4);
      $('vadSummary').textContent = activeM ? activeM.name : 'Chưa phân tích'; return;
    }
    $('vadSummary').textContent = `Cắt ${vad.savedSec}s lặng (${vad.silenceRanges.length} đoạn)`;
    const tot = Math.max(0.1, vad.totalSec);
    ctx.fillStyle = 'rgba(244, 63, 94, 0.24)';
    for (const sr of vad.silenceRanges) ctx.fillRect((sr.start / tot) * w, 0, Math.max(2, ((sr.end - sr.start) / tot) * w), h);
    const peaks = vad.peaks || [], step = w / Math.max(1, peaks.length);
    ctx.fillStyle = '#38bdf8';
    for (let i = 0; i < peaks.length; i++) { const bh = Math.max(3, peaks[i] * (h - 12)); ctx.fillRect(i * step, (h - bh) / 2, Math.max(1.5, step - 1), bh); }
    const px = Math.max(0, Math.min(w, (state.playhead / Math.max(0.1, getTotalDuration())) * w));
    ctx.fillStyle = '#fbbf24'; ctx.fillRect(px - 1, 0, 2, h);
  }

  function renderScenes() {
    const strip = $('sceneStrip');
    $('sceneCountLabel').textContent = `Timeline (${state.scenes.length} cảnh · ${fmtTime(getTotalDuration())})`;
    if (!state.scenes.length) {
      strip.innerHTML = '<div class="muted-note" style="padding:8px;">Chưa có cảnh nào. Bấm Dựng Video Tự Động ở tab Nguồn.</div>';
      $('sceneInspector').style.display = 'none'; return;
    }
    strip.innerHTML = state.scenes.map((sc, i) => {
      const roleMeta = EditorLo.ThemePacks.REVIEW_ROLES[sc.textRole] || EditorLo.ThemePacks.REVIEW_ROLES.emphasis_caption;
      return `<div class="scene-chip ${sc.id === state.selectedSceneId ? 'selected' : ''}" data-sid="${sc.id}">
        <div class="scene-chip-top"><span>#${i + 1} · ${fmtTime(sc.start)}</span><span>${sc.duration.toFixed(1)}s</span></div>
        <div class="scene-chip-sub">${escapeHtml(sc.subtitle || '(Cắt sạch / Cảnh phụ)')}</div>
        <div class="scene-chip-tags">${escapeHtml(roleMeta.label)}${sc.sfx && sc.sfx !== 'none' ? ' · ' + sc.sfx : ''}</div>
      </div>`;
    }).join('');
    strip.querySelectorAll('.scene-chip').forEach((el) => el.addEventListener('click', () => {
      state.selectedSceneId = el.dataset.sid;
      const sc = state.scenes.find((s) => s.id === state.selectedSceneId);
      if (sc) { state.playhead = sc.start + 0.05; syncVideoSourceAndDraw(true); renderWaveform(); }
      renderScenes(); populateInspector();
    }));
    populateInspector();
  }

  function populateInspector() {
    const sc = state.scenes.find((s) => s.id === state.selectedSceneId);
    if (!sc) { $('sceneInspector').style.display = 'none'; return; }
    $('sceneInspector').style.display = 'block';
    $('insRole').value = sc.textRole || 'emphasis_caption';
    $('insSfx').value = sc.sfx || 'none';
    $('insTrans').value = sc.transition || 'none';
    $('insDur').value = sc.duration;
    $('insSub').value = sc.subtitle || '';
  }

  function recomputeSceneStarts() {
    let cur = 0;
    for (const sc of state.scenes) { sc.start = Number(cur.toFixed(2)); cur += Number(sc.duration) || 1; }
  }

  async function analyzeAllVad() {
    const map = {};
    for (const m of state.media) {
      map[m.id] = (state.autoCutSilence && m.type === 'video')
        ? await EditorLo.AudioEngine.analyzeMediaAudio(m)
        : { keepRanges: [{ start: 0, end: m.duration || 4 }], silenceRanges: [], peaks: [], totalSec: m.duration || 4, savedSec: 0 };
    }
    state.speechMap = map;
    return map;
  }

  async function runAutoEdit(preferGeminiApi = false) {
    if (!state.media.length) { toast('Chọn video/ảnh trước đã!'); return; }
    stopPlayback();
    $('runStatus').textContent = 'Đang phân tích giọng nói, khoảng lặng & quét đoạn B-Roll mượt nhất...';
    const speechMap = await analyzeAllVad();
    if (EditorLo.BRollAnalyzer) {
      await EditorLo.BRollAnalyzer.analyzeAllClips(state.media, (i, tot, name) => {
        $('runStatus').textContent = `Đang lọc bỏ đoạn giật/mờ B-Roll (${i}/${tot}): ${name}...`;
      });
    }

    if (state.colorGrade.presetId === 'none' && !state.colorGrade.customLut) {
      const pk = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'review' : state.themePackId);
      if (pk.defaultLut && pk.defaultLut !== 'none') applyLutPreset(pk.defaultLut);
    }

    const useGem = preferGeminiApi && state.geminiApiKey.trim().length > 10;
    if (useGem) {
      try {
        $('runStatus').textContent = `Đang gửi yêu cầu tới ${state.geminiModel}...`;
        const sheetUrl = await EditorLo.DirectorEngine.generateContactSheetDataUrl(state.media);
        const rawJson = await EditorLo.DirectorEngine.callGeminiDirectorApi(state, state.geminiApiKey.trim(), state.geminiModel, sheetUrl);
        $('txtDirectorJson').value = rawJson;
        $('rawJsonWrap').style.display = 'block';
        applyDirectorJson(rawJson);
        return;
      } catch (err) {
        toast(`Gemini API lỗi (${err.message}) — chuyển sang tự dựng offline.`);
      }
    }

    const parsed = state.noScriptMode ? { mode: 'empty', items: [], fillersRemoved: 0 } : EditorLo.DirectorEngine.parseScript(state.scriptText, { removeFillers: state.removeFillers });
    state.scenes = EditorLo.DirectorEngine.buildAutoTimeline(state, speechMap, parsed);
    state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
    state.playhead = 0;
    renderScenes(); renderWaveform(); refreshQC(); syncVideoSourceAndDraw(true);
    const savedTotal = Object.values(speechMap).reduce((a, b) => a + (b.savedSec || 0), 0);
    $('runStatus').textContent = `Xong ${state.scenes.length} cảnh · cắt ${savedTotal.toFixed(1)}s im lặng.`;
    toast(`Đã dựng ${state.scenes.length} cảnh! Sang tab "Xem & Xuất" để gửi thẳng CapCut.`);
  }

  function applyDirectorJson(rawText) {
    if (!state.media.length) { toast('Nạp video/ảnh trước khi áp JSON.'); return; }
    try {
      const res = EditorLo.DirectorEngine.parseDirectorPlanJson(rawText, state.media);
      if (res.projectName) { state.projectName = res.projectName; $('inputProjectName').value = state.projectName; }
      if (res.aspect && ['9:16', '16:9', '1:1'].includes(res.aspect)) { state.aspect = res.aspect; $('selectAspect').value = state.aspect; syncCanvasAspect(); }
      if (res.themePack && EditorLo.ThemePacks.THEME_PACKS.some((p) => p.id === res.themePack)) { state.themePackId = res.themePack; $('selectThemePack').value = state.themePackId; }
      state.scenes = res.scenes;
      state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
      state.playhead = 0;
      $('planStatsCard').style.display = 'grid';
      $('stAroll').textContent = res.stats.arollCount;
      $('stBroll').textContent = res.stats.brollCount;
      $('stText').textContent = res.stats.textCount;
      $('stSfx').textContent = res.stats.sfxCount;
      renderScenes(); renderWaveform(); refreshQC(); syncVideoSourceAndDraw(true); savePrefs();
      $('runStatus').textContent = `Đã áp dụng ${res.scenes.length} cảnh từ JSON AI!`;
      toast(`Đã nạp ${res.scenes.length} cảnh! Bấm "Xuất Video → Gửi thẳng CapCut".`);
    } catch (err) { toast(`JSON lỗi: ${err.message}`); }
  }

  // ---- PRIMARY MOBILE ACTION: Render video directly on phone & send to CapCut Mobile ----
  async function exportVideoForCapCutMobile() {
    if (state.isExportingVideo) return;
    if (!state.scenes.length) {
      if (!state.media.length) { toast('Hãy chọn video/ảnh trước đã!'); return; }
      await runAutoEdit(false);
    }
    if (!state.scenes.length) return;

    stopPlayback();
    // Switch to preview tab on mobile so user sees export progress clearly
    if (window.innerWidth <= 920) {
      document.querySelectorAll('.mnav-btn').forEach((b) => b.classList.toggle('active', b.dataset.mview === 'preview'));
      $('studioBody').setAttribute('data-mobile-view', 'preview');
    }

    state.isExportingVideo = true;
    state.exportAbortRef = { canceled: false };
    $('exportProgressBox').style.display = 'flex';
    $('exportProgressFill').style.width = '2%';
    $('exportProgressText').textContent = 'Đang chuẩn bị xuất video...';
    $('btnRenderShareCapCut').disabled = true;

    try {
      const rendered = await EditorLo.MobileExporter.renderVideoOnDevice(
        state,
        (canvas, srcEl, sc, tSec, burnSubs) => renderSceneToCanvas(canvas, srcEl, sc, tSec, burnSubs),
        {
          burnSubtitles: state.burnSubMobile && state.captionMode !== 'none',
          abortRef: state.exportAbortRef,
          onProgress: (pct, curIdx, totIdx) => {
            $('exportProgressFill').style.width = `${pct}%`;
            $('exportProgressText').textContent = `Đang ghép cảnh ${curIdx}/${totIdx}... ${pct}%`;
          }
        }
      );

      const safeName = (state.projectName || 'EditorLo_Mobile').replace(/[<>:"/\\|?*]+/g, '_');
      const fileName = `${safeName}_EditorLo.${rendered.ext}`;
      $('exportProgressText').textContent = 'Đang mở bảng Chia sẻ → Chọn CapCut...';
      const res = await EditorLo.NativeBridge.saveOrShareBlob(
        fileName,
        rendered.blob,
        'Editor Lỏ — Video đã dựng sẵn',
        'Chọn CapCut để mở chỉnh tiếp ngay trên điện thoại!'
      );
      if (res && res.ok) {
        toast(`Đã xuất xong ${fileName}! Chọn CapCut để chỉnh tiếp ngay.`);
      } else if (!res || !res.canceled) {
        toast((res && res.error) || 'Không chia sẻ được file video.');
      }
    } catch (err) {
      toast(err.message || 'Lỗi khi xuất video.');
    } finally {
      state.isExportingVideo = false;
      state.exportAbortRef = null;
      $('btnRenderShareCapCut').disabled = false;
      setTimeout(() => { $('exportProgressBox').style.display = 'none'; }, 1200);
    }
  }

  async function exportSrtForMobile() {
    if (!state.scenes.length) { toast('Chưa có cảnh nào để xuất phụ đề.'); return; }
    const srt = EditorLo.CapCutEngine.buildMasterSrt(state.scenes, state.captionMode);
    if (!srt.trim()) { toast('Timeline hiện chưa có chữ / phụ đề.'); return; }
    const safeName = (state.projectName || 'EditorLo_Mobile').replace(/[<>:"/\\|?*]+/g, '_');
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    await EditorLo.NativeBridge.saveOrShareBlob(`${safeName}.srt`, blob, 'File phụ đề .SRT', 'Dùng nhập phụ đề vào CapCut.');
    toast(`Đã xuất file phụ đề ${safeName}.srt!`);
  }

  async function exportZipForCapCutPc() {
    if (!state.scenes.length) {
      if (!state.media.length) { toast('Chưa có video/ảnh nào.'); return; }
      await runAutoEdit(false);
    }
    let coverBytes = null;
    try {
      const b64 = $('previewCanvas').toDataURL('image/jpeg', 0.78).split(',')[1];
      if (b64) { const bin = atob(b64); coverBytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) coverBytes[i] = bin.charCodeAt(i); }
    } catch (_) {}
    const pkg = EditorLo.CapCutEngine.buildExportZip({ ...state, coverJpegBytes: coverBytes });
    const res = await EditorLo.NativeBridge.saveOrShareZip(pkg.zipFileName, pkg.zipBytes);
    if (res && res.ok) toast(`Đã xuất gói ${pkg.zipFileName} cho CapCut PC!`);
  }

  async function shareContactSheet() {
    if (!state.media.length) { toast('Nạp video/ảnh trước.'); return; }
    const url = await EditorLo.DirectorEngine.generateContactSheetDataUrl(state.media);
    if (url) { await EditorLo.NativeBridge.shareImageDataUrl(`${state.projectName}_KhungHinh.jpg`, url); toast('Đã xuất ảnh khung hình.'); }
  }

  async function copyDirectorPrompt(mode) {
    if (!state.media.length) { toast('Nạp video/ảnh trước.'); return; }
    if (!Object.keys(state.speechMap).length) await analyzeAllVad();
    if (EditorLo.BRollAnalyzer) await EditorLo.BRollAnalyzer.analyzeAllClips(state.media);
    const prompt = EditorLo.DirectorEngine.buildDirectorPrompt(state, mode, state.agentTool);
    try {
      await navigator.clipboard.writeText(prompt);
      toast(mode === 'ai_agent' ? `Đã copy Lệnh ${state.agentTool === 'claude' ? 'Claude Code' : 'Antigravity'}!` : 'Đã copy Lệnh cho AI Chat Web!');
    } catch (_) { openCodeModal('Sao chép Lệnh Đạo diễn AI', prompt, `${state.projectName}_prompt.txt`); }
  }

  function updateDirectorModeUI() {
    document.querySelectorAll('.dir-opt').forEach((b) => b.classList.toggle('active', b.dataset.target === state.directorTarget));
    $('modeAutoGemini').style.display = state.directorTarget === 'auto_gemini' ? 'flex' : 'none';
    $('modeAiAgent').style.display = state.directorTarget === 'ai_agent' ? 'flex' : 'none';
    $('modeAiChat').style.display = state.directorTarget === 'ai_chat' ? 'flex' : 'none';
    document.querySelectorAll('#agentToolSwitch .seg-opt').forEach((b) => b.classList.toggle('active', b.dataset.agent === state.agentTool));
    $('btnCopyAgentPrompt').textContent = state.agentTool === 'claude' ? 'Copy Lệnh Claude Code' : 'Copy Lệnh Antigravity';
    const hasKey = state.geminiApiKey.trim().length > 10;
    $('apiStatusDot').className = 'api-dot ' + (hasKey ? 'ready' : '');
    $('geminiKeyHint').textContent = hasKey ? `Sẵn sàng gọi ${state.geminiModel}.` : 'Chưa gắn API Key (bấm API Key để nối Gemini 4 / 3.8).';
  }

  function updateScriptModeUI() {
    document.querySelectorAll('#scriptModeSwitch .seg-opt').forEach((b) => b.classList.toggle('active', (b.dataset.smode === 'theme_only') === state.noScriptMode));
    $('scriptBoxWrap').style.display = state.noScriptMode ? 'none' : 'flex';
    $('themeOnlyBoxWrap').style.display = state.noScriptMode ? 'block' : 'none';
  }

  function runAutoGrade() {
    const vid = $('hiddenVideo'), m = getPreviewMediaFallback();
    if (!m) { toast('Nạp video/ảnh trước.'); return; }
    const src = m.type === 'image' ? m.imgEl : (vid.readyState >= 2 ? vid : null);
    if (!src) { toast('Đang tải khung hình, thử lại sau 1 giây.'); return; }
    const res = EditorLo.ColorLutEngine.computeMathematicalAutoGrade(src);
    if (!res.ok) { toast(res.error); return; }
    Object.assign(state.colorGrade, res.suggestedGrade);
    syncColorControlsToState(); drawCurrentFrame(); savePrefs();
    const mt = res.metrics;
    $('autoGradeReport').innerHTML = mt.likelyLog
      ? '<strong>Phát hiện video quay hệ màu LOG (màu nhạt)!</strong> Đã tự động khôi phục màu chuẩn &amp; da tự nhiên.'
      : '<strong>Đã tự cân sáng &amp; màu hài hòa!</strong> Bạn có thể kéo thêm các thanh bên dưới nếu muốn đậm/nhạt hơn.';
    toast(mt.likelyLog ? 'Đã tự khôi phục màu chuẩn từ video LOG!' : 'Đã tự cân sáng & màu đẹp!');
  }

  function applyLutPreset(presetId) {
    const pr = EditorLo.ColorLutEngine.LUT_PRESETS.find((x) => x.id === presetId) || EditorLo.ColorLutEngine.LUT_PRESETS[0];
    Object.assign(state.colorGrade, { presetId: pr.id, brightness: pr.brightness, contrast: pr.contrast, saturation: pr.saturation, temperature: pr.temperature, highlights: pr.highlights, shadows: pr.shadows, vignette: pr.vignette });
    syncColorControlsToState(); drawCurrentFrame(); savePrefs();
  }

  function syncColorControlsToState() {
    const g = state.colorGrade;
    $('selectLutPreset').value = g.presetId || 'none';
    $('rngLutStr').value = g.lutStrength; $('valLutStr').textContent = `${g.lutStrength}%`;
    $('rngBright').value = g.brightness; $('valBright').textContent = g.brightness;
    $('rngContrast').value = g.contrast; $('valContrast').textContent = g.contrast;
    $('rngSat').value = g.saturation; $('valSat').textContent = g.saturation;
    $('rngTemp').value = g.temperature; $('valTemp').textContent = g.temperature;
    $('rngHigh').value = g.highlights; $('valHigh').textContent = g.highlights;
    $('rngShad').value = g.shadows; $('valShad').textContent = g.shadows;
    $('rngVig').value = g.vignette; $('valVig').textContent = g.vignette;
    if (g.customLut) { $('customLutBadge').style.display = 'block'; $('customLutBadge').textContent = `File màu .cube: ${g.customLut.fileName}`; }
    else $('customLutBadge').style.display = 'none';
  }


  function renderRefBlueprintBox() {
    const box = $('refBlueprintBox'), clr = $('btnClearRefVideo');
    const bp = state.refBlueprint;
    if (!bp || !bp.source) {
      box.style.display = 'none'; box.innerHTML = ''; clr.style.display = 'none';
      return;
    }
    clr.style.display = 'inline-block';
    if (bp.sourceType === 'youtube') $('inputRefYoutube').value = bp.source;
    if (bp.userNote) $('inputRefNote').value = bp.userNote;
    box.style.display = 'block';
    box.innerHTML = `<strong>Đã học nhịp mẫu:</strong> ${escapeHtml(bp.title || bp.source)}${bp.channel ? ' (' + escapeHtml(bp.channel) + ')' : ''}<br/>Nhịp ~<strong>${bp.avgShotSec}s/cảnh</strong> · ${escapeHtml(bp.pacingLabel || '')}`;
  }

  function syncAllInputs() {
    $('inputProjectName').value = state.projectName; $('selectAspect').value = state.aspect;
    $('selectThemePack').value = state.themePackId;
    const pk = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'review' : state.themePackId);
    $('themePackDesc').textContent = state.themePackId === 'auto' ? 'AI tự chọn Bộ Chủ Đề phù hợp (Salon, Review, Vlog, Recap, Ẩm thực).' : pk.subtitle;
    $('chkAutoThemeTitles').checked = state.autoThemeTitles;
    $('chkBurnSubMobile').checked = state.burnSubMobile;
    $('selectCaptionMode').value = state.captionMode; $('chkAutoSilence').checked = state.autoCutSilence;
    $('chkRemoveFillers').checked = state.removeFillers; $('chkEnableSfx').checked = state.enableSfx;
    $('chkEnableBgm').checked = state.enableBgm; $('chkSafeZone').checked = state.safeZone916;
    $('inputScript').value = state.scriptText; $('inputWinBaseDir').value = state.windowsBaseDir;
    $('inputGeminiKey').value = state.geminiApiKey;
    setModelControlValue(state.geminiModel);
    $('selectTextContrast').value = state.textContrast || 'high_box';
    $('selectFontOverride').value = state.fontOverride || 'auto';
    $('selectSfxMode').value = state.sfxMode || 'auto';
    $('inputCustomSfx').value = state.customSfx || '';
    $('inputCustomSfx').style.display = state.sfxMode === 'custom' ? 'block' : 'none';
    renderRefBlueprintBox();
    updateScriptModeUI(); updateDirectorModeUI(); syncColorControlsToState();
  }

  function renderChat() {
    const box = $('chatBox');
    box.innerHTML = state.chatLog.map((m) => `<div class="chat-msg ${m.role}">${escapeHtml(m.text)}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }
  function handleChatSend(txtIn) {
    const txt = String(txtIn || $('inputChatPrompt').value || '').trim();
    if (!txt) return;
    $('inputChatPrompt').value = '';
    state.chatLog.push({ role: 'user', text: txt });
    const plan = EditorLo.DirectorEngine.proposePlanFromChat(txt, state);
    state.pendingPlan = plan;
    state.chatLog.push({ role: 'ai', text: `${plan.summary} Bấm "Duyệt & Chạy" bên dưới.` });
    renderChat(); savePrefs();
    $('pendingPlanTitle').textContent = plan.summary;
    $('pendingPlanList').innerHTML = plan.actions.map((a) => `<li>${escapeHtml(a)}</li>`).join('');
    $('pendingPlanCard').style.display = 'flex';
  }
  async function confirmPendingPlan() {
    if (!state.pendingPlan) return;
    const p = state.pendingPlan.patch || {};
    if (typeof p.noScriptMode === 'boolean') state.noScriptMode = p.noScriptMode;
    if (p.themePackId) state.themePackId = p.themePackId;
    if (p.aspect) { state.aspect = p.aspect; syncCanvasAspect(); }
    if (typeof p.safeZone916 === 'boolean') state.safeZone916 = p.safeZone916;
    if (p.captionMode) state.captionMode = p.captionMode;
    if (typeof p.autoCutSilence === 'boolean') state.autoCutSilence = p.autoCutSilence;
    if (typeof p.removeFillers === 'boolean') state.removeFillers = p.removeFillers;
    if (typeof p.enableSfx === 'boolean') state.enableSfx = p.enableSfx;
    if (typeof p.enableBgm === 'boolean') state.enableBgm = p.enableBgm;
    if (p.presetId) applyLutPreset(p.presetId);
    syncAllInputs(); $('pendingPlanCard').style.display = 'none'; state.pendingPlan = null;
    if (p.runAutoGrade) runAutoGrade();
    if (state.media.length) await runAutoEdit(false);
    state.chatLog.push({ role: 'ai', text: 'Đã chạy xong kế hoạch!' });
    renderChat(); savePrefs();
  }

  function refreshQC() {
    const qc = EditorLo.DirectorEngine.runSelfQC(state);
    $('qcBadge').textContent = qc.passed ? 'Sẵn sàng xuất' : 'Cần kiểm tra';
    $('qcBadge').className = 'qc-badge ' + (qc.passed ? 'pass' : 'warn');
    $('qcList').innerHTML = qc.checks.map((c) => `<div class="qc-item"><span class="qc-dot ${c.ok ? 'ok' : (c.warn ? 'warn' : 'fail')}">${c.ok ? '✓' : (c.warn ? '!' : '✗')}</span><span>${escapeHtml(c.label)}</span></div>`).join('');
  }

  function openSettingsModal() {
    $('modalTitle').textContent = 'Cài đặt Editor Lỏ Mobile v2.3';
    $('modalBodySettings').style.display = 'flex'; $('modalBodyCode').style.display = 'none';
    $('modalBackdrop').style.display = 'flex';
  }
  function openCodeModal(title, content, downloadName) {
    $('modalTitle').textContent = title; $('modalBodySettings').style.display = 'none'; $('modalBodyCode').style.display = 'flex';
    $('txtCodeModal').value = content; state.modalDownloadName = downloadName; $('modalBackdrop').style.display = 'flex';
  }

  async function init() {
    loadPrefs();
    await EditorLo.NativeBridge.init();
    $('runtimeBadge').textContent = EditorLo.NativeBridge.runtime.label;
    await EditorLo.NativeBridge.syncStatusBarTheme(document.documentElement.getAttribute('data-theme') || 'dark');

    $('selectThemePack').innerHTML = '<option value="auto">Tự động (AI tự chọn theo video)</option>' + EditorLo.ThemePacks.THEME_PACKS.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
    $('selectFontOverride').innerHTML = EditorLo.ThemePacks.FONT_CATALOG.map((f) => `<option value="${f.id}">${escapeHtml(f.label)}</option>`).join('');
    $('selectLutPreset').innerHTML = EditorLo.ColorLutEngine.LUT_PRESETS.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
    $('insRole').innerHTML = Object.entries(EditorLo.ThemePacks.REVIEW_ROLES).map(([k, v]) => `<option value="${k}">${escapeHtml(v.label)}</option>`).join('');
    $('insSfx').innerHTML = '<option value="none">Không có âm hiệu ứng</option>' + EditorLo.AudioEngine.SFX_CATALOG.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
    populateModelSelect(EditorLo.DirectorEngine.GEMINI_MODELS);

    syncCanvasAspect(); syncAllInputs(); renderChat(); renderScenes(); renderWaveform(); refreshQC(); drawCurrentFrame();

    // Navigation
    document.querySelectorAll('.tab-btn').forEach((btn) => btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active'); $('pane-' + btn.dataset.tab).classList.add('active');
    }));
    document.querySelectorAll('.mnav-btn').forEach((btn) => btn.addEventListener('click', () => {
      const v = btn.dataset.mview;
      document.querySelectorAll('.mnav-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active'); $('studioBody').setAttribute('data-mobile-view', v);
      if (v !== 'preview') { document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active')); $('pane-' + v).classList.add('active'); }
      else { drawCurrentFrame(); renderWaveform(); }
    }));

    // Header & Mobile Export
    $('inputProjectName').addEventListener('input', (e) => { state.projectName = e.target.value.trim() || 'EditorLo_Mobile'; savePrefs(); });
    $('selectAspect').addEventListener('change', (e) => { state.aspect = e.target.value; syncCanvasAspect(); drawCurrentFrame(); refreshQC(); savePrefs(); });
    $('btnTheme').addEventListener('click', async () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      $('btnTheme').textContent = next === 'dark' ? '☀' : '☾';
      await EditorLo.NativeBridge.syncStatusBarTheme(next); savePrefs();
    });
    $('btnSettings').addEventListener('click', openSettingsModal);
    $('btnOpenApiKey').addEventListener('click', openSettingsModal);
    $('btnCloseModal').addEventListener('click', () => { $('modalBackdrop').style.display = 'none'; });

    $('btnExportMobileCapCut').addEventListener('click', exportVideoForCapCutMobile);
    $('btnRenderShareCapCut').addEventListener('click', exportVideoForCapCutMobile);
    $('btnCancelExport').addEventListener('click', () => { if (state.exportAbortRef) state.exportAbortRef.canceled = true; });
    $('btnExportSrtMobile').addEventListener('click', exportSrtForMobile);
    $('btnOpenCapCutApp').addEventListener('click', () => EditorLo.NativeBridge.openCapCutMobileApp());
    $('chkBurnSubMobile').addEventListener('change', (e) => { state.burnSubMobile = e.target.checked; savePrefs(); });
    $('btnExportPcZip').addEventListener('click', () => { $('modalBackdrop').style.display = 'none'; exportZipForCapCutPc(); });

    // Media & Folder import
    $('btnAddFolder').addEventListener('click', () => {
      const inp = $('fileInputFolder');
      if (!('webkitdirectory' in inp)) { toast('Mở chọn nhiều file cùng lúc.'); $('fileInputMedia').click(); return; }
      inp.click();
    });
    $('fileInputFolder').addEventListener('change', (e) => { addMediaFiles(e.target.files, true); e.target.value = ''; });
    $('btnAddMedia').addEventListener('click', () => $('fileInputMedia').click());
    $('mediaDropzone').addEventListener('click', () => $('fileInputMedia').click());
    $('fileInputMedia').addEventListener('change', (e) => { addMediaFiles(e.target.files, false); e.target.value = ''; });
    $('btnClearMedia').addEventListener('click', () => {
      stopPlayback(); state.media.forEach((m) => { try { URL.revokeObjectURL(m.objectUrl); } catch (_) {} });
      state.media = []; state.activeMediaId = null; state.scenes = []; state.speechMap = {}; state.loadedVideoUrl = ''; state.sourceFolderName = '';
      $('folderBadge').style.display = 'none'; renderMediaGrid(); renderScenes(); renderWaveform(); refreshQC(); drawCurrentFrame();
    });

    // Script / Theme Pack
    document.querySelectorAll('#scriptModeSwitch .seg-opt').forEach((btn) => btn.addEventListener('click', () => { state.noScriptMode = btn.dataset.smode === 'theme_only'; updateScriptModeUI(); savePrefs(); }));
    $('selectThemePack').addEventListener('change', (e) => {
      state.themePackId = e.target.value;
      const pk = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'review' : state.themePackId);
      $('themePackDesc').textContent = state.themePackId === 'auto' ? 'AI tự chọn Bộ Chủ Đề phù hợp (Salon, Review, Vlog, Recap, Ẩm thực).' : pk.subtitle;
      savePrefs();
    });
    $('btnAutoMatchPack').addEventListener('click', () => {
      const best = EditorLo.ThemePacks.autoMatchPack(state.scriptText || state.projectName);
      state.themePackId = best.id; syncAllInputs(); savePrefs(); toast(`Đã chọn Bộ Chủ Đề: ${best.name}`);
    });
    $('chkAutoThemeTitles').addEventListener('change', (e) => { state.autoThemeTitles = e.target.checked; savePrefs(); });
    $('btnLoadScript').addEventListener('click', () => $('fileInputScript').click());
    $('fileInputScript').addEventListener('change', async (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; state.scriptText = await f.text(); $('inputScript').value = state.scriptText; savePrefs(); toast(`Đã nạp ${f.name}`); });
    $('inputScript').addEventListener('input', (e) => { state.scriptText = e.target.value; savePrefs(); });
    $('selectCaptionMode').addEventListener('change', (e) => { state.captionMode = e.target.value; drawCurrentFrame(); savePrefs(); });
    $('chkAutoSilence').addEventListener('change', (e) => { state.autoCutSilence = e.target.checked; savePrefs(); });
    $('chkRemoveFillers').addEventListener('change', (e) => { state.removeFillers = e.target.checked; savePrefs(); });
    $('chkEnableSfx').addEventListener('change', (e) => { state.enableSfx = e.target.checked; savePrefs(); });
    $('chkEnableBgm').addEventListener('change', (e) => { state.enableBgm = e.target.checked; savePrefs(); });
    $('chkSafeZone').addEventListener('change', (e) => { state.safeZone916 = e.target.checked; drawCurrentFrame(); refreshQC(); savePrefs(); });


    // v2.2 Text Contrast, Font, SFX Policy & Reference Video
    $('selectTextContrast').addEventListener('change', (e) => { state.textContrast = e.target.value; drawCurrentFrame(); savePrefs(); });
    $('selectFontOverride').addEventListener('change', (e) => { state.fontOverride = e.target.value; drawCurrentFrame(); savePrefs(); });
    $('selectSfxMode').addEventListener('change', (e) => {
      state.sfxMode = e.target.value;
      $('inputCustomSfx').style.display = state.sfxMode === 'custom' ? 'block' : 'none';
      if (state.sfxMode === 'none') { state.enableSfx = false; $('chkEnableSfx').checked = false; }
      else { state.enableSfx = true; $('chkEnableSfx').checked = true; }
      savePrefs();
    });
    $('inputCustomSfx').addEventListener('input', (e) => { state.customSfx = e.target.value.trim(); savePrefs(); });

    $('btnLearnRef').addEventListener('click', async () => {
      const url = $('inputRefYoutube').value.trim();
      if (!url) { toast('Hãy dán link YouTube hoặc bấm + File mẫu.'); return; }
      const btn = $('btnLearnRef'); const old = btn.textContent; btn.textContent = 'Đang đọc...'; btn.disabled = true;
      try {
        state.refBlueprint = await EditorLo.RefVideoEngine.analyzeYoutubeLink(url, $('inputRefNote').value.trim());
        renderRefBlueprintBox(); savePrefs();
        toast(`Đã học nhịp mẫu (~${state.refBlueprint.avgShotSec}s/cảnh)!`);
      } catch (err) { toast(err.message || 'Link YouTube chưa hợp lệ.'); }
      finally { btn.textContent = old; btn.disabled = false; }
    });
    $('btnPickRefVideo').addEventListener('click', () => $('fileInputRefVideo').click());
    $('fileInputRefVideo').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      $('runStatus').textContent = 'Đang đo nhịp chuyển cảnh video mẫu...';
      try {
        state.refBlueprint = await EditorLo.RefVideoEngine.analyzeLocalRefVideo(f, $('inputRefNote').value.trim(), (pct) => {
          $('runStatus').textContent = `Đang đo nhịp video mẫu... ${pct}%`;
        });
        renderRefBlueprintBox(); savePrefs();
        $('runStatus').textContent = `Đã học nhịp mẫu: ${state.refBlueprint.avgShotSec}s/cảnh!`;
        toast(`Đã đo nhịp thực tế từ ${f.name} (~${state.refBlueprint.avgShotSec}s/cảnh)!`);
      } catch (err) { toast(err.message || 'Không đo được video mẫu.'); }
      e.target.value = '';
    });
    $('btnClearRefVideo').addEventListener('click', () => {
      state.refBlueprint = null; $('inputRefYoutube').value = ''; $('inputRefNote').value = '';
      renderRefBlueprintBox(); savePrefs(); toast('Đã xóa video tham khảo.');
    });

    // Color & LUT
    $('btnAutoGrade').addEventListener('click', runAutoGrade);
    $('selectLutPreset').addEventListener('change', (e) => applyLutPreset(e.target.value));
    $('btnResetColor').addEventListener('click', () => { state.colorGrade.customLut = null; applyLutPreset('none'); toast('Đã đặt lại màu gốc'); });
    $('btnLoadCube').addEventListener('click', () => $('fileInputCube').click());
    $('fileInputCube').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try { state.colorGrade.customLut = EditorLo.ColorLutEngine.parseCubeFile(await f.text(), f.name); syncColorControlsToState(); drawCurrentFrame(); toast(`Đã nạp file màu ${f.name}`); }
      catch (err) { toast(err.message || 'File .cube không hợp lệ'); }
      e.target.value = '';
    });
    [['rngLutStr', 'lutStrength', 'valLutStr', '%'], ['rngBright', 'brightness', 'valBright', ''], ['rngContrast', 'contrast', 'valContrast', ''], ['rngSat', 'saturation', 'valSat', ''], ['rngTemp', 'temperature', 'valTemp', ''], ['rngHigh', 'highlights', 'valHigh', ''], ['rngShad', 'shadows', 'valShad', ''], ['rngVig', 'vignette', 'valVig', '']].forEach(([id, key, lbl, unit]) => {
      $(id).addEventListener('input', (e) => { state.colorGrade[key] = Number(e.target.value); $(lbl).textContent = `${state.colorGrade[key]}${unit}`; drawCurrentFrame(); savePrefs(); });
    });

    // AI Director
    document.querySelectorAll('.dir-opt').forEach((btn) => btn.addEventListener('click', () => { state.directorTarget = btn.dataset.target; updateDirectorModeUI(); savePrefs(); }));
    document.querySelectorAll('#agentToolSwitch .seg-opt').forEach((btn) => btn.addEventListener('click', () => { state.agentTool = btn.dataset.agent; updateDirectorModeUI(); savePrefs(); }));
    $('btnRunGeminiDirector').addEventListener('click', () => runAutoEdit(true));
    $('btnCopyAgentPrompt').addEventListener('click', () => copyDirectorPrompt('ai_agent'));
    $('btnCopyChatPrompt').addEventListener('click', () => copyDirectorPrompt('ai_chat'));
    $('btnSheetChat').addEventListener('click', shareContactSheet);
    $('btnToggleRawJson').addEventListener('click', () => { const b = $('rawJsonWrap'); b.style.display = b.style.display === 'none' ? 'block' : 'none'; });
    $('btnPasteJsonClip').addEventListener('click', async () => {
      try {
        const clip = await navigator.clipboard.readText();
        if (!clip || !clip.trim()) { $('rawJsonWrap').style.display = 'block'; toast('Clipboard trống — dán vào ô JSON.'); return; }
        $('txtDirectorJson').value = clip; $('rawJsonWrap').style.display = 'block'; applyDirectorJson(clip);
      } catch (_) { $('rawJsonWrap').style.display = 'block'; toast('Chạm giữ vào ô JSON rồi chọn Dán.'); }
    });
    $('btnApplyDirectorJson').addEventListener('click', () => applyDirectorJson($('txtDirectorJson').value));

    // Quick Chat & Run
    document.querySelectorAll('.chip-btn').forEach((b) => b.addEventListener('click', () => handleChatSend(b.dataset.prompt)));
    $('btnSendChat').addEventListener('click', () => handleChatSend());
    $('inputChatPrompt').addEventListener('keydown', (e) => { if (e.key === 'Enter') handleChatSend(); });
    $('btnConfirmPlan').addEventListener('click', confirmPendingPlan);
    $('btnCancelPlan').addEventListener('click', () => { state.pendingPlan = null; $('pendingPlanCard').style.display = 'none'; });
    $('btnViewProjectMd').addEventListener('click', () => {
      const md = EditorLo.DirectorEngine.generateProjectMarkdown(state, EditorLo.DirectorEngine.runSelfQC(state));
      openCodeModal('Ghi chú phiên làm việc — project.md', md, `${state.projectName}_project.md`);
    });
    $('btnRunAutoEdit').addEventListener('click', () => runAutoEdit(false));

    // Preview & Timeline
    $('btnPlayPause').addEventListener('click', () => (state.isPlaying ? stopPlayback() : startPlayback()));
    $('btnMutePreview').addEventListener('click', () => { state.mutedPreview = !state.mutedPreview; $('hiddenVideo').muted = state.mutedPreview; $('btnMutePreview').textContent = state.mutedPreview ? 'Bật tiếng' : 'Tắt tiếng'; });
    $('rngScrub').addEventListener('input', (e) => { state.playhead = (Number(e.target.value) / 1000) * getTotalDuration(); syncVideoSourceAndDraw(true); renderWaveform(); });
    const setBypass = (v) => { state.bypassColor = v; drawCurrentFrame(); };
    $('btnCompareOrig').addEventListener('mousedown', () => setBypass(true));
    $('btnCompareOrig').addEventListener('mouseup', () => setBypass(false));
    $('btnCompareOrig').addEventListener('mouseleave', () => setBypass(false));
    $('btnCompareOrig').addEventListener('touchstart', (e) => { e.preventDefault(); setBypass(true); });
    $('btnCompareOrig').addEventListener('touchend', () => setBypass(false));
    $('btnToggleSafeGuide').addEventListener('click', () => { state.showSafeGuide = !state.showSafeGuide; drawCurrentFrame(); });
    $('btnExportFfmpeg').addEventListener('click', () => {
      const { ffmpegScript } = EditorLo.DirectorEngine.generateEdlAndFfmpeg(state);
      openCodeModal('Script FFmpeg (tùy chọn chạy trên PC)', ffmpegScript, `${state.projectName}_render_ffmpeg.sh`);
    });
    $('hiddenVideo').addEventListener('seeked', drawCurrentFrame);
    $('hiddenVideo').addEventListener('loadeddata', drawCurrentFrame);
    $('waveformCanvas').addEventListener('click', (e) => { const r = e.target.getBoundingClientRect(); state.playhead = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * getTotalDuration(); syncVideoSourceAndDraw(true); renderWaveform(); });

    $('btnAddScene').addEventListener('click', () => {
      const m = getPreviewMediaFallback(); if (!m) { toast('Nạp media trước.'); return; }
      const sc = { id: EditorLo.CapCutEngine.uuid(), mediaId: m.id, sourceStart: 0, start: getTotalDuration(), duration: Math.min(3.0, m.duration || 3.0), subtitle: 'Cảnh mới', textRole: 'popup_callout', sfx: state.enableSfx ? 'pop' : 'none', transition: 'fade', zoom: 1.0, fadeMs: 30, track: 'a_roll' };
      state.scenes.push(sc); state.selectedSceneId = sc.id; recomputeSceneStarts(); renderScenes(); refreshQC();
    });
    $('btnDeleteScene').addEventListener('click', () => {
      if (!state.selectedSceneId) return;
      state.scenes = state.scenes.filter((s) => s.id !== state.selectedSceneId);
      state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
      recomputeSceneStarts(); renderScenes(); refreshQC(); syncVideoSourceAndDraw(true);
    });
    $('insRole').addEventListener('change', (e) => {
      const sc = state.scenes.find((s) => s.id === state.selectedSceneId); if (!sc) return;
      sc.textRole = e.target.value;
      const spec = EditorLo.ThemePacks.REVIEW_ROLES[sc.textRole];
      if (spec && state.enableSfx) { sc.sfx = spec.sfx || 'none'; $('insSfx').value = sc.sfx; }
      renderScenes(); drawCurrentFrame();
    });
    $('insSfx').addEventListener('change', (e) => { const sc = state.scenes.find((s) => s.id === state.selectedSceneId); if (sc) { sc.sfx = e.target.value; renderScenes(); } });
    $('btnTestSfx').addEventListener('click', () => { const id = $('insSfx').value; if (id && id !== 'none') EditorLo.AudioEngine.previewSfx(id); });
    $('insTrans').addEventListener('change', (e) => { const sc = state.scenes.find((s) => s.id === state.selectedSceneId); if (sc) { sc.transition = e.target.value; renderScenes(); } });
    $('insDur').addEventListener('change', (e) => { const sc = state.scenes.find((s) => s.id === state.selectedSceneId); if (!sc) return; sc.duration = Math.max(0.3, Number(e.target.value) || 1.0); recomputeSceneStarts(); renderScenes(); refreshQC(); });
    $('insSub').addEventListener('input', (e) => { const sc = state.scenes.find((s) => s.id === state.selectedSceneId); if (sc) { sc.subtitle = e.target.value; renderScenes(); drawCurrentFrame(); } });

    // Settings Modal
    $('inputGeminiKey').addEventListener('input', (e) => { state.geminiApiKey = e.target.value.trim(); updateDirectorModeUI(); savePrefs(); });
    $('selectGeminiModel').addEventListener('change', (e) => {
      if (e.target.value === '__custom__') { $('inputCustomModel').style.display = 'block'; $('inputCustomModel').focus(); }
      else { $('inputCustomModel').style.display = 'none'; state.geminiModel = e.target.value; updateDirectorModeUI(); savePrefs(); }
    });
    $('inputCustomModel').addEventListener('input', (e) => { const v = e.target.value.trim(); if (v) { state.geminiModel = v; updateDirectorModeUI(); savePrefs(); } });
    $('btnFetchModels').addEventListener('click', async () => {
      const key = $('inputGeminiKey').value.trim() || state.geminiApiKey;
      if (!key) { toast('Dán Gemini API Key vào ô trên trước.'); return; }
      const btn = $('btnFetchModels'); const old = btn.textContent; btn.textContent = 'Đang tải...';
      try {
        const list = await EditorLo.DirectorEngine.fetchLatestGeminiModels(key);
        if (!list.length) { toast('Không tìm thấy model khả dụng.'); return; }
        populateModelSelect(list); toast(`Đã cập nhật ${list.length} model mới nhất!`);
      } catch (err) { toast(err.message || 'Lỗi tải model'); }
      finally { btn.textContent = old; }
    });
    $('inputWinBaseDir').addEventListener('input', (e) => { state.windowsBaseDir = e.target.value.trim(); savePrefs(); });
    $('btnCopyCodeModal').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('txtCodeModal').value); toast('Đã sao chép!'); } catch (_) { toast('Chạm giữ chọn Sao chép.'); } });
    $('btnDownloadCodeModal').addEventListener('click', () => {
      const u = URL.createObjectURL(new Blob([$('txtCodeModal').value], { type: 'text/plain;charset=utf-8' }));
      const a = document.createElement('a'); a.href = u; a.download = state.modalDownloadName; document.body.appendChild(a); a.click();
      setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(u); }, 1000);
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
