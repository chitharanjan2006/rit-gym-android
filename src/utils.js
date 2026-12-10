export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const DIET_DAYS = ['Everyday', ...DAYS];

export const getTodayWeekdayName = (nowMs = Date.now()) => {
  const idx = new Date(nowMs).getDay();
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][idx];
};

export const doesDietApplyToday = (diet, nowMs = Date.now()) => {
  const day = diet?.dayOfWeek || 'Everyday';
  return day === 'Everyday' || day === getTodayWeekdayName(nowMs);
};
export const WORKOUT_STATUSES = ['Planned', 'In Progress', 'Completed'];
export const SPECIALTIES = [
  'Strength & Conditioning',
  'Weight Loss & Yoga',
  'Functional Training',
  'Personal Training',
  'Cardio & Endurance',
];

export const dateDiff = (date) => {
  if (!date) return null;
  const exp = new Date(date);
  if (Number.isNaN(exp.getTime())) return null;
  const now = new Date();
  const todayUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const expiryUTC = Date.UTC(exp.getUTCFullYear(), exp.getUTCMonth(), exp.getUTCDate());
  return Math.round((expiryUTC - todayUTC) / 86400000);
};

export const fmtDate = (date) => {
  if (!date) return 'Not set';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return 'Not set';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const fmtTime = (date) => {
  if (!date) return '—';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export const formatTime12 = (hhmm = '') => {
  const [hStr, mStr] = String(hhmm).split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm || '—';
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`;
};

export const getMealTimerState = (scheduledTime, confirmedToday, nowMs = Date.now(), dayOfWeek = 'Everyday') => {
  if (!doesDietApplyToday({ dayOfWeek }, nowMs)) {
    return { status: 'other_day', diffSec: 0, countdown: String(dayOfWeek || '').slice(0, 3) || 'Scheduled' };
  }
  if (confirmedToday) return { status: 'confirmed', diffSec: 0, countdown: 'Done' };
  const [hh, mm] = String(scheduledTime || '00:00').split(':').map(Number);
  const now = new Date(nowMs);
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh || 0, mm || 0, 0, 0);
  const diffMs = target.getTime() - nowMs;
  if (diffMs <= 0) {
    return { status: 'due', diffSec: Math.abs(Math.floor(diffMs / 1000)), countdown: 'DUE NOW' };
  }
  const totalSec = Math.ceil(diffMs / 1000);
  const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return { status: 'upcoming', diffSec: totalSec, countdown: `${hrs}:${mins}:${secs}` };
};

export const toDateInput = (date) => {
  if (!date) return '';
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
};

export const initials = (name = 'GYM') =>
  String(name)
    .trim()
    .split(/\s+/)
    .map((x) => x[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'GM';

export const getTrainerName = (u, trainers = []) => {
  if (!u?.trainerId) return 'Not assigned';
  if (typeof u.trainerId === 'object') return u.trainerId.name || 'Not assigned';
  return trainers.find((t) => t._id === u.trainerId)?.name || 'Assigned';
};

export const getStatusMeta = (expiryDate) => {
  const days = dateDiff(expiryDate);
  if (days === null) return { label: 'Active', tone: 'success', days: null };
  if (days < 0) return { label: 'Expired', tone: 'danger', days };
  if (days <= 7) return { label: 'Expiring soon', tone: 'warning', days };
  return { label: 'Active', tone: 'success', days };
};

export const isSameDay = (a, b = new Date()) => {
  const d1 = new Date(a);
  const d2 = new Date(b);
  return (
    d1.getFullYear() === d2.getFullYear() &&
    d1.getMonth() === d2.getMonth() &&
    d1.getDate() === d2.getDate()
  );
};

export const WA_FOLLOWUP_STAGES = [
  { id: 'ended_day0', label: 'Subscription Ended' },
  { id: 'followup_day3', label: '3-Day Follow-up' },
  { id: 'followup_day7', label: '7-Day Win-back' },
  { id: 'expiring_soon', label: 'Renewal Reminder' },
  { id: 'custom', label: 'Custom Follow-up' },
];

export const normalizeWhatsAppPhone = (rawPhone, defaultCountryCode = '91') => {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits || digits.length < 8) return '';
  if (digits.length === 10) return `${defaultCountryCode}${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `${defaultCodeOrFallback(defaultCountryCode)}${digits.slice(1)}`;
  return digits;
};

function defaultCodeOrFallback(code) {
  return String(code || '91').replace(/\D/g, '') || '91';
}

export const buildWhatsAppUrl = (rawPhone, message = '') => {
  const normalized = normalizeWhatsAppPhone(rawPhone);
  if (!normalized) return '';
  const text = String(message || '').trim();
  return text
    ? `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`
    : `https://wa.me/${normalized}`;
};

export const buildFollowUpDraft = (client, stage = 'ended_day0') => {
  const firstName = String(client?.name || 'Member').trim().split(/\s+/)[0];
  const plan = client?.plan || 'gym';
  const days = dateDiff(client?.expiryDate);
  const expiryLabel = fmtDate(client?.expiryDate);
  const expiredDays = days !== null && days < 0 ? Math.abs(days) : 0;

  if (stage === 'expiring_soon') {
    const when = days === 0 ? 'today' : `in ${Math.max(1, days || 1)} day${days === 1 ? '' : 's'} (${expiryLabel})`;
    return `⏳🔔 *Renewal Reminder, ${firstName}!*\n\nYour *${plan}* membership at *GYM* expires *${when}*. 📅\nRenew early to keep your gym access & workout streak nonstop! 🔥💪`;
  }
  if (stage === 'ended_day0') {
    return `⚠️🏋️ *Membership Ended, ${firstName}!*\n\nYour *${plan}* plan at *GYM* ended on ${expiryLabel}. 📅\nDon’t break your momentum — reply here or visit the front desk to renew today! 💪🔥`;
  }
  if (stage === 'followup_day3') {
    return `👋💪 *Checking in from GYM, ${firstName}!*\n\nYour *${plan}* subscription ended ${expiredDays || 3} days ago. We’d love to see you back on the floor! 🔥\nReply anytime to renew or pick a new plan with your coach. 🙌`;
  }
  if (stage === 'followup_day7') {
    return `🔥🏆 *We Miss You at GYM, ${firstName}!*\n\nIt’s been ${expiredDays || 7} days since your *${plan}* plan ended. Every comeback starts with one session! 💥\nMessage us anytime to restart your fitness streak right away! 💪✨`;
  }
  return `👋🏋️ *Checking in from GYM, ${firstName}!*\n\nJust reaching out regarding your *${plan}* membership. Let us know if you’d like to renew or need any coaching support! 💪🔥`;
};

export const openWhatsAppUrl = (waUrl) => {
  if (!waUrl) return false;
  const win = window.open(waUrl, '_blank', 'noopener,noreferrer');
  if (!win) {
    window.location.href = waUrl;
  }
  return true;
};
