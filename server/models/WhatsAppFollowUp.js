import mongoose from 'mongoose';

const whatsAppFollowUpSchema = new mongoose.Schema({
  clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  phone: { type: String, trim: true },
  stage: {
    type: String,
    enum: [
      'welcome_registered',
      'subscription_updated',
      'expiring_soon',
      'ended_day0',
      'followup_day3',
      'followup_day7',
      'diet_assigned',
      'diet_reminder',
      'diet_confirmed_trainer',
      'workout_assigned',
      'attendance_checkin',
      'custom',
    ],
    required: true,
  },
  stageLabel: { type: String, required: true, trim: true },
  templateKey: { type: String, trim: true },
  message: { type: String, required: true, trim: true },
  channel: {
    type: String,
    enum: ['baileys', 'cloud_api', 'webhook', 'wa_link'],
    default: 'wa_link',
  },
  status: {
    type: String,
    enum: ['sent', 'pending', 'failed'],
    default: 'pending',
  },
  error: { type: String, trim: true },
  dedupeKey: { type: String, unique: true, sparse: true },
  sentBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  sentAt: { type: Date },
}, { timestamps: true });

whatsAppFollowUpSchema.index({ clientId: 1, createdAt: -1 });
whatsAppFollowUpSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model('WhatsAppFollowUp', whatsAppFollowUpSchema);
