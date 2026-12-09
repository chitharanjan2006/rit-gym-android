const isCapacitorNative =
  typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());

const isWebBrowser = typeof window !== 'undefined' && !isCapacitorNative;
const isViteDev = isWebBrowser && window.location?.port === '5173';
const LIVE_RENDER_API = 'https://rit-gym-android.onrender.com/api';
const LAN_FALLBACK_API = 'http://192.168.1.7:5001/api';

const DEFAULT_API = import.meta.env?.VITE_API_URL
  || (isWebBrowser && isViteDev
    ? `${window.location.protocol}//${window.location.hostname}:5001/api`
    : LIVE_RENDER_API);

export const NGROK_HEADERS = { 'ngrok-skip-browser-warning': '1' };

let sessionWorkingBase = '';

export function getApiBaseUrl() {
  if (isWebBrowser && !isViteDev) {
    return DEFAULT_API;
  }
  const saved = localStorage.getItem('ritMobileApiUrl');
  if (
    saved &&
    DEFAULT_API.startsWith('https://') &&
    (
      saved === LAN_FALLBACK_API ||
      saved === 'http://10.0.2.2:5001/api' ||
      saved.includes('ngrok')
    )
  ) {
    localStorage.setItem('ritMobileApiUrl', DEFAULT_API);
    return DEFAULT_API.replace(/\/+$/, '');
  }
  return (saved || DEFAULT_API).replace(/\/+$/, '');
}

export function setApiBaseUrl(url) {
  sessionWorkingBase = '';
  const cleaned = String(url || '').trim().replace(/\/+$/, '');
  if (!cleaned) {
    localStorage.removeItem('ritMobileApiUrl');
    return DEFAULT_API;
  }
  localStorage.setItem('ritMobileApiUrl', cleaned);
  return cleaned;
}

export function getDefaultApiBaseUrl() {
  return DEFAULT_API;
}

export function getCurrentAppBuildId() {
  return typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev';
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

export async function apiRequest(path, token, options = {}) {
  const primary = sessionWorkingBase || getApiBaseUrl();
  const candidates =
    isCapacitorNative && !primary.startsWith('https://') && primary !== LAN_FALLBACK_API
      ? [primary, LAN_FALLBACK_API]
      : [primary];

  const requestedTimeout = options.timeoutMs || (path.includes('/ai/') ? 30000 : 25000);
  let res = null;
  let lastBase = primary;

  for (let i = 0; i < candidates.length; i++) {
    const base = candidates[i];
    lastBase = base;
    const perTryTimeout =
      candidates.length > 1 && i === 0
        ? Math.min(requestedTimeout, 6000)
        : requestedTimeout;
    try {
      res = await fetchWithTimeout(
        base + path,
        {
          ...options,
          headers: {
            'Content-Type': 'application/json',
            ...NGROK_HEADERS,
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(options.headers || {}),
          },
        },
        perTryTimeout
      );
      sessionWorkingBase = base;
      break;
    } catch {
      res = null;
      if (base === sessionWorkingBase) sessionWorkingBase = '';
    }
  }

  if (!res) {
    throw new Error(`Request timed out or server unreachable at ${lastBase}. Check internet or Server URL.`);
  }

  const data = await rJson(res);
  if (!res.ok) {
    const err = new Error(data.message || 'Request failed');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function rJson(res) {
  return res.json().catch(() => ({}));
}
