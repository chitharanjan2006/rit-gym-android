import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema({
  recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  recipientRole: { type: String, enum: ['superadmin', 'owner', 'trainer', 'client'], required: true },
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  relatedClientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  type: {
    type: String,
    enum: ['expiry_7d', 'expiry_3d', 'expiry_1d', 'expired', 'owner_message', 'diet_reminder', 'diet_confirmed', 'whatsapp_followup'],
    required: true,
  },
  dedupeKey: { type: String, unique: true, sparse: true },
  title: { type: String, required: true, trim: true },
  message: { type: String, required: true, trim: true },
  read: { type: Boolean, default: false },
  urgent: { type: Boolean, default: false },
}, { timestamps: true });

notificationSchema.index({ recipientId: 1, read: 1, createdAt: -1 });

export default mongoose.model('Notification', notificationSchema);
