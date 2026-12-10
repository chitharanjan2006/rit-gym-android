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
