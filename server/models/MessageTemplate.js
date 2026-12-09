import mongoose from 'mongoose';

const messageTemplateSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true },
  category: {
    type: String,
    enum: ['registration', 'subscription', 'diet', 'workout', 'attendance', 'custom'],
    default: 'custom',
  },
  triggerEvent: { type: String, default: 'manual', trim: true },
  description: { type: String, default: '', trim: true },
  body: { type: String, required: true, trim: true },
  enabled: { type: Boolean, default: true },
  isSystem: { type: Boolean, default: false },
}, { timestamps: true });

export default mongoose.model('MessageTemplate', messageTemplateSchema);
