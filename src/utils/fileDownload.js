import { getApiBaseUrl, NGROK_HEADERS } from '../api.js';

function uint8ToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function toUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
  return new TextEncoder().encode(String(data ?? ''));
}

function triggerBlobAnchor(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Cross-platform file exporter:
 * 1. Capacitor Android APK -> Native FileExport plugin (saves to Downloads + opens viewer/share)
 * 2. Phone / Tablet Browsers -> HTTP attachment relay (+ Web Share API fallback)
 * 3. Desktop Browsers -> Standard blob download
 */
export async function exportFile({ filename, mimeType = 'application/octet-stream', data }) {
  const bytes = await toUint8Array(data);
  const isNative = Boolean(window.Capacitor?.isNativePlatform?.());
  const nativeExporter = window.Capacitor?.Plugins?.FileExport;

  if (isNative && nativeExporter?.saveAndOpen) {
    const base64 = uint8ToBase64(bytes);
    const result = await nativeExporter.saveAndOpen({ filename, mimeType, base64 });
    return { mode: 'native', ...result };
  }

  const isMobileBrowser =
    typeof navigator !== 'undefined' &&
    /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '');

  if (isMobileBrowser) {
    const token = localStorage.getItem('ritMobileToken') || '';
    if (token) {
      try {
        const base64 = uint8ToBase64(bytes);
        const apiBase = getApiBaseUrl();
        const res = await fetch(`${apiBase}/export/relay`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            ...NGROK_HEADERS,
          },
          body: JSON.stringify({ filename, mimeType, base64 }),
        });
        if (res.ok) {
          const info = await res.json();
          if (info?.path) {
            const downloadUrl = `${apiBase}${info.path}`;
            const a = document.createElement('a');
            a.href = downloadUrl;
            a.download = filename;
            a.target = '_blank';
            a.rel = 'noopener';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            return { mode: 'relay', url: downloadUrl };
          }
        }
      } catch {
        // Fall through to Web Share / Blob fallback
      }
    }

    try {
      const file = new File([bytes], filename, { type: mimeType });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return { mode: 'share' };
      }
    } catch (err) {
      if (err?.name === 'AbortError') return { mode: 'cancelled' };
    }
  }

  const blob = data instanceof Blob ? data : new Blob([bytes], { type: mimeType });
  triggerBlobAnchor(blob, filename);
  return { mode: 'blob' };
}
