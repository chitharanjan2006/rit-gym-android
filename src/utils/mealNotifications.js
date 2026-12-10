import { formatTime12 } from '../utils';

let swRegPromise = null;
const sentExternalAlerts = new Set();

export function getNativeDietPlugin() {
  if (typeof window === 'undefined') return null;
  return window.Capacitor?.isNativePlatform?.() && window.Capacitor?.Plugins?.DietReminder
    ? window.Capacitor.Plugins.DietReminder
    : null;
}

export async function initExternalMealNotifications() {
  if (typeof window === 'undefined' || getNativeDietPlugin()) return null;
  if (!('serviceWorker' in navigator) || (!window.isSecureContext && window.location?.hostname !== 'localhost')) {
    return null;
  }
  if (!swRegPromise) {
    swRegPromise = navigator.serviceWorker.register('/sw.js').catch(() => null);
  }
  return swRegPromise;
}

export async function getExternalNotificationPermission() {
  const native = getNativeDietPlugin();
  if (native) {
    try {
      const res = await native.getPermissionStatus();
      return res?.granted ? 'granted' : 'default';
    } catch {
      return 'default';
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestExternalNotificationPermission() {
  const native = getNativeDietPlugin();
  if (native) {
    try {
      const res = await native.requestPermission();
      return res?.granted ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    await initExternalMealNotifications();
    return await Notification.requestPermission();
  } catch {
    return Notification.permission || 'denied';
  }
}

export async function syncNativeBackgroundNotificationService({ apiBaseUrl, token, knownIds = [] }) {
  const native = getNativeDietPlugin();
  if (!native?.startBackgroundSync || !apiBaseUrl || !token) return { started: false };
  try {
    return await native.startBackgroundSync({ apiBaseUrl, token, knownIds });
  } catch {
    return { started: false };
  }
}

export async function syncExternalMealSchedule(diets = []) {
  const native = getNativeDietPlugin();
  if (!native) return { synced: false };
  const meals = (diets || [])
    .filter((d) => d && d._id && d.scheduledTime && d.active !== false)
    .map((d) => ({
      id: String(d._id),
      mealName: String(d.mealName || 'Scheduled Meal'),
      foodItems: String(d.foodItems || ''),
      scheduledTime: String(d.scheduledTime || ''),
      dayOfWeek: String(d.dayOfWeek || 'Everyday'),
      calories: d.calories !== undefined && d.calories !== null ? String(d.calories) : '',
      notes: String(d.notes || ''),
      confirmedToday: Boolean(d.confirmedToday),
      active: true,
    }));
  try {
    return await native.scheduleMeals({ meals });
  } catch {
    return { synced: false };
  }
}

export async function clearExternalMealSchedule() {
  sentExternalAlerts.clear();
  const native = getNativeDietPlugin();
  if (!native) return;
  try {
    await native.clearMeals();
  } catch {
    // Ignore cleanup errors
  }
}

export async function pushExternalNotification({
  id,
  title,
  body,
  category = 'Alert',
  targetPage = 'Notifications',
  badgeCount = 1,
  serverNotifId = '',
  force = false,
}) {
  if (!title) return false;
  const dedupeKey = String(id || `${category}:${title}`);
  if (!force && sentExternalAlerts.has(dedupeKey)) return false;
  sentExternalAlerts.add(dedupeKey);

  const native = getNativeDietPlugin();
  if (native) {
    try {
      const perm = await native.getPermissionStatus?.().catch(() => ({ granted: true }));
      if (perm && perm.granted === false) {
        const req = await native.requestPermission?.().catch(() => ({ granted: false }));
        if (!req?.granted) return false;
      }
      await native.notifyNow({
        mealId: dedupeKey,
        title,
        body: body || 'Open RIT GYM to view details.',
        category,
        targetPage,
        badgeCount,
        serverNotifId,
      });
      return true;
    } catch {
      return false;
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission === 'default') {
    await requestExternalNotificationPermission();
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  try {
    const reg = await initExternalMealNotifications();
    if (reg?.showNotification) {
      await reg.showNotification(`RIT GYM · ${category}`, {
        body: `${title}\n${body || ''}`.trim(),
        tag: `rit-alert-${dedupeKey}`,
        renotify: true,
        requireInteraction: true,
        vibrate: [220, 120, 220],
        badge: '/favicon.ico',
      });
      return true;
    }
    const notif = new Notification(title, {
      body: body || 'Open RIT GYM to view details.',
      tag: `rit-alert-${dedupeKey}`,
    });
    notif.onclick = () => {
      window.focus?.();
      notif.close?.();
    };
    return true;
  } catch {
    return false;
  }
}

export async function pushExternalMealAlert(meal) {
  if (!meal?._id) return false;
  const dayKey = new Date().toISOString().slice(0, 10);
  const timeLabel = meal.scheduledTime ? ` (${formatTime12(meal.scheduledTime)})` : '';
  return pushExternalNotification({
    id: `meal:${meal._id}:${dayKey}`,
    title: `Time for ${meal.mealName || 'Meal'}${timeLabel}`,
    body: `Take: ${meal.foodItems || 'Your scheduled meal'}${meal.calories ? ` · ${meal.calories} kcal` : ''}. Tap Confirm after eating.`,
    category: 'Meal Timer',
    targetPage: 'Diet',
    badgeCount: 1,
  });
}

export async function sendTestExternalNotification() {
  const perm = await requestExternalNotificationPermission();
  if (perm !== 'granted' && !getNativeDietPlugin()) {
    return { ok: false, reason: 'Please allow notifications in your browser or phone settings first.' };
  }
  const ok = await pushExternalNotification({
    id: `test:${Date.now()}`,
    title: 'RIT GYM Alerts Active',
    body: 'Notifications will now appear outside the app just like Instagram whenever a meal, workout, or gym update arrives.',
    category: 'Live Test',
    targetPage: 'Notifications',
    badgeCount: 1,
    force: true,
  });
  return { ok, reason: ok ? 'Sent!' : 'Could not display notification. Check phone notification settings.' };
}
