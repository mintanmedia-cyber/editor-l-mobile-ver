(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  function pickSupportedMimeType() {
    if (typeof MediaRecorder === 'undefined') return null;
    const candidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm'
    ];
    for (const mime of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(mime)) return mime;
      } catch (_) {}
    }
    return '';
  }

  async function renderVideoOnDevice(state, drawFrameFn, options = {}) {
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    const burnSubtitles = options.burnSubtitles !== false;
    const abortRef = options.abortRef || { canceled: false };

    const mime = pickSupportedMimeType();
    if (mime === null) {
      throw new Error('Trình duyệt trên máy này chưa hỗ trợ ghi video trực tiếp. Hãy dùng nút Xuất phụ đề .SRT hoặc Xuất gói .ZIP.');
    }

    const scenes = (state.scenes || []).slice().sort((a, b) => a.start - b.start);
    if (!scenes.length) throw new Error('Chưa có phân cảnh nào trên timeline.');

    const totalDur = scenes.reduce((mx, sc) => Math.max(mx, sc.start + sc.duration), 0);
    if (totalDur <= 0.1) throw new Error('Thời lượng timeline quá ngắn.');

    // Render canvas sized cleanly for fast smooth mobile encoding (720p portrait/landscape)
    const canvas = document.createElement('canvas');
    if (state.aspect === '9:16') { canvas.width = 720; canvas.height = 1280; }
    else if (state.aspect === '1:1') { canvas.width = 720; canvas.height = 720; }
    else { canvas.width = 1280; canvas.height = 720; }

    const vid = document.createElement('video');
    vid.playsInline = true;
    vid.setAttribute('webkit-playsinline', 'true');
    vid.crossOrigin = 'anonymous';
    vid.muted = false;
    vid.volume = 1.0;

    // Mix original video audio + optional BGM/SFX cleanly into MediaRecorder
    let audioCtx = null;
    let destNode = null;
    let vidGain = null;
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        if (audioCtx.state === 'suspended') await audioCtx.resume();
        destNode = audioCtx.createMediaStreamDestination();
        const mediaSrc = audioCtx.createMediaElementSource(vid);
        vidGain = audioCtx.createGain();
        vidGain.gain.value = 1.0;
        mediaSrc.connect(vidGain);
        if (state.voiceClean) {
          const hp = audioCtx.createBiquadFilter();
          hp.type = 'highpass'; hp.frequency.value = 80; hp.Q.value = 0.707;
          const comp = audioCtx.createDynamicsCompressor();
          comp.threshold.value = -20; comp.knee.value = 18; comp.ratio.value = 3;
          comp.attack.value = 0.015; comp.release.value = 0.18;
          vidGain.connect(hp); hp.connect(comp); comp.connect(destNode);
        } else {
          vidGain.connect(destNode);
        }
      }
    } catch (_) {
      audioCtx = null;
      destNode = null;
    }

    const canvasStream = canvas.captureStream(30);
    const tracks = [...canvasStream.getVideoTracks()];
    if (destNode && destNode.stream && destNode.stream.getAudioTracks().length) {
      tracks.push(...destNode.stream.getAudioTracks());
    }
    const combinedStream = new MediaStream(tracks);

    const recOptions = mime ? { mimeType: mime, videoBitsPerSecond: 4500000 } : { videoBitsPerSecond: 4500000 };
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

    // Optional BGM buffer playback synchronized with export
    let bgmSource = null;
    if (state.enableBgm && audioCtx && destNode && EditorLo.AudioEngine) {
      try {
        const pack = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'salon' : state.themePackId);
        const bgm = EditorLo.AudioEngine.synthesizeFlowBgm(scenes, totalDur, pack.bgmStyle, true);
        const ab = await audioCtx.decodeAudioData(bgm.wavBytes.buffer.slice(0));
        bgmSource = audioCtx.createBufferSource();
        bgmSource.buffer = ab;
        const g = audioCtx.createGain();
        g.gain.value = 0.25;
        bgmSource.connect(g); g.connect(destNode);
      } catch (_) { bgmSource = null; }
    }

    recorder.start(250);
    if (bgmSource) { try { bgmSource.start(); } catch (_) {} }

    let loadedUrl = '';
    const mediaMap = new Map((state.media || []).map((m) => [m.id, m]));

    try {
      for (let i = 0; i < scenes.length; i++) {
        if (abortRef.canceled) break;
        const sc = scenes[i];
        const media = mediaMap.get(sc.mediaId) || state.media[0];
        if (!media) continue;

        // Play SFX at scene start if enabled
        if (state.sfxMode !== 'none' && state.enableSfx && sc.sfx && sc.sfx !== 'none' && audioCtx && destNode && EditorLo.AudioEngine) {
          try {
            const s = EditorLo.AudioEngine.resolveMobileSfxSample(sc.sfx, state.personalSfx, sfxUsedMap, 22050);
            const ab = audioCtx.createBuffer(1, s.samples.length, s.sampleRate);
            ab.copyToChannel(s.samples, 0);
            const sfxSrc = audioCtx.createBufferSource();
            sfxSrc.buffer = ab;
            const g = audioCtx.createGain();
            g.gain.value = 0.42;
            sfxSrc.connect(g); g.connect(destNode);
            const skipLead = (state.sfxPeakAlign !== false && s.peakSec > 0.04 && ab.duration > s.peakSec + 0.08) ? Math.min(s.peakSec * 0.65, 0.25) : 0;
            sfxSrc.start(audioCtx.currentTime, skipLead);
          } catch (_) {}
        }

        if (media.type === 'video') {
          if (loadedUrl !== media.objectUrl) {
            loadedUrl = media.objectUrl;
            vid.src = media.objectUrl;
            await new Promise((res) => {
              const ok = () => { vid.removeEventListener('loadeddata', ok); res(); };
              vid.addEventListener('loadeddata', ok);
              setTimeout(res, 2500);
              vid.load();
            });
          }
          const seekT = Math.max(0, Math.min((media.duration || 10) - 0.05, sc.sourceStart || 0));
          await new Promise((res) => {
            const ok = () => { vid.removeEventListener('seeked', ok); res(); };
            vid.addEventListener('seeked', ok);
            setTimeout(res, 900);
            try { vid.currentTime = seekT; } catch (_) { res(); }
          });

          // Smooth 30ms fade-in/out on audio gain
          if (audioCtx && vidGain) {
            const now = audioCtx.currentTime;
            vidGain.gain.cancelScheduledValues(now);
            vidGain.gain.setValueAtTime(0.001, now);
            vidGain.gain.linearRampToValueAtTime(1.0, now + 0.03);
            if (sc.duration > 0.08) {
              vidGain.gain.setValueAtTime(1.0, now + sc.duration - 0.03);
              vidGain.gain.linearRampToValueAtTime(0.001, now + sc.duration);
            }
          }
          try { await vid.play(); } catch (_) {}
        } else {
          if (!vid.paused) vid.pause();
        }

        const segStartWall = performance.now();
        const segDurMs = Math.max(250, sc.duration * 1000);
        await new Promise((resolve) => {
          function step() {
            if (abortRef.canceled) { resolve(); return; }
            const elapsedMs = performance.now() - segStartWall;
            const localSec = Math.min(sc.duration, elapsedMs / 1000);
            const globalSec = sc.start + localSec;
            const srcEl = media.type === 'image' ? media.imgEl : (vid.readyState >= 2 ? vid : null);
            drawFrameFn(canvas, srcEl, sc, globalSec, burnSubtitles);
            onProgress(Math.min(99, Math.round((globalSec / totalDur) * 100)), i + 1, scenes.length);
            if (elapsedMs >= segDurMs) {
              resolve();
              return;
            }
            requestAnimationFrame(step);
          }
          requestAnimationFrame(step);
        });
      }
    } finally {
      if (!vid.paused) vid.pause();
      if (bgmSource) { try { bgmSource.stop(); } catch (_) {} }
      if (recorder.state !== 'inactive') recorder.stop();
      vid.removeAttribute('src');
      vid.load();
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
