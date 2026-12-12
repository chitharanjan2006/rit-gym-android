import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from './models/User.js';
import MembershipPlan from './models/MembershipPlan.js';
import Attendance from './models/Attendance.js';
import Workout from './models/Workout.js';
import DietPlan from './models/DietPlan.js';
import DietLog from './models/DietLog.js';
import Notification from './models/Notification.js';
import WhatsAppFollowUp from './models/WhatsAppFollowUp.js';
import MessageTemplate from './models/MessageTemplate.js';
import { auth, allow } from './middleware.js';
import { doesDietApplyToday, getDaysLeft, getLocalDateKey, getLocalHHmm, syncDietReminders, syncExpiryNotifications } from './notifications.js';
import {
  STAGE_LABELS,
  buildFollowUpMessage,
  buildTemplateVars,
  buildWhatsAppUrl,
  deliverWhatsAppMessage,
  flushPendingWhatsAppMessages,
  getClientWhatsAppRawPhone,
  getDefaultTemplateBody,
  getRecommendedStage,
  getWhatsAppTransportMode,
  normalizeWhatsAppPhone,
  renderTemplateText,
  seedDefaultTemplates,
  sendTrainerDietConfirmWhatsApp,
  syncWhatsAppFollowUps,
  triggerAutoWhatsAppEvent,
} from './whatsapp.js';
import {
  disconnectWhatsAppSession,
  getWhatsAppSessionState,
  initWhatsAppIfPaired,
  isWhatsAppSessionConnected,
  sendViaWhatsAppSession,
  setIncomingWhatsAppHandler,
  shutdownWhatsAppSession,
  startWhatsAppSession,
} from './whatsappSession.js';
import {
  isRecoveryMailerConfigured,
  isValidEmailAddress,
  maskEmailAddress,
  sendRecoveryCodeEmail,
} from './mailer.js';
import premiumRouter from './routes/premium.js';
import misReportsRouter from './routes/misReports.js';
import superAdminRouter from './routes/superAdmin.js';
import storeRouter from './routes/store.js';
import SystemConfig, { getOwnerSubscriptionState, getStorePaymentState, getSystemConfig, invalidateSystemConfigCache } from './models/SystemConfig.js';

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: false }));

// Lightweight gzip compression for JSON API responses over live networks
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  const accept = String(req.headers['accept-encoding'] || '');
  if (!accept.includes('gzip')) return next();

  const origJson = res.json.bind(res);
  res.json = (body) => {
    if (res.headersSent) return res;
    const raw = JSON.stringify(body);
    if (raw.length < 1024) return origJson(body);
    const compressed = gzipSync(raw);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    return res.send(compressed);
  };
  next();
});

const DEFAULT_PLANS = [
  { name: 'Monthly', durationDays: 30, durationLabel: '1 month', price: 1500, description: 'Flexible monthly gym access' },
  { name: 'Quarterly', durationDays: 90, durationLabel: '3 months', price: 4000, description: 'Build consistent training habits' },
  { name: 'Half-Yearly', durationDays: 180, durationLabel: '6 months', price: 7500, description: 'Dedicated 6-month transformation' },
  { name: 'Yearly', durationDays: 365, durationLabel: '12 months', price: 14000, description: 'Full-year strength commitment' },
];

const safe = (u) => ({
  _id: u._id,
  name: u.name,
  email: u.email,
  recoveryEmail: u.recoveryEmail || '',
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
  age: u.age,
  weight: u.weight,
  goalWeight: u.goalWeight,
  specialty: u.specialty,
  experience: u.experience,
  createdAt: u.createdAt,
});

const toNum = (v) => (v === '' || v === null || v === undefined ? undefined : Number(v));

const generateUniqueCode = async (field, min, max) => {
  const span = max - min + 1;
  for (let i = 0; i < span * 2; i++) {
    const candidate = String(Math.floor(min + Math.random() * span));
    if (!(await User.exists({ [field]: candidate }))) return candidate;
  }
  for (let n = min; n <= max; n++) {
    const candidate = String(n);
    if (!(await User.exists({ [field]: candidate }))) return candidate;
  }
  return null;
};

let syncInFlight = null;
let lastSyncAt = 0;
const SYNC_TTL_MS = 30_000;

const invalidateSyncCache = () => {
  lastSyncAt = 0;
};

const syncExpiryAndWhatsApp = async (force = false) => {
  const now = Date.now();
  if (!force && now - lastSyncAt < SYNC_TTL_MS) return;
  if (syncInFlight) return syncInFlight;
  syncInFlight = Promise.all([syncExpiryNotifications(), syncWhatsAppFollowUps()])
    .then(() => {
      lastSyncAt = Date.now();
    })
    .finally(() => {
      syncInFlight = null;
    });
  return syncInFlight;
};

const addDays = (dateInput, days) => {
  const d = dateInput ? new Date(dateInput) : new Date();
  d.setUTCDate(d.getUTCDate() + Number(days));
  return d;
};

const resolveSubscriptionFields = async ({ plan, planId, startDate, expiryDate }) => {
  let resolvedPlan = plan;
  let resolvedPlanId = planId || undefined;
  let resolvedStart = startDate ? new Date(startDate) : undefined;
  let resolvedExpiry = expiryDate ? new Date(expiryDate) : undefined;

  if (planId) {
    const planDoc = await MembershipPlan.findById(planId);
    if (planDoc) {
      resolvedPlan = planDoc.name;
      resolvedStart = resolvedStart || new Date();
      if (!resolvedExpiry) resolvedExpiry = addDays(resolvedStart, planDoc.durationDays);
    }
  } else if (plan && !resolvedExpiry) {
    const planDoc = await MembershipPlan.findOne({ name: plan });
    if (planDoc) {
      resolvedPlanId = planDoc._id;
      resolvedStart = resolvedStart || new Date();
      resolvedExpiry = addDays(resolvedStart, planDoc.durationDays);
    }
  }

  return { resolvedPlan, resolvedPlanId, resolvedStart, resolvedExpiry };
};

const formatBlockedExpiryMessage = (user) => {
  const expiryLabel = user?.expiryDate
    ? new Date(user.expiryDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : null;
  const roleLabel = user?.role === 'trainer' ? 'Trainer' : 'Client';
  return `${roleLabel} ${user?.name || ''} subscription has ended${expiryLabel ? ` on ${expiryLabel}` : ''}. Attendance is blocked until renewed.`.trim();
};

const DIST_DIR = path.resolve(process.cwd(), 'dist');

function walkDistFiles(dir, baseDir = dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkDistFiles(full, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      const stat = fs.statSync(full);
      results.push({ path: rel, size: stat.size });
    }
  }
  return results;
}

function getNativeReleaseMeta() {
  const defaults = {
    nativeVersionCode: 4,
    nativeVersionName: '1.0.3',
    releaseNotes: 'Latest app improvements and fixes are ready.',
  };
  const versionFile = path.resolve(process.cwd(), 'app-version.json');
  if (!fs.existsSync(versionFile)) return defaults;
  try {
    const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
    return {
      nativeVersionCode: Number(parsed.nativeVersionCode) || defaults.nativeVersionCode,
      nativeVersionName: String(parsed.nativeVersionName || defaults.nativeVersionName).trim(),
      releaseNotes: String(parsed.releaseNotes || defaults.releaseNotes).trim(),
    };
  } catch {
    return defaults;
  }
}

function getOtaManifest() {
  const nativeMeta = getNativeReleaseMeta();
  const indexPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexPath)) {
    return {
      version: nativeMeta.nativeVersionName,
      buildId: '',
      builtAt: null,
      ...nativeMeta,
      apkUrl: '/download/apk',
      files: [],
    };
  }
  let buildId = '';
  let builtAt = null;
  const metaPath = path.join(DIST_DIR, 'ota-meta.json');
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      buildId = String(meta.buildId || '').trim();
      builtAt = meta.builtAt || null;
    } catch {
      // fallback to hash below
    }
  }
  if (!buildId) {
    buildId = crypto.createHash('sha256').update(fs.readFileSync(indexPath)).digest('hex').slice(0, 12);
  }
  const files = walkDistFiles(DIST_DIR).filter((f) => f.path !== 'ota-meta.json');
  return {
    version: nativeMeta.nativeVersionName,
    buildId,
    builtAt,
    ...nativeMeta,
    apkUrl: '/download/apk',
    files,
  };
}

app.get('/api/health', (_, res) => res.json({ ok: true, app: 'GYM Mobile API' }));
app.get('/api/app-version', (_, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const m = getOtaManifest();
  res.json({
    version: m.version,
    buildId: m.buildId,
    builtAt: m.builtAt,
    nativeVersionCode: m.nativeVersionCode,
    nativeVersionName: m.nativeVersionName,
    releaseNotes: m.releaseNotes,
    apkUrl: m.apkUrl,
  });
});
app.get('/api/ota/manifest', (_, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json(getOtaManifest());
});
app.get('/api/ota/file', (req, res) => {
  const rel = String(req.query.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!rel || rel.includes('..')) {
    return res.status(400).json({ message: 'Invalid file path' });
  }
  const fullPath = path.resolve(DIST_DIR, rel);
  if (!fullPath.startsWith(DIST_DIR + path.sep) || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    return res.status(404).json({ message: 'File not found' });
  }
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.sendFile(fullPath);
});
app.get('/api/system/public-config', async (_, res) => {
  const cfg = await getSystemConfig();
  res.json(toPublicConfig(cfg));
});

// Mobile-compatible file download relay (serves real HTTP attachment for phone browsers)
const EXPORT_RELAY = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [key, item] of EXPORT_RELAY.entries()) {
    if (item.expiresAt <= now) EXPORT_RELAY.delete(key);
  }
}, 60 * 1000);

app.post('/api/export/relay', auth, (req, res) => {
  const { filename, mimeType, base64 } = req.body || {};
  const safeName = String(filename || 'export.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
  const b64 = String(base64 || '').trim();
  if (!b64 || b64.length > 10 * 1024 * 1024) {
    return res.status(400).json({ message: 'Invalid or oversized export payload' });
  }
  const buffer = Buffer.from(b64, 'base64');
  const id = crypto.randomBytes(16).toString('hex');
  if (EXPORT_RELAY.size >= 40) {
    const oldestKey = EXPORT_RELAY.keys().next().value;
    if (oldestKey) EXPORT_RELAY.delete(oldestKey);
  }
  EXPORT_RELAY.set(id, {
    filename: safeName,
    mimeType: String(mimeType || 'application/octet-stream'),
    buffer,
    expiresAt: Date.now() + 2 * 60 * 1000,
  });
  res.json({ id, path: `/export/relay/${id}` });
});

app.get('/api/export/relay/:id', (req, res) => {
  const item = EXPORT_RELAY.get(String(req.params.id || ''));
  if (!item || item.expiresAt <= Date.now()) {
    EXPORT_RELAY.delete(String(req.params.id || ''));
    return res.status(404).send('Export link expired. Please tap Export again.');
  }
  res.setHeader('Content-Type', item.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${item.filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(item.buffer);
});
app.use('/api/premium', premiumRouter);
app.use('/api/mis', misReportsRouter);
app.use('/api/superadmin', superAdminRouter);
app.use('/api/store', storeRouter);

app.get('/download/apk', (_, res) => {
  const candidates = [
    path.resolve(process.cwd(), 'downloads/GYM.apk'),
    path.resolve(process.cwd(), '../RIT-GYM.apk'),
    path.resolve(process.cwd(), 'android/app/build/outputs/apk/release/app-release.apk'),
    path.resolve(process.cwd(), 'android/app/build/outputs/apk/debug/app-debug.apk'),
  ];
  const apkPath = candidates.find((p) => fs.existsSync(p));
  if (!apkPath) return res.status(404).json({ message: 'APK not built yet' });
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.download(apkPath, 'GYM.apk');
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').toLowerCase().trim();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    const u = await User.findOne({ email }).populate('trainerId', 'name email phone specialty experience trainerCode');
    if (!u || !(await bcrypt.compare(password, u.password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    if (u.role === 'superadmin') {
      return res.status(403).json({ message: 'Super Admin accounts must sign in through the Master Vault only.' });
    }
    if (u.suspended) {
      return res.status(403).json({ message: 'Your account has been suspended by Super Admin.' });
    }
    const cfg = await getSystemConfig();
    if (cfg.maintenanceMode && u.role !== 'superadmin') {
      return res.status(503).json({ message: cfg.maintenanceMessage || 'System under maintenance by Super Admin.' });
    }
    const token = jwt.sign({ id: u._id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: safe(u) });
  } catch {
    res.status(500).json({ message: 'Login failed' });
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const identifier = String(req.body?.identifier || req.body?.email || '').toLowerCase().trim();
    if (!identifier) {
      return res.status(400).json({ message: 'Please enter your email or recovery email address' });
    }

    const mailerReady = isRecoveryMailerConfigured();
    const waReady = isWhatsAppSessionConnected();
    if (!mailerReady && !waReady) {
      return res.status(503).json({
        message: 'Recovery mail is not configured on the server yet (set GMAIL_USER & GMAIL_APP_PASSWORD or SMTP_* / RESEND_API_KEY in server env), and WhatsApp AutoMessages is not connected.',
      });
    }

    const u = await User.findOne({
      role: { $in: ['owner', 'trainer', 'client'] },
      $or: [{ email: identifier }, { recoveryEmail: identifier }],
    });

    if (!u) {
      return res.json({
        ok: true,
        message: 'If an account matches that email or recovery email, a 6-digit recovery code has been sent.',
      });
    }
    if (u.suspended) {
      return res.status(403).json({ message: 'Your account is suspended. Contact Super Admin.' });
    }

    const candidateEmail = (
      u.recoveryEmail ||
      (u.role === 'owner' ? process.env.RECOVERY_EMAIL : '') ||
      u.email ||
      ''
    ).toLowerCase().trim();

    const code = String(crypto.randomInt(100000, 1000000));
    u.resetCodeHash = crypto.createHash('sha256').update(code).digest('hex');
    u.resetCodeExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    u.resetAttempts = 0;
    await u.save();

    const channels = [];
    const targets = [];

    if (mailerReady && isValidEmailAddress(candidateEmail)) {
      const mailRes = await sendRecoveryCodeEmail({ to: candidateEmail, name: u.name, code, expiresMinutes: 15 });
      if (mailRes.sent) {
        channels.push('email');
        targets.push(maskEmailAddress(candidateEmail));
      }
    }

    const rawPhone = getClientWhatsAppRawPhone(u);
    const normalizedPhone = normalizeWhatsAppPhone(rawPhone);
    if (waReady && normalizedPhone) {
      const waMsg = `🔐 *GYM Password Reset Code:* *${code}*\n\nHi ${u.name}, enter this code in the app to reset your password. Valid for 15 minutes.`;
      const waRes = await sendViaWhatsAppSession(normalizedPhone, waMsg);
      if (waRes.status === 'sent') {
        channels.push('whatsapp');
        targets.push(`WhatsApp +***${normalizedPhone.slice(-4)}`);
      }
    }

    if (!channels.length) {
      u.resetCodeHash = undefined;
      u.resetCodeExpiresAt = undefined;
      u.resetAttempts = 0;
      await u.save();
      if (candidateEmail.endsWith('.local')) {
        return res.status(400).json({
          message: 'This account uses a .local email with no Recovery Email saved yet. Add a real Recovery Email in My Profile or connect WhatsApp AutoMessages.',
        });
      }
      return res.status(503).json({
        message: 'Could not deliver the recovery code. Check your Recovery Email or server mail configuration.',
      });
    }

    res.json({
      ok: true,
      channels,
      maskedTarget: targets.join(' & '),
      message: `6-digit recovery code sent to ${targets.join(' and ')} (valid for 15 minutes).`,
    });
  } catch {
    res.status(500).json({ message: 'Could not start password recovery' });
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const identifier = String(req.body?.identifier || req.body?.email || '').toLowerCase().trim();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (!identifier || !code || !newPassword) {
      return res.status(400).json({ message: 'Email, 6-digit recovery code, and new password are required' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }

    const u = await User.findOne({
      role: { $in: ['owner', 'trainer', 'client'] },
      $or: [{ email: identifier }, { recoveryEmail: identifier }],
    });
    if (!u || !u.resetCodeHash || !u.resetCodeExpiresAt) {
      return res.status(400).json({ message: 'Invalid or expired recovery code. Request a new code.' });
    }
    if (u.resetCodeExpiresAt.getTime() < Date.now()) {
      u.resetCodeHash = undefined;
      u.resetCodeExpiresAt = undefined;
      u.resetAttempts = 0;
      await u.save();
      return res.status(400).json({ message: 'Recovery code has expired. Please request a new code.' });
    }
    if ((u.resetAttempts || 0) >= 5) {
      return res.status(429).json({ message: 'Too many invalid attempts. Please request a new recovery code.' });
    }

    const submittedHash = crypto.createHash('sha256').update(code).digest('hex');
    const matches =
      submittedHash.length === u.resetCodeHash.length &&
      crypto.timingSafeEqual(Buffer.from(submittedHash), Buffer.from(u.resetCodeHash));

    if (!matches) {
      u.resetAttempts = (u.resetAttempts || 0) + 1;
      await u.save();
      return res.status(400).json({ message: 'Incorrect recovery code. Check your email or WhatsApp and try again.' });
    }

    u.password = await bcrypt.hash(newPassword, 12);
    u.resetCodeHash = undefined;
    u.resetCodeExpiresAt = undefined;
    u.resetAttempts = 0;
    await u.save();

    res.json({ ok: true, message: 'Password updated successfully! You can sign in now.' });
  } catch {
    res.status(500).json({ message: 'Could not reset password' });
  }
});

app.get('/api/auth/me', auth, async (req, res) => {
  const u = await User.findById(req.user.id).populate('trainerId', 'name email phone specialty experience trainerCode');
  if (!u) return res.status(404).json({ message: 'Account not found' });
  if (u.suspended && u.role !== 'superadmin') {
    return res.status(403).json({ message: 'Your account has been suspended by Super Admin.' });
  }
  const cfg = await getSystemConfig();
  if (cfg.maintenanceMode && u.role !== 'superadmin') {
    return res.status(503).json({ message: cfg.maintenanceMessage || 'System under maintenance by Super Admin.' });
  }
  res.json({ user: safe(u) });
});

app.patch('/api/auth/me', auth, async (req, res) => {
  try {
    const u = await User.findById(req.user.id);
    if (!u) return res.status(404).json({ message: 'Account not found' });
    const { name, recoveryEmail, phone, whatsappNumber, whatsappOptIn, age, weight, goalWeight, specialty, experience } = req.body;
    if (name !== undefined && !String(name).trim()) {
      return res.status(400).json({ message: 'Name cannot be empty' });
    }
    if (name?.trim()) u.name = name.trim();
    if (recoveryEmail !== undefined) {
      const cleanedRecovery = String(recoveryEmail).toLowerCase().trim();
      if (cleanedRecovery && !isValidEmailAddress(cleanedRecovery)) {
        return res.status(400).json({ message: 'Please enter a valid recovery email address' });
      }
      u.recoveryEmail = cleanedRecovery || undefined;
    }
    if (phone !== undefined) u.phone = String(phone).trim();
    if (whatsappNumber !== undefined) u.whatsappNumber = String(whatsappNumber).trim();
    if (whatsappOptIn !== undefined) u.whatsappOptIn = Boolean(whatsappOptIn);
    if (age !== undefined) u.age = toNum(age);
    if (weight !== undefined) u.weight = toNum(weight);
    if (goalWeight !== undefined) u.goalWeight = toNum(goalWeight);
    if (u.role === 'trainer') {
      if (specialty !== undefined) u.specialty = String(specialty).trim();
      if (experience !== undefined) u.experience = String(experience).trim();
    }
    await u.save();
    const populated = await User.findById(u._id).populate('trainerId', 'name email phone specialty experience trainerCode');
    res.json({ user: safe(populated) });
  } catch {
    res.status(400).json({ message: 'Could not update profile' });
  }
});

// Membership Plans CRUD
app.get('/api/plans', auth, async (_, res) => {
  const plans = await MembershipPlan.find().sort({ durationDays: 1 }).lean();
  res.json(plans);
});

app.post('/api/plans', auth, allow('owner'), async (req, res) => {
  try {
    const { name, durationDays, durationLabel, price, description } = req.body;
    if (!name?.trim() || !Number(durationDays) || Number(durationDays) < 1) {
      return res.status(400).json({ message: 'Plan name and valid duration (days) are required' });
    }
    const plan = await MembershipPlan.create({
      name: name.trim(),
      durationDays: Number(durationDays),
      durationLabel: durationLabel?.trim() || `${Number(durationDays)} days`,
      price: Number(price) || 0,
      description: description?.trim() || '',
    });
    res.status(201).json(plan);
  } catch (e) {
    res.status(400).json({ message: e.code === 11000 ? 'Plan name already exists' : 'Could not create plan' });
  }
});

app.patch('/api/plans/:id', auth, allow('owner'), async (req, res) => {
  try {
    const plan = await MembershipPlan.findById(req.params.id);
    if (!plan) return res.status(404).json({ message: 'Plan not found' });
    const { name, durationDays, durationLabel, price, description, active } = req.body;
    if (name?.trim()) plan.name = name.trim();
    if (durationDays !== undefined) {
      if (Number(durationDays) < 1) return res.status(400).json({ message: 'Duration must be at least 1 day' });
      plan.durationDays = Number(durationDays);
    }
    if (durationLabel !== undefined) plan.durationLabel = String(durationLabel).trim();
    if (price !== undefined) plan.price = Number(price) || 0;
    if (description !== undefined) plan.description = String(description).trim();
    if (active !== undefined) plan.active = Boolean(active);
    await plan.save();
    res.json(plan);
  } catch (e) {
    res.status(400).json({ message: e.code === 11000 ? 'Plan name already exists' : 'Could not update plan' });
  }
});

app.delete('/api/plans/:id', auth, allow('owner'), async (req, res) => {
  const plan = await MembershipPlan.findByIdAndDelete(req.params.id);
  if (!plan) return res.status(404).json({ message: 'Plan not found' });
  res.json({ ok: true });
});

// Owner Summary & Single-Call Bootstrap
async function buildOwnerSummaryData(userId) {
  const todayKey = getLocalDateKey();
  const [clients, trainers, todayLogs, unreadNotifications] = await Promise.all([
    User.find({ role: 'client' }).select('expiryDate startDate createdAt').lean(),
    User.countDocuments({ role: 'trainer' }),
    Attendance.find({ date: todayKey }).select('role userId checkOut').lean(),
    Notification.countDocuments({ recipientId: userId, read: false }),
  ]);

  let activeMembers = 0;
  let expiredMembers = 0;
  let expiringSoon = 0;

  for (const c of clients) {
    const days = getDaysLeft(c.expiryDate);
    if (days !== null && days < 0) {
      expiredMembers++;
    } else {
      activeMembers++;
      if (days !== null && days <= 7) expiringSoon++;
    }
  }

  const clientAttendanceToday = new Set(todayLogs.filter((l) => l.role !== 'trainer').map((l) => String(l.userId))).size;
  const trainerAttendanceToday = new Set(todayLogs.filter((l) => l.role === 'trainer').map((l) => String(l.userId))).size;

  const now = new Date();
  const monthlyRegistrations = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const next = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    const count = clients.filter((c) => {
      const ref = c.startDate || c.createdAt;
      return ref && ref >= d && ref < next;
    }).length;
    monthlyRegistrations.push({
      month: d.toLocaleDateString('en-US', { month: 'short' }),
      count,
    });
  }

  return {
    clients: clients.length,
    trainers,
    activeMembers,
    expiredMembers,
    expiring: expiringSoon,
    attendanceToday: todayLogs.length,
    clientAttendanceToday,
    trainerAttendanceToday,
    unreadNotifications,
    monthlyRegistrations,
  };
}

function toPublicConfig(cfg) {
  const f = cfg?.features || {};
  return {
    maintenanceMode: Boolean(cfg?.maintenanceMode),
    maintenanceMessage: cfg?.maintenanceMessage || '',
    bannerActive: Boolean(cfg?.bannerActive),
    bannerText: cfg?.bannerText || '',
    features: {
      allowAttendanceCheckIn: f.allowAttendanceCheckIn !== false,
      allowGymHub: f.allowGymHub !== false,
      allowAutoWhatsapp: f.allowAutoWhatsapp !== false,
      allowDietReminders: f.allowDietReminders !== false,
    },
    ownerSubscription: getOwnerSubscriptionState(cfg),
    attendancePrivacyCustomPassword: Boolean(cfg?.attendancePrivacyHash),
  };
}

app.get('/api/owner/summary', auth, allow('owner'), async (req, res) => {
  syncExpiryAndWhatsApp().catch(() => {});
  res.json(await buildOwnerSummaryData(req.user.id));
});

app.get('/api/owner/subscription', auth, allow('owner'), async (_, res) => {
  const [cfg, clientCount] = await Promise.all([
    getSystemConfig({ fresh: true }),
    User.countDocuments({ role: 'client' }),
  ]);
  res.json({
    clientCount,
    ...getOwnerSubscriptionState(cfg),
  });
});

app.post('/api/owner/subscription/request', auth, allow('owner'), async (req, res) => {
  try {
    const note = String(req.body?.note || '').trim();
    const transactionId = String(req.body?.transactionId || '').trim();
    const [cfg, ownerUser, clientCount] = await Promise.all([
      getSystemConfig({ fresh: true }),
      User.findById(req.user.id).select('name email').lean(),
      User.countDocuments({ role: 'client' }),
    ]);

    const current = getOwnerSubscriptionState(cfg);
    const hasUpiConfigured = Boolean(current.upiId || current.upiNumber);
    if (hasUpiConfigured && transactionId.length < 4 && !current.autoApprove) {
      return res.status(400).json({ message: 'Please enter the UPI Transaction ID / UTR after completing payment.' });
    }

    const nextSub = { ...current };
    delete nextSub.isExpired;

    const now = new Date();
    nextSub.requestedAt = now;
    nextSub.requestedByName = ownerUser?.name || 'Owner';
    nextSub.requestedNote = note;
    nextSub.requestedTransactionId = transactionId;
    nextSub.requestedAmount = current.amount;

    if (current.autoApprove) {
      nextSub.active = true;
      nextSub.activatedAt = now;
      nextSub.expiresAt = new Date(now.getTime() + current.durationDays * 86400000);
      nextSub.requestStatus = 'approved';
    } else {
      nextSub.requestStatus = 'pending';
    }

    const updatedCfg = await SystemConfig.findOneAndUpdate(
      { key: 'global' },
      { $set: { ownerSubscription: nextSub } },
      { new: true, upsert: true }
    ).lean();
    invalidateSystemConfigCache();

    // Notify Super Admin accounts inside Notifications
    const superAdmins = await User.find({ role: 'superadmin' }).select('_id').lean();
    if (superAdmins.length) {
      const utrSuffix = transactionId ? ` · UTR: ${transactionId}` : '';
      const amtSuffix = current.amount !== null ? ` · ₹${current.amount}` : '';
      await Notification.insertMany(
        superAdmins.map((sa) => ({
          recipientId: sa._id,
          recipientRole: 'superadmin',
          senderId: req.user.id,
          type: 'owner_message',
          title: current.autoApprove
            ? `Owner Subscription Activated (${ownerUser?.name || 'Owner'})`
            : `Owner UPI Upgrade Request (${ownerUser?.name || 'Owner'})`,
          message: current.autoApprove
            ? `${ownerUser?.name || 'Owner'} activated ${current.planName} (${clientCount} clients${amtSuffix}${utrSuffix}).`
            : `${ownerUser?.name || 'Owner'} submitted ${current.planName}${amtSuffix}${utrSuffix}${note ? ` · Note: ${note}` : ''}. Verify & approve in Command Center.`,
          urgent: !current.autoApprove,
          read: false,
        }))
      ).catch(() => {});
    }

    const subState = getOwnerSubscriptionState(updatedCfg);
    res.json({
      ok: true,
      clientCount,
      subscription: subState,
      publicConfig: toPublicConfig(updatedCfg),
      message: current.autoApprove
        ? `${subState.planName} activated! Unlimited clients enabled.`
        : 'Subscription request sent to Super Admin for approval.',
    });
  } catch {
    res.status(500).json({ message: 'Could not submit subscription request' });
  }
});

app.get('/api/owner/bootstrap', auth, allow('owner'), async (req, res) => {
  syncExpiryAndWhatsApp().catch(() => {});
  const [cfg, currentUser, summary, userList, planList, notifItems, whatsappData] = await Promise.all([
    getSystemConfig(),
    User.findById(req.user.id).populate('trainerId', 'name email phone specialty experience trainerCode').lean(),
    buildOwnerSummaryData(req.user.id),
    User.find({ role: { $in: ['client', 'trainer'] } })
      .select('-password')
      .populate('trainerId', 'name email phone specialty experience trainerCode')
      .sort({ createdAt: -1 })
      .lean(),
    MembershipPlan.find().sort({ durationDays: 1, createdAt: 1 }).lean(),
    Notification.find(buildNotificationFilter(req.user))
      .populate('senderId', 'name role')
      .populate('relatedClientId', 'name memberId expiryDate')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    loadWhatsAppFollowUpData(req.user),
  ]);

  if (!currentUser) return res.status(404).json({ message: 'Account not found' });
  if (currentUser.suspended && currentUser.role !== 'superadmin') {
    return res.status(403).json({ message: 'Your account has been suspended by Super Admin.' });
  }
  if (cfg.maintenanceMode && currentUser.role !== 'superadmin') {
    return res.status(503).json({ message: cfg.maintenanceMessage || 'System under maintenance by Super Admin.' });
  }

  res.json({
    publicConfig: toPublicConfig(cfg),
    user: safe(currentUser),
    summary,
    users: userList.map(safe),
    plans: planList,
    attendance: [],
    notifications: notifItems,
    unreadCount: notifItems.filter((n) => !n.read).length,
    whatsappData,
  });
});

// Users (Owner & Trainer)
app.get('/api/users', auth, allow('owner', 'trainer'), async (req, res) => {
  const filter = req.user.role === 'trainer'
    ? { role: 'client', trainerId: req.user.id }
    : { role: { $in: ['client', 'trainer'] } };
  const users = await User.find(filter)
    .select('-password')
    .populate('trainerId', 'name email phone specialty experience trainerCode')
    .sort({ createdAt: -1 })
    .lean();
  res.json(users.map(safe));
});

app.post('/api/users', auth, allow('owner'), async (req, res) => {
  try {
    const {
      name, email, recoveryEmail, password, role, phone, whatsappNumber, whatsappOptIn, plan, planId,
      startDate, expiryDate, trainerId, age, weight, goalWeight, specialty, experience,
    } = req.body;

    if (!['trainer', 'client'].includes(role)) {
      return res.status(400).json({ message: 'Role must be trainer or client' });
    }
    if (!name?.trim() || !email?.trim() || !password || String(password).length < 6) {
      return res.status(400).json({ message: 'Name, email and password (min 6 characters) are required' });
    }
    const cleanedRecovery = String(recoveryEmail || '').toLowerCase().trim();
    if (cleanedRecovery && !isValidEmailAddress(cleanedRecovery)) {
      return res.status(400).json({ message: 'Please enter a valid recovery email address' });
    }

    let memberId;
    let trainerCode;
    const {
      resolvedPlan,
      resolvedPlanId,
      resolvedStart,
      resolvedExpiry,
    } = await resolveSubscriptionFields({ plan, planId, startDate, expiryDate });

    if (role === 'client') {
      const [cfg, clientCount] = await Promise.all([
        getSystemConfig({ fresh: true }),
        User.countDocuments({ role: 'client' }),
      ]);
      const subState = getOwnerSubscriptionState(cfg);
      if (!subState.active && clientCount >= subState.freeClientLimit) {
        return res.status(402).json({
          code: 'OWNER_SUBSCRIPTION_REQUIRED',
          clientCount,
          freeClientLimit: subState.freeClientLimit,
          message: `Free limit of ${subState.freeClientLimit} clients reached (${clientCount}/${subState.freeClientLimit}). Activate Owner Subscription to add more clients.`,
        });
      }

      memberId = await generateUniqueCode('memberId', 100, 999);
      if (!memberId) return res.status(500).json({ message: 'No available 3-digit Member IDs' });

      if (trainerId) {
        const trainerExists = await User.exists({ _id: trainerId, role: 'trainer' });
        if (!trainerExists) return res.status(400).json({ message: 'Selected trainer does not exist' });
      }
    } else {
      trainerCode = await generateUniqueCode('trainerCode', 1000, 9999);
      if (!trainerCode) return res.status(500).json({ message: 'No available 4-digit Trainer IDs' });
    }

    const u = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      recoveryEmail: cleanedRecovery || undefined,
      password: await bcrypt.hash(password, 12),
      role,
      phone: phone?.trim(),
      whatsappNumber: whatsappNumber?.trim(),
      whatsappOptIn: whatsappOptIn === undefined ? true : Boolean(whatsappOptIn),
      memberId,
      trainerCode,
      planId: resolvedPlanId,
      plan: resolvedPlan,
      startDate: resolvedStart,
      expiryDate: resolvedExpiry,
      trainerId: role === 'client' && trainerId ? trainerId : undefined,
      age: toNum(age),
      weight: toNum(weight),
      goalWeight: toNum(goalWeight),
      specialty: role === 'trainer' ? specialty?.trim() : undefined,
      experience: role === 'trainer' ? experience?.trim() : undefined,
    });

    invalidateSyncCache();
    await syncExpiryAndWhatsApp(true);
    const populated = await User.findById(u._id).populate('trainerId', 'name email phone specialty experience trainerCode');
    if (role === 'client') {
      await triggerAutoWhatsAppEvent({
        client: populated,
        stage: 'welcome_registered',
        context: { trainerName: populated.trainerId?.name },
        dedupeKey: `wa:welcome_registered:${populated._id}`,
      }).catch(() => {});
    }
    res.status(201).json({ user: safe(populated) });
  } catch (e) {
    res.status(400).json({ message: e.code === 11000 ? 'Email already exists' : 'Could not create account' });
  }
});

app.patch('/api/users/:id', auth, allow('owner', 'trainer'), async (req, res) => {
  try {
    const u = await User.findById(req.params.id);
    if (!u || u.role === 'owner') return res.status(404).json({ message: 'User not found' });
    if (req.user.role === 'trainer' && (u.role !== 'client' || String(u.trainerId) !== req.user.id)) {
      return res.status(403).json({ message: 'You can only update your assigned clients' });
    }

    const {
      name, recoveryEmail, phone, whatsappNumber, whatsappOptIn, plan, planId, startDate, expiryDate, trainerId,
      age, weight, goalWeight, specialty, experience,
    } = req.body;
    const prevPlan = u.plan || '';
    const prevExpiryTag = u.expiryDate ? new Date(u.expiryDate).toISOString().slice(0, 10) : '';

    if (name !== undefined && !String(name).trim()) {
      return res.status(400).json({ message: 'Name cannot be empty' });
    }
    if (name?.trim()) u.name = name.trim();
    if (recoveryEmail !== undefined) {
      const cleanedRecovery = String(recoveryEmail).toLowerCase().trim();
      if (cleanedRecovery && !isValidEmailAddress(cleanedRecovery)) {
        return res.status(400).json({ message: 'Please enter a valid recovery email address' });
      }
      u.recoveryEmail = cleanedRecovery || undefined;
    }
    if (phone !== undefined) u.phone = String(phone).trim();
    if (whatsappNumber !== undefined) u.whatsappNumber = String(whatsappNumber).trim();
    if (whatsappOptIn !== undefined) u.whatsappOptIn = Boolean(whatsappOptIn);
    if (age !== undefined) u.age = toNum(age);
    if (weight !== undefined) u.weight = toNum(weight);
    if (goalWeight !== undefined) u.goalWeight = toNum(goalWeight);

    if (req.user.role === 'owner') {
      if (planId !== undefined) u.planId = planId || undefined;
      if (plan !== undefined) u.plan = plan || undefined;
      if (startDate !== undefined) u.startDate = startDate ? new Date(startDate) : null;
      if (expiryDate !== undefined) u.expiryDate = expiryDate ? new Date(expiryDate) : null;
      if (u.role === 'client') {
        if (trainerId !== undefined) {
          if (trainerId) {
            const trainerExists = await User.exists({ _id: trainerId, role: 'trainer' });
            if (!trainerExists) return res.status(400).json({ message: 'Selected trainer does not exist' });
          }
          u.trainerId = trainerId || undefined;
        }
      }
      if (u.role === 'trainer') {
        if (specialty !== undefined) u.specialty = String(specialty).trim();
        if (experience !== undefined) u.experience = String(experience).trim();
      }
    }

    await u.save();
    invalidateSyncCache();
    await syncExpiryAndWhatsApp(true);
    const populated = await User.findById(u._id).populate('trainerId', 'name email phone specialty experience trainerCode');
    const newExpiryTag = u.expiryDate ? new Date(u.expiryDate).toISOString().slice(0, 10) : '';
    if (u.role === 'client' && ((u.plan || '') !== prevPlan || newExpiryTag !== prevExpiryTag)) {
      await triggerAutoWhatsAppEvent({
        client: populated,
        stage: 'subscription_updated',
        context: { trainerName: populated.trainerId?.name },
        dedupeKey: `wa:subscription_updated:${u._id}:${u.plan || 'plan'}:${newExpiryTag || 'none'}`,
      }).catch(() => {});
    }
    res.json({ user: safe(populated) });
  } catch {
    res.status(400).json({ message: 'Could not update user' });
  }
});

app.delete('/api/users/:id', auth, allow('owner'), async (req, res) => {
  try {
    const u = await User.findById(req.params.id);
    if (!u || u.role === 'owner') return res.status(404).json({ message: 'User not found' });
    if (u.role === 'trainer') {
      await Promise.all([
        User.updateMany({ trainerId: u._id }, { $unset: { trainerId: '' } }),
        Workout.deleteMany({ trainerId: u._id }),
        DietPlan.deleteMany({ trainerId: u._id }),
        DietLog.deleteMany({ trainerId: u._id }),
        Attendance.deleteMany({ userId: u._id }),
        Notification.deleteMany({ recipientId: u._id }),
      ]);
    } else {
      await Promise.all([
        Attendance.deleteMany({ userId: u._id }),
        Workout.deleteMany({ clientId: u._id }),
        DietPlan.deleteMany({ clientId: u._id }),
        DietLog.deleteMany({ clientId: u._id }),
        Notification.deleteMany({ $or: [{ recipientId: u._id }, { relatedClientId: u._id }] }),
        WhatsAppFollowUp.deleteMany({ clientId: u._id }),
      ]);
    }
    await u.deleteOne();
    invalidateSyncCache();
    await syncExpiryAndWhatsApp(true);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ message: 'Could not delete account' });
  }
});

// Attendance
app.get('/api/attendance', auth, async (req, res) => {
  let filter = {};
  if (req.user.role === 'client') {
    filter = { userId: req.user.id };
  } else if (req.user.role === 'trainer') {
    const scope = req.query.scope;
    if (scope === 'self') {
      filter = { userId: req.user.id };
    } else {
      const clientIds = await User.find({ role: 'client', trainerId: req.user.id }).distinct('_id');
      filter = { userId: { $in: [req.user.id, ...clientIds] } };
    }
  } else if (req.user.role === 'owner' || req.user.role === 'superadmin') {
    const attToken = String(req.headers['x-attendance-token'] || '');
    try {
      const decoded = jwt.verify(attToken, process.env.JWT_SECRET);
      if (decoded?.scope !== 'attendance_details' || String(decoded?.id) !== String(req.user.id)) {
        return res.status(403).json({ message: 'Attendance is encrypted. Enter password to unlock details.' });
      }
    } catch {
      return res.status(403).json({ message: 'Attendance is encrypted. Enter password to unlock details.' });
    }
  }
  const rows = await Attendance.find(filter)
    .sort({ checkIn: -1 })
    .limit(150)
    .populate('userId', 'name role memberId trainerCode')
    .lean();
  res.json(rows);
});

async function verifyAttendancePrivacySecret(reqUser, password) {
  const pwd = String(password || '');
  if (!pwd) return false;
  const cfg = await getSystemConfig({ fresh: true });
  if (cfg?.attendancePrivacyHash) {
    return bcrypt.compare(pwd, cfg.attendancePrivacyHash);
  }
  const actor = await User.findById(reqUser.id).select('password');
  if (!actor?.password) return false;
  return bcrypt.compare(pwd, actor.password);
}

app.post('/api/attendance/privacy/open', auth, allow('owner', 'superadmin'), async (req, res) => {
  try {
    const valid = await verifyAttendancePrivacySecret(req.user, req.body?.password);
    if (!valid) {
      return res.status(401).json({ message: 'Incorrect password. Attendance remains locked.' });
    }
    const mode = req.body?.mode === 'kiosk' ? 'kiosk' : 'details';
    const attendanceToken = jwt.sign(
      { id: req.user.id, role: req.user.role, scope: mode === 'kiosk' ? 'attendance_kiosk' : 'attendance_details' },
      process.env.JWT_SECRET,
      { expiresIn: '12h' }
    );
    if (mode === 'kiosk') {
      return res.json({ unlocked: true, mode, attendanceToken });
    }
    const rows = await Attendance.find({})
      .sort({ checkIn: -1 })
      .limit(180)
      .populate('userId', 'name role memberId trainerCode')
      .lean();
    res.json({ unlocked: true, mode, attendanceToken, attendance: rows });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Could not unlock attendance' });
  }
});

app.post('/api/attendance/privacy/close', auth, allow('owner', 'superadmin'), async (req, res) => {
  try {
    const valid = await verifyAttendancePrivacySecret(req.user, req.body?.password);
    if (!valid) {
      return res.status(401).json({ message: 'Incorrect password. Enter the correct password to close Attendance.' });
    }
    res.json({ unlocked: false, closed: true });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Could not lock attendance' });
  }
});

app.post('/api/attendance/privacy/set-password', auth, allow('owner', 'superadmin'), async (req, res) => {
  try {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '').trim();
    const valid = await verifyAttendancePrivacySecret(req.user, currentPassword);
    if (!valid) {
      return res.status(401).json({ message: 'Current password is incorrect' });
    }
    if (newPassword && newPassword.length < 4) {
      return res.status(400).json({ message: 'Attendance privacy password must be at least 4 characters (or leave empty to reset to account password)' });
    }
    const hash = newPassword ? await bcrypt.hash(newPassword, 12) : '';
    await SystemConfig.findOneAndUpdate(
      { key: 'global' },
      { $set: { attendancePrivacyHash: hash } },
      { upsert: true }
    );
    invalidateSystemConfigCache();
    res.json({
      ok: true,
      attendancePrivacyCustomPassword: Boolean(hash),
      message: hash ? 'Dedicated Attendance privacy password saved' : 'Reset to account password',
    });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Could not save attendance password' });
  }
});

const handleSelfCheckIn = async (req, res) => {
  const u = await User.findById(req.user.id);
  if (!u || !['client', 'trainer'].includes(u.role)) {
    return res.status(403).json({ message: 'Only clients and trainers can check in' });
  }

  if (u.role === 'client') {
    const code = String(req.body?.memberId ?? req.body?.code ?? '').trim();
    if (!/^\d{3}$/.test(code) || u.memberId !== code) {
      return res.status(400).json({ message: 'Entered 3-digit Member ID does not match your account' });
    }
    const daysLeft = getDaysLeft(u.expiryDate);
    if (daysLeft !== null && daysLeft < 0) {
      return res.status(403).json({ message: 'Your subscription has ended. Please subscribe to check in.' });
    }
  } else {
    const code = String(req.body?.trainerCode ?? req.body?.code ?? '').trim();
    if (!/^\d{4}$/.test(code) || u.trainerCode !== code) {
      return res.status(400).json({ message: 'Entered 4-digit Trainer ID does not match your account' });
    }
    const daysLeft = getDaysLeft(u.expiryDate);
    if (daysLeft !== null && daysLeft < 0) {
      return res.status(403).json({ message: formatBlockedExpiryMessage(u) });
    }
  }

  const sysCfg = await getSystemConfig();
  if (sysCfg.features?.allowAttendanceCheckIn === false && req.user.role !== 'superadmin') {
    return res.status(403).json({ message: 'Attendance check-ins are paused by Super Admin.' });
  }
  const open = await Attendance.findOne({ userId: u._id, checkOut: null });
  if (open) return res.status(409).json({ message: 'You are already checked in' });

  const record = await Attendance.create({
    userId: u._id,
    role: u.role,
    memberId: u.role === 'client' ? u.memberId : undefined,
    trainerCode: u.role === 'trainer' ? u.trainerCode : undefined,
    date: getLocalDateKey(),
    checkIn: new Date(),
  });
  if (u.role === 'client') {
    await triggerAutoWhatsAppEvent({
      client: u,
      stage: 'attendance_checkin',
      context: { checkInTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) },
      dedupeKey: `wa:attendance_checkin:${u._id}:${getLocalDateKey()}`,
    }).catch(() => {});
  }
  res.status(201).json({ message: 'Check-in successful', attendance: record });
};

const handleSelfCheckOut = async (req, res) => {
  const u = await User.findById(req.user.id);
  if (!u || !['client', 'trainer'].includes(u.role)) {
    return res.status(403).json({ message: 'Only clients and trainers can check out' });
  }

  if (u.role === 'client') {
    const code = String(req.body?.memberId ?? req.body?.code ?? '').trim();
    if (!/^\d{3}$/.test(code) || u.memberId !== code) {
      return res.status(400).json({ message: 'Entered 3-digit Member ID does not match your account' });
    }
  } else {
    const code = String(req.body?.trainerCode ?? req.body?.code ?? '').trim();
    if (!/^\d{4}$/.test(code) || u.trainerCode !== code) {
      return res.status(400).json({ message: 'Entered 4-digit Trainer ID does not match your account' });
    }
    const daysLeft = getDaysLeft(u.expiryDate);
    if (daysLeft !== null && daysLeft < 0) {
      return res.status(403).json({ message: formatBlockedExpiryMessage(u) });
    }
  }

  const open = await Attendance.findOne({ userId: u._id, checkOut: null }).sort({ checkIn: -1 });
  if (!open) return res.status(404).json({ message: 'No active check-in found. Please check in first.' });

  open.checkOut = new Date();
  await open.save();
  res.json({ message: 'Check-out successful', attendance: open });
};

app.post('/api/attendance/check-in', auth, allow('client', 'trainer'), handleSelfCheckIn);
app.post('/api/attendance/check-out', auth, allow('client', 'trainer'), handleSelfCheckOut);
app.post('/api/attendance/trainer/check-in', auth, allow('trainer'), handleSelfCheckIn);
app.post('/api/attendance/trainer/check-out', auth, allow('trainer'), handleSelfCheckOut);

app.post('/api/attendance/id', auth, allow('owner'), async (req, res) => {
  const { role, code: rawCode, action = 'auto' } = req.body || {};
  if (!['client', 'trainer'].includes(role)) {
    return res.status(400).json({ message: 'Role must be client or trainer' });
  }

  const code = String(rawCode ?? '').trim();
  const isTrainer = role === 'trainer';
  const expectedDigits = isTrainer ? 4 : 3;
  if (!new RegExp(`^\\d{${expectedDigits}}$`).test(code)) {
    return res.status(400).json({
      message: `Enter a valid ${expectedDigits}-digit ${isTrainer ? 'Trainer ID' : 'Member ID'}`,
    });
  }

  const query = isTrainer ? { role: 'trainer', trainerCode: code } : { role: 'client', memberId: code };
  const u = await User.findOne(query).select('-password');
  if (!u) {
    return res.status(404).json({
      message: `No ${isTrainer ? 'trainer' : 'client'} found with ID ${code}`,
    });
  }

  const daysLeft = getDaysLeft(u.expiryDate);
  if (daysLeft !== null && daysLeft < 0) {
    return res.status(403).json({
      blocked: true,
      message: formatBlockedExpiryMessage(u),
      user: safe(u),
    });
  }

  const open = await Attendance.findOne({ userId: u._id, checkOut: null }).sort({ checkIn: -1 });
  const resolvedAction = action === 'auto' ? (open ? 'check-out' : 'check-in') : action;

  if (resolvedAction === 'check-out') {
    if (!open) {
      return res.status(404).json({ message: `No active check-in found for ${u.name}` });
    }
    open.checkOut = new Date();
    await open.save();
    const populated = await Attendance.findById(open._id).populate('userId', 'name role memberId trainerCode');
    return res.json({
      action: 'check-out',
      message: `${u.name} checked out`,
      attendance: populated,
      user: safe(u),
    });
  }

  if (open) {
    return res.status(409).json({ message: `${u.name} is already checked in` });
  }

  const sysCfg = await getSystemConfig();
  if (sysCfg.features?.allowAttendanceCheckIn === false && req.user.role !== 'superadmin') {
    return res.status(403).json({ message: 'Attendance check-ins are paused by Super Admin.' });
  }

  const created = await Attendance.create({
    userId: u._id,
    role: u.role,
    memberId: u.role === 'client' ? u.memberId : undefined,
    trainerCode: u.role === 'trainer' ? u.trainerCode : undefined,
    date: getLocalDateKey(),
    checkIn: new Date(),
  });
  if (u.role === 'client') {
    await triggerAutoWhatsAppEvent({
      client: u,
      stage: 'attendance_checkin',
      context: { checkInTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) },
      dedupeKey: `wa:attendance_checkin:${u._id}:${getLocalDateKey()}`,
    }).catch(() => {});
  }
  const populated = await Attendance.findById(created._id).populate('userId', 'name role memberId trainerCode');
  res.status(201).json({
    action: 'check-in',
    message: `${u.name} checked in`,
    attendance: populated,
    user: safe(u),
  });
});

app.post('/api/attendance/mark', auth, allow('owner', 'trainer'), async (req, res) => {
  const { clientId, userId, action = 'check-in' } = req.body;
  const targetId = clientId || userId;
  const u = await User.findById(targetId);
  if (!u || u.role === 'owner') return res.status(404).json({ message: 'User not found' });
  if (req.user.role === 'trainer' && (u.role !== 'client' || String(u.trainerId) !== req.user.id)) {
    return res.status(403).json({ message: 'Client is not assigned to you' });
  }
  const daysLeft = getDaysLeft(u.expiryDate);
  if (daysLeft !== null && daysLeft < 0 && action !== 'check-out') {
    return res.status(403).json({
      blocked: true,
      message: formatBlockedExpiryMessage(u),
    });
  }
  if (action === 'check-out') {
    if (daysLeft !== null && daysLeft < 0 && u.role === 'trainer') {
      return res.status(403).json({
        blocked: true,
        message: formatBlockedExpiryMessage(u),
      });
    }
    const open = await Attendance.findOne({ userId: u._id, checkOut: null }).sort({ checkIn: -1 });
    if (!open) return res.status(404).json({ message: `No active check-in found for ${u.name}` });
    open.checkOut = new Date();
    await open.save();
    return res.json({ message: `${u.name} checked out`, attendance: open });
  }
  const sysCfg = await getSystemConfig();
  if (sysCfg.features?.allowAttendanceCheckIn === false && req.user.role !== 'superadmin') {
    return res.status(403).json({ message: 'Attendance check-ins are paused by Super Admin.' });
  }
  const open = await Attendance.findOne({ userId: u._id, checkOut: null });
  if (open) return res.status(409).json({ message: `${u.name} is already checked in` });

  const a = await Attendance.create({
    userId: u._id,
    role: u.role,
    memberId: u.role === 'client' ? u.memberId : undefined,
    trainerCode: u.role === 'trainer' ? u.trainerCode : undefined,
    date: getLocalDateKey(),
    checkIn: new Date(),
  });
  if (u.role === 'client') {
    await triggerAutoWhatsAppEvent({
      client: u,
      stage: 'attendance_checkin',
      context: { checkInTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) },
      dedupeKey: `wa:attendance_checkin:${u._id}:${getLocalDateKey()}`,
    }).catch(() => {});
  }
  res.status(201).json({ message: `${u.name} checked in`, attendance: a });
});

// Workouts & Progress
app.get('/api/workouts', auth, async (req, res) => {
  const filter = req.user.role === 'client'
    ? { clientId: req.user.id }
    : req.user.role === 'trainer'
      ? { trainerId: req.user.id }
      : {};
  const list = await Workout.find(filter)
    .populate('clientId', 'name memberId')
    .populate('trainerId', 'name specialty trainerCode')
    .sort({ createdAt: -1 });
  res.json(list);
});

app.post('/api/workouts', auth, allow('trainer', 'owner'), async (req, res) => {
  const { clientId, title, day, sets, details, progress, progressNote, status } = req.body;
  if (!title?.trim()) return res.status(400).json({ message: 'Workout title is required' });
  const clientFilter = req.user.role === 'trainer'
    ? { _id: clientId, role: 'client', trainerId: req.user.id }
    : { _id: clientId, role: 'client' };
  const client = await User.findOne(clientFilter);
  if (!client) return res.status(404).json({ message: 'Assigned client not found' });
  const trainerId = req.user.role === 'trainer' ? req.user.id : (client.trainerId || req.user.id);
  const w = await Workout.create({
    clientId,
    trainerId,
    title: title.trim(),
    day: day || 'Monday',
    sets: sets?.trim() || '3 sets × 12 reps',
    details: details?.trim() || '',
    progress: Number(progress) || 0,
    progressNote: progressNote?.trim() || '',
    status: status || 'Planned',
  });
  const populated = await Workout.findById(w._id)
    .populate('clientId', 'name memberId')
    .populate('trainerId', 'name specialty trainerCode');
  await triggerAutoWhatsAppEvent({
    client,
    stage: 'workout_assigned',
    context: {
      trainerName: populated.trainerId?.name,
      workoutTitle: w.title,
      workoutDay: w.day,
      workoutSets: w.sets,
    },
    dedupeKey: `wa:workout_assigned:${w._id}`,
  }).catch(() => {});
  res.status(201).json(populated);
});

app.patch('/api/workouts/:id', auth, allow('trainer', 'owner'), async (req, res) => {
  const w = await Workout.findById(req.params.id);
  if (!w) return res.status(404).json({ message: 'Workout plan not found' });
  if (req.user.role === 'trainer' && String(w.trainerId) !== req.user.id) {
    return res.status(403).json({ message: 'You can only update your own workout plans' });
  }
  const { title, day, sets, details, progress, progressNote, status } = req.body;
  if (title?.trim()) w.title = title.trim();
  if (day !== undefined) w.day = day;
  if (sets !== undefined) w.sets = sets;
  if (details !== undefined) w.details = details;
  if (progress !== undefined) w.progress = Math.max(0, Math.min(100, Number(progress) || 0));
  if (progressNote !== undefined) w.progressNote = progressNote;
  if (status && ['Planned', 'In Progress', 'Completed'].includes(status)) w.status = status;
  await w.save();
  const populated = await Workout.findById(w._id)
    .populate('clientId', 'name memberId')
    .populate('trainerId', 'name specialty trainerCode');
  res.json(populated);
});

app.delete('/api/workouts/:id', auth, allow('trainer', 'owner'), async (req, res) => {
  const w = await Workout.findById(req.params.id);
  if (!w) return res.status(404).json({ message: 'Workout plan not found' });
  if (req.user.role === 'trainer' && String(w.trainerId) !== req.user.id) {
    return res.status(403).json({ message: 'You can only delete your own workout plans' });
  }
  await w.deleteOne();
  res.json({ ok: true });
});

// Diet Plans & Meal Timer Confirmations
const VALID_DIET_DAYS = ['Everyday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const normalizeDietDay = (val) => {
  const s = String(val || 'Everyday').trim();
  const matched = VALID_DIET_DAYS.find((d) => d.toLowerCase() === s.toLowerCase());
  return matched || 'Everyday';
};

const enrichDietsWithTodayLogs = async (plans) => {
  const todayKey = getLocalDateKey();
  const planIds = plans.map((p) => p._id);
  const logs = planIds.length
    ? await DietLog.find({ dietPlanId: { $in: planIds }, date: todayKey }).select('dietPlanId confirmedAt')
    : [];
  const logMap = new Map(logs.map((l) => [String(l.dietPlanId), l]));
  return plans.map((p) => {
    const obj = p.toObject ? p.toObject() : p;
    const todayLog = logMap.get(String(obj._id));
    return {
      ...obj,
      dayOfWeek: normalizeDietDay(obj.dayOfWeek),
      appliesToday: doesDietApplyToday(obj),
      confirmedToday: Boolean(todayLog),
      confirmedAt: todayLog?.confirmedAt || null,
    };
  });
};

app.get('/api/diets', auth, async (req, res) => {
  const filter = req.user.role === 'client'
    ? { clientId: req.user.id }
    : req.user.role === 'trainer'
      ? { trainerId: req.user.id }
      : {};
  const logFilter = req.user.role === 'client'
    ? { clientId: req.user.id }
    : req.user.role === 'trainer'
      ? { trainerId: req.user.id }
      : {};

  if (req.user.role === 'client') {
    await syncDietReminders(req.user.id);
  }

  const [plans, logs] = await Promise.all([
    DietPlan.find(filter)
      .populate('clientId', 'name memberId')
      .populate('trainerId', 'name trainerCode')
      .sort({ scheduledTime: 1 }),
    DietLog.find(logFilter)
      .populate('clientId', 'name memberId')
      .populate('trainerId', 'name trainerCode')
      .sort({ confirmedAt: -1 })
      .limit(100),
  ]);

  res.json({ diets: await enrichDietsWithTodayLogs(plans), logs });
});

app.post('/api/diets/bulk', auth, allow('trainer', 'owner'), async (req, res) => {
  const { clientId, days = ['Everyday'], meals = [] } = req.body || {};
  if (!clientId) return res.status(400).json({ message: 'Please select a client' });
  if (!Array.isArray(meals) || !meals.length) {
    return res.status(400).json({ message: 'Add at least one meal to the timetable' });
  }
  const clientFilter = req.user.role === 'trainer'
    ? { _id: clientId, role: 'client', trainerId: req.user.id }
    : { _id: clientId, role: 'client' };
  const client = await User.findOne(clientFilter);
  if (!client) return res.status(404).json({ message: 'Assigned client not found' });

  const requestedDays = Array.isArray(days) && days.length ? days.map(normalizeDietDay) : ['Everyday'];
  const targetDays = requestedDays.includes('Everyday')
    ? ['Everyday']
    : [...new Set(requestedDays)];

  const sanitizedMeals = [];
  for (const m of meals) {
    const mealName = String(m?.mealName || '').trim();
    const foodItems = String(m?.foodItems || '').trim();
    const scheduledTime = String(m?.scheduledTime || '').trim();
    if (!mealName || !foodItems) {
      return res.status(400).json({ message: 'Each meal row requires a meal name and food items' });
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(scheduledTime)) {
      return res.status(400).json({ message: `Meal "${mealName}" time must be HH:mm 24-hour format` });
    }
    sanitizedMeals.push({
      mealName,
      foodItems,
      scheduledTime,
      calories: toNum(m?.calories),
      notes: String(m?.notes || '').trim(),
    });
  }

  const trainerId = req.user.role === 'trainer' ? req.user.id : (client.trainerId || req.user.id);
  const docsToInsert = [];
  for (const dayOfWeek of targetDays) {
    for (const m of sanitizedMeals) {
      docsToInsert.push({
        clientId,
        trainerId,
        dayOfWeek,
        ...m,
      });
    }
  }

  const inserted = await DietPlan.insertMany(docsToInsert);
  await syncDietReminders(client._id);
  const populated = await DietPlan.find({ _id: { $in: inserted.map((d) => d._id) } })
    .populate('clientId', 'name memberId')
    .populate('trainerId', 'name trainerCode')
    .sort({ scheduledTime: 1 });

  res.status(201).json({
    createdCount: populated.length,
    diets: await enrichDietsWithTodayLogs(populated),
  });
});

app.post('/api/diets', auth, allow('trainer', 'owner'), async (req, res) => {
  const { clientId, mealName, foodItems, scheduledTime, calories, notes, dayOfWeek = 'Everyday' } = req.body;
  if (!clientId || !mealName?.trim() || !foodItems?.trim()) {
    return res.status(400).json({ message: 'Client, meal name, and food items are required' });
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(scheduledTime || ''))) {
    return res.status(400).json({ message: 'Scheduled time must be in HH:mm 24-hour format' });
  }
  const clientFilter = req.user.role === 'trainer'
    ? { _id: clientId, role: 'client', trainerId: req.user.id }
    : { _id: clientId, role: 'client' };
  const client = await User.findOne(clientFilter);
  if (!client) return res.status(404).json({ message: 'Assigned client not found' });

  const trainerId = req.user.role === 'trainer' ? req.user.id : (client.trainerId || req.user.id);
  const diet = await DietPlan.create({
    clientId,
    trainerId,
    dayOfWeek: normalizeDietDay(dayOfWeek),
    mealName: mealName.trim(),
    foodItems: foodItems.trim(),
    scheduledTime: String(scheduledTime),
    calories: toNum(calories),
    notes: notes?.trim() || '',
  });
  await syncDietReminders(client._id);
  const populated = await DietPlan.findById(diet._id)
    .populate('clientId', 'name memberId')
    .populate('trainerId', 'name trainerCode');
  if (doesDietApplyToday(diet) && diet.scheduledTime > getLocalHHmm()) {
    await triggerAutoWhatsAppEvent({
      client,
      stage: 'diet_assigned',
      context: {
        trainerName: populated.trainerId?.name,
        mealName: diet.mealName,
        foodItems: diet.foodItems,
        scheduledTime: diet.scheduledTime,
        calories: diet.calories,
        notes: diet.notes,
      },
      dedupeKey: `wa:diet_assigned:${diet._id}:${Date.now()}`,
    }).catch(() => {});
  }
  res.status(201).json(populated);
});

app.patch('/api/diets/:id', auth, allow('trainer', 'owner'), async (req, res) => {
  const diet = await DietPlan.findById(req.params.id);
  if (!diet) return res.status(404).json({ message: 'Diet plan not found' });
  if (req.user.role === 'trainer' && String(diet.trainerId) !== req.user.id) {
    return res.status(403).json({ message: 'You can only update your own diet plans' });
  }
  const { mealName, foodItems, scheduledTime, calories, notes, active, dayOfWeek } = req.body;
  const resetTodayReminder =
    (scheduledTime !== undefined && String(scheduledTime) !== diet.scheduledTime) ||
    (dayOfWeek !== undefined && normalizeDietDay(dayOfWeek) !== diet.dayOfWeek) ||
    (mealName?.trim() && mealName.trim() !== diet.mealName) ||
    (foodItems?.trim() && foodItems.trim() !== diet.foodItems) ||
    (active === true && diet.active === false);

  if (mealName?.trim()) diet.mealName = mealName.trim();
  if (foodItems?.trim()) diet.foodItems = foodItems.trim();
  if (dayOfWeek !== undefined) diet.dayOfWeek = normalizeDietDay(dayOfWeek);
  if (scheduledTime !== undefined) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(scheduledTime))) {
      return res.status(400).json({ message: 'Scheduled time must be HH:mm' });
    }
    diet.scheduledTime = String(scheduledTime);
  }
  if (calories !== undefined) diet.calories = toNum(calories);
  if (notes !== undefined) diet.notes = String(notes).trim();
  if (active !== undefined) diet.active = Boolean(active);
  await diet.save();

  const todayKey = getLocalDateKey();
  if (resetTodayReminder) {
    await Promise.all([
      DietLog.deleteMany({ dietPlanId: diet._id, date: todayKey }),
      Notification.deleteMany({ dedupeKey: `diet_reminder:${diet.clientId}:${diet._id}:${todayKey}` }),
      WhatsAppFollowUp.deleteMany({ dedupeKey: `wa:diet_reminder:${diet.clientId}:${diet._id}:${todayKey}` }),
    ]);
  }

  await syncDietReminders(diet.clientId);
  const populated = await DietPlan.findById(diet._id)
    .populate('clientId', 'name memberId')
    .populate('trainerId', 'name trainerCode');
  if (diet.active !== false && doesDietApplyToday(diet) && diet.scheduledTime > getLocalHHmm()) {
    const dietClient = await User.findById(diet.clientId)
      .populate('trainerId', 'name')
      .select('name memberId plan startDate expiryDate phone whatsappNumber whatsappOptIn trainerId');
    if (dietClient) {
      await triggerAutoWhatsAppEvent({
        client: dietClient,
        stage: 'diet_assigned',
        context: {
          trainerName: populated.trainerId?.name,
          mealName: diet.mealName,
          foodItems: diet.foodItems,
          scheduledTime: diet.scheduledTime,
          calories: diet.calories,
          notes: diet.notes,
        },
        dedupeKey: `wa:diet_assigned:${diet._id}:${diet.updatedAt?.getTime?.() || Date.now()}`,
      }).catch(() => {});
    }
  }
  res.json(populated);
});

app.delete('/api/diets/:id', auth, allow('trainer', 'owner'), async (req, res) => {
  const diet = await DietPlan.findById(req.params.id);
  if (!diet) return res.status(404).json({ message: 'Diet plan not found' });
  if (req.user.role === 'trainer' && String(diet.trainerId) !== req.user.id) {
    return res.status(403).json({ message: 'You can only delete your own diet plans' });
  }
  await Promise.all([
    DietLog.deleteMany({ dietPlanId: diet._id }),
    Notification.deleteMany({ type: 'diet_reminder', dedupeKey: { $regex: `^diet_reminder:${diet.clientId}:${diet._id}:` } }),
    diet.deleteOne(),
  ]);
  res.json({ ok: true });
});

app.post('/api/diets/sync-reminders', auth, async (req, res) => {
  const clientFilter = req.user.role === 'client' ? req.user.id : null;
  await syncDietReminders(clientFilter, req.body?.currentHHmm);
  const items = await Notification.find({ recipientId: req.user.id })
    .populate('senderId', 'name role')
    .populate('relatedClientId', 'name memberId expiryDate')
    .sort({ createdAt: -1 })
    .limit(100);
  res.json({ notifications: items, unreadCount: items.filter((n) => !n.read).length });
});

const escapeHtml = (s) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const renderDietConfirmHtml = ({ title, subtitle, meal = null, token = '', done = false, trainerWaUrl = '', trainerName = '', autoSent = false, error = '' }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · GYM</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;padding:18px;background:#111113;color:#f5f5f7;font-family:system-ui,-apple-system,sans-serif}
  .card{width:100%;max-width:420px;background:#1d1e24;border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:22px;box-shadow:0 16px 40px rgba(0,0,0,.45)}
  .badge{display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;background:rgba(240,68,82,.18);color:#ff6b78;margin-bottom:10px}
  .badge.ok{background:rgba(34,197,94,.18);color:#4ade80}
  h1{margin:0 0 6px;font-size:21px} p{margin:0 0 14px;color:#c9cad1;font-size:14px;line-height:1.5}
  .box{background:#121318;border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:13px;margin:14px 0}
  .box b{display:block;font-size:15px;margin-bottom:4px} .box small{color:#a9abb6;font-size:13px}
  .btn{display:block;width:100%;border:0;border-radius:11px;padding:13px 16px;font-size:15px;font-weight:700;cursor:pointer;text-align:center;text-decoration:none;box-sizing:border-box}
  .btn-confirm{background:linear-gradient(135deg,#c91f35,#f04452);color:#fff}
  .btn-wa{background:#25d366;color:#0b1a10;margin-top:10px}
</style></head><body><div class="card">
  <span class="badge ${done ? 'ok' : ''}">${error ? 'ERROR' : done ? 'CONFIRMED' : 'GYM DIET REMINDER'}</span>
  <h1>${escapeHtml(title)}</h1>
  <p>${escapeHtml(error || subtitle)}</p>
  ${meal ? `<div class="box"><b>${escapeHtml(meal.mealName)} (${escapeHtml(meal.scheduledTime)})</b><small>${escapeHtml(meal.foodItems)}</small></div>` : ''}
  ${!done && !error && token ? `<form method="POST" action="/api/diets/wa-confirm"><input type="hidden" name="t" value="${escapeHtml(token)}"><button class="btn btn-confirm" type="submit">Confirm Meal Taken (Notify Trainer)</button></form>` : ''}
  ${done && !autoSent && trainerWaUrl ? `<a class="btn btn-wa" href="${escapeHtml(trainerWaUrl)}">Send Confirmation to ${escapeHtml(trainerName || 'Trainer')} on WhatsApp</a>` : ''}
</div></body></html>`;

async function completeDietMealConfirmation({ diet, client, dateKey = getLocalDateKey() }) {
  const existing = await DietLog.findOne({ dietPlanId: diet._id, date: dateKey });
  if (existing) {
    return { alreadyConfirmed: true, log: existing };
  }

  const confirmedAt = new Date();
  const log = await DietLog.create({
    dietPlanId: diet._id,
    clientId: diet.clientId,
    trainerId: diet.trainerId,
    date: dateKey,
    mealName: diet.mealName,
    foodItems: diet.foodItems,
    scheduledTime: diet.scheduledTime,
    confirmedAt,
  });

  const reminderKey = `diet_reminder:${diet.clientId}:${diet._id}:${dateKey}`;
  await Notification.updateOne({ dedupeKey: reminderKey }, { $set: { read: true } });

  const trainerRecipientId = diet.trainerId || client?.trainerId;
  let trainer = null;
  let waResult = { sent: false, waUrl: '' };

  if (trainerRecipientId) {
    const timeLabel = confirmedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    await Notification.create({
      recipientId: trainerRecipientId,
      recipientRole: 'trainer',
      senderId: client._id,
      relatedClientId: client._id,
      type: 'diet_confirmed',
      dedupeKey: `diet_confirmed:${trainerRecipientId}:${diet._id}:${dateKey}`,
      title: `Diet confirmed: ${diet.mealName}`,
      message: `${client?.name || 'Client'} (ID ${client?.memberId || '—'}) confirmed taking ${diet.mealName} (${diet.foodItems}) at ${timeLabel} (scheduled ${diet.scheduledTime}).`,
      read: false,
      urgent: false,
    });

    trainer = await User.findById(trainerRecipientId).select('name phone whatsappNumber trainerCode');
    if (trainer) {
      waResult = await sendTrainerDietConfirmWhatsApp({ diet, client, trainer, confirmedAt }).catch(() => ({ sent: false, waUrl: '' }));
    }
  }

  return {
    alreadyConfirmed: false,
    log,
    trainerName: trainer?.name || 'Trainer',
    trainerWhatsappSent: Boolean(waResult.sent),
    trainerWhatsappUrl: waResult.waUrl || '',
  };
}

app.get('/api/diets/wa-confirm', async (req, res) => {
  try {
    const token = String(req.query.t || '');
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (payload?.action !== 'wa_diet_confirm') throw new Error('Invalid confirmation link');

    const [diet, client] = await Promise.all([
      DietPlan.findOne({ _id: payload.dietId, clientId: payload.clientId }),
      User.findById(payload.clientId).select('name memberId trainerId phone whatsappNumber'),
    ]);
    if (!diet || !client) {
      return res.status(404).send(renderDietConfirmHtml({ title: 'Meal Not Found', error: 'This diet meal is no longer available.' }));
    }
    const existing = await DietLog.findOne({ dietPlanId: diet._id, date: payload.date || getLocalDateKey() });
    if (existing) {
      return res.send(renderDietConfirmHtml({
        title: 'Already Confirmed',
        subtitle: `You already confirmed ${diet.mealName} today. Your trainer has been notified.`,
        meal: diet,
        done: true,
        autoSent: true,
      }));
    }
    res.send(renderDietConfirmHtml({
      title: `Confirm ${diet.mealName}?`,
      subtitle: `Tap the button below to confirm your meal and notify your trainer on WhatsApp.`,
      meal: diet,
      token,
    }));
  } catch {
    res.status(400).send(renderDietConfirmHtml({ title: 'Link Expired', error: 'This meal confirmation link is invalid or expired. Please confirm inside the GYM app.' }));
  }
});

app.post('/api/diets/wa-confirm', async (req, res) => {
  try {
    const token = String(req.body?.t || req.query.t || '');
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (payload?.action !== 'wa_diet_confirm') throw new Error('Invalid confirmation link');

    const [diet, client] = await Promise.all([
      DietPlan.findOne({ _id: payload.dietId, clientId: payload.clientId }),
      User.findById(payload.clientId).select('name memberId trainerId phone whatsappNumber'),
    ]);
    if (!diet || !client) {
      return res.status(404).send(renderDietConfirmHtml({ title: 'Meal Not Found', error: 'This diet meal is no longer available.' }));
    }
    const outcome = await completeDietMealConfirmation({
      diet,
      client,
      dateKey: payload.date || getLocalDateKey(),
    });
    res.send(renderDietConfirmHtml({
      title: outcome.alreadyConfirmed ? 'Already Confirmed' : `${diet.mealName} Confirmed!`,
      subtitle: outcome.trainerWhatsappSent
        ? `Your trainer (${outcome.trainerName}) has been notified on WhatsApp.`
        : `Meal logged! Tap below to send the confirmation directly to ${outcome.trainerName}'s WhatsApp.`,
      meal: diet,
      done: true,
      autoSent: outcome.alreadyConfirmed || outcome.trainerWhatsappSent,
      trainerWaUrl: outcome.trainerWhatsappUrl,
      trainerName: outcome.trainerName,
    }));
  } catch {
    res.status(400).send(renderDietConfirmHtml({ title: 'Confirmation Failed', error: 'Could not confirm this meal link. Please confirm in the GYM app.' }));
  }
});

app.post('/api/diets/:id/confirm', auth, allow('client'), async (req, res) => {
  const diet = await DietPlan.findOne({ _id: req.params.id, clientId: req.user.id });
  if (!diet) return res.status(404).json({ message: 'Diet meal not found' });

  const client = await User.findById(req.user.id).select('name memberId trainerId phone whatsappNumber');
  const outcome = await completeDietMealConfirmation({ diet, client });
  if (outcome.alreadyConfirmed) {
    return res.status(409).json({ message: `You already confirmed ${diet.mealName} today` });
  }

  res.status(201).json({
    message: outcome.trainerWhatsappSent
      ? `${diet.mealName} confirmed! ${outcome.trainerName} notified on WhatsApp.`
      : `${diet.mealName} confirmed! Your trainer has been notified.`,
    log: outcome.log,
    trainerWhatsappSent: outcome.trainerWhatsappSent,
    trainerWhatsappUrl: outcome.trainerWhatsappUrl,
    trainerName: outcome.trainerName,
  });
});

// Notifications (MongoDB backed)
const TRAINER_NOTIFICATION_TYPES = ['diet_confirmed', 'owner_message'];
const buildNotificationFilter = (user) => ({
  recipientId: user.id,
  ...(user.role === 'trainer' ? { type: { $in: TRAINER_NOTIFICATION_TYPES } } : {}),
});

app.get('/api/notifications', auth, async (req, res) => {
  syncExpiryAndWhatsApp().catch(() => {});
  syncDietReminders(req.user.role === 'client' ? req.user.id : null).catch(() => {});
  const items = await Notification.find(buildNotificationFilter(req.user))
    .populate('senderId', 'name role')
    .populate('relatedClientId', 'name memberId expiryDate')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  const unreadCount = items.filter((n) => !n.read).length;
  res.json({ notifications: items, unreadCount });
});

app.post('/api/notifications/sync', auth, async (req, res) => {
  await Promise.all([
    syncExpiryAndWhatsApp(true),
    syncDietReminders(req.user.role === 'client' ? req.user.id : null),
  ]);
  const items = await Notification.find(buildNotificationFilter(req.user))
    .populate('senderId', 'name role')
    .populate('relatedClientId', 'name memberId expiryDate')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  res.json({ notifications: items, unreadCount: items.filter((n) => !n.read).length });
});

app.post('/api/notifications/send', auth, allow('owner'), async (req, res) => {
  const { recipientId, title, message, urgent } = req.body;
  if (!title?.trim() || !message?.trim()) {
    return res.status(400).json({ message: 'Title and message are required' });
  }

  let recipients = [];
  if (recipientId && recipientId !== 'all_trainers') {
    const target = await User.findOne({ _id: recipientId, role: { $in: ['trainer', 'client'] } });
    if (!target) return res.status(404).json({ message: 'Recipient not found' });
    recipients = [target];
  } else {
    recipients = await User.find({ role: 'trainer' });
    if (!recipients.length) return res.status(400).json({ message: 'No trainers registered yet' });
  }

  const created = await Notification.insertMany(
    recipients.map((r) => ({
      recipientId: r._id,
      recipientRole: r.role,
      senderId: req.user.id,
      type: 'owner_message',
      title: title.trim(),
      message: message.trim(),
      urgent: Boolean(urgent),
      read: false,
    }))
  );
  res.status(201).json({ count: created.length, notifications: created });
});

app.patch('/api/notifications/read-all', auth, async (req, res) => {
  await Notification.updateMany({ ...buildNotificationFilter(req.user), read: false }, { $set: { read: true } });
  res.json({ ok: true });
});

app.patch('/api/notifications/:id/read', auth, async (req, res) => {
  const n = await Notification.findOneAndUpdate(
    { _id: req.params.id, recipientId: req.user.id },
    { $set: { read: true } },
    { new: true }
  );
  if (!n) return res.status(404).json({ message: 'Notification not found' });
  res.json(n);
});

// WhatsApp Subscription & Lifecycle Auto-Messages
const loadWhatsAppFollowUpData = async (reqUser) => {
  await seedDefaultTemplates();
  const clientFilter = reqUser.role === 'trainer'
    ? { role: 'client', trainerId: reqUser.id }
    : { role: 'client' };
  const [clients, templates] = await Promise.all([
    User.find(clientFilter)
      .populate('trainerId', 'name')
      .select('name email phone whatsappNumber whatsappOptIn memberId plan startDate expiryDate trainerId')
      .sort({ expiryDate: 1 }),
    MessageTemplate.find().sort({ isSystem: -1, category: 1, name: 1 }).lean(),
  ]);
  const templateMap = new Map(templates.map((t) => [t.key, t]));
  const clientIds = clients.map((c) => c._id);
  const followups = await WhatsAppFollowUp.find({ clientId: { $in: clientIds } })
    .populate('clientId', 'name memberId phone whatsappNumber plan expiryDate')
    .populate('sentBy', 'name role')
    .sort({ createdAt: -1 })
    .limit(150);

  const countByClient = new Map();
  const lastByClient = new Map();
  const pendingByClient = new Map();

  for (const f of followups) {
    const cid = String(f.clientId?._id || f.clientId);
    if (f.status === 'sent') {
      countByClient.set(cid, (countByClient.get(cid) || 0) + 1);
      if (!lastByClient.has(cid)) lastByClient.set(cid, f);
    }
    if (f.status === 'pending' && !pendingByClient.has(cid)) {
      pendingByClient.set(cid, f);
    }
  }

  const queue = clients
    .map((c) => {
      const daysLeft = getDaysLeft(c.expiryDate);
      if (daysLeft === null || daysLeft > 7) return null;
      const cid = String(c._id);
      const pending = pendingByClient.get(cid);
      const stage = pending?.stage || getRecommendedStage(daysLeft);
      const tpl = templateMap.get(stage);
      const message = pending?.message || buildFollowUpMessage(c, stage, daysLeft, tpl?.body || '');
      const rawPhone = getClientWhatsAppRawPhone(c);
      const normalizedPhone = normalizeWhatsAppPhone(rawPhone);
      return {
        client: safe(c),
        daysLeft,
        rawPhone,
        normalizedPhone,
        hasPhone: Boolean(normalizedPhone),
        stage,
        stageLabel: STAGE_LABELS[stage] || 'Follow-up',
        message,
        waUrl: normalizedPhone ? buildWhatsAppUrl(normalizedPhone, message) : '',
        pendingFollowupId: pending?._id || null,
        sentCount: countByClient.get(cid) || 0,
        lastSentAt: lastByClient.get(cid)?.sentAt || lastByClient.get(cid)?.createdAt || null,
        lastStageLabel: lastByClient.get(cid)?.stageLabel || null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.daysLeft - b.daysLeft);

  return {
    mode: getWhatsAppTransportMode(),
    automated: getWhatsAppTransportMode() !== 'wa_link',
    session: getWhatsAppSessionState(),
    queue,
    followups,
    templates,
  };
};

app.get('/api/whatsapp/status', auth, allow('owner', 'trainer'), (_, res) => {
  const mode = getWhatsAppTransportMode();
  res.json({
    mode,
    automated: mode !== 'wa_link',
    session: getWhatsAppSessionState(),
    defaultCountryCode: process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || '91',
  });
});

app.get('/api/whatsapp/session', auth, allow('owner'), (_, res) => {
  res.json(getWhatsAppSessionState());
});

app.post('/api/whatsapp/session/connect', auth, allow('owner'), async (_, res) => {
  const state = await startWhatsAppSession({
    onConnected: () => syncWhatsAppFollowUps().catch(() => {}),
  });
  res.json(state);
});

app.post('/api/whatsapp/session/disconnect', auth, allow('owner'), async (_, res) => {
  const state = await disconnectWhatsAppSession();
  res.json(state);
});

app.get('/api/whatsapp/followups', auth, allow('owner', 'trainer'), async (req, res) => {
  syncExpiryAndWhatsApp().catch(() => {});
  res.json(await loadWhatsAppFollowUpData(req.user));
});

app.post('/api/whatsapp/sync', auth, allow('owner', 'trainer'), async (req, res) => {
  await syncExpiryAndWhatsApp(true);
  await flushPendingWhatsAppMessages();
  res.json(await loadWhatsAppFollowUpData(req.user));
});

app.post('/api/whatsapp/flush-pending', auth, allow('owner', 'trainer'), async (req, res) => {
  const sent = await flushPendingWhatsAppMessages();
  const data = await loadWhatsAppFollowUpData(req.user);
  res.json({ sent, ...data });
});

app.get('/api/whatsapp/templates', auth, allow('owner', 'trainer'), async (_, res) => {
  await seedDefaultTemplates();
  const templates = await MessageTemplate.find().sort({ isSystem: -1, category: 1, name: 1 }).lean();
  res.json(templates);
});

app.post('/api/whatsapp/templates', auth, allow('owner'), async (req, res) => {
  const { name, category = 'custom', body, enabled = true, description = '' } = req.body || {};
  if (!name?.trim() || !body?.trim()) {
    return res.status(400).json({ message: 'Template name and message body are required' });
  }
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const key = `tpl_${slug || 'custom'}_${Date.now().toString(36)}`;
  const created = await MessageTemplate.create({
    key,
    name: name.trim(),
    category: ['registration', 'subscription', 'diet', 'workout', 'attendance', 'custom'].includes(category) ? category : 'custom',
    triggerEvent: 'manual',
    description: description.trim() || 'Reusable custom message template',
    body: body.trim(),
    enabled: Boolean(enabled),
    isSystem: false,
  });
  res.status(201).json(created);
});

app.patch('/api/whatsapp/templates/:id', auth, allow('owner'), async (req, res) => {
  const tpl = await MessageTemplate.findById(req.params.id);
  if (!tpl) return res.status(404).json({ message: 'Template not found' });

  const { name, category, body, enabled, description, resetDefault } = req.body || {};
  if (resetDefault && tpl.isSystem) {
    const def = getDefaultTemplateBody(tpl.key);
    if (def) tpl.body = def;
  } else {
    if (name !== undefined && String(name).trim()) tpl.name = String(name).trim();
    if (body !== undefined && String(body).trim()) tpl.body = String(body).trim();
    if (description !== undefined) tpl.description = String(description).trim();
    if (category && ['registration', 'subscription', 'diet', 'workout', 'attendance', 'custom'].includes(category)) {
      tpl.category = category;
    }
  }
  if (enabled !== undefined) tpl.enabled = Boolean(enabled);
  await tpl.save();
  res.json(tpl);
});

app.delete('/api/whatsapp/templates/:id', auth, allow('owner'), async (req, res) => {
  const tpl = await MessageTemplate.findById(req.params.id);
  if (!tpl) return res.status(404).json({ message: 'Template not found' });
  if (tpl.isSystem) {
    return res.status(400).json({ message: 'System auto-trigger templates cannot be deleted; toggle off instead.' });
  }
  await tpl.deleteOne();
  res.json({ ok: true });
});

app.post('/api/whatsapp/send', auth, allow('owner', 'trainer'), async (req, res) => {
  const { clientId, stage = 'custom', templateKey, message, mode = 'auto', followupId } = req.body || {};
  if (!clientId) return res.status(400).json({ message: 'Client is required' });

  const filter = req.user.role === 'trainer'
    ? { _id: clientId, role: 'client', trainerId: req.user.id }
    : { _id: clientId, role: 'client' };
  const client = await User.findOne(filter)
    .populate('trainerId', 'name')
    .select('name memberId plan startDate expiryDate phone whatsappNumber whatsappOptIn trainerId');
  if (!client) return res.status(404).json({ message: 'Client not found' });

  const rawPhone = getClientWhatsAppRawPhone(client);
  const normalizedPhone = normalizeWhatsAppPhone(rawPhone);
  if (!normalizedPhone) {
    return res.status(400).json({ message: `${client.name} does not have a valid phone/WhatsApp number` });
  }

  const resolvedStage = STAGE_LABELS[stage] ? stage : 'custom';
  const daysLeft = getDaysLeft(client.expiryDate);
  let text = String(message || '').trim();
  if (!text && templateKey) {
    const tpl = await MessageTemplate.findOne({ key: templateKey }).lean();
    if (tpl?.body) text = renderTemplateText(tpl.body, buildTemplateVars(client, { daysLeft }));
  }
  if (!text) {
    const tpl = await MessageTemplate.findOne({ key: resolvedStage }).lean();
    text = buildFollowUpMessage(client, resolvedStage, daysLeft, tpl?.body || '');
  }
  const waUrl = buildWhatsAppUrl(normalizedPhone, text);

  let delivery;
  if (mode === 'wa_link' || getWhatsAppTransportMode() === 'wa_link') {
    delivery = { channel: 'wa_link', status: 'sent', sentAt: new Date() };
  } else {
    delivery = await deliverWhatsAppMessage({ phone: normalizedPhone, message: text });
    if (delivery.status === 'failed') {
      return res.status(502).json({ message: delivery.error || 'WhatsApp delivery failed', waUrl });
    }
  }

  let doc = null;
  if (followupId) {
    doc = await WhatsAppFollowUp.findOneAndUpdate(
      { _id: followupId, clientId: client._id },
      {
        $set: {
          phone: normalizedPhone,
          stage: resolvedStage,
          stageLabel: STAGE_LABELS[resolvedStage],
          message: text,
          channel: delivery.channel,
          status: delivery.status,
          sentBy: req.user.id,
          sentAt: delivery.sentAt || new Date(),
          error: undefined,
        },
      },
      { new: true }
    );
  }
  if (!doc) {
    doc = await WhatsAppFollowUp.create({
      clientId: client._id,
      phone: normalizedPhone,
      stage: resolvedStage,
      stageLabel: STAGE_LABELS[resolvedStage],
      message: text,
      channel: delivery.channel,
      status: delivery.status,
      sentBy: req.user.id,
      sentAt: delivery.sentAt || new Date(),
    });
  }

  const populated = await WhatsAppFollowUp.findById(doc._id)
    .populate('clientId', 'name memberId phone whatsappNumber plan expiryDate')
    .populate('sentBy', 'name role');

  res.status(201).json({
    followup: populated,
    waUrl,
    channel: delivery.channel,
    message: delivery.channel === 'wa_link'
      ? `WhatsApp follow-up ready for ${client.name}`
      : `WhatsApp follow-up sent to ${client.name}`,
  });
});

// Role summaries
app.get('/api/trainer/summary', auth, allow('trainer'), async (req, res) => {
  syncExpiryAndWhatsApp().catch(() => {});
  syncDietReminders().catch(() => {});
  const [cfg, u, clients, workouts, rawDiets, dietLogs, myAttendance, notifications, openAttendance] = await Promise.all([
    getSystemConfig(),
    User.findById(req.user.id).lean(),
    User.find({ role: 'client', trainerId: req.user.id }).select('-password').sort({ createdAt: -1 }).lean(),
    Workout.find({ trainerId: req.user.id }).populate('clientId', 'name memberId').sort({ createdAt: -1 }).lean(),
    DietPlan.find({ trainerId: req.user.id }).populate('clientId', 'name memberId').sort({ scheduledTime: 1 }).lean(),
    DietLog.find({ trainerId: req.user.id }).populate('clientId', 'name memberId').sort({ confirmedAt: -1 }).limit(50).lean(),
    Attendance.find({ userId: req.user.id }).sort({ checkIn: -1 }).limit(30).lean(),
    Notification.find(buildNotificationFilter(req.user)).populate('senderId', 'name').sort({ createdAt: -1 }).limit(50).lean(),
    Attendance.findOne({ userId: req.user.id, checkOut: null }).sort({ checkIn: -1 }).lean(),
  ]);
  if (!u) return res.status(404).json({ message: 'Account not found' });
  if (u.suspended) return res.status(403).json({ message: 'Your account has been suspended by Super Admin.' });
  if (cfg.maintenanceMode) return res.status(503).json({ message: cfg.maintenanceMessage || 'System under maintenance by Super Admin.' });

  const clientIds = clients.map((c) => c._id);
  const clientAttendance = clientIds.length
    ? await Attendance.find({ role: 'client', userId: { $in: clientIds } })
        .populate('userId', 'name memberId')
        .sort({ checkIn: -1 })
        .limit(50)
        .lean()
    : [];

  res.json({
    publicConfig: toPublicConfig(cfg),
    user: safe(u),
    clients: clients.map(safe),
    workouts,
    diets: await enrichDietsWithTodayLogs(rawDiets),
    dietLogs,
    myAttendance,
    clientAttendance,
    openAttendance,
    notifications,
    unreadCount: notifications.filter((n) => !n.read).length,
  });
});

app.get('/api/client/summary', auth, allow('client'), async (req, res) => {
  syncExpiryAndWhatsApp().catch(() => {});
  syncDietReminders(req.user.id).catch(() => {});
  const [cfg, u, ownerUser, attendance, workouts, rawDiets, dietLogs, notifications, openAttendance] = await Promise.all([
    getSystemConfig(),
    User.findById(req.user.id).populate('trainerId', 'name email phone specialty experience trainerCode').lean(),
    User.findOne({ role: 'owner' }).select('phone whatsappNumber').lean(),
    Attendance.find({ userId: req.user.id }).sort({ checkIn: -1 }).limit(30).lean(),
    Workout.find({ clientId: req.user.id }).populate('trainerId', 'name specialty trainerCode').sort({ createdAt: -1 }).lean(),
    DietPlan.find({ clientId: req.user.id }).populate('trainerId', 'name trainerCode').sort({ scheduledTime: 1 }).lean(),
    DietLog.find({ clientId: req.user.id }).sort({ confirmedAt: -1 }).limit(30).lean(),
    Notification.find({ recipientId: req.user.id }).sort({ createdAt: -1 }).limit(50).lean(),
    Attendance.findOne({ userId: req.user.id, checkOut: null }).sort({ checkIn: -1 }).lean(),
  ]);
  if (!u) return res.status(404).json({ message: 'Account not found' });
  if (u.suspended) return res.status(403).json({ message: 'Your account has been suspended by Super Admin.' });
  if (cfg.maintenanceMode) return res.status(503).json({ message: cfg.maintenanceMessage || 'System under maintenance by Super Admin.' });
  const gymWhatsapp = normalizeWhatsAppPhone(
    process.env.GYM_WHATSAPP_NUMBER || ownerUser?.whatsappNumber || ownerUser?.phone || getWhatsAppSessionState().connectedPhone
  );
  res.json({
    publicConfig: toPublicConfig(cfg),
    user: safe(u),
    gymWhatsapp,
    attendance,
    workouts,
    diets: await enrichDietsWithTodayLogs(rawDiets),
    dietLogs,
    notifications,
    openAttendance,
    unreadCount: notifications.filter((n) => !n.read).length,
  });
});

const backfillLegacyRecords = async () => {
  const trainersWithoutCode = await User.find({
    role: 'trainer',
    $or: [{ trainerCode: null }, { trainerCode: '' }, { trainerCode: { $exists: false } }, { trainerCode: { $not: /^\d{4}$/ } }],
  });
  for (const t of trainersWithoutCode) {
    t.trainerCode = await generateUniqueCode('trainerCode', 1000, 9999);
    await t.save();
  }
  const clientsWithoutId = await User.find({ role: 'client', $or: [{ memberId: null }, { memberId: '' }, { memberId: { $exists: false } }] });
  for (const c of clientsWithoutId) {
    c.memberId = await generateUniqueCode('memberId', 100, 999);
    await c.save();
  }
};

const seedDefaultPlans = async () => {
  const count = await MembershipPlan.countDocuments();
  if (count === 0) {
    await MembershipPlan.insertMany(DEFAULT_PLANS);
  }
};

// Serve compiled frontend bundle for browser/live deployment access
if (fs.existsSync(DIST_DIR)) {
  app.use('/assets', express.static(path.join(DIST_DIR, 'assets'), { maxAge: '30d', immutable: true }));
  app.use(express.static(DIST_DIR, {
    maxAge: 0,
    index: false,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('sw.js') || filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
    },
  }));
}
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/download')) {
    return next();
  }
  const indexFile = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexFile)) return next();
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.sendFile(indexFile);
});

const start = async () => {
  if (!process.env.MONGO_URI || !process.env.JWT_SECRET) {
    throw new Error('Set MONGO_URI and JWT_SECRET in .env');
  }
  await mongoose.connect(process.env.MONGO_URI, {
    maxPoolSize: 20,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 5000,
  });
  if (process.env.OWNER_EMAIL && process.env.OWNER_PASSWORD) {
    const exists = await User.exists({ email: process.env.OWNER_EMAIL.toLowerCase() });
    if (!exists) {
      await User.create({
        name: process.env.OWNER_NAME || 'Gym Owner',
        email: process.env.OWNER_EMAIL.toLowerCase(),
        password: await bcrypt.hash(process.env.OWNER_PASSWORD, 12),
        role: 'owner',
      });
    }
  }
  const superEmail = (process.env.SUPERADMIN_EMAIL || 'superadmin@ritgym.local').toLowerCase();
  const superPass = process.env.SUPERADMIN_PASSWORD || 'SuperGym@2026';
  if (!(await User.exists({ email: superEmail }))) {
    await User.create({
      name: process.env.SUPERADMIN_NAME || 'Master Super Admin',
      email: superEmail,
      password: await bcrypt.hash(superPass, 12),
      role: 'superadmin',
    });
  }
  await seedDefaultPlans();
  await seedDefaultTemplates();
  await backfillLegacyRecords();

  setIncomingWhatsAppHandler({
    onButtonReply: async ({ buttonId }) => {
      if (!String(buttonId || '').startsWith('confirm_diet:')) return;
      const [, dietId, clientId, dateKey] = String(buttonId).split(':');
      if (!dietId || !clientId) return;
      const [diet, client] = await Promise.all([
        DietPlan.findOne({ _id: dietId, clientId }),
        User.findById(clientId).select('name memberId trainerId phone whatsappNumber'),
      ]);
      if (!diet || !client) return;
      const outcome = await completeDietMealConfirmation({
        diet,
        client,
        dateKey: dateKey || getLocalDateKey(),
      });
      const clientPhone = normalizeWhatsAppPhone(getClientWhatsAppRawPhone(client));
      if (clientPhone) {
        await deliverWhatsAppMessage({
          phone: clientPhone,
          message: outcome.alreadyConfirmed
            ? `✅ ${diet.mealName} is already confirmed today!`
            : `✅🍽️ *Confirmed ${diet.mealName}!* Your trainer (${outcome.trainerName}) has been notified on WhatsApp. 💪🔥`,
        }).catch(() => {});
      }
    },
    onTextReply: async ({ text, senderPhone }) => {
      const rawText = String(text || '').trim();
      const normalized = rawText.toLowerCase().replace(/[^\w\s]/g, '').trim();
      const isEmojiConfirm = ['✅', '👍', '🍽️', '✔', '✔️'].some((e) => rawText.includes(e));
      if (!isEmojiConfirm && !['confirm', 'confirm meal', 'confirmed', 'yes', 'done', 'taken', 'ok', '1'].includes(normalized)) return;
      const last10 = String(senderPhone || '').replace(/\D/g, '').slice(-10);
      if (last10.length < 8) return;
      const clients = await User.find({
        role: 'client',
        $or: [
          { whatsappNumber: { $regex: `${last10}$` } },
          { phone: { $regex: `${last10}$` } },
        ],
      }).select('name memberId trainerId phone whatsappNumber');
      if (!clients.length) return;

      const todayKey = getLocalDateKey();
      const nowHHmm = getLocalHHmm();
      for (const client of clients) {
        const [plans, logs] = await Promise.all([
          DietPlan.find({ clientId: client._id, active: true }).sort({ scheduledTime: 1 }),
          DietLog.find({ clientId: client._id, date: todayKey }).select('dietPlanId'),
        ]);
        const doneIds = new Set(logs.map((l) => String(l.dietPlanId)));
        const unconfirmed = plans.filter((p) => !doneIds.has(String(p._id)));
        if (!unconfirmed.length) continue;
        const dueDue = [...unconfirmed].filter((p) => p.scheduledTime <= nowHHmm).pop();
        const targetDiet = dueDue || unconfirmed[0];
        const outcome = await completeDietMealConfirmation({ diet: targetDiet, client, dateKey: todayKey });
        const clientPhone = normalizeWhatsAppPhone(getClientWhatsAppRawPhone(client));
        if (clientPhone) {
          await deliverWhatsAppMessage({
            phone: clientPhone,
            message: outcome.alreadyConfirmed
              ? `✅ ${targetDiet.mealName} is already confirmed today!`
              : `✅🍽️ *Confirmed ${targetDiet.mealName}!* Your trainer (${outcome.trainerName}) has been notified on WhatsApp. 💪🔥`,
          }).catch(() => {});
        }
        break;
      }
    },
  });

  await initWhatsAppIfPaired({
    onConnected: () => syncWhatsAppFollowUps().catch(() => {}),
  });
  await Promise.all([syncExpiryAndWhatsApp(), syncDietReminders()]);

  let dietReminderTickRunning = false;
  setInterval(() => {
    if (dietReminderTickRunning) return;
    dietReminderTickRunning = true;
    syncDietReminders()
      .catch(() => {})
      .finally(() => {
        dietReminderTickRunning = false;
      });
  }, 30 * 1000);

  setInterval(() => {
    syncExpiryAndWhatsApp(true).catch(() => {});
  }, 60 * 1000);
  const port = process.env.PORT || 5001;
  const server = app.listen(port, '0.0.0.0', () => console.log(`GYM Mobile API running on port ${port}`));

  const keepAliveOrigin = (process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (keepAliveOrigin.startsWith('https://')) {
    setInterval(() => {
      if (getWhatsAppSessionState().keepConnected) {
        fetch(`${keepAliveOrigin}/api/health`).catch(() => {});
      }
    }, 10 * 60 * 1000);
  }

  const gracefulShutdown = () => {
    shutdownWhatsAppSession().catch(() => {}).finally(() => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 2500).unref();
    });
  };
  process.on('SIGTERM', gracefulShutdown);
  process.on('SIGINT', gracefulShutdown);
};

start().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
