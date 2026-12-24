(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  // Sample frames across FULL clip duration on a tiny 80x45 canvas to find the smoothest, sharpest continuous window
  // Rejects shaky/jerky/blurry early fail parts and prefers clean smooth later takes inside the SAME clip!
  async function analyzeClipQuality(mediaItem, targetWinSec = 3.0) {
    const dur = Math.max(0.5, Number(mediaItem.duration) || 4.0);
    const fallback = {
      analyzed: false,
      bestWindow: { start: 0, end: Math.min(dur, targetWinSec), score: 65 },
      cleanWindows: [{ start: 0, end: Math.min(dur, targetWinSec), score: 65 }],
      failZones: []
    };
    if (!mediaItem || mediaItem.type !== 'video' || !mediaItem.objectUrl || mediaItem.playable === false || dur < 1.8) return fallback;

    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', ''); v.preload = 'auto';
    v.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0.01;pointer-events:none;';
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

      const scanDur = Math.min(45, dur);
      // Fast mobile cap: max 14 evenly spaced frames across the full clip so clip #1 NEVER hangs!
      const maxSamples = 14;
      const stepSec = Math.max(0.55, scanDur / maxSamples);
      const times = [];
      for (let t = 0.08; t < scanDur - 0.1 && times.length < maxSamples; t += stepSec) {
        times.push(Number(t.toFixed(2)));
      }
      const startWall = performance.now();
      if (times.length < 3) return fallback;

      const lumas = [];
      const sharpVals = [];
      const brightVals = [];

      for (const t of times) {
        if (performance.now() - startWall > 7500) break;
        await new Promise((res) => {
          const ok = () => { v.removeEventListener('seeked', ok); res(); };
          v.addEventListener('seeked', ok);
          setTimeout(res, 480);
          try { v.currentTime = t; } catch (_) { res(); }
        });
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

        // Edge gradient energy as sharpness proxy
        let gradSum = 0;
        for (let y = 1; y < h - 1; y++) {
          const row = y * w;
          for (let x = 1; x < w - 1; x++) {
            const idx = row + x;
            const gx = Math.abs(gray[idx + 1] - gray[idx - 1]);
            const gy = Math.abs(gray[idx + w] - gray[idx - w]);
            gradSum += gx + gy;
          }
        }
        sharpVals.push(gradSum / ((w - 2) * (h - 2)));
        lumas.push(gray);
      }

      const n = lumas.length;
      if (n < 3) return fallback;
      const borderShakes = new Float32Array(n);
      const totalShakes = new Float32Array(n);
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
        const totMean = tot / (w * h);
        const cenMean = cen / Math.max(1, cenCnt);
        const borMean = Math.max(0, (totMean - cenMean * 0.36) / 0.64);
        totalShakes[i] = totMean;
        borderShakes[i] = borMean;
      }
      if (n >= 2) {
        totalShakes[0] = totalShakes[1];
        borderShakes[0] = borderShakes[1];
      }

      const jerks = new Float32Array(n);
      for (let i = 1; i < n; i++) jerks[i] = Math.abs(borderShakes[i] - borderShakes[i - 1]);
      if (n >= 2) jerks[0] = jerks[1];

      const sortedSharp = sharpVals.slice().sort((a, b) => a - b);
      const medSharp = sortedSharp[Math.floor(sortedSharp.length / 2)] || 12;
      const sharpFailThresh = Math.max(3.5, medSharp * 0.38);

      const frameScores = new Float32Array(n);
      const frameFailed = new Uint8Array(n);
      const frameReasons = [];

      for (let i = 0; i < n; i++) {
        const sharpPts = Math.min(35, (sharpVals[i] / Math.max(18, medSharp * 1.15)) * 35);
        const shakePen = Math.min(1, Math.max(totalShakes[i], borderShakes[i] * 1.15) / 0.16);
        const jerkPen = Math.min(1, jerks[i] / 0.085);
        const smoothPts = Math.max(0, 32 * (1 - shakePen)) + Math.max(0, 18 * (1 - jerkPen));
        const br = brightVals[i];
        const expPts = (br >= 65 && br <= 205) ? 15 : Math.max(0, 15 - (Math.min(Math.abs(br - 65), Math.abs(br - 205)) / 65) * 15);

        let fail = false;
        const r = [];
        if (borderShakes[i] > 0.125 || totalShakes[i] > 0.15) { fail = true; r.push('giật'); }
        if (jerks[i] > 0.068) { fail = true; r.push('rung mạnh'); }
        if (sharpVals[i] < sharpFailThresh) { fail = true; r.push('mờ'); }
        if (br < 22 || br > 246) { fail = true; r.push('tối/cháy sáng'); }

        let sc = sharpPts + smoothPts + expPts;
        if (fail) sc *= 0.35;
        frameScores[i] = sc;
        frameFailed[i] = fail ? 1 : 0;
        frameReasons.push(r.join('+'));
      }

      // Build failZones
      const failZones = [];
      let fStart = -1;
      let fReasonSet = new Set();
      for (let i = 0; i <= n; i++) {
        const bad = i < n ? frameFailed[i] === 1 : false;
        if (bad) {
          if (fStart === -1) { fStart = i; fReasonSet = new Set(); }
          if (frameReasons[i]) fReasonSet.add(frameReasons[i]);
        } else if (fStart !== -1) {
          const z0 = Math.max(0, Number((times[fStart] - stepSec / 2).toFixed(2)));
          const z1 = Math.min(dur, Number((times[i - 1] + stepSec / 2).toFixed(2)));
          if (z1 - z0 >= 0.35) failZones.push({ start: z0, end: z1, reason: Array.from(fReasonSet).join(',') || 'giật' });
          fStart = -1;
        }
      }

      // Sliding continuous window scorer across the ENTIRE clip
      const winSec = Math.min(scanDur, Math.max(1.5, targetWinSec));
      const candidates = [];
      for (let i = 0; i < n; i++) {
        const wIn = times[i];
        const wOut = Math.min(dur, wIn + winSec);
        if (wOut - wIn < Math.min(dur, 1.2)) continue;
        let minS = 100, sumS = 0, cnt = 0, fails = 0;
        for (let k = i; k < n && times[k] <= wOut; k++) {
          const s = frameScores[k];
          if (s < minS) minS = s;
          sumS += s; cnt++;
          if (frameFailed[k]) fails++;
        }
        if (!cnt) continue;
        const failRatio = fails / cnt;
        let score = 0.50 * minS + 0.50 * (sumS / cnt) - failRatio * 38;
        if (dur >= 4.0) {
          if (wIn < 0.55) score -= 7.0;
          if (dur - wOut < 0.35) score -= 5.0;
        }
        // Gentle late-take preference so clean later takes decisively beat early shaky starts!
        const relPos = (wIn + wOut) / (2 * Math.max(1, scanDur));
        if (relPos >= 0.25 && relPos <= 0.90) score += (relPos - 0.25) * 6.5;

        candidates.push({ start: Number(wIn.toFixed(2)), end: Number(wOut.toFixed(2)), score: Number(Math.max(0, score).toFixed(1)), failRatio });
      }

      if (!candidates.length) return fallback;
      candidates.sort((a, b) => b.score - a.score);

      const cleanWindows = [];
      for (const cand of candidates) {
        if (cleanWindows.length >= 3) break;
        if (cleanWindows.some((ex) => !(cand.end <= ex.start + 0.45 || cand.start >= ex.end - 0.45))) continue;
        cleanWindows.push(cand);
      }

      // Expand bestWindow cleanly while subsequent frames stay smooth
      const best = { ...candidates[0] };
      for (let k = 0; k < n; k++) {
        if (times[k] > best.end && times[k] - best.start <= 5.0) {
          if (!frameFailed[k] && frameScores[k] >= 60) best.end = Math.min(dur, Number((times[k] + stepSec / 2).toFixed(2)));
          else break;
        }
      }

      return { analyzed: true, bestWindow: best, cleanWindows, failZones };
    } catch (_) {
      return fallback;
    } finally {
      try { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); } catch (_) {}
    }
  }

  async function analyzeAllClips(mediaList, onProgress = () => {}) {
    const videos = (mediaList || []).filter((m) => m.type === 'video' && (m.duration || 0) >= 1.8);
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
      await new Promise((r) => setTimeout(r, 80));
    }
    return results;
  }

  // Snap any requested [reqStart, reqStart+reqDur] away from shaky failZones or naive 0s starts into the verified smooth window!
  function snapToCleanWindow(mediaItem, reqStart, reqDur, usedCounterMap) {
    const dur = Math.max(0.5, Number(mediaItem && mediaItem.duration) || 4.0);
    const q = mediaItem && mediaItem._brollQuality;
    if (!q || !q.analyzed || !q.cleanWindows || !q.cleanWindows.length) {
      return Math.max(0, Math.min(Math.max(0, dur - reqDur), reqStart));
    }
    const reqEnd = reqStart + reqDur;
    const hitsFail = (q.failZones || []).some((fz) => (Math.min(reqEnd, fz.end) - Math.max(reqStart, fz.start)) >= 0.25);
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
