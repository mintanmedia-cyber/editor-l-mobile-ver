(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'editor_lo_mobile_v3_0';

  const state = {
    projectName: 'EditorLo_Mobile',
    aspect: '9:16',
    noScriptMode: false,
    themePackId: 'auto',
    autoThemeTitles: true,
    directorTarget: 'auto_gemini',
    agentTool: 'antigravity',
    geminiApiKey: '',
    geminiModel: 'gemini-3.8-flash',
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
    voiceClean: false,
    whisperDict: '',
    beatBgmFile: null,
    syncFileA: null,
    syncFileB: null,
    mobHighlights: [],
    judge2Pass: false,
    sfxPeakAlign: true,
    personalSfx: [],
    refRoles: { colorImage: null, subjectImage: null },
    _lastAiScenes: null,
    undoStack: [],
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
        enableSfx: state.enableSfx, sfxMode: state.sfxMode, customSfx: state.customSfx, textContrast: state.textContrast, fontOverride: state.fontOverride, refBlueprint: state.refBlueprint, voiceClean: state.voiceClean, judge2Pass: state.judge2Pass, sfxPeakAlign: state.sfxPeakAlign, whisperDict: state.whisperDict, enableBgm: state.enableBgm,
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
      ['projectName', 'aspect', 'themePackId', 'directorTarget', 'agentTool', 'geminiApiKey', 'geminiModel', 'captionMode', 'sfxMode', 'customSfx', 'textContrast', 'fontOverride', 'whisperDict', 'windowsBaseDir', 'scriptText'].forEach((k) => {
        if (typeof p[k] === 'string') state[k] = p[k];
      });
      ['noScriptMode', 'autoThemeTitles', 'burnSubMobile', 'safeZone916', 'autoCutSilence', 'removeFillers', 'enableSfx', 'enableBgm', 'voiceClean', 'judge2Pass', 'sfxPeakAlign'].forEach((k) => {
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

  // Pure-JS Binary MP4/MOV Header Parser (reads exact real duration & codec from moov/mvhd/stsd even if WebView cannot decode HEVC 10-bit!)
  async function parseMp4HeaderFast(file) {
    const info = { duration: 0, width: 0, height: 0, codec: '' };
    if (!file || file.size < 64) return info;
    const readFourCC = (dv, off) => String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3));
    const scanMoov = (dv, start, end) => {
      let p = start;
      while (p + 8 <= end) {
        let size = dv.getUint32(p, false);
        const type = readFourCC(dv, p + 4);
        let hdr = 8;
        if (size === 1 && p + 16 <= end) { size = Number(dv.getBigUint64(p + 8, false)); hdr = 16; }
        else if (size === 0) size = end - p;
        if (size < hdr || p + size > end) break;
        const body = p + hdr, boxEnd = p + size;
        if (type === 'mvhd' && body + 20 <= boxEnd) {
          const ver = dv.getUint8(body);
          if (ver === 1 && body + 32 <= boxEnd) {
            const ts = dv.getUint32(body + 20, false);
            const dur = Number(dv.getBigUint64(body + 24, false));
            if (ts > 0 && dur > 0) info.duration = Number((dur / ts).toFixed(2));
          } else if (ver === 0 && body + 20 <= boxEnd) {
            const ts = dv.getUint32(body + 12, false);
            const dur = dv.getUint32(body + 16, false);
            if (ts > 0 && dur > 0) info.duration = Number((dur / ts).toFixed(2));
          }
        } else if (type === 'tkhd' && body + 84 <= boxEnd) {
          const ver = dv.getUint8(body);
          const offW = ver === 1 ? body + 88 : body + 76;
          if (offW + 8 <= boxEnd) {
            const w = dv.getUint32(offW, false) >>> 16;
            const h = dv.getUint32(offW + 4, false) >>> 16;
            if (w >= 120 && h >= 120) { info.width = w; info.height = h; }
          }
        } else if (type === 'stsd' && body + 16 <= boxEnd) {
          const cTag = readFourCC(dv, body + 12);
          if (/^(avc1|avc3|hvc1|hev1|dvh1|dvhe|vp09|av01|mp4v|apcn|apch|ap4h)$/i.test(cTag)) {
            info.codec = cTag.toLowerCase();
          }
        } else if (type === 'trak' || type === 'mdia' || type === 'minf' || type === 'stbl' || type === 'moov') {
          scanMoov(dv, body, boxEnd);
        }
        p = boxEnd;
      }
    };
    try {
      // Check first 512KB (faststart MP4) and last 768KB (standard phone/camera MP4 where moov sits at tail!)
      const slices = [file.slice(0, Math.min(file.size, 524288))];
      if (file.size > 524288) slices.push(file.slice(Math.max(0, file.size - 786432), file.size));
      for (const sl of slices) {
        const buf = await sl.arrayBuffer();
        const u8 = new Uint8Array(buf);
        const dv = new DataView(buf);
        // Locate 'moov' signature cleanly inside slice
        for (let i = 4; i + 4 < u8.length; i++) {
          if (u8[i] === 0x6d && u8[i + 1] === 0x6f && u8[i + 2] === 0x6f && u8[i + 3] === 0x76) {
            const boxStart = i - 4;
            const sz = dv.getUint32(boxStart, false);
            if (sz >= 32 && boxStart + sz <= u8.length) {
              scanMoov(dv, boxStart + 8, boxStart + sz);
              if (info.duration > 0) return info;
            }
          }
        }
      }
    } catch (_) {}
    return info;
  }

  function isFrameBlank(ctx, w, h) {
    try {
      const d = ctx.getImageData(0, 0, w, h).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 64) sum += d[i] + d[i + 1] + d[i + 2];
      return sum < 120;
    } catch (_) { return false; }
  }

  async function probeAndThumbnail(file, objectUrl, type) {
    if (type === 'image') {
      return await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ duration: 4.0, width: img.naturalWidth || 1080, height: img.naturalHeight || 1920, thumbUrl: objectUrl, imgEl: img, playable: true, codec: 'IMG', warnText: '' });
        img.onerror = () => resolve({ duration: 4.0, width: 1080, height: 1920, thumbUrl: '', imgEl: null, playable: false, codec: 'IMG', warnText: 'Lỗi đọc ảnh' });
        img.src = objectUrl;
      });
    }

    // Step 1: Fast binary MP4 header parse -> guarantees REAL duration & codec detection even if WebView fails!
    const hdr = await parseMp4HeaderFast(file);

    // Step 2: Android WebView-safe in-DOM hidden video probe + thumbnail capture
    const res = await new Promise((resolve) => {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true;
      v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
      v.preload = 'auto';
      v.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0.01;pointer-events:none;';
      document.body.appendChild(v);

      let done = false;
      let metaReady = false;
      let sought = false;
      let bestThumb = '';

      const cleanup = () => {
        try { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); } catch (_) {}
      };
      const finish = (thumb, playableFlag, warnReason = '') => {
        if (done) return;
        done = true;
        clearTimeout(hardTimer);
        clearTimeout(seekTimer);
        const realDur = (Number.isFinite(v.duration) && v.duration > 0)
          ? Number(v.duration.toFixed(2))
          : (hdr.duration > 0 ? hdr.duration : 0);
        const realW = v.videoWidth || hdr.width || 1080;
        const realH = v.videoHeight || hdr.height || 1920;
        const finalPlayable = playableFlag && realW > 0 && (v.videoWidth > 0 || Boolean(thumb));
        let warn = warnReason;
        if (!finalPlayable && !warn) {
          warn = /^(hvc1|hev1|dvh1|dvhe)$/i.test(hdr.codec) ? 'HEVC/10-bit không hỗ trợ' : 'WebView không giải mã được';
        }
        cleanup();
        resolve({
          duration: realDur > 0 ? realDur : 5.0,
          width: realW,
          height: realH,
          thumbUrl: thumb || bestThumb || '',
          imgEl: null,
          playable: finalPlayable,
          codec: hdr.codec ? hdr.codec.toUpperCase() : '',
          warnText: warn
        });
      };

      const drawThumb = () => {
        try {
          if (!v.videoWidth || !v.videoHeight) return '';
          const c = document.createElement('canvas');
          c.width = 240; c.height = 135;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          const sc = Math.max(c.width / v.videoWidth, c.height / v.videoHeight);
          const dw = v.videoWidth * sc, dh = v.videoHeight * sc;
          ctx.drawImage(v, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
          if (isFrameBlank(ctx, c.width, c.height) && bestThumb) return bestThumb;
          return c.toDataURL('image/jpeg', 0.74);
        } catch (_) { return ''; }
      };

      let seekTimer = null;
      const trySeekForThumb = () => {
        if (done || sought) return;
        sought = true;
        const firstTry = drawThumb();
        if (firstTry) bestThumb = firstTry;
        const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : (hdr.duration || 2);
        const targetT = Math.min(0.8, Math.max(0.15, dur * 0.12));
        if (dur <= 0.35 || Math.abs(v.currentTime - targetT) < 0.08) {
          if (bestThumb) { finish(bestThumb, true); return; }
        }
        seekTimer = setTimeout(() => {
          const fallbackThumb = drawThumb() || bestThumb;
          finish(fallbackThumb, Boolean(v.videoWidth > 0 || fallbackThumb));
        }, 2800);
        try { v.currentTime = targetT; } catch (_) { finish(drawThumb() || bestThumb, Boolean(v.videoWidth > 0)); }
      };

      v.onloadedmetadata = () => { metaReady = true; trySeekForThumb(); };
      v.onloadeddata = () => { if (!sought) trySeekForThumb(); else { const t = drawThumb(); if (t) bestThumb = t; } };
      v.oncanplay = () => { if (!sought) trySeekForThumb(); };
      v.onseeked = () => {
        requestAnimationFrame(() => {
          const t = drawThumb() || bestThumb;
          finish(t, Boolean(v.videoWidth > 0 || t));
        });
      };
      v.onerror = () => {
        const msg = /^(hvc1|hev1|dvh1|dvhe)$/i.test(hdr.codec)
          ? 'HEVC 10-bit / Dolby Vision (Android WebView không đọc được)'
          : 'Codec không tương thích WebView';
        finish('', false, msg);
      };
      const hardTimer = setTimeout(() => {
        const t = drawThumb() || bestThumb;
        finish(t, Boolean(v.videoWidth > 0 || t), metaReady ? '' : 'Hết thời gian giải mã (file quá nặng/HEVC)');
      }, 9000);

      v.src = objectUrl;
      v.load();
    });

    // Brief 110ms pause so Android MediaCodec cleanly releases hardware decoder slot before next clip!
    await new Promise((r) => setTimeout(r, 110));
    return res;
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
      state.media.push({ id: EditorLo.CapCutEngine.uuid(), name: file.name, type: kind, duration: meta.duration, width: meta.width, height: meta.height, fileObj: file, objectUrl, thumbUrl: meta.thumbUrl, imgEl: meta.imgEl, playable: meta.playable !== false, codec: meta.codec || '', warnText: meta.warnText || '' });
      if (!state.activeMediaId) state.activeMediaId = state.media[0].id;
    }
    const extras = [];
    if (foundScript && !state.scriptText.trim()) { try { state.scriptText = await foundScript.text(); $('inputScript').value = state.scriptText; extras.push(foundScript.name); } catch (_) {} }
    if (foundCube && !state.colorGrade.customLut) { try { state.colorGrade.customLut = EditorLo.ColorLutEngine.parseCubeFile(await foundCube.text(), foundCube.name); syncColorControlsToState(); extras.push(foundCube.name); } catch (_) {} }

    renderMediaGrid(); renderWaveform(); refreshQC(); syncVideoSourceAndDraw(true); savePrefs();
    const badCount = state.media.filter((x) => x.playable === false).length;
    const badNote = badCount ? ` · ⚠ ${badCount} clip codec không hỗ trợ (HEVC 10-bit/XAVC) sẽ tự bỏ qua` : '';
    const note = extras.length ? ` (tự nạp ${extras.join(', ')})` : '';
    $('runStatus').textContent = `Đã nạp ${state.media.length} file${note}${badNote}.`;
    toast(`Đã thêm ${mediaFiles.length} file${note}`);
  }

  function renderMediaGrid() {
    const grid = $('mediaGrid');
    if (!state.media.length) { grid.innerHTML = ''; return; }
    grid.innerHTML = state.media.map((m) => `
      <div class="media-card ${m.id === state.activeMediaId ? 'active' : ''} ${m.playable === false ? 'is-unplayable' : ''}" data-mid="${m.id}" title="${escapeHtml(m.warnText || m.name)}">
        <img src="${m.thumbUrl || './icons/icon-192.png'}" alt="${escapeHtml(m.name)}" />
        ${m.playable === false ? `<span class="media-warn">⚠ ${escapeHtml(m.codec || 'Lỗi codec')}</span>` : (m.codec ? `<span class="media-codec">${escapeHtml(m.codec)}</span>` : '')}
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

  let _previewLastCanvas = null;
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
    const srcEl = media.type === 'image' ? media.imgEl : (vid.readyState >= 2 && vid.videoWidth > 0 ? vid : null);
    if (srcEl) {
      renderSceneToCanvas(canvas, srcEl, sc, state.playhead, true);
      if (!_previewLastCanvas) _previewLastCanvas = document.createElement('canvas');
      if (_previewLastCanvas.width !== canvas.width || _previewLastCanvas.height !== canvas.height) {
        _previewLastCanvas.width = canvas.width; _previewLastCanvas.height = canvas.height;
      }
      _previewLastCanvas.getContext('2d').drawImage(canvas, 0, 0);
    } else if (_previewLastCanvas && _previewLastCanvas.width === canvas.width) {
      ctx.drawImage(_previewLastCanvas, 0, 0);
    }
    drawSafeZoneOverlay(ctx, canvas.width, canvas.height);
  }

  function syncVideoSourceAndDraw(forceSeek = false) {
    const vid = $('hiddenVideo'), sc = getActiveSceneAt(state.playhead);
    const media = sc ? (state.media.find((m) => m.id === sc.mediaId) || getPreviewMediaFallback()) : getPreviewMediaFallback();
    const total = getTotalDuration();
    $('timeReadout').textContent = `${fmtTime(state.playhead)} / ${fmtTime(total)}`;
    $('rngScrub').value = total > 0 ? Math.round((state.playhead / total) * 1000) : 0;
    if (!media || media.type === 'image' || media.playable === false) { if (!vid.paused) vid.pause(); drawCurrentFrame(); return; }
    const desired = sc ? Math.max(0, Math.min((media.duration || 10) - 0.06, sc.sourceStart + (state.playhead - sc.start))) : Math.max(0, Math.min((media.duration || 10) - 0.06, state.playhead));
    if (state.loadedVideoUrl !== media.objectUrl) {
      state.loadedVideoUrl = media.objectUrl;
      vid.muted = state.mutedPreview;
      vid.onloadeddata = () => {
        try { vid.currentTime = desired; } catch (_) {}
        if (state.isPlaying) vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); });
        drawCurrentFrame();
      };
      vid.src = media.objectUrl;
      vid.load();
    } else {
      if (forceSeek || Math.abs((vid.currentTime || 0) - desired) > 0.35) {
        try { vid.currentTime = desired; } catch (_) {}
      }
      if (state.isPlaying && vid.paused && vid.readyState >= 2) {
        vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); });
      }
    }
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
      map[m.id] = (state.autoCutSilence && m.type === 'video' && m.playable !== false)
        ? await EditorLo.AudioEngine.analyzeMediaAudio(m)
        : { keepRanges: [{ start: 0, end: m.duration || 4 }], silenceRanges: [], peaks: [], totalSec: m.duration || 4, savedSec: 0 };
    }
    state.speechMap = map;
    return map;
  }


  function pushUndoSnapshot(label) {
    if (!state.scenes || !state.scenes.length) return;
    state.undoStack = (state.undoStack || []).slice(-7);
    state.undoStack.push({ label: label || 'Trước khi AI sửa', scenes: EditorLo.AIAgent.cloneScenes(state.scenes) });
    if ($('btnUndoAgent')) $('btnUndoAgent').style.display = 'inline-flex';
  }

  function setAgentStepUI(stepNum, status, customText) {
    const panel = $('agentStepTracker');
    if (!panel) return;
    panel.classList.add('show');
    for (let i = 1; i <= 4; i++) {
      const row = $('agStep' + i);
      if (!row) continue;
      row.classList.remove('active', 'done', 'err');
      if (i < stepNum) {
        row.classList.add('done');
        row.textContent = row.textContent.replace(/^[○●✓✕]/, '✓');
      } else if (i === stepNum) {
        row.classList.add(status || 'active');
        const icon = status === 'done' ? '✓' : (status === 'err' ? '✕' : '●');
        row.textContent = customText ? `${icon} ${customText}` : row.textContent.replace(/^[○●✓✕]/, icon);
      } else {
        row.textContent = row.textContent.replace(/^[○●✓✕]/, '○');
      }
    }
  }

  async function runAutoEdit(preferGeminiApi = false) {
    if (!state.media.length) { toast('Chọn video/ảnh trước đã!'); return; }
    const playableCount = state.media.filter((m) => m.playable !== false && !m.excluded).length;
    if (!playableCount) { toast('Không có clip hợp lệ nào (các file đều bị lỗi codec hoặc đã loại).'); return; }

    stopPlayback();
    pushUndoSnapshot('Trước khi dựng lại');
    setMobStatus('RUNNING', 'AI Agent đang phân tích & dựng video...');
    setAgentStepUI(1, 'active', '1. Quét thoại Adaptive VAD & lọc đoạn B-Roll mượt...');
    $('runStatus').textContent = 'AI Agent [1/4]: Đang phân tích giọng nói & độ mượt B-Roll...';

    const speechMap = await analyzeAllVad();
    if (EditorLo.BRollAnalyzer) {
      await EditorLo.BRollAnalyzer.analyzeAllClips(state.media, (i, tot, name) => {
        $('runStatus').textContent = `AI Agent [1/4]: Đang lọc đoạn giật/mờ (${i}/${tot}): ${name}...`;
      });
    }

    if (state.colorGrade.presetId === 'none' && !state.colorGrade.customLut) {
      const pk = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'review' : state.themePackId);
      if (pk.defaultLut && pk.defaultLut !== 'none') applyLutPreset(pk.defaultLut);
    }

    const useGem = preferGeminiApi && state.geminiApiKey.trim().length > 10;
    if (useGem) {
      try {
        setAgentStepUI(2, 'active', `2. AI Đạo diễn (${state.geminiModel}) đang xem 3 khung/clip & lập kịch bản...`);
        $('runStatus').textContent = `AI Agent [2/4]: Đang tạo Contact Sheet & gửi ${state.geminiModel}...`;
        const sheetUrl = await EditorLo.DirectorEngine.generateContactSheetDataUrl(state.media);
        const rawJson = await EditorLo.DirectorEngine.callGeminiDirectorApi(state, state.geminiApiKey.trim(), state.geminiModel, sheetUrl, (mName, sec) => {
          if (String(mName).includes('Vòng 2')) setAgentStepUI(3, 'active', `3. Hội đồng Judge đang soi chéo B-Roll & biểu cảm... (${sec}s)`);
          $('runStatus').textContent = `AI Agent: Đang chờ ${mName}... (${sec}s)`;
        });
        $('txtDirectorJson').value = rawJson;
        $('rawJsonWrap').style.display = 'block';
        setAgentStepUI(3, 'active', '3. Đang phối B-Roll, dọn gọn (Tidy up) & kiểm tra QC...');
        applyDirectorJson(rawJson);
        if (EditorLo.SmartWorkflow && state.scenes.length) {
          const td = EditorLo.SmartWorkflow.tidyMobileScenes(state);
          if (td.ok && td.scenes.length) { state.scenes = td.scenes; renderScenes(); refreshQC(); }
        }
        setAgentStepUI(4, 'done', `4. Hoàn tất ${state.scenes.length} cảnh (sẵn sàng Xem & Xuất mượt)!`);
        setMobStatus('DONE', `Hoàn tất ${state.scenes.length} cảnh bằng AI Agent`);
        return;
      } catch (err) {
        setAgentStepUI(2, 'err', `2. Gemini API lỗi (${err.message.slice(0, 50)}) -> chuyển Offline Thông minh`);
        toast(`Gemini API lỗi (${err.message}) — chuyển sang dựng Offline Thông minh.`);
      }
    }

    setAgentStepUI(2, 'active', '2. Dựng Offline Thông minh (tách A-Roll thoại & B-Roll mượt)...');
    const parsed = state.noScriptMode ? { mode: 'empty', items: [], fillersRemoved: 0 } : EditorLo.DirectorEngine.parseScript(state.scriptText, { removeFillers: state.removeFillers });
    state.scenes = EditorLo.DirectorEngine.buildAutoTimeline(state, speechMap, parsed);
    setAgentStepUI(3, 'active', '3. Dọn gọn Timeline & Kiểm tra QC...');
    if (EditorLo.SmartWorkflow && state.scenes.length) {
      const td = EditorLo.SmartWorkflow.tidyMobileScenes(state);
      if (td.ok && td.scenes.length) state.scenes = td.scenes;
    }
    state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
    state.playhead = 0;
    state._lastAiScenes = (state.scenes || []).map((s) => ({ ...s }));
    renderScenes(); renderWaveform(); refreshQC(); syncVideoSourceAndDraw(true);
    const savedTotal = Object.values(speechMap).reduce((a, b) => a + (b.savedSec || 0), 0);
    const speechClipsCnt = Object.values(speechMap).filter((v) => v && v.hasSpeech).length;
    const skippedBad = state.media.filter((m) => m.playable === false).length;
    const modeTag = state.geminiApiKey.trim().length > 10 ? 'Offline dự phòng' : 'Offline Thông minh';
    setAgentStepUI(4, 'done', `4. Hoàn tất ${state.scenes.length} cảnh (${modeTag})!`);
    setMobStatus('DONE', `Xong ${state.scenes.length} cảnh`);
    $('runStatus').textContent = `Xong ${state.scenes.length} cảnh (${modeTag}) · ${speechClipsCnt} clip thoại · cắt ${savedTotal.toFixed(1)}s im lặng${skippedBad ? ` · bỏ ${skippedBad} file lỗi codec` : ''}.`;
    toast(`Đã dựng ${state.scenes.length} cảnh! Sang tab "Xem/Xuất" để xem trước & xuất video mượt.`);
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
      renderScenes(); renderWaveform(); state._lastAiScenes = (state.scenes || []).map((s) => ({ ...s }));
      refreshQC(); syncVideoSourceAndDraw(true); savePrefs();
      $('runStatus').textContent = `Đã áp dụng ${res.scenes.length} cảnh từ JSON AI!`;
      const warnU = res.unmatchedClips && res.unmatchedClips.length ? ` (⚠ không tìm thấy: ${res.unmatchedClips.slice(0,2).join(', ')})` : '';
      if (res.agentSummary) { state.chatLog.push({ role: 'ai', text: '🤖 ' + res.agentSummary }); renderChat(); }
      toast(`Đã nạp ${res.scenes.length} cảnh (${res.stats.brollCount} B-Roll)${warnU}!`);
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





  function setMobStatus(code, note) {
    const el = $('mobStatusChip');
    if (!el) return;
    el.classList.remove('running', 'done', 'review');
    if (code === 'RUNNING') { el.classList.add('running'); el.textContent = 'ĐANG CHẠY'; }
    else if (code === 'DONE') { el.classList.add('done'); el.textContent = 'HOÀN TẤT'; }
    else if (code === 'NEEDS_REVIEW') { el.classList.add('review'); el.textContent = 'CẦN KIỂM TRA'; }
    else { el.textContent = 'SẴN SÀNG'; }
    if (note) el.title = note;
  }

  function renderMobRefRoles() {
    const el = $('lblMobRefRoles');
    if (!el) return;
    const parts = [];
    if (state.refRoles.colorImage) parts.push('Màu: ' + state.refRoles.colorImage.name);
    if (state.refRoles.subjectImage) parts.push('Bố cục: ' + state.refRoles.subjectImage.name);
    el.style.display = parts.length ? 'block' : 'none';
    el.textContent = parts.length ? ('Đang gắn vai trò -> ' + parts.join(' · ')) : '';
  }

  function renderMobBrollPicker() {
    const list = $('mobBrollPickList');
    if (!list) return;
    const vids = (state.media || []).filter((m) => m.type === 'video' || m.type === 'image');
    if (!vids.length) {
      list.innerHTML = '<div class="muted-note">Nạp video ở tab Nguồn để ghim cảnh đẹp hoặc loại cảnh rung/lỗi.</div>';
      return;
    }
    list.innerHTML = vids.map((m) => {
      const q = m._brollQuality && m._brollQuality.analyzed ? `Q=${Math.round(m._brollQuality.qualityScore || 70)}` : `${(m.duration || 0).toFixed(1)}s`;
      return `<div class="broll-pick-row ${m.pinned ? 'is-pinned' : ''} ${m.excluded ? 'is-excluded' : ''}">
        <span style="min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><strong>${escapeHtml(m.name)}</strong> <small style="color:var(--text-muted);">${q}</small></span>
        <div class="row" style="gap:4px;">
          <button class="btn btn-xs" data-bpin="${m.id}">${m.pinned ? '★ Ghim' : '☆ Ghim'}</button>
          <button class="btn btn-xs" data-bexc="${m.id}">${m.excluded ? '✕ Loại' : 'Loại'}</button>
        </div>
      </div>`;
    }).join('');
    list.querySelectorAll('button[data-bpin]').forEach((b) => b.addEventListener('click', () => {
      const m = state.media.find((x) => x.id === b.dataset.bpin);
      if (m) { m.pinned = !m.pinned; if (m.pinned) m.excluded = false; renderMobBrollPicker(); }
    }));
    list.querySelectorAll('button[data-bexc]').forEach((b) => b.addEventListener('click', () => {
      const m = state.media.find((x) => x.id === b.dataset.bexc);
      if (m) { m.excluded = !m.excluded; if (m.excluded) m.pinned = false; renderMobBrollPicker(); }
    }));
  }

  function runMobQuickCommand() {
    const txt = $('inputMobVoiceCmd').value.trim();
    if (!txt || !EditorLo.SmartWorkflow) return;
    const r = EditorLo.SmartWorkflow.parseQuickCommand(txt);
    if (!r.ok) { toast(r.error); return; }
    const ch = r.changes || {};
    if (ch.themePackId) { state.themePackId = ch.themePackId; $('selectThemePack').value = ch.themePackId; }
    if (ch.aspect) { state.aspect = ch.aspect; $('selectAspect').value = ch.aspect; syncCanvasAspect(); }
    if (ch.sfxMode && $('selectSfxMode')) { state.sfxMode = ch.sfxMode; $('selectSfxMode').value = ch.sfxMode; }
    if (typeof ch.voiceClean === 'boolean') { state.voiceClean = ch.voiceClean; if ($('chkMobVoiceClean')) $('chkMobVoiceClean').checked = ch.voiceClean; }
    if (typeof ch.judge2Pass === 'boolean') { state.judge2Pass = ch.judge2Pass; if ($('chkMobJudge2Pass')) $('chkMobJudge2Pass').checked = ch.judge2Pass; }
    if (typeof ch.noScriptMode === 'boolean') { state.noScriptMode = ch.noScriptMode; updateScriptModeUI(); }
    savePrefs();
    toast(`Đã áp dụng: ${r.summary}`);

    const acts = r.actions || [];
    if (acts.includes('auto_chain')) $('btnMobAutoChain').click();
    else if (acts.includes('tidy')) $('btnMobTidyScenes').click();
    else if (acts.includes('highlights')) $('btnMobRunHl').click();
    else if (acts.includes('youtube')) $('btnMobRunYtPkg').click();
    else if (acts.includes('xml')) $('btnMobExportXml').click();
    else if (acts.includes('run_auto')) $('btnRunAutoEdit').click();
  }

  /* ---- GitHub Pages PWA Auto-Updater (v2.6) ---- */
  const PWA_APP_VERSION = '3.0.0';
  const PWA_BUILD_KEY = 'editor_lo_pwa_build_id';
  let _swReg = null;

  async function checkPwaUpdate(manual = false) {
    const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
    if (!isHttp) {
      if (manual) toast('Bạn đang mở file HTML ngoại tuyến. Mở link GitHub Pages để bật tự cập nhật (PWA).');
      return;
    }
    try {
      if (_swReg && typeof _swReg.update === 'function') await _swReg.update().catch(() => {});
      const resp = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!resp.ok) {
        if (manual) toast('Chưa tìm thấy version.json trên máy chủ.');
        return;
      }
      const meta = await resp.json();
      const remoteBuild = String(meta.build || meta.version || '');
      const savedBuild = localStorage.getItem(PWA_BUILD_KEY) || '';
      if (!savedBuild) {
        localStorage.setItem(PWA_BUILD_KEY, remoteBuild);
        if (manual) toast(`Đang dùng bản mới nhất v${meta.version || PWA_APP_VERSION}!`);
        return;
      }
      const hasNew = (meta.version && meta.version !== PWA_APP_VERSION) || (remoteBuild && remoteBuild !== savedBuild);
      if (hasNew) {
        $('pwaUpdateMsg').textContent = `Có bản mới v${meta.version || PWA_APP_VERSION}${meta.notes ? ' — ' + meta.notes.slice(0, 60) : ''}`;
        $('pwaUpdateBar').classList.add('show');
        $('btnPwaUpdate').style.borderColor = '#10B981';
        if (manual) toast(`Đã tìm thấy bản mới v${meta.version || PWA_APP_VERSION}! Bấm 'Cập nhật ngay'.`);
      } else if (manual) {
        toast(`Bạn đang dùng bản mới nhất (v${meta.version || PWA_APP_VERSION})!`);
      }
    } catch (_) {
      if (manual) toast('Đang ngoại tuyến — không kiểm tra được bản mới.');
    }
  }

  async function applyPwaReload() {
    try {
      const resp = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' }).catch(() => null);
      if (resp && resp.ok) {
        const meta = await resp.json().catch(() => null);
        if (meta && (meta.build || meta.version)) localStorage.setItem(PWA_BUILD_KEY, String(meta.build || meta.version));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if (_swReg && _swReg.waiting) _swReg.waiting.postMessage({ type: 'SKIP_WAITING' });
    } catch (_) {}
    location.reload();
  }

  function initPwaUpdater() {
    if ($('btnPwaUpdate')) $('btnPwaUpdate').addEventListener('click', () => checkPwaUpdate(true));
    if ($('btnPwaReload')) $('btnPwaReload').addEventListener('click', applyPwaReload);

    const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
    if (!isHttp) return;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        _swReg = reg;
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              $('pwaUpdateBar').classList.add('show');
            }
          });
        });
      }).catch(() => {});
    }
    setTimeout(() => checkPwaUpdate(false), 2000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkPwaUpdate(false);
    });
  }

  function renderMobEditMemStatus() {
    const el = $('lblMobEditMem');
    if (!el || !EditorLo.ProTools) return;
    const mode = state.themePackId === 'auto' ? 'review' : state.themePackId;
    const e = EditorLo.ProTools.getEditMemory(mode);
    el.textContent = e && e.samples
      ? `Đã học từ ${e.samples} lần sửa (${mode} · ${e.samples >= 2 ? 'ĐÃ ÁP DỤNG' : 'Đang theo dõi, cần >=2 lần'}): Cảnh ~${e.preferredCutSec}s · B-Roll ~${e.preferredBrollSec}s.`
      : 'Sau khi kéo chỉnh cảnh / chữ ở tab Xem/Xuất, bấm nút dưới để app ghi nhớ gu dựng.';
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
    if ($('chkMobVoiceClean')) $('chkMobVoiceClean').checked = Boolean(state.voiceClean);
    if ($('chkMobJudge2Pass')) $('chkMobJudge2Pass').checked = Boolean(state.judge2Pass);
    if ($('chkMobSfxPeak')) $('chkMobSfxPeak').checked = state.sfxPeakAlign !== false;
    if ($('inputMobWhisperDict')) $('inputMobWhisperDict').value = state.whisperDict || '';
    renderMobEditMemStatus();
    renderRefBlueprintBox();
    updateScriptModeUI(); updateDirectorModeUI(); syncColorControlsToState();
  }

  function renderChat() {
    const box = $('chatBox');
    box.innerHTML = state.chatLog.map((m) => `<div class="chat-msg ${m.role}">${escapeHtml(m.text)}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }
  async function handleChatSend(txtIn) {
    const txt = String(txtIn || $('inputChatPrompt').value || '').trim();
    if (!txt) return;
    $('inputChatPrompt').value = '';
    state.chatLog.push({ role: 'user', text: txt });
    renderChat();

    // If Gemini API Key is set AND we already have scenes -> let REAL Gemini AI Agent directly edit the timeline!
    if (state.geminiApiKey.trim().length > 10 && state.media.length && state.scenes.length && EditorLo.AIAgent) {
      state.chatLog.push({ role: 'ai', text: '🤖 AI Agent đang đọc timeline hiện tại và thực hiện yêu cầu của bạn...' });
      renderChat();
      setMobStatus('RUNNING', 'AI Agent đang sửa timeline...');
      try {
        pushUndoSnapshot('Trước lệnh: ' + txt.slice(0, 24));
        const res = await EditorLo.AIAgent.callGeminiAgentEdit(state, txt, (st) => { $('runStatus').textContent = st; });
        const pr = res.planRes;
        if (pr.aspect && ['9:16', '16:9', '1:1'].includes(pr.aspect)) { state.aspect = pr.aspect; $('selectAspect').value = pr.aspect; syncCanvasAspect(); }
        if (pr.themePack && EditorLo.ThemePacks.THEME_PACKS.some((p) => p.id === pr.themePack)) { state.themePackId = pr.themePack; $('selectThemePack').value = pr.themePack; }
        state.scenes = pr.scenes;
        state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
        state.playhead = 0;
        renderScenes(); renderWaveform(); refreshQC(); syncVideoSourceAndDraw(true); savePrefs();
        state.chatLog[state.chatLog.length - 1] = { role: 'ai', text: `🤖 (${res.model}) ${res.reply}` };
        setMobStatus('DONE', 'AI Agent sửa xong');
        renderChat();
        toast('AI Agent đã cập nhật trực tiếp lên Timeline! (Có thể bấm ↩ Hoàn tác)');
        return;
      } catch (err) {
        state.chatLog[state.chatLog.length - 1] = { role: 'ai', text: `⚠ Gemini Agent lỗi (${err.message}) -> chuyển sang Agent cục bộ...` };
        renderChat();
        setMobStatus('READY', '');
      }
    }

    // Smart Offline Local Agent (supports direct scene deletion/swapping/duration trim/pacing + settings patches!)
    if (EditorLo.AIAgent) {
      const loc = EditorLo.AIAgent.runLocalAgentEdit(state, txt);
      const p = loc.patch || {};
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
      syncAllInputs();

      if (loc.mutatedTimeline) {
        pushUndoSnapshot('Trước lệnh: ' + txt.slice(0, 24));
        state.scenes = loc.scenes;
        state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
        state.playhead = 0;
        renderScenes(); renderWaveform(); refreshQC(); syncVideoSourceAndDraw(true);
        state.chatLog.push({ role: 'ai', text: '🤖 ' + loc.reply });
        renderChat(); savePrefs();
        toast('AI Agent đã chỉnh sửa Timeline!');
        return;
      }
      if (loc.needsRebuild && state.media.length) {
        state.chatLog.push({ role: 'ai', text: '🤖 ' + loc.reply + ' — Đang dựng lại...' });
        renderChat(); savePrefs();
        if (p.runAutoGrade) runAutoGrade();
        await runAutoEdit(state.geminiApiKey.trim().length > 10);
        return;
      }
      state.chatLog.push({ role: 'ai', text: '🤖 ' + loc.reply });
      renderChat(); savePrefs();
      return;
    }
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
    if (state.media.length) await runAutoEdit(state.geminiApiKey.trim().length > 10);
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
    $('modalTitle').textContent = 'Cài đặt Editor Lỏ Mobile v3.0';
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


    // v2.5 Mobile Pro Tools (7+1 Additive Features)
    $('chkMobVoiceClean').addEventListener('change', (e) => { state.voiceClean = e.target.checked; savePrefs(); toast(state.voiceClean ? 'Đã bật lọc ồn & nén giọng khi Xuất Video!' : 'Đã tắt lọc giọng.'); });
    $('btnMobCleanAudio').addEventListener('click', () => $('fileMobCleanAudio').click());
    $('fileMobCleanAudio').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const box = $('outMobVoiceClean'); box.style.display = 'block'; box.textContent = 'Đang lọc ồn trầm (<80Hz) & chuẩn hóa âm lượng (-14 LUFS)...';
      try {
        const res = await EditorLo.ProTools.cleanAudioFileOnDevice(f);
        const outName = f.name.replace(/\.[^.]+$/, '') + '_Clean_14LUFS.wav';
        box.textContent = `Xong (${res.duration}s · bù âm ${res.gainDb >= 0 ? '+' : ''}${res.gainDb} dB).${res.lrFixNote ? '\n' + res.lrFixNote : ''}\nĐang mở lưu/chia sẻ ${outName}...`;
        await EditorLo.NativeBridge.saveOrShareBlob(outName, res.wavBlob, 'File âm thanh đã lọc sạch', outName);
        toast(`Đã xuất ${outName}!`);
      } catch (err) { box.textContent = `Lỗi: ${err.message}`; }
      e.target.value = '';
    });

    $('inputMobWhisperDict').addEventListener('input', (e) => { state.whisperDict = e.target.value.trim(); savePrefs(); });

    $('btnMobPickBeatBgm').addEventListener('click', () => $('fileMobBeatBgm').click());
    $('fileMobBeatBgm').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      state.beatBgmFile = f; $('lblMobBeatBgm').textContent = f.name; e.target.value = '';
    });
    $('btnMobRunBeatSync').addEventListener('click', async () => {
      if (!state.media.length) { toast('Nạp video/ảnh ở tab Nguồn trước!'); return; }
      if (!state.beatBgmFile) { toast('Hãy chọn 1 file nhạc MP3/WAV trước!'); return; }
      const box = $('outMobBeatSync'); box.style.display = 'block'; box.textContent = 'Đang dò BPM & cắt khớp nhịp nhạc...';
      try {
        if (EditorLo.BRollAnalyzer) await EditorLo.BRollAnalyzer.analyzeAllClips(state.media);
        const info = await EditorLo.ProTools.detectBeatsFromFile(state.beatBgmFile, 75);
        const built = EditorLo.ProTools.buildBeatSyncScenes(state, info, Number($('selectMobBeatsPerCut').value || 2), 45);
        state.scenes = built.scenes;
        state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
        state.playhead = 0;
        renderScenes(); renderWaveform(); refreshQC(); syncVideoSourceAndDraw(true);
        box.textContent = `Xong! BPM: ${built.bpm} · ${built.scenes.length} cảnh · ${built.totalSec}s. Chuyển sang tab Xem/Xuất để xem & gửi CapCut!`;
        toast(`Beat-Sync xong (${built.bpm} BPM, ${built.scenes.length} cảnh)!`);
      } catch (err) { box.textContent = `Lỗi: ${err.message}`; }
    });

    $('btnMobLearnEdits').addEventListener('click', () => {
      try {
        const res = EditorLo.ProTools.learnFromCurrentTimeline(state);
        renderMobEditMemStatus();
        const dTxt = res.diffSummary ? ` · Bỏ ${res.diffSummary.removed}/Thêm ${res.diffSummary.added}/Trim ${res.diffSummary.trimmed}` : ''; const tTxt = res.entry.samples >= 2 ? 'ĐÃ XÁC NHẬN' : 'Cần >=2 lần'; toast(`Đã học (${res.mode} · ${tTxt}${dTxt})!`);
      } catch (err) { toast(err.message); }
    });

    $('btnMobRunHl').addEventListener('click', () => {
      const list = $('mobHlList');
      try {
        state.mobHighlights = EditorLo.ProTools.extractHighlightsFromScenes(state, Number($('selectMobHlCount').value || 3), Number($('selectMobHlSec').value || 45));
        list.innerHTML = state.mobHighlights.map((h, i) => `
          <div class="pro-hl-item">
            <span><strong>#${h.index}</strong> ${escapeHtml(h.rangeLabel)} (${h.durationSec}s)</span>
            <button class="btn btn-xs btn-green" data-hlidx="${i}">Nạp 9:16</button>
          </div>`).join('');
        list.querySelectorAll('button[data-hlidx]').forEach((btn) => btn.addEventListener('click', () => {
          const h = state.mobHighlights[Number(btn.dataset.hlidx)];
          if (!h) return;
          state.aspect = '9:16'; state.projectName = h.name; state.scenes = h.scenes;
          state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null; state.playhead = 0;
          $('selectAspect').value = '9:16'; $('inputProjectName').value = h.name;
          syncCanvasAspect(); renderScenes(); refreshQC(); syncVideoSourceAndDraw(true); savePrefs();
          toast(`Đã nạp ${h.name} (9:16) — mở Xem/Xuất để xuất sang CapCut!`);
        }));
        toast(`Đã tách ${state.mobHighlights.length} Highlight 9:16!`);
      } catch (err) { list.innerHTML = `<div class="muted-note" style="color:var(--red);">${escapeHtml(err.message)}</div>`; }
    });

    $('btnMobRunYtPkg').addEventListener('click', () => {
      const box = $('outMobYtPkg'); box.style.display = 'block';
      box.textContent = EditorLo.ProTools.generateYoutubePackageMobile(state);
      toast('Đã tạo gói đăng YouTube!');
    });
    $('btnMobCopyYtPkg').addEventListener('click', async () => {
      const t = $('outMobYtPkg').textContent.trim();
      if (!t) { toast('Hãy bấm Tạo gói YouTube trước.'); return; }
      try { await navigator.clipboard.writeText(t); toast('Đã sao chép gói YouTube!'); }
      catch (_) { openCodeModal('Gói đăng YouTube', t, `${state.projectName}_youtube.txt`); }
    });

    $('btnMobSyncA').addEventListener('click', () => $('fileMobSyncA').click());
    $('btnMobSyncB').addEventListener('click', () => $('fileMobSyncB').click());
    const updSyncLbl = () => { $('lblMobSyncFiles').textContent = `Chính: ${state.syncFileA ? state.syncFileA.name : '--'} | Phụ: ${state.syncFileB ? state.syncFileB.name : '--'}`; };
    $('fileMobSyncA').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; if (f) { state.syncFileA = f; updSyncLbl(); } e.target.value = ''; });
    $('fileMobSyncB').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; if (f) { state.syncFileB = f; updSyncLbl(); } e.target.value = ''; });
    $('btnMobRunSync').addEventListener('click', async () => {
      if (!state.syncFileA || !state.syncFileB) { toast('Hãy chọn đủ File chính và File phụ!'); return; }
      const box = $('outMobSync'); box.style.display = 'block'; box.textContent = 'Đang so sóng âm 2 file...';
      try {
        const r = await EditorLo.ProTools.syncTwoAudioFiles(state.syncFileA, state.syncFileB);
        box.textContent = `Độ lệch: ${r.offsetMs}ms (${r.offsetSec}s) · Tin cậy: ${r.confidencePct}%\n${r.explain}`;
        toast(`Khớp sóng âm xong: lệch ${r.offsetMs}ms!`);
      } catch (err) { box.textContent = `Lỗi: ${err.message}`; }
    });

    $('btnMobExportXml').addEventListener('click', async () => {
      try {
        const xml = EditorLo.ProTools.buildPremiereXmlMobile(state);
        const safe = (state.projectName || 'EditorLo_Mobile').replace(/[<>:"/\\|?*]+/g, '_');
        await EditorLo.NativeBridge.saveOrShareBlob(`${safe}_timeline.xml`, new Blob([xml], { type: 'application/xml;charset=utf-8' }), 'Timeline XML (DaVinci / Premiere)', `${safe}_timeline.xml`);
        toast(`Đã xuất ${safe}_timeline.xml!`);
      } catch (err) { toast(err.message); }
    });

    initPwaUpdater();

    // v2.8 Mobile Smart Workflow + Top 3 Upgrades

    // v2.9 Mobile Personal SFX Library & Peak-Aligned Stem Exporter
    $('chkMobSfxPeak').addEventListener('change', (e) => {
      state.sfxPeakAlign = e.target.checked;
      savePrefs();
      toast(state.sfxPeakAlign ? 'Đã bật Canh đỉnh sóng âm (Peak-Aligned SFX)!' : 'Đã tắt canh đỉnh SFX.');
    });
    $('btnMobImportSfx').addEventListener('click', () => $('fileMobImportSfx').click());
    $('fileMobImportSfx').addEventListener('change', async (e) => {
      const files = e.target.files;
      if (!files || !files.length) return;
      $('lblMobSfxStats').textContent = 'Đang giải mã sóng âm & đo đỉnh peak...';
      try {
        const added = await EditorLo.AudioEngine.importPersonalSfxFiles(files);
        state.personalSfx = (state.personalSfx || []).concat(added);
        $('lblMobSfxStats').textContent = `Kho SFX cá nhân: ${state.personalSfx.length} mẫu sẵn sàng (vừa nhập +${added.length}, đã đo đỉnh peak tự động).`;
        toast(`Đã nhập +${added.length} mẫu SFX cá nhân!`);
      } catch (err) {
        $('lblMobSfxStats').textContent = 'Lỗi nhập SFX: ' + err.message;
      }
      e.target.value = '';
    });
    $('btnMobClearSfx').addEventListener('click', () => {
      state.personalSfx = [];
      $('lblMobSfxStats').textContent = 'Kho SFX cá nhân: 0 mẫu (đã quay về bộ mặc định).';
      toast('Đã xóa kho SFX tạm trong phiên này.');
    });
    $('btnMobExportSfxWav').addEventListener('click', async () => {
      const totalDur = (state.scenes || []).reduce((m, s) => Math.max(m, (Number(s.start) || 0) + (Number(s.duration) || 0)), 0);
      if (!totalDur) { toast('Timeline đang trống — hãy dựng video trước.'); return; }
      const res = EditorLo.AudioEngine.mixMobileSfxStemWav(state.scenes, totalDur, state);
      if (!res || !res.wavBlob) { toast('Timeline chưa có sự kiện SFX nào.'); return; }
      const safe = (state.projectName || 'EditorLo_Mobile').replace(/[<>:"/\\|?*]+/g, '_');
      await EditorLo.NativeBridge.saveOrShareBlob(`${safe}_SFX.wav`, res.wavBlob, 'Track SFX riêng (Peak-Aligned)', `${safe}_SFX.wav`);
      toast(`Đã xuất ${safe}_SFX.wav (${res.placed} hiệu ứng, đã canh đỉnh peak)!`);
    });

    $('chkMobJudge2Pass').addEventListener('change', (e) => { state.judge2Pass = e.target.checked; savePrefs(); toast(state.judge2Pass ? 'Đã bật Soi chéo Judge (Vòng 2)!' : 'Đã tắt Soi chéo Judge (chạy 1 vòng nhanh).'); });

    let _mobRec = null;
    $('btnMobVoiceMic').addEventListener('click', () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { $('inputMobVoiceCmd').focus(); toast('Thiết bị không bật mic trực tiếp — hãy gõ lệnh vào ô rồi bấm Chạy.'); return; }
      if (_mobRec) { try { _mobRec.stop(); } catch (_) {} _mobRec = null; return; }
      const rec = new SR(); rec.lang = 'vi-VN'; rec.interimResults = false; _mobRec = rec;
      toast('Đang nghe lệnh tiếng Việt...');
      rec.onresult = (ev) => { const sp = ev.results && ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : ''; if (sp) { $('inputMobVoiceCmd').value = sp; runMobQuickCommand(); } };
      rec.onerror = () => toast('Không thu được giọng nói — bạn có thể gõ trực tiếp.');
      rec.onend = () => { _mobRec = null; };
      try { rec.start(); } catch (_) { _mobRec = null; }
    });
    $('btnMobVoiceRun').addEventListener('click', runMobQuickCommand);
    $('inputMobVoiceCmd').addEventListener('keydown', (e) => { if (e.key === 'Enter') runMobQuickCommand(); });

    $('btnMobPickColorRef').addEventListener('click', () => $('fileMobColorRef').click());
    $('btnMobPickSubjRef').addEventListener('click', () => $('fileMobSubjRef').click());
    $('fileMobColorRef').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try { state.refRoles.colorImage = await EditorLo.SmartWorkflow.resizeImageFileToDataUrl(f); renderMobRefRoles(); toast('Đã gắn Ảnh Tông Màu mẫu!'); } catch (err) { toast(err.message); }
      e.target.value = '';
    });
    $('fileMobSubjRef').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try { state.refRoles.subjectImage = await EditorLo.SmartWorkflow.resizeImageFileToDataUrl(f); renderMobRefRoles(); toast('Đã gắn Ảnh Bố Cục mẫu!'); } catch (err) { toast(err.message); }
      e.target.value = '';
    });
    $('btnMobClearRoleRefs').addEventListener('click', () => { state.refRoles = { colorImage: null, subjectImage: null }; renderMobRefRoles(); toast('Đã gỡ ảnh tham chiếu vai trò.'); });

    $('btnMobRefreshBroll').addEventListener('click', async () => {
      if (EditorLo.BRollAnalyzer && state.media.length) await EditorLo.BRollAnalyzer.analyzeAllClips(state.media);
      renderMobBrollPicker();
      toast('Đã cập nhật điểm chất lượng B-Roll!');
    });

    $('btnMobTidyScenes').addEventListener('click', () => {
      const res = EditorLo.SmartWorkflow.tidyMobileScenes(state);
      if (!res.ok) { toast(res.error); return; }
      state.scenes = res.scenes;
      state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
      state.playhead = 0;
      renderScenes(); renderWaveform(); refreshQC(); syncVideoSourceAndDraw(true);
      toast(res.summary);
    });

    $('btnMobAutoChain').addEventListener('click', async () => {
      if (!state.media.length) { toast('Hãy nạp video/ảnh ở tab Nguồn trước!'); return; }
      const box = $('outMobChain'); box.style.display = 'block';
      setMobStatus('RUNNING', 'Đang chạy Auto Chain...');
      const logs = [];
      try {
        box.textContent = '[1/4] Đang dựng video tự động...';
        await runAutoEdit(Boolean(state.geminiApiKey && state.geminiApiKey.trim()));
        logs.push('[OK] Đã dựng timeline chính (' + state.scenes.length + ' cảnh)');
        box.textContent = logs.join('\n') + '\n[2/4] Đang dọn gọn Timeline (Tidy up)...';
        const td = EditorLo.SmartWorkflow.tidyMobileScenes(state);
        if (td.ok) { state.scenes = td.scenes; renderScenes(); refreshQC(); logs.push('[OK] ' + td.summary); }
        box.textContent = logs.join('\n') + '\n[3/4] Đang tạo Gói đăng YouTube...';
        const yt = EditorLo.ProTools.generateYoutubePackageMobile(state);
        $('outMobYtPkg').style.display = 'block'; $('outMobYtPkg').textContent = yt;
        logs.push('[OK] Đã tạo Gói đăng YouTube (Chapters + 5 tiêu đề)');
        try {
          const hls = EditorLo.ProTools.extractHighlightsFromScenes(state, 3, 45);
          state.mobHighlights = hls;
          logs.push('[OK] Tìm thấy ' + hls.length + ' đoạn Highlight 9:16 (xem mục 5 bên dưới)');
        } catch (he) { logs.push('[INFO] Tách 9:16: ' + he.message); }
        box.textContent = logs.join('\n') + '\nHOÀN TẤT — Mở tab Xem/Xuất để gửi CapCut hoặc xuất Video!';
        setMobStatus('DONE', 'Auto Chain hoàn tất');
        toast('HOÀN TẤT Auto Chain trên điện thoại!');
      } catch (err) {
        setMobStatus('NEEDS_REVIEW', err.message);
        box.textContent = logs.concat(['[LỖI] ' + err.message]).join('\n');
      }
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
    
    $('btnPasteJsonAutoGo').addEventListener('click', async () => {
      if (!state.media.length) { toast('Nạp video/ảnh ở tab Nguồn trước đã!'); return; }
      try {
        const clipTxt = await navigator.clipboard.readText();
        if (!clipTxt || !clipTxt.includes('{')) { toast('Clipboard chưa có mã JSON từ Antigravity/AI.'); return; }
        $('txtDirectorJson').value = clipTxt;
        $('rawJsonWrap').style.display = 'block';
        applyDirectorJson(clipTxt);
        if (state.scenes.length && window.innerWidth <= 920) {
          document.querySelectorAll('.mnav-btn').forEach((b) => b.classList.toggle('active', b.dataset.mview === 'preview'));
          $('studioBody').setAttribute('data-mobile-view', 'preview');
        }
      } catch (_) {
        $('rawJsonWrap').style.display = 'block';
        $('txtDirectorJson').focus();
        toast('Hãy dán JSON vào khung bên dưới rồi bấm Áp dụng.');
      }
    });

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
    
    $('btnUndoAgent').addEventListener('click', () => {
      if (!state.undoStack || !state.undoStack.length) { toast('Chưa có lịch sử để hoàn tác.'); return; }
      const snap = state.undoStack.pop();
      state.scenes = snap.scenes;
      state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
      state.playhead = 0;
      if (!state.undoStack.length) $('btnUndoAgent').style.display = 'none';
      renderScenes(); renderWaveform(); refreshQC(); syncVideoSourceAndDraw(true);
      toast(`Đã hoàn tác: ${snap.label}`);
    });

    $('btnRunAutoEdit').addEventListener('click', () => runAutoEdit(state.geminiApiKey.trim().length > 10));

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
