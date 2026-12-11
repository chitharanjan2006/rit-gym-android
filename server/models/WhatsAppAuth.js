import mongoose from 'mongoose';

const whatsAppAuthSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    data: { type: String, required: true },
  },
  { timestamps: true }
);

export default mongoose.model('WhatsAppAuth', whatsAppAuthSchema);
