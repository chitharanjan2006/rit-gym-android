import os from 'node:os';
import jwt from 'jsonwebtoken';
import User from './models/User.js';
import WhatsAppFollowUp from './models/WhatsAppFollowUp.js';
import Notification from './models/Notification.js';
import MessageTemplate from './models/MessageTemplate.js';
import { getSystemConfig } from './models/SystemConfig.js';
import { getDaysLeft, getLocalDateKey } from './notifications.js';
import { isWhatsAppSessionConnected, sendViaWhatsAppSession } from './whatsappSession.js';

export const STAGE_LABELS = {
  welcome_registered: 'Welcome Registration',
  subscription_updated: 'Subscription Updated',
  expiring_soon: 'Renewal Reminder',
  ended_day0: 'Subscription Ended',
  followup_day3: '3-Day Follow-up',
  followup_day7: '7-Day Win-back',
  diet_assigned: 'Diet Plan Details',
  diet_reminder: 'Diet Meal Reminder',
  diet_confirmed_trainer: 'Trainer Diet Confirmation',
  workout_assigned: 'Workout Plan Assigned',
  attendance_checkin: 'Gym Check-In',
  custom: 'Custom Follow-up',
};

export const DEFAULT_TEMPLATES = [
  {
    key: 'welcome_registered',
    name: 'Welcome Registration',
    category: 'registration',
    triggerEvent: 'welcome_registered',
    description: 'Sends automatically as soon as a new member is registered.',
    body: '🎉🏋️ *Welcome to {{gymName}}, {{firstName}}!*\n\nYour fitness journey starts today! 💥\n🪪 *Member ID:* {{memberId}}\n💳 *Plan:* {{plan}} _(Valid until {{expiryDate}})_\n🧑‍🏫 *Trainer:* {{trainerName}}\n\nSee you on the floor — let’s crush your goals! 💪🔥',
    enabled: true,
    isSystem: true,
  },
  {
    key: 'subscription_updated',
    name: 'Subscription Renewed / Updated',
    category: 'subscription',
    triggerEvent: 'subscription_updated',
    description: 'Sends automatically when a member plan or renewal date is saved.',
    body: '✅💳 *Membership Updated, {{firstName}}!*\n\nYour *{{gymName}} {{plan}}* plan is now active! 🚀\n📅 *Start:* {{startDate}}\n⏳ *Valid Until:* {{expiryDate}}\n\nThank you for training with us — keep pushing stronger! 💪🔥',
    enabled: true,
    isSystem: true,
  },
  {
    key: 'expiring_soon',
    name: 'Subscription Expiring Soon (0-3 days)',
    category: 'subscription',
    triggerEvent: 'expiring_soon',
    description: 'Sends automatically when membership expires within 3 days or today.',
    body: '⏳🔔 *Renewal Reminder, {{firstName}}!*\n\nYour *{{plan}}* membership at *{{gymName}}* expires *{{daysLeftText}}* ({{expiryDate}}). 📅\nRenew early to keep your gym access & workout streak nonstop! 🔥💪',
    enabled: true,
    isSystem: true,
  },
  {
    key: 'ended_day0',
    name: 'Subscription Ended',
    category: 'subscription',
    triggerEvent: 'ended_day0',
    description: 'Sends automatically on the day a subscription expires.',
    body: '⚠️🏋️ *Membership Ended, {{firstName}}!*\n\nYour *{{plan}}* plan at *{{gymName}}* ended on {{expiryDate}}. 📅\nDon’t break your momentum — reply here or visit the front desk to renew today! 💪🔥',
    enabled: true,
    isSystem: true,
  },
  {
    key: 'followup_day3',
    name: '3-Day Expiry Follow-up',
    category: 'subscription',
    triggerEvent: 'followup_day3',
    description: 'Sends automatically 3 days after membership expiry.',
    body: '👋💪 *Checking in from {{gymName}}, {{firstName}}!*\n\nYour *{{plan}}* subscription ended {{expiredDays}} days ago. We’d love to see you back on the floor! 🔥\nReply anytime to renew or pick a new plan with your coach. 🙌',
    enabled: true,
    isSystem: true,
  },
  {
    key: 'followup_day7',
    name: '7-Day Win-back Follow-up',
    category: 'subscription',
    triggerEvent: 'followup_day7',
    description: 'Sends automatically 7 days after membership expiry.',
    body: '🔥🏆 *We Miss You at {{gymName}}, {{firstName}}!*\n\nIt’s been {{expiredDays}} days since your *{{plan}}* plan ended. Every comeback starts with one session! 💥\nMessage us anytime to restart your fitness streak right away! 💪✨',
    enabled: true,
    isSystem: true,
  },
  {
    key: 'diet_assigned',
    name: 'Diet Plan Details',
    category: 'diet',
    triggerEvent: 'diet_assigned',
    description: 'Sends automatically when a trainer or owner adds or updates a diet meal.',
    body: '📋🥗 *New Diet Meal Scheduled, {{firstName}}!*\n\n🍽️ *Meal:* {{mealName}}\n⏰ *Time:* {{scheduledTime}}\n🍴 *Menu:* {{foodItems}}{{caloriesText}}{{notesText}}\n\nStay consistent and crush your goals! 💪🔥',
    enabled: true,
    isSystem: true,
  },
  {
    key: 'diet_reminder',
    name: 'Scheduled Diet Meal Reminder',
    category: 'diet',
    triggerEvent: 'diet_reminder',
    description: 'Sends automatically at the scheduled meal time with confirm instructions.',
    body: '⏰🍽️ *Meal Time, {{firstName}}!*\n\n🥗 *Meal:* {{mealName}}\n🕒 *Scheduled:* {{scheduledTime}}\n🍴 *Food:* {{foodItems}}{{caloriesText}}{{notesText}}\n\n✅ *Reply 1 or CONFIRM* (or tap Confirm in the {{gymName}} app) after eating — we will notify your trainer right away! 💪🔥',
    enabled: true,
    isSystem: true,
  },
  {
    key: 'diet_confirmed_trainer',
    name: 'Trainer Diet Meal Confirmation',
    category: 'diet',
    triggerEvent: 'diet_confirmed_trainer',
    description: 'Sends automatically to the trainer’s WhatsApp when a client confirms taking a meal.',
    body: '✅🍽️ *Diet Confirmed ({{gymName}})*\n\n🏋️ *Client:* {{name}} (ID {{memberId}})\n🥗 *Meal:* {{mealName}} — {{foodItems}}\n⏰ *Confirmed:* {{confirmedTime}} _(Scheduled {{scheduledTime}})_\n\nGreat consistency! 💪🔥',
    enabled: true,
    isSystem: true,
  },
  {
    key: 'workout_assigned',
    name: 'Workout Plan Assigned',
    category: 'workout',
    triggerEvent: 'workout_assigned',
    description: 'Sends automatically when a workout routine is created for a member.',
    body: '🏋️‍♂️💥 *New Workout Assigned, {{firstName}}!*\n\n🧑‍🏫 *Coach:* {{trainerName}}\n🔥 *Workout:* {{workoutTitle}} ({{workoutDay}})\n🎯 *Target:* {{workoutSets}}\n\nTime to lift strong and stay unstoppable! 💪🚀',
    enabled: true,
    isSystem: true,
  },
  {
    key: 'attendance_checkin',
    name: 'Daily Gym Check-In Greeting',
    category: 'attendance',
    triggerEvent: 'attendance_checkin',
    description: 'Sends automatically once per day when a member checks in.',
    body: '✅🔥 *Welcome to {{gymName}}, {{firstName}}!*\n\n🕒 *Checked in:* {{checkInTime}} _(ID {{memberId}})_\nHave a powerhouse workout session today! 💥🏋️',
    enabled: true,
    isSystem: true,
  },
];

const DEFAULT_TEMPLATE_MAP = new Map(DEFAULT_TEMPLATES.map((t) => [t.key, t]));

export function getDefaultTemplateBody(key) {
  return DEFAULT_TEMPLATE_MAP.get(key)?.body || '';
}

export async function seedDefaultTemplates() {
  const ops = DEFAULT_TEMPLATES.map((tpl) => ({
    updateOne: {
      filter: { key: tpl.key },
      update: { $setOnInsert: tpl },
      upsert: true,
    },
  }));
  if (ops.length) {
    await MessageTemplate.bulkWrite(ops, { ordered: false });
  }
  // Upgrade legacy plain-text templates to rich emoji templates without overwriting user edits
  await Promise.all([
    MessageTemplate.updateOne(
      {
        key: 'welcome_registered',
        body: 'Welcome to {{gymName}}, {{firstName}}! Your registration is complete. Member ID: {{memberId}} | Plan: {{plan}} (valid until {{expiryDate}}) | Trainer: {{trainerName}}. See you at the gym!',
      },
      { $set: { body: getDefaultTemplateBody('welcome_registered') } }
    ),
    MessageTemplate.updateOne(
      {
        key: 'subscription_updated',
        body: 'Hi {{firstName}}, your {{gymName}} {{plan}} subscription is now active! Start: {{startDate}} | Valid until: {{expiryDate}}. Thank you for training with us!',
      },
      { $set: { body: getDefaultTemplateBody('subscription_updated') } }
    ),
    MessageTemplate.updateOne(
      {
        key: 'expiring_soon',
        body: 'Hi {{firstName}}, your {{plan}} membership at {{gymName}} expires {{daysLeftText}} ({{expiryDate}}). Renew early to keep uninterrupted gym access!',
      },
      { $set: { body: getDefaultTemplateBody('expiring_soon') } }
    ),
    MessageTemplate.updateOne(
      {
        key: 'ended_day0',
        body: 'Hi {{firstName}}, your {{plan}} membership at {{gymName}} ended on {{expiryDate}}. Reply here or visit the front desk to renew today!',
      },
      { $set: { body: getDefaultTemplateBody('ended_day0') } }
    ),
    MessageTemplate.updateOne(
      {
        key: 'followup_day3',
        body: 'Hi {{firstName}}, checking in from {{gymName}}! Your {{plan}} subscription ended {{expiredDays}} days ago. Let us know if you would like to renew or pick a new plan.',
      },
      { $set: { body: getDefaultTemplateBody('followup_day3') } }
    ),
    MessageTemplate.updateOne(
      {
        key: 'followup_day7',
        body: 'Hi {{firstName}}, we miss seeing you at {{gymName}}! It has been {{expiredDays}} days since your {{plan}} plan ended. Reply anytime to restart your fitness streak.',
      },
      { $set: { body: getDefaultTemplateBody('followup_day7') } }
    ),
    MessageTemplate.updateOne(
      {
        key: 'workout_assigned',
        body: 'Hi {{firstName}}, your trainer {{trainerName}} assigned a workout: {{workoutTitle}} ({{workoutDay}}) — {{workoutSets}}. Let us crush it today!',
      },
      { $set: { body: getDefaultTemplateBody('workout_assigned') } }
    ),
    MessageTemplate.updateOne(
      {
        key: 'attendance_checkin',
        body: 'Welcome to {{gymName}}, {{firstName}}! Checked in at {{checkInTime}} (ID {{memberId}}). Have an awesome workout session!',
      },
      { $set: { body: getDefaultTemplateBody('attendance_checkin') } }
    ),
    MessageTemplate.updateOne(
      {
        key: 'diet_reminder',
        body: { $in: [
          'Meal Reminder ({{scheduledTime}}) for {{firstName}}: Time for {{mealName}} — {{foodItems}}{{caloriesText}}. Please confirm in the {{gymName}} app after eating!',
          'Meal Reminder ({{scheduledTime}}) for {{firstName}}: Time for {{mealName}} — {{foodItems}}{{caloriesText}}.{{confirmText}}',
          'Meal Reminder ({{scheduledTime}}) for {{firstName}}: Time for {{mealName}} — {{foodItems}}{{caloriesText}}. Tap Confirm below after eating!',
        ] },
      },
      { $set: { body: getDefaultTemplateBody('diet_reminder'), description: 'Sends automatically at the scheduled meal time with confirm instructions.' } }
    ),
    MessageTemplate.updateOne(
      {
        key: 'diet_assigned',
        body: { $in: [
          'Hi {{firstName}}, your diet plan at {{gymName}} is ready: {{mealName}} at {{scheduledTime}} — {{foodItems}}{{caloriesText}}{{notesText}}',
          'Hi {{firstName}}, your diet plan at {{gymName}} is ready: {{mealName}} at {{scheduledTime}} — {{foodItems}}{{caloriesText}}{{notesText}}{{confirmText}}',
        ] },
      },
      { $set: { body: getDefaultTemplateBody('diet_assigned') } }
    ),
    MessageTemplate.updateOne(
      {
        key: 'diet_confirmed_trainer',
        body: 'Diet Confirmed ({{gymName}}): {{name}} (ID {{memberId}}) confirmed taking {{mealName}} ({{foodItems}}) at {{confirmedTime}} (scheduled {{scheduledTime}}).',
      },
      { $set: { body: getDefaultTemplateBody('diet_confirmed_trainer') } }
    ),
  ]);
}

export function normalizeWhatsAppPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits || digits.length < 8) return null;
  const defaultCode = String(process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || '91').replace(/\D/g, '') || '91';
  if (digits.length === 10) return `${defaultCode}${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `${defaultCode}${digits.slice(1)}`;
  return digits;
}

export function buildWhatsAppUrl(phone, message) {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) return '';
  return `https://wa.me/${normalized}?text=${encodeURIComponent(String(message || '').trim())}`;
}

export function getWhatsAppTransportMode() {
  if (isWhatsAppSessionConnected()) {
    return 'baileys';
  }
  if (process.env.WHATSAPP_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()) {
    return 'cloud_api';
  }
  if (process.env.WHATSAPP_WEBHOOK_URL?.trim()) {
    return 'webhook';
  }
  return 'wa_link';
}

export function getPublicServerOrigin() {
  const configured = (process.env.PUBLIC_APP_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const port = process.env.PORT || 5001;
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return `http://${net.address}:${port}`;
      }
    }
  }
  return `http://localhost:${port}`;
}

export function buildDietConfirmLink(dietId, clientId, dateKey) {
  if (!process.env.JWT_SECRET) return '';
  const confirmToken = jwt.sign(
    { action: 'wa_diet_confirm', dietId: String(dietId), clientId: String(clientId), date: dateKey },
    process.env.JWT_SECRET,
    { expiresIn: '24h' }
  );
  return `${getPublicServerOrigin()}/api/diets/wa-confirm?t=${encodeURIComponent(confirmToken)}`;
}

export function getClientWhatsAppRawPhone(client) {
  return String(client?.whatsappNumber || client?.phone || '').trim();
}

function fmtTemplateDate(value, fallback = 'N/A') {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function renderTemplateText(templateBody, vars = {}) {
  const source = String(templateBody || '').trim();
  if (!source) return '';
  return source.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, token) => {
    const val = vars[token];
    return val !== undefined && val !== null ? String(val) : '';
  });
}

export function buildTemplateVars(client, extra = {}) {
  const fullName = String(client?.name || 'Member').trim();
  const firstName = fullName.split(/\s+/)[0] || 'Member';
  const daysLeft = extra.daysLeft !== undefined ? extra.daysLeft : getDaysLeft(client?.expiryDate);
  const expiredDays = daysLeft !== null && daysLeft < 0 ? Math.abs(daysLeft) : 0;
  const daysLeftText = daysLeft === null
    ? 'soon'
    : daysLeft === 0
      ? 'today'
      : daysLeft > 0
        ? `in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`
        : `${expiredDays} day${expiredDays === 1 ? '' : 's'} ago`;

  const caloriesVal = extra.calories ? Number(extra.calories) : 0;
  const notesVal = String(extra.notes || '').trim();

  return {
    gymName: 'GYM',
    name: fullName,
    firstName,
    memberId: client?.memberId || '—',
    plan: client?.plan || 'Membership',
    startDate: fmtTemplateDate(client?.startDate, 'Today'),
    expiryDate: fmtTemplateDate(client?.expiryDate, 'Active'),
    daysLeft: daysLeft !== null && daysLeft !== undefined ? String(daysLeft) : '—',
    daysLeftText,
    expiredDays: String(expiredDays),
    trainerName: extra.trainerName || client?.trainerId?.name || 'your coach',
    mealName: extra.mealName || '',
    foodItems: extra.foodItems || '',
    scheduledTime: extra.scheduledTime || '',
    calories: caloriesVal ? String(caloriesVal) : '',
    caloriesText: caloriesVal ? ` (${caloriesVal} kcal)` : '',
    notes: notesVal,
    notesText: notesVal ? ` · Note: ${notesVal}` : '',
    workoutTitle: extra.workoutTitle || '',
    workoutDay: extra.workoutDay || '',
    workoutSets: extra.workoutSets || '',
    checkInTime: extra.checkInTime || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    confirmedTime: extra.confirmedTime || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    confirmUrl: '',
    confirmText: ' Tap Confirm below after eating!',
  };
}

export function buildFollowUpMessage(client, stage, daysLeft, customBody = '') {
  const body = customBody || getDefaultTemplateBody(stage) || 'Hi {{firstName}}, checking in from {{gymName}} regarding your {{plan}} membership.';
  return renderTemplateText(body, buildTemplateVars(client, { daysLeft }));
}

export function resolveDueStages(daysLeft) {
  if (daysLeft === null) return [];
  if (daysLeft >= 0 && daysLeft <= 3) return ['expiring_soon'];
  if (daysLeft < 0) {
    const expiredDays = Math.abs(daysLeft);
    const stages = ['ended_day0'];
    if (expiredDays >= 3) stages.push('followup_day3');
    if (expiredDays >= 7) stages.push('followup_day7');
    return stages;
  }
  return [];
}

export function getRecommendedStage(daysLeft) {
  if (daysLeft === null) return 'custom';
  if (daysLeft < 0) {
    const expiredDays = Math.abs(daysLeft);
    if (expiredDays >= 7) return 'followup_day7';
    if (expiredDays >= 3) return 'followup_day3';
    return 'ended_day0';
  }
  if (daysLeft <= 7) return 'expiring_soon';
  return 'custom';
}

export async function deliverWhatsAppMessage({ phone, message, buttonOptions = null }) {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) {
    return { channel: 'wa_link', status: 'failed', error: 'Client has no valid phone/WhatsApp number' };
  }

  const mode = getWhatsAppTransportMode();
  if (mode === 'baileys') {
    return sendViaWhatsAppSession(normalized, message, buttonOptions);
  }
  if (mode === 'cloud_api') {
    try {
      const url = `https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_NUMBER_ID.trim()}/messages`;
      const payload = buttonOptions?.id && buttonOptions?.label
        ? {
            messaging_product: 'whatsapp',
            to: normalized,
            type: 'interactive',
            interactive: {
              type: 'button',
              body: { text: message },
              action: {
                buttons: [
                  { type: 'reply', reply: { id: String(buttonOptions.id), title: String(buttonOptions.label).slice(0, 20) } },
                ],
              },
            },
          }
        : {
            messaging_product: 'whatsapp',
            to: normalized,
            type: 'text',
            text: { body: message },
          };
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_TOKEN.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return { channel: 'cloud_api', status: 'failed', error: `WhatsApp API error (${res.status}): ${errBody.slice(0, 160)}` };
      }
      return { channel: 'cloud_api', status: 'sent', sentAt: new Date() };
    } catch (err) {
      return { channel: 'cloud_api', status: 'failed', error: err.message || 'Cloud API request failed' };
    }
  }

  if (mode === 'webhook') {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (process.env.WHATSAPP_WEBHOOK_SECRET?.trim()) {
        headers.Authorization = `Bearer ${process.env.WHATSAPP_WEBHOOK_SECRET.trim()}`;
      }
      const res = await fetch(process.env.WHATSAPP_WEBHOOK_URL.trim(), {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone: normalized, message }),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return { channel: 'webhook', status: 'failed', error: `Webhook error (${res.status}): ${errBody.slice(0, 160)}` };
      }
      return { channel: 'webhook', status: 'sent', sentAt: new Date() };
    } catch (err) {
      return { channel: 'webhook', status: 'failed', error: err.message || 'Webhook request failed' };
    }
  }

  return { channel: 'wa_link', status: 'pending' };
}

/**
 * Triggers any automatic lifecycle WhatsApp message using its saved MessageTemplate.
 * Sends immediately when Baileys / Cloud API / Webhook is connected; otherwise queues as pending for auto-flush.
 */
export async function triggerAutoWhatsAppEvent({ client, stage, context = {}, dedupeKey }) {
  if (!client || client.whatsappOptIn === false) return null;
  const sysCfg = await getSystemConfig();
  if (sysCfg.features?.allowAutoWhatsapp === false) return null;

  const tpl = await MessageTemplate.findOne({ key: stage }).lean();
  if (tpl && tpl.enabled === false) return null;

  if (dedupeKey) {
    const existing = await WhatsAppFollowUp.findOne({ dedupeKey });
    if (existing && existing.status === 'sent') return existing;
    if (existing) {
      const rawPhone = getClientWhatsAppRawPhone(client);
      const normalizedPhone = normalizeWhatsAppPhone(rawPhone);
      const mode = getWhatsAppTransportMode();
      if (mode !== 'wa_link' && normalizedPhone) {
        const delivery = await deliverWhatsAppMessage({ phone: normalizedPhone, message: existing.message });
        existing.phone = normalizedPhone;
        existing.channel = delivery.channel;
        existing.status = delivery.status;
        existing.error = delivery.error;
        if (delivery.sentAt) existing.sentAt = delivery.sentAt;
        await existing.save();
      }
      return existing;
    }
  }

  let resolvedTrainerName = context.trainerName;
  if (!resolvedTrainerName && client.trainerId) {
    if (typeof client.trainerId === 'object' && client.trainerId.name) {
      resolvedTrainerName = client.trainerId.name;
    } else {
      const tr = await User.findById(client.trainerId).select('name').lean();
      if (tr?.name) resolvedTrainerName = tr.name;
    }
  }

  const vars = buildTemplateVars(client, { ...context, trainerName: resolvedTrainerName });
  const body = tpl?.body || getDefaultTemplateBody(stage);
  const message = renderTemplateText(body, vars);
  if (!message) return null;

  const rawPhone = getClientWhatsAppRawPhone(client);
  const normalizedPhone = normalizeWhatsAppPhone(rawPhone);
  const mode = getWhatsAppTransportMode();

  const delivery = normalizedPhone
    ? (mode === 'wa_link'
      ? { channel: 'wa_link', status: 'pending' }
      : await deliverWhatsAppMessage({ phone: normalizedPhone, message, buttonOptions: context.buttonOptions || null }))
    : { channel: 'wa_link', status: 'failed', error: 'Missing client phone/WhatsApp number' };

  return WhatsAppFollowUp.create({
    clientId: client._id,
    phone: normalizedPhone || undefined,
    stage: STAGE_LABELS[stage] ? stage : 'custom',
    stageLabel: tpl?.name || STAGE_LABELS[stage] || 'Auto Message',
    templateKey: tpl?.key || stage,
    message,
    channel: delivery.channel,
    status: delivery.status,
    error: delivery.error,
    dedupeKey,
    sentAt: delivery.sentAt,
  });
}

export async function flushPendingWhatsAppMessages() {
  const mode = getWhatsAppTransportMode();
  if (mode === 'wa_link') return 0;

  const pendingDocs = await WhatsAppFollowUp.find({ status: 'pending', phone: { $exists: true, $ne: '' } })
    .sort({ createdAt: 1 })
    .limit(40);

  let sentCount = 0;
  for (const doc of pendingDocs) {
    const delivery = await deliverWhatsAppMessage({ phone: doc.phone, message: doc.message });
    doc.channel = delivery.channel;
    doc.status = delivery.status;
    doc.error = delivery.error;
    if (delivery.sentAt) {
      doc.sentAt = delivery.sentAt;
      sentCount += 1;
    }
    await doc.save();
  }
  return sentCount;
}

/**
 * Syncs automated WhatsApp follow-ups for expiring/expired clients and flushes any pending auto-messages.
 */
export async function syncWhatsAppFollowUps() {
  await seedDefaultTemplates();
  const sysCfg = await getSystemConfig();
  if (sysCfg.features?.allowAutoWhatsapp === false) return;

  const [clients, owners, templates] = await Promise.all([
    User.find({ role: 'client' })
      .populate('trainerId', 'name')
      .select('name plan startDate expiryDate phone whatsappNumber whatsappOptIn trainerId memberId'),
    User.find({ role: 'owner' }).select('_id'),
    MessageTemplate.find({ isSystem: true }).lean(),
  ]);

  const templateMap = new Map(templates.map((t) => [t.key, t]));
  const activeExpiryClientIds = [];
  const mode = getWhatsAppTransportMode();

  for (const client of clients) {
    if (client.whatsappOptIn === false) continue;
    const daysLeft = getDaysLeft(client.expiryDate);
    const stages = resolveDueStages(daysLeft);
    if (!stages.length) continue;

    activeExpiryClientIds.push(client._id);
    const expiryTag = new Date(client.expiryDate).toISOString().slice(0, 10);
    const rawPhone = getClientWhatsAppRawPhone(client);
    const normalizedPhone = normalizeWhatsAppPhone(rawPhone);

    for (const stage of stages) {
      const tpl = templateMap.get(stage);
      if (tpl && tpl.enabled === false) continue;

      const dedupeKey = `wa:${stage}:${client._id}:${expiryTag}`;
      const existing = await WhatsAppFollowUp.findOne({ dedupeKey });
      if (existing && existing.status === 'sent') continue;

      if (existing) {
        if (mode !== 'wa_link' && normalizedPhone) {
          const delivery = await deliverWhatsAppMessage({ phone: normalizedPhone, message: existing.message });
          existing.phone = normalizedPhone;
          existing.channel = delivery.channel;
          existing.status = delivery.status;
          existing.error = delivery.error;
          if (delivery.sentAt) existing.sentAt = delivery.sentAt;
          await existing.save();

          if (delivery.status === 'sent' && daysLeft < 0) {
            await notifyStaffFollowUp({ owners, client, stage, rawPhone, delivery });
          }
        }
        continue;
      }

      const message = buildFollowUpMessage(client, stage, daysLeft, tpl?.body || '');
      const delivery = normalizedPhone
        ? (mode === 'wa_link'
          ? { channel: 'wa_link', status: 'pending' }
          : await deliverWhatsAppMessage({ phone: normalizedPhone, message }))
        : { channel: 'wa_link', status: 'failed', error: 'Missing client phone/WhatsApp number' };

      await WhatsAppFollowUp.create({
        clientId: client._id,
        phone: normalizedPhone || undefined,
        stage,
        stageLabel: tpl?.name || STAGE_LABELS[stage],
        templateKey: tpl?.key || stage,
        message,
        channel: delivery.channel,
        status: delivery.status,
        error: delivery.error,
        dedupeKey,
        sentAt: delivery.sentAt,
      });

      if (daysLeft < 0 && normalizedPhone) {
        await notifyStaffFollowUp({ owners, client, stage, rawPhone, delivery });
      }
    }
  }

  // Remove stale pending expiry follow-ups for clients who have renewed
  await WhatsAppFollowUp.deleteMany({
    status: 'pending',
    stage: { $in: ['expiring_soon', 'ended_day0', 'followup_day3', 'followup_day7'] },
    clientId: { $nin: activeExpiryClientIds },
  });

  // Also automatically send any pending welcome/subscription/diet/workout/checkin messages when connected
  await flushPendingWhatsAppMessages();
}

async function notifyStaffFollowUp({ owners, client, stage, rawPhone, delivery }) {
  const expiryTag = new Date(client.expiryDate).toISOString().slice(0, 10);
  const staffIds = owners.map((o) => ({ id: o._id, role: 'owner' }));
  if (!staffIds.length) return;
  const isSent = delivery.status === 'sent';
  const title = isSent
    ? `WhatsApp auto-sent: ${client.name}`
    : delivery.status === 'failed'
      ? `WhatsApp follow-up failed: ${client.name}`
      : `WhatsApp follow-up due: ${client.name}`;
  const statusText = isSent
    ? `WhatsApp "${STAGE_LABELS[stage]}" auto-sent to ${client.name} (${rawPhone}).`
    : delivery.status === 'failed'
      ? `Could not send WhatsApp "${STAGE_LABELS[stage]}" to ${client.name}: ${delivery.error || 'Unknown error'}`
      : `WhatsApp "${STAGE_LABELS[stage]}" queued for ${client.name} (${rawPhone}). Connect WhatsApp in Auto Messages for instant sending.`;

  await Notification.bulkWrite(
    staffIds.map((staff) => {
      const notifKey = `wa_staff:${stage}:${staff.id}:${client._id}:${expiryTag}`;
      return {
        updateOne: {
          filter: { dedupeKey: notifKey },
          update: {
            $set: {
              title,
              message: statusText,
              read: false,
              urgent: !isSent,
            },
            $setOnInsert: {
              recipientId: staff.id,
              recipientRole: staff.role,
              relatedClientId: client._id,
              type: 'whatsapp_followup',
              dedupeKey: notifKey,
            },
          },
          upsert: true,
        },
      };
    }),
    { ordered: false }
  );
}

/**
 * Sends a WhatsApp confirmation message directly to the assigned Trainer when a client confirms a meal.
 */
export async function sendTrainerDietConfirmWhatsApp({ diet, client, trainer, confirmedAt = new Date() }) {
  if (!diet || !client) return { sent: false, waUrl: '', message: '' };

  const tpl = await MessageTemplate.findOne({ key: 'diet_confirmed_trainer' }).lean();
  if (tpl && tpl.enabled === false) {
    return { sent: false, waUrl: '', message: '' };
  }

  const confirmedTime = confirmedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const vars = buildTemplateVars(client, {
    trainerName: trainer?.name || 'Trainer',
    mealName: diet.mealName,
    foodItems: diet.foodItems,
    scheduledTime: diet.scheduledTime,
    calories: diet.calories,
    notes: diet.notes,
    confirmedTime,
  });

  const body = tpl?.body || getDefaultTemplateBody('diet_confirmed_trainer');
  const message = renderTemplateText(body, vars);
  const rawTrainerPhone = getClientWhatsAppRawPhone(trainer);
  const normalizedTrainerPhone = normalizeWhatsAppPhone(rawTrainerPhone);
  const waUrl = normalizedTrainerPhone ? buildWhatsAppUrl(normalizedTrainerPhone, message) : '';
  const todayKey = getLocalDateKey(confirmedAt);
  const dedupeKey = `wa:diet_confirmed_trainer:${client._id}:${diet._id}:${todayKey}`;

  if (!normalizedTrainerPhone) {
    return { sent: false, waUrl: '', phone: '', message, error: 'Trainer has no WhatsApp/phone number' };
  }

  const mode = getWhatsAppTransportMode();
  const delivery = mode === 'wa_link'
    ? { channel: 'wa_link', status: 'pending' }
    : await deliverWhatsAppMessage({ phone: normalizedTrainerPhone, message });

  await WhatsAppFollowUp.findOneAndUpdate(
    { dedupeKey },
    {
      $set: {
        clientId: client._id,
        phone: normalizedTrainerPhone,
        stage: 'diet_confirmed_trainer',
        stageLabel: tpl?.name || STAGE_LABELS.diet_confirmed_trainer,
        templateKey: tpl?.key || 'diet_confirmed_trainer',
        message,
        channel: delivery.channel,
        status: delivery.status,
        error: delivery.error,
        sentAt: delivery.sentAt,
      },
    },
    { upsert: true, new: true }
  );

  return {
    sent: delivery.status === 'sent',
    waUrl,
    phone: normalizedTrainerPhone,
    message,
    error: delivery.error,
  };
}
