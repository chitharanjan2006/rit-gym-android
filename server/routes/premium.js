import express from 'express';
import QRCode from 'qrcode';
import { auth, allow } from '../middleware.js';
import User from '../models/User.js';
import Attendance from '../models/Attendance.js';
import Workout from '../models/Workout.js';
import DietLog from '../models/DietLog.js';
import Notification from '../models/Notification.js';
import {
  FitnessPassport,
  GymWrappedSnapshot,
  LeagueStanding,
  MuscleFocus,
  PartnerPost,
  PersonalRecord,
  SmartLocker,
  StreakProfile,
  TrainerSwapRequest,
  UserAchievement,
  WorkoutReplay,
  WorkoutTrack,
} from '../models/PremiumModels.js';

const router = express.Router();

const toDateKey = (d = new Date()) => {
  const dt = new Date(d);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const addDaysKey = (dateKey, delta) => {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return toDateKey(dt);
};

const computeStreaks = (attendanceDocs = [], protectedDates = []) => {
  const activeDates = new Set([
    ...attendanceDocs.map((a) => a.date || toDateKey(a.checkIn)),
    ...(protectedDates || []),
  ]);
  if (!activeDates.size) {
    return { currentStreak: 0, longestStreak: 0, activeDaysCount: 0 };
  }

  const todayKey = toDateKey();
  const yesterdayKey = addDaysKey(todayKey, -1);
  let cursor = activeDates.has(todayKey) ? todayKey : activeDates.has(yesterdayKey) ? yesterdayKey : null;
  let currentStreak = 0;
  while (cursor && activeDates.has(cursor)) {
    currentStreak++;
    cursor = addDaysKey(cursor, -1);
  }

  const sorted = [...activeDates].sort();
  let longestStreak = 0;
  let run = 0;
  let prev = null;
  for (const key of sorted) {
    if (prev && addDaysKey(prev, 1) === key) {
      run++;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prev = key;
  }

  return { currentStreak, longestStreak, activeDaysCount: activeDates.size };
};

const getDivision = (points) => {
  if (points >= 1000) return { name: 'Titan', nextAt: null, color: '#F04452' };
  if (points >= 500) return { name: 'Platinum', nextAt: 1000, color: '#FFFFFF' };
  if (points >= 250) return { name: 'Gold', nextAt: 500, color: '#FACC15' };
  if (points >= 100) return { name: 'Silver', nextAt: 250, color: '#CBD5E1' };
  return { name: 'Bronze', nextAt: 100, color: '#FB923C' };
};

const ACHIEVEMENT_CATALOG = [
  { key: 'first_step', title: 'First Step', category: 'Consistency', description: 'Check in at the gym at least once', target: 1, metric: 'visits' },
  { key: 'iron_regular', title: 'Iron Regular', category: 'Consistency', description: 'Reach 10 gym visits', target: 10, metric: 'visits' },
  { key: 'streak_guardian', title: 'Streak Guardian', category: 'Consistency', description: 'Maintain a 3-day streak or use a shield', target: 3, metric: 'streakOrShield' },
  { key: 'plan_finisher', title: 'Plan Finisher', category: 'Strength', description: 'Complete at least 1 workout plan', target: 1, metric: 'completedWorkouts' },
  { key: 'pr_crusher', title: 'PR Crusher', category: 'Strength', description: 'Log your first Personal Record on the PR Wall', target: 1, metric: 'prs' },
  { key: 'clean_eater', title: 'Clean Eater', category: 'Nutrition', description: 'Confirm 5 scheduled diet meals', target: 5, metric: 'meals' },
  { key: 'locker_pro', title: 'Smart Organizer', category: 'Milestones', description: 'Use a Smart Locker reservation', target: 1, metric: 'lockers' },
  { key: 'squad_player', title: 'Squad Player', category: 'Community', description: 'Post or join a Workout Partner request', target: 1, metric: 'partners' },
];

const ensureLockersSeeded = async () => {
  const count = await SmartLocker.countDocuments();
  if (count > 0) return;
  const zones = ['Standard', 'Standard', 'USB Charging', 'VIP'];
  const docs = Array.from({ length: 12 }, (_, idx) => ({
    lockerNumber: `L-${String(idx + 1).padStart(2, '0')}`,
    zone: zones[Math.floor(idx / 3)] || 'Standard',
    status: 'available',
  }));
  await SmartLocker.insertMany(docs);
};

const ensureTracksSeeded = async () => {
  const count = await WorkoutTrack.countDocuments();
  if (count > 0) return;
  await WorkoutTrack.insertMany([
    { title: 'Crimson Sprint 140', artist: 'Gym Audio Lab', mood: 'HIIT', bpm: 140 },
    { title: 'Iron Tempo 128', artist: 'Gym Strength', mood: 'Heavy Lift', bpm: 128 },
    { title: 'Power Set 120', artist: 'Gym Strength', mood: 'Heavy Lift', bpm: 120 },
    { title: 'Endurance Pulse 132', artist: 'Gym Cardio', mood: 'Cardio', bpm: 132 },
    { title: 'Runner Cadence 150', artist: 'Gym Cardio', mood: 'Cardio', bpm: 150 },
    { title: 'Recovery Breathe 84', artist: 'Gym Zen', mood: 'Cool Down', bpm: 84 },
  ]);
};

const evaluateAndSyncAchievements = async (userId) => {
  const [visits, completedWorkouts, prs, meals, streakDoc, partnerPosts, lockerUsed] = await Promise.all([
    Attendance.countDocuments({ userId }),
    Workout.countDocuments({ $or: [{ clientId: userId }, { trainerId: userId }], status: 'Completed' }),
    PersonalRecord.countDocuments({ userId }),
    DietLog.countDocuments({ clientId: userId }),
    StreakProfile.findOne({ userId }),
    PartnerPost.countDocuments({ $or: [{ userId }, { matchedUsers: userId }] }),
    SmartLocker.countDocuments({ reservedBy: userId }),
  ]);

  const attDocs = await Attendance.find({ userId }).select('date checkIn');
  const { longestStreak } = computeStreaks(attDocs, streakDoc?.protectedDates || []);
  const streakOrShield = Math.max(longestStreak, (streakDoc?.protectedDates?.length || 0) > 0 ? 3 : 0);

  const metricMap = {
    visits,
    completedWorkouts,
    prs,
    meals,
    streakOrShield,
    partners: partnerPosts,
    lockers: lockerUsed,
  };

  const existing = await UserAchievement.find({ userId });
  const existingMap = new Map(existing.map((e) => [e.badgeKey, e]));
  const toInsert = [];

  for (const item of ACHIEVEMENT_CATALOG) {
    const val = metricMap[item.metric] || 0;
    if (val >= item.target && !existingMap.has(item.key)) {
      toInsert.push({ userId, badgeKey: item.key, unlockedAt: new Date() });
    }
  }
  if (toInsert.length) {
    await UserAchievement.insertMany(toInsert, { ordered: false }).catch(() => {});
  }

  const allUserBadges = await UserAchievement.find({ userId });
  const badgeMap = new Map(allUserBadges.map((b) => [b.badgeKey, b]));

  return ACHIEVEMENT_CATALOG.map((item) => {
    const current = metricMap[item.metric] || 0;
    const unlockedDoc = badgeMap.get(item.key);
    return {
      ...item,
      current,
      progressPct: Math.min(100, Math.round((current / item.target) * 100)),
      unlocked: Boolean(unlockedDoc),
      pinned: Boolean(unlockedDoc?.pinned),
      unlockedAt: unlockedDoc?.unlockedAt || null,
    };
  });
};

// 1. FITNESS PASSPORT
router.get('/passport', auth, async (req, res) => {
  try {
    const targetId = (['owner', 'trainer'].includes(req.user.role) && req.query.userId)
      ? req.query.userId
      : req.user.id;
    const u = await User.findById(targetId).select('-password');
    if (!u) return res.status(404).json({ message: 'User not found' });

    let passport = await FitnessPassport.findOne({ userId: u._id });
    if (!passport) {
      const codeSuffix = u.memberId || u.trainerCode || String(u._id).slice(-4).toUpperCase();
      passport = await FitnessPassport.create({
        userId: u._id,
        passportCode: `GYM-PASS-${codeSuffix}`,
      });
    }

    const [visits, completedWorkouts, prs, meals] = await Promise.all([
      Attendance.countDocuments({ userId: u._id }),
      Workout.countDocuments({ $or: [{ clientId: u._id }, { trainerId: u._id }], status: 'Completed' }),
      PersonalRecord.countDocuments({ userId: u._id }),
      DietLog.countDocuments({ clientId: u._id }),
    ]);

    const qrPayload = JSON.stringify({
      passportCode: passport.passportCode,
      name: u.name,
      role: u.role,
      code: u.memberId || u.trainerCode || 'OWNER',
      branch: passport.homeBranch,
    });
    const qrDataUrl = await QRCode.toDataURL(qrPayload, { margin: 1, width: 200 });

    const stamps = [
      { id: 'member', label: 'Verified Member', earned: true },
      { id: 'first_visit', label: '1st Check-in', earned: visits >= 1 },
      { id: 'five_visits', label: '5 Visits', earned: visits >= 5 },
      { id: 'workout_done', label: 'Workout Finisher', earned: completedWorkouts >= 1 },
      { id: 'pr_setter', label: 'PR Setter', earned: prs >= 1 },
      { id: 'diet_pro', label: 'Diet Consistent', earned: meals >= 3 },
    ];

    res.json({
      passport,
      user: {
        _id: u._id,
        name: u.name,
        role: u.role,
        memberId: u.memberId,
        trainerCode: u.trainerCode,
        plan: u.plan,
        expiryDate: u.expiryDate,
        createdAt: u.createdAt,
      },
      stats: { visits, completedWorkouts, prs, meals },
      stamps,
      qrDataUrl,
    });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Could not load fitness passport' });
  }
});

router.patch('/passport', auth, async (req, res) => {
  try {
    const { homeBranch, fitnessGoal, bloodGroup, emergencyContact, bio } = req.body || {};
    const u = await User.findById(req.user.id).select('memberId trainerCode');
    const codeSuffix = u?.memberId || u?.trainerCode || String(req.user.id).slice(-4).toUpperCase();
    const passport = await FitnessPassport.findOneAndUpdate(
      { userId: req.user.id },
      {
        $set: {
          ...(homeBranch !== undefined ? { homeBranch: String(homeBranch).trim() || 'GYM Main' } : {}),
          ...(fitnessGoal !== undefined ? { fitnessGoal: String(fitnessGoal).trim() } : {}),
          ...(bloodGroup !== undefined ? { bloodGroup: String(bloodGroup).trim() } : {}),
          ...(emergencyContact !== undefined ? { emergencyContact: String(emergencyContact).trim() } : {}),
          ...(bio !== undefined ? { bio: String(bio).trim() } : {}),
        },
        $setOnInsert: { userId: req.user.id, passportCode: `GYM-PASS-${codeSuffix}` },
      },
      { upsert: true, new: true }
    );
    res.json({ passport });
  } catch {
    res.status(400).json({ message: 'Could not update fitness passport' });
  }
});

// 2. MUSCLE MAP EXPLORER
router.get('/muscles', auth, async (req, res) => {
  const [focuses, workouts] = await Promise.all([
    MuscleFocus.find({ userId: req.user.id }).sort({ updatedAt: -1 }).lean(),
    Workout.find(
      req.user.role === 'client'
        ? { clientId: req.user.id }
        : req.user.role === 'trainer'
          ? { trainerId: req.user.id }
          : {}
    ).select('title day sets details status').limit(30).lean(),
  ]);
  res.json({ focuses, workouts });
});

router.put('/muscles/:muscleId', auth, async (req, res) => {
  const { muscleName, targetLevel = 'Priority', note = '' } = req.body || {};
  if (!muscleName?.trim()) return res.status(400).json({ message: 'Muscle name is required' });
  const doc = await MuscleFocus.findOneAndUpdate(
    { userId: req.user.id, muscleId: req.params.muscleId },
    {
      $set: {
        muscleName: muscleName.trim(),
        targetLevel: ['Light', 'Moderate', 'Priority'].includes(targetLevel) ? targetLevel : 'Priority',
        note: String(note || '').trim(),
      },
    },
    { upsert: true, new: true }
  );
  res.json({ focus: doc });
});

router.delete('/muscles/:muscleId', auth, async (req, res) => {
  await MuscleFocus.deleteOne({ userId: req.user.id, muscleId: req.params.muscleId });
  res.json({ ok: true });
});

// 3. STREAK PROTECTION
router.get('/streak', auth, async (req, res) => {
  let profile = await StreakProfile.findOne({ userId: req.user.id });
  if (!profile) {
    profile = await StreakProfile.create({ userId: req.user.id });
  }
  const attDocs = await Attendance.find({ userId: req.user.id }).select('date checkIn').lean();
  const streaks = computeStreaks(attDocs, profile.protectedDates);
  const todayKey = toDateKey();
  const yesterdayKey = addDaysKey(todayKey, -1);
  const attendedDates = new Set(attDocs.map((a) => a.date || toDateKey(a.checkIn)));

  res.json({
    profile,
    ...streaks,
    todayKey,
    yesterdayKey,
    todayCovered: attendedDates.has(todayKey) || profile.protectedDates.includes(todayKey),
    yesterdayCovered: attendedDates.has(yesterdayKey) || profile.protectedDates.includes(yesterdayKey),
  });
});

router.post('/streak/protect', auth, async (req, res) => {
  const dateKey = String(req.body?.date || addDaysKey(toDateKey(), -1)).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return res.status(400).json({ message: 'Date must be in YYYY-MM-DD format' });
  }
  let profile = await StreakProfile.findOne({ userId: req.user.id });
  if (!profile) profile = await StreakProfile.create({ userId: req.user.id });

  if (profile.protectedDates.includes(dateKey)) {
    return res.status(409).json({ message: `${dateKey} is already protected` });
  }
  if (profile.shieldsRemaining < 1) {
    return res.status(400).json({ message: 'No streak shields remaining' });
  }

  profile.protectedDates.push(dateKey);
  profile.shieldsRemaining -= 1;
  profile.lastFreezeAt = new Date();
  await profile.save();

  const attDocs = await Attendance.find({ userId: req.user.id }).select('date checkIn').lean();
  res.json({
    message: `Streak protected for ${dateKey}`,
    profile,
    ...computeStreaks(attDocs, profile.protectedDates),
  });
});

router.patch('/streak', auth, async (req, res) => {
  const { autoProtect, userId, addShields } = req.body || {};
  if (addShields !== undefined && ['owner', 'trainer'].includes(req.user.role)) {
    const target = userId || req.user.id;
    const profile = await StreakProfile.findOneAndUpdate(
      { userId: target },
      { $inc: { shieldsRemaining: Math.max(1, Number(addShields) || 1) } },
      { upsert: true, new: true }
    );
    return res.json({ profile, message: 'Streak shield granted' });
  }
  const profile = await StreakProfile.findOneAndUpdate(
    { userId: req.user.id },
    { $set: { autoProtect: Boolean(autoProtect) } },
    { upsert: true, new: true }
  );
  res.json({ profile });
});

// 4. GYM LEAGUE SYSTEM
router.get('/league', auth, async (req, res) => {
  const members = await User.find({ role: 'client' }).select('name memberId plan').lean();
  const memberIds = members.map((m) => m._id);

  const [standings, attCounts, wkCounts, dietCounts, prCounts] = await Promise.all([
    LeagueStanding.find({ userId: { $in: memberIds } }).lean(),
    Attendance.aggregate([{ $match: { userId: { $in: memberIds } } }, { $group: { _id: '$userId', count: { $sum: 1 } } }]),
    Workout.aggregate([{ $match: { clientId: { $in: memberIds }, status: 'Completed' } }, { $group: { _id: '$clientId', count: { $sum: 1 } } }]),
    DietLog.aggregate([{ $match: { clientId: { $in: memberIds } } }, { $group: { _id: '$clientId', count: { $sum: 1 } } }]),
    PersonalRecord.aggregate([{ $match: { userId: { $in: memberIds } } }, { $group: { _id: '$userId', count: { $sum: 1 } } }]),
  ]);

  const mapById = (arr) => new Map(arr.map((r) => [String(r._id), r.count]));
  const standingMap = new Map(standings.map((s) => [String(s.userId), s]));
  const attMap = mapById(attCounts);
  const wkMap = mapById(wkCounts);
  const dietMap = mapById(dietCounts);
  const prMap = mapById(prCounts);

  const leaderboard = members
    .map((m) => {
      const id = String(m._id);
      const st = standingMap.get(id);
      const visits = attMap.get(id) || 0;
      const completed = wkMap.get(id) || 0;
      const meals = dietMap.get(id) || 0;
      const prs = prMap.get(id) || 0;
      const bonus = st?.bonusPoints || 0;
      const points = visits * 20 + completed * 30 + meals * 10 + prs * 25 + bonus;
      const division = getDivision(points);
      return {
        userId: m._id,
        name: m.name,
        memberId: m.memberId,
        handle: st?.handle || m.name,
        points,
        division: division.name,
        divisionColor: division.color,
        nextAt: division.nextAt,
        breakdown: { visits, completed, meals, prs, bonus },
      };
    })
    .sort((a, b) => b.points - a.points)
    .map((entry, idx) => ({ ...entry, rank: idx + 1 }));

  const myStanding = leaderboard.find((l) => String(l.userId) === req.user.id) || null;
  res.json({ leaderboard, myStanding });
});

router.post('/league/join', auth, async (req, res) => {
  const handle = String(req.body?.handle || '').trim();
  const doc = await LeagueStanding.findOneAndUpdate(
    { userId: req.user.id },
    { $set: { ...(handle ? { handle } : {}) }, $setOnInsert: { userId: req.user.id } },
    { upsert: true, new: true }
  );
  res.json({ standing: doc, message: 'League profile updated' });
});

router.post('/league/bonus', auth, allow('owner', 'trainer'), async (req, res) => {
  const { userId, points = 25 } = req.body || {};
  if (!userId) return res.status(400).json({ message: 'Select a member' });
  const delta = Math.max(1, Math.min(500, Number(points) || 25));
  const doc = await LeagueStanding.findOneAndUpdate(
    { userId },
    { $inc: { bonusPoints: delta } },
    { upsert: true, new: true }
  );
  res.json({ standing: doc, message: `Awarded +${delta} league XP` });
});

// 5. WORKOUT REPLAY
router.get('/replays', auth, async (req, res) => {
  const workoutFilter = req.user.role === 'client'
    ? { clientId: req.user.id }
    : req.user.role === 'trainer'
      ? { trainerId: req.user.id }
      : {};
  const replayFilter = req.user.role === 'owner' ? {} : { userId: req.user.id };

  const [replays, workouts] = await Promise.all([
    WorkoutReplay.find(replayFilter).populate('userId', 'name memberId').sort({ replayedAt: -1 }).limit(30),
    Workout.find(workoutFilter).populate('clientId', 'name memberId').sort({ createdAt: -1 }).limit(30),
  ]);
  res.json({ replays, workouts });
});

router.post('/replays', auth, async (req, res) => {
  const { workoutId, title, durationMinutes = 25, completedSteps = 1, totalSteps = 1, effortRating = 4, notes = '' } = req.body || {};
  if (!title?.trim()) return res.status(400).json({ message: 'Workout title is required' });

  const replay = await WorkoutReplay.create({
    userId: req.user.id,
    workoutId: workoutId || undefined,
    title: title.trim(),
    durationMinutes: Math.max(1, Number(durationMinutes) || 25),
    completedSteps: Math.max(0, Number(completedSteps) || 1),
    totalSteps: Math.max(1, Number(totalSteps) || 1),
    effortRating: Math.max(1, Math.min(5, Number(effortRating) || 4)),
    notes: String(notes || '').trim(),
    replayedAt: new Date(),
  });
  res.status(201).json({ replay, message: 'Workout replay saved' });
});

// 6. SMART LOCKER RESERVATION
router.get('/lockers', auth, async (req, res) => {
  await ensureLockersSeeded();
  await SmartLocker.updateMany(
    { status: 'reserved', expiresAt: { $ne: null, $lt: new Date() } },
    { $set: { status: 'available', reservedBy: null, pinCode: '', reservedAt: null, expiresAt: null, note: '' } }
  );
  const lockers = await SmartLocker.find()
    .populate('reservedBy', 'name role memberId trainerCode')
    .sort({ lockerNumber: 1 });
  res.json({ lockers });
});

router.post('/lockers/:id/reserve', auth, async (req, res) => {
  const locker = await SmartLocker.findById(req.params.id);
  if (!locker) return res.status(404).json({ message: 'Locker not found' });
  if (locker.status !== 'available') {
    return res.status(409).json({ message: `Locker ${locker.lockerNumber} is not available` });
  }
  const existingMine = await SmartLocker.findOne({ reservedBy: req.user.id, status: 'reserved' });
  if (existingMine && req.user.role !== 'owner') {
    return res.status(409).json({ message: `You already reserved ${existingMine.lockerNumber}. Release it first.` });
  }

  const hours = Math.max(1, Math.min(12, Number(req.body?.hours) || 2));
  const pinCode = String(req.body?.pinCode || '').replace(/\D/g, '').slice(0, 4)
    || String(Math.floor(1000 + Math.random() * 9000));

  locker.status = 'reserved';
  locker.reservedBy = req.user.id;
  locker.pinCode = pinCode;
  locker.reservedAt = new Date();
  locker.expiresAt = new Date(Date.now() + hours * 3600 * 1000);
  locker.note = String(req.body?.note || '').trim();
  await locker.save();

  const populated = await SmartLocker.findById(locker._id).populate('reservedBy', 'name role memberId trainerCode');
  res.json({ locker: populated, message: `Locker ${locker.lockerNumber} reserved (PIN ${pinCode})` });
});

router.post('/lockers/:id/release', auth, async (req, res) => {
  const locker = await SmartLocker.findById(req.params.id);
  if (!locker) return res.status(404).json({ message: 'Locker not found' });
  if (req.user.role !== 'owner' && String(locker.reservedBy) !== req.user.id) {
    return res.status(403).json({ message: 'You can only release your own locker' });
  }
  locker.status = 'available';
  locker.reservedBy = null;
  locker.pinCode = '';
  locker.reservedAt = null;
  locker.expiresAt = null;
  locker.note = '';
  await locker.save();
  res.json({ locker, message: `Locker ${locker.lockerNumber} released` });
});

router.patch('/lockers/:id', auth, allow('owner'), async (req, res) => {
  const locker = await SmartLocker.findById(req.params.id);
  if (!locker) return res.status(404).json({ message: 'Locker not found' });
  const { status, zone } = req.body || {};
  if (status && ['available', 'maintenance'].includes(status)) {
    locker.status = status;
    if (status === 'maintenance') {
      locker.reservedBy = null;
      locker.pinCode = '';
      locker.reservedAt = null;
      locker.expiresAt = null;
    }
  }
  if (zone && ['Standard', 'USB Charging', 'VIP'].includes(zone)) {
    locker.zone = zone;
  }
  await locker.save();
  const populated = await SmartLocker.findById(locker._id).populate('reservedBy', 'name role memberId trainerCode');
  res.json({ locker: populated });
});

// 7. ACHIEVEMENT COLLECTION
router.get('/achievements', auth, async (req, res) => {
  const achievements = await evaluateAndSyncAchievements(req.user.id);
  res.json({
    achievements,
    unlockedCount: achievements.filter((a) => a.unlocked).length,
    totalCount: achievements.length,
  });
});

router.patch('/achievements/:badgeKey/pin', auth, async (req, res) => {
  const doc = await UserAchievement.findOne({ userId: req.user.id, badgeKey: req.params.badgeKey });
  if (!doc) return res.status(404).json({ message: 'Unlock this achievement before pinning' });
  if (!doc.pinned) {
    const pinnedCount = await UserAchievement.countDocuments({ userId: req.user.id, pinned: true });
    if (pinnedCount >= 3) {
      return res.status(400).json({ message: 'You can pin up to 3 badges' });
    }
  }
  doc.pinned = !doc.pinned;
  await doc.save();
  res.json({ badge: doc });
});

// 8. WORKOUT MUSIC ZONE
router.get('/music', auth, async (req, res) => {
  await ensureTracksSeeded();
  const tracks = await WorkoutTrack.find().populate('addedBy', 'name role').sort({ createdAt: -1 });
  res.json({ tracks });
});

router.post('/music', auth, async (req, res) => {
  const { title, artist, mood = 'Heavy Lift', bpm = 128, externalUrl = '' } = req.body || {};
  if (!title?.trim()) return res.status(400).json({ message: 'Track title is required' });
  const track = await WorkoutTrack.create({
    title: title.trim(),
    artist: String(artist || 'Member Mix').trim(),
    mood: ['HIIT', 'Heavy Lift', 'Cardio', 'Cool Down'].includes(mood) ? mood : 'Heavy Lift',
    bpm: Math.max(60, Math.min(200, Number(bpm) || 128)),
    externalUrl: String(externalUrl || '').trim(),
    addedBy: req.user.id,
  });
  const populated = await WorkoutTrack.findById(track._id).populate('addedBy', 'name role');
  res.status(201).json({ track: populated, message: 'Track added to Music Zone' });
});

router.post('/music/:id/like', auth, async (req, res) => {
  const track = await WorkoutTrack.findById(req.params.id);
  if (!track) return res.status(404).json({ message: 'Track not found' });
  const idx = track.likes.findIndex((id) => String(id) === req.user.id);
  if (idx >= 0) track.likes.splice(idx, 1);
  else track.likes.push(req.user.id);
  await track.save();
  res.json({ track });
});

router.delete('/music/:id', auth, async (req, res) => {
  const track = await WorkoutTrack.findById(req.params.id);
  if (!track) return res.status(404).json({ message: 'Track not found' });
  if (req.user.role !== 'owner' && String(track.addedBy) !== req.user.id) {
    return res.status(403).json({ message: 'Only the owner or creator can delete this track' });
  }
  await track.deleteOne();
  res.json({ ok: true });
});

// 9. TRAINER SWAP
router.get('/trainer-swap', auth, async (req, res) => {
  const filter = req.user.role === 'client'
    ? { clientId: req.user.id }
    : req.user.role === 'trainer'
      ? { $or: [{ currentTrainerId: req.user.id }, { requestedTrainerId: req.user.id }] }
      : {};

  const [trainers, requests] = await Promise.all([
    User.find({ role: 'trainer' }).select('name email phone specialty experience trainerCode').sort({ name: 1 }),
    TrainerSwapRequest.find(filter)
      .populate('clientId', 'name memberId email')
      .populate('currentTrainerId', 'name trainerCode specialty')
      .populate('requestedTrainerId', 'name trainerCode specialty')
      .sort({ createdAt: -1 })
      .limit(50),
  ]);
  res.json({ trainers, requests });
});

router.post('/trainer-swap', auth, allow('client'), async (req, res) => {
  const { requestedTrainerId, reason } = req.body || {};
  if (!requestedTrainerId || !reason?.trim()) {
    return res.status(400).json({ message: 'Please select a trainer and provide a reason' });
  }
  const [client, targetTrainer] = await Promise.all([
    User.findById(req.user.id).select('name trainerId'),
    User.findOne({ _id: requestedTrainerId, role: 'trainer' }).select('name'),
  ]);
  if (!targetTrainer) return res.status(404).json({ message: 'Selected trainer not found' });
  if (client?.trainerId && String(client.trainerId) === String(requestedTrainerId)) {
    return res.status(400).json({ message: 'This trainer is already assigned to you' });
  }
  const pending = await TrainerSwapRequest.findOne({ clientId: req.user.id, status: 'pending' });
  if (pending) {
    return res.status(409).json({ message: 'You already have a pending trainer swap request' });
  }

  const created = await TrainerSwapRequest.create({
    clientId: req.user.id,
    currentTrainerId: client?.trainerId || null,
    requestedTrainerId,
    reason: reason.trim(),
  });
  const populated = await TrainerSwapRequest.findById(created._id)
    .populate('clientId', 'name memberId email')
    .populate('currentTrainerId', 'name trainerCode specialty')
    .populate('requestedTrainerId', 'name trainerCode specialty');
  res.status(201).json({ request: populated, message: 'Trainer swap request sent to Owner' });
});

router.patch('/trainer-swap/:id', auth, async (req, res) => {
  const swap = await TrainerSwapRequest.findById(req.params.id);
  if (!swap) return res.status(404).json({ message: 'Swap request not found' });

  const { status, ownerNote = '' } = req.body || {};
  if (req.user.role === 'client') {
    if (String(swap.clientId) !== req.user.id || status !== 'cancelled' || swap.status !== 'pending') {
      return res.status(403).json({ message: 'You can only cancel your own pending request' });
    }
    swap.status = 'cancelled';
    await swap.save();
    return res.json({ request: swap, message: 'Request cancelled' });
  }

  if (req.user.role !== 'owner') {
    return res.status(403).json({ message: 'Only the owner can approve or decline trainer swaps' });
  }
  if (!['approved', 'declined'].includes(status)) {
    return res.status(400).json({ message: 'Status must be approved or declined' });
  }

  swap.status = status;
  swap.ownerNote = String(ownerNote || '').trim();
  swap.resolvedBy = req.user.id;
  swap.resolvedAt = new Date();
  await swap.save();

  if (status === 'approved') {
    await User.findByIdAndUpdate(swap.clientId, { trainerId: swap.requestedTrainerId });
    const newTrainer = await User.findById(swap.requestedTrainerId).select('name');
    await Notification.create({
      recipientId: swap.clientId,
      recipientRole: 'client',
      senderId: req.user.id,
      type: 'owner_message',
      title: 'Trainer Swap Approved',
      message: `Your trainer has been updated to ${newTrainer?.name || 'your requested trainer'}.${swap.ownerNote ? ` Note: ${swap.ownerNote}` : ''}`,
    });
  }

  const populated = await TrainerSwapRequest.findById(swap._id)
    .populate('clientId', 'name memberId email')
    .populate('currentTrainerId', 'name trainerCode specialty')
    .populate('requestedTrainerId', 'name trainerCode specialty');
  res.json({ request: populated, message: `Swap request ${status}` });
});

// 10. PERSONAL RECORD (PR) WALL
router.get('/prs', auth, async (req, res) => {
  const [myRecords, gymWall] = await Promise.all([
    PersonalRecord.find({ userId: req.user.id }).sort({ recordedAt: -1 }).limit(50).lean(),
    PersonalRecord.find()
      .populate('userId', 'name role memberId trainerCode')
      .sort({ value: -1, recordedAt: -1 })
      .limit(50)
      .lean(),
  ]);
  res.json({ myRecords, gymWall });
});

router.post('/prs', auth, async (req, res) => {
  const { exercise, value, unit = 'kg', notes = '', targetUserId } = req.body || {};
  if (!exercise?.trim() || value === undefined || Number.isNaN(Number(value)) || Number(value) <= 0) {
    return res.status(400).json({ message: 'Exercise name and positive value are required' });
  }
  const ownerOrTrainer = ['owner', 'trainer'].includes(req.user.role);
  const resolvedUserId = ownerOrTrainer && targetUserId ? targetUserId : req.user.id;

  const pr = await PersonalRecord.create({
    userId: resolvedUserId,
    exercise: exercise.trim(),
    value: Number(value),
    unit: String(unit || 'kg').trim(),
    notes: String(notes || '').trim(),
    verified: ownerOrTrainer,
    verifiedBy: ownerOrTrainer ? req.user.id : null,
    recordedAt: new Date(),
  });
  const populated = await PersonalRecord.findById(pr._id).populate('userId', 'name role memberId trainerCode');
  res.status(201).json({ pr: populated, message: `PR logged: ${pr.exercise} (${pr.value} ${pr.unit})` });
});

router.patch('/prs/:id/verify', auth, allow('owner', 'trainer'), async (req, res) => {
  const pr = await PersonalRecord.findByIdAndUpdate(
    req.params.id,
    { $set: { verified: true, verifiedBy: req.user.id } },
    { new: true }
  ).populate('userId', 'name role memberId trainerCode');
  if (!pr) return res.status(404).json({ message: 'PR not found' });
  res.json({ pr, message: 'PR verified' });
});

router.delete('/prs/:id', auth, async (req, res) => {
  const pr = await PersonalRecord.findById(req.params.id);
  if (!pr) return res.status(404).json({ message: 'PR not found' });
  if (req.user.role !== 'owner' && String(pr.userId) !== req.user.id) {
    return res.status(403).json({ message: 'You can only delete your own PR' });
  }
  await pr.deleteOne();
  res.json({ ok: true });
});

// 11. WORKOUT PARTNER CONNECT
router.get('/partners', auth, async (req, res) => {
  const posts = await PartnerPost.find({ status: { $ne: 'closed' } })
    .populate('userId', 'name role memberId trainerCode')
    .populate('matchedUsers', 'name memberId')
    .sort({ createdAt: -1 })
    .limit(40);
  res.json({ posts });
});

router.post('/partners', auth, async (req, res) => {
  const { workoutFocus, preferredTime, level = 'Intermediate', notes = '' } = req.body || {};
  if (!workoutFocus?.trim() || !preferredTime?.trim()) {
    return res.status(400).json({ message: 'Workout focus and preferred time are required' });
  }
  const post = await PartnerPost.create({
    userId: req.user.id,
    workoutFocus: workoutFocus.trim(),
    preferredTime: preferredTime.trim(),
    level: ['Beginner', 'Intermediate', 'Advanced'].includes(level) ? level : 'Intermediate',
    notes: String(notes || '').trim(),
  });
  const populated = await PartnerPost.findById(post._id)
    .populate('userId', 'name role memberId trainerCode')
    .populate('matchedUsers', 'name memberId');
  res.status(201).json({ post: populated, message: 'Partner request posted' });
});

router.post('/partners/:id/join', auth, async (req, res) => {
  const post = await PartnerPost.findById(req.params.id);
  if (!post) return res.status(404).json({ message: 'Partner post not found' });
  if (String(post.userId) === req.user.id) {
    return res.status(400).json({ message: 'This is your own post' });
  }
  const idx = post.matchedUsers.findIndex((id) => String(id) === req.user.id);
  if (idx >= 0) {
    post.matchedUsers.splice(idx, 1);
    if (!post.matchedUsers.length) post.status = 'open';
  } else {
    post.matchedUsers.push(req.user.id);
    post.status = 'matched';
  }
  await post.save();
  const populated = await PartnerPost.findById(post._id)
    .populate('userId', 'name role memberId trainerCode')
    .populate('matchedUsers', 'name memberId');
  res.json({ post: populated, message: idx >= 0 ? 'Left partner session' : 'Matched as workout partner!' });
});

router.delete('/partners/:id', auth, async (req, res) => {
  const post = await PartnerPost.findById(req.params.id);
  if (!post) return res.status(404).json({ message: 'Partner post not found' });
  if (req.user.role !== 'owner' && String(post.userId) !== req.user.id) {
    return res.status(403).json({ message: 'You can only close your own post' });
  }
  post.status = 'closed';
  await post.save();
  res.json({ ok: true });
});

// 12. MY GYM WRAPPED
const buildWrappedStats = async (user) => {
  const userId = user._id;
  const [attDocs, workouts, replays, meals, prs, streakDoc, achievements] = await Promise.all([
    Attendance.find({ userId }).sort({ checkIn: -1 }).lean(),
    Workout.find(user.role === 'trainer' ? { trainerId: userId } : { clientId: userId }).lean(),
    WorkoutReplay.find({ userId }).lean(),
    DietLog.countDocuments(user.role === 'trainer' ? { trainerId: userId } : { clientId: userId }),
    PersonalRecord.find({ userId }).sort({ value: -1 }).lean(),
    StreakProfile.findOne({ userId }).lean(),
    evaluateAndSyncAchievements(userId),
  ]);

  const dayCounts = {};
  for (const a of attDocs) {
    const dayName = new Date(a.checkIn).toLocaleDateString('en-US', { weekday: 'long' });
    dayCounts[dayName] = (dayCounts[dayName] || 0) + 1;
  }
  const favoriteDay = Object.entries(dayCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Monday';
  const { currentStreak, longestStreak } = computeStreaks(attDocs, streakDoc?.protectedDates || []);
  const completedWorkouts = workouts.filter((w) => w.status === 'Completed').length;
  const topPr = prs[0] ? `${prs[0].exercise}: ${prs[0].value} ${prs[0].unit}` : 'No PR logged yet';
  const totalReplayMinutes = replays.reduce((s, r) => s + Number(r.durationMinutes || 0), 0);
  const unlockedBadges = achievements.filter((a) => a.unlocked).length;

  let persona = 'Rising Challenger';
  if (prs.length >= 2) persona = 'Iron PR Crusher';
  else if (meals >= 5) persona = 'Nutrition Disciplinarian';
  else if (attDocs.length >= 10) persona = 'Consistency Titan';
  else if (completedWorkouts >= 2) persona = 'Routine Finisher';

  return {
    periodLabel: `${new Date().getFullYear()} Season`,
    persona,
    stats: {
      totalVisits: attDocs.length,
      favoriteDay,
      workoutsTotal: workouts.length,
      completedWorkouts,
      replaysCount: replays.length,
      totalReplayMinutes,
      mealsConfirmed: meals,
      prsCount: prs.length,
      topPr,
      currentStreak,
      longestStreak,
      unlockedBadges,
      totalBadges: achievements.length,
    },
  };
};

router.get('/wrapped', auth, async (req, res) => {
  const u = await User.findById(req.user.id).select('name role memberId trainerCode').lean();
  if (!u) return res.status(404).json({ message: 'User not found' });
  const [liveWrapped, snapshots] = await Promise.all([
    buildWrappedStats(u),
    GymWrappedSnapshot.find({ userId: u._id }).sort({ createdAt: -1 }).limit(5).lean(),
  ]);
  res.json({ userName: u.name, ...liveWrapped, snapshots });
});

router.post('/wrapped/snapshot', auth, async (req, res) => {
  const u = await User.findById(req.user.id).select('name role');
  if (!u) return res.status(404).json({ message: 'User not found' });
  const liveWrapped = await buildWrappedStats(u);
  const snapshot = await GymWrappedSnapshot.create({
    userId: u._id,
    periodLabel: liveWrapped.periodLabel,
    persona: liveWrapped.persona,
    stats: liveWrapped.stats,
  });
  res.status(201).json({ snapshot, message: 'Gym Wrapped snapshot saved' });
});

export default router;
