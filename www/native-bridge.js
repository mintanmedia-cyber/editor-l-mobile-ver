(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  function uint8ToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(binary);
  }

  function detectRuntime() {
    if (global.Capacitor && typeof global.Capacitor.isNativePlatform === 'function' && global.Capacitor.isNativePlatform()) {
      const plat = global.Capacitor.getPlatform ? global.Capacitor.getPlatform() : 'mobile';
      return { mode: 'capacitor', platform: plat, label: plat === 'ios' ? 'iOS App' : 'Android App' };
    }
    return { mode: 'pwa', platform: 'web', label: 'Web PWA' };
  }

  function getNativePlugin() {
    if (global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.EditorLoNative) {
      return global.Capacitor.Plugins.EditorLoNative;
    }
    return null;
  }

  const NativeBridge = {
    runtime: detectRuntime(),
    media3Ready: false,
    media3EngineName: 'Web HD Exporter',

    async init() {
      this.runtime = detectRuntime();
      if (this.runtime.mode === 'capacitor' && global.Capacitor.Plugins && global.Capacitor.Plugins.StatusBar) {
        try {
          const sb = global.Capacitor.Plugins.StatusBar;
          await sb.setStyle({ style: 'DARK' });
          await sb.setBackgroundColor({ color: '#0b0c10' });
        } catch (_) {}
      }
      const plug = getNativePlugin();
      if (plug && typeof plug.getCapabilities === 'function') {
        try {
          const cap = await plug.getCapabilities();
          if (cap && cap.available) {
            this.media3Ready = true;
            this.media3EngineName = cap.engine || 'AndroidX Media3 1080p';
          }
        } catch (_) { this.media3Ready = false; }
      }
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      }
    },

    hasNativeMedia3() {
      return Boolean(this.media3Ready && getNativePlugin());
    },

    convertNativePathToWebUrl(nativePath) {
      if (!nativePath) return '';
      if (global.Capacitor && typeof global.Capacitor.convertFileSrc === 'function') {
        return global.Capacitor.convertFileSrc(nativePath);
      }
      return nativePath;
    },

    async pickNativeMedia() {
      const plug = getNativePlugin();
      if (!plug || typeof plug.pickMedia !== 'function') return null;
      return await plug.pickMedia();
    },

    async buildNativeContactSheet(clips) {
      const plug = getNativePlugin();
      if (!plug || typeof plug.buildContactSheet !== 'function') return '';
      try {
        const res = await plug.buildContactSheet({ clips });
        return (res && res.dataUrl) ? res.dataUrl : '';
      } catch (_) { return ''; }
    },

    async buildNativeContactSheets(clips) {
      const plug = getNativePlugin();
      if (!plug || typeof plug.buildContactSheet !== 'function') return [];
      try {
        const res = await plug.buildContactSheet({ clips });
        if (res && Array.isArray(res.sheets) && res.sheets.length) return res.sheets.filter(Boolean);
        return (res && res.dataUrl) ? [res.dataUrl] : [];
      } catch (_) { return []; }
    },

    async extractSpeechAudioNative(clips, maxTotalSec = 90) {
      const plug = getNativePlugin();
      if (!plug || typeof plug.extractSpeechAudioNative !== 'function') return null;
      try {
        const res = await plug.extractSpeechAudioNative({ clips, maxTotalSec });
        return (res && res.ok) ? res : null;
      } catch (_) { return null; }
    },

    async buildAndUploadVideoProxyNative(clips, apiKey, options = {}) {
      const plug = getNativePlugin();
      if (!plug || typeof plug.buildAndUploadVideoProxy !== 'function') return null;
      try {
        const res = await plug.buildAndUploadVideoProxy({
          clips,
          apiKey,
          maxTotalSec: options.maxTotalSec || 75,
          maxPerClipSec: options.maxPerClipSec || 15,
          isPortrait: options.isPortrait !== false
        });
        return (res && res.ok && res.fileUri) ? res : null;
      } catch (_) { return null; }
    },

    async deleteGeminiFileNative(fileName, apiKey) {
      const plug = getNativePlugin();
      if (!plug || typeof plug.deleteGeminiFile !== 'function' || !fileName || !apiKey) return;
      try { await plug.deleteGeminiFile({ fileName, apiKey }); } catch (_) {}
    },

    async analyzeClipMotionNative(nativePath, duration, targetWinSec = 3.0) {
      const plug = getNativePlugin();
      if (!plug || typeof plug.analyzeClipMotion !== 'function') return null;
      try {
        return await plug.analyzeClipMotion({ nativePath, duration, targetWinSec });
      } catch (_) { return null; }
    },

    async writeTempAudioBlob(wavBlob, fileName = 'master_bgm_sfx.wav') {
      const plug = getNativePlugin();
      if (!plug || typeof plug.writeTempAudioBase64 !== 'function' || !wavBlob) return '';
      try {
        const ab = await wavBlob.arrayBuffer();
        const b64 = uint8ToBase64(new Uint8Array(ab));
        const r = await plug.writeTempAudioBase64({ base64: b64, fileName });
        return (r && r.ok && r.nativePath) ? r.nativePath : '';
      } catch (_) { return ''; }
    },

    async exportNativeMedia3(payload, onProgress) {
      const plug = getNativePlugin();
      if (!plug || typeof plug.exportTimeline !== 'function') {
        throw new Error('Không tìm thấy bộ xuất phần cứng Media3.');
      }
      let listener = null;
      if (typeof plug.addListener === 'function' && typeof onProgress === 'function') {
        try {
          listener = await plug.addListener('exportProgress', (ev) => {
            if (ev && typeof ev.progress === 'number') onProgress(ev.progress);
          });
        } catch (_) { listener = null; }
      }
      try {
        return await plug.exportTimeline(payload);
      } finally {
        if (listener && typeof listener.remove === 'function') {
          try { await listener.remove(); } catch (_) {}
        }
      }
    },

    async cancelNativeExport() {
      const plug = getNativePlugin();
      if (plug && typeof plug.cancelExport === 'function') {
        try { await plug.cancelExport(); } catch (_) {}
      }
    },

    async shareNativeVideoUri(uri, title = 'Mở trong CapCut') {
      const plug = getNativePlugin();
      if (plug && typeof plug.shareVideoUri === 'function') {
        return await plug.shareVideoUri({ uri, title });
      }
      return { ok: false };
    },

    async syncStatusBarTheme(theme) {
      if (this.runtime.mode === 'capacitor' && global.Capacitor.Plugins && global.Capacitor.Plugins.StatusBar) {
        try {
          const sb = global.Capacitor.Plugins.StatusBar;
          await sb.setStyle({ style: theme === 'light' ? 'LIGHT' : 'DARK' });
          await sb.setBackgroundColor({ color: theme === 'light' ? '#f5f6f8' : '#0b0c10' });
        } catch (_) {}
      }
    },

    async saveOrShareBlob(fileName, blob, shareTitle, shareText) {
      const arrBuf = await blob.arrayBuffer();
      const bytes = new Uint8Array(arrBuf);
      if (this.runtime.mode === 'capacitor' && global.Capacitor && global.Capacitor.Plugins) {
        try {
          const { Filesystem, Share } = global.Capacitor.Plugins;
          const written = await Filesystem.writeFile({
            path: fileName,
            data: uint8ToBase64(bytes),
            directory: 'CACHE'
          });
          if (Share && typeof Share.share === 'function') {
            await Share.share({
              title: shareTitle || fileName,
              text: shareText || 'Chọn CapCut để mở chỉnh tiếp ngay trên điện thoại!',
              url: written.uri,
              dialogTitle: 'Gửi sang CapCut'
            });
          }
          return { ok: true, filePath: written.uri };
        } catch (err) {
          return { ok: false, error: err && err.message ? err.message : String(err) };
        }
      }

      try {
        const fileObj = new File([bytes], fileName, { type: blob.type || 'application/octet-stream' });
        if (navigator.canShare && navigator.canShare({ files: [fileObj] })) {
          await navigator.share({ files: [fileObj], title: shareTitle || fileName, text: shareText || '' });
          return { ok: true, filePath: fileName };
        }
      } catch (e) {
        if (e && e.name === 'AbortError') return { ok: false, canceled: true };
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = fileName;
      document.body.appendChild(a); a.click();
      setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 2000);
      return { ok: true, filePath: fileName };
    },

    async openCapCutMobileApp() {
      const plug = getNativePlugin();
      if (plug && typeof plug.openCapCut === 'function') {
        try {
          const r = await plug.openCapCut();
          if (r && r.ok) return r;
        } catch (_) {}
      }
      try {
        const ua = navigator.userAgent || '';
        if (/android/i.test(ua)) {
          window.location.href = 'intent://#Intent;package=com.lemon.lvoverseas;scheme=capcut;end';
          setTimeout(() => { try { window.location.href = 'capcut://'; } catch (_) {} }, 600);
          return { ok: true };
        }
        window.location.href = 'capcut://';
        return { ok: true };
      } catch (_) { return { ok: false }; }
    },

    async saveOrShareZip(fileName, zipUint8) {
      return await this.saveOrShareBlob(
        fileName,
        new Blob([zipUint8], { type: 'application/zip' }),
        'Editor Lỏ — Gói dự án CapCut PC',
        'Chép sang máy tính và chạy file cài để mở trong CapCut Desktop!'
      );
    },

    async shareImageDataUrl(fileName, dataUrl) {
      try {
        const plug = getNativePlugin();
        if (plug && typeof plug.saveAndShareImage === 'function') {
          const r = await plug.saveAndShareImage({ dataUrl, fileName, title: 'Ảnh Contact Sheet cho Antigravity' });
          if (r && r.ok) return r;
        }
        const [meta, b64] = dataUrl.split(',');
        const mime = (meta.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
        const bin = atob(b64), arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return await this.saveOrShareBlob(fileName, new Blob([arr], { type: mime }), fileName, 'Đính kèm ảnh Contact Sheet này cùng lệnh vào Antigravity!');
      } catch (_) { return { ok: false }; }
    }
  };

  EditorLo.NativeBridge = NativeBridge;
})(window);
