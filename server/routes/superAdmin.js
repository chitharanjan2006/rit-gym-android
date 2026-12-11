import os from 'node:os';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { auth, requireSuperAdmin } from '../middleware.js';
import User from '../models/User.js';
import MembershipPlan from '../models/MembershipPlan.js';
import Attendance from '../models/Attendance.js';
import Workout from '../models/Workout.js';
import DietPlan from '../models/DietPlan.js';
import DietLog from '../models/DietLog.js';
import Notification from '../models/Notification.js';
import WhatsAppFollowUp from '../models/WhatsAppFollowUp.js';
import MessageTemplate from '../models/MessageTemplate.js';
import SystemConfig, { getOwnerSubscriptionState, getSystemConfig, invalidateSystemConfigCache, recordAuditLog } from '../models/SystemConfig.js';
import { getLocalDateKey, syncDietReminders, syncExpiryNotifications } from '../notifications.js';
import {
  flushPendingWhatsAppMessages,
  getWhatsAppTransportMode,
  syncWhatsAppFollowUps,
} from '../whatsapp.js';
import { getWhatsAppSessionState } from '../whatsappSession.js';

const router = express.Router();

const safeUser = (u) => ({
  _id: u._id,
  name: u.name,
  email: u.email,
  role: u.role,
  suspended: Boolean(u.suspended),
  phone: u.phone,
  whatsappNumber: u.whatsappNumber,
  whatsappOptIn: u.whatsappOptIn !== false,
  memberId: u.memberId,
  trainerCode: u.trainerCode,
  planId: u.planId,
  plan: u.plan,
  startDate: u.startDate,
  expiryDate: u.expiryDate,
  trainerId: u.trainerId,
  createdAt: u.createdAt,
});

async function genUniqueCode(field, min, max) {
  const span = max - min + 1;
  for (let i = 0; i < span * 2; i++) {
    const candidate = String(Math.floor(min + Math.random() * span));
    if (!(await User.exists({ [field]: candidate }))) return candidate;
  }
  return null;
}

// Special Super Admin Master Vault Unlock (requires Email + Password + Master Access Key)
router.post('/unlock', async (req, res) => {
  try {
    const email = String(req.body?.email || '').toLowerCase().trim();
    const password = String(req.body?.password || '');
    const accessKey = String(req.body?.accessKey || '').trim();
    const expectedKey = String(process.env.SUPERADMIN_KEY || 'GYM-MASTER-2026').trim();

    if (!email || !password || !accessKey) {
      return res.status(400).json({ message: 'Email, password, and Master Access Key are required' });
    }
    if (accessKey !== expectedKey) {
      return res.status(403).json({ message: 'Invalid Master Access Key' });
    }

    const u = await User.findOne({ email, role: 'superadmin' });
    if (!u || !(await bcrypt.compare(password, u.password))) {
      return res.status(401).json({ message: 'Invalid Super Admin credentials' });
    }

    const token = jwt.sign({ id: u._id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
    await recordAuditLog({ actor: u, action: 'vault_unlock', target: u.email, details: 'Unlocked Super Admin Command Center' });
    res.json({ token, user: safeUser(u) });
  } catch {
    res.status(500).json({ message: 'Vault unlock failed' });
  }
});

router.use(auth, requireSuperAdmin);

router.get('/overview', async (_, res) => {
  const todayKey = getLocalDateKey();
  const [
    allUsers,
    plansCount,
    workoutsCount,
    dietsCount,
    attendanceTotal,
    attendanceToday,
    waSent,
    waPending,
    waFailed,
    templatesCount,
    notifUnread,
    config,
  ] = await Promise.all([
    User.find().select('-password').populate('trainerId', 'name trainerCode').sort({ createdAt: -1 }).lean(),
    MembershipPlan.countDocuments(),
    Workout.countDocuments(),
    DietPlan.countDocuments(),
    Attendance.countDocuments(),
    Attendance.countDocuments({ date: todayKey }),
    WhatsAppFollowUp.countDocuments({ status: 'sent' }),
    WhatsAppFollowUp.countDocuments({ status: 'pending' }),
    WhatsAppFollowUp.countDocuments({ status: 'failed' }),
    MessageTemplate.countDocuments(),
    Notification.countDocuments({ read: false }),
    getSystemConfig(),
  ]);

  const roleCounts = {
    superadmin: allUsers.filter((u) => u.role === 'superadmin').length,
    owner: allUsers.filter((u) => u.role === 'owner').length,
    trainer: allUsers.filter((u) => u.role === 'trainer').length,
    client: allUsers.filter((u) => u.role === 'client').length,
    suspended: allUsers.filter((u) => Boolean(u.suspended)).length,
  };

  const mem = process.memoryUsage();
  res.json({
    roleCounts,
    stats: {
      totalUsers: allUsers.length,
      plansCount,
      workoutsCount,
      dietsCount,
      attendanceTotal,
      attendanceToday,
      waSent,
      waPending,
      waFailed,
      templatesCount,
      notifUnread,
    },
    runtime: {
      uptimeSeconds: Math.floor(process.uptime()),
      memoryRssMb: Math.round(mem.rss / 1048576),
      heapUsedMb: Math.round(mem.heapUsed / 1048576),
      nodeVersion: process.version,
      platform: `${os.platform()} ${os.release()}`,
      whatsappMode: getWhatsAppTransportMode(),
      whatsappSession: getWhatsAppSessionState(),
    },
    config,
    users: allUsers.map(safeUser),
  });
});

router.patch('/config', async (req, res) => {
  const { maintenanceMode, maintenanceMessage, bannerActive, bannerText, features } = req.body || {};
  const existing = await getSystemConfig();
  const nextUpdate = {};

  if (maintenanceMode !== undefined) nextUpdate.maintenanceMode = Boolean(maintenanceMode);
  if (maintenanceMessage !== undefined) nextUpdate.maintenanceMessage = String(maintenanceMessage).trim();
  if (bannerActive !== undefined) nextUpdate.bannerActive = Boolean(bannerActive);
  if (bannerText !== undefined) nextUpdate.bannerText = String(bannerText).trim();
  if (features && typeof features === 'object') {
    nextUpdate.features = {
      ...(existing.features || {}),
      ...(features.allowAttendanceCheckIn !== undefined ? { allowAttendanceCheckIn: Boolean(features.allowAttendanceCheckIn) } : {}),
      ...(features.allowGymHub !== undefined ? { allowGymHub: Boolean(features.allowGymHub) } : {}),
      ...(features.allowAutoWhatsapp !== undefined ? { allowAutoWhatsapp: Boolean(features.allowAutoWhatsapp) } : {}),
      ...(features.allowDietReminders !== undefined ? { allowDietReminders: Boolean(features.allowDietReminders) } : {}),
    };
  }

  const updated = await SystemConfig.findOneAndUpdate(
    { key: 'global' },
    { $set: nextUpdate },
    { new: true, upsert: true }
  ).lean();

  const actor = await User.findById(req.user.id).select('name').lean();
  await recordAuditLog({
    actor: { id: req.user.id, name: actor?.name || 'Super Admin' },
    action: 'update_config',
    target: 'SystemConfig',
    details: `Updated global flags (${Object.keys(nextUpdate).join(', ')})`,
  });

  invalidateSystemConfigCache();
  const refreshed = await getSystemConfig({ fresh: true });
  res.json(refreshed || updated);
});

router.patch('/owner-subscription', async (req, res) => {
  try {
    const {
      action = 'save_settings',
      amount,
      durationDays,
      freeClientLimit,
      planName,
      paymentInstructions,
      upiId,
      upiNumber,
      payeeName,
      autoApprove,
    } = req.body || {};

    const cfg = await getSystemConfig({ fresh: true });
    const current = getOwnerSubscriptionState(cfg);
    const nextSub = { ...current };
    delete nextSub.isExpired;

    if (amount !== undefined) {
      if (amount === null || String(amount).trim() === '') {
        nextSub.amount = null;
      } else {
        const parsedAmount = Number(amount);
        if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
          return res.status(400).json({ message: 'Subscription amount must be 0 or greater' });
        }
        nextSub.amount = parsedAmount;
      }
    }
    if (durationDays !== undefined) {
      const parsedDays = Number(durationDays);
      if (!Number.isFinite(parsedDays) || parsedDays < 1) {
        return res.status(400).json({ message: 'Duration must be at least 1 day' });
      }
      nextSub.durationDays = Math.floor(parsedDays);
    }
    if (freeClientLimit !== undefined) {
      const parsedLimit = Number(freeClientLimit);
      if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
        return res.status(400).json({ message: 'Free client limit must be at least 1' });
      }
      nextSub.freeClientLimit = Math.floor(parsedLimit);
    }
    if (planName !== undefined && String(planName).trim()) {
      nextSub.planName = String(planName).trim();
    }
    if (paymentInstructions !== undefined) {
      nextSub.paymentInstructions = String(paymentInstructions).trim();
    }
    if (upiId !== undefined) {
      nextSub.upiId = String(upiId).trim();
    }
    if (upiNumber !== undefined) {
      nextSub.upiNumber = String(upiNumber).trim();
    }
    if (payeeName !== undefined) {
      nextSub.payeeName = String(payeeName).trim();
    }
    if (autoApprove !== undefined) {
      nextSub.autoApprove = Boolean(autoApprove);
    }

    let logDetails = 'Updated owner subscription settings';
    if (action === 'activate') {
      const now = new Date();
      nextSub.active = true;
      nextSub.activatedAt = now;
      nextSub.expiresAt = new Date(now.getTime() + nextSub.durationDays * 86400000);
      nextSub.requestStatus = 'approved';
      logDetails = `Activated owner subscription (${nextSub.planName} · ${nextSub.durationDays} days${nextSub.requestedTransactionId ? ` · UTR ${nextSub.requestedTransactionId}` : ''})`;
    } else if (action === 'revoke') {
      nextSub.active = false;
      nextSub.expiresAt = null;
      nextSub.requestStatus = 'none';
      nextSub.requestedTransactionId = '';
      nextSub.requestedAmount = null;
      logDetails = `Revoked owner subscription back to ${nextSub.freeClientLimit}-client free limit`;
    } else if (action === 'reject') {
      nextSub.active = false;
      nextSub.requestStatus = 'rejected';
      logDetails = 'Marked owner subscription request as declined';
    }

    await SystemConfig.findOneAndUpdate(
      { key: 'global' },
      { $set: { ownerSubscription: nextSub } },
      { new: true, upsert: true }
    );

    const actor = await User.findById(req.user.id).select('name').lean();
    await recordAuditLog({
      actor: { id: req.user.id, name: actor?.name || 'Super Admin' },
      action: 'owner_subscription',
      target: nextSub.planName,
      details: logDetails,
    });

    invalidateSystemConfigCache();
    const refreshed = await getSystemConfig({ fresh: true });
    res.json({
      ok: true,
      config: refreshed,
      ownerSubscription: getOwnerSubscriptionState(refreshed),
    });
  } catch {
    res.status(500).json({ message: 'Failed to update owner subscription settings' });
  }
});

router.post('/users', async (req, res) => {
  try {
    const { name, email, password, role = 'owner', phone, whatsappNumber, plan, expiryDate } = req.body || {};
    if (!['superadmin', 'owner', 'trainer', 'client'].includes(role)) {
      return res.status(400).json({ message: 'Invalid role' });
    }
    if (!name?.trim() || !email?.trim() || !password || String(password).length < 6) {
      return res.status(400).json({ message: 'Name, email, and password (min 6 chars) required' });
    }

    const memberId = role === 'client' ? await genUniqueCode('memberId', 100, 999) : undefined;
    const trainerCode = role === 'trainer' ? await genUniqueCode('trainerCode', 1000, 9999) : undefined;

    const u = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password: await bcrypt.hash(password, 12),
      role,
      phone: phone?.trim(),
      whatsappNumber: whatsappNumber?.trim(),
      memberId,
      trainerCode,
      plan: plan?.trim() || undefined,
      expiryDate: expiryDate ? new Date(expiryDate) : undefined,
    });

    const actor = await User.findById(req.user.id).select('name').lean();
    await recordAuditLog({
      actor: { id: req.user.id, name: actor?.name || 'Super Admin' },
      action: 'create_user',
      target: u.email,
      details: `Created ${role} account (${u.name})`,
    });

    res.status(201).json({ user: safeUser(u) });
  } catch (e) {
    res.status(400).json({ message: e.code === 11000 ? 'Email already exists' : 'Could not create user' });
  }
});

router.patch('/users/:id/control', async (req, res) => {
  const target = await User.findById(req.params.id);
  if (!target) return res.status(404).json({ message: 'User not found' });

  const { role, suspended, newPassword, name, phone, whatsappNumber } = req.body || {};
  if (String(target._id) === String(req.user.id) && (suspended === true || (role && role !== 'superadmin'))) {
    return res.status(400).json({ message: 'Cannot suspend or demote your own active Super Admin session' });
  }

  const changes = [];
  if (role && ['superadmin', 'owner', 'trainer', 'client'].includes(role) && role !== target.role) {
    target.role = role;
    if (role === 'client' && !target.memberId) target.memberId = await genUniqueCode('memberId', 100, 999);
    if (role === 'trainer' && !target.trainerCode) target.trainerCode = await genUniqueCode('trainerCode', 1000, 9999);
    changes.push(`role -> ${role}`);
  }
  if (suspended !== undefined) {
    target.suspended = Boolean(suspended);
    changes.push(target.suspended ? 'suspended' : 'activated');
  }
  if (newPassword !== undefined && String(newPassword).trim()) {
    if (String(newPassword).trim().length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }
    target.password = await bcrypt.hash(String(newPassword).trim(), 12);
    changes.push('password reset');
  }
  if (name?.trim()) target.name = name.trim();
  if (phone !== undefined) target.phone = String(phone).trim();
  if (whatsappNumber !== undefined) target.whatsappNumber = String(whatsappNumber).trim();

  await target.save();

  const actor = await User.findById(req.user.id).select('name').lean();
  await recordAuditLog({
    actor: { id: req.user.id, name: actor?.name || 'Super Admin' },
    action: 'user_control',
    target: target.email,
    details: changes.length ? changes.join(', ') : 'Updated user details',
  });

  res.json({ user: safeUser(target) });
});

router.delete('/users/:id', async (req, res) => {
  if (String(req.params.id) === String(req.user.id)) {
    return res.status(400).json({ message: 'Cannot delete your own active Super Admin account' });
  }
  const target = await User.findById(req.params.id);
  if (!target) return res.status(404).json({ message: 'User not found' });

  await Promise.all([
    Attendance.deleteMany({ userId: target._id }),
    Workout.deleteMany({ clientId: target._id }),
    DietPlan.deleteMany({ clientId: target._id }),
    DietLog.deleteMany({ clientId: target._id }),
    Notification.deleteMany({ $or: [{ recipientId: target._id }, { relatedClientId: target._id }] }),
    WhatsAppFollowUp.deleteMany({ clientId: target._id }),
    target.deleteOne(),
  ]);

  const actor = await User.findById(req.user.id).select('name').lean();
  await recordAuditLog({
    actor: { id: req.user.id, name: actor?.name || 'Super Admin' },
    action: 'delete_user',
    target: target.email,
    details: `Deleted ${target.role} account (${target.name})`,
  });

  res.json({ ok: true });
});

// Disabled by policy: Super Admin cannot log into Owner, Trainer, or Client accounts
router.post('/impersonate/:id', async (_, res) => {
  return res.status(403).json({
    message: 'Direct login into user accounts by Super Admin is disabled.',
  });
});

router.post('/broadcast', async (req, res) => {
  const { audience = 'all', title, message, urgent = false } = req.body || {};
  if (!title?.trim() || !message?.trim()) {
    return res.status(400).json({ message: 'Broadcast title and message are required' });
  }
  const roleFilter = audience === 'owners'
    ? { role: 'owner' }
    : audience === 'trainers'
      ? { role: 'trainer' }
      : audience === 'clients'
        ? { role: 'client' }
        : { role: { $in: ['owner', 'trainer', 'client'] } };

  const recipients = await User.find(roleFilter).select('_id role').lean();
  if (!recipients.length) {
    return res.status(400).json({ message: 'No recipients found for selected audience' });
  }

  await Notification.insertMany(
    recipients.map((r) => ({
      recipientId: r._id,
      recipientRole: r.role,
      senderId: req.user.id,
      type: 'owner_message',
      title: `[System] ${title.trim()}`,
      message: message.trim(),
      urgent: Boolean(urgent),
      read: false,
    }))
  );

  const actor = await User.findById(req.user.id).select('name').lean();
  await recordAuditLog({
    actor: { id: req.user.id, name: actor?.name || 'Super Admin' },
    action: 'broadcast',
    target: audience,
    details: `Sent "${title.trim()}" to ${recipients.length} users`,
  });

  res.status(201).json({ count: recipients.length });
});

router.post('/actions', async (req, res) => {
  const { action } = req.body || {};
  const actor = await User.findById(req.user.id).select('name').lean();

  if (action === 'sync_all') {
    await Promise.all([syncExpiryNotifications(), syncWhatsAppFollowUps(), syncDietReminders()]);
    const sent = await flushPendingWhatsAppMessages();
    await recordAuditLog({
      actor: { id: req.user.id, name: actor?.name || 'Super Admin' },
      action: 'sync_all',
      target: 'Automation Engine',
      details: `Forced full sync & flushed ${sent} pending WhatsApp messages`,
    });
    return res.json({ ok: true, message: `Synced alerts & reminders (flushed ${sent} pending WhatsApp messages)` });
  }

  if (action === 'export_snapshot') {
    const [config, plans, templates, users, attendanceCount, workoutsCount, dietsCount] = await Promise.all([
      getSystemConfig(),
      MembershipPlan.find().lean(),
      MessageTemplate.find().lean(),
      User.find().select('-password').lean(),
      Attendance.countDocuments(),
      Workout.countDocuments(),
      DietPlan.countDocuments(),
    ]);
    await recordAuditLog({
      actor: { id: req.user.id, name: actor?.name || 'Super Admin' },
      action: 'export_snapshot',
      target: 'Full System JSON',
      details: `Exported ${users.length} users, ${plans.length} plans, ${templates.length} templates`,
    });
    return res.json({
      snapshot: {
        exportedAt: new Date().toISOString(),
        counts: { users: users.length, plans: plans.length, templates: templates.length, attendance: attendanceCount, workouts: workoutsCount, diets: dietsCount },
        config,
        plans,
        templates,
        users: users.map(safeUser),
      },
    });
  }

  return res.status(400).json({ message: 'Unknown Super Admin action' });
});

export default router;
