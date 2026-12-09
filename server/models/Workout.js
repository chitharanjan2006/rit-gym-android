import mongoose from 'mongoose';

const workoutSchema = new mongoose.Schema({
  clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  trainerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, trim: true },
  day: { type: String, default: 'Monday', trim: true },
  sets: { type: String, trim: true },
  details: { type: String, trim: true },
  progress: { type: Number, min: 0, max: 100, default: 0 },
  progressNote: { type: String, trim: true },
  status: { type: String, enum: ['Planned', 'In Progress', 'Completed'], default: 'Planned' },
}, { timestamps: true });

workoutSchema.index({ clientId: 1, createdAt: -1 });
workoutSchema.index({ trainerId: 1, createdAt: -1 });

export default mongoose.model('Workout', workoutSchema);
