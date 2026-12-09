import express from 'express';
import { auth, allow } from '../middleware.js';
import { getDaysLeft, getLocalDateKey } from '../notifications.js';
import User from '../models/User.js';
import MembershipPlan from '../models/MembershipPlan.js';
import Attendance from '../models/Attendance.js';
import Workout from '../models/Workout.js';
import DietLog from '../models/DietLog.js';

const router = express.Router();

const parseDateBounds = (period = 'monthly', fromStr = '', toStr = '') => {
  const now = new Date();
  const end = toStr ? new Date(`${toStr}T23:59:59.999Z`) : new Date(now);
  end.setHours(23, 59, 59, 999);

  let start;
  if (fromStr) {
    start = new Date(`${fromStr}T00:00:00.000Z`);
  } else if (period === 'daily') {
    start = new Date(now);
    start.setHours(0, 0, 0, 0);
  } else if (period === 'weekly') {
    start = new Date(now);
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
  } else if (period === 'yearly') {
    start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
  } else if (period === 'all') {
    start = new Date(2000, 0, 1, 0, 0, 0, 0);
  } else {
    // default monthly (last 30 days)
    start = new Date(now);
    start.setDate(start.getDate() - 29);
    start.setHours(0, 0, 0, 0);
  }

  return {
    period,
    start,
    end,
    from: getLocalDateKey(start),
    to: getLocalDateKey(end),
  };
};

const inRange = (dateVal, start, end) => {
  if (!dateVal) return false;
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return false;
  return d >= start && d <= end;
};

const getMembershipStatus = (expiryDate) => {
  const days = getDaysLeft(expiryDate);
  if (days === null) return { status: 'Active', daysLeft: null };
  if (days < 0) return { status: 'Expired', daysLeft: days };
  if (days <= 7) return { status: 'Expiring Soon', daysLeft: days };
  return { status: 'Active', daysLeft: days };
};

router.get('/reports', auth, allow('owner'), async (req, res) => {
  try {
    const period = ['daily', 'weekly', 'monthly', 'yearly', 'all'].includes(req.query.period)
      ? req.query.period
      : 'monthly';
    const fromParam = String(req.query.from || '').trim();
    const toParam = String(req.query.to || '').trim();
    const bounds = parseDateBounds(period, fromParam, toParam);

    const [clients, trainers, plans, allAttendance, workouts, dietLogs] = await Promise.all([
      User.find({ role: 'client' })
        .select('-password')
        .populate('trainerId', 'name trainerCode specialty')
        .lean(),
      User.find({ role: 'trainer' }).select('-password').lean(),
      MembershipPlan.find().sort({ durationDays: 1 }).lean(),
      Attendance.find()
        .populate('userId', 'name role memberId trainerCode')
        .sort({ checkIn: -1 })
        .lean(),
      Workout.find()
        .populate('clientId', 'name memberId')
        .populate('trainerId', 'name trainerCode')
        .lean(),
      DietLog.find().select('clientId trainerId date confirmedAt').lean(),
    ]);

    const planById = new Map(plans.map((p) => [String(p._id), p]));
    const planByName = new Map(plans.map((p) => [p.name.toLowerCase(), p]));
    const resolvePlanDoc = (u) => {
      if (u.planId && planById.has(String(u.planId))) return planById.get(String(u.planId));
      if (u.plan && planByName.has(u.plan.toLowerCase())) return planByName.get(u.plan.toLowerCase());
      return null;
    };

    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const weekStart = new Date(now);
    weekStart.setDate(weekStart.getDate() - 6);
    weekStart.setHours(0, 0, 0, 0);
    const monthStart = new Date(now);
    monthStart.setDate(monthStart.getDate() - 29);
    monthStart.setHours(0, 0, 0, 0);

    // Filter attendance inside requested range
    const rangeAttendance = allAttendance.filter((a) => inRange(a.checkIn, bounds.start, bounds.end));
    const clientRangeAttendance = rangeAttendance.filter((a) => a.role !== 'trainer');
    const trainerRangeAttendance = rangeAttendance.filter((a) => a.role === 'trainer');

    // 1 & 3. Membership + Financial metrics from real User + MembershipPlan records
    let activeMembers = 0;
    let expiredMemberships = 0;
    let expiringSoon = 0;
    let newRegistrations = 0;
    let renewalsCount = 0;
    let totalRevenue = 0;
    let dailyRevenue = 0;
    let monthlyRevenue = 0;
    let pendingPayments = 0;

    const membershipRows = [];
    const financialTransactions = [];
    const planTypeStats = new Map();

    for (const p of plans) {
      planTypeStats.set(p.name, { planName: p.name, total: 0, active: 0, expired: 0, revenue: 0, price: p.price || 0 });
    }

    for (const c of clients) {
      const { status, daysLeft } = getMembershipStatus(c.expiryDate);
      const isExpired = status === 'Expired';
      if (isExpired) expiredMemberships++;
      else {
        activeMembers++;
        if (status === 'Expiring Soon') expiringSoon++;
      }

      const regDate = c.startDate || c.createdAt;
      if (inRange(c.createdAt, bounds.start, bounds.end)) newRegistrations++;

      const isRenewal = Boolean(
        c.startDate && c.createdAt && (new Date(c.startDate).getTime() - new Date(c.createdAt).getTime() > 86400000)
      );
      if (isRenewal && inRange(c.startDate, bounds.start, bounds.end)) renewalsCount++;

      const planDoc = resolvePlanDoc(c);
      const amount = Number(planDoc?.price || 0);
      const planName = c.plan || planDoc?.name || 'Unassigned';

      if (!planTypeStats.has(planName)) {
        planTypeStats.set(planName, { planName, total: 0, active: 0, expired: 0, revenue: 0, price: amount });
      }
      const typeBucket = planTypeStats.get(planName);
      typeBucket.total += 1;
      if (isExpired) typeBucket.expired += 1;
      else typeBucket.active += 1;

      const paymentStatus = isExpired ? 'Pending Renewal' : amount > 0 ? 'Paid' : 'No Fee';
      if (isExpired) {
        pendingPayments += amount;
      } else if (inRange(regDate, bounds.start, bounds.end)) {
        totalRevenue += amount;
        typeBucket.revenue += amount;
      }

      if (!isExpired && inRange(regDate, todayStart, now)) dailyRevenue += amount;
      if (!isExpired && inRange(regDate, monthStart, now)) monthlyRevenue += amount;

      const trainerName = typeof c.trainerId === 'object' ? c.trainerId?.name || 'Unassigned' : 'Unassigned';

      membershipRows.push({
        _id: c._id,
        name: c.name,
        memberId: c.memberId || '—',
        email: c.email,
        phone: c.phone || '—',
        plan: planName,
        amount,
        trainerName,
        startDate: c.startDate || c.createdAt,
        expiryDate: c.expiryDate || null,
        daysLeft,
        status,
        isRenewal,
      });

      financialTransactions.push({
        _id: c._id,
        name: c.name,
        memberId: c.memberId || '—',
        plan: planName,
        amount,
        date: regDate,
        expiryDate: c.expiryDate || null,
        paymentStatus,
        membershipStatus: status,
        trainerName,
      });
    }

    // Revenue Trend (last 6 months or daily in range)
    const revenueTrendMap = new Map();
    for (const c of clients) {
      const { status } = getMembershipStatus(c.expiryDate);
      if (status === 'Expired') continue;
      const refDate = new Date(c.startDate || c.createdAt);
      if (Number.isNaN(refDate.getTime()) || !inRange(refDate, bounds.start, bounds.end)) continue;
      const planDoc = resolvePlanDoc(c);
      const amt = Number(planDoc?.price || 0);
      const label = period === 'daily' || period === 'weekly'
        ? refDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
        : refDate.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
      const sortKey = period === 'daily' || period === 'weekly'
        ? getLocalDateKey(refDate)
        : `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}`;
      const existing = revenueTrendMap.get(sortKey) || { key: sortKey, label, amount: 0, count: 0 };
      existing.amount += amt;
      existing.count += 1;
      revenueTrendMap.set(sortKey, existing);
    }
    const revenueTrend = [...revenueTrendMap.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-10);

    // 2. Attendance Report (Daily/Weekly/Monthly + Present/Absent + Peak Hours)
    const dailyCount = allAttendance.filter((a) => inRange(a.checkIn, todayStart, now)).length;
    const weeklyCount = allAttendance.filter((a) => inRange(a.checkIn, weekStart, now)).length;
    const monthlyCount = allAttendance.filter((a) => inRange(a.checkIn, monthStart, now)).length;

    const memberAttendanceCount = new Map();
    const memberLastCheckIn = new Map();
    const hourCounts = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
    const dailyTrendMap = new Map();

    for (const a of rangeAttendance) {
      const d = new Date(a.checkIn);
      if (!Number.isNaN(d.getTime())) {
        hourCounts[d.getHours()].count += 1;
        const dKey = getLocalDateKey(d);
        const cur = dailyTrendMap.get(dKey) || { key: dKey, label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), count: 0 };
        cur.count += 1;
        dailyTrendMap.set(dKey, cur);
      }
      if (a.role !== 'trainer') {
        const uid = String(a.userId?._id || a.userId);
        memberAttendanceCount.set(uid, (memberAttendanceCount.get(uid) || 0) + 1);
        if (!memberLastCheckIn.has(uid) || new Date(a.checkIn) > new Date(memberLastCheckIn.get(uid))) {
          memberLastCheckIn.set(uid, a.checkIn);
        }
      }
    }

    const hourlyBreakdown = hourCounts
      .filter((h) => h.hour >= 5 && h.hour <= 22)
      .map((h) => ({
        hour: h.hour,
        label: `${h.hour % 12 || 12}${h.hour >= 12 ? 'PM' : 'AM'}`,
        count: h.count,
      }));
    const peakHour = [...hourlyBreakdown].sort((a, b) => b.count - a.count)[0] || null;
    const dailyTrend = [...dailyTrendMap.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-14);

    const attendanceMemberRows = clients.map((c) => {
      const id = String(c._id);
      const count = memberAttendanceCount.get(id) || 0;
      const { status } = getMembershipStatus(c.expiryDate);
      const trainerName = typeof c.trainerId === 'object' ? c.trainerId?.name || 'Unassigned' : 'Unassigned';
      return {
        _id: c._id,
        name: c.name,
        memberId: c.memberId || '—',
        plan: c.plan || 'Unassigned',
        membershipStatus: status,
        trainerName,
        attendanceCount: count,
        presenceStatus: count > 0 ? 'Present' : 'Absent',
        lastCheckIn: memberLastCheckIn.get(id) || null,
      };
    });

    const presentCount = attendanceMemberRows.filter((r) => r.presenceStatus === 'Present').length;
    const absentCount = attendanceMemberRows.length - presentCount;

    // 5. Trainer Report
    const trainerRows = trainers.map((t) => {
      const tid = String(t._id);
      const tAtt = trainerRangeAttendance.filter((a) => String(a.userId?._id || a.userId) === tid);
      const assigned = clients.filter((c) => String(c.trainerId?._id || c.trainerId) === tid);
      const tWorkouts = workouts.filter((w) => String(w.trainerId?._id || w.trainerId) === tid);
      const completedSessions = tWorkouts.filter((w) => w.status === 'Completed' || Number(w.progress || 0) >= 100).length;
      const avgProgress = tWorkouts.length
        ? Math.round(tWorkouts.reduce((s, w) => s + Number(w.progress || 0), 0) / tWorkouts.length)
        : 0;
      const { status } = getMembershipStatus(t.expiryDate);
      return {
        _id: t._id,
        name: t.name,
        trainerCode: t.trainerCode || '—',
        specialty: t.specialty || 'Coach',
        status,
        attendanceCount: tAtt.length,
        lastCheckIn: tAtt[0]?.checkIn || null,
        assignedMembers: assigned.length,
        totalSessions: tWorkouts.length,
        completedSessions,
        avgProgress,
      };
    });

    // 6. Member Progress Report
    const rangeDaysCount = Math.max(1, Math.round((bounds.end - bounds.start) / 86400000) + 1);
    const expectedVisits = Math.min(24, Math.max(1, Math.round(rangeDaysCount * 0.5)));

    const memberProgressRows = clients.map((c) => {
      const cid = String(c._id);
      const cWorkouts = workouts.filter((w) => String(w.clientId?._id || w.clientId) === cid);
      const completedWorkouts = cWorkouts.filter((w) => w.status === 'Completed' || Number(w.progress || 0) >= 100).length;
      const avgWorkoutProgress = cWorkouts.length
        ? Math.round(cWorkouts.reduce((s, w) => s + Number(w.progress || 0), 0) / cWorkouts.length)
        : 0;
      const attCount = memberAttendanceCount.get(cid) || 0;
      const consistencyPct = Math.min(100, Math.round((attCount / expectedVisits) * 100));
      const mealsConfirmed = dietLogs.filter((dl) => String(dl.clientId) === cid && inRange(dl.confirmedAt, bounds.start, bounds.end)).length;

      const currentW = typeof c.weight === 'number' ? c.weight : null;
      const goalW = typeof c.goalWeight === 'number' ? c.goalWeight : null;
      const weightDiff = currentW !== null && goalW !== null ? Number((currentW - goalW).toFixed(1)) : null;
      const weightProgressPct = currentW !== null && goalW !== null && Math.max(currentW, goalW) > 0
        ? Math.min(100, Math.round((Math.min(currentW, goalW) / Math.max(currentW, goalW)) * 100))
        : null;
      const goalCompletionPct = weightProgressPct !== null
        ? Math.round((avgWorkoutProgress + weightProgressPct) / 2)
        : avgWorkoutProgress;

      const { status } = getMembershipStatus(c.expiryDate);
      const trainerName = typeof c.trainerId === 'object' ? c.trainerId?.name || 'Unassigned' : 'Unassigned';

      return {
        _id: c._id,
        name: c.name,
        memberId: c.memberId || '—',
        trainerName,
        membershipStatus: status,
        currentWeight: currentW,
        goalWeight: goalW,
        weightDiff,
        workoutsTotal: cWorkouts.length,
        completedWorkouts,
        avgWorkoutProgress,
        attendanceCount: attCount,
        consistencyPct,
        mealsConfirmed,
        goalCompletionPct,
        lastActiveDate: memberLastCheckIn.get(cid) || c.updatedAt || c.createdAt,
      };
    });

    res.json({
      range: {
        period: bounds.period,
        from: bounds.from,
        to: bounds.to,
      },
      overview: {
        totalMembers: clients.length,
        activeMembers,
        expiredMemberships,
        expiringSoon,
        newRegistrations,
        totalTrainers: trainers.length,
        totalRevenue,
        pendingRevenue: pendingPayments,
      },
      attendanceReport: {
        totalCheckIns: clientRangeAttendance.length + trainerRangeAttendance.length,
        clientCheckIns: clientRangeAttendance.length,
        trainerCheckIns: trainerRangeAttendance.length,
        dailyCount,
        weeklyCount,
        monthlyCount,
        presentCount,
        absentCount,
        peakHour,
        hourlyBreakdown,
        dailyTrend,
        memberRows: attendanceMemberRows,
      },
      membershipReport: {
        activeCount: activeMembers,
        expiredCount: expiredMemberships,
        expiringCount: expiringSoon,
        renewalsCount,
        typeBreakdown: [...planTypeStats.values()],
        rows: membershipRows,
      },
      financialReport: {
        totalRevenue,
        dailyRevenue,
        monthlyRevenue,
        pendingPayments,
        revenueTrend,
        transactions: financialTransactions,
      },
      trainerReport: {
        rows: trainerRows,
      },
      memberProgressReport: {
        rows: memberProgressRows,
      },
      filtersMeta: {
        plans: [...new Set(clients.map((c) => c.plan).filter(Boolean).concat(plans.map((p) => p.name)))],
        trainers: trainers.map((t) => t.name),
      },
    });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Could not load MIS reports' });
  }
});

export default router;
