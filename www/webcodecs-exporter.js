(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  async function probeWebCodecsSupport(width, height, fps = 30) {
    if (typeof global.VideoEncoder !== 'function' || typeof global.VideoFrame !== 'function') return null;
    if (typeof global.AudioEncoder !== 'function' || typeof global.AudioData !== 'function') return null;
    if (!global.Mp4Muxer || !global.Mp4Muxer.Muxer || !global.Mp4Muxer.ArrayBufferTarget) return null;

    const w = width - (width % 2);
    const h = height - (height % 2);
    const vCodecs = ['avc1.640028', 'avc1.4D4028', 'avc1.42E01F'];
    let pickedVideo = null;
    for (const codec of vCodecs) {
      try {
        const cfg = {
          codec,
          width: w,
          height: h,
          bitrate: w * h >= 1920 * 1080 ? 9_500_000 : 6_000_000,
          framerate: fps,
          hardwareAcceleration: 'prefer-hardware'
        };
        const sup = await global.VideoEncoder.isConfigSupported(cfg);
        if (sup && sup.supported) { pickedVideo = cfg; break; }
      } catch (_) {}
    }
    if (!pickedVideo) return null;

    let pickedAudio = null;
    const aConfigs = [
      { codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 128_000 },
      { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 },
      { codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 1, bitrate: 96_000 }
    ];
    for (const ac of aConfigs) {
      try {
        const sup = await global.AudioEncoder.isConfigSupported(ac);
        if (sup && sup.supported) { pickedAudio = ac; break; }
      } catch (_) {}
    }
    if (!pickedAudio) return null;

    return { video: pickedVideo, audio: pickedAudio };
  }

  function createHiddenVideo(objectUrl) {
    const v = document.createElement('video');
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    v.style.cssText = 'position:fixed;left:0;top:0;width:160px;height:90px;opacity:0.002;z-index:-1;pointer-events:none;';
    document.body.appendChild(v);
    v.src = objectUrl;
    v.load();
    return v;
  }

  function waitVideoMetadata(v, timeoutMs = 4500) {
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

  function seekExact(v, targetSec, timeoutMs = 1500) {
    return new Promise((resolve) => {
      const maxT = Number.isFinite(v.duration) && v.duration > 0.1 ? v.duration - 0.04 : targetSec;
      const safeT = Math.max(0, Math.min(maxT, targetSec));
      if (Math.abs((v.currentTime || 0) - safeT) < 0.012 && v.readyState >= 2) {
        resolve();
        return;
      }
      let done = false;
      const fin = () => {
        if (done) return; done = true;
        clearTimeout(tm);
        v.removeEventListener('seeked', fin);
        resolve();
      };
      v.addEventListener('seeked', fin);
      const tm = setTimeout(fin, timeoutMs);
      try { v.currentTime = safeT; } catch (_) { fin(); }
    });
  }

  async function renderMixedOfflineAudio(state, scenes, mediaMap, totalDur, sampleRate, channels, options = {}) {
    const OfflineCtx = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    if (!OfflineCtx) return null;
    const totalSamples = Math.max(sampleRate, Math.ceil((totalDur + 0.15) * sampleRate));
    const octx = new OfflineCtx(channels, totalSamples, sampleRate);

    // Master limiter + optional voice clean / vocal isolation (-14 LUFS approx)
    const limiter = octx.createDynamicsCompressor();
    limiter.threshold.value = -2.0; limiter.knee.value = 6; limiter.ratio.value = 12;
    limiter.attack.value = 0.003; limiter.release.value = 0.12;
    limiter.connect(octx.destination);

    let voiceBus = limiter;
    if (state.voiceClean || state.voiceIsolate) {
      const voiceIn = octx.createGain();
      if (state.voiceIsolate && EditorLo.AudioEngine && EditorLo.AudioEngine.applyVoiceIsolationChain) {
        EditorLo.AudioEngine.applyVoiceIsolationChain(octx, voiceIn, limiter);
      } else if (EditorLo.AudioEngine && EditorLo.AudioEngine.applyBroadcastVoiceChain) {
        EditorLo.AudioEngine.applyBroadcastVoiceChain(octx, voiceIn, limiter);
      } else {
        voiceIn.connect(limiter);
      }
      voiceBus = voiceIn;
    }

    // Decode unique speech audio clips
    const decodedMap = new Map();
    const audIds = new Set();
    for (const sc of scenes) {
      if (state.muteOriginalAudio || sc.mute) continue;
      audIds.add(sc.audioMediaId || sc.mediaId);
    }
    for (const id of audIds) {
      const m = mediaMap.get(id);
      if (!m || m.type !== 'video' || m.playable === false) continue;
      if (m._decodedAudioBuffer) { decodedMap.set(id, m._decodedAudioBuffer); continue; }
      try {
        const ab = m.fileObj ? await m.fileObj.arrayBuffer() : (m.objectUrl ? await (await fetch(m.objectUrl)).arrayBuffer() : null);
        if (!ab) continue;
        const buf = await octx.decodeAudioData(ab.slice(0));
        m._decodedAudioBuffer = buf;
        decodedMap.set(id, buf);
      } catch (_) {}
    }

    // Schedule sample-accurate speech audio per scene (with 30ms anti-pop fades)
    let cursor = 0;
    const sfxUsedMap = {};
    const allowSfx = !options.disableSfx && state.sfxMode !== 'none' && state.enableSfx;
    const sfxGainMap = { hit: 0.58, accent: 0.42, soft: 0.30, bed: 0.20, low: 0.14 };
    for (const sc of scenes) {
      const scDur = Math.max(0.25, Number(sc.duration) || 1.5);
      if (!state.muteOriginalAudio && !sc.mute) {
        const aBuf = decodedMap.get(sc.audioMediaId || sc.mediaId);
        if (aBuf) {
          const src = octx.createBufferSource();
          src.buffer = aBuf;
          const g = octx.createGain();
          const vol = Math.max(0.05, Math.min(1.2, sc.volume != null ? Number(sc.volume) : 1.0));
          const fadeD = Math.min(0.03, scDur / 4);
          g.gain.setValueAtTime(0.001, cursor);
          g.gain.linearRampToValueAtTime(vol, cursor + fadeD);
          if (scDur > fadeD * 2.2) {
            g.gain.setValueAtTime(vol, cursor + scDur - fadeD);
            g.gain.linearRampToValueAtTime(0.001, cursor + scDur);
          }
          src.connect(g); g.connect(voiceBus);
          const off = Math.max(0, Math.min(Math.max(0, aBuf.duration - 0.05), Number(sc.audioSourceStart != null ? sc.audioSourceStart : (sc.sourceStart || 0))));
          const playDur = Math.min(scDur, Math.max(0.05, aBuf.duration - off));
          try { src.start(cursor, off, playDur); } catch (_) {}
        }
      }

      // Schedule Peak-Aligned VO-Relative SFX (skipped cleanly on No-SFX Dual Export!)
      if (allowSfx && sc.sfx && sc.sfx !== 'none' && EditorLo.AudioEngine) {
        try {
          const s = EditorLo.AudioEngine.resolveMobileSfxSample(sc.sfx, state.personalSfx, sfxUsedMap, sampleRate);
          const maxLen = Math.min(s.samples.length, Math.floor(1.6 * s.sampleRate));
          const sb = octx.createBuffer(1, maxLen, s.sampleRate);
          sb.copyToChannel(s.samples.subarray(0, maxLen), 0);
          const sSrc = octx.createBufferSource();
          sSrc.buffer = sb;
          const sg = octx.createGain();
          const lvl = String(sc.sfxLevel || (sc.storyRole === 'twist' ? 'hit' : 'accent')).toLowerCase();
          sg.gain.value = sfxGainMap[lvl] || 0.40;
          sSrc.connect(sg); sg.connect(limiter);
          const peakLead = (state.sfxPeakAlign !== false && s.peakSec > 0.04) ? Math.min(s.peakSec, 0.32) : 0;
          const fireAt = Math.max(0, cursor - peakLead);
          sSrc.start(fireAt);
        } catch (_) {}
      }
      cursor += scDur;
    }

    // Schedule BGM with Auto-Ducking + Comic Dropout on Twist + +4dB Outro Lift
    if ((state.bgmFile || state.enableBgm) && EditorLo.AudioEngine) {
      try {
        let bgmBuf = null;
        if (state.bgmFile) {
          const ab = await state.bgmFile.arrayBuffer();
          bgmBuf = await octx.decodeAudioData(ab.slice(0));
        } else {
          const pack = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'salon' : state.themePackId);
          const bgm = EditorLo.AudioEngine.synthesizeFlowBgm(scenes, totalDur, pack.bgmStyle, true);
          bgmBuf = await octx.decodeAudioData(bgm.wavBytes.buffer.slice(0));
        }
        if (bgmBuf) {
          const bSrc = octx.createBufferSource();
          bSrc.buffer = bgmBuf;
          bSrc.loop = bgmBuf.duration < totalDur;
          const bg = octx.createGain();
          const baseVol = Math.max(0.06, Math.min(0.75, state.bgmVolume != null ? Number(state.bgmVolume) : 0.28));
          bg.gain.setValueAtTime(baseVol, 0);
          let tCur = 0;
          for (const sc of scenes) {
            const d = Math.max(0.25, Number(sc.duration) || 1.5);
            const isTwist = Boolean(sc.bgmDropout || sc.storyRole === 'twist');
            const ducked = (state.bgmAutoDuck !== false && !state.muteOriginalAudio && !sc.mute) ? baseVol * 0.42 : baseVol;
            if (isTwist) {
              bg.gain.setTargetAtTime(0.02, Math.max(0, tCur - 0.03), 0.02);
              bg.gain.setTargetAtTime(ducked, tCur + Math.min(0.45, d * 0.4), 0.06);
            } else {
              bg.gain.setTargetAtTime(ducked, tCur, 0.08);
            }
            tCur += d;
          }
          if (totalDur >= 6) {
            bg.gain.setTargetAtTime(Math.min(0.85, baseVol * 1.58), Math.max(0, totalDur - 2.2), 0.15);
          }
          bSrc.connect(bg); bg.connect(limiter);
          bSrc.start(0, 0, totalDur);
        }
      } catch (_) {}
    }

    return await octx.startRendering();
  }

  async function renderVideoWebCodecs(state, drawFrameFn, options = {}) {
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    const burnSubtitles = options.burnSubtitles !== false;
    const abortRef = options.abortRef || { canceled: false };
    const fps = 30;

    const is1080 = options.quality !== '720p' && state.exportQuality !== '720p';
    let cw, ch;
    if (state.aspect === '9:16') { cw = is1080 ? 1080 : 720; ch = is1080 ? 1920 : 1280; }
    else if (state.aspect === '1:1') { cw = is1080 ? 1080 : 720; ch = is1080 ? 1080 : 720; }
    else { cw = is1080 ? 1920 : 1280; ch = is1080 ? 1080 : 720; }

    const caps = await probeWebCodecsSupport(cw, ch, fps);
    if (!caps) return null; // Graceful fallback to MediaRecorder

    const mediaMap = new Map((state.media || []).map((m) => [m.id, m]));
    const fallbackMedia = (state.media || []).find((x) => x.playable !== false);
    const scenes = (state.scenes || []).slice().sort((a, b) => a.start - b.start).filter((sc) => {
      const m = mediaMap.get(sc.mediaId) || fallbackMedia;
      return Boolean(m && m.playable !== false && Number(sc.duration || 0) >= 0.2);
    });
    if (!scenes.length) return null;

    const totalDur = scenes.reduce((sum, sc) => sum + Math.max(0.25, Number(sc.duration) || 1), 0);
    if (totalDur <= 0.1) return null;

    onProgress(4, 0, scenes.length);
    const mixedAudio = await renderMixedOfflineAudio(state, scenes, mediaMap, totalDur, caps.audio.sampleRate, caps.audio.numberOfChannels, options);

    const target = new global.Mp4Muxer.ArrayBufferTarget();
    const muxer = new global.Mp4Muxer.Muxer({
      target,
      video: { codec: 'avc', width: caps.video.width, height: caps.video.height },
      audio: mixedAudio ? { codec: 'aac', sampleRate: caps.audio.sampleRate, numberOfChannels: caps.audio.numberOfChannels } : undefined,
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset'
    });

    let encodeErr = null;
    const videoEncoder = new global.VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => { encodeErr = e; }
    });
    videoEncoder.configure(caps.video);

    let audioEncoder = null;
    if (mixedAudio) {
      audioEncoder = new global.AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (e) => { encodeErr = e; }
      });
      audioEncoder.configure(caps.audio);
    }

    const canvas = document.createElement('canvas');
    canvas.width = caps.video.width;
    canvas.height = caps.video.height;
    const mainCtx = canvas.getContext('2d');

    const prevCanvas = document.createElement('canvas');
    prevCanvas.width = canvas.width; prevCanvas.height = canvas.height;
    const prevCtx = prevCanvas.getContext('2d');
    let hasPrev = false;

    const videoPool = new Map();
    const acquireVideo = async (media) => {
      if (videoPool.has(media.id)) return videoPool.get(media.id);
      const v = createHiddenVideo(media.objectUrl);
      await waitVideoMetadata(v, 4500);
      videoPool.set(media.id, v);
      return v;
    };

    const frameDurUs = Math.round(1_000_000 / fps);
    let globalFrameIdx = 0;
    const totalFrames = Math.max(1, Math.round(totalDur * fps));

    try {
      let elapsedSec = 0;
      for (let i = 0; i < scenes.length; i++) {
        if (abortRef.canceled || encodeErr) break;
        const sc = scenes[i];
        const media = mediaMap.get(sc.mediaId) || fallbackMedia;
        if (!media) continue;
        const scDur = Math.max(0.25, Number(sc.duration) || 1.5);
        const scFrames = Math.max(1, Math.round(scDur * fps));
        const targetZoom = media.type === 'image'
          ? Math.max(1.03, Math.min(1.10, Number(sc.zoom) || 1.06))
          : Math.max(1.0, Math.min(1.045, Number(sc.zoom) || 1.0));
        const hasFadeIn = hasPrev && i > 0 && sc.transition && sc.transition !== 'none';
        const fadeInDur = 0.22;

        let activeVid = null;
        if (media.type === 'video') activeVid = await acquireVideo(media);

        // v3.9 Split-9:16: acquire bottom A-Roll speaker video if B-Roll overlay scene
        let splitBotVid = null;
        const isSplitBroll = (state.layoutMode === 'split_916' && state.aspect === '9:16' && sc.track === 'b_roll' && sc.audioMediaId && sc.audioMediaId !== sc.mediaId);
        if (isSplitBroll) {
          const aMed = mediaMap.get(sc.audioMediaId);
          if (aMed && aMed.type === 'video') splitBotVid = await acquireVideo(aMed);
        }

        for (let f = 0; f < scFrames; f++) {
          if (abortRef.canceled || encodeErr) break;
          const localSec = f / fps;
          const globalSec = elapsedSec + localSec;
          const prog = Math.min(1, localSec / Math.max(0.1, scDur));
          const smoothZoom = 1.0 + (targetZoom - 1.0) * prog;
          const scNow = { ...sc, zoom: smoothZoom };

          if (splitBotVid) {
            await seekExact(splitBotVid, (Number(sc.audioSourceStart) || 0) + localSec);
          }
          if (activeVid) {
            await seekExact(activeVid, (Number(sc.sourceStart) || 0) + localSec);
            drawFrameFn(canvas, activeVid, scNow, globalSec, burnSubtitles, splitBotVid);
          } else if (media.imgEl) {
            drawFrameFn(canvas, media.imgEl, scNow, globalSec, burnSubtitles, splitBotVid);
          }

          if (hasFadeIn && localSec < fadeInDur) {
            const alpha = Math.max(0, Math.min(1, 1.0 - localSec / fadeInDur));
            mainCtx.save();
            mainCtx.globalAlpha = alpha;
            mainCtx.drawImage(prevCanvas, 0, 0);
            mainCtx.restore();
          }

          // Backpressure guard so encoder queue never overflows RAM
          while (videoEncoder.encodeQueueSize > 8 && !abortRef.canceled && !encodeErr) {
            await new Promise((r) => setTimeout(r, 8));
          }

          const vf = new global.VideoFrame(canvas, {
            timestamp: globalFrameIdx * frameDurUs,
            duration: frameDurUs
          });
          videoEncoder.encode(vf, { keyFrame: globalFrameIdx % (fps * 2) === 0 });
          vf.close();

          globalFrameIdx++;
          if (globalFrameIdx % 6 === 0) {
            onProgress(Math.min(92, Math.max(6, Math.round((globalFrameIdx / totalFrames) * 90))), i + 1, scenes.length);
            await new Promise((r) => setTimeout(r, 0));
          }
        }

        prevCtx.drawImage(canvas, 0, 0);
        hasPrev = true;
        elapsedSec += scDur;
      }

      if (abortRef.canceled) throw new Error('Đã hủy xuất video.');
      if (encodeErr) throw encodeErr;

      // Encode offline mixed audio in 1024-frame planar Float32 chunks
      if (mixedAudio && audioEncoder) {
        onProgress(94, scenes.length, scenes.length);
        const sr = mixedAudio.sampleRate;
        const nCh = caps.audio.numberOfChannels;
        const totalSamp = mixedAudio.length;
        const chunkLen = 4096;
        for (let off = 0; off < totalSamp; off += chunkLen) {
          if (abortRef.canceled || encodeErr) break;
          const frames = Math.min(chunkLen, totalSamp - off);
          const planar = new Float32Array(frames * nCh);
          for (let c = 0; c < nCh; c++) {
            const chData = mixedAudio.getChannelData(Math.min(c, mixedAudio.numberOfChannels - 1));
            planar.set(chData.subarray(off, off + frames), c * frames);
          }
          const ad = new global.AudioData({
            format: 'f32-planar',
            sampleRate: sr,
            numberOfFrames: frames,
            numberOfChannels: nCh,
            timestamp: Math.round((off / sr) * 1_000_000),
            data: planar
          });
          audioEncoder.encode(ad);
          ad.close();
          if (audioEncoder.encodeQueueSize > 16) await new Promise((r) => setTimeout(r, 4));
        }
      }

      onProgress(97, scenes.length, scenes.length);
      await videoEncoder.flush();
      if (audioEncoder) await audioEncoder.flush();
      if (encodeErr) throw encodeErr;
      muxer.finalize();

      onProgress(100, scenes.length, scenes.length);
      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      return { blob, mimeType: 'video/mp4', ext: 'mp4', engine: 'WebCodecs Hardware MP4' };
    } finally {
      try { videoEncoder.close(); } catch (_) {}
      if (audioEncoder) { try { audioEncoder.close(); } catch (_) {} }
      for (const pv of videoPool.values()) {
        try { pv.pause(); pv.removeAttribute('src'); pv.load(); pv.remove(); } catch (_) {}
      }
      videoPool.clear();
    }
  }

  EditorLo.WebCodecsExporter = {
    probeWebCodecsSupport,
    renderVideoWebCodecs
  };
})(window);
