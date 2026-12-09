import mongoose from 'mongoose';

const membershipPlanSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true },
  durationDays: { type: Number, required: true, min: 1 },
  durationLabel: { type: String, required: true, trim: true },
  price: { type: Number, default: 0, min: 0 },
  description: { type: String, trim: true },
  active: { type: Boolean, default: true },
}, { timestamps: true });

export default mongoose.model('MembershipPlan', membershipPlanSchema);
