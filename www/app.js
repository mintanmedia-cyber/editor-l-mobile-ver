(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'editor_lo_mobile_v3_2';
  const SAVED_PROJ_KEY = 'editor_lo_saved_projects_v3_2';
  const PWA_APP_VERSION = '3.9.0';
  const PWA_BUILD_KEY = 'editor_lo_pwa_build_v3_2';
  const REMOTE_VERSION_URL = 'https://mintanmedia-cyber.github.io/editor-l-mobile-ver/version.json';
  const REMOTE_RELEASE_API = 'https://api.github.com/repos/mintanmedia-cyber/editor-l-mobile-ver/releases/latest';
  const REMOTE_RELEASE_PAGE = 'https://github.com/mintanmedia-cyber/editor-l-mobile-ver/releases/latest';
  let _pendingApkUrl = '';
  let _smartTipAction = null;

  const state = {
    theme: 'dark',
    activeView: 'create',
    sceneViewMode: 'filmstrip',
    _lastReceiptText: '',
    projectName: 'EditorLo_Mobile',
    aspect: '9:16',
    themePackId: 'auto',
    noScriptMode: true,
    autoThemeTitles: true,
    scriptText: '',
    captionMode: 'karaoke_word',
    keyLayout: false,
    mainKey: '',
    sfxMode: 'auto',
    enableSfx: true,
    dualNoSfx: false,
    layoutMode: 'fullscreen',
    skinSmooth: false,
    voiceIsolate: false,
    enableBgm: false,
    autoBeatCut: true,
    bgmVolume: 0.32,
    bgmAutoDuck: true,
    sendAudioToAi: true,
    autoCutSilence: true,
    removeFillers: true,
    voiceClean: true,
    muteOriginalAudio: false,
    judge2Pass: false,
    sfxPeakAlign: true,
    safeZone916: true,
    burnSubMobile: true,
    exportQuality: '1080p',
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-pro',
    pexelsApiKey: '',
    pixabayApiKey: '',
    fetchedModelIds: [],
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
    bgmFile: null,
    _beatCutDurs: null,
    undoStack: [],
    chatLog: [],
    editingSceneId: null,
    selectedSceneId: null,
    playhead: 0,
    isPlaying: false,
    mutedPreview: false,
    loadedVideoUrl: '',
    loadedAudioUrl: '',
    desiredVideoSec: 0,
    desiredAudioSec: 0,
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

  function toast(msg, ms = 2700) {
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
        captionMode: state.captionMode, keyLayout: state.keyLayout, mainKey: state.mainKey,
        sfxMode: state.sfxMode, dualNoSfx: state.dualNoSfx, layoutMode: state.layoutMode,
        skinSmooth: state.skinSmooth, voiceIsolate: state.voiceIsolate,
        enableBgm: state.enableBgm,
        autoBeatCut: state.autoBeatCut, bgmVolume: state.bgmVolume, bgmAutoDuck: state.bgmAutoDuck,
        sendAudioToAi: state.sendAudioToAi, autoCutSilence: state.autoCutSilence,
        voiceClean: state.voiceClean, muteOriginalAudio: state.muteOriginalAudio,
        judge2Pass: state.judge2Pass, sfxPeakAlign: state.sfxPeakAlign,
        safeZone916: state.safeZone916, burnSubMobile: state.burnSubMobile,
        exportQuality: state.exportQuality, geminiApiKey: state.geminiApiKey,
        geminiModel: state.geminiModel, pexelsApiKey: state.pexelsApiKey, pixabayApiKey: state.pixabayApiKey,
        fetchedModelIds: state.fetchedModelIds,
        whisperDict: state.whisperDict, remoteUrl: state.remoteUrl, refBlueprint: state.refBlueprint
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (_) {}
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('editor_lo_mobile_v3_1_1') || localStorage.getItem('editor_lo_mobile_v3_1');
      if (!raw) return;
      const d = JSON.parse(raw);
      Object.keys(d).forEach((k) => {
        if (k in state && d[k] !== undefined && d[k] !== null) state[k] = d[k];
      });
      if (EditorLo.DirectorEngine) {
        state.geminiModel = EditorLo.DirectorEngine.migrateDeprecatedModel(state.geminiModel);
      }
      state.enableSfx = state.sfxMode !== 'none';
    } catch (_) {}
  }

  /* ---- Theme, Navigation & Bottom Sheets ---- */
  function applyTheme(t) {
    state.theme = t === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.theme === 'light' ? '#f5f5f7' : '#09090b');
    if (EditorLo.NativeBridge) EditorLo.NativeBridge.syncStatusBarTheme(state.theme);
  }

  function switchView(viewName) {
    state.activeView = viewName || 'create';
    document.querySelectorAll('.view-pane').forEach((p) => p.classList.toggle('active', p.id === 'view-' + state.activeView));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === state.activeView));
    if ($('mainBody')) $('mainBody').classList.toggle('editor-mode', state.activeView === 'edit');
    if (state.activeView === 'edit') {
      syncCanvasAspect();
      refreshExportFeatureTags();
      renderSceneList();
      syncVideoSourceAndDraw(true);
    } else {
      stopPlayback();
      if (state.activeView === 'projects') renderSavedProjects();
    }
    updateSmartContextBar();
  }

  function openSheet(id) {
    const el = $(id);
    if (el) el.classList.add('open');
  }
  function closeAllSheets() {
    document.querySelectorAll('.sheet-bg.open').forEach((s) => s.classList.remove('open'));
  }

  function syncSfxCreateLabel() {
    const el = $('lblSfxNameCreate');
    if (!el) return;
    const n = (state.personalSfx || []).length;
    if (state.sfxMode === 'none') {
      el.textContent = 'Đang tắt SFX';
    } else {
      el.textContent = `Tự canh đỉnh · ${n} mẫu`;
    }
  }

  function refreshMobileQcPill() {
    const btn = $('btnMobileQc');
    if (!btn || !EditorLo.EditorialQC) return;
    if (!state.scenes || !state.scenes.length) {
      btn.style.display = 'none';
      if ($('mobileQcBar')) $('mobileQcBar').style.display = 'none';
      return;
    }
    const qc = EditorLo.EditorialQC.runMobileTimelineQc(state.scenes, state.media, state);
    state._lastQc = qc;
    btn.style.display = 'inline-flex';
    btn.textContent = qc.fixableCount > 0 ? `QC ${qc.score} · !` : `✓ QC ${qc.score}`;
    btn.style.borderColor = qc.score >= 90 ? 'rgba(48,209,88,0.45)' : 'rgba(255,214,10,0.45)';
    btn.style.color = qc.score >= 90 ? '#30D158' : '#FFD60A';

    const bar = $('mobileQcBar');
    if (bar && bar.style.display === 'flex') renderMobileQcBar(qc);
  }

  function renderMobileQcBar(qc) {
    const bar = $('mobileQcBar');
    const sum = $('mobileQcSummary');
    const lst = $('mobileQcList');
    const fixBtn = $('btnMobileQcFix');
    if (!bar || !sum || !lst || !qc) return;
    sum.textContent = qc.summaryVi || `QC ${qc.score}/100`;
    if (fixBtn) fixBtn.style.display = qc.fixableCount > 0 ? 'inline-flex' : 'none';
    lst.innerHTML = (qc.checks || []).map((c) => {
      const ic = c.status === 'pass' ? '<span style="color:#30D158;">✓</span>' : '<span style="color:#FFD60A;">!</span>';
      return `<div>${ic} <strong style="color:var(--ink-2);">${escapeHtml(c.label)}:</strong> ${escapeHtml(c.detail)}</div>`;
    }).join('');
  }

  /* ---- UI Sync ---- */
  function syncControlsFromState() {
    $('inputProjectName').value = state.projectName;
    $('selectCaptionMode').value = state.captionMode;
    if ($('chkKeyLayout')) $('chkKeyLayout').checked = Boolean(state.keyLayout);
    if ($('wrapMainKey')) $('wrapMainKey').style.display = state.keyLayout ? 'block' : 'none';
    if ($('inputMainKey')) $('inputMainKey').value = state.mainKey || '';
    $('selectSfxMode').value = state.sfxMode;
    $('chkAutoCutSilence').checked = Boolean(state.autoCutSilence);
    $('chkVoiceClean').checked = Boolean(state.voiceClean);
    $('chkMuteOriginal').checked = Boolean(state.muteOriginalAudio);
    $('chkEnableBgm').checked = Boolean(state.enableBgm);
    $('chkAutoBeatCut').checked = Boolean(state.autoBeatCut);
    $('chkSendAudioToAi').checked = state.sendAudioToAi !== false;
    $('chkJudge2Pass').checked = Boolean(state.judge2Pass);
    $('chkBurnSub').checked = Boolean(state.burnSubMobile);
    if ($('chkDualNoSfxMob')) $('chkDualNoSfxMob').checked = Boolean(state.dualNoSfx);
    if ($('selLayoutModeMob')) $('selLayoutModeMob').value = state.layoutMode || 'fullscreen';
    if ($('chkSkinSmoothMob')) $('chkSkinSmoothMob').checked = Boolean(state.skinSmooth);
    if ($('chkVoiceIsolateMob')) $('chkVoiceIsolateMob').checked = Boolean(state.voiceIsolate);
    if ($('inputPexelsKeyMob')) $('inputPexelsKeyMob').value = state.pexelsApiKey || '';
    if ($('inputPixabayKeyMob')) $('inputPixabayKeyMob').value = state.pixabayApiKey || '';
    $('selectExportQuality').value = state.exportQuality || '1080p';
    $('btnExportMain').textContent = `Xuất Video ${state.exportQuality || '1080p'} → Mở CapCut`;
    $('inputApiKey').value = state.geminiApiKey || '';
    $('inputDict').value = state.whisperDict || '';
    $('inputRemoteUrl').value = state.remoteUrl || '';
    $('chkBgmAutoDuck').checked = state.bgmAutoDuck !== false;
    $('chkAudioSfxPeak').checked = state.sfxPeakAlign !== false;
    const bv = Math.round((state.bgmVolume || 0.32) * 100);
    $('rngBgmVol').value = bv;
    $('valBgmVol').textContent = bv + '%';

    document.querySelectorAll('#aspectPills .pill').forEach((b) => b.classList.toggle('active', b.dataset.aspect === state.aspect));
    document.querySelectorAll('#stylePills .pill').forEach((b) => b.classList.toggle('active', b.dataset.pack === state.themePackId));
    document.querySelectorAll('#scriptSwitch .seg-opt').forEach((b) => b.classList.toggle('active', (b.dataset.smode === 'no_script') === state.noScriptMode));
    $('scriptWrap').style.display = state.noScriptMode ? 'none' : 'block';

    const hasKey = state.geminiApiKey.trim().length > 10;
    $('lblAiBadge').textContent = hasKey ? `AI: ${state.geminiModel}` : 'Offline Thông minh';
    $('lblChatModelTag').textContent = hasKey ? state.geminiModel : 'Agent cục bộ';
    const szBtn = $('btnToggleSafeZone');
    if (szBtn) {
      const szLbl = szBtn.querySelector('span');
      if (szLbl) szLbl.textContent = state.safeZone916 ? '9:16 Bật' : '9:16 Tắt';
      else szBtn.textContent = state.safeZone916 ? '9:16 Bật' : '9:16 Tắt';
    }
    syncBgmLabels();
    syncSfxCreateLabel();
    refreshExportFeatureTags();
    populateModelSelect();
  }

  function syncBgmLabels() {
    const nm = state.bgmFile ? state.bgmFile.name : (state.enableBgm ? 'Nhạc dịu tự động' : 'Chưa chọn nhạc');
    $('lblBgmNameCreate').textContent = nm;
    $('btnClearBgmCreate').style.display = state.bgmFile ? 'inline-flex' : 'none';
    $('lblAudioBgmStatus').textContent = state.bgmFile
      ? `Đang gắn nhạc: ${state.bgmFile.name}${state.bgmAutoDuck ? ' (Tự hạ nhỏ khi có thoại)' : ''}`
      : (state.enableBgm ? 'Đang bật nhạc nền dịu tự động' : 'Chưa chọn nhạc nền (chọn file MP3/WAV để trộn vào đầu ra 1080p).');
  }

  function refreshExportFeatureTags() {
    const box = $('exportFeatTags');
    if (!box) return;
    const isNative = EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3();
    const hasColor = EditorLo.ColorLutEngine && EditorLo.ColorLutEngine.isGradeActive(state.colorGrade);
    const hasZoom = state.scenes.some((s) => Number(s.zoom || 1) > 1.005);
    const hasBgm = Boolean(state.bgmFile || state.enableBgm);
    const hasSfx = state.sfxMode !== 'none' && state.enableSfx && state.scenes.some((s) => s.sfx && s.sfx !== 'none');
    const tags = [
      { label: isNative ? 'GPU Media3 1080p' : 'Web 1080p', on: true },
      { label: hasColor ? 'Màu phim GPU' : 'Màu gốc', on: hasColor },
      { label: hasZoom ? 'Zoom nhịp' : 'Khung tĩnh', on: hasZoom },
      { label: hasBgm ? (state.bgmAutoDuck && !state.muteOriginalAudio ? 'BGM Auto-Duck' : 'Nhạc BGM') : 'Không BGM', on: hasBgm },
      { label: hasSfx ? 'SFX Canh đỉnh' : 'Không SFX', on: hasSfx },
      { label: state.muteOriginalAudio ? '🔇 Tắt tiếng gốc' : 'Giữ tiếng gốc', on: state.muteOriginalAudio }
    ];
    box.innerHTML = tags.map((t) => `<span class="feat-tag ${t.on ? 'on' : ''}">${escapeHtml(t.label)}</span>`).join('');
  }

  function populateModelSelect(customList) {
    const sel = $('selectModel');
    if (!sel) return;
    const list = customList && customList.length
      ? customList
      : (state.fetchedModelIds && state.fetchedModelIds.length
        ? state.fetchedModelIds.map((id) => ({ id, label: id }))
        : (EditorLo.DirectorEngine ? EditorLo.DirectorEngine.GEMINI_MODELS : [{ id: 'gemini-2.5-pro', label: 'gemini-2.5-pro' }]));
    sel.innerHTML = list.map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label || m.id)}</option>`).join('');
    if (Array.from(sel.options).some((o) => o.value === state.geminiModel)) sel.value = state.geminiModel;
    else if (sel.options.length) { state.geminiModel = sel.options[0].value; sel.value = state.geminiModel; }
  }

  async function autoFetchLiveModels(apiKey, silent = false) {
    const k = String(apiKey || '').trim();
    if (k.length <= 10 || !EditorLo.DirectorEngine) return false;
    try {
      const list = await EditorLo.DirectorEngine.fetchLatestGeminiModels(k);
      if (list && list.length) {
        state.fetchedModelIds = list.map((x) => x.id);
        // If current model isn't in the user's real key list, auto-pick the #1 highest ranked real model!
        if (!state.fetchedModelIds.includes(state.geminiModel)) {
          state.geminiModel = list[0].id;
        }
        populateModelSelect(list);
        $('lblModelHint').textContent = `Đã tìm thấy ${list.length} model thật trên Key của bạn (đứng đầu: ${list[0].id}).`;
        savePrefs();
        syncControlsFromState();
        if (!silent) toast(`Đã nạp ${list.length} model thật! Khuyên dùng: ${list[0].id}`);
        return true;
      }
    } catch (err) {
      if (!silent) toast(err.message);
    }
    return false;
  }

  function updateEngineBadges() {
    const isNative = EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3();
    $('engineBadge').textContent = isNative ? 'Media3 1080p' : 'Web HD';
    $('lblExportEngineDesc').textContent = isNative
      ? 'Lõi phần cứng Media3 GPU · Màu · Zoom nhịp · BGM Auto-Duck · SFX Peak · Lưu Thư viện'
      : 'Bộ xuất Web Full-HD 1080p · Tự động trộn BGM + SFX + Màu (hoặc dùng PC Remote cho clip nặng)';
    $('lblPickerHint').textContent = isNative
      ? 'Đọc phần cứng Android (cả HEVC 10-bit HDR) · Tự lọc trùng tên & rung giật'
      : 'Hỗ trợ MP4, MOV, ảnh · Tự lọc trùng tên & nạp .srt/.cube nếu chọn kèm';
    refreshExportFeatureTags();
  }

  /* ---- Binary MP4 Header Parser + Web Probe ---- */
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
            const ts = dv.getUint32(body + 20, false), dur = Number(dv.getBigUint64(body + 24, false));
            if (ts > 0 && dur > 0) info.duration = Number((dur / ts).toFixed(2));
          } else if (ver === 0 && body + 20 <= boxEnd) {
            const ts = dv.getUint32(body + 12, false), dur = dv.getUint32(body + 16, false);
            if (ts > 0 && dur > 0) info.duration = Number((dur / ts).toFixed(2));
          }
        } else if (type === 'tkhd' && body + 84 <= boxEnd) {
          const ver = dv.getUint8(body), offW = ver === 1 ? body + 88 : body + 76;
          if (offW + 8 <= boxEnd) {
            const w = dv.getUint32(offW, false) >>> 16, h = dv.getUint32(offW + 4, false) >>> 16;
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
            if (sz >= 32 && bs + sz <= u8.length) { scanMoov(dv, bs + 8, bs + sz); if (info.duration > 0) return info; }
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
        seekTm = setTimeout(() => fin(snap() || bestThumb, Boolean(v.videoWidth > 0 || bestThumb)), 2500);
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

  /* ---- Pick Media (Case-insensitive dedup + Hardware Android Picker) ---- */
  async function handleAddMediaClick() {
    if (EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3()) {
      try {
        showBuildProgress('Đang mở thư viện video trên máy...', 15);
        const res = await EditorLo.NativeBridge.pickNativeMedia();
        hideBuildProgress();
        if (!res || res.canceled || !Array.isArray(res.files) || !res.files.length) return;
        const existingNames = new Set(state.media.map((x) => String(x.name || '').trim().toLowerCase()));
        let addedNat = 0, dupNat = 0;
        for (const f of res.files) {
          const lowKey = String(f.name || '').trim().toLowerCase();
          if (lowKey && existingNames.has(lowKey)) { dupNat++; continue; }
          if (lowKey) existingNames.add(lowKey);
          addedNat++;
          const webUrl = EditorLo.NativeBridge.convertNativePathToWebUrl(f.nativePath);
          let imgEl = null, thumb = f.thumbDataUrl || '';
          if (f.type === 'image') {
            thumb = webUrl;
            imgEl = await new Promise((resolve) => {
              const im = new Image(); im.onload = () => resolve(im); im.onerror = () => resolve(null); im.src = webUrl;
            });
          }
          state.media.push({
            id: EditorLo.CapCutEngine.uuid(), name: f.name, type: f.type,
            duration: Number(f.duration) || 4.0, width: Number(f.width) || 1080, height: Number(f.height) || 1920,
            nativePath: f.nativePath, objectUrl: webUrl, fileObj: null, thumbUrl: thumb, imgEl,
            playable: true, codec: f.codec || 'HW', pinned: false, excluded: false
          });
        }
        renderMediaStrip();
        toast(`Đã nạp ${addedNat} clip (lõi phần cứng)${dupNat ? ` · bỏ ${dupNat} file trùng tên` : ''}!`);
        return;
      } catch (_) { hideBuildProgress(); }
    }
    $('fileInputWeb').click();
  }

  async function handleWebFileInput(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && f.name && !f.name.startsWith('.'));
    if (!files.length) return;
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    const existingNames = new Set(state.media.map((x) => String(x.name || '').trim().toLowerCase()));
    let added = 0, dupSkipped = 0;
    showBuildProgress(`Đang đọc ${files.length} tệp...`, 10);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const lowKey = String(f.name || '').trim().toLowerCase();
      if (lowKey && existingNames.has(lowKey)) { dupSkipped++; continue; }
      if (lowKey) existingNames.add(lowKey);

      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (['srt', 'txt'].includes(ext)) {
        try { state.scriptText = await f.text(); $('inputScript').value = state.scriptText; state.noScriptMode = false; syncControlsFromState(); toast(`Đã nạp kịch bản ${f.name}`); } catch (_) {}
        continue;
      }
      if (ext === 'cube') {
        try { state.colorGrade.customLut = EditorLo.ColorLutEngine.parseCubeFile(await f.text(), f.name); toast(`Đã nạp LUT ${f.name}`); } catch (_) {}
        continue;
      }
      const isImg = f.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(ext);
      const isVid = f.type.startsWith('video/') || ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'mts'].includes(ext);
      if (!isImg && !isVid) continue;

      showBuildProgress(`Đang đọc (${i + 1}/${files.length}): ${f.name}...`, Math.round(((i + 1) / files.length) * 90));
      const objectUrl = URL.createObjectURL(f);
      const meta = await probeWebMedia(f, objectUrl, isImg ? 'image' : 'video');
      state.media.push({
        id: EditorLo.CapCutEngine.uuid(), name: f.name, type: isImg ? 'image' : 'video',
        duration: meta.duration, width: meta.width, height: meta.height,
        nativePath: '', objectUrl, fileObj: f, thumbUrl: meta.thumbUrl, imgEl: meta.imgEl,
        playable: meta.playable, codec: meta.codec || '', pinned: false, excluded: false
      });
      added++;
    }
    hideBuildProgress();
    renderMediaStrip();
    const bad = state.media.filter((m) => m.playable === false).length;
    const dupTxt = dupSkipped ? ` · bỏ ${dupSkipped} trùng tên` : '';
    toast(bad ? `Đã nạp ${added} clip${dupTxt} (⚠ ${bad} file lỗi codec)` : `Đã nạp ${added} clip${dupTxt}!`);
  }

  function updateSmartContextBar() {
    const valid = state.media.filter((m) => m.playable !== false && !m.excluded);
    const sticky = $('stickyCtaBar');
    if (sticky) {
      const showSticky = state.activeView === 'create' && valid.length > 0;
      sticky.classList.toggle('show', showSticky);
      if ($('btnRunAutoEdit')) $('btnRunAutoEdit').style.display = showSticky ? 'none' : '';
      if (showSticky) {
        const hasAi = state.geminiApiKey.trim().length > 10;
        const hasNat = Boolean(EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3());
        $('stickyCtaTitle').textContent = `${valid.length} clip sẵn sàng · ${state.aspect}`;
        $('stickyCtaSub').textContent = hasAi
          ? (hasNat ? `AI Proxy 360p · ${state.geminiModel}` : `Gemini AI · ${state.geminiModel}`)
          : 'Dựng Offline thông minh (chưa gắn Gemini API)';
      }
    }

    const tip = $('smartContextTip');
    if (!tip) return;
    if (!valid.length) {
      tip.classList.remove('show');
      _smartTipAction = null;
      return;
    }
    const totalDur = valid.reduce((s, m) => s + (Number(m.duration) || 3), 0);
    const hasAi = state.geminiApiKey.trim().length > 10;
    const allSilentGuess = state.muteOriginalAudio || valid.every((m) => m.type === 'image');
    const speechCount = Object.values(state.speechMap || {}).filter((v) => v && v.hasSpeech).length;

    if (!hasAi) {
      $('smartContextText').textContent = `Đã nạp ${valid.length} clip (${fmtTime(totalDur)}). Gắn Gemini API Key để AI nghe thoại & xem hình thật!`;
      $('btnSmartTipAction').textContent = 'Gắn API';
      _smartTipAction = () => openSheet('sheetSettings');
      tip.classList.add('show');
    } else if (allSilentGuess && !state.bgmFile && !state.enableBgm) {
      $('smartContextText').textContent = 'Clip không tiếng gốc: bật Nhạc nền dịu + Cắt bám nhịp để video có lực hơn.';
      $('btnSmartTipAction').textContent = 'Bật nhạc';
      _smartTipAction = () => { state.enableBgm = true; state.autoBeatCut = true; syncControlsFromState(); savePrefs(); updateSmartContextBar(); toast('Đã bật Nhạc nền dịu & Cắt bám nhịp!'); };
      tip.classList.add('show');
    } else if (speechCount > 0 && state.captionMode === 'none') {
      $('smartContextText').textContent = `Phát hiện ${speechCount} clip có thoại: bật phụ đề Karaoke sáng từng từ?`;
      $('btnSmartTipAction').textContent = 'Bật Karaoke';
      _smartTipAction = () => { state.captionMode = 'karaoke_word'; syncControlsFromState(); savePrefs(); updateSmartContextBar(); toast('Đã bật phụ đề Karaoke sáng từng từ!'); };
      tip.classList.add('show');
    } else {
      tip.classList.remove('show');
      _smartTipAction = null;
    }
  }

  function renderMediaStrip() {
    const strip = $('mediaStrip'), dz = $('dropZone'), tray = $('mediaTray');
    $('lblMediaCount').textContent = `(${state.media.length})`;
    $('btnClearMedia').style.display = state.media.length ? 'inline-flex' : 'none';
    if (tray) tray.classList.toggle('is-empty', state.media.length === 0);
    if (!state.media.length) { strip.style.display = 'none'; dz.style.display = 'flex'; strip.innerHTML = ''; updateSmartContextBar(); return; }
    dz.style.display = 'none';
    strip.style.display = 'flex';
    strip.innerHTML = state.media.map((m) => `
      <div class="media-chip ${m.pinned ? 'pinned' : ''} ${(m.playable === false || (!m.pinned && m._brollQuality && m._brollQuality.rejected)) ? 'bad' : ''}" data-mid="${m.id}">
        <img src="${m.thumbUrl || './icons/icon-192.png'}" alt="" />
        ${m.playable === false ? `<span class="tag-l warn">⚠ ${escapeHtml(m.codec || 'Lỗi')}</span>` : (m.pinned ? '<span class="tag-l">★ Ghim</span>' : (m._brollQuality && m._brollQuality.rejected ? '<span class="tag-l warn">⚠ Rung giật</span>' : ''))}
        <span class="dur">${m.type === 'image' ? 'ẢNH' : fmtTime(m.duration)}</span>
        <div class="nm">${escapeHtml(m.name)}</div>
      </div>`).join('');

    strip.querySelectorAll('.media-chip').forEach((el) => el.addEventListener('click', () => {
      const m = state.media.find((x) => x.id === el.dataset.mid);
      if (!m) return;
      if (m.playable === false) {
        state.media = state.media.filter((x) => x.id !== m.id);
        renderMediaStrip(); toast(`Đã gỡ file lỗi codec: ${m.name}`); return;
      }
      m.pinned = !m.pinned;
      renderMediaStrip();
      toast(m.pinned ? `★ Đã ghim ưu tiên: ${m.name}` : `Bỏ ghim: ${m.name}`);
    }));
    updateSmartContextBar();
  }

  function showBuildProgress(text, pct) {
    $('buildProgWrap').classList.add('show');
    $('buildProgText').textContent = text;
    $('buildProgFill').style.width = `${Math.max(4, Math.min(100, pct))}%`;
  }
  function hideBuildProgress() { $('buildProgWrap').classList.remove('show'); }

  function pushUndo(label) {
    if (!state.scenes.length || !EditorLo.AIAgent) return;
    state.undoStack = state.undoStack.slice(-7);
    state.undoStack.push({ label: label || 'Trước khi sửa', scenes: EditorLo.AIAgent.cloneScenes(state.scenes) });
    $('btnUndoEdit').style.display = 'inline-flex';
  }

  /* ---- MAIN AUTO-EDIT PIPELINE v3.3 (Native Hardware Audio + Multi-Sheet/360p Video Proxy + 2-Pass Director!) ---- */
  async function runAutoEdit() {
    const valid = state.media.filter((m) => m.playable !== false && !m.excluded);
    if (!valid.length) { toast('Hãy chọn ít nhất 1 video hoặc ảnh trước!'); return; }
    stopPlayback();
    pushUndo('Trước khi dựng lại');
    $('btnRunAutoEdit').disabled = true;

    try {
      // 1. Hardware Audio Decode (HEVC/HDR/4K safe) + Adaptive VAD
      showBuildProgress('1/4 · Phân tích giọng nói & quét độ mượt phần cứng...', 12);
      const speechMap = {};
      let nativeSpeechAudioObj = null;
      const hasNative = Boolean(EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3());
      const validNativeVids = valid.filter((m) => m.nativePath && m.type === 'video');

      if (hasNative && validNativeVids.length && !state.muteOriginalAudio && typeof EditorLo.NativeBridge.extractSpeechAudioNative === 'function') {
        try {
          showBuildProgress('1/4 · Giải mã âm thoại phần cứng (HEVC/HDR/4K) & dò VAD...', 16);
          const natAud = await EditorLo.NativeBridge.extractSpeechAudioNative(validNativeVids, 90);
          if (natAud && natAud.ok) {
            if (natAud.speechMap) {
              Object.keys(natAud.speechMap).forEach((id) => {
                speechMap[id] = natAud.speechMap[id];
              });
            }
            if (natAud.base64 && natAud.base64.length > 200) {
              nativeSpeechAudioObj = {
                base64: natAud.base64,
                mimeType: natAud.mimeType || 'audio/wav',
                durationSec: natAud.durationSec || 0,
                audioMapText: natAud.audioMapText || ''
              };
            }
          }
        } catch (_) {}
      }

      for (const m of valid) {
        if (speechMap[m.id]) continue;
        speechMap[m.id] = (!state.muteOriginalAudio && state.autoCutSilence && m.type === 'video')
          ? await EditorLo.AudioEngine.analyzeMediaAudio(m)
          : { keepRanges: [{ start: 0, end: m.duration || 4 }], silenceRanges: [], peaks: [], totalSec: m.duration || 4, savedSec: 0, hasSpeech: false };
      }
      state.speechMap = speechMap;

      if (EditorLo.BRollAnalyzer) {
        await EditorLo.BRollAnalyzer.analyzeAllClips(valid, (i, tot, nm) => {
          showBuildProgress(`1/4 · Quét rung giật phần cứng (${i}/${tot}): ${nm}`, 18 + Math.round((i / tot) * 18));
        });
        renderMediaStrip();
      }

      // Optional Auto Beat-Cut extraction from chosen BGM file!
      state._beatCutDurs = null;
      if (state.bgmFile && state.autoBeatCut && EditorLo.ProTools) {
        try {
          showBuildProgress('1/4 · Đang dò phách trống từ nhạc nền...', 38);
          const beatInfo = await EditorLo.ProTools.detectBeatsFromFile(state.bgmFile);
          if (beatInfo && beatInfo.beats && beatInfo.beats.length >= 4) {
            const durs = [];
            for (let b = 0; b + 4 < beatInfo.beats.length; b += 4) {
              const d = Number((beatInfo.beats[b + 4] - beatInfo.beats[b]).toFixed(2));
              if (d >= 0.8 && d <= 4.5) durs.push(d);
            }
            if (durs.length >= 2) state._beatCutDurs = durs;
          }
        } catch (_) {}
      }

      // Auto-apply clean film look preset if none selected
      if (state.colorGrade.presetId === 'none' && !state.colorGrade.customLut && EditorLo.ThemePacks) {
        const pk = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'review' : state.themePackId);
        if (pk && pk.defaultLut && pk.defaultLut !== 'none') {
          state.colorGrade.presetId = pk.defaultLut;
          renderLutPresetPills();
        }
      }

      // 2. Gemini Multimodal Director v3.3 (Pass 1 Source Logger -> Pass 2 360p Video Proxy / Multi-Sheet + Audio -> Visual Judge V2!)
      const useGemini = state.geminiApiKey.trim().length > 10;
      let builtByAi = false;
      let usedModelName = '';
      if (useGemini && EditorLo.DirectorEngine) {
        let videoProxyObj = null;
        const apiKeyTrim = state.geminiApiKey.trim();
        try {
          // Ensure we have real live models fetched at least once
          if (!state.fetchedModelIds || !state.fetchedModelIds.length) {
            await autoFetchLiveModels(apiKeyTrim, true);
          }
          showBuildProgress(`2/4 · Tạo Contact Sheet đa tờ cho ${state.geminiModel}...`, 44);
          const cleanClips = valid.filter((m) => m.pinned || !(m._brollQuality && m._brollQuality.rejected));
          const aiPool = cleanClips.length ? cleanClips : valid;

          let sheetUrls = [];
          const nativeVids = aiPool.filter((m) => m.nativePath && m.type === 'video');
          if (hasNative && nativeVids.length && typeof EditorLo.NativeBridge.buildNativeContactSheets === 'function') {
            sheetUrls = await EditorLo.NativeBridge.buildNativeContactSheets(nativeVids);
          } else if (hasNative && nativeVids.length) {
            const single = await EditorLo.NativeBridge.buildNativeContactSheet(nativeVids);
            if (single) sheetUrls = [single];
          }
          if (!sheetUrls.length) {
            if (typeof EditorLo.DirectorEngine.generateContactSheets === 'function') {
              sheetUrls = await EditorLo.DirectorEngine.generateContactSheets(aiPool);
            } else {
              const s = await EditorLo.DirectorEngine.generateContactSheetDataUrl(aiPool);
              if (s) sheetUrls = [s];
            }
          }
          state._lastContactSheets = sheetUrls.slice();

          // Extract compact 12kHz speech audio so Gemini HEARS Vietnamese speech!
          let speechAudioObj = nativeSpeechAudioObj;
          if (!speechAudioObj && !state.muteOriginalAudio && state.sendAudioToAi !== false && EditorLo.AudioEngine && typeof EditorLo.AudioEngine.extractSpeechAudioForGemini === 'function') {
            showBuildProgress('2/4 · Đang nén nhẹ âm thoại (12kHz) để Gemini nghe trực tiếp...', 50);
            speechAudioObj = await EditorLo.AudioEngine.extractSpeechAudioForGemini(aiPool, speechMap, 75);
          }

          // Phase 2: On Android APK, build compact 360p H.264 Proxy MP4 & upload to Gemini File API so AI watches REAL motion!
          if (hasNative && nativeVids.length && typeof EditorLo.NativeBridge.buildAndUploadVideoProxyNative === 'function') {
            try {
              showBuildProgress('2/4 · Đang nén Proxy 360p & nạp Video cho Gemini xem chuyển động thật...', 56);
              videoProxyObj = await EditorLo.NativeBridge.buildAndUploadVideoProxyNative(nativeVids, apiKeyTrim, {
                maxTotalSec: 75,
                maxPerClipSec: 15,
                isPortrait: state.aspect !== '16:9'
              });
            } catch (_) {
              videoProxyObj = null;
            }
          }

          const gemRes = await EditorLo.DirectorEngine.callGeminiDirectorApi(
            state, apiKeyTrim, state.geminiModel, sheetUrls,
            (mName, sec, phaseLabel) => showBuildProgress(
              phaseLabel ? `2/4 · ${phaseLabel} (${sec}s)` : `2/4 · ${mName} đang dựng Blueprint... (${sec}s)`,
              66
            ),
            speechAudioObj,
            videoProxyObj
          );
          const rawJson = typeof gemRes === 'string' ? gemRes : gemRes.rawJson;
          usedModelName = typeof gemRes === 'object' && gemRes.usedModel ? gemRes.usedModel : state.geminiModel;
          if (usedModelName) { state.geminiModel = usedModelName; savePrefs(); }

          showBuildProgress('3/4 · Phối B-Roll, khớp thoại đa câu & kiểm lỗi QC...', 84);
          applyJsonPlan(rawJson);
          builtByAi = true;
        } catch (err) {
          toast(`Gemini lỗi (${err.message.slice(0, 65)}) — chuyển dựng Offline Thông minh.`, 3500);
        } finally {
          if (videoProxyObj && videoProxyObj.fileName && EditorLo.NativeBridge && typeof EditorLo.NativeBridge.deleteGeminiFileNative === 'function') {
            EditorLo.NativeBridge.deleteGeminiFileNative(videoProxyObj.fileName, apiKeyTrim).catch(() => {});
          }
        }
      }

      if (!builtByAi) {
        showBuildProgress('2/4 · Dựng Offline theo đường cong Hook → Nhịp → Kết...', 68);
        const parsed = state.noScriptMode
          ? { mode: 'empty', items: [], fillersRemoved: 0 }
          : EditorLo.DirectorEngine.parseScript(state.scriptText, { removeFillers: state.removeFillers });
        state.scenes = EditorLo.DirectorEngine.buildAutoTimeline(state, speechMap, parsed);
      }

      // 3. Tidy Up + Smart Guardrail (Dead-Weight Clean + Keywords + Event SFX Cooldown + Receipt)
      showBuildProgress('3/4 · Dọn take lặp, kiểm luật logic & tính điểm biên bản...', 92);
      if (EditorLo.SmartWorkflow && state.scenes.length) {
        const td = EditorLo.SmartWorkflow.tidyMobileScenes(state);
        if (td.ok && td.scenes.length) state.scenes = td.scenes;
      }
      if (EditorLo.SmartEditor && state.scenes.length) {
        if (builtByAi) {
          const ref = EditorLo.SmartEditor.refineMobileScenes(state.scenes, state, usedModelName || 'gemini+smart');
          state.scenes = ref.scenes;
          state._editorialReceipt = ref.receipt;
        } else {
          // Offline SmartEditor already applied logic rules; refresh receipt after tidyMobileScenes
          const prevDrop = (state._editorialReceipt && state._editorialReceipt.dropped) || [];
          const prevEng = (state._editorialReceipt && state._editorialReceipt.engine) || 'smart_mobile_v1';
          state._editorialReceipt = EditorLo.SmartEditor.computeReceipt(state.scenes, prevDrop, prevEng, state.themePackId || 'auto');
        }
      } else if (EditorLo.EditorialQC && state.scenes.length) {
        const dw = EditorLo.EditorialQC.applyDeadWeightTrimToScenes(state.scenes);
        state.scenes = dw.scenes.map((sc) => ({
          ...sc,
          keywords: EditorLo.EditorialQC.extractVietnameseKeywords(sc.subtitle || '', 2),
          sfx: state.sfxMode === 'none' ? 'none' : (sc.sfx || 'none')
        }));
      }
      state._lastAiScenes = state.scenes.map((s) => ({ ...s }));
      state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
      state.playhead = 0;

      renderSceneList();
      syncControlsFromState();
      showBuildProgress('4/4 · Hoàn tất! Đang mở Xem & Sửa...', 100);
      setTimeout(() => {
        hideBuildProgress();
        switchView('edit');
        const saved = Object.values(speechMap).reduce((a, b) => a + (b.savedSec || 0), 0);
        const usedIds = new Set(state.scenes.map((s) => s.mediaId));
        const rejCnt = valid.filter((m) => !m.pinned && m._brollQuality && m._brollQuality.rejected && !usedIds.has(m.id)).length;
        const brollCnt = state.scenes.filter((s) => s.track === 'b_roll').length;
        const modelLbl = builtByAi && usedModelName ? usedModelName : (state._beatCutDurs ? 'Smart Beat-Cut' : 'Smart Edit Engine');
        const er = state._editorialReceipt;
        if (er && typeof er.logicScore === 'number') {
          state._lastReceiptText = `${er.summaryVi} · ${modelLbl}`;
        } else {
          const rcParts = [`${state.scenes.length} cảnh (${getTotalDuration().toFixed(1)}s)`, `AI: ${modelLbl}`];
          if (saved > 0.2) rcParts.push(`cắt ${saved.toFixed(1)}s im lặng`);
          if (brollCnt > 0) rcParts.push(`phủ ${brollCnt} B-Roll`);
          if (rejCnt > 0) rcParts.push(`loại ${rejCnt} clip rung`);
          state._lastReceiptText = rcParts.join(' · ');
        }
        renderSceneList();
        toast(`Xong ${state.scenes.length} cảnh (${modelLbl})${er ? ` · Logic ${er.logicScore}/100` : ''}!`, 3500);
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
    state.scenes = state.muteOriginalAudio
      ? res.scenes.map((s) => ({ ...s, mute: true, volume: 0 }))
      : res.scenes;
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

  function drawKeyLayoutOverlay(ctx, cw, ch, sc) {
    if (!state.keyLayout || !sc || !EditorLo.EditorialQC) return;
    const isPort = cw < ch;
    const kl = EditorLo.EditorialQC.deriveKeyLayoutForScene(sc, state.scenes, state.projectName, state.mainKey);
    ctx.save();
    // 1. Main Key Top Band (~11% height)
    if (kl.mainKey) {
      const fs = Math.round(isPort ? cw * 0.046 : ch * 0.052);
      ctx.font = `800 ${fs}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = Math.min(cw * 0.84, ctx.measureText(kl.mainKey).width);
      const padX = fs * 0.65, padY = fs * 0.36;
      const cy = isPort ? ch * 0.11 : ch * 0.10;
      const rw = tw + padX * 2, rh = fs * 1.25 + padY * 2;
      const rx = (cw - rw) / 2, ry = cy - rh / 2;
      ctx.fillStyle = 'rgba(10, 12, 18, 0.84)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(rx, ry, rw, rh, fs * 0.42);
      else ctx.rect(rx, ry, rw, rh);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 214, 10, 0.55)';
      ctx.lineWidth = Math.max(1.5, fs * 0.07);
      ctx.stroke();
      ctx.fillStyle = '#FFD60A';
      ctx.fillText(kl.mainKey, cw / 2, cy, cw * 0.82);
    }
    // 2. Synced Sub Key Chip (just above subtitle band)
    if (kl.subKey) {
      const sfs = Math.round(isPort ? cw * 0.036 : ch * 0.042);
      ctx.font = `700 ${sfs}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = Math.min(cw * 0.82, ctx.measureText(kl.subKey).width);
      const padX = sfs * 0.55, padY = sfs * 0.28;
      const cy = isPort ? ch * 0.58 : ch * 0.74;
      const rw = tw + padX * 2, rh = sfs * 1.22 + padY * 2;
      const rx = (cw - rw) / 2, ry = cy - rh / 2;
      ctx.fillStyle = 'rgba(10, 132, 255, 0.22)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(rx, ry, rw, rh, 999);
      else ctx.rect(rx, ry, rw, rh);
      ctx.fill();
      ctx.strokeStyle = 'rgba(100, 210, 255, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#E0F2FE';
      ctx.fillText(kl.subKey, cw / 2, cy, cw * 0.80);
    }
    ctx.restore();
  }

  function drawSubtitleOverlay(ctx, cw, ch, sc, currentT) {
    if (sc && state.keyLayout) drawKeyLayoutOverlay(ctx, cw, ch, sc);
    if (!sc || state.captionMode === 'none') return;
    let activeTxt = sc.subtitle ? String(sc.subtitle).trim() : '';
    let activeRole = sc.textRole || 'emphasis_caption';
    let cueStart = Number(sc.start) || 0;
    let cueDur = Math.max(0.2, Number(sc.duration) || 1);

    if (Array.isArray(sc.subtitles) && sc.subtitles.length > 0) {
      const relMs = Math.max(0, (currentT - (Number(sc.start) || 0)) * 1000);
      const hitCue = sc.subtitles.find((c) => relMs >= Number(c.startMs || 0) && relMs < Number(c.endMs || 0));
      if (hitCue && hitCue.text && String(hitCue.text).trim()) {
        activeTxt = String(hitCue.text).trim();
        activeRole = hitCue.role || activeRole;
        cueStart = (Number(sc.start) || 0) + (Number(hitCue.startMs || 0) / 1000);
        cueDur = Math.max(0.2, (Number(hitCue.endMs || 0) - Number(hitCue.startMs || 0)) / 1000);
      } else if (sc.subtitles.length > 1) {
        return;
      }
    }
    if (!activeTxt) return;

    const isPort = cw < ch;
    const isBig = ['hook_title', 'chapter_title', 'price_highlight'].includes(activeRole);
    const fontSize = Math.round(isPort ? (isBig ? cw * 0.066 : cw * 0.050) : (isBig ? ch * 0.080 : ch * 0.060));
    const kwHelper = EditorLo.EditorialQC && EditorLo.EditorialQC.isKeywordWord;
    const viFont = `800 ${fontSize}px "BeVietnamPro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    // Honor 9:16 TikTok/Reels safe area (6% left + 11% right UI column => shift center slightly left)
    const safeCenterX = isPort ? cw * 0.475 : cw * 0.50;
    const safeMaxW = isPort ? cw * 0.80 : cw * 0.86;

    // v3.9 Karaoke Word-by-Word + Keyword Highlighting (#FFD60A keywords, #38BDF8 active spoken word)
    if (state.captionMode === 'karaoke_word' && !isBig) {
      const allWords = activeTxt.split(/\s+/).filter(Boolean);
      if (allWords.length) {
        const prog = Math.max(0, Math.min(0.999, (currentT - cueStart) / Math.max(0.15, cueDur)));
        const activeIdx = Math.min(allWords.length - 1, Math.floor(prog * allWords.length));
        const pageSize = 4;
        const pageStart = Math.floor(activeIdx / pageSize) * pageSize;
        const pageWords = allWords.slice(pageStart, pageStart + pageSize);
        const relActive = activeIdx - pageStart;

        ctx.save();
        ctx.font = viFont;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const spaceW = ctx.measureText(' ').width;
        const widths = pageWords.map((w) => ctx.measureText(w.toUpperCase()).width);
        const totalW = Math.min(safeMaxW, widths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, pageWords.length - 1));
        const cy = isPort ? ch * 0.69 : ch * 0.84;
        const padX = fontSize * 0.52, padY = fontSize * 0.34;
        const rx = safeCenterX - totalW / 2 - padX, ry = cy - fontSize * 0.66 - padY;
        const rw = totalW + padX * 2, rh = fontSize * 1.32 + padY * 2;
        ctx.fillStyle = 'rgba(9, 11, 16, 0.82)';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(rx, ry, rw, rh, fontSize * 0.32);
        else ctx.rect(rx, ry, rw, rh);
        ctx.fill();

        let xCur = safeCenterX - totalW / 2;
        ctx.lineWidth = Math.max(3, fontSize * 0.12);
        ctx.strokeStyle = '#000000';
        pageWords.forEach((wd, wi) => {
          const upper = wd.toUpperCase();
          const isKw = kwHelper ? kwHelper(wd, activeTxt, sc.keywords) : false;
          ctx.fillStyle = isKw ? '#FFD60A' : (wi === relActive ? '#38BDF8' : '#ffffff');
          ctx.strokeText(upper, xCur, cy);
          ctx.fillText(upper, xCur, cy);
          xCur += widths[wi] + spaceW;
        });
        ctx.restore();
        return;
      }
    }

    let txt = activeTxt;
    if (state.captionMode === '2word_upper' && !isBig && EditorLo.DirectorEngine) {
      const chunks = EditorLo.DirectorEngine.chunkCaption2Words(txt, cueStart, cueDur);
      const hit = chunks.find((ck) => currentT >= ck.start && currentT < ck.end) || chunks[0];
      if (hit) txt = hit.text;
    }
    ctx.save();
    ctx.font = viFont;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    // Balanced 2-line orphan-free Vietnamese wrap (never 1 lone word on line 2!)
    let capped = [];
    if (EditorLo.EditorialQC && typeof EditorLo.EditorialQC.balanceVietnameseCaption2Line === 'function') {
      capped = EditorLo.EditorialQC.balanceVietnameseCaption2Line(txt, isPort ? 22 : 36);
    }
    if (!capped.length || capped.some((ln) => ctx.measureText(ln).width > safeMaxW)) {
      const words = txt.split(/\s+/).filter(Boolean);
      const lines = [];
      let cur = '';
      for (const w of words) {
        const test = cur ? cur + ' ' + w : w;
        if (ctx.measureText(test).width <= safeMaxW) cur = test;
        else { if (cur) lines.push(cur); cur = w; }
      }
      if (cur) lines.push(cur);
      // Prevent lone 1-word orphan on last line
      if (lines.length >= 2) {
        const lastW = lines[lines.length - 1].split(/\s+/);
        const prevW = lines[lines.length - 2].split(/\s+/);
        if (lastW.length === 1 && prevW.length >= 3) {
          lastW.unshift(prevW.pop());
          lines[lines.length - 2] = prevW.join(' ');
          lines[lines.length - 1] = lastW.join(' ');
        }
      }
      capped = lines.slice(0, 2);
    }

    const lh = fontSize * 1.32, bh = capped.length * lh;
    const mw = capped.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);
    const cy = isBig ? (isPort ? ch * 0.21 : ch * 0.20) : (isPort ? ch * 0.69 : ch * 0.84);

    const padX = fontSize * 0.52, padY = fontSize * 0.30;
    const rx = safeCenterX - mw / 2 - padX, ry = cy - bh / 2 - padY, rw = mw + padX * 2, rh = bh + padY * 2;
    ctx.fillStyle = 'rgba(9, 11, 16, 0.80)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(rx, ry, rw, rh, fontSize * 0.32);
    else ctx.rect(rx, ry, rw, rh);
    ctx.fill();

    ctx.lineWidth = Math.max(3, fontSize * 0.11);
    ctx.strokeStyle = '#000000';
    const spaceW = ctx.measureText(' ').width;
    capped.forEach((ln, idx) => {
      const y = (cy - bh / 2) + (idx + 0.5) * lh;
      const lWords = ln.split(/\s+/).filter(Boolean);
      const lTotal = lWords.reduce((s, w, wi) => s + ctx.measureText(w).width + (wi ? spaceW : 0), 0);
      let xCur = safeCenterX - lTotal / 2;
      lWords.forEach((wd) => {
        const isKw = !isBig && kwHelper ? kwHelper(wd, activeTxt, sc.keywords) : false;
        ctx.fillStyle = isBig || isKw ? '#FFD60A' : '#ffffff';
        ctx.strokeText(wd, xCur, y);
        ctx.fillText(wd, xCur, y);
        xCur += ctx.measureText(wd).width + spaceW;
      });
    });
    ctx.restore();
  }

  let _splitTempCanvas = null;
  let _smoothTempCanvas = null;

  function _drawCoverIntoRect(ctx, el, dx, dy, dw, dh, zoom = 1.0) {
    const sw = el.videoWidth || el.naturalWidth || el.width || dw;
    const sh = el.videoHeight || el.naturalHeight || el.height || dh;
    if (!sw || !sh) return;
    const sc = Math.max(dw / sw, dh / sh) * Math.max(1.0, zoom);
    const rw = sw * sc, rh = sh * sc;
    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, dy, dw, dh);
    ctx.clip();
    ctx.drawImage(el, dx + (dw - rw) / 2, dy + (dh - rh) / 2, rw, rh);
    ctx.restore();
  }

  function renderSceneToCanvas(targetCanvas, srcEl, sc, currentT, includeSubtitles = true, splitBotEl = null) {
    const ctx = targetCanvas.getContext('2d');
    const cw = targetCanvas.width, ch = targetCanvas.height;
    const zoom = sc ? (sc.zoom || 1.0) : 1.0;

    // v3.9 Split-Screen 9:16 layout: top 50% = B-Roll, bottom 50% = A-Roll speaker + crisp 4px divider!
    const useSplit = Boolean(
      state.layoutMode === 'split_916'
      && state.aspect === '9:16'
      && ch > cw
      && sc
      && sc.track === 'b_roll'
    );
    if (useSplit) {
      const halfH = Math.round(ch / 2);
      if (!_splitTempCanvas) _splitTempCanvas = document.createElement('canvas');
      if (_splitTempCanvas.width !== cw || _splitTempCanvas.height !== ch) {
        _splitTempCanvas.width = cw; _splitTempCanvas.height = ch;
      }
      const sctx = _splitTempCanvas.getContext('2d');
      sctx.fillStyle = '#07080b';
      sctx.fillRect(0, 0, cw, ch);
      _drawCoverIntoRect(sctx, srcEl, 0, 0, cw, halfH, zoom);

      let botEl = splitBotEl;
      if (!botEl && sc.audioMediaId) {
        const aMed = state.media.find((m) => m.id === sc.audioMediaId);
        if (aMed) {
          if (aMed.type === 'image' && aMed.imgEl) botEl = aMed.imgEl;
          else if (aMed._thumbImg && aMed._thumbImg.complete && aMed._thumbImg.naturalWidth > 0) botEl = aMed._thumbImg;
          else if (aMed.thumbUrl || aMed.thumb) {
            if (!aMed._thumbImg) {
              const ti = new Image();
              ti.onload = () => { if (state.activeView === 'edit') drawCurrentFrame(); };
              ti.src = aMed.thumbUrl || aMed.thumb;
              aMed._thumbImg = ti;
            }
          }
        }
      }
      if (botEl) {
        _drawCoverIntoRect(sctx, botEl, 0, halfH, cw, ch - halfH, 1.0);
      } else {
        _drawCoverIntoRect(sctx, srcEl, 0, halfH, cw, ch - halfH, 1.08);
      }
      sctx.fillStyle = 'rgba(0, 0, 0, 0.88)';
      sctx.fillRect(0, halfH - 2, cw, 4);
      EditorLo.ColorLutEngine.renderGradedFrame(targetCanvas, _splitTempCanvas, state.colorGrade, state.bypassColor, 1.0, 'cover');
    } else {
      EditorLo.ColorLutEngine.renderGradedFrame(targetCanvas, srcEl, state.colorGrade, state.bypassColor, zoom, 'cover');
    }

    // v3.9 (C5) Subtle natural skin-preserving smoothing pass (never plastic!)
    if (state.skinSmooth && !state.bypassColor) {
      if (!_smoothTempCanvas) _smoothTempCanvas = document.createElement('canvas');
      if (_smoothTempCanvas.width !== cw || _smoothTempCanvas.height !== ch) {
        _smoothTempCanvas.width = cw; _smoothTempCanvas.height = ch;
      }
      const smCtx = _smoothTempCanvas.getContext('2d');
      smCtx.save();
      smCtx.filter = 'blur(1.2px) brightness(1.02)';
      smCtx.drawImage(targetCanvas, 0, 0);
      smCtx.restore();
      ctx.save();
      ctx.globalAlpha = 0.24;
      ctx.drawImage(_smoothTempCanvas, 0, 0);
      ctx.restore();
    }

    if (includeSubtitles && sc) drawSubtitleOverlay(ctx, cw, ch, sc, currentT);
  }

  function drawCurrentFrame() {
    const canvas = $('previewCanvas'), ctx = canvas.getContext('2d'), vid = $('hiddenVideo');
    const sc = getActiveSceneAt(state.playhead);
    const media = sc ? (state.media.find((m) => m.id === sc.mediaId) || state.media[0]) : state.media[0];
    if (!media) {
      ctx.fillStyle = '#07080b'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#64748b'; ctx.font = '600 16px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Chưa có video - vào tab Dựng để bắt đầu', canvas.width / 2, canvas.height / 2);
      return;
    }
    let srcEl = media.type === 'image' ? media.imgEl : (vid.readyState >= 2 && vid.videoWidth > 0 ? vid : null);
    if (!srcEl && (media.thumbUrl || media.thumb)) {
      if (!media._thumbImg) {
        const ti = new Image();
        ti.onload = () => { media._thumbReady = true; drawCurrentFrame(); };
        ti.src = media.thumbUrl || media.thumb;
        media._thumbImg = ti;
      }
      if (media._thumbImg && media._thumbImg.complete && media._thumbImg.naturalWidth > 0) {
        srcEl = media._thumbImg;
      }
    }
    if (srcEl) {
      renderSceneToCanvas(canvas, srcEl, sc, state.playhead, true);
      if (!_previewLastCanvas) _previewLastCanvas = document.createElement('canvas');
      if (_previewLastCanvas.width !== canvas.width || _previewLastCanvas.height !== canvas.height) {
        _previewLastCanvas.width = canvas.width; _previewLastCanvas.height = canvas.height;
      }
      _previewLastCanvas.getContext('2d').drawImage(canvas, 0, 0);
    } else if (_previewLastCanvas && _previewLastCanvas.width === canvas.width) {
      ctx.drawImage(_previewLastCanvas, 0, 0);
    } else {
      ctx.fillStyle = '#0b0c10'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (sc) drawSubtitleOverlay(ctx, canvas.width, canvas.height, sc, state.playhead);
    }
    // v3.9 Upgraded 9:16 Safe-Zone HUD (8% top, 22% bottom, 11% right TikTok UI column, 6% left)
    if (state.safeZone916 && state.aspect === '9:16') {
      const cw = canvas.width, ch = canvas.height;
      const topH = Math.round(ch * 0.08);
      const botH = Math.round(ch * 0.22);
      const leftW = Math.round(cw * 0.06);
      const rightW = Math.round(cw * 0.11);
      ctx.save();
      ctx.fillStyle = 'rgba(255, 69, 58, 0.22)';
      ctx.fillRect(0, 0, cw, topH);
      ctx.fillRect(0, ch - botH, cw, botH);
      ctx.fillRect(0, topH, leftW, ch - topH - botH);
      ctx.fillRect(cw - rightW, topH, rightW, ch - topH - botH);
      ctx.strokeStyle = 'rgba(255, 105, 97, 0.78)';
      ctx.lineWidth = Math.max(1.5, cw * 0.003);
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(leftW, topH, cw - leftW - rightW, ch - topH - botH);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
      ctx.font = `700 ${Math.max(10, Math.round(cw * 0.024))}px "BeVietnamPro", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('8% TOP', cw / 2, topH / 2);
      ctx.fillText('22% CAPTION / CTA', cw / 2, ch - botH / 2);
      ctx.save();
      ctx.translate(cw - rightW / 2, ch * 0.45);
      ctx.rotate(Math.PI / 2);
      ctx.fillText('11% UI', 0, 0);
      ctx.restore();
      ctx.restore();
    }
  }

  function syncVoiceAudio(sc, shouldPlay, forceSeek) {
    const aud = $('hiddenVoiceAudio');
    if (!aud) return;
    const useSeparateAudio = Boolean(sc && sc.audioMediaId && sc.audioMediaId !== sc.mediaId);
    const shouldMute = Boolean(state.mutedPreview || state.muteOriginalAudio || (sc && sc.mute));
    if (!useSeparateAudio) {
      if (!aud.paused) aud.pause();
      return;
    }
    const audMedia = state.media.find((m) => m.id === sc.audioMediaId);
    if (!audMedia || !audMedia.objectUrl) {
      if (!aud.paused) aud.pause();
      return;
    }
    const baseOff = Number(sc.audioSourceStart != null ? sc.audioSourceStart : (sc.sourceStart || 0));
    const desiredAud = Math.max(0, Math.min((audMedia.duration || 10) - 0.06, baseOff + Math.max(0, state.playhead - sc.start)));
    state.desiredAudioSec = desiredAud;
    aud.muted = shouldMute;
    if (state.loadedAudioUrl !== audMedia.objectUrl) {
      state.loadedAudioUrl = audMedia.objectUrl;
      aud.onloadedmetadata = () => {
        if (state.loadedAudioUrl !== audMedia.objectUrl) return;
        try { aud.currentTime = Math.max(0, state.desiredAudioSec); } catch (_) {}
        if (state.isPlaying) aud.play().catch(() => {});
      };
      aud.src = audMedia.objectUrl;
      aud.load();
      return;
    }
    if (aud.readyState >= 1 && (forceSeek || Math.abs((aud.currentTime || 0) - desiredAud) > 0.35)) {
      try { aud.currentTime = desiredAud; } catch (_) {}
    }
    if (shouldPlay && aud.readyState >= 1 && aud.paused) {
      aud.play().catch(() => {});
    } else if (!shouldPlay && !aud.paused) {
      aud.pause();
    }
  }

  function syncVideoSourceAndDraw(forceSeek = false) {
    const vid = $('hiddenVideo'), sc = getActiveSceneAt(state.playhead);
    const media = sc ? (state.media.find((m) => m.id === sc.mediaId) || state.media[0]) : state.media[0];
    const total = getTotalDuration();
    $('timeReadout').textContent = `${fmtTime(state.playhead)} / ${fmtTime(total)}`;
    $('rngScrub').value = total > 0 ? Math.round((state.playhead / total) * 1000) : 0;
    const useSeparateAudio = Boolean(sc && sc.audioMediaId && sc.audioMediaId !== sc.mediaId);
    syncVoiceAudio(sc, state.isPlaying, forceSeek);
    if (!media || media.type === 'image') { if (!vid.paused) vid.pause(); drawCurrentFrame(); return; }
    const desired = sc ? Math.max(0, Math.min((media.duration || 10) - 0.06, sc.sourceStart + (state.playhead - sc.start))) : Math.max(0, Math.min((media.duration || 10) - 0.06, state.playhead));
    state.desiredVideoSec = desired;
    const shouldMuteVid = Boolean(useSeparateAudio || state.mutedPreview || state.muteOriginalAudio || (sc && sc.mute));
    if (state.loadedVideoUrl !== media.objectUrl) {
      state.loadedVideoUrl = media.objectUrl;
      vid.muted = shouldMuteVid;
      vid.onloadeddata = () => {
        if (state.loadedVideoUrl !== media.objectUrl) return;
        try { vid.currentTime = Math.max(0, state.desiredVideoSec); } catch (_) {}
        if (state.isPlaying) vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); });
        drawCurrentFrame();
      };
      vid.src = media.objectUrl; vid.load();
    } else {
      vid.muted = shouldMuteVid;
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
    $('btnPlayPause').textContent = '⏸';
    const vid = $('hiddenVideo'), curSc = getActiveSceneAt(state.playhead);
    const useSeparateAudio = Boolean(curSc && curSc.audioMediaId && curSc.audioMediaId !== curSc.mediaId);
    vid.muted = Boolean(useSeparateAudio || state.mutedPreview || state.muteOriginalAudio || (curSc && curSc.mute));
    if (vid.src) vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); });
    syncVoiceAudio(curSc, true, true);
    state.rafId = requestAnimationFrame(tickPlay);
  }

  function stopPlayback() {
    state.isPlaying = false;
    $('btnPlayPause').textContent = '▶';
    if (state.rafId) cancelAnimationFrame(state.rafId);
    const vid = $('hiddenVideo'); if (vid && !vid.paused) vid.pause();
    const aud = $('hiddenVoiceAudio'); if (aud && !aud.paused) aud.pause();
  }

  /* ---- Reorderable Storyboard Scene List ---- */
  function moveScene(idx, delta) {
    const target = idx + delta;
    if (target < 0 || target >= state.scenes.length) return;
    pushUndo('Đổi thứ tự cảnh');
    const arr = state.scenes.slice();
    const tmp = arr[idx]; arr[idx] = arr[target]; arr[target] = tmp;
    state.scenes = EditorLo.AIAgent.repackTimeline(arr);
    renderSceneList(); syncVideoSourceAndDraw(true);
  }

  function openSceneEditor(sc) {
    if (!sc) return;
    state.selectedSceneId = sc.id;
    state.editingSceneId = sc.id;
    state.playhead = sc.start;
    syncVideoSourceAndDraw(true);
    renderSceneList();
    const idx = state.scenes.indexOf(sc) + 1;
    $('lblEditSceneTitle').textContent = `Chỉnh sửa Cảnh #${idx}${sc.locked ? ' 🔒' : ''}`;
    $('inpScSub').value = sc.subtitle || '';
    $('inpScDur').value = Number(sc.duration || 2).toFixed(1);
    $('inpScSrc').value = Number(sc.sourceStart || 0).toFixed(1);
    const zPct = Math.round(Math.max(100, Math.min(115, (Number(sc.zoom) || 1.0) * 100)));
    $('rngScZoom').value = zPct;
    $('valScZoom').textContent = (zPct / 100).toFixed(2) + 'x';
    $('selScSfx').value = sc.sfx || 'none';
    $('selScTrans').value = sc.transition || 'none';
    $('chkScMute').checked = Boolean(state.muteOriginalAudio || sc.mute);
    if ($('chkScLock')) $('chkScLock').checked = Boolean(sc.locked);
    openSheet('sheetScene');
  }

  function toggleSceneLock(sid) {
    const sc = state.scenes.find((x) => x.id === sid);
    if (!sc) return;
    sc.locked = !sc.locked;
    renderSceneList();
    toast(sc.locked ? '🔒 Đã khóa cảnh (AI Agent sẽ giữ nguyên cảnh này)!' : '🔓 Đã mở khóa cảnh.');
  }

  function renderSceneList() {
    const box = $('sceneList');
    const strip = $('sceneFilmstrip');
    const receipt = $('aiReceiptBar');
    const total = getTotalDuration();
    $('lblSceneStats').textContent = `(${state.scenes.length} cảnh · ${total.toFixed(1)}s)`;
    refreshExportFeatureTags();

    if (receipt) {
      if (state._lastReceiptText && state.scenes.length) {
        $('aiReceiptText').textContent = state._lastReceiptText;
        receipt.classList.add('show');
      } else {
        receipt.classList.remove('show');
      }
    }
    const mDet = $('mobileReceiptDetails');
    const mDetBody = $('mobileReceiptBody');
    const mDetTitle = $('mobileReceiptTitle');
    const er = state._editorialReceipt;
    if (mDet && mDetBody && er && state.scenes.length && ((er.cuts && er.cuts.length) || (er.dropped && er.dropped.length))) {
      const bk = er.breakdown || {};
      if (mDetTitle) mDetTitle.textContent = `Biên bản dựng (Logic ${er.logicScore}/100 · Hook ${bk.hook || '-'} · B-roll ${bk.brollMatch || '-'})`;
      const lines = (er.cuts || []).slice(0, 20).map((c) => (
        `<div><strong style="color:var(--ink);">#${c.index} [${escapeHtml(String(c.role || '').toUpperCase())}]</strong> (${c.startS}s, ${c.durS}s): ${escapeHtml(c.reason || '')}</div>`
      ));
      if (er.dropped && er.dropped.length) {
        lines.push(`<div style="margin-top:3px;padding-top:3px;border-top:1px solid var(--border);color:#f59e0b;font-weight:600;">Đã tự loại (${er.dropped.length}):</div>`);
        er.dropped.slice(0, 8).forEach((d) => {
          lines.push(`<div>✕ <strong>${escapeHtml(d.clip || '')}</strong>: ${escapeHtml(d.reason || '')}</div>`);
        });
      }
      mDetBody.innerHTML = lines.join('');
      mDet.style.display = 'block';
    } else if (mDet) {
      mDet.style.display = 'none';
    }

    const isFilm = state.sceneViewMode !== 'list';
    if (strip) strip.style.display = isFilm ? 'flex' : 'none';
    if (box) box.style.display = isFilm ? 'none' : 'flex';

    if (!state.scenes.length) {
      if (strip) strip.innerHTML = '<div class="sub-text">Chưa có cảnh nào - sang tab Dựng để bắt đầu.</div>';
      if (box) box.innerHTML = '<div class="sub-text">Chưa có cảnh nào - sang tab Dựng để bắt đầu.</div>';
      return;
    }

    const mMap = new Map(state.media.map((m) => [m.id, m]));
    const ROLE_LABELS = { hook: 'HOOK', value: 'VALUE', proof: 'DEMO', context: 'INTRO', cta: 'CTA', ending: 'END', broll: 'B-ROLL' };

    if (strip) {
      strip.innerHTML = state.scenes.map((sc, i) => {
        const m = mMap.get(sc.mediaId);
        const isB = sc.track === 'b_roll';
        const dur = Math.max(0.4, Number(sc.duration) || 1.5);
        const pxW = Math.round(Math.max(102, Math.min(172, dur * 36)));
        const thumb = (m && m.thumbUrl) || './icons/icon-192.png';
        const rawRole = String(sc.storyRole || '').toLowerCase();
        const roleTxt = isB ? 'B-ROLL' : (ROLE_LABELS[rawRole] || (rawRole ? rawRole.toUpperCase() : ''));
        const badgeLabel = `#${i + 1} ${isB ? 'B' : 'A'}${roleTxt ? ' · ' + roleTxt : ''}`;
        return `
          <div class="film-tile ${isB ? 'track-b' : 'track-a'} ${sc.id === state.selectedSceneId ? 'active' : ''}" data-sid="${sc.id}" style="width:${pxW}px;">
            <img src="${thumb}" alt="" />
            <div class="film-tile-grad"></div>
            <div class="film-tile-top">
              <span class="film-badge ${isB ? 'broll' : ''}">${escapeHtml(badgeLabel)}</span>
              <button type="button" class="film-lock-btn ${sc.locked ? 'locked' : ''}" data-lock-sid="${sc.id}" title="Khóa/Mở khóa cảnh">${sc.locked ? '🔒' : '🔓'}</button>
            </div>
            <div class="film-tile-bot">
              <div class="film-sub">${escapeHtml(sc.subtitle || (m ? m.name : 'Cảnh ' + (i + 1)))}</div>
              <div class="film-dur">${dur.toFixed(1)}s${(state.muteOriginalAudio || sc.mute) ? ' · 🔇' : ''}</div>
            </div>
          </div>`;
      }).join('');

      strip.querySelectorAll('button[data-lock-sid]').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleSceneLock(b.dataset.lockSid);
      }));
      strip.querySelectorAll('.film-tile').forEach((tile) => tile.addEventListener('click', () => {
        const sc = state.scenes.find((x) => x.id === tile.dataset.sid);
        if (sc) openSceneEditor(sc);
      }));
    }

    box.innerHTML = state.scenes.map((sc, i) => {
      const m = mMap.get(sc.mediaId);
      const isB = sc.track === 'b_roll';
      const zoomTag = Number(sc.zoom || 1) > 1.005 ? ` · ${Number(sc.zoom).toFixed(2)}x` : '';
      const whyLine = sc.editReason ? `<div class="scene-meta" style="color:var(--accent);opacity:0.9;">${escapeHtml(sc.editReason)}</div>` : '';
      return `
        <div class="scene-row ${sc.id === state.selectedSceneId ? 'active' : ''}" data-sid="${sc.id}">
          <span class="scene-badge ${isB ? 'broll' : ''}">#${i + 1} ${isB ? 'B' : 'A'}</span>
          <div class="scene-main">
            <div class="scene-sub">${sc.locked ? '🔒 ' : ''}${escapeHtml(sc.subtitle || (m ? m.name : 'Cảnh ' + (i + 1)))}</div>
            <div class="scene-meta">${escapeHtml(m ? m.name : '')} · ${fmtTime(sc.start)} (${Number(sc.duration).toFixed(1)}s)${zoomTag}${(state.muteOriginalAudio || sc.mute) ? ' · 🔇' : ''}${sc.sfx && sc.sfx !== 'none' ? ' · ' + escapeHtml(sc.sfx) : ''}</div>
            ${whyLine}
          </div>
          <div class="scene-acts">
            <button class="mini-act ${sc.locked ? 'locked' : ''}" data-lock-sid="${sc.id}" title="Khóa cảnh">${sc.locked ? '🔒' : '🔓'}</button>
            <button class="mini-act" data-mv-up="${i}" title="Đưa lên">↑</button>
            <button class="mini-act" data-mv-dn="${i}" title="Đưa xuống">↓</button>
          </div>
        </div>`;
    }).join('');

    box.querySelectorAll('button[data-lock-sid]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); toggleSceneLock(b.dataset.lockSid); }));
    box.querySelectorAll('button[data-mv-up]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); moveScene(parseInt(b.dataset.mvUp, 10), -1); }));
    box.querySelectorAll('button[data-mv-dn]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); moveScene(parseInt(b.dataset.mvDn, 10), 1); }));

    box.querySelectorAll('.scene-row').forEach((row) => row.addEventListener('click', () => {
      const sc = state.scenes.find((x) => x.id === row.dataset.sid);
      if (sc) openSceneEditor(sc);
    }));
    refreshMobileQcPill();
  }

  /* ---- AI Agent Chat ---- */
  function renderChatLog() {
    const box = $('chatLog');
    if (!box) return;
    box.innerHTML = state.chatLog.slice(-6).map((c) => `<div class="chat-msg ${c.role === 'user' ? 'user' : ''}">${escapeHtml(c.text)}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  function applyTimestampFeedbackMobile(scenes, rawCmd) {
    const list = Array.isArray(scenes) ? scenes.map((s) => ({ ...s })) : [];
    const cmd = String(rawCmd || '').trim();
    const low = cmd.toLowerCase();
    if (!list.length || !cmd) return { matched: false, ok: false };

    let targetIdx = -1;
    const mSc = low.match(/(?:cảnh|canh|scene)\s*#?(\d+)/);
    const mSec = low.match(/(?:giây|giay|sec)\s*(\d+(?:[.,]\d+)?)/);
    if (mSc) {
      targetIdx = parseInt(mSc[1], 10) - 1;
    } else if (mSec) {
      const tSec = parseFloat(mSec[1].replace(',', '.'));
      targetIdx = list.findIndex((s) => tSec >= Number(s.start || 0) && tSec < Number(s.start || 0) + Number(s.duration || 0));
    } else {
      return { matched: false, ok: false };
    }
    if (targetIdx < 0 || targetIdx >= list.length) {
      return { matched: true, ok: false, reply: 'Không tìm thấy cảnh tương ứng trên Timeline.' };
    }

    const sc = list[targetIdx];
    let reply = '';
    if (/(?:xóa|xoa|bỏ|delete|remove)/.test(low)) {
      if (sc.locked) return { matched: true, ok: false, reply: `Cảnh #${targetIdx + 1} đang khóa.` };
      list.splice(targetIdx, 1);
      reply = `Đã xóa Cảnh #${targetIdx + 1} và dồn khít Timeline.`;
    } else if (/(?:cắt|cat|rút|rut|trim)/.test(low)) {
      const mAmt = low.match(/(?:bớt|bot|rút|rut|giảm|giam|trim)\s*(\d+(?:[.,]\d+)?)\s*(?:s|giây|giay)?/);
      const trimSec = mAmt ? parseFloat(mAmt[1].replace(',', '.')) : 1.0;
      const oldDur = Number(sc.duration || 1.5);
      const newDur = Number(Math.max(0.45, oldDur - trimSec).toFixed(2));
      sc.duration = newDur;
      reply = `Đã cắt bớt ${(oldDur - newDur).toFixed(1)}s khỏi Cảnh #${targetIdx + 1} (còn ${newDur}s).`;
    } else if (/(?:đổi chữ|doi chu|sửa chữ|sua chu)/.test(low)) {
      const mTxt = cmd.match(/(?:đổi chữ|doi chu|sửa chữ|sua chu)\s+(.+)$/i);
      if (!mTxt) return { matched: true, ok: false, reply: 'Hãy ghi nội dung chữ mới sau "đổi chữ".' };
      const newSub = mTxt[1].trim().replace(/^["']|["']$/g, '');
      sc.subtitle = newSub;
      reply = `Đã đổi chữ Cảnh #${targetIdx + 1} thành: "${newSub}"`;
    } else {
      return { matched: false, ok: false };
    }

    // Repack start times contiguously
    let cur = 0;
    for (const s of list) {
      s.start = Number(cur.toFixed(2));
      cur += Math.max(0.4, Number(s.duration) || 1.0);
    }
    return { matched: true, ok: true, scenes: list, reply, focusStart: list[Math.min(targetIdx, Math.max(0, list.length - 1))]?.start || 0 };
  }
  EditorLo.applyTimestampFeedbackMobile = applyTimestampFeedbackMobile;

  async function sendChatCommand(rawIn) {
    const txt = String(rawIn || $('inputChat').value || '').trim();
    if (!txt) return;
    $('inputChat').value = '';
    state.chatLog.push({ role: 'user', text: txt });
    renderChatLog();

    // v3.9 Instant structured timestamped feedback ("Cảnh 2 cắt bớt 1s", "Cảnh 3 xóa", "Cảnh 1 đổi chữ ...", "Giây 5 xóa cảnh")
    if (state.scenes.length) {
      const fb = applyTimestampFeedbackMobile(state.scenes, txt);
      if (fb.matched) {
        if (fb.ok) {
          pushUndo('Trước lệnh: ' + txt.slice(0, 20));
          state.scenes = fb.scenes;
          state.playhead = Math.min(fb.focusStart || 0, getTotalDuration());
          renderSceneList();
          syncVideoSourceAndDraw(true);
          if (EditorLo.EditorialQC && $('mobileQcBar') && $('mobileQcBar').style.display === 'flex') {
            renderMobileQcBar(EditorLo.EditorialQC.runMobileTimelineQc(state.scenes, state.media, state));
          }
          toast(fb.reply);
        }
        state.chatLog.push({ role: 'ai', text: fb.reply });
        renderChatLog();
        return;
      }
    }

    if (state.geminiApiKey.trim().length > 10 && state.scenes.length && EditorLo.AIAgent) {
      state.chatLog.push({ role: 'ai', text: `AI Agent (${state.geminiModel}) đang sửa timeline...` });
      renderChatLog();
      try {
        pushUndo('Trước lệnh: ' + txt.slice(0, 20));
        const res = await EditorLo.AIAgent.callGeminiAgentEdit(state, txt);
        state.scenes = state.muteOriginalAudio ? res.planRes.scenes.map((s) => ({ ...s, mute: true, volume: 0 })) : res.planRes.scenes;
        state.selectedSceneId = state.scenes[0] ? state.scenes[0].id : null;
        state.playhead = 0;
        renderSceneList(); syncVideoSourceAndDraw(true);
        state.chatLog[state.chatLog.length - 1] = { role: 'ai', text: res.reply };
        renderChatLog();
        toast('AI Agent đã sửa xong Timeline!');
        return;
      } catch (err) {
        state.chatLog[state.chatLog.length - 1] = { role: 'ai', text: `Gemini lỗi (${err.message.slice(0, 45)}) - dùng Agent cục bộ...` };
        renderChatLog();
      }
    }

    if (EditorLo.AIAgent) {
      const loc = EditorLo.AIAgent.runLocalAgentEdit(state, txt);
      if (loc.mutatedTimeline) {
        pushUndo('Trước lệnh: ' + txt.slice(0, 20));
        state.scenes = loc.scenes; state.playhead = 0;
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

  /* ---- HERO EXPORT v3.9: HARDWARE MEDIA3 / WEBCODECS 1080P (+ DUAL NO-SFX & SPLIT-9:16!) ---- */
  async function exportVideoOutput(opts = {}) {
    if (state.isExporting) return;
    if (!state.scenes.length) {
      if (!state.media.length) return toast('Chọn video ở tab Dựng trước!');
      await runAutoEdit();
    }
    if (!state.scenes.length) return;
    stopPlayback();
    switchView('edit');

    const disableSfx = Boolean(opts && opts.disableSfx);
    const wantDualSecond = !disableSfx && Boolean(state.dualNoSfx) && !(opts && opts._isSecondPass);
    state.isExporting = true;
    state.exportAbortRef = { canceled: false };
    $('btnExportMain').disabled = true;
    $('btnTopExport').disabled = true;
    $('exportProgWrap').classList.add('show');
    $('exportProgFill').style.width = '5%';
    $('exportProgText').textContent = disableSfx ? 'Đang xuất bản không SFX (_no_sfx)...' : 'Đang chuẩn bị âm thanh BGM/SFX & bộ lọc màu...';

    const mMap = new Map(state.media.map((m) => [m.id, m]));
    const is1080 = state.exportQuality !== '720p';
    const outW = state.aspect === '9:16' ? (is1080 ? 1080 : 720) : (state.aspect === '1:1' ? (is1080 ? 1080 : 720) : (is1080 ? 1920 : 1280));
    const outH = state.aspect === '9:16' ? (is1080 ? 1920 : 1280) : (state.aspect === '1:1' ? (is1080 ? 1080 : 720) : (is1080 ? 1080 : 720));
    const totalDur = getTotalDuration();

    try {
      const allHaveNativePath = state.scenes.every((sc) => {
        const m = mMap.get(sc.mediaId);
        return Boolean(m && m.nativePath);
      });

      if (EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3() && allHaveNativePath) {
        try {
          let bgmSfxPath = '';
          const effState = disableSfx ? { ...state, sfxMode: 'none', enableSfx: false } : state;
          if (EditorLo.AudioEngine && typeof EditorLo.AudioEngine.buildMasterBgmSfxWav === 'function') {
            const stem = await EditorLo.AudioEngine.buildMasterBgmSfxWav(state.scenes, totalDur, effState);
            if (stem && stem.wavBlob) {
              $('exportProgText').textContent = `Đang nạp track Nhạc nền${stem.sfxPlaced ? ' + ' + stem.sfxPlaced + ' SFX canh đỉnh' : ''}...`;
              $('exportProgFill').style.width = '12%';
              bgmSfxPath = await EditorLo.NativeBridge.writeTempAudioBlob(stem.wavBlob, `master_${Date.now() % 100000}.wav`);
            }
          }

          const colorParams = EditorLo.ColorLutEngine && typeof EditorLo.ColorLutEngine.computeMedia3ColorParams === 'function'
            ? EditorLo.ColorLutEngine.computeMedia3ColorParams(state.colorGrade)
            : null;

          $('exportProgText').textContent = `🚀 Đang xuất Media3 GPU (${outW}×${outH} H.264)...`;
          const payload = {
            projectName: (state.projectName || 'EditorLo_Mobile') + (disableSfx ? '_no_sfx' : ''),
            width: outW,
            height: outH,
            burnSubtitles: Boolean(state.burnSubMobile && state.captionMode !== 'none'),
            muteAllAudio: Boolean(state.muteOriginalAudio),
            bgmSfxPath,
            color: colorParams,
            scenes: state.scenes.map((sc) => {
              const m = mMap.get(sc.mediaId);
              const am = (sc.audioMediaId && mMap.get(sc.audioMediaId)) || m;
              return {
                nativePath: m.nativePath,
                type: m.type,
                sourceStart: Number(sc.sourceStart) || 0,
                duration: Number(sc.duration) || 2.0,
                mediaDuration: Number(m.duration) || 10.0,
                audioNativePath: am && am.nativePath ? am.nativePath : m.nativePath,
                audioSourceStart: Number(sc.audioSourceStart != null ? sc.audioSourceStart : sc.sourceStart) || 0,
                audioMediaDuration: Number(am && am.duration ? am.duration : m.duration) || 10.0,
                zoom: Number(sc.zoom) || 1.0,
                mute: Boolean(state.muteOriginalAudio || sc.mute),
                subtitle: sc.subtitle || '',
                subtitles: Array.isArray(sc.subtitles) ? sc.subtitles : [],
                textRole: sc.textRole || 'emphasis_caption'
              };
            })
          };

          const res = await EditorLo.NativeBridge.exportNativeMedia3(payload, (pct) => {
            $('exportProgFill').style.width = `${Math.max(12, Math.min(99, pct))}%`;
            $('exportProgText').textContent = `🚀 Media3 GPU 1080p đang xuất... ${pct}%`;
          });

          if (res && res.ok) {
            $('exportProgFill').style.width = '100%';
            $('exportProgText').textContent = `Hoàn tất! Đã lưu Thư viện (Movies/EditorLo/${res.fileName})`;
            toast(disableSfx ? 'Đã xuất bản không SFX vào Thư viện!' : 'Đã xuất MP4 1080p (Màu + Zoom + Nhạc/SFX) vào Thư viện!');
            if (res.galleryUri && !wantDualSecond) {
              await EditorLo.NativeBridge.shareNativeVideoUri(res.galleryUri, 'Mở video trong CapCut');
            }
            if (wantDualSecond) {
              state.isExporting = false;
              setTimeout(() => exportVideoOutput({ disableSfx: true, _isSecondPass: true }), 250);
            }
            return;
          }
        } catch (nativeErr) {
          toast(`Media3 gặp lỗi (${String(nativeErr.message || nativeErr).slice(0, 50)}) - chuyển sang bộ xuất Web...`);
        }
      }

      // Fallback Web Full-HD Exporter (WebCodecs + MediaRecorder)
      const webState = {
        ...state,
        sfxMode: disableSfx ? 'none' : state.sfxMode,
        enableSfx: disableSfx ? false : state.enableSfx,
        scenes: state.muteOriginalAudio ? state.scenes.map((s) => ({ ...s, mute: true, volume: 0 })) : state.scenes
      };
      const rendered = await EditorLo.MobileExporter.renderVideoOnDevice(
        webState,
        (canvas, srcEl, sc, tSec, burn, splitBotVid) => renderSceneToCanvas(canvas, srcEl, sc, tSec, burn, splitBotVid),
        {
          quality: state.exportQuality || '1080p',
          burnSubtitles: state.burnSubMobile && state.captionMode !== 'none',
          disableSfx,
          abortRef: state.exportAbortRef,
          onProgress: (pct, cur, tot) => {
            $('exportProgFill').style.width = `${pct}%`;
            $('exportProgText').textContent = `${disableSfx ? '[Không SFX] ' : ''}Đang xuất cảnh ${cur}/${tot}... ${pct}%`;
          }
        }
      );

      const safe = (state.projectName || 'EditorLo_Mobile').replace(/[<>:"/\\|?*]+/g, '_');
      const fileName = `${safe}_${state.exportQuality}${disableSfx ? '_no_sfx' : ''}.${rendered.ext}`;
      if (wantDualSecond) {
        setTimeout(() => exportVideoOutput({ disableSfx: true, _isSecondPass: true }), 300);
      }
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

  /* ---- Saved Projects (Tab 3) ---- */
  function readSavedProjects() {
    try { return JSON.parse(localStorage.getItem(SAVED_PROJ_KEY) || '[]') || []; } catch (_) { return []; }
  }
  function writeSavedProjects(list) {
    try { localStorage.setItem(SAVED_PROJ_KEY, JSON.stringify(list.slice(0, 15))); } catch (_) {}
  }

  function renderSavedProjects() {
    const box = $('savedProjectsList');
    if (!box) return;
    const list = readSavedProjects();
    if (!list.length) { box.innerHTML = '<div class="sub-text">Chưa có dự án nào được lưu. Dựng xong 1 video rồi bấm "+ Lưu dự án này".</div>'; return; }
    box.innerHTML = list.map((p, i) => `
      <div class="proj-row">
        <div style="min-width:0;flex:1;">
          <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</div>
          <div class="sub-text">${p.sceneCount} cảnh · ${p.aspect} · ${p.savedAt}</div>
        </div>
        <div class="row">
          <button class="btn btn-sm btn-primary" data-load-p="${i}">Mở</button>
          <button class="btn btn-sm btn-ghost" style="color:var(--danger);" data-del-p="${i}">Xóa</button>
        </div>
      </div>`).join('');

    box.querySelectorAll('button[data-load-p]').forEach((b) => b.addEventListener('click', () => {
      const p = readSavedProjects()[parseInt(b.dataset.loadP, 10)];
      if (!p) return;
      state.projectName = p.name;
      state.aspect = p.aspect || '9:16';
      state.themePackId = p.themePackId || 'auto';
      if (p.colorGrade) state.colorGrade = { ...state.colorGrade, ...p.colorGrade, customLut: null };
      if (p.planJson && state.media.length) {
        try { applyJsonPlan(p.planJson); } catch (_) {}
      }
      syncControlsFromState(); renderLutPresetPills(); switchView('edit');
      toast(state.media.length ? `Đã mở lại dự án "${p.name}"!` : `Đã nạp cấu hình "${p.name}" (chọn lại clip gốc ở tab Dựng nếu cần).`);
    }));
    box.querySelectorAll('button[data-del-p]').forEach((b) => b.addEventListener('click', () => {
      const arr = readSavedProjects();
      arr.splice(parseInt(b.dataset.delP, 10), 1);
      writeSavedProjects(arr); renderSavedProjects();
      toast('Đã xóa dự án khỏi danh sách lưu.');
    }));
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
      renderLutPresetPills(); refreshExportFeatureTags(); drawCurrentFrame();
    }));
  }

  /* ---- Ensure Clips Scanned Before Antigravity Export ---- */
  async function ensureClipsScannedForAgent() {
    const valid = state.media.filter((m) => m.playable !== false && !m.excluded);
    if (!valid.length) return [];
    const needScan = valid.some((m) => m.type === 'video' && !(m._brollQuality && m._brollQuality.analyzed));
    if (needScan && EditorLo.BRollAnalyzer) {
      toast('Đang quét độ mượt phần cứng trước khi gửi AI...');
      await EditorLo.BRollAnalyzer.analyzeAllClips(valid);
      renderMediaStrip();
    }
    if (!state.muteOriginalAudio && !Object.keys(state.speechMap).length) {
      const sm = {};
      for (const m of valid) {
        sm[m.id] = (state.autoCutSilence && m.type === 'video')
          ? await EditorLo.AudioEngine.analyzeMediaAudio(m)
          : { keepRanges: [{ start: 0, end: m.duration || 4 }], silenceRanges: [], peaks: [], totalSec: m.duration || 4, savedSec: 0, hasSpeech: false };
      }
      state.speechMap = sm;
    }
    return valid.filter((m) => m.pinned || !(m._brollQuality && m._brollQuality.rejected));
  }

  /* ---- OTA & PWA Auto-Updater (Works on Android APK, Live PWA & Offline HTML!) ---- */
  function compareSemver(a, b) {
    const pa = String(a || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length, 3);
    for (let i = 0; i < len; i++) {
      const diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }

  function isLocalOrNativeApp() {
    if (EditorLo.NativeBridge && typeof EditorLo.NativeBridge.hasNativeMedia3 === 'function' && EditorLo.NativeBridge.hasNativeMedia3()) {
      return true;
    }
    if (!/^https?:$/i.test(location.protocol)) return true;
    if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/i.test(location.hostname)) return true;
    return false;
  }

  async function fetchRemoteLatestMeta() {
    // 1. Fast GitHub Pages static version.json (no API rate limit)
    try {
      const r = await fetch(REMOTE_VERSION_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) {
        const meta = await r.json();
        if (meta && meta.version) {
          return {
            version: String(meta.version).replace(/^v/i, '').trim(),
            build: String(meta.build || meta.version || ''),
            apkUrl: `https://github.com/mintanmedia-cyber/editor-l-mobile-ver/releases/download/v${String(meta.version).replace(/^v/i, '').trim()}/EditorLo-v${String(meta.version).replace(/^v/i, '').trim()}-Android.apk`,
            releaseUrl: REMOTE_RELEASE_PAGE
          };
        }
      }
    } catch (_) {}

    // 2. Fallback: GitHub Releases API (returns exact APK download asset)
    const r2 = await fetch(REMOTE_RELEASE_API, { cache: 'no-store' });
    if (!r2.ok) throw new Error('HTTP ' + r2.status);
    const rel = await r2.json();
    const ver = String(rel.tag_name || '').replace(/^v/i, '').trim();
    const apkAsset = Array.isArray(rel.assets) ? rel.assets.find((a) => /\.apk$/i.test(String(a.name || ''))) : null;
    return {
      version: ver,
      build: ver,
      apkUrl: (apkAsset && apkAsset.browser_download_url) || rel.html_url || REMOTE_RELEASE_PAGE,
      releaseUrl: rel.html_url || REMOTE_RELEASE_PAGE
    };
  }

  async function checkPwaUpdate(manual = false) {
    const localNative = isLocalOrNativeApp();
    if (manual) toast('Đang kiểm tra bản mới trên GitHub...');

    if (localNative) {
      try {
        const remote = await fetchRemoteLatestMeta();
        if (remote && remote.version && compareSemver(remote.version, PWA_APP_VERSION) > 0) {
          _pendingApkUrl = remote.apkUrl || remote.releaseUrl || REMOTE_RELEASE_PAGE;
          $('pwaUpdateMsg').textContent = `Có bản mới v${remote.version} (hiện tại v${PWA_APP_VERSION})!`;
          $('btnPwaReload').textContent = `Tải APK v${remote.version}`;
          $('pwaUpdateBar').style.display = 'flex';
          if (manual) {
            closeAllSheets();
            toast(`Có bản mới v${remote.version}! Bấm "Tải APK v${remote.version}" ở thanh trên cùng.`, 4500);
          }
        } else if (manual) {
          toast(`Đang dùng bản mới nhất v${PWA_APP_VERSION}!`);
        }
      } catch (_) {
        if (manual) toast('Không kết nối được GitHub để kiểm tra cập nhật.');
      }
      return;
    }

    // Live Web PWA (GitHub Pages): check remote ./version.json
    try {
      if (_swReg && typeof _swReg.update === 'function') await _swReg.update().catch(() => {});
      const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const meta = await r.json();
      const remoteVer = String(meta.version || '').replace(/^v/i, '').trim();
      const build = String(meta.build || remoteVer || '');
      const saved = localStorage.getItem(PWA_BUILD_KEY) || '';
      const hasNewerVer = Boolean(remoteVer && compareSemver(remoteVer, PWA_APP_VERSION) > 0);
      const hasNewerBuild = Boolean(saved && build && build !== saved);

      if (hasNewerVer || hasNewerBuild) {
        _pendingApkUrl = '';
        $('pwaUpdateMsg').textContent = `Có bản mới v${remoteVer || PWA_APP_VERSION}!`;
        $('btnPwaReload').textContent = 'Cập nhật (2s)';
        $('pwaUpdateBar').style.display = 'flex';
        if (manual) {
          closeAllSheets();
          toast(`Có bản mới v${remoteVer || PWA_APP_VERSION}! Bấm "Cập nhật (2s)" ở thanh trên cùng.`, 4000);
        }
      } else {
        if (build) localStorage.setItem(PWA_BUILD_KEY, build);
        if (manual) toast(`Đang dùng bản mới nhất v${PWA_APP_VERSION}!`);
      }
    } catch (_) {
      if (manual) toast('Không kiểm tra được bản cập nhật.');
    }
  }

  async function applyPwaReload() {
    if (_pendingApkUrl) {
      const w = window.open(_pendingApkUrl, '_blank', 'noopener');
      if (!w) location.href = _pendingApkUrl;
      return;
    }
    try {
      const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) { const m = await r.json(); localStorage.setItem(PWA_BUILD_KEY, String(m.build || m.version || '')); }
      if ('caches' in window) { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); }
      if (_swReg && typeof _swReg.unregister === 'function') await _swReg.unregister().catch(() => {});
    } catch (_) {}
    location.reload();
  }

  /* ---- Bootstrap ---- */
  async function bootstrap() {
    loadPrefs();
    applyTheme(state.theme);
    if (EditorLo.NativeBridge) await EditorLo.NativeBridge.init();
    updateEngineBadges();
    syncControlsFromState();
    renderLutPresetPills();
    syncCanvasAspect();
    drawCurrentFrame();

    // Auto-fetch real models silently on startup if API key already saved
    if (state.geminiApiKey.trim().length > 10) {
      autoFetchLiveModels(state.geminiApiKey, true);
    }

    if ('serviceWorker' in navigator && /^https?:$/i.test(location.protocol) && !isLocalOrNativeApp()) {
      navigator.serviceWorker.getRegistration().then((reg) => { _swReg = reg || null; }).catch(() => {});
    }
    setTimeout(() => checkPwaUpdate(false), 2000);

    // Bottom 3-tab Nav
    document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));

    // Close sheets
    document.querySelectorAll('.sheet-bg').forEach((bg) => bg.addEventListener('click', (e) => { if (e.target === bg) closeAllSheets(); }));
    document.querySelectorAll('[data-close-sheet]').forEach((b) => b.addEventListener('click', closeAllSheets));

    // Topbar
    $('btnOpenSettings').addEventListener('click', () => {
      openSheet('sheetSettings');
      if (state.geminiApiKey.trim().length > 10) autoFetchLiveModels(state.geminiApiKey, true);
    });
    $('btnTopExport').addEventListener('click', () => {
      if (!state.scenes.length) return toast('Hãy dựng xong video trước khi xuất!');
      refreshExportFeatureTags();
      openSheet('sheetExport');
    });
    if ($('btnOpenExportSheet')) {
      $('btnOpenExportSheet').addEventListener('click', () => {
        if (!state.scenes.length) return toast('Hãy dựng xong video trước khi xuất!');
        refreshExportFeatureTags();
        openSheet('sheetExport');
      });
    }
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

    // Music picker shared between Tab 1 & Audio Sheet!
    const triggerBgmPick = () => $('fileInputBgm').click();
    $('btnPickBgmCreate').addEventListener('click', triggerBgmPick);
    $('btnPickBgmSheet').addEventListener('click', triggerBgmPick);
    $('btnClearBgmCreate').addEventListener('click', () => {
      state.bgmFile = null; state._beatCutDurs = null; syncBgmLabels(); refreshExportFeatureTags();
      toast('Đã gỡ file nhạc nền.');
    });
    $('fileInputBgm').addEventListener('change', (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      state.bgmFile = f; syncBgmLabels(); refreshExportFeatureTags();
      toast(`Đã gắn nhạc nền: ${f.name}`);
      e.target.value = '';
    });

    $('inputScript').addEventListener('input', (e) => {
      state.scriptText = e.target.value;
      if (state.scriptText.trim().length > 0) state.noScriptMode = false;
    });
    $('inputProjectName').addEventListener('change', (e) => { state.projectName = e.target.value.trim() || 'EditorLo_Mobile'; savePrefs(); });
    $('selectCaptionMode').addEventListener('change', (e) => { state.captionMode = e.target.value; savePrefs(); drawCurrentFrame(); });
    if ($('chkKeyLayout')) {
      $('chkKeyLayout').addEventListener('change', (e) => {
        state.keyLayout = e.target.checked;
        if ($('wrapMainKey')) $('wrapMainKey').style.display = state.keyLayout ? 'block' : 'none';
        savePrefs(); drawCurrentFrame();
      });
    }
    if ($('inputMainKey')) {
      $('inputMainKey').addEventListener('input', (e) => { state.mainKey = e.target.value; savePrefs(); drawCurrentFrame(); });
    }
    $('selectSfxMode').addEventListener('change', (e) => {
      state.sfxMode = e.target.value;
      state.enableSfx = state.sfxMode !== 'none';
      syncSfxCreateLabel();
      savePrefs();
      refreshExportFeatureTags();
    });
    if ($('btnPickSfxCreate')) {
      $('btnPickSfxCreate').addEventListener('click', () => $('fileAudioSfx').click());
    }
    $('chkAutoCutSilence').addEventListener('change', (e) => { state.autoCutSilence = e.target.checked; savePrefs(); });
    $('chkVoiceClean').addEventListener('change', (e) => { state.voiceClean = e.target.checked; savePrefs(); });
    $('chkMuteOriginal').addEventListener('change', (e) => {
      state.muteOriginalAudio = e.target.checked;
      if (state.muteOriginalAudio && state.scenes.length) {
        state.scenes = state.scenes.map((s) => ({ ...s, mute: true, volume: 0 }));
        renderSceneList();
      }
      savePrefs(); refreshExportFeatureTags();
      toast(state.muteOriginalAudio ? '🔇 Đã bật Tắt tiếng gốc tất cả clip!' : '🔊 Đã bật lại tiếng gốc clip.');
    });
    $('chkAutoBeatCut').addEventListener('change', (e) => { state.autoBeatCut = e.target.checked; savePrefs(); });
    $('chkEnableBgm').addEventListener('change', (e) => { state.enableBgm = e.target.checked; savePrefs(); syncBgmLabels(); refreshExportFeatureTags(); });
    $('chkSendAudioToAi').addEventListener('change', (e) => { state.sendAudioToAi = e.target.checked; savePrefs(); });
    $('chkJudge2Pass').addEventListener('change', (e) => { state.judge2Pass = e.target.checked; savePrefs(); });
    $('btnLearnRef').addEventListener('click', async () => {
      const u = $('inputRefUrl').value.trim();
      if (!u || !EditorLo.RefVideoEngine) return toast('Dán link YouTube tham khảo trước.');
      const res = await EditorLo.RefVideoEngine.learnFromYoutubeUrl(u, '');
      if (res && res.ok) { state.refBlueprint = res.blueprint; savePrefs(); toast('Đã học nhịp video tham khảo!'); }
      else toast((res && res.error) || 'Không đọc được video tham khảo.');
    });
    $('btnRunAutoEdit').addEventListener('click', runAutoEdit);
    $('btnOpenExternalAi').addEventListener('click', () => openSheet('sheetExternalAi'));

    // Tab 2: Preview, Edit, Audio Sheet, Auto-QC & Export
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
    $('btnOpenAudioSheet').addEventListener('click', () => { syncBgmLabels(); openSheet('sheetAudio'); });
    $('btnToggleSafeZone').addEventListener('click', () => { state.safeZone916 = !state.safeZone916; syncControlsFromState(); drawCurrentFrame(); savePrefs(); });
    if ($('btnMobileQc')) {
      $('btnMobileQc').addEventListener('click', () => {
        const bar = $('mobileQcBar');
        if (!bar || !EditorLo.EditorialQC) return;
        const open = bar.style.display === 'flex';
        bar.style.display = open ? 'none' : 'flex';
        if (!open) {
          const qc = EditorLo.EditorialQC.runMobileTimelineQc(state.scenes, state.media, state);
          renderMobileQcBar(qc);
        }
      });
    }
    if ($('btnMobileQcFix')) {
      $('btnMobileQcFix').addEventListener('click', () => {
        if (!EditorLo.EditorialQC || !state.scenes.length) return;
        pushUndo('Trước sửa nhanh Auto-QC');
        const res = EditorLo.EditorialQC.autoFixMobileQc(state.scenes, state.media, state);
        state.scenes = res.scenes; state.playhead = 0;
        renderSceneList(); syncVideoSourceAndDraw(true);
        if (res.qc) renderMobileQcBar(res.qc);
        toast(res.summary || 'Đã sửa nhanh các lỗi QC!');
      });
    }
    $('btnTidyTimeline').addEventListener('click', () => {
      if (!EditorLo.SmartWorkflow) return;
      pushUndo('Trước khi dọn gọn');
      const r = EditorLo.SmartWorkflow.tidyMobileScenes(state);
      if (!r.ok) return toast(r.error);
      let nextScenes = r.scenes;
      let extra = '';
      if (EditorLo.EditorialQC) {
        const dw = EditorLo.EditorialQC.applyDeadWeightTrimToScenes(nextScenes);
        nextScenes = dw.scenes;
        if (dw.removedScenes || dw.cleanedCaptions) {
          extra = ` · Lọc mỡ thừa: -${dw.removedScenes} cảnh, sửa ${dw.cleanedCaptions} câu`;
        }
      }
      state.scenes = nextScenes; state.playhead = 0;
      renderSceneList(); syncVideoSourceAndDraw(true);
      toast(r.summary + extra);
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

    // Post-export Repurpose Sheets (YouTube & Highlight 9:16)
    $('btnOpenYoutubeSheet').addEventListener('click', () => {
      $('lblRepurposeTitle').textContent = 'Gói đăng YouTube (Chapters & SEO)';
      $('rep-youtube').style.display = 'flex'; $('rep-highlight').style.display = 'none';
      openSheet('sheetRepurpose');
    });
    $('btnOpenHighlightSheet').addEventListener('click', () => {
      $('lblRepurposeTitle').textContent = 'Tách Highlight dọc 9:16';
      $('rep-youtube').style.display = 'none'; $('rep-highlight').style.display = 'flex';
      openSheet('sheetRepurpose');
    });
    $('btnToolGenYt').addEventListener('click', () => {
      if (!state.scenes.length) return toast('Hãy dựng video trước.');
      $('outToolYt').textContent = EditorLo.ProTools.generateYoutubePackageMobile(state);
      $('outToolYt').classList.add('show');
    });
    $('btnToolCopyYt').addEventListener('click', async () => {
      const t = $('outToolYt').textContent; if (!t) return;
      try { await navigator.clipboard.writeText(t); toast('Đã copy Gói đăng YouTube!'); } catch (_) {}
    });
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

    // Integrated Audio Sheet (BGM volume, Auto-Duck, Beat-Sync, SFX, Voice Clean)
    $('rngBgmVol').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      state.bgmVolume = v / 100;
      $('valBgmVol').textContent = v + '%';
      savePrefs();
    });
    $('chkBgmAutoDuck').addEventListener('change', (e) => { state.bgmAutoDuck = e.target.checked; savePrefs(); syncBgmLabels(); refreshExportFeatureTags(); });
    $('chkAudioSfxPeak').addEventListener('change', (e) => { state.sfxPeakAlign = e.target.checked; savePrefs(); });
    $('btnApplyBeatSyncNow').addEventListener('click', async () => {
      if (!state.bgmFile) { triggerBgmPick(); return toast('Hãy chọn 1 bài nhạc MP3/WAV trước!'); }
      if (!state.media.length) return toast('Chọn clip ở tab Dựng trước.');
      const box = $('outAudioSheet'); box.classList.add('show'); box.textContent = 'Đang dò BPM & cắt khớp từng phách trống...';
      try {
        const res = await EditorLo.ProTools.buildBeatSyncScenes(state, state.bgmFile, 4);
        pushUndo('Trước Beat-Sync');
        state.scenes = state.muteOriginalAudio ? res.scenes.map((s) => ({ ...s, mute: true, volume: 0 })) : res.scenes;
        state.playhead = 0;
        renderSceneList(); syncVideoSourceAndDraw(true); closeAllSheets();
        toast(`Đã cắt ${res.scenes.length} cảnh khớp nhịp ${res.bpm} BPM!`);
      } catch (err) { box.textContent = 'Lỗi: ' + err.message; }
    });
    $('btnAudioImportSfx').addEventListener('click', () => $('fileAudioSfx').click());
    $('fileAudioSfx').addEventListener('change', async (e) => {
      const fs = e.target.files; if (!fs || !fs.length) return;
      const added = await EditorLo.AudioEngine.importPersonalSfxFiles(fs);
      state.personalSfx = state.personalSfx.concat(added);
      $('lblAudioSfxStatus').textContent = `Kho SFX cá nhân: ${state.personalSfx.length} mẫu sẵn sàng (đã đo đỉnh peak).`;
      syncSfxCreateLabel();
      toast(`Đã nạp +${added.length} mẫu SFX vào tài nguyên dựng!`);
      e.target.value = '';
    });
    $('btnAudioExportSfx').addEventListener('click', async () => {
      const dur = getTotalDuration(); if (!dur) return toast('Chưa có timeline.');
      const res = EditorLo.AudioEngine.mixMobileSfxStemWav(state.scenes, dur, state);
      if (!res || !res.wavBlob) return toast('Timeline chưa có sự kiện SFX.');
      await EditorLo.NativeBridge.saveOrShareBlob(`${state.projectName}_SFX.wav`, res.wavBlob, 'Track SFX riêng', '');
    });
    $('btnAudioCleanFile').addEventListener('click', () => $('fileAudioClean').click());
    $('fileAudioClean').addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      const box = $('outAudioSheet'); box.classList.add('show'); box.textContent = 'Đang cân lệch Mic L/R & lọc ồn -14 LUFS...';
      try {
        const res = await EditorLo.ProTools.cleanAudioFileOnDevice(f);
        box.textContent = `Xong (${res.duration}s · bù âm ${res.gainDb >= 0 ? '+' : ''}${res.gainDb}dB)${res.lrFixNote ? '\n' + res.lrFixNote : ''}`;
        await EditorLo.NativeBridge.saveOrShareBlob(f.name.replace(/\.[^.]+$/, '') + '_Clean_14LUFS.wav', res.wavBlob, 'Giọng sạch -14 LUFS', '');
      } catch (err) { box.textContent = 'Lỗi: ' + err.message; }
      e.target.value = '';
    });

    // AI Chat & Mic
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

    // Scene Editor Sheet (with Zoom, Mute, Duplicate, Delete)
    $('rngScZoom').addEventListener('input', (e) => { $('valScZoom').textContent = (Number(e.target.value) / 100).toFixed(2) + 'x'; });
    $('btnSaveScene').addEventListener('click', () => {
      const sc = state.scenes.find((x) => x.id === state.editingSceneId);
      if (!sc) return closeAllSheets();
      pushUndo('Sửa cảnh thủ công');
      const prevSub = String(sc.subtitle || '').trim();
      const nextSub = $('inpScSub').value.trim();
      sc.subtitle = nextSub;
      sc.duration = Math.max(0.4, Number($('inpScDur').value) || sc.duration);
      const durMs = Math.round(sc.duration * 1000);
      if (nextSub !== prevSub) {
        sc.subtitles = nextSub ? [{ startMs: 0, endMs: durMs, text: nextSub, role: sc.textRole || 'emphasis_caption' }] : [];
      } else if (Array.isArray(sc.subtitles) && sc.subtitles.length) {
        sc.subtitles = sc.subtitles
          .map((c) => ({ ...c, startMs: Math.min(durMs - 100, Math.max(0, Number(c.startMs) || 0)), endMs: Math.min(durMs, Math.max(100, Number(c.endMs) || durMs)) }))
          .filter((c) => c.endMs > c.startMs + 80);
      }
      sc.sourceStart = Math.max(0, Number($('inpScSrc').value) || 0);
      sc.zoom = Number((Number($('rngScZoom').value || 100) / 100).toFixed(2));
      sc.sfx = $('selScSfx').value;
      sc.transition = $('selScTrans').value;
      sc.mute = $('chkScMute').checked;
      sc.volume = sc.mute ? 0 : 1;
      if ($('chkScLock')) sc.locked = $('chkScLock').checked;
      state.scenes = EditorLo.AIAgent.repackTimeline(state.scenes);
      renderSceneList(); syncVideoSourceAndDraw(true); closeAllSheets();
      toast(sc.locked ? 'Đã cập nhật & khóa cảnh 🔒!' : 'Đã cập nhật cảnh!');
    });
    if ($('btnStickyAutoEdit')) $('btnStickyAutoEdit').addEventListener('click', runAutoEdit);
    if ($('btnSmartTipAction')) $('btnSmartTipAction').addEventListener('click', () => { if (typeof _smartTipAction === 'function') _smartTipAction(); });
    if ($('sceneViewToggle')) {
      $('sceneViewToggle').querySelectorAll('button[data-sview]').forEach((b) => b.addEventListener('click', () => {
        state.sceneViewMode = b.dataset.sview === 'list' ? 'list' : 'filmstrip';
        $('sceneViewToggle').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
        renderSceneList();
      }));
    }
    $('btnDuplicateScene').addEventListener('click', () => {
      const idx = state.scenes.findIndex((x) => x.id === state.editingSceneId);
      if (idx === -1) return;
      pushUndo('Nhân đôi cảnh');
      const copy = { ...state.scenes[idx], id: EditorLo.CapCutEngine.uuid() };
      const arr = state.scenes.slice();
      arr.splice(idx + 1, 0, copy);
      state.scenes = EditorLo.AIAgent.repackTimeline(arr);
      renderSceneList(); syncVideoSourceAndDraw(true); closeAllSheets();
      toast('Đã nhân đôi cảnh!');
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
        refreshExportFeatureTags();
        drawCurrentFrame();
      });
    };
    bindSlider('rngExp', 'exposure', 'valExp', 100);
    bindSlider('rngCon', 'contrast', 'valCon', 1);
    bindSlider('rngSat', 'saturation', 'valSat', 1);
    bindSlider('rngTmp', 'temperature', 'valTmp', 1);
    bindSlider('rngVig', 'vignette', 'valVig', 1);
    $('btnAutoGrade').addEventListener('click', () => {
      const g = EditorLo.ColorLutEngine.computeMathematicalAutoGrade($('previewCanvas'));
      Object.assign(state.colorGrade, g);
      $('rngExp').value = Math.round((g.exposure || 0) * 100); $('valExp').textContent = $('rngExp').value;
      $('rngCon').value = Math.round(g.contrast || 0); $('valCon').textContent = $('rngCon').value;
      $('rngSat').value = Math.round(g.saturation || 0); $('valSat').textContent = $('rngSat').value;
      refreshExportFeatureTags(); drawCurrentFrame();
      toast('Đã tự cân màu (áp thẳng khi xuất Media3)!');
    });
    $('btnResetColor').addEventListener('click', () => {
      state.colorGrade = { presetId: 'none', exposure: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, vignette: 0, customLut: null };
      ['rngExp', 'rngCon', 'rngSat', 'rngTmp', 'rngVig'].forEach((id) => { $(id).value = 0; });
      ['valExp', 'valCon', 'valSat', 'valTmp', 'valVig'].forEach((id) => { $(id).textContent = '0'; });
      renderLutPresetPills(); refreshExportFeatureTags(); drawCurrentFrame();
    });
    $('btnImportCube').addEventListener('click', () => $('fileInputCube').click());
    $('fileInputCube').addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      try { state.colorGrade.customLut = EditorLo.ColorLutEngine.parseCubeFile(await f.text(), f.name); drawCurrentFrame(); toast(`Đã nạp LUT ${f.name}`); } catch (err) { toast(err.message); }
      e.target.value = '';
    });

    // v3.9 LUT-Free 3-Option Color Reference Matcher (100% client-side offscreen Canvas!)
    function analyzeCanvasRgbStats(canvasEl) {
      const c = document.createElement('canvas');
      c.width = 96; c.height = 96;
      const g = c.getContext('2d');
      g.drawImage(canvasEl, 0, 0, 96, 96);
      const data = g.getImageData(0, 0, 96, 96).data;
      let lSum = 0, lSq = 0, sSum = 0, rSum = 0, bSum = 0;
      const n = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i] / 255, gr = data[i + 1] / 255, b = data[i + 2] / 255;
        const y = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
        lSum += y; lSq += y * y;
        rSum += r; bSum += b;
        const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b);
        if (mx > 1e-4) sSum += (mx - mn) / mx;
      }
      const luma = lSum / n;
      const std = Math.sqrt(Math.max(0, lSq / n - luma * luma));
      const sat = sSum / n;
      const warmth = (rSum - bSum) / n;
      return { luma, std, sat, warmth };
    }

    function computeColorMatchOptions(refStats, srcStats) {
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      const levels = [
        { id: 'subtle', label: 'Nhẹ (45%)', k: 0.45 },
        { id: 'balanced', label: 'Cân bằng (75%)', k: 0.75 },
        { id: 'bold', label: 'Đậm (100%)', k: 1.0 }
      ];
      return levels.map((lv) => {
        const exposure = Number(clamp((refStats.luma - srcStats.luma) * 1.15 * lv.k, -0.55, 0.55).toFixed(2));
        const contrast = Math.round(clamp(((refStats.std / Math.max(0.08, srcStats.std)) - 1) * 42 * lv.k, -25, 35));
        const saturation = Math.round(clamp(((refStats.sat / Math.max(0.08, srcStats.sat)) - 1) * 48 * lv.k, -30, 42));
        const temperature = Math.round(clamp((refStats.warmth - srcStats.warmth) * 95 * lv.k, -35, 35));
        return {
          id: lv.id,
          label: lv.label,
          strength: lv.k,
          grade: { exposure, contrast, saturation, temperature }
        };
      });
    }
    EditorLo.computeColorMatchOptions = computeColorMatchOptions;

    function renderMobileColorMatchCards(refImgEl) {
      const wrap = $('colorMatchMobWrap');
      const grid = $('colorMatchMobGrid');
      const prevC = $('previewCanvas');
      if (!wrap || !grid || !prevC) return;
      const refStats = analyzeCanvasRgbStats(refImgEl);
      const srcStats = analyzeCanvasRgbStats(prevC);
      const opts = computeColorMatchOptions(refStats, srcStats);
      wrap.style.display = 'block';
      grid.innerHTML = '';
      opts.forEach((opt) => {
        const thumbC = document.createElement('canvas');
        thumbC.width = 160; thumbC.height = 120;
        const gTest = { ...state.colorGrade, ...opt.grade, presetId: 'none', customLut: null };
        EditorLo.ColorLutEngine.renderGradedFrame(thumbC, prevC, gTest, false, 1.0, 'cover');
        const card = document.createElement('div');
        card.className = 'cm-mob-card';
        card.innerHTML = `<img src="${thumbC.toDataURL('image/jpeg', 0.82)}" alt="${escapeHtml(opt.label)}" /><div class="cm-mob-card-lbl">${escapeHtml(opt.label)}</div>`;
        card.addEventListener('click', () => {
          grid.querySelectorAll('.cm-mob-card').forEach((x) => x.classList.remove('active'));
          card.classList.add('active');
          Object.assign(state.colorGrade, opt.grade);
          $('rngExp').value = Math.round((opt.grade.exposure || 0) * 100); $('valExp').textContent = $('rngExp').value;
          $('rngCon').value = Math.round(opt.grade.contrast || 0); $('valCon').textContent = $('rngCon').value;
          $('rngSat').value = Math.round(opt.grade.saturation || 0); $('valSat').textContent = $('rngSat').value;
          $('rngTmp').value = Math.round(opt.grade.temperature || 0); $('valTmp').textContent = $('rngTmp').value;
          refreshExportFeatureTags();
          drawCurrentFrame();
          toast(`Đã áp dụng màu khớp mẫu: ${opt.label}`);
        });
        grid.appendChild(card);
      });
      toast('Đã tạo 3 tông màu khớp ảnh mẫu (không cần LUT)!');
    }
    EditorLo.renderMobileColorMatchCards = renderMobileColorMatchCards;

    if ($('btnMatchColorRefMob')) {
      $('btnMatchColorRefMob').addEventListener('click', () => {
        if ($('fileInputColorRefMob')) $('fileInputColorRefMob').click();
      });
    }
    if ($('fileInputColorRefMob')) {
      $('fileInputColorRefMob').addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const u = URL.createObjectURL(f);
        const im = new Image();
        im.onload = () => {
          renderMobileColorMatchCards(im);
          URL.revokeObjectURL(u);
        };
        im.src = u;
        e.target.value = '';
      });
    }

    // v3.9 Split-9:16 layout, Skin Smooth, Vocal Isolation, Dual No-SFX Export & Free Stock B-Roll
    if ($('selLayoutModeMob')) {
      $('selLayoutModeMob').addEventListener('change', (e) => {
        state.layoutMode = e.target.value === 'split_916' ? 'split_916' : 'fullscreen';
        savePrefs();
        drawCurrentFrame();
        toast(state.layoutMode === 'split_916' ? 'Đã bật Chia đôi 9:16 (B-Roll trên + Host dưới)!' : 'Đã về bố cục Toàn màn hình');
      });
    }
    if ($('chkSkinSmoothMob')) {
      $('chkSkinSmoothMob').addEventListener('change', (e) => {
        state.skinSmooth = e.target.checked;
        savePrefs();
        drawCurrentFrame();
        toast(state.skinSmooth ? 'Đã bật Làm mịn da nhẹ!' : 'Đã tắt Làm mịn da');
      });
    }
    if ($('chkVoiceIsolateMob')) {
      $('chkVoiceIsolateMob').addEventListener('change', (e) => {
        state.voiceIsolate = e.target.checked;
        savePrefs();
        refreshExportFeatureTags();
        toast(state.voiceIsolate ? 'Đã bật Lọc tách giọng / giảm nhạc nền (120Hz-3.8kHz)!' : 'Đã tắt Lọc tách giọng');
      });
    }
    if ($('chkDualNoSfxMob')) {
      $('chkDualNoSfxMob').addEventListener('change', (e) => {
        state.dualNoSfx = e.target.checked;
        savePrefs();
      });
    }
    if ($('btnExportNoSfxOnly')) {
      $('btnExportNoSfxOnly').addEventListener('click', () => exportVideoOutput({ disableSfx: true }));
    }
    if ($('btnFetchStockBrollMob')) {
      $('btnFetchStockBrollMob').addEventListener('click', async () => {
        const pxK = (state.pexelsApiKey || '').trim();
        const pbK = (state.pixabayApiKey || '').trim();
        if (!pxK && !pbK) {
          openSheet('sheetSettings');
          return toast('Nhập Pexels hoặc Pixabay API Key miễn phí trong Cài đặt trước!');
        }
        const rawQ = window.prompt('Từ khóa tìm B-Roll dọc 9:16 miễn phí (vd: cafe, matcha, salon...):', state.themePackId === 'salon' ? 'hair salon' : 'coffee cafe');
        if (!rawQ) return;
        toast('Đang tải B-Roll 9:16 miễn phí...');
        try {
          let dlUrl = '';
          let fname = `Stock_${Date.now() % 10000}.mp4`;
          if (pxK) {
            const resp = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(rawQ)}&orientation=portrait&per_page=2`, { headers: { Authorization: pxK } });
            const data = await resp.json();
            const vid = (data.videos || [])[0];
            const mp4 = vid && (vid.video_files || []).find((x) => (x.file_type || '').includes('mp4'));
            if (mp4 && mp4.link) { dlUrl = mp4.link; fname = `Stock_Pexels_${vid.id}.mp4`; }
          } else if (pbK) {
            const resp = await fetch(`https://pixabay.com/api/videos/?key=${encodeURIComponent(pbK)}&q=${encodeURIComponent(rawQ)}&per_page=3`);
            const data = await resp.json();
            const hit = (data.hits || [])[0];
            const pick = hit && (hit.videos?.medium || hit.videos?.small);
            if (pick && pick.url) { dlUrl = pick.url; fname = `Stock_Pixabay_${hit.id}.mp4`; }
          }
          if (!dlUrl) return toast('Không tìm thấy clip Stock B-Roll phù hợp.');
          const blob = await (await fetch(dlUrl)).blob();
          const file = new File([blob], fname, { type: 'video/mp4' });
          await handleFilesAdded([file]);
          toast(`Đã nạp Stock B-Roll: ${fname}`);
        } catch (err) {
          toast('Lỗi tải Stock B-Roll: ' + String(err.message || err).slice(0, 60));
        }
      });
    }

    // External AI Sheet (Antigravity Contact Sheet + Prompt + JSON)
    $('btnToolExportSheet').addEventListener('click', async () => {
      if (!state.media.length) return toast('Chọn clip ở tab Dựng trước.');
      const btn = $('btnToolExportSheet');
      btn.disabled = true; btn.textContent = 'Đang tạo Contact Sheet 3 khung/clip...';
      try {
        const cleanClips = await ensureClipsScannedForAgent();
        const pool = cleanClips.length ? cleanClips : state.media.filter((m) => m.playable !== false);
        let sheetUrl = '';
        const nativeVids = pool.filter((m) => m.nativePath && m.type === 'video');
        if (EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3() && nativeVids.length) {
          sheetUrl = await EditorLo.NativeBridge.buildNativeContactSheet(nativeVids);
        }
        if (!sheetUrl) sheetUrl = await EditorLo.DirectorEngine.generateContactSheetDataUrl(pool);
        if (!sheetUrl) return toast('Không tạo được ảnh Contact Sheet.');
        const safe = (state.projectName || 'EditorLo_Mobile').replace(/[<>:"/\\|?*]+/g, '_');
        await EditorLo.NativeBridge.shareImageDataUrl(`${safe}_ContactSheet.jpg`, sheetUrl);
        toast('Đã lưu vào Pictures/EditorLo & mở Chia sẻ Contact Sheet!');
      } catch (err) { toast('Lỗi Contact Sheet: ' + err.message); }
      finally { btn.disabled = false; btn.textContent = '🖼 Xuất ảnh Contact Sheet (3 khung/clip)'; }
    });
    $('btnToolCopyPrompt').addEventListener('click', async () => {
      if (!state.media.length) return toast('Chọn clip ở tab Dựng trước.');
      const btn = $('btnToolCopyPrompt'); btn.disabled = true;
      try {
        await ensureClipsScannedForAgent();
        const p = EditorLo.DirectorEngine.buildDirectorPrompt(state, 'ai_agent', 'antigravity');
        try { await navigator.clipboard.writeText(p); toast('Đã copy lệnh AI! Nhớ gửi kèm ảnh Contact Sheet nhé.'); }
        catch (_) { $('txtToolJson').value = p; toast('Đã điền lệnh vào ô dưới.'); }
      } finally { btn.disabled = false; }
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
      } catch (_) { toast('Hãy dán JSON vào ô rồi bấm Áp dụng.'); }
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

    // Settings Sheet (Auto-fetch real Gemini models + Pexels/Pixabay Stock B-Roll keys!)
    $('btnFetchModels').addEventListener('click', () => autoFetchLiveModels($('inputApiKey').value, false));
    $('btnToggleTheme').addEventListener('click', () => { applyTheme(state.theme === 'dark' ? 'light' : 'dark'); savePrefs(); });
    $('btnCheckPwa').addEventListener('click', () => checkPwaUpdate(true));
    $('btnSaveSettings').addEventListener('click', async () => {
      const newKey = $('inputApiKey').value.trim();
      const keyChanged = newKey && newKey !== state.geminiApiKey;
      state.geminiApiKey = newKey;
      state.geminiModel = $('selectModel').value || state.geminiModel;
      if ($('inputPexelsKeyMob')) state.pexelsApiKey = $('inputPexelsKeyMob').value.trim();
      if ($('inputPixabayKeyMob')) state.pixabayApiKey = $('inputPixabayKeyMob').value.trim();
      state.whisperDict = $('inputDict').value.trim();
      savePrefs();
      if (keyChanged) await autoFetchLiveModels(newKey, false);
      syncControlsFromState(); closeAllSheets();
      if (!keyChanged) toast(`Đã lưu cài đặt (Model: ${state.geminiModel})!`);
    });

    // Tab 3: Saved Projects & PC Remote
    $('btnSaveProjectSnap').addEventListener('click', () => {
      if (!state.scenes.length) return toast('Hãy dựng xong ít nhất 1 cảnh trước khi lưu!');
      const list = readSavedProjects();
      const planObj = EditorLo.AIAgent.serializeTimelineForAgent(state);
      const entry = {
        name: state.projectName || 'EditorLo_Mobile',
        aspect: state.aspect,
        themePackId: state.themePackId,
        sceneCount: state.scenes.length,
        colorGrade: { ...state.colorGrade, customLut: null },
        planJson: JSON.stringify(planObj),
        savedAt: new Date().toLocaleString('vi-VN')
      };
      const filtered = list.filter((x) => x.name !== entry.name);
      filtered.unshift(entry);
      writeSavedProjects(filtered);
      renderSavedProjects();
      toast(`Đã lưu dự án "${entry.name}"!`);
    });
    $('btnOpenRemote').addEventListener('click', () => {
      const u = $('inputRemoteUrl').value.trim();
      if (!u || !/^https?:\/\//i.test(u)) return toast('Dán link Remote từ Editor Lỏ v3.0 trên máy tính!');
      state.remoteUrl = u; savePrefs();
      window.open(u, '_blank', 'noopener');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap);
  else bootstrap();
})(window);
