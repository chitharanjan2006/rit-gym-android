import React, { useState } from 'react';
import {
  Activity, AlertTriangle, ArrowUpRight, Bell, CalendarCheck, Check, CheckCircle2,
  Clock3, Crown, Dumbbell, Edit3, Mail, MessageCircle, Phone, Plus, ShieldCheck, Trash2, Trophy, Users, Utensils,
} from 'lucide-react';
import UpiPaymentBox from './UpiPaymentBox.jsx';
import {
  buildFollowUpDraft, buildWhatsAppUrl, dateDiff, DAYS, fmtDate, fmtTime, getStatusMeta,
  initials, isSameDay, openWhatsAppUrl, SPECIALTIES, toDateInput, WA_FOLLOWUP_STAGES, WORKOUT_STATUSES,
} from '../utils';
import { DietTimerBanner } from './Diet';
import {
  ClientTable, Field, Modal, PanelHeader, StatCard, StatusPill,
} from './Shared';

export function OwnerDashboard({ summary, clients, trainers, notices, attendance = [], setPage, onAddClient, onAddTrainer, onWhatsAppClient }) {
  const activeCount = summary?.activeMembers ?? clients.filter((c) => {
    const { days } = getStatusMeta(c.expiryDate);
    return days === null || days >= 0;
  }).length;
  const expiredCount = summary?.expiredMembers ?? clients.length - activeCount;
  const expiringCount = summary?.expiring ?? notices.filter((n) => n.days >= 0).length;

  const todayRows = attendance.filter((a) => isSameDay(a.checkIn));
  const clientToday = summary?.clientAttendanceToday ?? todayRows.filter((a) => a.role !== 'trainer').length;
  const trainerToday = summary?.trainerAttendanceToday ?? todayRows.filter((a) => a.role === 'trainer').length;

  const stats = [
    { label: 'Total clients', value: summary?.clients ?? clients.length, change: `${activeCount} active · ${expiredCount} expired`, icon: Users },
    { label: 'Total trainers', value: summary?.trainers ?? trainers.length, change: `${trainerToday} checked in today`, icon: Dumbbell },
    { label: 'Client attendance', value: clientToday, change: 'Checked in today', icon: CalendarCheck },
    { label: 'Expiring soon', value: expiringCount, change: 'Next 7 days', icon: Bell },
  ];

  return (
    <>
      <div className="quick-actions-bar">
        <button className="btn-primary" onClick={onAddClient} type="button">
          <Users size={16} /> + Add client
        </button>
        <button className="btn-outline" onClick={onAddTrainer} type="button">
          <Dumbbell size={16} /> + Add trainer
        </button>
      </div>

      <div className="stat-grid">
        {stats.map((s, i) => <StatCard item={s} index={i} key={s.label} />)}
      </div>

      <div className="dashboard-grid">
        <div className="panel">
          <PanelHeader title="Recent clients" subtitle="Latest registered members and IDs" action="All clients" onAction={() => setPage('Clients')} />
          <div className="mini-table">
            {clients.slice(0, 5).map((c) => (
              <div className="mini-row" key={c._id}>
                <div className="mini-avatar">{initials(c.name)}</div>
                <div className="mini-name">
                  <b>{c.name} · ID {c.memberId || '—'}</b>
                  <small>{c.plan || 'Membership'} · Expires {fmtDate(c.expiryDate)}</small>
                </div>
                <StatusPill expiryDate={c.expiryDate} />
              </div>
            ))}
            {!clients.length && <div className="empty-state">No clients added yet. Tap &ldquo;+ Add client&rdquo; above.</div>}
          </div>
        </div>

        <div className="panel">
          <PanelHeader title="Membership expiry alerts" subtitle="Expired or expiring within 7 days" action="Alerts" onAction={() => setPage('Notifications')} />
          <div className="alert-list">
            {notices.slice(0, 4).map((n) => (
              <div className="alert-row" key={n._id}>
                <div className={`alert-symbol ${n.days < 0 ? 'red' : n.days <= 3 ? 'orange' : 'yellow'}`}>
                  <AlertTriangle size={16} />
                </div>
                <div className="alert-info">
                  <b>{n.name} (ID {n.memberId || '—'})</b>
                  <small>{n.days < 0 ? 'Membership expired' : n.days === 0 ? 'Expires today' : `Expires in ${n.days} day${n.days === 1 ? '' : 's'}`}</small>
                </div>
                <StatusPill expiryDate={n.expiryDate} />
                {onWhatsAppClient && (
                  <button
                    className="icon-btn small wa-icon-btn"
                    onClick={() => onWhatsAppClient(n)}
                    type="button"
                    title="Send WhatsApp follow-up"
                  >
                    <MessageCircle size={14} />
                  </button>
                )}
              </div>
            ))}
            {!notices.length && <div className="empty-state">No memberships expiring soon.</div>}
          </div>
        </div>
      </div>

      <div className="panel">
        <PanelHeader title="Trainers" subtitle={`${trainers.length} registered trainer(s)`} action="Manage trainers" onAction={() => setPage('Trainers')} />
        <div className="team-list">
          {trainers.slice(0, 4).map((t) => {
            const count = clients.filter((c) => (c.trainerId?._id || c.trainerId) === t._id).length;
            return (
              <div className="team-row" key={t._id}>
                <div className="mini-avatar purple">{initials(t.name)}</div>
                <div className="mini-name">
                  <b>{t.name} · TID {t.trainerCode || '—'}</b>
                  <small>{t.specialty || 'Coach'}{t.expiryDate ? ` · Expires ${fmtDate(t.expiryDate)}` : ''}</small>
                </div>
                {t.expiryDate ? <StatusPill expiryDate={t.expiryDate} /> : <span className="team-clients">{count} clients</span>}
              </div>
            );
          })}
          {!trainers.length && <div className="empty-state">No trainers registered yet.</div>}
        </div>
      </div>
    </>
  );
}

const WORKOUT_STATUS_LABELS = {
  Planned: 'Not Started',
  'In Progress': 'In Progress',
  Completed: 'Completed',
};

export function TrainerDashboard({
  clients = [],
  workouts = [],
  notices = [],
  onAddWorkout,
  onEditWorkout,
  onAddDiet,
  onWhatsAppClient,
  setPage,
}) {
  const activeClients = clients.filter((c) => {
    const { days } = getStatusMeta(c.expiryDate);
    return days === null || days >= 0;
  }).length;
  const completedWorkouts = workouts.filter((w) => w.status === 'Completed' || Number(w.progress || 0) >= 100).length;
  const inProgressWorkouts = workouts.filter((w) => w.status === 'In Progress' || (Number(w.progress || 0) > 0 && Number(w.progress || 0) < 100)).length;

  return (
    <>
      <div className="quick-actions-bar">
        {onAddWorkout && (
          <button className="btn-primary" onClick={onAddWorkout} type="button">
            <Plus size={16} /> Add Workout
          </button>
        )}
        {onAddDiet && (
          <button className="btn-outline" onClick={onAddDiet} type="button">
            <Utensils size={16} /> Schedule Meal
          </button>
        )}
      </div>

      <div className="stat-grid">
        <StatCard item={{ label: 'My clients', value: clients.length, change: `${activeClients} active`, icon: Users }} index={0} />
        <StatCard item={{ label: 'Workouts', value: workouts.length, change: `${completedWorkouts} completed`, icon: Dumbbell }} index={1} />
        <StatCard item={{ label: 'Doing now', value: inProgressWorkouts, change: 'In progress', icon: Activity }} index={2} />
        <StatCard item={{ label: 'Expiring soon', value: notices.length, change: 'Need renewal', icon: Bell }} index={3} />
      </div>

      <div className="dashboard-grid">
        <div className="panel">
          <PanelHeader title="Client workouts" subtitle="Assigned workout plans for each client" action="All workouts" onAction={() => setPage('Workouts')} />
          {workouts.slice(0, 5).map((w) => {
            const statusText = WORKOUT_STATUS_LABELS[w.status] || w.status || 'Not Started';
            const isDone = w.status === 'Completed' || Number(w.progress || 0) >= 100;
            return (
              <div className="attendance-row" key={w._id}>
                <div className="workout-icon"><Dumbbell size={17} /></div>
                <div className="mini-name">
                  <b>{w.title} · {w.day || 'Weekly'}</b>
                  <small>
                    For: {w.clientId?.name || 'Client'} · {w.sets || '3 sets × 12 reps'}
                    {w.details ? ` · ${w.details}` : ''}
                  </small>
                </div>
                <span className={`status-pill ${isDone ? 'success' : w.status === 'In Progress' ? 'warning' : 'neutral'}`}>
                  {statusText}
                </span>
                {onEditWorkout && (
                  <button className="btn-outline small" onClick={() => onEditWorkout(w)} type="button">
                    Update
                  </button>
                )}
              </div>
            );
          })}
          {!workouts.length && (
            <div className="empty-state">No workouts created yet. Tap &ldquo;Add Workout&rdquo; above to start.</div>
          )}
        </div>

        <div className="panel">
          <PanelHeader title="My clients" subtitle="Clients currently assigned to you" action="All clients" onAction={() => setPage('Clients')} />
          {clients.slice(0, 5).map((c) => (
            <div className="team-row" key={c._id}>
              <div className="mini-avatar">{initials(c.name)}</div>
              <div className="mini-name">
                <b>{c.name} · ID {c.memberId || '—'}</b>
                <small>{c.plan || 'Membership'} · Expires {fmtDate(c.expiryDate)}</small>
              </div>
              <StatusPill expiryDate={c.expiryDate} />
            </div>
          ))}
          {!clients.length && <div className="empty-state">No clients assigned yet.</div>}
        </div>
      </div>

      <div className="panel">
        <PanelHeader title="Renewal reminders" subtitle="Clients whose plan is ending soon" action="Alerts" onAction={() => setPage('Notifications')} />
        {notices.slice(0, 4).map((n) => (
          <div className="alert-row" key={n._id}>
            <div className={`alert-symbol ${n.days < 0 ? 'red' : n.days <= 3 ? 'orange' : 'yellow'}`}>
              <AlertTriangle size={16} />
            </div>
            <div className="alert-info">
              <b>{n.name} (ID {n.memberId || '—'})</b>
              <small>{n.days < 0 ? 'Membership expired' : n.days === 0 ? 'Expires today' : `Expires in ${n.days} day${n.days === 1 ? '' : 's'}`}</small>
            </div>
            <StatusPill expiryDate={n.expiryDate} />
            {onWhatsAppClient && (
              <button
                className="icon-btn small wa-icon-btn"
                onClick={() => onWhatsAppClient(n)}
                type="button"
                title="Send WhatsApp follow-up"
              >
                <MessageCircle size={14} />
              </button>
            )}
          </div>
        ))}
        {!notices.length && <div className="empty-state">No upcoming client expiries.</div>}
      </div>
    </>
  );
}

export function ClientDashboard({ user, workouts = [], notifications = [], diets = [], nowMs, onConfirmMeal, busy, setPage }) {
  const { days } = getStatusMeta(user?.expiryDate);
  const trainer = typeof user?.trainerId === 'object' ? user.trainerId : null;
  const unreadAlerts = notifications.filter((n) => !n.read);

  const activeDiets = diets.filter((d) => d.active !== false);
  const confirmedMeals = activeDiets.filter((d) => d.confirmedToday).length;

  return (
    <>
      <DietTimerBanner diets={diets} nowMs={nowMs} onConfirm={onConfirmMeal} busy={busy} />

      <div className="quick-actions-bar">
        <button className="btn-primary" onClick={() => setPage('Workouts')} type="button">
          <Dumbbell size={16} /> My Workouts
        </button>
        <button className="btn-outline" onClick={() => setPage('Diet')} type="button">
          <Utensils size={16} /> My Diet
        </button>
        <button className="btn-outline" onClick={() => setPage('Trainer')} type="button">
          <Users size={16} /> My Trainer
        </button>
        <button className="btn-outline" onClick={() => setPage('Gym Hub')} type="button">
          <Trophy size={16} /> Gym Hub
        </button>
      </div>

      {unreadAlerts.length > 0 && (
        <div className="panel">
          <PanelHeader title="Notifications" subtitle={`${unreadAlerts.length} unread alert(s)`} action="View all" onAction={() => setPage('Notifications')} />
          {unreadAlerts.slice(0, 2).map((n) => (
            <div className="alert-row" key={n._id}>
              <div className={`alert-symbol ${n.urgent ? 'red' : 'yellow'}`}><Bell size={16} /></div>
              <div className="alert-info">
                <b>{n.title}</b>
                <small>{n.message}</small>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="stat-grid">
        <StatCard
          item={{
            label: 'Workouts',
            value: workouts.length,
            change: 'Assigned plans',
            icon: Dumbbell,
          }}
          index={0}
        />
        <StatCard
          item={{
            label: 'Meals today',
            value: `${confirmedMeals}/${activeDiets.length}`,
            change: 'Confirmed',
            icon: Utensils,
          }}
          index={1}
        />
        <StatCard
          item={{
            label: 'Weight',
            value: user?.weight ? `${user.weight} kg` : '—',
            change: user?.goalWeight ? `Goal ${user.goalWeight} kg` : 'Set in Profile',
            icon: Activity,
          }}
          index={2}
        />
        <StatCard
          item={{
            label: 'Alerts',
            value: unreadAlerts.length,
            change: 'Unread messages',
            icon: Bell,
          }}
          index={3}
        />
      </div>

      <div className="dashboard-grid">
        <div className="panel">
          <PanelHeader title="Workout plans" subtitle="Routines assigned by your trainer" action="View all" onAction={() => setPage('Workouts')} />
          {workouts.slice(0, 3).map((w) => {
            const statusText = WORKOUT_STATUS_LABELS[w.status] || w.status || 'Not Started';
            return (
              <div className="today-workout" key={w._id}>
                <div className="workout-icon"><Dumbbell size={18} /></div>
                <div>
                  <b>{w.title} ({w.day || 'Weekly'})</b>
                  <small>{w.sets || '3 sets of 12 reps'} · {statusText} ({Number(w.progress || 0)}%)</small>
                </div>
              </div>
            );
          })}
          {!workouts.length && <div className="empty-state">No workout plans assigned yet.</div>}
        </div>

        <div className="panel">
          <PanelHeader title="Assigned trainer" subtitle="Your coaching support" action="Trainer" onAction={() => setPage('Trainer')} />
          {trainer ? (
            <div className="coach-card">
              <div className="coach-avatar">{initials(trainer.name)}</div>
              <div>
                <b>{trainer.name} (TID {trainer.trainerCode || '—'})</b>
                <small>{trainer.specialty || 'Personal Trainer'}</small>
                <span className="coach-online"><i /> {trainer.phone || trainer.email}</span>
              </div>
            </div>
          ) : (
            <div className="empty-state">No trainer assigned yet.</div>
          )}
        </div>
      </div>

      <div className="compact-membership-bar">
        <div className="compact-membership-left">
          <div className="compact-membership-icon"><ShieldCheck size={16} /></div>
          <div>
            <b>{user?.plan || 'Gym'} Plan</b>
            <small>
              {days === null
                ? 'Active'
                : days < 0
                  ? `Ended ${Math.abs(days)}d ago`
                  : days === 0
                    ? 'Expires today'
                    : `${days} day${days === 1 ? '' : 's'} left`}
              {user?.expiryDate ? ` · Exp ${fmtDate(user.expiryDate)}` : ''}
            </small>
          </div>
        </div>
        <div className="compact-membership-right">
          <StatusPill expiryDate={user?.expiryDate} />
          <button className="btn-outline small" onClick={() => setPage('Membership')} type="button">
            Details <ArrowUpRight size={13} />
          </button>
        </div>
      </div>
    </>
  );
}

export function MembershipPage({ plans, clients, trainers, onAddPlan, onEditPlan, onDeletePlan, onViewClient, onEditClient, onSelectPlanForClient }) {
  return (
    <>
      <div className="plan-grid">
        {plans.map((plan, i) => (
          <div className="plan-card" key={plan._id}>
            <div className="plan-icon"><ShieldCheck size={20} /></div>
            <span className="plan-index">0{i + 1}</span>
            <h3>{plan.name}</h3>
            <p>{plan.description || `${plan.durationDays} days membership access`}</p>
            <div className="plan-duration">
              {plan.durationLabel} {plan.price ? `· ₹${plan.price}` : ''}
            </div>
            <div className="plan-actions">
              <button className="btn-outline small" style={{ flex: 1 }} onClick={() => onSelectPlanForClient(plan)} type="button">
                + Add client
              </button>
              <button className="icon-btn small" onClick={() => onEditPlan(plan)} title="Edit plan" type="button">
                <Edit3 size={14} />
              </button>
              <button className="icon-btn small danger-hover" onClick={() => onDeletePlan(plan)} title="Delete plan" type="button">
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
      {!plans.length && (
        <div className="panel">
          <div className="empty-state">
            No membership plans yet.{' '}
            <button className="text-action" onClick={onAddPlan} type="button">Create plan</button>
          </div>
        </div>
      )}
      <div className="panel">
        <PanelHeader title="Member plans &amp; expiry" subtitle="Manage member plans and expiry dates" />
        <ClientTable clients={clients} trainers={trainers} onView={onViewClient} onEdit={onEditClient} />
      </div>
    </>
  );
}

export function OwnerSubscriptionPage({ clientsCount = 0, subscription = {}, onRequestUpgrade, busy }) {
  const freeLimit = Math.max(1, Number(subscription?.freeClientLimit || 20));
  const active = Boolean(subscription?.active);
  const amount = subscription?.amount;
  const hasAmount = amount !== null && amount !== undefined && amount !== '' && Number(amount) > 0;
  const days = Number(subscription?.durationDays || 30);
  const pct = active ? 100 : Math.min(100, Math.round((clientsCount / freeLimit) * 100));
  const limitReached = !active && clientsCount >= freeLimit;
  const isPending = !active && subscription?.requestStatus === 'pending';
  const hasUpiDetails = Boolean(subscription?.upiId || subscription?.upiNumber);
  const [transactionId, setTransactionId] = useState('');
  const [note, setNote] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    onRequestUpgrade?.({
      transactionId: transactionId.trim(),
      note: note.trim(),
    });
    setTransactionId('');
    setNote('');
  };

  return (
    <div className="membership-detail">
      <div className="membership-hero-card">
        <div className="card-label">
          OWNER PORTAL SUBSCRIPTION <Crown size={17} />
        </div>
        <h2>{active ? (subscription?.planName || 'Owner Unlimited Pro') : 'Free Tier (Up to 20 Clients)'}</h2>
        <p>
          {active
            ? 'Unlimited client capacity unlocked for your gym portal.'
            : `You can add up to ${freeLimit} clients on the free tier. Upgrade to add more than ${freeLimit} clients.`}
        </p>
        <div className="membership-count">
          {active ? 'UNLIMITED' : `${clientsCount} / ${freeLimit}`}
          {!active && <small>free clients used</small>}
        </div>
        <div className="membership-track"><span style={{ width: `${pct}%` }} /></div>
        <div className="membership-foot">
          <span>
            {active
              ? `Valid until ${fmtDate(subscription?.expiresAt)}`
              : limitReached
                ? `Limit reached (${clientsCount}/${freeLimit}) — Upgrade required to add more clients`
                : `${Math.max(0, freeLimit - clientsCount)} free client slots remaining`}
          </span>
          <span className={`status-pill ${active ? 'success' : isPending ? 'warning' : limitReached ? 'danger' : 'neutral'}`}>
            {active ? 'Pro Active' : isPending ? 'Pending Approval' : limitReached ? 'Upgrade Needed' : 'Free Tier'}
          </span>
        </div>
      </div>

      <div className="panel">
        <PanelHeader
          title={subscription?.planName || 'Owner Unlimited Pro'}
          subtitle="Pricing and activation rules are managed centrally by Super Admin"
        />
        <div className="detail-grid" style={{ marginBottom: 14 }}>
          <div>
            <small>Subscription Amount</small>
            <b>{hasAmount ? `₹${amount}` : 'Set by Super Admin'}</b>
          </div>
          <div>
            <small>Billing Cycle</small>
            <b>{days} day{days === 1 ? '' : 's'}</b>
          </div>
          <div>
            <small>Client Limit After Upgrade</small>
            <b>Unlimited Clients</b>
          </div>
          <div>
            <small>Free Client Quota</small>
            <b>{freeLimit} Clients</b>
          </div>
        </div>

        {!active && (
          <UpiPaymentBox
            upiId={subscription?.upiId || ''}
            upiNumber={subscription?.upiNumber || ''}
            payeeName={subscription?.payeeName || 'Super Admin'}
            amount={hasAmount ? amount : null}
            instructions={subscription?.paymentInstructions || ''}
            transactionNote={`Owner Pro (${subscription?.planName || 'Unlimited'})`}
            title="Pay Super Admin via UPI"
            accentBadge="UPI SUBSCRIPTION PAY"
          />
        )}

        {isPending && subscription?.requestedTransactionId && (
          <div className="sa-vault-banner" style={{ marginTop: 12, marginBottom: 14 }}>
            <CheckCircle2 size={18} />
            <div>
              <b>Submitted UTR / Transaction ID: {subscription.requestedTransactionId}</b>
              <small>Awaiting Super Admin verification &amp; activation.</small>
            </div>
          </div>
        )}

        {!active && (
          <form className="form-grid" style={{ marginTop: 14 }} onSubmit={handleSubmit}>
            <label className="field">
              <span>UPI Transaction ID / UTR {hasUpiDetails && !subscription?.autoApprove ? '*' : '(optional)'}</span>
              <input
                value={transactionId}
                onChange={(e) => setTransactionId(e.target.value)}
                required={hasUpiDetails && !subscription?.autoApprove}
                minLength={hasUpiDetails && !subscription?.autoApprove ? 4 : undefined}
                placeholder="Enter 12-digit UTR / UPI Ref ID after paying"
              />
            </label>
            <label className="field">
              <span>Upgrade Note (optional)</span>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional note for Super Admin"
              />
            </label>
            <div className="form-actions">
              <button className="btn-primary" disabled={busy} type="submit">
                <Crown size={15} />
                {busy
                  ? 'Submitting…'
                  : subscription?.autoApprove
                    ? `Activate ${hasAmount ? `(₹${amount})` : 'Pro Access'}`
                    : isPending
                      ? 'Resend UPI Proof & Request'
                      : `Submit UPI Payment & Request${hasAmount ? ` · ₹${amount}` : ''}`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export function ClientMembership({ user, gymWhatsapp }) {
  const { days } = getStatusMeta(user?.expiryDate);
  const trainerName = typeof user?.trainerId === 'object' ? user.trainerId?.name : 'Not assigned';
  const pct = days === null ? 100 : Math.max(5, Math.min(100, Math.round((Math.max(0, days) / 30) * 100)));

  return (
    <div className="membership-detail">
      <div className="membership-hero-card">
        <div className="card-label">CURRENT MEMBERSHIP <ShieldCheck size={17} /></div>
        <h2>{user?.plan || 'Gym'} Plan</h2>
        <p>Member ID: {user?.memberId || '—'}</p>
        <div className="membership-count">
          {days === null ? 'Active' : days < 0 ? 0 : days}
          {days !== null && <small>{days < 0 ? 'days overdue' : 'days remaining'}</small>}
        </div>
        <div className="membership-track"><span style={{ width: `${pct}%` }} /></div>
        <div className="membership-foot">
          <span>Valid until {fmtDate(user?.expiryDate)}</span>
          <StatusPill expiryDate={user?.expiryDate} />
        </div>
        {days !== null && days <= 7 && (
          <div className="wa-client-connect">
            <small>
              {user?.whatsappNumber || user?.phone
                ? `WhatsApp follow-ups connected: ${user.whatsappNumber || user.phone}`
                : 'Add your WhatsApp number in Profile to receive renewal follow-ups.'}
            </small>
            {gymWhatsapp && (
              <button
                className="btn-whatsapp small"
                type="button"
                onClick={() => openWhatsAppUrl(
                  buildWhatsAppUrl(
                    gymWhatsapp,
                    `Hi GYM, I'm ${user?.name || 'a member'} (Member ID ${user?.memberId || '—'}). My ${user?.plan || 'gym'} subscription ${days < 0 ? 'has ended' : 'is expiring soon'} and I'd like to renew.`
                  )
                )}
              >
                <MessageCircle size={14} /> Renew on WhatsApp
              </button>
            )}
          </div>
        )}
      </div>

      <div className="panel">
        <PanelHeader title="Membership details" subtitle="Active subscription information" />
        <div className="detail-grid">
          {[
            ['Member ID (3-digit)', user?.memberId || '—'],
            ['Plan type', user?.plan || 'Not set'],
            ['Start date', fmtDate(user?.startDate)],
            ['Expiry date', fmtDate(user?.expiryDate)],
            ['Assigned trainer', user?.trainerId ? trainerName : 'Not assigned'],
            ['Status', getStatusMeta(user?.expiryDate).label],
          ].map(([k, v]) => (
            <div key={k}><small>{k}</small><b>{v}</b></div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function MyTrainer({ user }) {
  const trainer = typeof user?.trainerId === 'object' ? user.trainerId : null;
  if (!trainer) {
    return (
      <div className="panel">
        <div className="empty-state">No personal trainer is assigned to your account yet. Contact the gym owner.</div>
      </div>
    );
  }
  return (
    <div className="panel trainer-profile">
      <div className="coach-avatar large">{initials(trainer.name)}</div>
      <div>
        <div className="eyebrow">ASSIGNED TRAINER · TID {trainer.trainerCode || '—'}</div>
        <h2>{trainer.name}</h2>
        <p>{trainer.specialty || 'Fitness & Conditioning Coach'}</p>
        <div className="trainer-meta">
          <span><Clock3 size={15} /> {trainer.experience || 'Certified coach'}</span>
        </div>
        <div className="contact-chips">
          {trainer.phone && <span><Phone size={14} /> {trainer.phone}</span>}
          {trainer.email && <span><Mail size={14} /> {trainer.email}</span>}
        </div>
      </div>
    </div>
  );
}

const calcExpiryFromPlan = (startStr, durationDays) => {
  const d = new Date(startStr || Date.now());
  d.setUTCDate(d.getUTCDate() + Number(durationDays || 30));
  return d.toISOString().slice(0, 10);
};

export function ClientFormModal({ initial, trainers, plans = [], onSave, onClose, busy }) {
  const editing = Boolean(initial?._id);
  const initialPlan = plans.find((p) => p.name === initial?.plan) || plans[0];
  const todayStr = new Date().toISOString().slice(0, 10);

  const [form, setForm] = useState({
    name: initial?.name || '',
    email: initial?.email || '',
    recoveryEmail: initial?.recoveryEmail || '',
    password: '',
    phone: initial?.phone || '',
    whatsappNumber: initial?.whatsappNumber || '',
    whatsappOptIn: initial?.whatsappOptIn !== false,
    age: initial?.age ?? '',
    weight: initial?.weight ?? '',
    goalWeight: initial?.goalWeight ?? '',
    plan: initial?.plan || initialPlan?.name || 'Monthly',
    planId: initial?.planId || initialPlan?._id || '',
    trainerId: initial?.trainerId?._id || initial?.trainerId || '',
    startDate: toDateInput(initial?.startDate) || todayStr,
    expiryDate: toDateInput(initial?.expiryDate) || calcExpiryFromPlan(todayStr, initialPlan?.durationDays || 30),
  });

  const handlePlanChange = (planName) => {
    const matched = plans.find((p) => p.name === planName);
    setForm((prev) => ({
      ...prev,
      plan: planName,
      planId: matched?._id || '',
      expiryDate: matched ? calcExpiryFromPlan(prev.startDate, matched.durationDays) : prev.expiryDate,
    }));
  };

  const handleStartChange = (startDate) => {
    const matched = plans.find((p) => p.name === form.plan);
    setForm((prev) => ({
      ...prev,
      startDate,
      expiryDate: matched && !editing ? calcExpiryFromPlan(startDate, matched.durationDays) : prev.expiryDate,
    }));
  };

  const submit = (e) => {
    e.preventDefault();
    onSave(form, initial?._id);
  };

  return (
    <Modal title={editing ? `Edit ${initial.name}` : 'Add new client'} close={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Full name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} required />
        {!editing && <Field label="Email address" type="email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} required />}
        {!editing && <Field label="Password (min 6 chars)" type="password" value={form.password} onChange={(v) => setForm({ ...form, password: v })} required minLength={6} />}
        <Field label="Phone number" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
        <Field label="WhatsApp number (if different)" value={form.whatsappNumber} onChange={(v) => setForm({ ...form, whatsappNumber: v })} placeholder="e.g. +91 9876543210" />
        <Field label="Recovery email (optional)" type="email" value={form.recoveryEmail} onChange={(v) => setForm({ ...form, recoveryEmail: v })} placeholder="member@gmail.com" />
        <label className="field">
          <span>Membership plan</span>
          <select value={form.plan} onChange={(e) => handlePlanChange(e.target.value)}>
            {(plans.length ? plans : [{ _id: 'm', name: 'Monthly' }]).map((p) => (
              <option key={p._id} value={p.name}>{p.name}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Assigned trainer</span>
          <select value={form.trainerId} onChange={(e) => setForm({ ...form, trainerId: e.target.value })}>
            <option value="">Not assigned</option>
            {trainers.map((t) => (
              <option key={t._id} value={t._id}>{t.name} (TID {t.trainerCode || '—'})</option>
            ))}
          </select>
        </label>
        <Field label="Start date" type="date" value={form.startDate} onChange={handleStartChange} />
        <Field label="Expiry date" type="date" value={form.expiryDate} onChange={(v) => setForm({ ...form, expiryDate: v })} />
        <Field label="Age" type="number" value={form.age} onChange={(v) => setForm({ ...form, age: v })} />
        <Field label="Weight (kg)" type="number" value={form.weight} onChange={(v) => setForm({ ...form, weight: v })} />
        <label className="field wide" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            checked={form.whatsappOptIn}
            onChange={(e) => setForm({ ...form, whatsappOptIn: e.target.checked })}
            style={{ width: 'auto' }}
          />
          <span>Send WhatsApp renewal follow-up when subscription ends</span>
        </label>
        <div className="form-actions">
          <button className="btn-outline" onClick={onClose} type="button">Cancel</button>
          <button className="btn-primary" disabled={busy} type="submit">
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Add client'} <ArrowUpRight size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function TrainerFormModal({ initial, plans = [], onSave, onClose, busy }) {
  const editing = Boolean(initial?._id);
  const initialPlan = plans.find((p) => p.name === initial?.plan) || plans[0];
  const todayStr = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    name: initial?.name || '',
    email: initial?.email || '',
    recoveryEmail: initial?.recoveryEmail || '',
    password: '',
    phone: initial?.phone || '',
    experience: initial?.experience || '3 years',
    specialty: initial?.specialty || SPECIALTIES[0],
    plan: initial?.plan || (!editing ? initialPlan?.name || 'Monthly' : ''),
    planId: initial?.planId || (!editing ? initialPlan?._id || '' : ''),
    startDate: toDateInput(initial?.startDate) || (!editing ? todayStr : ''),
    expiryDate: toDateInput(initial?.expiryDate) || (!editing ? calcExpiryFromPlan(todayStr, initialPlan?.durationDays || 30) : ''),
  });

  const handlePlanChange = (planName) => {
    const matched = plans.find((p) => p.name === planName);
    const baseStart = form.startDate || todayStr;
    setForm((prev) => ({
      ...prev,
      plan: planName,
      planId: matched?._id || '',
      startDate: planName ? baseStart : '',
      expiryDate: matched ? calcExpiryFromPlan(baseStart, matched.durationDays) : '',
    }));
  };

  const handleStartChange = (startDate) => {
    const matched = plans.find((p) => p.name === form.plan);
    setForm((prev) => ({
      ...prev,
      startDate,
      expiryDate: matched && !editing ? calcExpiryFromPlan(startDate, matched.durationDays) : prev.expiryDate,
    }));
  };

  const submit = (e) => {
    e.preventDefault();
    onSave(form, initial?._id);
  };

  return (
    <Modal title={editing ? `Edit ${initial.name}` : 'Add new trainer'} close={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Trainer name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} required />
        {!editing && <Field label="Email address" type="email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} required />}
        {!editing && <Field label="Password (min 6 chars)" type="password" value={form.password} onChange={(v) => setForm({ ...form, password: v })} required minLength={6} />}
        <Field label="Phone number" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
        <Field label="Recovery email (optional)" type="email" value={form.recoveryEmail} onChange={(v) => setForm({ ...form, recoveryEmail: v })} placeholder="trainer@gmail.com" />
        <Field label="Experience" value={form.experience} onChange={(v) => setForm({ ...form, experience: v })} />
        <label className="field">
          <span>Specialization</span>
          <select value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })}>
            {SPECIALTIES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Subscription plan</span>
          <select value={form.plan} onChange={(e) => handlePlanChange(e.target.value)}>
            <option value="">No expiry limit</option>
            {(plans.length ? plans : [{ _id: 'm', name: 'Monthly', durationDays: 30 }]).map((p) => (
              <option key={p._id} value={p.name}>{p.name}</option>
            ))}
          </select>
        </label>
        <Field label="Start date" type="date" value={form.startDate} onChange={handleStartChange} />
        <Field label="Expiry date" type="date" value={form.expiryDate} onChange={(v) => setForm({ ...form, expiryDate: v })} />
        <div className="form-actions">
          <button className="btn-outline" onClick={onClose} type="button">Cancel</button>
          <button className="btn-primary" disabled={busy} type="submit">
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Add trainer'} <Check size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PlanFormModal({ initial, onSave, onClose, busy }) {
  const editing = Boolean(initial?._id);
  const [form, setForm] = useState({
    name: initial?.name || '',
    durationDays: initial?.durationDays ?? 30,
    durationLabel: initial?.durationLabel || '1 month',
    price: initial?.price ?? 1500,
    description: initial?.description || '',
  });

  const submit = (e) => {
    e.preventDefault();
    onSave(form, initial?._id);
  };

  return (
    <Modal title={editing ? `Edit ${initial.name} plan` : 'Create membership plan'} close={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Plan name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} required />
        <Field label="Duration (days)" type="number" min={1} value={form.durationDays} onChange={(v) => setForm({ ...form, durationDays: v })} required />
        <Field label="Duration label" value={form.durationLabel} onChange={(v) => setForm({ ...form, durationLabel: v })} placeholder="e.g. 3 months" required />
        <Field label="Price (₹)" type="number" min={0} value={form.price} onChange={(v) => setForm({ ...form, price: v })} />
        <label className="field wide">
          <span>Description</span>
          <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Plan benefits and notes" />
        </label>
        <div className="form-actions">
          <button className="btn-outline" onClick={onClose} type="button">Cancel</button>
          <button className="btn-primary" disabled={busy} type="submit">
            {busy ? 'Saving…' : editing ? 'Save plan' : 'Create plan'} <Check size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function WorkoutFormModal({ clients, onSave, onClose, busy }) {
  const [form, setForm] = useState({
    clientId: clients[0]?._id || '',
    day: 'Monday',
    title: '',
    sets: '3 sets of 12 reps',
    details: '',
  });

  const submit = (e) => {
    e.preventDefault();
    onSave(form);
  };

  return (
    <Modal title="Add workout for client" close={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label className="field">
          <span>Client</span>
          <select value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} required>
            <option value="">Choose client</option>
            {clients.map((c) => <option key={c._id} value={c._id}>{c.name} (ID {c.memberId || '—'})</option>)}
          </select>
        </label>
        <label className="field">
          <span>Which day?</span>
          <select value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })}>
            {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
        <Field label="Workout name" value={form.title} onChange={(v) => setForm({ ...form, title: v })} placeholder="e.g. Chest & Arms" required />
        <Field label="How many sets &amp; reps?" value={form.sets} onChange={(v) => setForm({ ...form, sets: v })} placeholder="e.g. 3 sets of 12 reps" />
        <label className="field wide">
          <span>Exercises to do (separate with comma or new line)</span>
          <textarea
            value={form.details}
            onChange={(e) => setForm({ ...form, details: e.target.value })}
            placeholder="e.g. Warm-up walk 5 mins, Push-ups, Bench Press, Dumbbell Curls"
          />
        </label>
        <div className="form-actions">
          <button className="btn-outline" onClick={onClose} type="button">Cancel</button>
          <button className="btn-primary" disabled={busy || !clients.length} type="submit">
            {busy ? 'Saving…' : 'Save workout'} <Check size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function WorkoutProgressModal({ workout, onSave, onClose, busy }) {
  const [form, setForm] = useState({
    progress: workout?.progress ?? 0,
    status: workout?.status || 'Planned',
    progressNote: workout?.progressNote || '',
  });

  const pickStatus = (status) => {
    const suggestedProgress = status === 'Completed' ? 100 : status === 'Planned' ? 0 : Math.max(25, Number(form.progress) || 50);
    setForm((prev) => ({
      ...prev,
      status,
      progress: status === 'In Progress' && Number(prev.progress) === 100 ? 50 : suggestedProgress,
    }));
  };

  const submit = (e) => {
    e.preventDefault();
    onSave(workout._id, form);
  };

  return (
    <Modal title={`Update workout · ${workout.title}`} close={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <div className="field wide">
          <span>How is it going?</span>
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            {WORKOUT_STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                className={form.status === s ? 'btn-primary small' : 'btn-outline small'}
                onClick={() => pickStatus(s)}
              >
                {WORKOUT_STATUS_LABELS[s] || s}
              </button>
            ))}
          </div>
        </div>
        <div className="field wide">
          <span>How much is done? ({form.progress}%)</span>
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            {[0, 25, 50, 75, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                className={Number(form.progress) === pct ? 'btn-primary small' : 'btn-outline small'}
                onClick={() => setForm((prev) => ({
                  ...prev,
                  progress: pct,
                  status: pct === 100 ? 'Completed' : pct === 0 ? 'Planned' : 'In Progress',
                }))}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>
        <label className="field wide">
          <span>Simple note for client (optional)</span>
          <textarea
            value={form.progressNote}
            onChange={(e) => setForm({ ...form, progressNote: e.target.value })}
            placeholder="e.g. Great job! Ready to add 2 kg next session."
          />
        </label>
        <div className="form-actions">
          <button className="btn-outline" onClick={onClose} type="button">Cancel</button>
          <button className="btn-primary" disabled={busy} type="submit">
            {busy ? 'Saving…' : 'Save update'} <Check size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ProfileEditModal({ user, selfMode = false, onSave, onClose, busy }) {
  const [form, setForm] = useState({
    name: user?.name || '',
    recoveryEmail: user?.recoveryEmail || '',
    phone: user?.phone || '',
    whatsappNumber: user?.whatsappNumber || '',
    whatsappOptIn: user?.whatsappOptIn !== false,
    age: user?.age ?? '',
    weight: user?.weight ?? '',
    goalWeight: user?.goalWeight ?? '',
    specialty: user?.specialty || SPECIALTIES[0],
    experience: user?.experience || '',
  });

  const submit = (e) => {
    e.preventDefault();
    onSave(form, user._id);
  };

  return (
    <Modal title={selfMode ? 'Edit your profile' : `Update ${user?.name}`} close={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Full name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} required />
        <Field label="Recovery email (for forgot password)" type="email" value={form.recoveryEmail} onChange={(v) => setForm({ ...form, recoveryEmail: v })} placeholder="yourname@gmail.com" />
        <Field label="Phone number" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
        <Field label="WhatsApp number (optional)" value={form.whatsappNumber} onChange={(v) => setForm({ ...form, whatsappNumber: v })} placeholder="Defaults to phone number" />
        {(user?.role === 'client' || !selfMode) && (
          <>
            <Field label="Age" type="number" value={form.age} onChange={(v) => setForm({ ...form, age: v })} />
            <Field label="Current weight (kg)" type="number" value={form.weight} onChange={(v) => setForm({ ...form, weight: v })} />
            <Field label="Goal weight (kg)" type="number" value={form.goalWeight} onChange={(v) => setForm({ ...form, goalWeight: v })} />
            <label className="field wide" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={form.whatsappOptIn}
                onChange={(e) => setForm({ ...form, whatsappOptIn: e.target.checked })}
                style={{ width: 'auto' }}
              />
              <span>Enable WhatsApp renewal follow-up messages</span>
            </label>
          </>
        )}
        {user?.role === 'trainer' && (
          <>
            <Field label="Experience" value={form.experience} onChange={(v) => setForm({ ...form, experience: v })} />
            <label className="field wide">
              <span>Specialization</span>
              <select value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })}>
                {SPECIALTIES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </>
        )}
        <div className="form-actions">
          <button className="btn-outline" onClick={onClose} type="button">Cancel</button>
          <button className="btn-primary" disabled={busy} type="submit">
            {busy ? 'Saving…' : 'Save changes'} <Check size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function IdAttendanceModal({ role, action, onConfirm, onClose, busy, error }) {
  const isTrainer = role === 'trainer';
  const expectedLength = isTrainer ? 4 : 3;
  const [code, setCode] = useState('');

  const submit = (e) => {
    e.preventDefault();
    onConfirm(action, code.trim());
  };

  return (
    <Modal
      title={`${action === 'check-in' ? 'Check In' : 'Check Out'} · ${isTrainer ? 'Trainer ID' : 'Member ID'}`}
      close={onClose}
    >
      <form className="form-grid" onSubmit={submit}>
        <div className="field wide">
          <span>Enter your {expectedLength}-digit {isTrainer ? 'Trainer ID' : 'Member ID'}</span>
          <input
            type="text"
            inputMode="numeric"
            maxLength={expectedLength}
            placeholder={isTrainer ? 'e.g. 2481' : 'e.g. 427'}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            required
            autoFocus
          />
        </div>
        {error && <p className="error-text field wide">{error}</p>}
        <div className="form-actions">
          <button className="btn-outline" onClick={onClose} type="button">Cancel</button>
          <button className="btn-primary" disabled={busy || code.trim().length !== expectedLength} type="submit">
            {busy ? 'Verifying…' : action === 'check-in' ? 'Confirm Check In' : 'Confirm Check Out'} <Check size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function WhatsAppFollowUpModal({ client, initialItem, automated = false, onSend, onClose, busy }) {
  const days = dateDiff(client?.expiryDate);
  const defaultStage = initialItem?.stage
    || (days !== null && days < 0 ? (Math.abs(days) >= 7 ? 'followup_day7' : Math.abs(days) >= 3 ? 'followup_day3' : 'ended_day0') : 'expiring_soon');
  const [stage, setStage] = useState(defaultStage);
  const [message, setMessage] = useState(initialItem?.message || buildFollowUpDraft(client, defaultStage));
  const phone = client?.whatsappNumber || client?.phone || '';

  const handleStageChange = (nextStage) => {
    setStage(nextStage);
    setMessage(buildFollowUpDraft(client, nextStage));
  };

  const submit = (e, mode = 'auto') => {
    e.preventDefault();
    onSend({
      clientId: client._id,
      stage,
      message,
      mode,
      followupId: initialItem?.pendingFollowupId || undefined,
    });
  };

  return (
    <Modal title={`WhatsApp Follow-up · ${client?.name || 'Client'}`} close={onClose}>
      <form className="form-grid" onSubmit={(e) => submit(e, 'auto')}>
        <div className="field wide">
          <span>Client WhatsApp number</span>
          <input type="text" value={phone || 'No phone number saved — edit client first'} disabled />
        </div>
        <label className="field wide">
          <span>Follow-up stage</span>
          <select value={stage} onChange={(e) => handleStageChange(e.target.value)}>
            {WA_FOLLOWUP_STAGES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="field wide">
          <span>Follow-up message</span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            required
          />
        </label>
        <div className="form-actions">
          <button className="btn-outline" onClick={onClose} type="button">Cancel</button>
          {automated && (
            <button
              className="btn-outline"
              disabled={busy || !phone}
              type="button"
              onClick={(e) => submit(e, 'wa_link')}
            >
              Open WhatsApp App
            </button>
          )}
          <button className="btn-whatsapp" disabled={busy || !phone || !message.trim()} type="submit">
            <MessageCircle size={15} /> {busy ? 'Sending…' : automated ? 'Auto-Send & Log' : 'Open WhatsApp & Log'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
