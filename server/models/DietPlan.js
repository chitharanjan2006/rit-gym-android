import mongoose from 'mongoose';

const dietPlanSchema = new mongoose.Schema({
  clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  trainerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  dayOfWeek: {
    type: String,
    enum: ['Everyday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    default: 'Everyday',
  },
  mealName: { type: String, required: true, trim: true },
  foodItems: { type: String, required: true, trim: true },
  scheduledTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  calories: Number,
  notes: { type: String, trim: true },
  active: { type: Boolean, default: true },
}, { timestamps: true });

dietPlanSchema.index({ clientId: 1, dayOfWeek: 1, scheduledTime: 1 });
dietPlanSchema.index({ trainerId: 1, dayOfWeek: 1, scheduledTime: 1 });

export default mongoose.model('DietPlan', dietPlanSchema);
