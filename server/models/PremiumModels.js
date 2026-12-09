import mongoose from 'mongoose';

// 1. Fitness Passport
const fitnessPassportSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  passportCode: { type: String, required: true, unique: true },
  homeBranch: { type: String, default: 'GYM Main', trim: true },
  fitnessGoal: { type: String, default: 'Strength & Fitness', trim: true },
  bloodGroup: { type: String, default: '', trim: true },
  emergencyContact: { type: String, default: '', trim: true },
  bio: { type: String, default: '', trim: true },
}, { timestamps: true });

// 2. Muscle Map Explorer (saved muscle focus notes & targets)
const muscleFocusSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  muscleId: { type: String, required: true, trim: true },
  muscleName: { type: String, required: true, trim: true },
  targetLevel: { type: String, enum: ['Light', 'Moderate', 'Priority'], default: 'Priority' },
  note: { type: String, default: '', trim: true },
}, { timestamps: true });
muscleFocusSchema.index({ userId: 1, muscleId: 1 }, { unique: true });

// 3. Streak Protection
const streakProfileSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  shieldsRemaining: { type: Number, default: 2, min: 0 },
  autoProtect: { type: Boolean, default: false },
  protectedDates: [{ type: String }], // YYYY-MM-DD
  lastFreezeAt: Date,
}, { timestamps: true });

// 4. Gym League System
const leagueStandingSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  handle: { type: String, trim: true },
  bonusPoints: { type: Number, default: 0 },
  joinedAt: { type: Date, default: Date.now },
}, { timestamps: true });

// 5. Workout Replay
const workoutReplaySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  workoutId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workout' },
  title: { type: String, required: true, trim: true },
  durationMinutes: { type: Number, default: 30, min: 1 },
  completedSteps: { type: Number, default: 1, min: 0 },
  totalSteps: { type: Number, default: 1, min: 1 },
  effortRating: { type: Number, min: 1, max: 5, default: 4 },
  notes: { type: String, default: '', trim: true },
  replayedAt: { type: Date, default: Date.now },
}, { timestamps: true });
workoutReplaySchema.index({ userId: 1, replayedAt: -1 });

// 6. Smart Locker Reservation
const smartLockerSchema = new mongoose.Schema({
  lockerNumber: { type: String, required: true, unique: true, trim: true },
  zone: { type: String, enum: ['Standard', 'USB Charging', 'VIP'], default: 'Standard' },
  status: { type: String, enum: ['available', 'reserved', 'maintenance'], default: 'available' },
  reservedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  pinCode: { type: String, default: '' },
  reservedAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  note: { type: String, default: '', trim: true },
}, { timestamps: true });

// 7. Achievement Collection
const userAchievementSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  badgeKey: { type: String, required: true, trim: true },
  pinned: { type: Boolean, default: false },
  unlockedAt: { type: Date, default: Date.now },
}, { timestamps: true });
userAchievementSchema.index({ userId: 1, badgeKey: 1 }, { unique: true });

// 8. Workout Music Zone
const workoutTrackSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  artist: { type: String, default: 'RIT Gym Mix', trim: true },
  mood: { type: String, enum: ['HIIT', 'Heavy Lift', 'Cardio', 'Cool Down'], default: 'Heavy Lift' },
  bpm: { type: Number, default: 128, min: 60, max: 200 },
  externalUrl: { type: String, default: '', trim: true },
  addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  likes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
}, { timestamps: true });

// 9. Trainer Swap
const trainerSwapRequestSchema = new mongoose.Schema({
  clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  currentTrainerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  requestedTrainerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reason: { type: String, required: true, trim: true },
  status: { type: String, enum: ['pending', 'approved', 'declined', 'cancelled'], default: 'pending' },
  ownerNote: { type: String, default: '', trim: true },
  resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  resolvedAt: Date,
}, { timestamps: true });
trainerSwapRequestSchema.index({ clientId: 1, createdAt: -1 });
trainerSwapRequestSchema.index({ status: 1, createdAt: -1 });

// 10. Personal Record (PR) Wall
const personalRecordSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  exercise: { type: String, required: true, trim: true },
  value: { type: Number, required: true, min: 0 },
  unit: { type: String, default: 'kg', trim: true },
  notes: { type: String, default: '', trim: true },
  verified: { type: Boolean, default: false },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  recordedAt: { type: Date, default: Date.now },
}, { timestamps: true });
personalRecordSchema.index({ userId: 1, exercise: 1, value: -1 });
personalRecordSchema.index({ exercise: 1, value: -1 });

// 11. Workout Partner Connect
const partnerPostSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  workoutFocus: { type: String, required: true, trim: true },
  preferredTime: { type: String, required: true, trim: true },
  level: { type: String, enum: ['Beginner', 'Intermediate', 'Advanced'], default: 'Intermediate' },
  notes: { type: String, default: '', trim: true },
  status: { type: String, enum: ['open', 'matched', 'closed'], default: 'open' },
  matchedUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
}, { timestamps: true });
partnerPostSchema.index({ status: 1, createdAt: -1 });

// 12. My Gym Wrapped
const gymWrappedSnapshotSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  periodLabel: { type: String, required: true, trim: true },
  persona: { type: String, required: true, trim: true },
  stats: { type: mongoose.Schema.Types.Mixed, required: true },
}, { timestamps: true });
gymWrappedSnapshotSchema.index({ userId: 1, createdAt: -1 });

export const FitnessPassport = mongoose.model('FitnessPassport', fitnessPassportSchema);
export const MuscleFocus = mongoose.model('MuscleFocus', muscleFocusSchema);
export const StreakProfile = mongoose.model('StreakProfile', streakProfileSchema);
export const LeagueStanding = mongoose.model('LeagueStanding', leagueStandingSchema);
export const WorkoutReplay = mongoose.model('WorkoutReplay', workoutReplaySchema);
export const SmartLocker = mongoose.model('SmartLocker', smartLockerSchema);
export const UserAchievement = mongoose.model('UserAchievement', userAchievementSchema);
export const WorkoutTrack = mongoose.model('WorkoutTrack', workoutTrackSchema);
export const TrainerSwapRequest = mongoose.model('TrainerSwapRequest', trainerSwapRequestSchema);
export const PersonalRecord = mongoose.model('PersonalRecord', personalRecordSchema);
export const PartnerPost = mongoose.model('PartnerPost', partnerPostSchema);
export const GymWrappedSnapshot = mongoose.model('GymWrappedSnapshot', gymWrappedSnapshotSchema);
