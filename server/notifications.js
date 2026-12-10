import User from './models/User.js';
import Notification from './models/Notification.js';
import DietPlan from './models/DietPlan.js';
import DietLog from './models/DietLog.js';
import { getSystemConfig } from './models/SystemConfig.js';
import { triggerAutoWhatsAppEvent } from './whatsapp.js';

export function getDaysLeft(expiryDate) {
  if (!expiryDate) return null;
  const exp = new Date(expiryDate);
  if (Number.isNaN(exp.getTime())) return null;
  const now = new Date();
  const todayUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const expiryUTC = Date.UTC(exp.getUTCFullYear(), exp.getUTCMonth(), exp.getUTCDate());
  return Math.round((expiryUTC - todayUTC) / 86400000);
}

export function getLocalDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLocalHHmm(d = new Date()) {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function getLocalWeekdayName(d = new Date()) {
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()];
}

export function doesDietApplyToday(plan, todayWeekday = getLocalWeekdayName()) {
  return !plan?.dayOfWeek || plan.dayOfWeek === 'Everyday' || plan.dayOfWeek === todayWeekday;
}

const EXPIRY_TYPES = ['expiry_7d', 'expiry_3d', 'expiry_1d', 'expired'];

function buildMilestone(daysLeft) {
  if (daysLeft < 0) {
    return {
      type: 'expired',
      urgent: true,
      clientTitle: 'Membership expired',
      clientMsg: `Your membership expired ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} ago. Contact the gym owner to renew.`,
      staffTitle: 'Client membership expired',
      staffDetail: (name, plan) => `${name} (${plan || 'Membership'}) expired ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} ago.`,
    };
  }
  if (daysLeft <= 1) {
    const label = daysLeft === 0 ? 'today' : 'in 1 day';
    return {
      type: 'expiry_1d',
      urgent: true,
      clientTitle: daysLeft === 0 ? 'Membership expires today' : 'Membership expires tomorrow',
      clientMsg: `Your membership expires ${label}. Renew now to avoid check-in interruption.`,
      staffTitle: `Membership expires ${label}`,
      staffDetail: (name, plan) => `${name}'s ${plan || 'gym'} membership expires ${label}.`,
    };
  }
  if (daysLeft <= 3) {
    return {
      type: 'expiry_3d',
      urgent: true,
      clientTitle: `Membership expires in ${daysLeft} days`,
      clientMsg: `Only ${daysLeft} days left on your membership. Please renew soon.`,
      staffTitle: `Membership expires in ${daysLeft} days`,
      staffDetail: (name, plan) => `${name}'s ${plan || 'gym'} membership expires in ${daysLeft} days.`,
    };
  }
  if (daysLeft <= 7) {
    return {
      type: 'expiry_7d',
      urgent: false,
      clientTitle: `Membership expires in ${daysLeft} days`,
      clientMsg: `Your membership expires in ${daysLeft} days. Plan your renewal early.`,
      staffTitle: `Membership expires in ${daysLeft} days`,
      staffDetail: (name, plan) => `${name}'s ${plan || 'gym'} membership expires in ${daysLeft} days.`,
    };
  }
  return null;
}

export async function syncExpiryNotifications() {
  const [members, owners] = await Promise.all([
    User.find({ role: { $in: ['client', 'trainer'] }, expiryDate: { $ne: null } }).select('name role plan expiryDate trainerId'),
    User.find({ role: 'owner' }).select('_id'),
  ]);

  const activeDedupeKeys = [];
  const ops = [];

  for (const member of members) {
    const daysLeft = getDaysLeft(member.expiryDate);
    if (daysLeft === null) continue;
    const milestone = buildMilestone(daysLeft);
    if (!milestone) continue;

    const expiryTag = new Date(member.expiryDate).toISOString().slice(0, 10);
    const isTrainer = member.role === 'trainer';

    const targets = [
      ...(!isTrainer ? [{
        recipientId: member._id,
        recipientRole: member.role,
        title: milestone.clientTitle,
        message: milestone.clientMsg,
      }] : []),
      ...owners.map((owner) => ({
        recipientId: owner._id,
        recipientRole: 'owner',
        title: isTrainer ? milestone.staffTitle.replace('Client ', 'Trainer ') : milestone.staffTitle,
        message: `${isTrainer ? '[Trainer] ' : ''}${milestone.staffDetail(member.name, member.plan)}`,
      })),
    ];

    for (const target of targets) {
      const dedupeKey = `${milestone.type}:${target.recipientId}:${member._id}:${expiryTag}`;
      activeDedupeKeys.push(dedupeKey);
      ops.push({
        updateOne: {
          filter: { dedupeKey },
          update: {
            $setOnInsert: {
              recipientId: target.recipientId,
              recipientRole: target.recipientRole,
              relatedClientId: member._id,
              type: milestone.type,
              dedupeKey,
              title: target.title,
              message: target.message,
              read: false,
              urgent: milestone.urgent,
            },
          },
          upsert: true,
        },
      });
    }
  }

  await Notification.deleteMany({
    type: { $in: EXPIRY_TYPES },
    ...(activeDedupeKeys.length ? { dedupeKey: { $nin: activeDedupeKeys } } : {}),
  });

  if (ops.length) {
    await Notification.bulkWrite(ops, { ordered: false });
  }
}

/**
 * Creates deduplicated diet_reminder notifications for clients whose scheduled meal time has arrived today
 * and who haven't yet confirmed taking the meal today.
 */
export async function syncDietReminders(clientIdFilter = null, overrideHHmm = null) {
  const sysCfg = await getSystemConfig();
  if (sysCfg.features?.allowDietReminders === false) return;
  const todayKey = getLocalDateKey();
  const todayWeekday = getLocalWeekdayName();
  const currentHHmm = /^([01]\d|2[0-3]):[0-5]\d$/.test(overrideHHmm || '')
    ? overrideHHmm
    : getLocalHHmm();

  const planQuery = { active: true, ...(clientIdFilter ? { clientId: clientIdFilter } : {}) };
  const [plans, confirmedToday] = await Promise.all([
    DietPlan.find(planQuery).select('clientId dayOfWeek mealName foodItems scheduledTime calories notes'),
    DietLog.find({ date: todayKey, ...(clientIdFilter ? { clientId: clientIdFilter } : {}) }).select('dietPlanId'),
  ]);

  const confirmedSet = new Set(confirmedToday.map((l) => String(l.dietPlanId)));
  const ops = [];
  const duePlans = [];

  for (const plan of plans) {
    if (!doesDietApplyToday(plan, todayWeekday)) continue;
    if (confirmedSet.has(String(plan._id))) continue;
    if (plan.scheduledTime > currentHHmm) continue;

    duePlans.push(plan);
    const dedupeKey = `diet_reminder:${plan.clientId}:${plan._id}:${todayKey}`;
    ops.push({
      updateOne: {
        filter: { dedupeKey },
        update: {
          $setOnInsert: {
            recipientId: plan.clientId,
            recipientRole: 'client',
            relatedClientId: plan.clientId,
            type: 'diet_reminder',
            dedupeKey,
            title: `Diet time (${plan.scheduledTime}): ${plan.mealName}`,
            message: `Take: ${plan.foodItems}${plan.calories ? ` (${plan.calories} kcal)` : ''}. Tap Confirm in Diet after eating.`,
            read: false,
            urgent: true,
          },
        },
        upsert: true,
      },
    });
  }

  if (ops.length) {
    await Notification.bulkWrite(ops, { ordered: false });
  }

  if (duePlans.length) {
    const clientIds = [...new Set(duePlans.map((p) => String(p.clientId)))];
    const clients = await User.find({ _id: { $in: clientIds }, role: 'client' })
      .populate('trainerId', 'name')
      .select('name memberId plan startDate expiryDate phone whatsappNumber whatsappOptIn trainerId');
    const clientMap = new Map(clients.map((c) => [String(c._id), c]));

    for (const plan of duePlans) {
      const client = clientMap.get(String(plan.clientId));
      if (!client) continue;
      await triggerAutoWhatsAppEvent({
        client,
        stage: 'diet_reminder',
        context: {
          mealName: plan.mealName,
          foodItems: plan.foodItems,
          scheduledTime: plan.scheduledTime,
          calories: plan.calories,
          notes: plan.notes,
          buttonOptions: {
            id: `confirm_diet:${plan._id}:${plan.clientId}:${todayKey}`,
            label: '✅ Confirm Meal',
            header: `GYM Diet · ${plan.mealName}`,
            footer: 'Tap Confirm below (or reply CONFIRM) to notify trainer',
          },
        },
        dedupeKey: `wa:diet_reminder:${plan.clientId}:${plan._id}:${todayKey}`,
      }).catch(() => {});
    }
  }
}
