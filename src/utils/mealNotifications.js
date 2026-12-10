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

export async function pushExternalMealAlert(meal) {
  if (!meal?._id) return false;
  const dayKey = new Date().toISOString().slice(0, 10);
  const dedupeKey = `${meal._id}:${dayKey}`;
  if (sentExternalAlerts.has(dedupeKey)) return false;
  sentExternalAlerts.add(dedupeKey);

  const timeLabel = meal.scheduledTime ? ` (${formatTime12(meal.scheduledTime)})` : '';
  const title = `Diet Time · ${meal.mealName || 'Meal'}${timeLabel}`;
  const body = `Take: ${meal.foodItems || 'Your scheduled meal'}${meal.calories ? ` · ${meal.calories} kcal` : ''}. Tap Confirm after eating.`;

  const native = getNativeDietPlugin();
  if (native) {
    try {
      await native.notifyNow({ mealId: String(meal._id), title, body });
      return true;
    } catch {
      return false;
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }

  try {
    const reg = await initExternalMealNotifications();
    if (reg?.showNotification) {
      await reg.showNotification(title, {
        body,
        tag: `rit-diet-${meal._id}`,
        renotify: true,
        requireInteraction: true,
        vibrate: [200, 100, 200],
      });
      return true;
    }
    const notif = new Notification(title, { body, tag: `rit-diet-${meal._id}` });
    notif.onclick = () => {
      window.focus?.();
      notif.close?.();
    };
    return true;
  } catch {
    return false;
  }
}
