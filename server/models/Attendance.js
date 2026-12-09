import mongoose from 'mongoose';

const attendanceSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String, enum: ['client', 'trainer'], default: 'client' },
  memberId: String,
  trainerCode: String,
  date: { type: String, required: true },
  checkIn: { type: Date, default: Date.now, required: true },
  checkOut: Date,
}, { timestamps: true });

attendanceSchema.index({ userId: 1, checkOut: 1 });
attendanceSchema.index({ userId: 1, date: 1 });
attendanceSchema.index({ role: 1, checkIn: -1 });

export default mongoose.model('Attendance', attendanceSchema);
