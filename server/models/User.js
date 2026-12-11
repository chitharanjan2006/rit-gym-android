import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  recoveryEmail: { type: String, lowercase: true, trim: true },
  password: { type: String, required: true },
  resetCodeHash: { type: String },
  resetCodeExpiresAt: { type: Date },
  resetAttempts: { type: Number, default: 0 },
  role: { type: String, enum: ['superadmin', 'owner', 'trainer', 'client'], required: true },
  suspended: { type: Boolean, default: false },
  phone: { type: String, trim: true },
  whatsappNumber: { type: String, trim: true },
  whatsappOptIn: { type: Boolean, default: true },
  memberId: { type: String, unique: true, sparse: true },
  trainerCode: { type: String, unique: true, sparse: true },
  planId: { type: mongoose.Schema.Types.ObjectId, ref: 'MembershipPlan' },
  plan: { type: String, trim: true },
  startDate: Date,
  expiryDate: Date,
  trainerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  age: Number,
  weight: Number,
  goalWeight: Number,
  specialty: { type: String, trim: true },
  experience: { type: String, trim: true },
}, { timestamps: true });

userSchema.index({ role: 1, trainerId: 1 });
userSchema.index({ role: 1, expiryDate: 1 });

export default mongoose.model('User', userSchema);
