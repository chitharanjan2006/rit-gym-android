import mongoose from 'mongoose';

const dietLogSchema = new mongoose.Schema({
  dietPlanId: { type: mongoose.Schema.Types.ObjectId, ref: 'DietPlan', required: true },
  clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  trainerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  date: { type: String, required: true },
  mealName: { type: String, required: true },
  foodItems: { type: String, required: true },
  scheduledTime: { type: String, required: true },
  confirmedAt: { type: Date, default: Date.now, required: true },
}, { timestamps: true });

dietLogSchema.index({ dietPlanId: 1, date: 1 }, { unique: true });
dietLogSchema.index({ trainerId: 1, date: 1, confirmedAt: -1 });
dietLogSchema.index({ clientId: 1, date: 1, confirmedAt: -1 });

export default mongoose.model('DietLog', dietLogSchema);
