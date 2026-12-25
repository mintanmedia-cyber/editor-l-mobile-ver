(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  function pickSupportedMimeType() {
    if (typeof MediaRecorder === 'undefined') return null;
    const candidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1.4D401F,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm'
    ];
    for (const mime of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(mime)) return mime;
      } catch (_) {}
    }
    return '';
  }

  function createPoolVideo(objectUrl) {
    const v = document.createElement('video');
    v.muted = true; // CRITICAL: muted=true guarantees 100% autoplay unlock on Android WebView & iOS Safari!
    v.defaultMuted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    // CRITICAL: Keep inside viewport (not left:-9999px / 2px) so Android Chromium hardware decoder NEVER throttles FPS!
    v.style.cssText = 'position:fixed;left:0;top:0;width:160px;height:90px;opacity:0.004;z-index:-1;pointer-events:none;';
    document.body.appendChild(v);
    v.src = objectUrl;
    v.load();
    return v;
  }

  function waitVideoReady(v, timeoutMs = 4500) {
    return new Promise((resolve) => {
      if (v.readyState >= 2 && v.videoWidth > 0) { resolve(true); return; }
      let done = false;
      const fin = (ok) => {
        if (done) return; done = true;
        clearTimeout(tm);
        v.removeEventListener('loadeddata', onOk);
        v.removeEventListener('canplay', onOk);
        v.removeEventListener('error', onErr);
        resolve(ok);
      };
      const onOk = () => fin(true);
      const onErr = () => fin(false);
      v.addEventListener('loadeddata', onOk);
      v.addEventListener('canplay', onOk);
      v.addEventListener('error', onErr);
      const tm = setTimeout(() => fin(v.readyState >= 2), timeoutMs);
    });
  }

  function seekAndVerifyPlaying(v, targetSec, timeoutMs = 2200) {
    return new Promise(async (resolve) => {
      const safeT = Math.max(0, Number.isFinite(v.duration) && v.duration > 0 ? Math.min(v.duration - 0.08, targetSec) : targetSec);
      const needSeek = Math.abs((v.currentTime || 0) - safeT) > 0.06;
      if (needSeek) {
        await new Promise((resSeek) => {
          let sDone = false;
          const fin = () => {
            if (sDone) return; sDone = true;
            clearTimeout(st);
            v.removeEventListener('seeked', fin);
            resSeek();
          };
          v.addEventListener('seeked', fin);
          const st = setTimeout(fin, timeoutMs);
          try { v.currentTime = safeT; } catch (_) { fin(); }
        });
      }
      // Start muted playback (always allowed!) and wait for an actual decoded frame
      try { await v.play(); } catch (_) {}
      if (typeof v.requestVideoFrameCallback === 'function') {
        await new Promise((resF) => {
          let fDone = false;
          const fin = () => { if (!fDone) { fDone = true; clearTimeout(ft); resF(); } };
          const ft = setTimeout(fin, 450);
          try { v.requestVideoFrameCallback(() => fin()); } catch (_) { fin(); }
        });
      } else {
        await new Promise((resF) => requestAnimationFrame(() => requestAnimationFrame(resF)));
      }
      resolve();
    });
  }

  async function predecodeMediaAudio(audioCtx, mediaList) {
    const map = new Map();
    if (!audioCtx) return map;
    for (const m of (mediaList || [])) {
      if (!m || m.type !== 'video' || m.playable === false) continue;
      if (m.fileObj && m.fileObj.size > 180 * 1024 * 1024) continue;
      if (m._decodedAudioBuffer) { map.set(m.id, m._decodedAudioBuffer); continue; }
      try {
        const ab = m.fileObj ? await m.fileObj.arrayBuffer() : (m.objectUrl ? await (await fetch(m.objectUrl)).arrayBuffer() : null);
        if (!ab) continue;
        const decoded = await audioCtx.decodeAudioData(ab.slice(0));
        m._decodedAudioBuffer = decoded;
        map.set(m.id, decoded);
      } catch (_) {}
    }
    return map;
  }

  async function renderVideoOnDevice(state, drawFrameFn, options = {}) {
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    const burnSubtitles = options.burnSubtitles !== false;
    const abortRef = options.abortRef || { canceled: false };

    // Fast path v3.4: WebCodecs + Mp4Muxer (deterministic 30fps MP4, zero MediaRecorder stutter on iOS/Chrome/Safari!)
    if (EditorLo.WebCodecsExporter && typeof EditorLo.WebCodecsExporter.renderVideoWebCodecs === 'function' && options.forceMediaRecorder !== true) {
      try {
        const wcRes = await EditorLo.WebCodecsExporter.renderVideoWebCodecs(state, drawFrameFn, options);
        if (wcRes && wcRes.blob && wcRes.blob.size > 4096) return wcRes;
      } catch (wcErr) {
        if (abortRef.canceled) throw wcErr;
        // Graceful fallback to proven MediaRecorder pipeline below
      }
    }

    const mime = pickSupportedMimeType();
    if (mime === null) {
      throw new Error('Trình duyệt trên máy này chưa hỗ trợ ghi video trực tiếp. Hãy dùng nút Xuất phụ đề .SRT hoặc Xuất gói .ZIP.');
    }

    const mediaMap = new Map((state.media || []).map((m) => [m.id, m]));
    const fallbackMedia = (state.media || []).find((x) => x.playable !== false);
    const rawScenes = (state.scenes || []).slice().sort((a, b) => a.start - b.start);
    const scenes = rawScenes.filter((sc) => {
      const m = mediaMap.get(sc.mediaId) || fallbackMedia;
      return Boolean(m && m.playable !== false && Number(sc.duration || 0) >= 0.2);
    });
    if (!scenes.length) throw new Error('Không có phân cảnh hợp lệ nào để xuất (kiểm tra các clip có bị lỗi codec không).');

    const totalDur = scenes.reduce((sum, sc) => sum + Math.max(0.25, Number(sc.duration) || 1), 0);
    if (totalDur <= 0.1) throw new Error('Thời lượng timeline quá ngắn.');

    // Render canvas: supports Full-HD 1080p (default) or fast 720p
    const is1080 = options.quality !== '720p' && state.exportQuality !== '720p';
    const canvas = document.createElement('canvas');
    if (state.aspect === '9:16') { canvas.width = is1080 ? 1080 : 720; canvas.height = is1080 ? 1920 : 1280; }
    else if (state.aspect === '1:1') { canvas.width = is1080 ? 1080 : 720; canvas.height = is1080 ? 1080 : 720; }
    else { canvas.width = is1080 ? 1920 : 1280; canvas.height = is1080 ? 1080 : 720; }
    const mainCtx = canvas.getContext('2d');

    // Dual frame buffers:
    //  1) lastGoodCanvas -> prevents ANY black flash if a frame drops during seek!
    //  2) prevSceneCanvas -> enables smooth 0.22s crossfade transitions between cuts!
    const lastGoodCanvas = document.createElement('canvas');
    lastGoodCanvas.width = canvas.width; lastGoodCanvas.height = canvas.height;
    const lastGoodCtx = lastGoodCanvas.getContext('2d');
    let hasGoodFrame = false;

    const prevSceneCanvas = document.createElement('canvas');
    prevSceneCanvas.width = canvas.width; prevSceneCanvas.height = canvas.height;
    const prevSceneCtx = prevSceneCanvas.getContext('2d');
    let hasPrevScene = false;

    // Step 1: Prepare AudioContext + Pre-decode all unique clip audio buffers (zero MediaElementSource bugs!)
    let audioCtx = null;
    let destNode = null;
    let masterBus = null;
    let audioBufferMap = new Map();
    const activeAudioSources = [];

    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        if (audioCtx.state === 'suspended') await audioCtx.resume();
        destNode = audioCtx.createMediaStreamDestination();
        // Master bus with optional Voice Clean (-14 LUFS approx) + soft master limiter
        const limiter = audioCtx.createDynamicsCompressor();
        limiter.threshold.value = -2.0; limiter.knee.value = 6; limiter.ratio.value = 12;
        limiter.attack.value = 0.003; limiter.release.value = 0.12;
        limiter.connect(destNode);

        if (state.voiceClean) {
          const hp = audioCtx.createBiquadFilter();
          hp.type = 'highpass'; hp.frequency.value = 80; hp.Q.value = 0.707;
          const comp = audioCtx.createDynamicsCompressor();
          comp.threshold.value = -20; comp.knee.value = 18; comp.ratio.value = 3;
          comp.attack.value = 0.015; comp.release.value = 0.18;
          hp.connect(comp); comp.connect(limiter);
          masterBus = hp;
        } else {
          masterBus = limiter;
        }
        onProgress(3, 0, scenes.length);
        audioBufferMap = await predecodeMediaAudio(audioCtx, state.media);
      }
    } catch (_) {
      audioCtx = null;
      destNode = null;
      masterBus = null;
    }

    // Step 2: Pre-warm in-viewport muted <video> pool (up to 6 unique clips -> ZERO reload stutter!)
    const videoPool = new Map();
    const usedVideoIds = [];
    for (const sc of scenes) {
      const m = mediaMap.get(sc.mediaId) || fallbackMedia;
      if (m && m.type === 'video' && m.objectUrl && !usedVideoIds.includes(m.id)) usedVideoIds.push(m.id);
    }
    const maxPool = Math.min(6, usedVideoIds.length);
    for (let p = 0; p < maxPool; p++) {
      const mid = usedVideoIds[p];
      const m = mediaMap.get(mid);
      if (!m) continue;
      const pv = createPoolVideo(m.objectUrl);
      await waitVideoReady(pv, 4500);
      videoPool.set(mid, pv);
    }

    async function acquireVideoFor(media) {
      if (videoPool.has(media.id)) {
        const existing = videoPool.get(media.id);
        await waitVideoReady(existing, 2500);
        return existing;
      }
      // Recycle oldest pooled element if > 6 unique clips
      const firstKey = videoPool.keys().next().value;
      const recycled = firstKey ? videoPool.get(firstKey) : createPoolVideo(media.objectUrl);
      if (firstKey) videoPool.delete(firstKey);
      recycled.pause();
      recycled.src = media.objectUrl;
      recycled.load();
      await waitVideoReady(recycled, 4500);
      videoPool.set(media.id, recycled);
      return recycled;
    }

    // Step 3: Set up MediaRecorder on 30fps canvas stream + Web Audio master mix
    const canvasStream = canvas.captureStream(30);
    const tracks = [...canvasStream.getVideoTracks()];
    if (destNode && destNode.stream && destNode.stream.getAudioTracks().length) {
      tracks.push(...destNode.stream.getAudioTracks());
    }
    const combinedStream = new MediaStream(tracks);
    const bps = is1080 ? 9600000 : 6200000;
    const recOptions = mime ? { mimeType: mime, videoBitsPerSecond: bps } : { videoBitsPerSecond: bps };
    const recorder = new MediaRecorder(combinedStream, recOptions);
    const chunks = [];
    recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };

    const stopPromise = new Promise((resolve, reject) => {
      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mime || 'video/webm';
        const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
        resolve({ blob: new Blob(chunks, { type: finalMime }), mimeType: finalMime, ext });
      };
      recorder.onerror = (e) => reject(e.error || new Error('Lỗi khi ghi video trên thiết bị.'));
    });

    // Optional BGM buffer (supports user's real MP3/WAV BGM file OR synthesized flow BGM with Auto-Ducking!)
    let bgmBuffer = null;
    if ((state.bgmFile || state.enableBgm) && audioCtx && destNode && EditorLo.AudioEngine) {
      try {
        if (state.bgmFile) {
          const ab = await state.bgmFile.arrayBuffer();
          bgmBuffer = await audioCtx.decodeAudioData(ab.slice(0));
        } else {
          const pack = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'salon' : state.themePackId);
          const bgm = EditorLo.AudioEngine.synthesizeFlowBgm(scenes, totalDur, pack.bgmStyle, true);
          bgmBuffer = await audioCtx.decodeAudioData(bgm.wavBytes.buffer.slice(0));
        }
      } catch (_) { bgmBuffer = null; }
    }

    let recorderStarted = false;
    let bgmStarted = false;
    let bgmSrcNode = null;
    const sfxUsedMap = {};
    let elapsedTotalSec = 0;

    try {
      for (let i = 0; i < scenes.length; i++) {
        if (abortRef.canceled) break;
        const sc = scenes[i];
        const media = mediaMap.get(sc.mediaId) || fallbackMedia;
        if (!media) continue;
        const scDur = Math.max(0.25, Number(sc.duration) || 1.5);

        // PAUSE recorder cleanly while seeking next clip -> ZERO freeze frames or stutter at cut points!
        if (recorderStarted && recorder.state === 'recording' && typeof recorder.pause === 'function') {
          try { recorder.pause(); } catch (_) {}
        }

        // Snapshot previous scene frame for smooth crossfade transitions
        if (hasGoodFrame) {
          prevSceneCtx.drawImage(lastGoodCanvas, 0, 0);
          hasPrevScene = true;
        }

        let activeVid = null;
        if (media.type === 'video') {
          activeVid = await acquireVideoFor(media);
          const seekT = Math.max(0, Math.min((media.duration || 10) - 0.08, Number(sc.sourceStart) || 0));
          await seekAndVerifyPlaying(activeVid, seekT);
          // Pre-paint the first verified frame before resuming recorder!
          if (activeVid.readyState >= 2 && activeVid.videoWidth > 0) {
            drawFrameFn(canvas, activeVid, { ...sc, zoom: 1.0 }, elapsedTotalSec, burnSubtitles);
            lastGoodCtx.drawImage(canvas, 0, 0);
            hasGoodFrame = true;
          }
        } else if (media.imgEl) {
          drawFrameFn(canvas, media.imgEl, { ...sc, zoom: 1.0 }, elapsedTotalSec, burnSubtitles);
          lastGoodCtx.drawImage(canvas, 0, 0);
          hasGoodFrame = true;
        }

        // Start or Resume recorder ONLY AFTER the fresh video frame is ready and playing!
        if (!recorderStarted) {
          recorder.start(250);
          recorderStarted = true;
          if (bgmBuffer && audioCtx && destNode && !bgmStarted) {
            bgmStarted = true;
            bgmSrcNode = audioCtx.createBufferSource();
            bgmSrcNode.buffer = bgmBuffer;
            const bg = audioCtx.createGain();
            bg.gain.value = Math.max(0.06, Math.min(0.75, state.bgmVolume != null ? Number(state.bgmVolume) : 0.28));
            bgmSrcNode.connect(bg); bg.connect(destNode);
            try { bgmSrcNode.start(); activeAudioSources.push(bgmSrcNode); } catch (_) {}
          }
        } else if (recorder.state === 'paused' && typeof recorder.resume === 'function') {
          try { recorder.resume(); } catch (_) {}
        }

        // Schedule exact sample-accurate clip audio (supports A-Roll voice underneath B-Roll overlays!)
        if (audioCtx && masterBus && !sc.mute) {
          const audMediaId = sc.audioMediaId || media.id;
          const audBuf = audioBufferMap.get(audMediaId);
          if (audBuf) {
            try {
              const aSrc = audioCtx.createBufferSource();
              aSrc.buffer = audBuf;
              const aGain = audioCtx.createGain();
              const now = audioCtx.currentTime;
              const vol = Math.max(0.05, Math.min(1.2, sc.volume != null ? Number(sc.volume) : 1.0));
              const fadeD = Math.min(0.03, scDur / 4);
              aGain.gain.setValueAtTime(0.001, now);
              aGain.gain.linearRampToValueAtTime(vol, now + fadeD);
              if (scDur > fadeD * 2.2) {
                aGain.gain.setValueAtTime(vol, now + scDur - fadeD);
                aGain.gain.linearRampToValueAtTime(0.001, now + scDur);
              }
              aSrc.connect(aGain);
              aGain.connect(masterBus);
              const audOff = Math.max(0, Math.min(Math.max(0, audBuf.duration - 0.05), Number(sc.audioSourceStart != null ? sc.audioSourceStart : (sc.sourceStart || 0))));
              const playDur = Math.min(scDur, Math.max(0.05, audBuf.duration - audOff));
              aSrc.start(now, audOff, playDur);
              activeAudioSources.push(aSrc);
            } catch (_) {}
          }
        }

        // Schedule Peak-Aligned SFX for this scene
        if (state.sfxMode !== 'none' && state.enableSfx && sc.sfx && sc.sfx !== 'none' && audioCtx && destNode && EditorLo.AudioEngine) {
          try {
            const s = EditorLo.AudioEngine.resolveMobileSfxSample(sc.sfx, state.personalSfx, sfxUsedMap, 22050);
            const ab = audioCtx.createBuffer(1, s.samples.length, s.sampleRate);
            ab.copyToChannel(s.samples, 0);
            const sfxSrc = audioCtx.createBufferSource();
            sfxSrc.buffer = ab;
            const g = audioCtx.createGain();
            g.gain.value = 0.40;
            sfxSrc.connect(g); g.connect(destNode);
            const skipLead = (state.sfxPeakAlign !== false && s.peakSec > 0.04 && ab.duration > s.peakSec + 0.08) ? Math.min(s.peakSec * 0.65, 0.25) : 0;
            sfxSrc.start(audioCtx.currentTime, skipLead);
            activeAudioSources.push(sfxSrc);
          } catch (_) {}
        }

        // Smooth 30fps live draw loop with anti-freeze watchdog + gentle zoom interpolation + crossfade
        const segStartWall = performance.now();
        const segDurMs = scDur * 1000;
        const targetZoom = media.type === 'image'
          ? Math.max(1.03, Math.min(1.10, Number(sc.zoom) || 1.06))
          : Math.max(1.0, Math.min(1.045, Number(sc.zoom) || 1.0));
        const hasFadeIn = hasPrevScene && i > 0 && sc.transition && sc.transition !== 'none';
        const fadeInDur = 0.22;

        await new Promise((resolve) => {
          function step() {
            if (abortRef.canceled) { resolve(); return; }
            const elapsedMs = performance.now() - segStartWall;
            const localSec = Math.min(scDur, elapsedMs / 1000);
            const prog = Math.min(1, localSec / Math.max(0.1, scDur));
            const globalSec = elapsedTotalSec + localSec;

            // Smooth zoom ramp (1.0 -> targetZoom) instead of jarring jump!
            const smoothZoom = 1.0 + (targetZoom - 1.0) * prog;
            const scNow = { ...sc, zoom: smoothZoom };

            if (activeVid) {
              // Watchdog: keep video actively playing throughout scene
              if (activeVid.paused && !activeVid.ended && localSec < scDur - 0.1) {
                activeVid.play().catch(() => {});
              }
              if (activeVid.readyState >= 2 && activeVid.videoWidth > 0) {
                drawFrameFn(canvas, activeVid, scNow, globalSec, burnSubtitles);
                lastGoodCtx.drawImage(canvas, 0, 0);
                hasGoodFrame = true;
              } else if (hasGoodFrame) {
                mainCtx.drawImage(lastGoodCanvas, 0, 0);
              }
            } else if (media.imgEl) {
              drawFrameFn(canvas, media.imgEl, scNow, globalSec, burnSubtitles);
              lastGoodCtx.drawImage(canvas, 0, 0);
              hasGoodFrame = true;
            }

            // Smooth crossfade transition over first 0.22s of new scene
            if (hasFadeIn && localSec < fadeInDur) {
              const alpha = 1.0 - (localSec / fadeInDur);
              mainCtx.save();
              mainCtx.globalAlpha = Math.max(0, Math.min(1, alpha));
              mainCtx.drawImage(prevSceneCanvas, 0, 0);
              mainCtx.restore();
            }

            onProgress(Math.min(99, Math.max(5, Math.round((globalSec / totalDur) * 100))), i + 1, scenes.length);
            if (elapsedMs >= segDurMs) {
              resolve();
              return;
            }
            requestAnimationFrame(step);
          }
          requestAnimationFrame(step);
        });

        if (activeVid && !activeVid.paused) {
          try { activeVid.pause(); } catch (_) {}
        }
        elapsedTotalSec += scDur;
      }
    } finally {
      activeAudioSources.forEach((n) => { try { n.stop(); } catch (_) {} });
      for (const pv of videoPool.values()) {
        try { pv.pause(); pv.removeAttribute('src'); pv.load(); pv.remove(); } catch (_) {}
      }
      videoPool.clear();
      if (recorderStarted && recorder.state !== 'inactive') {
        try {
          if (recorder.state === 'paused' && typeof recorder.resume === 'function') recorder.resume();
          recorder.stop();
        } catch (_) {}
      }
      if (audioCtx) { try { await audioCtx.close(); } catch (_) {} }
    }

    if (abortRef.canceled) {
      throw new Error('Đã hủy xuất video.');
    }
    const result = await stopPromise;
    onProgress(100, scenes.length, scenes.length);
    return result;
  }

  EditorLo.MobileExporter = {
    pickSupportedMimeType,
    renderVideoOnDevice
  };
})(window);
