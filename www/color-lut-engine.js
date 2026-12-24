(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  const LUT_PRESETS = [
    { id: 'none', name: 'Màu gốc (Không chỉnh)', desc: 'Giữ nguyên màu gốc của video quay', brightness: 0, contrast: 0, saturation: 0, temperature: 0, shadows: 0, highlights: 0, vignette: 0, tintR: 0, tintG: 0, tintB: 0, shadowTeal: 0 },
    { id: 'salon_glow', name: 'Salon Tươi Sáng (Chuẩn màu tóc & da)', desc: 'Khử ám vàng đèn tiệm, nâng da sáng hồng, giữ rõ độ bóng & màu nhuộm tóc', brightness: 7, contrast: 8, saturation: 8, temperature: -4, shadows: 10, highlights: -3, vignette: 0, tintR: 0.01, tintG: 0.0, tintB: 0.01, shadowTeal: 0 },
    { id: 'subtle', name: 'Sáng nhẹ tự nhiên', desc: 'Tinh chỉnh siêu nhẹ (+3% tương phản, không lệch màu)', brightness: 0, contrast: 4, saturation: -2, temperature: 0, shadows: 0, highlights: 0, vignette: 0, tintR: 0, tintG: 0, tintB: 0, shadowTeal: 0 },
    { id: 'neutral_punch', name: 'Rõ nét, trong trẻo', desc: 'Tương phản gọn nhẹ, đường cong S mềm không ám màu', brightness: 1, contrast: 8, saturation: 2, temperature: 0, shadows: -3, highlights: 3, vignette: 4, tintR: 0, tintG: 0, tintB: 0, shadowTeal: 0 },
    { id: 'warm_cinematic', name: 'Ấm áp điện ảnh', desc: 'Tông ấm điện ảnh nhẹ nhàng cho talking-head & review', brightness: 2, contrast: 12, saturation: -4, temperature: 10, shadows: -5, highlights: -2, vignette: 10, tintR: 0.02, tintG: 0.01, tintB: -0.02, shadowTeal: 0.03 },
    { id: 'sony_rec709', name: 'Khôi phục màu quay Sony S-Log3', desc: 'Khôi phục màu chuẩn từ Sony S-Log3, da tự nhiên', brightness: 5, contrast: 24, saturation: 22, temperature: 2, shadows: -6, highlights: -4, vignette: 6, tintR: 0.01, tintG: 0.0, tintB: -0.01, shadowTeal: 0.02 },
    { id: 'apple_log', name: 'Khôi phục màu quay iPhone Apple Log', desc: 'Khôi phục dải động iPhone Pro Apple Log gọn sạch', brightness: 3, contrast: 20, saturation: 18, temperature: 0, shadows: -4, highlights: -5, vignette: 4, tintR: 0.0, tintG: 0.0, tintB: 0.0, shadowTeal: 0.01 },
    { id: 'dji_dlogm', name: 'Khôi phục màu quay DJI D-Log M', desc: 'Khôi phục màu chuẩn Osmo Pocket 3 / Action / Mavic', brightness: 4, contrast: 19, saturation: 20, temperature: 2, shadows: -5, highlights: -4, vignette: 5, tintR: 0.01, tintG: 0.0, tintB: -0.01, shadowTeal: 0.02 },
    { id: 'tech_crisp', name: 'Tech Review Sắc Nét', desc: 'Sáng trong, hơi mát nhẹ, nổi bật sản phẩm công nghệ', brightness: 6, contrast: 14, saturation: 10, temperature: -6, shadows: 6, highlights: 4, vignette: 5, tintR: -0.01, tintG: 0.01, tintB: 0.02, shadowTeal: 0.03 },
    { id: 'cinematic_teal', name: 'Cinematic Teal & Orange', desc: 'Vùng tối xanh lạnh, vùng sáng & da ấm điện ảnh', brightness: -2, contrast: 20, saturation: 12, temperature: 8, shadows: -8, highlights: 6, vignette: 18, tintR: 0.03, tintG: 0.0, tintB: -0.02, shadowTeal: 0.14 },
    { id: 'kodak_warm', name: 'Film Kodak 2383 Ấm', desc: 'Chất phim nhựa ấm áp, chuyển sáng mềm mại (hợp Ẩm thực)', brightness: 3, contrast: 12, saturation: 8, temperature: 16, shadows: 4, highlights: -6, vignette: 12, tintR: 0.04, tintG: 0.01, tintB: -0.04, shadowTeal: 0.04 },
    { id: 'bright_vlog', name: 'Clean Bright Vlog', desc: 'Tươi sáng, nâng vùng tối, màu da hồng hào', brightness: 12, contrast: 6, saturation: 12, temperature: 6, shadows: 14, highlights: 2, vignette: 0, tintR: 0.02, tintG: 0.01, tintB: -0.01, shadowTeal: 0 }
  ];

  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  function clampRange(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function parseCubeFile(text, fileName) {
    const lines = String(text || '').split(/\r?\n/);
    let size = 0, title = fileName || 'Custom LUT';
    const values = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.startsWith('TITLE')) { title = line.replace(/^TITLE\s+/, '').replace(/^"|"$/g, '') || title; continue; }
      if (line.startsWith('LUT_3D_SIZE')) { size = parseInt(line.split(/\s+/)[1], 10) || 0; continue; }
      if (/^(DOMAIN_MIN|DOMAIN_MAX|LUT_1D_SIZE)/.test(line)) continue;
      const parts = line.split(/\s+/);
      if (parts.length >= 3) {
        const r = parseFloat(parts[0]), g = parseFloat(parts[1]), b = parseFloat(parts[2]);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) values.push(clamp01(r), clamp01(g), clamp01(b));
      }
    }
    if (size < 2 || values.length < size * size * size * 3) throw new Error('File .cube không hợp lệ hoặc không phải chuẩn 3D LUT (LUT_3D_SIZE).');
    return { title, fileName: fileName || 'custom_lut.cube', size, data: new Float32Array(values.slice(0, size * size * size * 3)), rawText: text };
  }

  function sampleLut3D(lut, r, g, b) {
    const s = lut.size, maxIdx = s - 1;
    const fr = clamp01(r) * maxIdx, fg = clamp01(g) * maxIdx, fb = clamp01(b) * maxIdx;
    const r0 = Math.floor(fr), r1 = Math.min(maxIdx, r0 + 1), dr = fr - r0;
    const g0 = Math.floor(fg), g1 = Math.min(maxIdx, g0 + 1), dg = fg - g0;
    const b0 = Math.floor(fb), b1 = Math.min(maxIdx, b0 + 1), db = fb - b0;
    const d = lut.data;
    const get = (ri, gi, bi) => { const idx = (bi * s * s + gi * s + ri) * 3; return [d[idx], d[idx + 1], d[idx + 2]]; };
    const c000 = get(r0, g0, b0), c100 = get(r1, g0, b0), c010 = get(r0, g1, b0), c110 = get(r1, g1, b0);
    const c001 = get(r0, g0, b1), c101 = get(r1, g0, b1), c011 = get(r0, g1, b1), c111 = get(r1, g1, b1);
    const out = [0, 0, 0];
    for (let ch = 0; ch < 3; ch++) {
      const c00 = c000[ch] * (1 - dr) + c100[ch] * dr, c10 = c010[ch] * (1 - dr) + c110[ch] * dr;
      const c01 = c001[ch] * (1 - dr) + c101[ch] * dr, c11 = c011[ch] * (1 - dr) + c111[ch] * dr;
      out[ch] = (c00 * (1 - dg) + c10 * dg) * (1 - db) + (c01 * (1 - dg) + c11 * dg) * db;
    }
    return out;
  }

  function transformRgb(r, g, b, grade) {
    const strength = clamp01((grade.lutStrength != null ? grade.lutStrength : 100) / 100);
    let or = r, og = g, ob = b;
    if (grade.customLut && strength > 0) {
      const mapped = sampleLut3D(grade.customLut, or, og, ob);
      or += (mapped[0] - or) * strength; og += (mapped[1] - og) * strength; ob += (mapped[2] - ob) * strength;
    }
    const preset = LUT_PRESETS.find((p) => p.id === grade.presetId) || LUT_PRESETS[0];
    if (preset.shadowTeal && strength > 0) {
      const luma = 0.2126 * or + 0.7152 * og + 0.0722 * ob;
      const shMask = Math.pow(1 - luma, 2) * preset.shadowTeal * strength;
      const hiMask = Math.pow(luma, 1.5) * preset.shadowTeal * 0.75 * strength;
      or = or - shMask * 0.45 + hiMask * 0.45;
      og = og + shMask * 0.12 + hiMask * 0.08;
      ob = ob + shMask * 0.55 - hiMask * 0.35;
    }
    if (preset.tintR || preset.tintG || preset.tintB) {
      or += (preset.tintR || 0) * strength; og += (preset.tintG || 0) * strength; ob += (preset.tintB || 0) * strength;
    }
    const br = (Number(grade.brightness) || 0) / 150;
    or += br; og += br; ob += br;
    const luma2 = clamp01(0.2126 * or + 0.7152 * og + 0.0722 * ob);
    const sh = ((Number(grade.shadows) || 0) / 160) * Math.pow(1 - luma2, 2);
    const hi = ((Number(grade.highlights) || 0) / 160) * Math.pow(luma2, 2);
    or += sh + hi; og += sh + hi; ob += sh + hi;
    const ct = 1 + (Number(grade.contrast) || 0) / 75;
    or = (or - 0.5) * ct + 0.5; og = (og - 0.5) * ct + 0.5; ob = (ob - 0.5) * ct + 0.5;
    const temp = (Number(grade.temperature) || 0) / 180;
    or += temp; ob -= temp;
    const sat = 1 + (Number(grade.saturation) || 0) / 65;
    const gray = 0.2126 * or + 0.7152 * og + 0.0722 * ob;
    or = gray + (or - gray) * sat; og = gray + (og - gray) * sat; ob = gray + (ob - gray) * sat;
    return [clamp01(or), clamp01(og), clamp01(ob)];
  }

  function computeMathematicalAutoGrade(sourceEl) {
    const sampleC = document.createElement('canvas');
    sampleC.width = 160; sampleC.height = 90;
    const ctx = sampleC.getContext('2d', { willReadFrequently: true });
    try { ctx.drawImage(sourceEl, 0, 0, 160, 90); } catch (_) { return { ok: false, error: 'Chưa có khung hình để phân tích.' }; }
    const data = ctx.getImageData(0, 0, 160, 90).data;
    const count = 160 * 90;
    let sumLuma = 0, sumSat = 0;
    const lumas = new Float32Array(count);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lumas[p] = l; sumLuma += l;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      sumSat += mx > 0.001 ? (mx - mn) / mx : 0;
    }
    const meanLuma = sumLuma / count, meanSat = sumSat / count;
    let varSum = 0;
    for (let p = 0; p < count; p++) { const d = lumas[p] - meanLuma; varSum += d * d; }
    const rmsContrast = Math.sqrt(varSum / count);
    const likelyLog = rmsContrast < 0.135 && meanSat < 0.24 && meanLuma > 0.30 && meanLuma < 0.65;
    const brightness = Math.round(clampRange((0.48 - meanLuma) * 35, -8, 8));
    const contrast = Math.round(clampRange((0.22 - rmsContrast) * 65, -4, 8));
    const saturation = Math.round(clampRange((0.36 - meanSat) * 30, -6, 8));
    return {
      ok: true,
      metrics: { meanLuma: Number(meanLuma.toFixed(3)), rmsContrast: Number(rmsContrast.toFixed(3)), meanSat: Number(meanSat.toFixed(3)), likelyLog },
      suggestedGrade: {
        presetId: likelyLog ? 'sony_rec709' : 'subtle',
        brightness: likelyLog ? 4 : brightness, contrast: likelyLog ? 22 : contrast, saturation: likelyLog ? 20 : saturation,
        temperature: 0, shadows: likelyLog ? -5 : (meanLuma < 0.38 ? 5 : 0), highlights: meanLuma > 0.62 ? -5 : 0, vignette: likelyLog ? 5 : 0
      }
    };
  }

  function generateCubeFromGrade(grade, size = 17) {
    const preset = LUT_PRESETS.find((p) => p.id === grade.presetId) || LUT_PRESETS[0];
    const title = grade.customLut ? grade.customLut.title : `EditorLo_${preset.id}`;
    const lines = ['# Generated by Editor Lo v1.0', `TITLE "${title}"`, `LUT_3D_SIZE ${size}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0'];
    for (let bi = 0; bi < size; bi++) {
      const b = bi / (size - 1);
      for (let gi = 0; gi < size; gi++) {
        const g = gi / (size - 1);
        for (let ri = 0; ri < size; ri++) {
          const r = ri / (size - 1);
          const [or, og, ob] = transformRgb(r, g, b, grade);
          lines.push(`${or.toFixed(6)} ${og.toFixed(6)} ${ob.toFixed(6)}`);
        }
      }
    }
    return lines.join('\n') + '\n';
  }

  function buildFfmpegFilterChain(grade) {
    if (!isGradeActive(grade)) return 'eq=contrast=1.03:saturation=0.98';
    const br = ((Number(grade.brightness) || 0) / 150).toFixed(3);
    const ct = (1 + (Number(grade.contrast) || 0) / 75).toFixed(3);
    const sat = (1 + (Number(grade.saturation) || 0) / 65).toFixed(3);
    return `eq=brightness=${br}:contrast=${ct}:saturation=${sat}`;
  }

  function isGradeActive(grade) {
    if (!grade) return false;
    return Boolean(grade.customLut || (grade.presetId && grade.presetId !== 'none') || grade.brightness || grade.contrast || grade.saturation || grade.temperature || grade.shadows || grade.highlights || grade.vignette);
  }

  let cachedSig = '', bakedLut = null, workCanvas = null, workCtx = null;

  function getBakedPreviewLut(grade) {
    const sig = JSON.stringify({ p: grade.presetId, c: grade.customLut ? grade.customLut.fileName : '', s: grade.lutStrength, br: grade.brightness, ct: grade.contrast, sa: grade.saturation, tp: grade.temperature, sh: grade.shadows, hi: grade.highlights });
    if (sig === cachedSig && bakedLut) return bakedLut;
    const size = 9, data = new Float32Array(size * size * size * 3);
    let idx = 0;
    for (let bi = 0; bi < size; bi++) {
      const b = bi / (size - 1);
      for (let gi = 0; gi < size; gi++) {
        const g = gi / (size - 1);
        for (let ri = 0; ri < size; ri++) {
          const r = ri / (size - 1);
          const [or, og, ob] = transformRgb(r, g, b, grade);
          data[idx++] = or; data[idx++] = og; data[idx++] = ob;
        }
      }
    }
    cachedSig = sig; bakedLut = { size, data };
    return bakedLut;
  }

  function renderGradedFrame(targetCanvas, sourceEl, grade, bypass, zoom = 1.0, fillMode = 'cover') {
    const ctx = targetCanvas.getContext('2d');
    const cw = targetCanvas.width, ch = targetCanvas.height;
    ctx.fillStyle = '#07090d'; ctx.fillRect(0, 0, cw, ch);
    if (!sourceEl) return;
    const sw = sourceEl.videoWidth || sourceEl.naturalWidth || cw, sh = sourceEl.videoHeight || sourceEl.naturalHeight || ch;
    if (!sw || !sh) return;
    // Smart framing: use 'cover' when orientations match (or close) to avoid ugly black bars, 'contain' only if explicitly requested
    const sameOrient = (cw >= ch) === (sw >= sh);
    const useCover = fillMode === 'cover' || (fillMode === 'smart' && sameOrient);
    const baseScale = useCover ? Math.max(cw / sw, ch / sh) : Math.min(cw / sw, ch / sh);
    const scale = baseScale * (Number(zoom) || 1.0);
    const dw = sw * scale, dh = sh * scale, dx = (cw - dw) / 2, dy = (ch - dh) / 2;
    if (bypass || !isGradeActive(grade)) {
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(sourceEl, dx, dy, dw, dh);
      return;
    }

    // Fast crisp GPU path when no custom 3D .cube LUT & no complex split-tone preset (ZERO 480p downscale blur!)
    const hasCustomCube = Boolean(grade && grade.customLut && grade.customLut.data);
    const hasHeavyPreset = Boolean(grade && grade.presetId && grade.presetId !== 'none');
    if (!hasCustomCube && !hasHeavyPreset && typeof ctx.filter === 'string') {
      const bright = Math.max(0.4, Math.min(1.8, 1 + (Number(grade.exposure) || 0) * 0.35));
      const contr = Math.max(0.5, Math.min(1.8, 1 + (Number(grade.contrast) || 0) / 100));
      const sat = Math.max(0.2, Math.min(2.0, 1 + ((Number(grade.saturation) || 0) + (Number(grade.vibrance) || 0) * 0.6) / 100));
      ctx.save();
      ctx.filter = `brightness(${bright.toFixed(2)}) contrast(${contr.toFixed(2)}) saturate(${sat.toFixed(2)})`;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(sourceEl, dx, dy, dw, dh);
      ctx.restore();
      const vig = Number(grade.vignette) || 0;
      if (vig > 0) {
        const grad = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.28, cw / 2, ch / 2, Math.max(cw, ch) * 0.72);
        grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.75, vig / 60).toFixed(3)})`);
        ctx.fillStyle = grad; ctx.fillRect(0, 0, cw, ch);
      }
      return;
    }

    // High-res 3D LUT path (720px cap instead of blurry 480px!)
    const maxW = Math.min(720, cw), ww = Math.min(maxW, cw), wh = Math.max(64, Math.round(ww / (sw / sh)));
    if (!workCanvas) { workCanvas = document.createElement('canvas'); workCtx = workCanvas.getContext('2d', { willReadFrequently: true }); }
    if (workCanvas.width !== ww || workCanvas.height !== wh) { workCanvas.width = ww; workCanvas.height = wh; }
    workCtx.drawImage(sourceEl, 0, 0, ww, wh);
    const imgData = workCtx.getImageData(0, 0, ww, wh), px = imgData.data;
    const lut = getBakedPreviewLut(grade), s = lut.size, maxIdx = s - 1, d = lut.data;
    for (let i = 0; i < px.length; i += 4) {
      const fr = (px[i] / 255) * maxIdx, fg = (px[i + 1] / 255) * maxIdx, fb = (px[i + 2] / 255) * maxIdx;
      const r0 = fr | 0, r1 = r0 < maxIdx ? r0 + 1 : maxIdx, dr = fr - r0;
      const g0 = fg | 0, g1 = g0 < maxIdx ? g0 + 1 : maxIdx, dg = fg - g0;
      const b0 = fb | 0, b1 = b0 < maxIdx ? b0 + 1 : maxIdx, db = fb - b0;
      const i000 = (b0 * s * s + g0 * s + r0) * 3, i100 = (b0 * s * s + g0 * s + r1) * 3;
      const i010 = (b0 * s * s + g1 * s + r0) * 3, i110 = (b0 * s * s + g1 * s + r1) * 3;
      const i001 = (b1 * s * s + g0 * s + r0) * 3, i101 = (b1 * s * s + g0 * s + r1) * 3;
      const i011 = (b1 * s * s + g1 * s + r0) * 3, i111 = (b1 * s * s + g1 * s + r1) * 3;
      for (let chIdx = 0; chIdx < 3; chIdx++) {
        const c00 = d[i000 + chIdx] * (1 - dr) + d[i100 + chIdx] * dr, c10 = d[i010 + chIdx] * (1 - dr) + d[i110 + chIdx] * dr;
        const c01 = d[i001 + chIdx] * (1 - dr) + d[i101 + chIdx] * dr, c11 = d[i011 + chIdx] * (1 - dr) + d[i111 + chIdx] * dr;
        px[i + chIdx] = (((c00 * (1 - dg) + c10 * dg) * (1 - db) + (c01 * (1 - dg) + c11 * dg) * db) * 255) | 0;
      }
    }
    workCtx.putImageData(imgData, 0, 0);
    ctx.drawImage(workCanvas, dx, dy, dw, dh);
    const vig = Number(grade.vignette) || 0;
    if (vig > 0) {
      const grad = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.28, cw / 2, ch / 2, Math.max(cw, ch) * 0.72);
      grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.75, vig / 60).toFixed(3)})`);
      ctx.fillStyle = grad; ctx.fillRect(0, 0, cw, ch);
    }
  }


  function computeMedia3ColorParams(grade) {
    if (!grade) return { contrast: 0, lightness: 0, saturation: 0, redScale: 1, greenScale: 1, blueScale: 1 };
    const preset = LUT_PRESETS.find((p) => p.id === (grade.presetId || 'none')) || LUT_PRESETS[0];
    const exp = Number(grade.exposure) || 0;
    const con = (Number(grade.contrast) || 0) + (preset.contrast || 0);
    const sat = (Number(grade.saturation) || 0) + (Number(grade.vibrance) || 0) * 0.5 + (preset.saturation || 0);
    const tmp = (Number(grade.temperature) || 0) + (preset.temperature || 0);
    const bright = exp * 28 + (preset.brightness || 0) * 0.9;

    const redScale = Math.max(0.78, Math.min(1.24, 1.0 + (tmp / 220) + (preset.tintR || 0) * 1.8));
    const greenScale = Math.max(0.84, Math.min(1.16, 1.0 + (preset.tintG || 0) * 1.8));
    const blueScale = Math.max(0.78, Math.min(1.24, 1.0 - (tmp / 220) + (preset.tintB || 0) * 1.8));
    return {
      contrast: Number(Math.max(-0.6, Math.min(0.65, con / 95)).toFixed(3)),
      lightness: Number(Math.max(-45, Math.min(45, bright)).toFixed(1)),
      saturation: Number(Math.max(-70, Math.min(70, sat)).toFixed(1)),
      redScale: Number(redScale.toFixed(3)),
      greenScale: Number(greenScale.toFixed(3)),
      blueScale: Number(blueScale.toFixed(3))
    };
  }

  EditorLo.ColorLutEngine = {
    LUT_PRESETS, parseCubeFile, transformRgb, computeMathematicalAutoGrade,
    generateCubeFromGrade, buildFfmpegFilterChain, isGradeActive, renderGradedFrame, computeMedia3ColorParams
  };
})(window);
