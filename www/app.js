(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'editor_lo_mobile_v3_1';
  const PWA_APP_VERSION = '3.1.0';
  const PWA_BUILD_KEY = 'editor_lo_pwa_build_v3_1';

  const state = {
    theme: 'dark',
    projectName: 'EditorLo_Mobile',
    aspect: '9:16',
    themePackId: 'auto',
    noScriptMode: true,
    autoThemeTitles: true,
    scriptText: '',
    captionMode: '2word_upper',
    sfxMode: 'auto',
    enableSfx: true,
    enableBgm: false,
    autoCutSilence: true,
    removeFillers: true,
    voiceClean: true,
    judge2Pass: false,
    sfxPeakAlign: true,
    safeZone916: true,
    burnSubMobile: true,
    exportQuality: '1080p',
    geminiApiKey: '',
    geminiModel: 'gemini-3.8-flash',
    whisperDict: '',
    refBlueprint: null,
    remoteUrl: '',
    colorGrade: { presetId: 'none', exposure: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, vignette: 0, customLut: null },
    bypassColor: false,

    // Session runtime data
    media: [],
    scenes: [],
    speechMap: {},
    personalSfx: [],
    beatBgmFile: null,
    undoStack: [],
    chatLog: [],
    editingSceneId: null,
    selectedSceneId: null,
    playhead: 0,
    isPlaying: false,
    mutedPreview: false,
    loadedVideoUrl: '',
    rafId: null,
    lastTs: 0,
    isExporting: false,
    exportAbortRef: null,
    _lastAiScenes: null
  };

  let _toastTimer = null;
  let _previewLastCanvas = null;
  let _swReg = null;
  let _voiceRec = null;

  function toast(msg, ms = 2600) {
    const el = $('toast');
    if (!el) return;
    el.textContent = String(msg || '');
    el.classList.add('show');
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const r = s - m * 60;
    return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
  }

  function getTotalDuration() {
    if (state.scenes.length) {
      return state.scenes.reduce((mx, sc) => Math.max(mx, (Number(sc.start) || 0) + (Number(sc.duration) || 0)), 0);
    }
    const m = state.media.find((x) => x.playable !== false);
    return m ? (Number(m.duration) || 4) : 0;
  }

  /* ---- Persistence ---- */
  function savePrefs() {
    try {
      const data = {
        theme: state.theme, projectName: state.projectName, aspect: state.aspect,
        themePackId: state.themePackId, noScriptMode: state.noScriptMode,
        captionMode: state.captionMode, sfxMode: state.sfxMode, enableBgm: state.enableBgm,
        autoCutSilence: state.autoCutSilence, voiceClean: state.voiceClean,
        judge2Pass: state.judge2Pass, sfxPeakAlign: state.sfxPeakAlign,
        safeZone916: state.safeZone916, burnSubMobile: state.burnSubMobile,
        exportQuality: state.exportQuality, geminiApiKey: state.geminiApiKey,
        geminiModel: state.geminiModel, whisperDict: state.whisperDict,
        remoteUrl: state.remoteUrl, refBlueprint: state.refBlueprint
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (_) {}
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('editor_lo_mobile_v3_0') || localStorage.getItem('editor_lo_mobile_v2_9_1');
      if (!raw) return;
      const d = JSON.parse(raw);
      Object.keys(d).forEach((k) => {
        if (k in state && d[k] !== undefined && d[k] !== null) state[k] = d[k];
      });
      state.enableSfx = state.sfxMode !== 'none';
    } catch (_) {}
  }

  /* ---- Theme & Navigation (Clean 3-Tab Switcher) ---- */
  function applyTheme(t) {
    state.theme = t === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.theme === 'light' ? '#f4f6f9' : '#0b0c10');
    if (EditorLo.NativeBridge) EditorLo.NativeBridge.syncStatusBarTheme(state.theme);
  }

  function switchView(viewName) {
    document.querySelectorAll('.view-pane').forEach((p) => p.classList.toggle('active', p.id === 'view-' + viewName));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === viewName));
    if (viewName === 'edit') {
      syncCanvasAspect();
      syncVideoSourceAndDraw(true);
    } else {
      stopPlayback();
    }
  }

  function openSheet(id) {
    const el = $(id);
    if (el) el.classList.add('open');
  }
  function closeAllSheets() {
    document.querySelectorAll('.sheet-bg.open').forEach((s) => s.classList.remove('open'));
  }

  /* ---- Sync UI Controls ---- */
  function syncControlsFromState() {
    $('inputProjectName').value = state.projectName;
    $('selectCaptionMode').value = state.captionMode;
    $('selectSfxMode').value = state.sfxMode;
    $('chkAutoCutSilence').checked = Boolean(state.autoCutSilence);
    $('chkVoiceClean').checked = Boolean(state.voiceClean);
    $('chkEnableBgm').checked = Boolean(state.enableBgm);
    $('chkJudge2Pass').checked = Boolean(state.judge2Pass);
    $('chkBurnSub').checked = Boolean(state.burnSubMobile);
    $('selectExportQuality').value = state.exportQuality || '1080p';
    $('inputApiKey').value = state.geminiApiKey || '';
    $('inputDict').value = state.whisperDict || '';
    $('inputRemoteUrl').value = state.remoteUrl || '';
    $('chkToolSfxPeak').checked = state.sfxPeakAlign !== false;

    document.querySelectorAll('#aspectPills .pill').forEach((b) => b.classList.toggle('active', b.dataset.aspect === state.aspect));
    document.querySelectorAll('#stylePills .pill').forEach((b) => b.classList.toggle('active', b.dataset.pack === state.themePackId));
    document.querySelectorAll('#scriptSwitch .seg-opt').forEach((b) => b.classList.toggle('active', (b.dataset.smode === 'no_script') === state.noScriptMode));
    $('scriptWrap').style.display = state.noScriptMode ? 'none' : 'block';

    const hasKey = state.geminiApiKey.trim().length > 10;
    $('lblAiBadge').textContent = hasKey ? `AI: ${state.geminiModel}` : 'Offline Thông minh';
    $('btnToggleSafeZone').textContent = state.safeZone916 ? 'Khung 9:16: Bật' : 'Khung 9:16: Tắt';
    populateModelSelect();
  }

  function populateModelSelect(customList) {
    const sel = $('selectModel');
    if (!sel) return;
    const list = customList && customList.length ? customList : (EditorLo.DirectorEngine ? EditorLo.DirectorEngine.GEMINI_MODELS : [{ id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' }]);
    sel.innerHTML = list.map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label || m.id)}</option>`).join('');
    if (Array.from(sel.options).some((o) => o.value === state.geminiModel)) sel.value = state.geminiModel;
    else if (sel.options.length) { state.geminiModel = sel.options[0].value; sel.value = state.geminiModel; }
  }

  function updateEngineBadges() {
    const isNative = EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3();
    $('engineBadge').textContent = isNative ? 'Media3 1080p' : 'Web HD';
    $('lblExportEngineDesc').textContent = isNative
      ? 'Lõi phần cứng AndroidX Media3 · Tự giải mã 10-bit HDR → SDR · Lưu Thư viện Movies/EditorLo'
      : 'Bộ xuất Web Full-HD MP4 (Zero-Flicker) · Hoặc dùng PC Remote ở tab Công cụ để xuất nhanh nhất';
    $('lblPickerHint').textContent = isNative
      ? 'Bộ đọc phần cứng Android (hỗ trợ cả HEVC 10-bit, Dolby Vision HDR, 4K60)'
      : 'Hỗ trợ MP4, MOV, ảnh · Tự nạp .srt / .cube nếu chọn kèm';
  }

  /* ---- Binary MP4 Header Parser + WebView-safe Probe (for PWA / iOS / Web) ---- */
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
          if (/^(avc1|avc3|hvc1|hev1|dvh1|dvhe|vp09|av01|mp4v)$/i.test(cTag)) info.codec = cTag.toLowerCase();
        } else if (['trak', 'mdia', 'minf', 'stbl', 'moov'].includes(type)) {
          scanMoov(dv, body, boxEnd);
        }
        p = boxEnd;
      }
    };
    try {
      const slices = [file.slice(0, Math.min(file.size, 524288))];
      if (file.size > 524288) slices.push(file.slice(Math.max(0, file.size - 786432), file.size));
      for (const sl of slices) {
        const buf = await sl.arrayBuffer();
        const u8 = new Uint8Array(buf), dv = new DataView(buf);
        for (let i = 4; i + 4 < u8.length; i++) {
          if (u8[i] === 0x6d && u8[i + 1] === 0x6f && u8[i + 2] === 0x6f && u8[i + 3] === 0x76) {
            const bs = i - 4, sz = dv.getUint32(bs, false);
            if (sz >= 32 && bs + sz <= u8.length) {
              scanMoov(dv, bs + 8, bs + sz);
              if (info.duration > 0) return info;
            }
          }
        }
      }
    } catch (_) {}
    return info;
  }

  async function probeWebMedia(file, objectUrl, kind) {
    if (kind === 'image') {
      return await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ duration: 4.0, width: img.naturalWidth || 1080, height: img.naturalHeight || 1920, thumbUrl: objectUrl, imgEl: img, playable: true, codec: 'IMG' });
        img.onerror = () => resolve({ duration: 4.0, width: 1080, height: 1920, thumbUrl: '', imgEl: null, playable: false, codec: 'IMG' });
        img.src = objectUrl;
      });
    }
    const hdr = await parseMp4HeaderFast(file);
    const res = await new Promise((resolve) => {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
      v.preload = 'auto';
      v.style.cssText = 'position:fixed;left:0;top:0;width:120px;height:68px;opacity:0.003;z-index:-1;pointer-events:none;';
      document.body.appendChild(v);
      let done = false, sought = false, bestThumb = '';
      const fin = (thumb, ok) => {
        if (done) return; done = true;
        clearTimeout(hardTm); clearTimeout(seekTm);
        const dur = (Number.isFinite(v.duration) && v.duration > 0) ? Number(v.duration.toFixed(2)) : (hdr.duration > 0 ? hdr.duration : 5.0);
        const w = v.videoWidth || hdr.width || 1080, h = v.videoHeight || hdr.height || 1920;
        const playable = ok && (v.videoWidth > 0 || Boolean(thumb));
        try { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); } catch (_) {}
        resolve({ duration: dur, width: w, height: h, thumbUrl: thumb || bestThumb, imgEl: null, playable, codec: hdr.codec ? hdr.codec.toUpperCase() : '' });
      };
      const snap = () => {
        try {
          if (!v.videoWidth || !v.videoHeight) return '';
          const c = document.createElement('canvas'); c.width = 240; c.height = 135;
          const ctx = c.getContext('2d');
          const sc = Math.max(c.width / v.videoWidth, c.height / v.videoHeight);
          ctx.drawImage(v, (c.width - v.videoWidth * sc) / 2, (c.height - v.videoHeight * sc) / 2, v.videoWidth * sc, v.videoHeight * sc);
          return c.toDataURL('image/jpeg', 0.74);
        } catch (_) { return ''; }
      };
      let seekTm = null;
      const doSeek = () => {
        if (done || sought) return; sought = true;
        const t0 = snap(); if (t0) bestThumb = t0;
        const d = (Number.isFinite(v.duration) && v.duration > 0) ? v.duration : (hdr.duration || 2);
        const target = Math.min(0.8, Math.max(0.15, d * 0.12));
        seekTm = setTimeout(() => fin(snap() || bestThumb, Boolean(v.videoWidth > 0 || bestThumb)), 2600);
        try { v.currentTime = target; } catch (_) { fin(snap() || bestThumb, Boolean(v.videoWidth > 0)); }
      };
      v.onloadedmetadata = doSeek;
      v.onloadeddata = () => { if (!sought) doSeek(); else { const t = snap(); if (t) bestThumb = t; } };
      v.onseeked = () => requestAnimationFrame(() => fin(snap() || bestThumb, Boolean(v.videoWidth > 0 || bestThumb)));
      v.onerror = () => fin('', false);
      const hardTm = setTimeout(() => fin(snap() || bestThumb, Boolean(v.videoWidth > 0 || bestThumb)), 8500);
      v.src = objectUrl; v.load();
    });
    await new Promise((r) => setTimeout(r, 90));
    return res;
  }

  /* ---- Pick Media (Hardware Android Picker when on APK, Browser Picker on Web/iOS) ---- */
  async function handleAddMediaClick() {
    if (EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3()) {
      try {
        showBuildProgress('Đang mở thư viện video trên máy...', 15);
        const res = await EditorLo.NativeBridge.pickNativeMedia();
        hideBuildProgress();
        if (!res || res.canceled || !Array.isArray(res.files) || !res.files.length) return;
        for (const f of res.files) {
          const webUrl = EditorLo.NativeBridge.convertNativePathToWebUrl(f.nativePath);
          let imgEl = null;
          let thumb = f.thumbDataUrl || '';
          if (f.type === 'image') {
            thumb = webUrl;
            imgEl = await new Promise((resolve) => {
              const im = new Image(); im.onload = () => resolve(im); im.onerror = () => resolve(null); im.src = webUrl;
            });
          }
          state.media.push({
            id: EditorLo.CapCutEngine.uuid(),
            name: f.name,
            type: f.type,
            duration: Number(f.duration) || 4.0,
            width: Number(f.width) || 1080,
            height: Number(f.height) || 1920,
            nativePath: f.nativePath,
            objectUrl: webUrl,
            fileObj: null,
            thumbUrl: thumb,
            imgEl,
            playable: true,
            codec: f.codec || 'HW',
            pinned: false,
            excluded: false
          });
        }
        renderMediaStrip();
        toast(`Đã nạp ${res.files.length} clip bằng lõi phần cứng Android!`);
        return;
      } catch (err) {
        hideBuildProgress();
        toast('Chuyển sang trình chọn tệp chuẩn...');
      }
    }
    $('fileInputWeb').click();
  }

  async function handleWebFileInput(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && f.name && !f.name.startsWith('.'));
    if (!files.length) return;
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    let added = 0;
    showBuildProgress(`Đang đọc ${files.length} tệp...`, 10);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (['srt', 'txt'].includes(ext)) {
        try {
          state.scriptText = await f.text();
          $('inputScript').value = state.scriptText;
          state.noScriptMode = false;
          syncControlsFromState();
          toast(`Đã nạp kịch bản ${f.name}`);
        } catch (_) {}
        continue;
      }
      if (ext === 'cube') {
        try {
          state.colorGrade.customLut = EditorLo.ColorLutEngine.parseCubeFile(await f.text(), f.name);
          toast(`Đã nạp LUT ${f.name}`);
        } catch (_) {}
        continue;
      }
      const isImg = f.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(ext);
      const isVid = f.type.startsWith('video/') || ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'mts'].includes(ext);
      if (!isImg && !isVid) continue;

      showBuildProgress(`Đang đọc (${i + 1}/${files.length}): ${f.name}...`, Math.round(((i + 1) / files.length) * 90));
      const objectUrl = URL.createObjectURL(f);
      const meta = await probeWebMedia(f, objectUrl, isImg ? 'image' : 'video');
      state.media.push({
        id: EditorLo.CapCutEngine.uuid(),
        name: f.name,
        type: isImg ? 'image' : 'video',
        duration: meta.duration,
        width: meta.width,
        height: meta.height,
        nativePath: '',
        objectUrl,
        fileObj: f,
        thumbUrl: meta.thumbUrl,
        imgEl: meta.imgEl,
        playable: meta.playable,
        codec: meta.codec || '',
        pinned: false,
        excluded: false
      });
      added++;
    }
    hideBuildProgress();
    renderMediaStrip();
    const bad = state.media.filter((m) => m.playable === false).length;
    toast(bad ? `Đã nạp ${added} clip (⚠ ${bad} file HEVC/codec WebView không đọc được)` : `Đã nạp ${added} clip!`);
  }

  function renderMediaStrip() {
    const strip = $('mediaStrip');
    const dz = $('dropZone');
    $('lblMediaCount').textContent = `(${state.media.length})`;
    $('btnClearMedia').style.display = state.media.length ? 'inline-flex' : 'none';
    if (!state.media.length) {
      strip.style.display = 'none';
      dz.style.display = 'flex';
      strip.innerHTML = '';
      return;
    }
    dz.style.display = 'none';
    strip.style.display = 'flex';
    strip.innerHTML = state.media.map((m) => `
      <div class="media-chip ${m.pinned ? 'pinned' : ''} ${m.playable === false ? 'bad' : ''}" data-mid="${m.id}">
        <img src="${m.thumbUrl || './icons/icon-192.png'}" alt="" />
        ${m.playable === false ? `<span class="tag-l warn">⚠ ${escapeHtml(m.codec || 'Lỗi')}</span>` : (m.pinned ? '<span class="tag-l">★ Ghim</span>' : '')}
        <span class="dur">${m.type === 'image' ? 'ẢNH' : fmtTime(m.duration)}</span>
        <div class="nm">${escapeHtml(m.name)}</div>
      </div>`).join('');

    strip.querySelectorAll('.media-chip').forEach((el) => {
      el.addEventListener('click', () => {
        const m = state.media.find((x) => x.id === el.dataset.mid);
        if (!m) return;
        if (m.playable === false) {
          state.media = state.media.filter((x) => x.id !== m.id);
          renderMediaStrip();
          toast(`Đã gỡ file lỗi codec: ${m.name}`);
          return;
        }
        m.pinned = !m.pinned;
        renderMediaStrip();
        toast(m.pinned ? `★ Đã ghim ưu tiên: ${m.name}` : `Bỏ ghim: ${m.name}`);
      });
    });
  }

  function showBuildProgress(text, pct) {
    $('buildProgWrap').classList.add('show');
    $('buildProgText').textContent = text;
    $('buildProgFill').style.width = `${Math.max(4, Math.min(100, pct))}%`;
  }
  function hideBuildProgress() {
    $('buildProgWrap').classList.remove('show');
  }

  /* ---- Undo Stack ---- */
  function pushUndo(label) {
    if (!state.scenes.length || !EditorLo.AIAgent) return;
    state.undoStack = state.undoStack.slice(-7);
    state.undoStack.push({ label: label || 'Trước khi sửa', scenes: EditorLo.AIAgent.cloneScenes(state.scenes) });
    $('btnUndoEdit').style.display = 'inline-flex';
  }

  /* ---- MAIN AUTO-EDIT PIPELINE (AI Agent 4-Step or Smart Offline) ---- */
  async function runAutoEdit() {
    const valid = state.media.filter((m) => m.playable !== false && !m.excluded);
    if (!valid.length) { toast('Hãy chọn ít nhất 1 video hoặc ảnh trước!'); return; }
    stopPlayback();
    pushUndo('Trước khi dựng lại');
    $('btnRunAutoEdit').disabled = true;

    try {
      // Step 1: Adaptive VAD + B-Roll Scan
      showBuildProgress('1/4 · Phân tích giọng nói & lọc đoạn rung/mờ...', 18);
      const speechMap = {};
      for (const m of valid) {
        speechMap[m.id] = (state.autoCutSilence && m.type === 'video')
          ? await EditorLo.AudioEngine.analyzeMediaAudio(m)
          : { keepRanges: [{ start: 0, end: m.duration || 4 }], silenceRanges: [], peaks: [], totalSec: m.duration || 4, savedSec: 0, hasSpeech: false };
      }
      state.speechMap = speechMap;

      if (EditorLo.BRollAnalyzer) {
        await EditorLo.BRollAnalyzer.analyzeAllClips(valid, (i, tot, nm) => {
          showBuildProgress(`1/4 · Quét độ mượt B-Roll (${i}/${tot}): ${nm}`, 20 + Math.round((i / tot) * 20));
        });
      }

      // Step 2: Gemini AI Director (if API Key set) OR Smart Offline Builder
      const useGemini = state.geminiApiKey.trim().length > 10;
      let builtByAi = false;
      if (useGemini && EditorLo.DirectorEngine) {
        try {
          showBuildProgress(`2/4 · Tạo Contact Sheet & gọi ${state.geminiModel}...`, 48);
          let sheetUrl = '';
          const nativeClips = valid.filter((m) => m.nativePath && m.type === 'video');
          if (EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3() && nativeClips.length) {
            sheetUrl = await EditorLo.NativeBridge.buildNativeContactSheet(nativeClips);
          }
          if (!sheetUrl) {
            sheetUrl = await EditorLo.DirectorEngine.generateContactSheetDataUrl(valid);
          }
          const rawJson = await EditorLo.DirectorEngine.callGeminiDirectorApi(
            state, state.geminiApiKey.trim(), state.geminiModel, sheetUrl,
            (mName, sec) => showBuildProgress(`2/4 · ${mName} đang dựng kịch bản... (${sec}s)`, 62)
          );
          showBuildProgress('3/4 · Phối B-Roll & Dọn gọn Timeline...', 82);
          applyJsonPlan(rawJson);
          builtByAi = true;
        } catch (err) {
          toast(`Gemini API lỗi (${err.message.slice(0, 60)}) — chuyển dựng Offline.`);
        }
      }

      if (!builtByAi) {
        showBuildProgress('2/4 · Dựng tự động (tách thoại & chọn đoạn mượt)...', 65);
        const parsed = state.noScriptMode
          ? { mode: 'empty', items: [], fillersRemoved: 0 }
          : EditorLo.DirectorEngine.parseScript(state.scriptText, { removeFillers: state.removeFillers });
        state.scenes = EditorLo.DirectorEngine.buildAutoTimeline(state, speechMap, parsed);
      }

      // Step 3: Tidy Up + Sync
      showBuildProgress('3/4 · Dọn gọn cảnh trùng & hoàn thiện...', 90);
      if (EditorLo.SmartWorkflow && state.scenes.length) {
        const td = EditorLo.SmartWorkflow.tidyMobileScenes(state);
        if (td.ok && td.scenes.length) state.scenes = td.scenes;
      }
      state._lastAiScenes = state.scenes.map((s) => ({ ...s }));
      state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
      state.playhead = 0;

      renderSceneList();
      showBuildProgress('4/4 · Hoàn tất! Đang mở Xem & Sửa...', 100);
      setTimeout(() => {
        hideBuildProgress();
        switchView('edit');
        const saved = Object.values(speechMap).reduce((a, b) => a + (b.savedSec || 0), 0);
        toast(`Xong ${state.scenes.length} cảnh${saved > 0.2 ? ` · cắt ${saved.toFixed(1)}s im lặng` : ''}!`);
      }, 280);
    } finally {
      $('btnRunAutoEdit').disabled = false;
    }
  }

  function applyJsonPlan(rawText) {
    const res = EditorLo.DirectorEngine.parseDirectorPlanJson(rawText, state.media);
    if (res.projectName) state.projectName = res.projectName;
    if (res.aspect && ['9:16', '16:9', '1:1'].includes(res.aspect)) state.aspect = res.aspect;
    if (res.themePack && EditorLo.ThemePacks.THEME_PACKS.some((p) => p.id === res.themePack)) state.themePackId = res.themePack;
    state.scenes = res.scenes;
    state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
    state.playhead = 0;
    syncControlsFromState();
    renderSceneList();
    if (res.agentSummary) {
      state.chatLog.push({ role: 'ai', text: res.agentSummary });
      renderChatLog();
    }
    return res;
  }

  /* ---- Preview Canvas & Playback ---- */
  function syncCanvasAspect() {
    const c = $('previewCanvas');
    if (!c) return;
    if (state.aspect === '9:16') { c.width = 540; c.height = 960; }
    else if (state.aspect === '1:1') { c.width = 640; c.height = 640; }
    else { c.width = 960; c.height = 540; }
  }

  function getActiveSceneAt(t) {
    return state.scenes.find((sc) => t >= sc.start && t < sc.start + sc.duration) || state.scenes[state.scenes.length - 1] || null;
  }

  function drawSubtitleOverlay(ctx, cw, ch, sc, currentT) {
    if (!sc || !sc.subtitle || !sc.subtitle.trim() || state.captionMode === 'none') return;
    const isPort = cw < ch;
    const isBig = ['hook_title', 'chapter_title', 'price_highlight'].includes(sc.textRole);
    let txt = sc.subtitle.trim();
    if (state.captionMode === '2word_upper' && !isBig && EditorLo.DirectorEngine) {
      const chunks = EditorLo.DirectorEngine.chunkCaption2Words(txt, sc.start, sc.duration);
      const hit = chunks.find((ck) => currentT >= ck.start && currentT < ck.end) || chunks[0];
      if (hit) txt = hit.text;
    }
    const fontSize = Math.round(isPort ? (isBig ? cw * 0.068 : cw * 0.052) : (isBig ? ch * 0.082 : ch * 0.062));
    ctx.save();
    ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const maxW = cw * 0.84;
    const words = txt.split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? cur + ' ' + w : w;
      if (ctx.measureText(test).width <= maxW) cur = test;
      else { if (cur) lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    const capped = lines.slice(0, 3);
    const lh = fontSize * 1.28;
    const bh = capped.length * lh;
    const mw = capped.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);
    const cy = isBig ? (isPort ? ch * 0.24 : ch * 0.22) : (isPort ? ch * 0.67 : ch * 0.84);

    const padX = fontSize * 0.55, padY = fontSize * 0.30;
    const rx = (cw - mw) / 2 - padX, ry = cy - bh / 2 - padY, rw = mw + padX * 2, rh = bh + padY * 2;
    ctx.fillStyle = 'rgba(9, 11, 16, 0.76)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(rx, ry, rw, rh, fontSize * 0.32);
    else ctx.rect(rx, ry, rw, rh);
    ctx.fill();

    ctx.lineWidth = Math.max(3, fontSize * 0.11);
    ctx.strokeStyle = '#000000';
    ctx.fillStyle = isBig ? '#fde047' : '#ffffff';
    capped.forEach((ln, idx) => {
      const y = (cy - bh / 2) + (idx + 0.5) * lh;
      ctx.strokeText(ln, cw / 2, y);
      ctx.fillText(ln, cw / 2, y);
    });
    ctx.restore();
  }

  function renderSceneToCanvas(targetCanvas, srcEl, sc, currentT, includeSubtitles = true) {
    const ctx = targetCanvas.getContext('2d');
    const zoom = sc ? (sc.zoom || 1.0) : 1.0;
    EditorLo.ColorLutEngine.renderGradedFrame(targetCanvas, srcEl, state.colorGrade, state.bypassColor, zoom, 'cover');
    if (includeSubtitles && sc) drawSubtitleOverlay(ctx, targetCanvas.width, targetCanvas.height, sc, currentT);
  }

  function drawCurrentFrame() {
    const canvas = $('previewCanvas'), ctx = canvas.getContext('2d'), vid = $('hiddenVideo');
    const sc = getActiveSceneAt(state.playhead);
    const media = sc ? (state.media.find((m) => m.id === sc.mediaId) || state.media[0]) : state.media[0];
    if (!media) {
      ctx.fillStyle = '#07080b'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#64748b'; ctx.font = '600 16px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Chưa có video — vào tab Dựng để bắt đầu', canvas.width / 2, canvas.height / 2);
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
    if (state.safeZone916 && state.aspect === '9:16') {
      ctx.save();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
      ctx.setLineDash([6, 6]);
      ctx.strokeRect(canvas.width * 0.06, canvas.height * 0.12, canvas.width * 0.88, canvas.height * 0.62);
      ctx.restore();
    }
  }

  function syncVideoSourceAndDraw(forceSeek = false) {
    const vid = $('hiddenVideo'), sc = getActiveSceneAt(state.playhead);
    const media = sc ? (state.media.find((m) => m.id === sc.mediaId) || state.media[0]) : state.media[0];
    const total = getTotalDuration();
    $('timeReadout').textContent = `${fmtTime(state.playhead)} / ${fmtTime(total)}`;
    $('rngScrub').value = total > 0 ? Math.round((state.playhead / total) * 1000) : 0;
    if (!media || media.type === 'image') { if (!vid.paused) vid.pause(); drawCurrentFrame(); return; }
    const desired = sc ? Math.max(0, Math.min((media.duration || 10) - 0.06, sc.sourceStart + (state.playhead - sc.start))) : Math.max(0, Math.min((media.duration || 10) - 0.06, state.playhead));
    if (state.loadedVideoUrl !== media.objectUrl) {
      state.loadedVideoUrl = media.objectUrl;
      vid.muted = state.mutedPreview;
      vid.onloadeddata = () => {
        try { vid.currentTime = desired; } catch (_) {}
        if (state.isPlaying) vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); });
        drawCurrentFrame();
      };
      vid.src = media.objectUrl; vid.load();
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
    state.playhead += Math.min(0.1, (ts - state.lastTs) / 1000);
    state.lastTs = ts;
    if (state.playhead >= getTotalDuration()) {
      state.playhead = 0; stopPlayback(); syncVideoSourceAndDraw(true); return;
    }
    syncVideoSourceAndDraw(false);
    state.rafId = requestAnimationFrame(tickPlay);
  }

  function startPlayback() {
    if (!state.media.length) return toast('Chọn video ở tab Dựng trước.');
    state.isPlaying = true; state.lastTs = 0;
    $('btnPlayPause').textContent = '⏸ Dừng';
    const vid = $('hiddenVideo'); vid.muted = state.mutedPreview;
    if (vid.src) vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); });
    state.rafId = requestAnimationFrame(tickPlay);
  }

  function stopPlayback() {
    state.isPlaying = false;
    $('btnPlayPause').textContent = '▶ Phát';
    if (state.rafId) cancelAnimationFrame(state.rafId);
    const vid = $('hiddenVideo'); if (vid && !vid.paused) vid.pause();
  }

  /* ---- Storyboard Scene List & Quick Scene Inspector ---- */
  function renderSceneList() {
    const box = $('sceneList');
    const total = getTotalDuration();
    $('lblSceneStats').textContent = `(${state.scenes.length} cảnh · ${total.toFixed(1)}s)`;
    if (!state.scenes.length) {
      box.innerHTML = '<div class="sub-text">Chưa có cảnh nào — sang tab Dựng để bắt đầu.</div>';
      return;
    }
    const mMap = new Map(state.media.map((m) => [m.id, m]));
    box.innerHTML = state.scenes.map((sc, i) => {
      const m = mMap.get(sc.mediaId);
      const isB = sc.track === 'b_roll';
      return `
        <div class="scene-row ${sc.id === state.selectedSceneId ? 'active' : ''}" data-sid="${sc.id}">
          <span class="scene-badge ${isB ? 'broll' : ''}">#${i + 1} ${isB ? 'B' : 'A'}</span>
          <div class="scene-main">
            <div class="scene-sub">${escapeHtml(sc.subtitle || (m ? m.name : 'Cảnh ' + (i + 1)))}</div>
            <div class="scene-meta">${escapeHtml(m ? m.name : '')} · ${fmtTime(sc.start)} (${Number(sc.duration).toFixed(1)}s)${sc.sfx && sc.sfx !== 'none' ? ' · SFX:' + escapeHtml(sc.sfx) : ''}</div>
          </div>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--muted);"><polyline points="9 18 15 12 9 6"/></svg>
        </div>`;
    }).join('');

    box.querySelectorAll('.scene-row').forEach((row) => {
      row.addEventListener('click', () => {
        const sc = state.scenes.find((x) => x.id === row.dataset.sid);
        if (!sc) return;
        state.selectedSceneId = sc.id;
        state.editingSceneId = sc.id;
        state.playhead = sc.start;
        syncVideoSourceAndDraw(true);
        renderSceneList();
        const idx = state.scenes.indexOf(sc) + 1;
        $('lblEditSceneTitle').textContent = `Chỉnh sửa Cảnh #${idx}`;
        $('inpScSub').value = sc.subtitle || '';
        $('inpScDur').value = Number(sc.duration || 2).toFixed(1);
        $('inpScSrc').value = Number(sc.sourceStart || 0).toFixed(1);
        $('selScSfx').value = sc.sfx || 'none';
        $('selScTrans').value = sc.transition || 'none';
        openSheet('sheetScene');
      });
    });
  }

  /* ---- AI Agent Chat (Direct Timeline Edit + Voice Mic) ---- */
  function renderChatLog() {
    const box = $('chatLog');
    if (!box) return;
    box.innerHTML = state.chatLog.slice(-6).map((c) => `<div class="chat-msg ${c.role === 'user' ? 'user' : ''}">${escapeHtml(c.text)}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  async function sendChatCommand(rawIn) {
    const txt = String(rawIn || $('inputChat').value || '').trim();
    if (!txt) return;
    $('inputChat').value = '';
    state.chatLog.push({ role: 'user', text: txt });
    renderChatLog();

    if (state.geminiApiKey.trim().length > 10 && state.scenes.length && EditorLo.AIAgent) {
      state.chatLog.push({ role: 'ai', text: 'AI Agent đang sửa trực tiếp timeline...' });
      renderChatLog();
      try {
        pushUndo('Trước lệnh: ' + txt.slice(0, 20));
        const res = await EditorLo.AIAgent.callGeminiAgentEdit(state, txt);
        state.scenes = res.planRes.scenes;
        state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
        state.playhead = 0;
        renderSceneList(); syncVideoSourceAndDraw(true);
        state.chatLog[state.chatLog.length - 1] = { role: 'ai', text: res.reply };
        renderChatLog();
        toast('AI Agent đã sửa xong Timeline!');
        return;
      } catch (err) {
        state.chatLog[state.chatLog.length - 1] = { role: 'ai', text: `Gemini lỗi (${err.message.slice(0, 40)}) — dùng Agent cục bộ...` };
        renderChatLog();
      }
    }

    if (EditorLo.AIAgent) {
      const loc = EditorLo.AIAgent.runLocalAgentEdit(state, txt);
      if (loc.mutatedTimeline) {
        pushUndo('Trước lệnh: ' + txt.slice(0, 20));
        state.scenes = loc.scenes;
        state.playhead = 0;
        renderSceneList(); syncVideoSourceAndDraw(true);
      } else if (loc.needsRebuild && state.media.length) {
        Object.assign(state, loc.patch || {});
        syncControlsFromState();
        await runAutoEdit();
      }
      state.chatLog.push({ role: 'ai', text: loc.reply });
      renderChatLog();
    }
  }

  /* ---- HERO EXPORT: ANDROID MEDIA3 HARDWARE 1080P MP4 (with Seamless Web 1080p Fallback!) ---- */
  async function exportVideoOutput() {
    if (state.isExporting) return;
    if (!state.scenes.length) {
      if (!state.media.length) return toast('Chọn video ở tab Dựng trước!');
      await runAutoEdit();
    }
    if (!state.scenes.length) return;
    stopPlayback();
    switchView('edit');

    state.isExporting = true;
    state.exportAbortRef = { canceled: false };
    $('btnExportMain').disabled = true;
    $('btnTopExport').disabled = true;
    $('exportProgWrap').classList.add('show');
    $('exportProgFill').style.width = '5%';
    $('exportProgText').textContent = 'Đang chuẩn bị xuất video 1080p...';

    const mMap = new Map(state.media.map((m) => [m.id, m]));
    const is1080 = state.exportQuality !== '720p';
    const outW = state.aspect === '9:16' ? (is1080 ? 1080 : 720) : (state.aspect === '1:1' ? (is1080 ? 1080 : 720) : (is1080 ? 1920 : 1280));
    const outH = state.aspect === '9:16' ? (is1080 ? 1920 : 1280) : (state.aspect === '1:1' ? (is1080 ? 1080 : 720) : (is1080 ? 1080 : 720));

    try {
      // PATH 1 (ANDROID APK): REAL HARDWARE ANDROIDX MEDIA3 TRANSFORMER (1080p H.264 + HDR->SDR + Gallery Save!)
      const allHaveNativePath = state.scenes.every((sc) => {
        const m = mMap.get(sc.mediaId);
        return Boolean(m && m.nativePath);
      });

      if (EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3() && allHaveNativePath) {
        $('exportProgText').textContent = `🚀 Đang xuất phần cứng Media3 (${outW}×${outH} H.264)...`;
        try {
          const payload = {
            projectName: state.projectName || 'EditorLo_Mobile',
            width: outW,
            height: outH,
            burnSubtitles: Boolean(state.burnSubMobile && state.captionMode !== 'none'),
            scenes: state.scenes.map((sc) => {
              const m = mMap.get(sc.mediaId);
              return {
                nativePath: m.nativePath,
                type: m.type,
                sourceStart: Number(sc.sourceStart) || 0,
                duration: Number(sc.duration) || 2.0,
                mediaDuration: Number(m.duration) || 10.0,
                mute: Boolean(sc.mute),
                subtitle: sc.subtitle || '',
                textRole: sc.textRole || 'emphasis_caption'
              };
            })
          };

          const res = await EditorLo.NativeBridge.exportNativeMedia3(payload, (pct) => {
            $('exportProgFill').style.width = `${Math.max(5, Math.min(99, pct))}%`;
            $('exportProgText').textContent = `🚀 Media3 Hardware đang xuất... ${pct}%`;
          });

          if (res && res.ok) {
            $('exportProgFill').style.width = '100%';
            $('exportProgText').textContent = `Hoàn tất! Đã lưu vào Thư viện (Movies/EditorLo/${res.fileName})`;
            toast(`Đã xuất 1080p MP4 vào Thư viện! Chọn CapCut để mở ngay.`);
            if (res.galleryUri) {
              await EditorLo.NativeBridge.shareNativeVideoUri(res.galleryUri, 'Mở video trong CapCut');
            }
            return;
          }
        } catch (nativeErr) {
          toast(`Media3 gặp lỗi (${String(nativeErr.message || nativeErr).slice(0, 50)}) — tự chuyển sang bộ xuất Web...`);
        }
      }

      // PATH 2 (PWA / iOS / Web Fallback): Full-HD Zero-Flicker MobileExporter
      const rendered = await EditorLo.MobileExporter.renderVideoOnDevice(
        state,
        (canvas, srcEl, sc, tSec, burn) => renderSceneToCanvas(canvas, srcEl, sc, tSec, burn),
        {
          quality: state.exportQuality || '1080p',
          burnSubtitles: state.burnSubMobile && state.captionMode !== 'none',
          abortRef: state.exportAbortRef,
          onProgress: (pct, cur, tot) => {
            $('exportProgFill').style.width = `${pct}%`;
            $('exportProgText').textContent = `Đang xuất cảnh ${cur}/${tot}... ${pct}%`;
          }
        }
      );

      const safe = (state.projectName || 'EditorLo_Mobile').replace(/[<>:"/\\|?*]+/g, '_');
      const fileName = `${safe}_${state.exportQuality}.${rendered.ext}`;
      $('exportProgText').textContent = 'Đang mở bảng Chia sẻ → Chọn CapCut...';
      const sh = await EditorLo.NativeBridge.saveOrShareBlob(fileName, rendered.blob, 'Editor Lỏ Video', 'Chọn CapCut để mở chỉnh tiếp!');
      if (sh && sh.ok) toast(`Đã xuất ${fileName}!`);
    } catch (err) {
      toast(err.message || 'Xuất video gặp lỗi.');
    } finally {
      state.isExporting = false;
      state.exportAbortRef = null;
      $('btnExportMain').disabled = false;
      $('btnTopExport').disabled = false;
      setTimeout(() => $('exportProgWrap').classList.remove('show'), 1400);
    }
  }

  /* ---- Color & LUT Sheet ---- */
  function renderLutPresetPills() {
    const box = $('lutPresetPills');
    if (!box || !EditorLo.ColorLutEngine) return;
    box.innerHTML = EditorLo.ColorLutEngine.LUT_PRESETS.map((p) =>
      `<button class="pill ${state.colorGrade.presetId === p.id ? 'active' : ''}" data-lut="${p.id}">${escapeHtml(p.name)}</button>`
    ).join('');
    box.querySelectorAll('.pill').forEach((b) => b.addEventListener('click', () => {
      state.colorGrade.presetId = b.dataset.lut;
      renderLutPresetPills();
      drawCurrentFrame();
    }));
  }

  /* ---- Tool Sheet Launcher (Tab 3) ---- */
  const TOOL_TITLES = {
    voice: 'Lọc giọng & Cân lệch Mic (-14 LUFS)',
    beatsync: 'Beat-Sync — Cắt clip khớp nhịp nhạc',
    sfx: 'Kho SFX cá nhân & Canh đỉnh Peak',
    youtube: 'Gói đăng YouTube (Chapters & SEO)',
    highlight: 'Tách Highlight dọc 9:16',
    json: 'Dán JSON / Lệnh AI ngoài'
  };

  function openToolSheet(toolKey) {
    $('toolSheetTitle').textContent = TOOL_TITLES[toolKey] || 'Công cụ';
    document.querySelectorAll('.tool-body').forEach((el) => { el.style.display = el.id === 'tb-' + toolKey ? 'flex' : 'none'; });
    openSheet('sheetTool');
  }

  /* ---- PWA Auto-Updater ---- */
  async function checkPwaUpdate(manual = false) {
    if (!/^https?:$/i.test(location.protocol)) {
      if (manual) toast('Đang chạy bản ngoại tuyến / App — cập nhật qua GitHub Pages hoặc APK mới.');
      return;
    }
    try {
      if (_swReg && typeof _swReg.update === 'function') await _swReg.update().catch(() => {});
      const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const meta = await r.json();
      const build = String(meta.build || meta.version || '');
      const saved = localStorage.getItem(PWA_BUILD_KEY) || '';
      if (!saved) { localStorage.setItem(PWA_BUILD_KEY, build); if (manual) toast(`Đang ở bản mới nhất v${PWA_APP_VERSION}!`); return; }
      if ((meta.version && meta.version !== PWA_APP_VERSION) || (build && build !== saved)) {
        $('pwaUpdateMsg').textContent = `Có bản mới v${meta.version || PWA_APP_VERSION}!`;
        $('pwaUpdateBar').style.display = 'flex';
      } else if (manual) {
        toast(`Đang dùng bản mới nhất v${PWA_APP_VERSION}!`);
      }
    } catch (_) { if (manual) toast('Không kiểm tra được bản cập nhật.'); }
  }

  async function applyPwaReload() {
    try {
      const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) { const m = await r.json(); localStorage.setItem(PWA_BUILD_KEY, String(m.build || m.version || '')); }
      if ('caches' in window) { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); }
      if (_swReg && typeof _swReg.unregister === 'function') await _swReg.unregister().catch(() => {});
    } catch (_) {}
    location.reload();
  }

  /* ---- Bootstrap & Event Wiring ---- */
  async function bootstrap() {
    loadPrefs();
    applyTheme(state.theme);
    if (EditorLo.NativeBridge) await EditorLo.NativeBridge.init();
    updateEngineBadges();
    syncControlsFromState();
    renderLutPresetPills();
    syncCanvasAspect();
    drawCurrentFrame();

    if ('serviceWorker' in navigator && /^https?:$/i.test(location.protocol)) {
      navigator.serviceWorker.getRegistration().then((reg) => { _swReg = reg || null; }).catch(() => {});
      setTimeout(() => checkPwaUpdate(false), 1800);
    }

    // Bottom 3-tab Nav
    document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));

    // Close sheets on backdrop click or close button
    document.querySelectorAll('.sheet-bg').forEach((bg) => bg.addEventListener('click', (e) => { if (e.target === bg) closeAllSheets(); }));
    document.querySelectorAll('[data-close-sheet]').forEach((b) => b.addEventListener('click', closeAllSheets));

    // Topbar
    $('btnOpenSettings').addEventListener('click', () => openSheet('sheetSettings'));
    $('btnTopExport').addEventListener('click', exportVideoOutput);
    $('btnPwaReload').addEventListener('click', applyPwaReload);

    // Tab 1: Create
    $('btnAddMedia').addEventListener('click', handleAddMediaClick);
    $('dropZone').addEventListener('click', handleAddMediaClick);
    $('fileInputWeb').addEventListener('change', (e) => { handleWebFileInput(e.target.files); e.target.value = ''; });
    $('btnClearMedia').addEventListener('click', () => {
      stopPlayback();
      state.media.forEach((m) => { if (m.fileObj && m.objectUrl) try { URL.revokeObjectURL(m.objectUrl); } catch (_) {} });
      state.media = []; state.scenes = []; state.speechMap = {}; state.playhead = 0;
      renderMediaStrip(); renderSceneList(); drawCurrentFrame();
      toast('Đã xóa danh sách clip.');
    });

    document.querySelectorAll('#aspectPills .pill').forEach((b) => b.addEventListener('click', () => {
      state.aspect = b.dataset.aspect; syncControlsFromState(); syncCanvasAspect(); drawCurrentFrame(); savePrefs();
    }));
    document.querySelectorAll('#stylePills .pill').forEach((b) => b.addEventListener('click', () => {
      state.themePackId = b.dataset.pack; syncControlsFromState(); savePrefs();
    }));
    document.querySelectorAll('#scriptSwitch .seg-opt').forEach((b) => b.addEventListener('click', () => {
      state.noScriptMode = b.dataset.smode === 'no_script'; syncControlsFromState(); savePrefs();
    }));

    $('inputScript').addEventListener('input', (e) => { state.scriptText = e.target.value; });
    $('inputProjectName').addEventListener('change', (e) => { state.projectName = e.target.value.trim() || 'EditorLo_Mobile'; savePrefs(); });
    $('selectCaptionMode').addEventListener('change', (e) => { state.captionMode = e.target.value; savePrefs(); drawCurrentFrame(); });
    $('selectSfxMode').addEventListener('change', (e) => { state.sfxMode = e.target.value; state.enableSfx = state.sfxMode !== 'none'; savePrefs(); });
    $('chkAutoCutSilence').addEventListener('change', (e) => { state.autoCutSilence = e.target.checked; savePrefs(); });
    $('chkVoiceClean').addEventListener('change', (e) => { state.voiceClean = e.target.checked; savePrefs(); });
    $('chkEnableBgm').addEventListener('change', (e) => { state.enableBgm = e.target.checked; savePrefs(); });
    $('chkJudge2Pass').addEventListener('change', (e) => { state.judge2Pass = e.target.checked; savePrefs(); });
    $('btnLearnRef').addEventListener('click', async () => {
      const u = $('inputRefUrl').value.trim();
      if (!u || !EditorLo.RefVideoEngine) return toast('Hãy dán link YouTube tham khảo trước.');
      const res = await EditorLo.RefVideoEngine.learnFromYoutubeUrl(u, '');
      if (res && res.ok) { state.refBlueprint = res.blueprint; savePrefs(); toast('Đã học nhịp video tham khảo!'); }
      else toast((res && res.error) || 'Không đọc được video tham khảo.');
    });
    $('btnRunAutoEdit').addEventListener('click', runAutoEdit);

    // Tab 2: Preview, Edit & Export
    $('btnPlayPause').addEventListener('click', () => (state.isPlaying ? stopPlayback() : startPlayback()));
    $('btnMutePreview').addEventListener('click', () => {
      state.mutedPreview = !state.mutedPreview;
      $('hiddenVideo').muted = state.mutedPreview;
      $('btnMutePreview').textContent = state.mutedPreview ? '🔇' : '🔊';
    });
    $('rngScrub').addEventListener('input', (e) => {
      state.playhead = (Number(e.target.value) / 1000) * getTotalDuration();
      syncVideoSourceAndDraw(true);
    });
    $('btnOpenColorSheet').addEventListener('click', () => openSheet('sheetColor'));
    $('btnToggleSafeZone').addEventListener('click', () => { state.safeZone916 = !state.safeZone916; syncControlsFromState(); drawCurrentFrame(); savePrefs(); });
    $('btnTidyTimeline').addEventListener('click', () => {
      if (!EditorLo.SmartWorkflow) return;
      pushUndo('Trước khi dọn gọn');
      const r = EditorLo.SmartWorkflow.tidyMobileScenes(state);
      if (!r.ok) return toast(r.error);
      state.scenes = r.scenes; state.playhead = 0;
      renderSceneList(); syncVideoSourceAndDraw(true);
      toast(r.summary);
    });
    $('btnUndoEdit').addEventListener('click', () => {
      if (!state.undoStack.length) return;
      const snap = state.undoStack.pop();
      state.scenes = snap.scenes; state.playhead = 0;
      if (!state.undoStack.length) $('btnUndoEdit').style.display = 'none';
      renderSceneList(); syncVideoSourceAndDraw(true);
      toast(`Đã hoàn tác: ${snap.label}`);
    });

    $('selectExportQuality').addEventListener('change', (e) => {
      state.exportQuality = e.target.value;
      $('btnExportMain').textContent = `Xuất Video ${state.exportQuality} → Mở CapCut`;
      savePrefs();
    });
    $('chkBurnSub').addEventListener('change', (e) => { state.burnSubMobile = e.target.checked; savePrefs(); });
    $('btnExportMain').addEventListener('click', exportVideoOutput);
    $('btnCancelExport').addEventListener('click', () => {
      if (state.exportAbortRef) state.exportAbortRef.canceled = true;
      if (EditorLo.NativeBridge) EditorLo.NativeBridge.cancelNativeExport();
    });
    $('btnOpenCapCut').addEventListener('click', () => EditorLo.NativeBridge.openCapCutMobileApp());
    $('btnExportSrt').addEventListener('click', async () => {
      if (!state.scenes.length) return toast('Chưa có cảnh nào.');
      const srt = EditorLo.CapCutEngine.buildMasterSrt(state.scenes, state.captionMode);
      if (!srt.trim()) return toast('Timeline hiện chưa có chữ/phụ đề.');
      const safe = (state.projectName || 'EditorLo').replace(/[<>:"/\\|?*]+/g, '_');
      await EditorLo.NativeBridge.saveOrShareBlob(`${safe}.srt`, new Blob([srt], { type: 'text/plain' }), 'Phụ đề .SRT', '');
    });
    $('btnExportPcZip').addEventListener('click', async () => {
      if (!state.scenes.length) return toast('Hãy dựng video trước.');
      const pkg = EditorLo.CapCutEngine.buildExportZip({ ...state, coverJpegBytes: null });
      await EditorLo.NativeBridge.saveOrShareZip(pkg.zipFileName, pkg.zipBytes);
    });

    // AI Chat & Voice Mic
    $('btnSendChat').addEventListener('click', () => sendChatCommand());
    $('inputChat').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChatCommand(); });
    $('btnChatMic').addEventListener('click', () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { $('inputChat').focus(); return toast('Thiết bị không bật mic WebView — hãy gõ lệnh vào ô chat!'); }
      if (_voiceRec) { try { _voiceRec.stop(); } catch (_) {} _voiceRec = null; return; }
      const rec = new SR(); rec.lang = 'vi-VN'; rec.interimResults = false; _voiceRec = rec;
      toast('Đang nghe lệnh tiếng Việt...');
      rec.onresult = (ev) => { const s = ev.results?.[0]?.[0]?.transcript || ''; if (s) sendChatCommand(s); };
      rec.onend = () => { _voiceRec = null; };
      try { rec.start(); } catch (_) { _voiceRec = null; }
    });

    // Scene Editor Sheet
    $('btnSaveScene').addEventListener('click', () => {
      const sc = state.scenes.find((x) => x.id === state.editingSceneId);
      if (!sc) return closeAllSheets();
      pushUndo('Sửa cảnh thủ công');
      sc.subtitle = $('inpScSub').value.trim();
      sc.duration = Math.max(0.4, Number($('inpScDur').value) || sc.duration);
      sc.sourceStart = Math.max(0, Number($('inpScSrc').value) || 0);
      sc.sfx = $('selScSfx').value;
      sc.transition = $('selScTrans').value;
      state.scenes = EditorLo.AIAgent.repackTimeline(state.scenes);
      renderSceneList(); syncVideoSourceAndDraw(true); closeAllSheets();
      toast('Đã cập nhật cảnh!');
    });
    $('btnDeleteScene').addEventListener('click', () => {
      if (state.scenes.length <= 1) return toast('Không thể xóa cảnh cuối cùng.');
      pushUndo('Xóa cảnh');
      state.scenes = EditorLo.AIAgent.repackTimeline(state.scenes.filter((x) => x.id !== state.editingSceneId));
      state.playhead = 0;
      renderSceneList(); syncVideoSourceAndDraw(true); closeAllSheets();
      toast('Đã xóa cảnh!');
    });

    // Color & LUT Sheet
    const bindSlider = (id, key, valId, scale = 1) => {
      $(id).addEventListener('input', (e) => {
        const v = Number(e.target.value);
        state.colorGrade[key] = v / scale;
        $(valId).textContent = String(v);
        drawCurrentFrame();
      });
    };
    bindSlider('rngExp', 'exposure', 'valExp', 100);
    bindSlider('rngCon', 'contrast', 'valCon', 1);
    bindSlider('rngSat', 'saturation', 'valSat', 1);
    bindSlider('rngTmp', 'temperature', 'valTmp', 1);
    bindSlider('rngVig', 'vignette', 'valVig', 1);
    $('btnAutoGrade').addEventListener('click', () => {
      const c = $('previewCanvas');
      const g = EditorLo.ColorLutEngine.computeMathematicalAutoGrade(c);
      Object.assign(state.colorGrade, g);
      $('rngExp').value = Math.round((g.exposure || 0) * 100); $('valExp').textContent = $('rngExp').value;
      $('rngCon').value = Math.round(g.contrast || 0); $('valCon').textContent = $('rngCon').value;
      $('rngSat').value = Math.round(g.saturation || 0); $('valSat').textContent = $('rngSat').value;
      drawCurrentFrame();
      toast('Đã tự cân màu!');
    });
    $('btnResetColor').addEventListener('click', () => {
      state.colorGrade = { presetId: 'none', exposure: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, vignette: 0, customLut: null };
      ['rngExp', 'rngCon', 'rngSat', 'rngTmp', 'rngVig'].forEach((id) => { $(id).value = 0; });
      ['valExp', 'valCon', 'valSat', 'valTmp', 'valVig'].forEach((id) => { $(id).textContent = '0'; });
      renderLutPresetPills(); drawCurrentFrame();
    });
    $('btnImportCube').addEventListener('click', () => $('fileInputCube').click());
    $('fileInputCube').addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      try { state.colorGrade.customLut = EditorLo.ColorLutEngine.parseCubeFile(await f.text(), f.name); drawCurrentFrame(); toast(`Đã nạp LUT ${f.name}`); } catch (err) { toast(err.message); }
      e.target.value = '';
    });

    // Settings Sheet
    $('btnFetchModels').addEventListener('click', async () => {
      const k = $('inputApiKey').value.trim();
      if (!k) return toast('Nhập Gemini API Key trước.');
      try {
        const list = await EditorLo.DirectorEngine.fetchLatestGeminiModels(k);
        populateModelSelect(list);
        toast(`Đã nạp ${list.length} model Gemini!`);
      } catch (err) { toast(err.message); }
    });
    $('btnToggleTheme').addEventListener('click', () => { applyTheme(state.theme === 'dark' ? 'light' : 'dark'); savePrefs(); });
    $('btnCheckPwa').addEventListener('click', () => checkPwaUpdate(true));
    $('btnSaveSettings').addEventListener('click', () => {
      state.geminiApiKey = $('inputApiKey').value.trim();
      state.geminiModel = $('selectModel').value || 'gemini-3.8-flash';
      state.whisperDict = $('inputDict').value.trim();
      savePrefs(); syncControlsFromState(); closeAllSheets();
      toast('Đã lưu cài đặt!');
    });

    // Tab 3: PC Remote + 6 Tool Sheets
    $('btnOpenRemote').addEventListener('click', () => {
      const u = $('inputRemoteUrl').value.trim();
      if (!u || !/^https?:\/\//i.test(u)) return toast('Dán link Remote từ Editor Lỏ v3.0 trên máy tính!');
      state.remoteUrl = u; savePrefs();
      window.open(u, '_blank', 'noopener');
    });
    document.querySelectorAll('.tool-tile').forEach((t) => t.addEventListener('click', () => openToolSheet(t.dataset.tool)));

    // Tool 1: Voice Clean
    $('btnToolCleanAudio').addEventListener('click', () => $('fileToolCleanAudio').click());
    $('fileToolCleanAudio').addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      const box = $('outToolVoice'); box.classList.add('show'); box.textContent = 'Đang cân lệch Mic L/R & lọc ồn -14 LUFS...';
      try {
        const res = await EditorLo.ProTools.cleanAudioFileOnDevice(f);
        box.textContent = `Xong (${res.duration}s · bù âm ${res.gainDb >= 0 ? '+' : ''}${res.gainDb}dB)${res.lrFixNote ? '\n' + res.lrFixNote : ''}`;
        await EditorLo.NativeBridge.saveOrShareBlob(f.name.replace(/\.[^.]+$/, '') + '_Clean_14LUFS.wav', res.wavBlob, 'Giọng sạch -14 LUFS', '');
      } catch (err) { box.textContent = 'Lỗi: ' + err.message; }
      e.target.value = '';
    });

    // Tool 2: Beat-Sync
    $('btnToolPickBgm').addEventListener('click', () => $('fileToolBgm').click());
    $('fileToolBgm').addEventListener('change', (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      state.beatBgmFile = f; $('lblToolBgm').textContent = f.name;
    });
    $('btnToolRunBeat').addEventListener('click', async () => {
      if (!state.beatBgmFile) return toast('Chọn file nhạc MP3/WAV trước.');
      if (!state.media.length) return toast('Chọn clip ở tab Dựng trước.');
      const box = $('outToolBeat'); box.classList.add('show'); box.textContent = 'Đang dò BPM & cắt khớp phách...';
      try {
        const res = await EditorLo.ProTools.buildBeatSyncScenes(state, state.beatBgmFile, parseInt($('selToolBeats').value, 10) || 4);
        pushUndo('Trước Beat-Sync');
        state.scenes = res.scenes; state.playhead = 0;
        renderSceneList(); closeAllSheets(); switchView('edit');
        toast(`Đã tạo ${res.scenes.length} cảnh khớp nhịp ${res.bpm} BPM!`);
      } catch (err) { box.textContent = 'Lỗi: ' + err.message; }
    });

    // Tool 3: Personal SFX
    $('chkToolSfxPeak').addEventListener('change', (e) => { state.sfxPeakAlign = e.target.checked; savePrefs(); });
    $('btnToolImportSfx').addEventListener('click', () => $('fileToolSfx').click());
    $('fileToolSfx').addEventListener('change', async (e) => {
      const fs = e.target.files; if (!fs || !fs.length) return;
      const added = await EditorLo.AudioEngine.importPersonalSfxFiles(fs);
      state.personalSfx = state.personalSfx.concat(added);
      $('lblToolSfx').textContent = `Kho SFX cá nhân: ${state.personalSfx.length} mẫu sẵn sàng (đã đo đỉnh peak).`;
      toast(`Đã nhập +${added.length} mẫu SFX!`);
      e.target.value = '';
    });
    $('btnToolExportSfx').addEventListener('click', async () => {
      const dur = getTotalDuration(); if (!dur) return toast('Chưa có timeline.');
      const res = EditorLo.AudioEngine.mixMobileSfxStemWav(state.scenes, dur, state);
      if (!res || !res.wavBlob) return toast('Timeline chưa có sự kiện SFX.');
      await EditorLo.NativeBridge.saveOrShareBlob(`${state.projectName}_SFX.wav`, res.wavBlob, 'Track SFX riêng', '');
    });

    // Tool 4: YouTube Package
    $('btnToolGenYt').addEventListener('click', () => {
      if (!state.scenes.length) return toast('Hãy dựng video trước.');
      const txt = EditorLo.ProTools.generateYoutubePackageMobile(state);
      $('outToolYt').textContent = txt; $('outToolYt').classList.add('show');
    });
    $('btnToolCopyYt').addEventListener('click', async () => {
      const t = $('outToolYt').textContent; if (!t) return;
      try { await navigator.clipboard.writeText(t); toast('Đã copy Gói đăng YouTube!'); } catch (_) {}
    });

    // Tool 5: Highlights 9:16
    $('btnToolRunHl').addEventListener('click', () => {
      if (!state.scenes.length) return toast('Hãy dựng video trước.');
      try {
        const list = EditorLo.ProTools.extractHighlightsFromScenes(state, 3, 45);
        $('toolHlList').innerHTML = list.map((h, i) => `
          <div class="row" style="justify-content:space-between;background:var(--surface-2);padding:8px 10px;border-radius:9px;">
            <div style="font-size:12px;"><strong>Highlight #${i + 1}</strong> · ${h.duration}s</div>
            <button class="btn btn-sm btn-emerald" data-hlidx="${i}">Nạp 9:16</button>
          </div>`).join('');
        $('toolHlList').querySelectorAll('button[data-hlidx]').forEach((b) => b.addEventListener('click', () => {
          const hl = list[parseInt(b.dataset.hlidx, 10)];
          pushUndo('Trước tách Highlight');
          state.aspect = '9:16'; state.scenes = hl.scenes; state.playhead = 0;
          syncControlsFromState(); renderSceneList(); closeAllSheets(); switchView('edit');
          toast('Đã nạp đoạn Highlight 9:16!');
        }));
      } catch (err) { toast(err.message); }
    });

    // Tool 6: External JSON / Antigravity
    $('btnToolCopyPrompt').addEventListener('click', async () => {
      if (!state.media.length) return toast('Chọn clip ở tab Dựng trước.');
      const p = EditorLo.DirectorEngine.buildDirectorPrompt(state, 'ai_agent', 'antigravity');
      try { await navigator.clipboard.writeText(p); toast('Đã copy lệnh cho Antigravity / AI!'); } catch (_) { $('txtToolJson').value = p; }
    });
    $('btnToolPasteJson').addEventListener('click', async () => {
      if (!state.media.length) return toast('Chọn clip ở tab Dựng trước.');
      try {
        const txt = await navigator.clipboard.readText();
        $('txtToolJson').value = txt;
        pushUndo('Trước khi nạp JSON');
        const r = applyJsonPlan(txt);
        closeAllSheets(); switchView('edit');
        toast(`Đã nạp ${r.scenes.length} cảnh từ JSON!`);
      } catch (err) { toast('Hãy dán JSON vào ô rồi bấm Áp dụng.'); }
    });
    $('btnToolApplyJson').addEventListener('click', () => {
      if (!state.media.length) return toast('Chọn clip ở tab Dựng trước.');
      try {
        pushUndo('Trước khi nạp JSON');
        const r = applyJsonPlan($('txtToolJson').value);
        closeAllSheets(); switchView('edit');
        toast(`Đã nạp ${r.scenes.length} cảnh từ JSON!`);
      } catch (err) { toast('JSON lỗi: ' + err.message); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap);
  else bootstrap();
})(window);
