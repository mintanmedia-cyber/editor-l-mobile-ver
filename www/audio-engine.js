(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});
  let sharedAudioCtx = null;

  async function ensureAudioContext() {
    const AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (!AudioCtx) throw new Error('Thiết bị không hỗ trợ Web Audio API.');
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') { try { await sharedAudioCtx.resume(); } catch (_) {} }
    return sharedAudioCtx;
  }

  function applyEdgeFades30ms(samples, sampleRate, fadeSec = 0.03) {
    const out = samples instanceof Float32Array ? new Float32Array(samples) : Float32Array.from(samples);
    const fadeLen = Math.min(Math.floor(out.length / 2), Math.max(1, Math.floor(sampleRate * fadeSec)));
    for (let i = 0; i < fadeLen; i++) {
      const g = i / fadeLen;
      out[i] *= g;
      out[out.length - 1 - i] *= g;
    }
    return out;
  }

  function encodeWavPCM16(floatSamples, sampleRate) {
    const safe = applyEdgeFades30ms(floatSamples, sampleRate, 0.03);
    const n = safe.length;
    const buffer = new ArrayBuffer(44 + n * 2);
    const view = new DataView(buffer);
    const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
    writeStr(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true);
    writeStr(8, 'WAVE'); writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    writeStr(36, 'data'); view.setUint32(40, n * 2, true);
    let offset = 44;
    for (let i = 0; i < n; i++) {
      let s = Number.isFinite(safe[i]) ? safe[i] : 0;
      s = s > 1 ? 1 : (s < -1 ? -1 : s);
      view.setInt16(offset, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
      offset += 2;
    }
    return new Uint8Array(buffer);
  }

  async function analyzeMediaAudio(mediaItem, options = {}) {
    const dur = Math.max(0.5, Number(mediaItem.duration) || 5);
    const fallback = {
      keepRanges: [{ start: 0, end: dur }], silenceRanges: [],
      peaks: Array.from({ length: 80 }, (_, i) => 0.15 + 0.5 * Math.abs(Math.sin(i * 0.45))),
      totalSec: dur, savedSec: 0, decoded: false, hasSpeech: false, speechRatio: 0, noiseFloor: -45
    };
    if (mediaItem.type === 'image' || (!mediaItem.fileObj && !mediaItem.objectUrl)) return fallback;
    if (mediaItem.fileObj && mediaItem.fileObj.size > 200 * 1024 * 1024) return fallback;
    try {
      const ctx = await ensureAudioContext();
      const arrBuf = mediaItem.fileObj ? await mediaItem.fileObj.arrayBuffer() : await (await fetch(mediaItem.objectUrl)).arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrBuf.slice(0));
      const ch0 = audioBuf.getChannelData(0);
      const sr = audioBuf.sampleRate;
      const totalSec = audioBuf.duration || dur;
      // Auto-Editor style breath margins: natural pre/post padding prevents clipping Vietnamese word endings!
      const minSilenceSec = options.minSilenceSec != null ? Number(options.minSilenceSec) : 0.42;
      const preMarginSec = options.paddingSec != null ? Number(options.paddingSec) : 0.16;
      const postMarginSec = options.paddingSec != null ? Number(options.paddingSec) : 0.18;
      const minKeepSec = 0.42;
      const winSec = 0.025;
      const winSize = Math.max(1, Math.floor(sr * winSec));
      const numWin = Math.ceil(ch0.length / winSize);
      const isSilent = new Uint8Array(numWin);
      const rawPeaks = new Float32Array(numWin);
      const winDbs = new Float32Array(numWin);
      const winZcr = new Float32Array(numWin);
      // 1-pole highpass (~240Hz) removes AC/traffic/wind rumble before measuring speech energy!
      const hpAlpha = sr / (sr + 2 * Math.PI * 240);
      let hpPrevIn = 0, hpPrevOut = 0;
      for (let w = 0; w < numWin; w++) {
        const s = w * winSize, e = Math.min(ch0.length, s + winSize);
        let sumSq = 0, maxAbs = 0, zc = 0, prevSign = 0;
        for (let i = s; i < e; i++) {
          const rawV = ch0[i];
          const v = hpAlpha * (hpPrevOut + rawV - hpPrevIn);
          hpPrevIn = rawV;
          hpPrevOut = v;
          sumSq += v * v;
          const a = Math.abs(rawV); if (a > maxAbs) maxAbs = a;
          const sign = v >= 0 ? 1 : -1;
          if (i > s && sign !== prevSign) zc++;
          prevSign = sign;
        }
        const nSamp = Math.max(1, e - s);
        const rms = Math.sqrt(sumSq / nSamp);
        winDbs[w] = rms > 1e-7 ? 20 * Math.log10(rms) : -120;
        rawPeaks[w] = maxAbs;
        winZcr[w] = (zc / nSamp) * sr; // crossings/sec
      }
      // Adaptive Noise-Floor + Speech-Band ZCR VAD
      const validDbs = [];
      for (let w = 0; w < numWin; w++) { if (winDbs[w] > -100) validDbs.push(winDbs[w]); }
      validDbs.sort((a, b) => a - b);
      const noiseFloor = validDbs.length ? validDbs[Math.floor(validDbs.length * 0.18)] : -45;
      const speechPeak = validDbs.length ? validDbs[Math.floor(validDbs.length * 0.88)] : -18;
      const dynamicRange = Math.max(0, speechPeak - noiseFloor);
      const adaptiveThresh = Math.max(-42, Math.min(-17, noiseFloor + Math.max(5.2, dynamicRange * 0.34)));
      const threshDb = options.thresholdDb != null ? Number(options.thresholdDb) : adaptiveThresh;
      let activeCount = 0;
      let speechLikeCount = 0;
      for (let w = 0; w < numWin; w++) {
        const loud = winDbs[w] >= threshDb;
        // Human voice sits roughly within 120..5200 zero-crossings/sec (rejects pure sub-bass hum & pure hiss)
        const voiceBand = winZcr[w] >= 120 && winZcr[w] <= 5400;
        const sil = (loud && (voiceBand || winDbs[w] > threshDb + 6)) ? 0 : 1;
        isSilent[w] = sil;
        if (!sil) { activeCount++; if (voiceBand) speechLikeCount++; }
      }
      const speechRatio = activeCount / Math.max(1, numWin);
      const hasSpeech = totalSec >= 2.0 && speechPeak > -28 && dynamicRange >= 8.0 && speechRatio >= 0.12 && speechRatio <= 0.88 && (speechLikeCount / Math.max(1, activeCount)) >= 0.35;
      const targetBins = 160, peaks = [], binSize = Math.max(1, Math.floor(numWin / targetBins));
      for (let b = 0; b < targetBins; b++) {
        const start = b * binSize, end = Math.min(numWin, start + binSize);
        let mx = 0;
        for (let i = start; i < end; i++) if (rawPeaks[i] > mx) mx = rawPeaks[i];
        peaks.push(Number(Math.min(1, mx).toFixed(3)));
      }
      const silenceRanges = [];
      let st = -1;
      for (let w = 0; w <= numWin; w++) {
        const silent = w < numWin ? isSilent[w] === 1 : false;
        if (silent && st === -1) st = w;
        else if (!silent && st !== -1) {
          const t0 = st * winSec, t1 = Math.min(totalSec, w * winSec);
          if (t1 - t0 >= minSilenceSec) {
            const a = Math.min(t1, t0 + postMarginSec), b = Math.max(a, t1 - preMarginSec);
            if (b - a >= 0.16) silenceRanges.push({ start: Number(a.toFixed(3)), end: Number(b.toFixed(3)) });
          }
          st = -1;
        }
      }
      const keep = [];
      let cur = 0;
      for (const srng of silenceRanges) {
        if (srng.start - cur >= minKeepSec) keep.push({ start: Number(cur.toFixed(3)), end: Number(srng.start.toFixed(3)) });
        cur = srng.end;
      }
      if (totalSec - cur >= minKeepSec) keep.push({ start: Number(cur.toFixed(3)), end: Number(totalSec.toFixed(3)) });
      const keepRanges = keep.length ? keep : [{ start: 0, end: totalSec }];
      const keptSec = keepRanges.reduce((acc, r) => acc + (r.end - r.start), 0);
      return { keepRanges, silenceRanges, peaks, totalSec, savedSec: Number(Math.max(0, totalSec - keptSec).toFixed(2)), decoded: true, hasSpeech, speechRatio: Number(speechRatio.toFixed(2)), noiseFloor: Number(noiseFloor.toFixed(1)), threshDb: Number(threshDb.toFixed(1)) };
    } catch (_) {
      return fallback;
    }
  }

  const SFX_CATALOG = [
    { id: 'pop', name: 'Pop (Hiện chữ)', duration: 0.16 },
    { id: 'tick', name: 'Tick (Nhịp / Đếm số)', duration: 0.10 },
    { id: 'ding', name: 'Ding (Điểm cộng / Số liệu)', duration: 0.58 },
    { id: 'cutlin', name: 'Cutlin (Nhấn thông số)', duration: 0.24 },
    { id: 'swish', name: 'Swish (Chuyển cảnh nhẹ)', duration: 0.36 },
    { id: 'whoosh', name: 'Whoosh (Chuyển cảnh mạnh)', duration: 0.44 },
    { id: 'impact', name: 'Impact / Hit (Twist & Cao trào)', duration: 0.65 },
    { id: 'stamp', name: 'Stamp (Đóng dấu chữ)', duration: 0.30 },
    { id: 'riser', name: 'Riser (Tăng nhịp)', duration: 1.05 },
    { id: 'camera', name: 'Camera Shutter', duration: 0.24 },
    { id: 'glitch', name: 'Glitch / Scratch', duration: 0.26 },
    { id: 'cash', name: 'Cash / Coin', duration: 0.58 },
    { id: 'success', name: 'Success (Hoàn thành)', duration: 0.48 },
    { id: 'fail', name: 'Fail / Wrong Soft', duration: 0.45 },
    { id: 'heartbeat', name: 'Heartbeat (Hồi hộp)', duration: 0.68 },
    { id: 'paper', name: 'Paper Flip', duration: 0.28 },
    { id: 'wrong_soft', name: 'Wrong Soft (Nhược điểm dịu tai)', duration: 0.42 },
    { id: 'ui_hint', name: 'UI Hint (Trích dẫn)', duration: 0.30 },
    { id: 'hit', name: 'Sub Bass Hit (Recap)', duration: 0.52 },
    { id: 'click', name: 'Tech Click', duration: 0.12 }
  ];

  // VO-relative SFX auto-leveling table (capped at -4 dBFS / ~0.63 linear)
  const VO_SFX_GAIN = { hit: 0.62, accent: 0.44, soft: 0.31, bed: 0.20, low: 0.14 };
  const MAX_ONESHOT_TAIL_SEC = 1.6;

  function resolveProceduralVoiceId(rawId) {
    const k = String(rawId || 'pop').toLowerCase().trim().replace(/[\s-]+/g, '_');
    const alias = {
      popup: 'pop', appear: 'pop', bubble: 'pop', blip: 'pop', boop: 'pop', word: 'pop', bounce: 'pop',
      clock: 'tick', timer: 'tick', countdown: 'tick', typing: 'tick', keyboard: 'tick', count: 'tick', click: 'tick',
      swoosh: 'whoosh', swipe: 'whoosh', wipe: 'whoosh', transition: 'whoosh', flick: 'whoosh', zoom: 'whoosh', wind: 'whoosh',
      punch: 'impact', boom: 'impact', thud: 'impact', bass_drop: 'impact', explosion: 'impact', thunder: 'impact', gong: 'impact', cinematic: 'impact', hit: 'impact',
      slam: 'stamp', knock: 'stamp', door: 'stamp',
      bell: 'ding', chime: 'ding', notification: 'ding', alert: 'ding', magic: 'ding', sparkle: 'ding', shine: 'ding', spark: 'ding',
      rise: 'riser', buildup: 'riser', tension: 'riser', drum_roll: 'riser',
      shutter: 'camera', photo: 'camera', mechanical: 'camera',
      digital: 'glitch', tech: 'glitch', comedy_stop: 'glitch', scratch: 'glitch',
      money: 'cash', coin: 'cash', kaching: 'cash',
      correct: 'success', win: 'success', level_up: 'success', end: 'success',
      wrong: 'fail', error: 'fail', buzzer: 'fail', wrong_soft: 'fail',
      pulse: 'heartbeat', flip: 'paper', page: 'paper', newspaper: 'paper'
    };
    return alias[k] || (SFX_CATALOG.some((s) => s.id === k) ? k : 'pop');
  }

  function synthesizeSfxSamples(sfxId, sampleRate = 22050) {
    const voice = resolveProceduralVoiceId(sfxId);
    const meta = SFX_CATALOG.find((s) => s.id === voice) || SFX_CATALOG[0];
    const len = Math.floor(Math.min(MAX_ONESHOT_TAIL_SEC, meta.duration) * sampleRate);
    const buf = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate, p = i / Math.max(1, len - 1);
      const env = Math.min(1, p * 22) * Math.min(1, (1 - p) * 14);
      let v = 0;
      if (voice === 'pop') {
        const freq = 540 * Math.exp(-16 * t) + 130;
        v = Math.sin(2 * Math.PI * freq * t) * Math.exp(-16 * t) * 0.85;
      } else if (voice === 'tick') {
        v = (Math.sin(2 * Math.PI * 2350 * t) * 0.65 + (Math.random() * 2 - 1) * 0.35) * Math.exp(-65 * t) * 0.82;
      } else if (voice === 'ding') {
        v = (Math.sin(2 * Math.PI * 1046.5 * t) * 0.6 + Math.sin(2 * Math.PI * 1567.98 * t) * 0.35) * Math.exp(-5.2 * t) * 0.72;
      } else if (voice === 'cutlin') {
        const sweep = 1200 * Math.exp(-12 * t) + 420;
        v = Math.sin(2 * Math.PI * sweep * t) * Math.exp(-11 * t) * 0.75;
      } else if (voice === 'swish') {
        v = ((Math.random() * 2 - 1) * 0.4 + Math.sin(2 * Math.PI * (260 + 680 * p) * t) * 0.3) * Math.sin(Math.PI * p) * 0.62;
      } else if (voice === 'whoosh') {
        v = ((Math.random() * 2 - 1) * 0.55 + Math.sin(2 * Math.PI * (160 + 920 * p) * t) * 0.35) * Math.sin(Math.PI * p) * 0.72;
      } else if (voice === 'impact') {
        const f = 120 * Math.exp(-9 * t) + 42;
        v = (Math.sin(2 * Math.PI * f * t) * 0.88 + (Math.random() * 2 - 1) * Math.exp(-36 * t) * 0.45) * Math.exp(-4.8 * t);
      } else if (voice === 'stamp') {
        const f = 210 * Math.exp(-26 * t) + 68;
        v = (Math.sin(2 * Math.PI * f * t) * 0.82 + (Math.random() * 2 - 1) * Math.exp(-55 * t) * 0.48) * Math.exp(-14 * t);
      } else if (voice === 'camera') {
        const e1 = Math.exp(-85 * t), e2 = t >= 0.075 ? Math.exp(-75 * (t - 0.075)) : 0;
        v = ((Math.random() * 2 - 1) * 0.72 + Math.sin(2 * Math.PI * 1650 * t) * 0.32) * (e1 + 0.75 * e2);
      } else if (voice === 'glitch') {
        const stp = Math.floor(t * 50);
        const f = [420, 1380, 260, 1920, 680][stp % 5];
        v = ((Math.sin(2 * Math.PI * f * t) >= 0 ? 0.5 : -0.5) + (Math.random() * 2 - 1) * 0.3) * Math.exp(-7 * t);
      } else if (voice === 'cash') {
        const rattle = t < 0.11 ? (Math.random() * 2 - 1) * 0.45 * Math.exp(-30 * t) : 0;
        const tb = Math.max(0, t - 0.075);
        const bell = t >= 0.075 ? (Math.sin(2 * Math.PI * 1975 * tb) * 0.55 + Math.sin(2 * Math.PI * 2637 * tb) * 0.35) * Math.exp(-7.5 * tb) : 0;
        v = rattle + bell;
      } else if (voice === 'success') {
        const notes = [[0, 523.25], [0.09, 659.25], [0.18, 783.99]];
        for (const [ns, nf] of notes) {
          if (t >= ns) v += Math.sin(2 * Math.PI * nf * (t - ns)) * Math.exp(-8.5 * (t - ns)) * 0.42;
        }
      } else if (voice === 'fail') {
        const f = t < 0.2 ? 285 : 210;
        v = (Math.sin(2 * Math.PI * f * t) * 0.65 + Math.sin(2 * Math.PI * f * 0.5 * t) * 0.25) * Math.exp(-5.0 * t) * 0.62;
      } else if (voice === 'heartbeat') {
        const b1 = Math.sin(2 * Math.PI * 58 * t) * Math.exp(-15 * t);
        const b2 = t >= 0.22 ? Math.sin(2 * Math.PI * 52 * (t - 0.22)) * Math.exp(-13 * (t - 0.22)) * 0.85 : 0;
        v = (b1 + b2) * 0.90;
      } else if (voice === 'paper') {
        v = (Math.random() * 2 - 1) * Math.sin(Math.PI * p) * (0.5 + 0.25 * Math.sin(2 * Math.PI * 16 * t)) * 0.62;
      } else if (voice === 'ui_hint') {
        v = (Math.sin(2 * Math.PI * 740 * t) * 0.5 + Math.sin(2 * Math.PI * 987.77 * t) * 0.35) * Math.exp(-8 * t) * 0.55;
      } else if (voice === 'riser') {
        const f = 140 + 1080 * p * p;
        v = (Math.sin(2 * Math.PI * f * t) * 0.55 + (Math.random() * 2 - 1) * 0.18 * p) * p * 0.68;
      } else {
        v = Math.sin(2 * Math.PI * 1850 * t) * Math.exp(-40 * t) * 0.70;
      }
      buf[i] = Math.tanh(v * 1.1) * 0.78 * env;
    }
    return { wavBytes: encodeWavPCM16(buf, sampleRate), samples: buf, sampleRate, duration: len / sampleRate };
  }

  async function previewSfx(sfxId) {
    try {
      const ctx = await ensureAudioContext();
      const s = synthesizeSfxSamples(sfxId, 22050);
      const ab = ctx.createBuffer(1, s.samples.length, s.sampleRate);
      ab.copyToChannel(s.samples, 0);
      const src = ctx.createBufferSource();
      src.buffer = ab;
      const gain = ctx.createGain();
      gain.gain.value = 0.5;
      src.connect(gain); gain.connect(ctx.destination); src.start();
    } catch (_) {}
  }

  function synthesizeFlowBgm(scenes, totalDurationSec, style = 'tech', autoDuck = true) {
    const sr = 22050, dur = Math.max(2, Math.min(240, totalDurationSec || 12)), len = Math.floor(dur * sr);
    const out = new Float32Array(len);
    const chordMap = {
      cinematic: [[130.81, 164.81, 196.0], [110.0, 130.81, 164.81], [146.83, 174.61, 220.0], [98.0, 123.47, 146.83]],
      viral: [[174.61, 220.0, 261.63], [196.0, 246.94, 293.66], [220.0, 261.63, 329.63], [164.81, 196.0, 246.94]],
      vlog: [[261.63, 329.63, 392.0], [220.0, 261.63, 329.63], [174.61, 220.0, 261.63], [196.0, 246.94, 293.66]],
      tech: [[220.0, 261.63, 329.63], [174.61, 220.0, 261.63], [196.0, 246.94, 293.66], [164.81, 196.0, 246.94]]
    };
    const chords = chordMap[style] || chordMap.tech;
    const beatSec = style === 'viral' ? 0.48 : (style === 'cinematic' ? 0.72 : 0.56);
    const speechZones = (scenes || []).filter((sc) => sc.subtitle && sc.subtitle.trim().length > 0).map((sc) => [sc.start, sc.start + sc.duration]);
    const dropoutZones = (scenes || []).filter((sc) => sc.bgmDropout || sc.storyRole === 'twist').map((sc) => [Math.max(0, sc.start - 0.05), sc.start + 0.45]);
    const outroLiftAt = dur >= 6 ? (dur - 2.4) : dur + 1;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const chord = chords[Math.floor(t / (beatSec * 4)) % chords.length];
      let pad = 0;
      for (let c = 0; c < chord.length; c++) pad += Math.sin(2 * Math.PI * chord[c] * t) * 0.105;
      const bPos = (t % beatSec) / beatSec;
      const pulse = Math.sin(2 * Math.PI * (64 * Math.exp(-10 * bPos) + 34) * bPos) * Math.exp(-10 * bPos) * 0.14;
      const env = Math.min(1, t / 0.8) * Math.min(1, (dur - t) / 1.2);
      let duck = 1.0;
      if (autoDuck && speechZones.length) {
        for (let z = 0; z < speechZones.length; z++) {
          if (t >= speechZones[z][0] && t <= speechZones[z][1]) { duck = 0.45; break; }
        }
      }
      for (let d = 0; d < dropoutZones.length; d++) {
        if (t >= dropoutZones[d][0] && t <= dropoutZones[d][1]) { duck = 0.04; break; }
      }
      if (t >= outroLiftAt) duck = Math.min(1.58, duck * 1.58);
      out[i] = (pad + pulse) * 0.40 * env * duck;
    }
    return { wavBytes: encodeWavPCM16(out, sr), samples: out, duration: dur };
  }

  const MOB_ALIAS_MOTION = {
    pop: 'word', popup: 'word', appear: 'word', ding: 'word', bell: 'word', chime: 'word', cutlin: 'word',
    click: 'word', tick: 'word', ui_hint: 'word', wrong_soft: 'end', fail: 'end', wrong: 'end', buzzer: 'end',
    success: 'end', correct: 'end', swish: 'whoosh', whoosh: 'whoosh', swoosh: 'whoosh', swipe: 'whoosh',
    wipe: 'whoosh', flick: 'whoosh', zoom: 'whoosh', transition: 'whoosh', riser: 'buildup', rise: 'buildup',
    tension: 'buildup', drum_roll: 'buildup', buildup: 'buildup', hit: 'impact', impact: 'impact', stamp: 'impact',
    slam: 'impact', punch: 'impact', thud: 'impact', boom: 'impact', bass_drop: 'impact', thunder: 'impact',
    gong: 'impact', lock: 'impact', camera: 'mechanical', shutter: 'mechanical', photo: 'mechanical',
    mechanical: 'mechanical', spark: 'spark', shine: 'shine', magic: 'shine', typing: 'typing', keyboard: 'typing',
    count: 'count', cash: 'count', money: 'count', coin: 'count', clock: 'clock', timer: 'clock',
    bounce: 'bounce', cinematic: 'cinematic', heartbeat: 'cinematic', paper: 'roll', flip: 'roll',
    glitch: 'glitch', comedy_stop: 'glitch', scratch: 'glitch', crowd: 'ambience', laugh: 'ambience', wind: 'ambience'
  };

  function measurePeakSec(samples, sr) {
    if (!samples || !samples.length) return 0;
    let maxA = 0, peakIdx = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i]);
      if (a > maxA) { maxA = a; peakIdx = i; }
    }
    return Number((peakIdx / Math.max(1, sr || 22050)).toFixed(4));
  }

  function classifyMobileSfxName(name, durSec) {
    const s = String(name || '').toLowerCase();
    if (/whoosh|swoosh|swipe|swish|luot|vuot|whip|flick|zoom|wipe/.test(s)) return 'whoosh';
    if (/impact|hit|slam|boom|punch|lock|sub|drop/.test(s)) return 'impact';
    if (/rise|riser|buildup|swell|dang/.test(s)) return 'buildup';
    if (/camera|shutter|mechanical|man trap|may anh|focus/.test(s)) return 'mechanical';
    if (/clock|timer|dong ho/.test(s)) return 'clock';
    if (/typing|keyboard|ban phim/.test(s)) return 'typing';
    if (/count|coin|cash|dem so/.test(s)) return 'count';
    if (/shine|spark|magic|lap lanh/.test(s)) return 'spark';
    if (/bounce|spring|lo xo/.test(s)) return 'bounce';
    if (/cinematic|epic|open|intro/.test(s)) return 'cinematic';
    if (/pop|click|tap|tick|ding|cutlin|word|cham|tach/.test(s)) return 'word';
    return durSec <= 0.35 ? 'word' : 'whoosh';
  }

  async function importPersonalSfxFiles(fileList) {
    const AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (!AudioCtx) throw new Error('Trình duyệt không hỗ trợ Web Audio API.');
    const ctx = new AudioCtx();
    const imported = [];
    try {
      for (const f of Array.from(fileList || [])) {
        if (!f || f.size > 15 * 1024 * 1024) continue;
        try {
          const ab = await f.arrayBuffer();
          const dec = await ctx.decodeAudioData(ab.slice(0));
          const sr = dec.sampleRate || 44100;
          if (dec.duration > 8.5) continue; // skip long music tracks (>8.5s)
          const ch0 = dec.getChannelData(0);
          const mono = new Float32Array(ch0.length);
          if (dec.numberOfChannels > 1) {
            const ch1 = dec.getChannelData(1);
            for (let i = 0; i < ch0.length; i++) mono[i] = 0.5 * (ch0[i] + ch1[i]);
          } else {
            mono.set(ch0);
          }
          const peakSec = measurePeakSec(mono, sr);
          const motion = classifyMobileSfxName(f.name, dec.duration);
          imported.push({
            id: 'U_' + Math.random().toString(36).slice(2, 10),
            name: f.name.replace(/\.[^.]+$/, ''),
            motion,
            samples: mono,
            sampleRate: sr,
            duration: Number(dec.duration.toFixed(3)),
            peakSec
          });
        } catch (_) {}
      }
    } finally {
      try { await ctx.close(); } catch (_) {}
    }
    return imported;
  }

  function resolveMobileSfxSample(sfxId, personalList, usedMap, sampleRate = 22050) {
    const alias = String(sfxId || 'pop').toLowerCase().trim();
    const wantedMotion = MOB_ALIAS_MOTION[alias] || alias;
    const pool = Array.isArray(personalList) ? personalList : [];
    const used = usedMap || {};

    let best = null, bestScore = -1e9;
    for (const item of pool) {
      if (item.motion !== wantedMotion && !(wantedMotion === 'word' && item.duration <= 0.35)) continue;
      let sc = item.motion === wantedMotion ? 3.0 : 1.0;
      if (item.name.toLowerCase().includes(alias)) sc += 3.0;
      sc -= Math.min(2.5, (used[item.id] || 0) * 0.6);
      if (sc > bestScore) { bestScore = sc; best = item; }
    }
    if (best) {
      used[best.id] = (used[best.id] || 0) + 1;
      return { samples: best.samples, sampleRate: best.sampleRate, peakSec: best.peakSec, name: best.name, source: 'personal' };
    }
    const syn = synthesizeSfxSamples(alias, sampleRate);
    return {
      samples: syn.samples,
      sampleRate: syn.sampleRate,
      peakSec: measurePeakSec(syn.samples, syn.sampleRate),
      name: alias,
      source: 'builtin'
    };
  }

  function mixMobileSfxStemWav(scenes, totalDurSec, state) {
    const sr = 22050;
    const dur = Math.max(2, Math.min(300, Number(totalDurSec) || 10));
    const totalLen = Math.floor(dur * sr);
    const out = new Float32Array(totalLen);
    const used = {};
    const peakOn = state.sfxPeakAlign !== false;
    let placed = 0;

    for (const sc of (scenes || [])) {
      if (!sc.sfx || sc.sfx === 'none') continue;
      const res = resolveMobileSfxSample(sc.sfx, state.personalSfx, used, sr);
      if (!res || !res.samples || !res.samples.length) continue;
      // Resample simply if personal WAV sampleRate differs from 22050
      const ratio = res.sampleRate / sr;
      const outLen = Math.max(1, Math.floor(res.samples.length / ratio));
      const leadSec = peakOn ? Math.min(res.peakSec || 0, 0.75) : 0;
      const startSec = Math.max(0, (Number(sc.start) || 0) - leadSec);
      const startIdx = Math.floor(startSec * sr);
      const gain = 0.42;
      for (let j = 0; j < outLen; j++) {
        const dstI = startIdx + j;
        if (dstI < 0 || dstI >= totalLen) continue;
        const srcI = Math.min(res.samples.length - 1, Math.floor(j * ratio));
        const fade = Math.min(1, j / 24, (outLen - 1 - j) / 80);
        out[dstI] += res.samples[srcI] * fade * gain;
      }
      placed++;
    }
    if (!placed) return null;
    // Soft tanh limiter prevents digital clipping when SFX overlap
    for (let i = 0; i < totalLen; i++) {
      const v = out[i];
      if (Math.abs(v) > 0.88) out[i] = Math.sign(v) * (0.88 + 0.09 * Math.tanh((Math.abs(v) - 0.88) / 0.09));
    }
    return { wavBlob: new Blob([encodeWavPCM16(out, sr)], { type: 'audio/wav' }), placed };
  }


  // v3.2 Multimodal Hearing: Pack compact 12kHz mono WAV of speech-bearing clips so Gemini HEARS actual Vietnamese speech!
  async function extractSpeechAudioForGemini(mediaList, speechMap, maxTotalSec = 75) {
    const targetSr = 12000;
    const chunks = [];
    const mapLines = [];
    let cursorSec = 0;

    let ctx = null;
    try {
      ctx = await ensureAudioContext();
    } catch (_) { return null; }

    for (let i = 0; i < (mediaList || []).length; i++) {
      if (cursorSec >= maxTotalSec) break;
      const m = mediaList[i];
      if (!m || m.type !== 'video' || m.playable === false || m.excluded) continue;
      if (!m.fileObj && !m.objectUrl) continue;
      if (m.fileObj && m.fileObj.size > 150 * 1024 * 1024) continue;
      try {
        let dec = m._decodedAudioBuffer || null;
        if (!dec) {
          const ab = m.fileObj ? await m.fileObj.arrayBuffer() : await (await fetch(m.objectUrl)).arrayBuffer();
          dec = await ctx.decodeAudioData(ab.slice(0));
          m._decodedAudioBuffer = dec;
        }
        const availSec = Math.min(dec.duration || m.duration || 0, Math.max(0, maxTotalSec - cursorSec));
        if (availSec < 0.8) continue;
        const srcSr = dec.sampleRate || 44100;
        const ch0 = dec.getChannelData(0);
        const ratio = srcSr / targetSr;
        const outN = Math.floor(availSec * targetSr);
        const resampled = new Float32Array(outN);
        for (let j = 0; j < outN; j++) {
          const idx = Math.min(ch0.length - 1, Math.floor(j * ratio));
          resampled[j] = ch0[idx];
        }
        // Check if non-silent
        let peak = 0;
        for (let j = 0; j < outN; j += 12) { const a = Math.abs(resampled[j]); if (a > peak) peak = a; }
        if (peak < 0.008) continue;

        const segStart = cursorSec;
        const segEnd = Number((cursorSec + availSec).toFixed(2));
        mapLines.push(`  - Trong file audio đính kèm, đoạn [${segStart.toFixed(1)}s -> ${segEnd.toFixed(1)}s] là giọng nói của Clip "${m.name}" (tương ứng 0.0s -> ${availSec.toFixed(1)}s của file gốc).`);
        chunks.push(resampled);
        // 0.35s clean silence separator between clips
        chunks.push(new Float32Array(Math.floor(0.35 * targetSr)));
        cursorSec = segEnd + 0.35;
      } catch (_) {}
    }

    if (!chunks.length) return null;
    const totalLen = chunks.reduce((s, a) => s + a.length, 0);
    const merged = new Float32Array(totalLen);
    let pos = 0;
    for (const c of chunks) { merged.set(c, pos); pos += c.length; }
    const wavBytes = encodeWavPCM16(merged, targetSr);

    // Base64 encode cleanly in chunks
    let binary = '';
    const step = 0x8000;
    for (let i = 0; i < wavBytes.length; i += step) {
      binary += String.fromCharCode.apply(null, wavBytes.subarray(i, i + step));
    }
    return {
      base64: btoa(binary),
      mimeType: 'audio/wav',
      durationSec: Number(cursorSec.toFixed(1)),
      audioMapText: mapLines.join('\n')
    };
  }

  // v3.2 Master Audio Track Mixer for Media3 Hardware Export (Auto-Ducked BGM + Peak-Aligned SFX + Soft Limiter!)
  async function buildMasterBgmSfxWav(scenes, totalDurSec, state) {
    const wantBgm = Boolean(state.bgmFile || state.enableBgm);
    const wantSfx = state.sfxMode !== 'none' && state.enableSfx && (scenes || []).some((s) => s.sfx && s.sfx !== 'none');
    if (!wantBgm && !wantSfx) return null;

    const sr = 22050;
    const dur = Math.max(1.5, Math.min(300, Number(totalDurSec) || 10));
    const totalLen = Math.floor(dur * sr);
    const out = new Float32Array(totalLen);
    const bgmVol = Math.max(0.05, Math.min(0.85, state.bgmVolume != null ? Number(state.bgmVolume) : 0.32));
    const autoDuck = state.bgmAutoDuck !== false && !state.muteOriginalAudio;

    // 1. Mix BGM (either user's real MP3/WAV file OR synthesized ambient flow BGM)
    if (wantBgm) {
      let bgmMono = null;
      let bgmSr = sr;
      if (state.bgmFile) {
        try {
          const ctx = await ensureAudioContext();
          const ab = await state.bgmFile.arrayBuffer();
          const dec = await ctx.decodeAudioData(ab.slice(0));
          bgmSr = dec.sampleRate || 44100;
          const c0 = dec.getChannelData(0);
          bgmMono = new Float32Array(c0.length);
          if (dec.numberOfChannels > 1) {
            const c1 = dec.getChannelData(1);
            for (let i = 0; i < c0.length; i++) bgmMono[i] = 0.5 * (c0[i] + c1[i]);
          } else {
            bgmMono.set(c0);
          }
        } catch (_) { bgmMono = null; }
      }

      if (bgmMono && bgmMono.length > 1000) {
        const ratio = bgmSr / sr;
        for (let i = 0; i < totalLen; i++) {
          const t = i / sr;
          const srcI = Math.floor(i * ratio) % bgmMono.length;
          // Auto-duck BGM smoothly to 28% volume when unmuted speech A-Roll is active, 4% on twist dropout, +4dB outro lift!
          let duck = 1.0;
          const activeSc = (scenes || []).find((sc) => t >= sc.start && t < sc.start + sc.duration);
          if (activeSc && (activeSc.bgmDropout || activeSc.storyRole === 'twist') && (t - activeSc.start) <= 0.45) {
            duck = 0.04;
          } else if (autoDuck && activeSc && !activeSc.mute && activeSc.track !== 'b_roll') {
            duck = 0.28;
          }
          if (dur >= 6 && t >= dur - 2.4) duck = Math.min(1.58, duck * 1.58);
          const env = Math.min(1, t / 0.35, Math.max(0, (dur - t) / 0.8));
          out[i] += bgmMono[srcI] * bgmVol * duck * env;
        }
      } else if (state.enableBgm) {
        const pack = EditorLo.ThemePacks ? EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'salon' : state.themePackId) : { bgmStyle: 'tech' };
        const flow = synthesizeFlowBgm(scenes, dur, pack.bgmStyle || 'tech', autoDuck);
        if (flow && flow.samples) {
          const lim = Math.min(totalLen, flow.samples.length);
          for (let i = 0; i < lim; i++) out[i] += flow.samples[i] * (bgmVol * 1.45);
        }
      }
    }

    // 2. Layer Peak-Aligned VO-Relative SFX with 1.6s tail cap & edge fades
    let sfxPlaced = 0;
    if (wantSfx) {
      const used = {};
      const peakOn = state.sfxPeakAlign !== false;
      for (const sc of (scenes || [])) {
        if (!sc.sfx || sc.sfx === 'none') continue;
        const res = resolveMobileSfxSample(sc.sfx, state.personalSfx, used, sr);
        if (!res || !res.samples || !res.samples.length) continue;
        const ratio = res.sampleRate / sr;
        const outLen = Math.max(1, Math.min(Math.floor(MAX_ONESHOT_TAIL_SEC * sr), Math.floor(res.samples.length / ratio)));
        const leadSec = peakOn ? Math.min(res.peakSec || 0, 0.72) : 0;
        const startSec = Math.max(0, (Number(sc.start) || 0) - leadSec);
        const startIdx = Math.floor(startSec * sr);
        const lvl = String(sc.sfxLevel || (sc.storyRole === 'twist' ? 'hit' : 'accent')).toLowerCase();
        const gain = VO_SFX_GAIN[lvl] || 0.44;
        for (let j = 0; j < outLen; j++) {
          const dstI = startIdx + j;
          if (dstI < 0 || dstI >= totalLen) continue;
          const srcI = Math.min(res.samples.length - 1, Math.floor(j * ratio));
          const fade = Math.min(1, j / 24, (outLen - 1 - j) / 80);
          out[dstI] += res.samples[srcI] * fade * gain;
        }
        sfxPlaced++;
      }
    }

    // 3. Smooth tanh soft limiter prevents clipping when BGM + SFX overlap
    for (let i = 0; i < totalLen; i++) {
      const v = out[i];
      if (Math.abs(v) > 0.88) out[i] = Math.sign(v) * (0.88 + 0.09 * Math.tanh((Math.abs(v) - 0.88) / 0.09));
    }

    return {
      wavBlob: new Blob([encodeWavPCM16(out, sr)], { type: 'audio/wav' }),
      hasBgm: wantBgm,
      sfxPlaced
    };
  }

  /* ---- v3.6: Broadcast 5-Step Voice Polish WebAudio Chain ---- */
  function applyBroadcastVoiceChain(ctx, sourceNode, destNode) {
    if (!ctx || !sourceNode || !destNode) return sourceNode;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 80; hp.Q.value = 0.7;

    const warm = ctx.createBiquadFilter();
    warm.type = 'peaking'; warm.frequency.value = 180; warm.Q.value = 1.2; warm.gain.value = 1.5;

    const pres = ctx.createBiquadFilter();
    pres.type = 'peaking'; pres.frequency.value = 3200; pres.Q.value = 1.4; pres.gain.value = 2.0;

    const deharsh = ctx.createBiquadFilter();
    deharsh.type = 'lowpass'; deharsh.frequency.value = 14500; deharsh.Q.value = 0.7;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.knee.value = 12; comp.ratio.value = 2.5;
    comp.attack.value = 0.01; comp.release.value = 0.12;

    const makeup = ctx.createGain();
    makeup.gain.value = 1.12;

    sourceNode.connect(hp);
    hp.connect(warm);
    warm.connect(pres);
    pres.connect(deharsh);
    deharsh.connect(comp);
    comp.connect(makeup);
    makeup.connect(destNode);
    return makeup;
  }

  /* ---- v3.9 (C5): Real-time Vocal / BGM Isolation Chain ----
   * Isolates human speech (120Hz-3.8kHz bandpass focus + center mono fold + vocal presence + gentle de-noise comp)
   * suppressing low bass rumble and high musical shimmer cleanly in both Preview & Export.
   */
  function applyVoiceIsolationChain(ctx, sourceNode, destNode) {
    if (!ctx || !sourceNode || !destNode) return sourceNode;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 120; hp.Q.value = 0.85;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 3800; lp.Q.value = 0.8;

    const pres = ctx.createBiquadFilter();
    pres.type = 'peaking'; pres.frequency.value = 2400; pres.Q.value = 1.2; pres.gain.value = 2.6;

    const mudCut = ctx.createBiquadFilter();
    mudCut.type = 'peaking'; mudCut.frequency.value = 340; mudCut.Q.value = 1.1; mudCut.gain.value = -2.2;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22; comp.knee.value = 10; comp.ratio.value = 3.2;
    comp.attack.value = 0.008; comp.release.value = 0.10;

    const makeup = ctx.createGain();
    makeup.gain.value = 1.18;

    sourceNode.connect(hp);
    hp.connect(mudCut);
    mudCut.connect(pres);
    pres.connect(lp);
    lp.connect(comp);
    comp.connect(makeup);
    makeup.connect(destNode);
    return makeup;
  }

  EditorLo.AudioEngine = {
    SFX_CATALOG, VO_SFX_GAIN, resolveProceduralVoiceId, ensureAudioContext, applyEdgeFades30ms, encodeWavPCM16,
    analyzeMediaAudio, synthesizeSfxSamples, previewSfx, synthesizeFlowBgm,
    measurePeakSec, importPersonalSfxFiles, resolveMobileSfxSample, mixMobileSfxStemWav,
    extractSpeechAudioForGemini, buildMasterBgmSfxWav, applyBroadcastVoiceChain, applyVoiceIsolationChain
  };
})(window);
