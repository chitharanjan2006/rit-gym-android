import mongoose from 'mongoose';

const auditEntrySchema = new mongoose.Schema({
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  actorName: { type: String, trim: true },
  action: { type: String, required: true, trim: true },
  target: { type: String, trim: true },
  details: { type: String, trim: true },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const systemConfigSchema = new mongoose.Schema({
  key: { type: String, default: 'global', unique: true },
  maintenanceMode: { type: Boolean, default: false },
  maintenanceMessage: {
    type: String,
    default: 'System is temporarily under scheduled maintenance by Super Admin.',
    trim: true,
  },
  bannerActive: { type: Boolean, default: false },
  bannerText: { type: String, default: '', trim: true },
  features: {
    allowAttendanceCheckIn: { type: Boolean, default: true },
    allowGymHub: { type: Boolean, default: true },
    allowAutoWhatsapp: { type: Boolean, default: true },
    allowDietReminders: { type: Boolean, default: true },
  },
  ownerSubscription: {
    freeClientLimit: { type: Number, default: 20 },
    planName: { type: String, default: 'Owner Unlimited Pro', trim: true },
    amount: { type: Number, default: null },
    durationDays: { type: Number, default: 30 },
    paymentInstructions: { type: String, default: '', trim: true },
    upiId: { type: String, default: '', trim: true },
    upiNumber: { type: String, default: '', trim: true },
    payeeName: { type: String, default: '', trim: true },
    autoApprove: { type: Boolean, default: false },
    active: { type: Boolean, default: false },
    activatedAt: { type: Date },
    expiresAt: { type: Date },
    requestStatus: { type: String, enum: ['none', 'pending', 'approved', 'rejected'], default: 'none' },
    requestedAt: { type: Date },
    requestedByName: { type: String, default: '', trim: true },
    requestedNote: { type: String, default: '', trim: true },
    requestedTransactionId: { type: String, default: '', trim: true },
    requestedAmount: { type: Number, default: null },
  },
  storePayment: {
    upiId: { type: String, default: '', trim: true },
    upiNumber: { type: String, default: '', trim: true },
    payeeName: { type: String, default: '', trim: true },
    instructions: { type: String, default: '', trim: true },
  },
  attendancePrivacyHash: { type: String, default: '' },
  auditLogs: { type: [auditEntrySchema], default: [] },
}, { timestamps: true });

const SystemConfig = mongoose.model('SystemConfig', systemConfigSchema);

export default SystemConfig;

const CONFIG_CACHE_TTL_MS = 5000;
let cachedConfig = null;
let cachedConfigAt = 0;

export function invalidateSystemConfigCache() {
  cachedConfig = null;
  cachedConfigAt = 0;
}

export function getOwnerSubscriptionState(cfg) {
  const sub = cfg?.ownerSubscription || {};
  const freeClientLimit = Math.max(1, Number(sub.freeClientLimit) || 20);
  const durationDays = Math.max(1, Number(sub.durationDays) || 30);
  const hasAmount = sub.amount !== null && sub.amount !== undefined && sub.amount !== '' && Number.isFinite(Number(sub.amount)) && Number(sub.amount) >= 0;
  const amount = hasAmount ? Number(sub.amount) : null;
  const expiresAt = sub.expiresAt ? new Date(sub.expiresAt) : null;
  const isExpired = Boolean(expiresAt && !Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() < Date.now());
  const active = Boolean(sub.active && !isExpired);

  return {
    freeClientLimit,
    planName: sub.planName || 'Owner Unlimited Pro',
    amount,
    durationDays,
    paymentInstructions: sub.paymentInstructions || '',
    upiId: sub.upiId || '',
    upiNumber: sub.upiNumber || '',
    payeeName: sub.payeeName || '',
    autoApprove: Boolean(sub.autoApprove),
    active,
    isExpired,
    activatedAt: sub.activatedAt || null,
    expiresAt: sub.expiresAt || null,
    requestStatus: sub.requestStatus || 'none',
    requestedAt: sub.requestedAt || null,
    requestedByName: sub.requestedByName || '',
    requestedNote: sub.requestedNote || '',
    requestedTransactionId: sub.requestedTransactionId || '',
    requestedAmount: sub.requestedAmount !== null && sub.requestedAmount !== undefined ? Number(sub.requestedAmount) : null,
  };
}

export function getStorePaymentState(cfg) {
  const store = cfg?.storePayment || {};
  const sub = cfg?.ownerSubscription || {};
  const upiId = (store.upiId || sub.upiId || '').trim();
  const upiNumber = (store.upiNumber || sub.upiNumber || '').trim();
  const payeeName = (store.payeeName || sub.payeeName || cfg?.gymName || 'RIT Gym Store').trim();
  const instructions = (store.instructions || '').trim();
  return {
    upiId,
    upiNumber,
    payeeName,
    instructions,
    ownUpiId: (store.upiId || '').trim(),
    ownUpiNumber: (store.upiNumber || '').trim(),
    ownPayeeName: (store.payeeName || '').trim(),
    usingSuperAdminFallback: Boolean(!store.upiId && !store.upiNumber && (sub.upiId || sub.upiNumber)),
  };
}

export async function getSystemConfig({ fresh = false } = {}) {
  const now = Date.now();
  if (!fresh && cachedConfig && now - cachedConfigAt < CONFIG_CACHE_TTL_MS) {
    return cachedConfig;
  }
  let doc = await SystemConfig.findOne({ key: 'global' }).lean();
  if (!doc) {
    const created = await SystemConfig.create({ key: 'global' });
    doc = created.toObject();
  }
  cachedConfig = doc;
  cachedConfigAt = now;
  return doc;
}

export async function recordAuditLog({ actor, action, target = '', details = '' }) {
  invalidateSystemConfigCache();
  await SystemConfig.findOneAndUpdate(
    { key: 'global' },
    {
      $push: {
        auditLogs: {
          $each: [{
            actorId: actor?._id || actor?.id,
            actorName: actor?.name || 'Super Admin',
            action,
            target,
            details,
            createdAt: new Date(),
          }],
          $position: 0,
          $slice: 50,
        },
      },
    },
    { upsert: true }
  );
}
