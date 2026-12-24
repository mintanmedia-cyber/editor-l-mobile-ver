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
    return { mode: 'pwa', platform: 'web', label: 'Mobile Web / Offline' };
  }

  const NativeBridge = {
    runtime: detectRuntime(),

    async init() {
      this.runtime = detectRuntime();
      if (this.runtime.mode === 'capacitor' && global.Capacitor.Plugins && global.Capacitor.Plugins.StatusBar) {
        try {
          const sb = global.Capacitor.Plugins.StatusBar;
          await sb.setStyle({ style: 'DARK' });
          await sb.setBackgroundColor({ color: '#0d0f14' });
        } catch (_) {}
      }
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      }
    },

    async syncStatusBarTheme(theme) {
      if (this.runtime.mode === 'capacitor' && global.Capacitor.Plugins && global.Capacitor.Plugins.StatusBar) {
        try {
          const sb = global.Capacitor.Plugins.StatusBar;
          await sb.setStyle({ style: theme === 'light' ? 'LIGHT' : 'DARK' });
          await sb.setBackgroundColor({ color: theme === 'light' ? '#f3f5f8' : '#0d0f14' });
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
              dialogTitle: 'Gửi thẳng sang CapCut điện thoại'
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

    openCapCutMobileApp() {
      try {
        const ua = navigator.userAgent || '';
        if (/android/i.test(ua)) {
          // Android Intent opens CapCut Global (com.lemon.lvoverseas) reliably from WebView/Chrome
          window.location.href = 'intent://#Intent;package=com.lemon.lvoverseas;scheme=capcut;end';
          setTimeout(() => { try { window.location.href = 'capcut://'; } catch (_) {} }, 600);
          return;
        }
        window.location.href = 'capcut://';
      } catch (_) {}
    },

    async saveOrShareZip(fileName, zipUint8) {
      if (this.runtime.mode === 'capacitor' && global.Capacitor && global.Capacitor.Plugins) {
        try {
          const { Filesystem, Share } = global.Capacitor.Plugins;
          const written = await Filesystem.writeFile({
            path: fileName,
            data: uint8ToBase64(zipUint8),
            directory: 'CACHE'
          });
          if (Share && typeof Share.share === 'function') {
            await Share.share({
              title: 'Editor Lỏ — Gói dự án CapCut',
              text: 'Chép sang máy tính Windows và chạy Install_To_CapCut_Windows.bat để mở ngay trong CapCut Desktop!',
              url: written.uri,
              dialogTitle: 'Lưu hoặc gửi gói dự án CapCut'
            });
          }
          return { ok: true, filePath: written.uri };
        } catch (err) {
          return { ok: false, error: err && err.message ? err.message : String(err) };
        }
      }

      // Web Share API Level 2 (iOS Safari / Android Chrome file sharing)
      try {
        const fileObj = new File([zipUint8], fileName, { type: 'application/zip' });
        if (navigator.canShare && navigator.canShare({ files: [fileObj] })) {
          await navigator.share({
            files: [fileObj],
            title: 'Editor Lỏ — Gói dự án CapCut',
            text: fileName
          });
          return { ok: true, filePath: fileName };
        }
      } catch (e) {
        if (e && e.name === 'AbortError') return { ok: false, canceled: true };
      }

      // Classic download fallback
      const blob = new Blob([zipUint8], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = fileName;
      document.body.appendChild(a); a.click();
      setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1800);
      return { ok: true, filePath: fileName };
    },

    async shareImageDataUrl(fileName, dataUrl) {
      try {
        const [meta, b64] = dataUrl.split(',');
        const mime = (meta.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
        if (this.runtime.mode === 'capacitor' && global.Capacitor && global.Capacitor.Plugins) {
          const { Filesystem, Share } = global.Capacitor.Plugins;
          const written = await Filesystem.writeFile({ path: fileName, data: b64, directory: 'CACHE' });
          if (Share) await Share.share({ title: fileName, url: written.uri });
          return { ok: true };
        }
        const bin = atob(b64), arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        const f = new File([arr], fileName, { type: mime });
        if (navigator.canShare && navigator.canShare({ files: [f] })) {
          await navigator.share({ files: [f], title: fileName });
          return { ok: true };
        }
      } catch (_) {}
      const a = document.createElement('a');
      a.href = dataUrl; a.download = fileName;
      document.body.appendChild(a); a.click();
      setTimeout(() => document.body.removeChild(a), 800);
      return { ok: true };
    }
  };

  EditorLo.NativeBridge = NativeBridge;
})(window);
