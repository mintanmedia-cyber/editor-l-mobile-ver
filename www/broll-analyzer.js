(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  // v3.1.1 Hardware-First Anti-Shake Analyzer:
  //  - On Android APK: uses native MediaMetadataRetriever (OPTION_CLOSEST) so HEVC 10-bit / camera MP4 NEVER fails!
  //  - On Web/iOS: uses in-viewport muted <video> (22 frames, dt-normalized shake/jerk)
  //  - Hard rejects clips where >=62% of frames are shaky/blurry or NO smooth clean window passes!
  async function analyzeClipQuality(mediaItem, targetWinSec = 3.0) {
    const dur = Math.max(0.5, Number(mediaItem && mediaItem.duration) || 4.0);
    const fallback = {
      analyzed: false,
      rejected: false,
      rejectReason: '',
      avgScore: 65,
      shakyRatio: 0,
      bestWindow: { start: 0, end: Math.min(dur, targetWinSec), score: 65 },
      cleanWindows: [{ start: 0, end: Math.min(dur, targetWinSec), score: 65 }],
      failZones: []
    };
    if (!mediaItem || mediaItem.type !== 'video' || mediaItem.playable === false || dur < 1.3) return fallback;

    // PATH 1: Native Android Hardware Frame Motion Scanner (reads HEVC 10-bit / Lumix / Sony directly!)
    if (EditorLo.NativeBridge && EditorLo.NativeBridge.hasNativeMedia3() && mediaItem.nativePath) {
      const hw = await EditorLo.NativeBridge.analyzeClipMotionNative(mediaItem.nativePath, dur, targetWinSec);
      if (hw && hw.analyzed) {
        return {
          analyzed: true,
          engine: hw.engine || 'Android Hardware',
          avgScore: Number(hw.avgScore || 60),
          shakyRatio: Number(hw.shakyRatio || 0),
          rejected: Boolean(hw.rejected),
          rejectReason: String(hw.rejectReason || ''),
          bestWindow: hw.bestWindow || fallback.bestWindow,
          cleanWindows: Array.isArray(hw.cleanWindows) ? hw.cleanWindows : [],
          failZones: Array.isArray(hw.failZones) ? hw.failZones : []
        };
      }
    }

    if (!mediaItem.objectUrl) return fallback;

    // PATH 2: In-viewport WebView / Browser Scanner (never hidden at left:-9999px)
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true;
    v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
    v.preload = 'auto';
    v.style.cssText = 'position:fixed;left:0;top:0;width:120px;height:68px;opacity:0.003;z-index:-1;pointer-events:none;';
    document.body.appendChild(v);
    const w = 80, h = 45;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });

    try {
      await new Promise((res, rej) => {
        let settled = false;
        const ok = () => { if (!settled) { settled = true; res(); } };
        const fail = (e) => { if (!settled) { settled = true; rej(e); } };
        v.onloadeddata = ok;
        v.oncanplay = ok;
        v.onerror = () => fail(new Error('video load failed'));
        setTimeout(() => fail(new Error('timeout')), 6000);
        v.src = mediaItem.objectUrl;
        v.load();
      });

      const scanDur = Math.min(36, dur);
      const maxSamples = 22;
      const stepSec = Math.max(0.35, scanDur / maxSamples);
      const times = [];
      for (let t = 0.08; t < scanDur - 0.08 && times.length < maxSamples; t += stepSec) {
        times.push(Number(t.toFixed(2)));
      }
      const startWall = performance.now();
      if (times.length < 3) return fallback;

      const lumas = [];
      const validTimes = [];
      const sharpVals = [];
      const brightVals = [];

      for (const t of times) {
        if (performance.now() - startWall > 6500) break;
        await new Promise((res) => {
          const ok = () => { v.removeEventListener('seeked', ok); res(); };
          v.addEventListener('seeked', ok);
          setTimeout(res, 420);
          try { v.currentTime = t; } catch (_) { res(); }
        });
        if (!v.videoWidth || !v.videoHeight) continue;
        ctx.drawImage(v, 0, 0, w, h);
        const px = ctx.getImageData(0, 0, w, h).data;
        const gray = new Float32Array(w * h);
        let sumBr = 0;
        for (let i = 0, p = 0; i < px.length; i += 4, p++) {
          const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
          gray[p] = g;
          sumBr += g;
        }
        brightVals.push(sumBr / (w * h));

        let gradSum = 0;
        for (let y = 1; y < h - 1; y++) {
          const row = y * w;
          for (let x = 1; x < w - 1; x++) {
            const idx = row + x;
            gradSum += Math.abs(gray[idx + 1] - gray[idx - 1]) + Math.abs(gray[idx + w] - gray[idx - w]);
          }
        }
        sharpVals.push(gradSum / ((w - 2) * (h - 2)));
        lumas.push(gray);
        validTimes.push(t);
      }

      const n = lumas.length;
      if (n < 3) return fallback;
      const borderRates = new Float32Array(n);
      const totalRates = new Float32Array(n);
      const y1 = Math.floor(h * 0.2), y2 = Math.floor(h * 0.8);
      const x1 = Math.floor(w * 0.2), x2 = Math.floor(w * 0.8);

      for (let i = 1; i < n; i++) {
        const a = lumas[i - 1], b = lumas[i];
        let tot = 0, cen = 0, cenCnt = 0;
        for (let y = 0; y < h; y++) {
          const row = y * w;
          for (let x = 0; x < w; x++) {
            const d = Math.abs(b[row + x] - a[row + x]) / 255.0;
            tot += d;
            if (y >= y1 && y < y2 && x >= x1 && x < x2) { cen += d; cenCnt++; }
          }
        }
        const dt = Math.max(0.25, validTimes[i] - validTimes[i - 1]);
        const normFactor = Math.min(1.4, 0.40 / dt);
        const totMean = (tot / (w * h)) * normFactor;
        const cenMean = (cen / Math.max(1, cenCnt)) * normFactor;
        const borMean = Math.max(0, (totMean - cenMean * 0.36) / 0.64);
        totalRates[i] = totMean;
        borderRates[i] = borMean;
      }
      totalRates[0] = totalRates[1];
      borderRates[0] = borderRates[1];

      const jerks = new Float32Array(n);
      for (let i = 1; i < n; i++) jerks[i] = Math.abs(borderRates[i] - borderRates[i - 1]);
      jerks[0] = jerks[1];

      const sortedSharp = sharpVals.slice().sort((a, b) => a - b);
      const medSharp = sortedSharp[Math.floor(sortedSharp.length / 2)] || 12;
      const sharpFailThresh = Math.max(3.8, medSharp * 0.40);

      const frameScores = new Float32Array(n);
      const frameFailed = new Uint8Array(n);
      const frameReasons = [];
      let failTotal = 0;
      let scoreSumAll = 0;

      for (let i = 0; i < n; i++) {
        const sharpPts = Math.min(35, (sharpVals[i] / Math.max(18, medSharp * 1.15)) * 35);
        const shakePen = Math.min(1, Math.max(totalRates[i], borderRates[i] * 1.2) / 0.125);
        const jerkPen = Math.min(1, jerks[i] / 0.065);
        const smoothPts = Math.max(0, 34 * (1 - shakePen)) + Math.max(0, 16 * (1 - jerkPen));
        const br = brightVals[i];
        const expPts = (br >= 60 && br <= 210) ? 15 : Math.max(0, 15 - (Math.min(Math.abs(br - 60), Math.abs(br - 210)) / 65) * 15);

        let fail = false;
        const r = [];
        if (borderRates[i] > 0.095 || totalRates[i] > 0.115) { fail = true; r.push('giật'); }
        if (jerks[i] > 0.052) { fail = true; r.push('rung lắc'); }
        if (sharpVals[i] < sharpFailThresh) { fail = true; r.push('mờ'); }
        if (br < 20 || br > 246) { fail = true; r.push('tối/cháy'); }

        let sc = sharpPts + smoothPts + expPts;
        if (fail) { sc *= 0.30; failTotal++; }
        frameScores[i] = sc;
        frameFailed[i] = fail ? 1 : 0;
        frameReasons.push(r.join('+'));
        scoreSumAll += sc;
      }

      const failZones = [];
      let fStart = -1;
      let fReasonSet = new Set();
      for (let i = 0; i <= n; i++) {
        const bad = i < n ? frameFailed[i] === 1 : false;
        if (bad) {
          if (fStart === -1) { fStart = i; fReasonSet = new Set(); }
          if (frameReasons[i]) fReasonSet.add(frameReasons[i]);
        } else if (fStart !== -1) {
          const z0 = Math.max(0, Number((validTimes[fStart] - stepSec / 2).toFixed(2)));
          const z1 = Math.min(dur, Number((validTimes[i - 1] + stepSec / 2).toFixed(2)));
          if (z1 - z0 >= 0.30) failZones.push({ start: z0, end: z1, reason: Array.from(fReasonSet).join(',') || 'giật' });
          fStart = -1;
        }
      }

      const winSec = Math.min(scanDur, Math.max(1.4, targetWinSec));
      const candidates = [];
      for (let i = 0; i < n; i++) {
        const wIn = validTimes[i];
        const wOut = Math.min(dur, wIn + winSec);
        if (wOut - wIn < Math.min(dur, 1.1)) continue;
        let minS = 100, sumS = 0, cnt = 0, fails = 0;
        for (let k = i; k < n && validTimes[k] <= wOut; k++) {
          const s = frameScores[k];
          if (s < minS) minS = s;
          sumS += s; cnt++;
          if (frameFailed[k]) fails++;
        }
        if (!cnt) continue;
        const failRatio = fails / cnt;
        let score = 0.50 * minS + 0.50 * (sumS / cnt) - failRatio * 48;
        if (dur >= 4.0) {
          if (wIn < 0.55) score -= 8.0;
          if (dur - wOut < 0.35) score -= 5.0;
        }
        const relPos = (wIn + wOut) / (2 * Math.max(1, scanDur));
        if (relPos >= 0.25 && relPos <= 0.90) score += (relPos - 0.25) * 6.0;
        candidates.push({ start: Number(wIn.toFixed(2)), end: Number(wOut.toFixed(2)), score: Number(Math.max(0, score).toFixed(1)), failRatio: Number(failRatio.toFixed(2)) });
      }
      candidates.sort((a, b) => b.score - a.score);

      const cleanWindows = [];
      for (const cand of candidates) {
        if (cleanWindows.length >= 3) break;
        if (cand.failRatio >= 0.35 || cand.score < 44) continue;
        if (cleanWindows.some((ex) => !(cand.end <= ex.start + 0.45 || cand.start >= ex.end - 0.45))) continue;
        cleanWindows.push(cand);
      }

      const shakyRatio = Number((failTotal / Math.max(1, n)).toFixed(2));
      const avgScore = Number((scoreSumAll / Math.max(1, n)).toFixed(1));
      const rejected = (shakyRatio >= 0.62) || (cleanWindows.length === 0);

      let best = cleanWindows[0] ? { ...cleanWindows[0] } : (candidates[0] ? { ...candidates[0] } : fallback.bestWindow);
      if (cleanWindows.length) {
        for (let k = 0; k < n; k++) {
          if (validTimes[k] > best.end && validTimes[k] - best.start <= 5.0) {
            if (!frameFailed[k] && frameScores[k] >= 58) best.end = Math.min(dur, Number((validTimes[k] + stepSec / 2).toFixed(2)));
            else break;
          }
        }
      }

      return {
        analyzed: true,
        engine: 'Web Canvas',
        avgScore,
        shakyRatio,
        rejected,
        rejectReason: rejected ? `Rung giật ${Math.round(shakyRatio * 100)}% khung hình` : '',
        bestWindow: best,
        cleanWindows,
        failZones
      };
    } catch (_) {
      return fallback;
    } finally {
      try { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); } catch (_) {}
    }
  }

  async function analyzeAllClips(mediaList, onProgress = () => {}) {
    const videos = (mediaList || []).filter((m) => m.type === 'video' && m.playable !== false && (m.duration || 0) >= 1.3);
    const results = {};
    for (let i = 0; i < videos.length; i++) {
      const m = videos[i];
      if (m._brollQuality && m._brollQuality.analyzed) {
        results[m.id] = m._brollQuality;
        continue;
      }
      onProgress(i + 1, videos.length, m.name);
      const q = await analyzeClipQuality(m, 3.0);
      m._brollQuality = q;
      results[m.id] = q;
      await new Promise((r) => setTimeout(r, 60));
    }
    return results;
  }

  function snapToCleanWindow(mediaItem, reqStart, reqDur, usedCounterMap) {
    const dur = Math.max(0.5, Number(mediaItem && mediaItem.duration) || 4.0);
    const q = mediaItem && mediaItem._brollQuality;
    if (!q || !q.analyzed || !q.cleanWindows || !q.cleanWindows.length) {
      return Math.max(0, Math.min(Math.max(0, dur - reqDur), reqStart));
    }
    const reqEnd = reqStart + reqDur;
    const hitsFail = (q.failZones || []).some((fz) => (Math.min(reqEnd, fz.end) - Math.max(reqStart, fz.start)) >= 0.20);
    const best0 = q.cleanWindows[0].start;
    const naiveEarly = reqStart <= 1.2 && best0 >= 1.4 && dur >= 3.8;
    if (!hitsFail && !naiveEarly) return Math.max(0, Math.min(Math.max(0, dur - reqDur), reqStart));

    const key = mediaItem.id;
    const idx = (usedCounterMap[key] || 0) % q.cleanWindows.length;
    usedCounterMap[key] = idx + 1;
    const chosen = q.cleanWindows[idx];
    return Number(Math.max(0, Math.min(Math.max(0, dur - reqDur), chosen.start)).toFixed(2));
  }

  EditorLo.BRollAnalyzer = { analyzeClipQuality, analyzeAllClips, snapToCleanWindow };
})(window);
