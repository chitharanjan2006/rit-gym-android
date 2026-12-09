import React, { useEffect, useState } from 'react';
import { AlarmClock, BellRing, Check, CheckCircle2, Edit3, Plus, Search, Sparkles, Trash2, Utensils } from 'lucide-react';
import { fmtDate, fmtTime, formatTime12, getMealTimerState, initials } from '../utils';
import { Field, Modal, PanelHeader } from './Shared';

export function playDietAlertSound() {
  try {
    navigator.vibrate?.([200, 100, 200]);
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [660, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      const start = ctx.currentTime + i * 0.16;
      osc.start(start);
      osc.stop(start + 0.14);
    });
  } catch {
    // Ignore audio context restrictions before user interaction
  }
}

export function DietTimerBanner({ diets = [], nowMs: externalNowMs, onConfirm, busy }) {
  const [localNowMs, setLocalNowMs] = useState(() => Date.now());
  const nowMs = externalNowMs ?? localNowMs;
  const activePlans = diets.filter((d) => d.active !== false);
  const hasPendingUpcoming = activePlans.some(
    (d) => !d.confirmedToday && getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs).status === 'upcoming'
  );

  useEffect(() => {
    if (externalNowMs !== undefined || !hasPendingUpcoming) return undefined;
    const id = setInterval(() => setLocalNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [externalNowMs, hasPendingUpcoming]);

  if (!activePlans.length) return null;

  const dueMeal = activePlans.find((d) => getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs).status === 'due');
  const upcomingMeal = !dueMeal
    ? activePlans.find((d) => getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs).status === 'upcoming')
    : null;

  const target = dueMeal || upcomingMeal;
  if (!target) {
    return (
      <div className="diet-banner done">
        <div className="diet-banner-icon"><CheckCircle2 size={20} /></div>
        <div>
          <b>All diet meals confirmed today</b>
          <small>Your trainer has received your meal confirmations.</small>
        </div>
      </div>
    );
  }

  const state = getMealTimerState(target.scheduledTime, target.confirmedToday, nowMs);
  const isDue = state.status === 'due';

  return (
    <div className={`diet-banner ${isDue ? 'due' : 'upcoming'}`}>
      <div className="diet-banner-top">
        <span className="diet-badge">
          {isDue ? <BellRing size={14} /> : <AlarmClock size={14} />}
          {isDue ? 'DIET TIME · DUE NOW' : `NEXT MEAL IN ${state.countdown}`}
        </span>
        <span className="diet-time-chip">{formatTime12(target.scheduledTime)}</span>
      </div>
      <h3>{target.mealName}</h3>
      <p className="diet-foods">{target.foodItems}</p>
      {target.notes && <small className="diet-notes">Trainer note: {target.notes}</small>}
      <div className="diet-banner-actions">
        <button
          className="btn-primary"
          disabled={busy}
          onClick={() => onConfirm(target)}
          type="button"
        >
          <Check size={16} /> {busy ? 'Sending…' : 'I Took This Meal (Notify Trainer)'}
        </button>
      </div>
    </div>
  );
}

export function DietAlertModal({ meal, onConfirm, onDismiss, busy }) {
  if (!meal) return null;
  return (
    <Modal title={`Diet Timer Alert · ${formatTime12(meal.scheduledTime)}`} close={onDismiss}>
      <div className="diet-alert-modal">
        <div className="diet-alert-icon"><BellRing size={26} /></div>
        <h3>Time for {meal.mealName}</h3>
        <p className="diet-foods">{meal.foodItems}</p>
        {meal.calories ? <small>{meal.calories} kcal</small> : null}
        {meal.notes ? <p className="diet-notes">Note: {meal.notes}</p> : null}
        <div className="form-actions" style={{ marginTop: 18 }}>
          <button className="btn-outline" onClick={onDismiss} type="button" disabled={busy}>
            Remind later
          </button>
          <button className="btn-primary" onClick={() => onConfirm(meal)} type="button" disabled={busy}>
            <Check size={16} /> {busy ? 'Confirming…' : 'I Took This Meal'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function DietFormModal({ initial, clients = [], onSave, onClose, busy }) {
  const editing = Boolean(initial?._id);
  const [form, setForm] = useState({
    clientId: initial?.clientId?._id || initial?.clientId || clients[0]?._id || '',
    mealName: initial?.mealName || '',
    scheduledTime: initial?.scheduledTime || '08:00',
    foodItems: initial?.foodItems || '',
    calories: initial?.calories ?? '',
    notes: initial?.notes || '',
  });

  const submit = (e) => {
    e.preventDefault();
    onSave(form, initial?._id);
  };

  return (
    <Modal title={editing ? `Edit ${initial.mealName}` : 'Add timed diet meal'} close={onClose}>
      <form className="form-grid" onSubmit={submit}>
        {!editing && (
          <label className="field wide">
            <span>Client</span>
            <select value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} required>
              <option value="">Select client</option>
              {clients.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name} (ID {c.memberId || '—'})
                </option>
              ))}
            </select>
          </label>
        )}
        <Field
          label="Meal name"
          value={form.mealName}
          onChange={(v) => setForm({ ...form, mealName: v })}
          placeholder="e.g. Breakfast / Pre-Workout"
          required
        />
        <Field
          label="Alert time"
          type="time"
          value={form.scheduledTime}
          onChange={(v) => setForm({ ...form, scheduledTime: v })}
          required
        />
        <label className="field wide">
          <span>Diet food items</span>
          <textarea
            value={form.foodItems}
            onChange={(e) => setForm({ ...form, foodItems: e.target.value })}
            placeholder="e.g. 50g oats, 4 boiled egg whites, 1 banana"
            required
          />
        </label>
        <Field
          label="Calories (optional)"
          type="number"
          value={form.calories}
          onChange={(v) => setForm({ ...form, calories: v })}
          placeholder="e.g. 420"
        />
        <Field
          label="Coach note (optional)"
          value={form.notes}
          onChange={(v) => setForm({ ...form, notes: v })}
          placeholder="e.g. Drink 500ml water"
        />
        <div className="form-actions">
          <button className="btn-outline" onClick={onClose} type="button">Cancel</button>
          <button className="btn-primary" disabled={busy || (!editing && !clients.length)} type="submit">
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Set diet timer'} <Check size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DietPage({
  user,
  diets = [],
  dietLogs = [],
  nowMs: externalNowMs,
  onAddDiet,
  onEditDiet,
  onDeleteDiet,
  onConfirmMeal,
  busy,
}) {
  const [query, setQuery] = useState('');
  const [showConfirmationsModal, setShowConfirmationsModal] = useState(false);
  const [localNowMs, setLocalNowMs] = useState(() => Date.now());
  const nowMs = externalNowMs ?? localNowMs;
  const isStaff = user?.role === 'trainer' || user?.role === 'owner';

  useEffect(() => {
    if (externalNowMs !== undefined || !diets.some((d) => d.active !== false && !d.confirmedToday)) return undefined;
    const id = setInterval(() => setLocalNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [externalNowMs, diets]);

  const filteredDiets = diets.filter((d) =>
    `${d.mealName} ${d.foodItems} ${d.clientId?.name || ''}`.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <>
      {!isStaff && <DietTimerBanner diets={diets} nowMs={nowMs} onConfirm={onConfirmMeal} busy={busy} />}

      {isStaff && (
        <div className="toolbar">
          <div className="search-box">
            <Search size={17} />
            <input
              placeholder="Search diet meals or client name…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button className="btn-primary" onClick={onAddDiet} type="button">
            <Plus size={16} /> Add diet meal
          </button>
          <button className="btn-outline" onClick={() => setShowConfirmationsModal(true)} type="button">
            <CheckCircle2 size={16} /> Meal confirmations ({dietLogs.length})
          </button>
        </div>
      )}

      <div className="panel">
        <PanelHeader
          title={isStaff ? 'Scheduled client diet meals' : 'Daily diet schedule'}
          subtitle={isStaff ? 'Clients receive a timer alert at the scheduled time' : 'Tap confirm after eating to notify your trainer'}
        />

        {filteredDiets.map((d) => {
          const timer = getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs);
          return (
            <div className="diet-row" key={d._id}>
              <div className="diet-time-box">
                <Utensils size={16} />
                <b>{formatTime12(d.scheduledTime)}</b>
              </div>
              <div className="mini-name" style={{ flex: 1 }}>
                <b>
                  {d.mealName}
                  {isStaff && d.clientId?.name ? ` · ${d.clientId.name}` : ''}
                </b>
                <small>{d.foodItems}{d.calories ? ` · ${d.calories} kcal` : ''}</small>
                {d.notes && <small>Note: {d.notes}</small>}
              </div>

              {isStaff ? (
                <div className="row-actions">
                  <span className={`status-pill ${d.confirmedToday ? 'success' : timer.status === 'due' ? 'warning' : 'neutral'}`}>
                    {d.confirmedToday ? `Confirmed ${fmtTime(d.confirmedAt)}` : timer.status === 'due' ? 'Due' : 'Pending'}
                  </span>
                  <button className="icon-btn small" onClick={() => onEditDiet(d)} title="Edit" type="button">
                    <Edit3 size={14} />
                  </button>
                  <button className="icon-btn small danger-hover" onClick={() => onDeleteDiet(d)} title="Delete" type="button">
                    <Trash2 size={14} />
                  </button>
                </div>
              ) : d.confirmedToday ? (
                <span className="status-pill success">
                  <Check size={12} /> Confirmed {fmtTime(d.confirmedAt)}
                </span>
              ) : (
                <button
                  className={timer.status === 'due' ? 'btn-primary small' : 'btn-outline small'}
                  disabled={busy}
                  onClick={() => onConfirmMeal(d)}
                  type="button"
                >
                  {timer.status === 'due' ? 'Confirm Meal' : `${timer.countdown} · Take`}
                </button>
              )}
            </div>
          );
        })}

        {!filteredDiets.length && (
          <div className="empty-state">
            {isStaff ? 'No diet meals scheduled yet. Tap "+ Add diet meal" to set a meal timer.' : 'No diet meals assigned yet.'}
          </div>
        )}
      </div>

      {!isStaff && (
        <div className="panel">
          <PanelHeader
            title="Your diet confirmation log"
            subtitle="Confirmed meals sent to trainer"
          />
          {dietLogs.map((log) => (
            <div className="attendance-row" key={log._id}>
              <div className="mini-avatar">{initials(log.clientId?.name || user?.name || 'C')}</div>
              <div className="mini-name">
                <b>{log.mealName}</b>
                <small>
                  {log.foodItems} · Scheduled {formatTime12(log.scheduledTime)} · Confirmed {fmtDate(log.confirmedAt)} {fmtTime(log.confirmedAt)}
                </small>
              </div>
              <span className="status-pill success"><Check size={12} /> Confirmed</span>
            </div>
          ))}
          {!dietLogs.length && <div className="empty-state">No meal confirmations recorded yet.</div>}
        </div>
      )}

      {isStaff && showConfirmationsModal && (
        <Modal title={`Client meal confirmations (${dietLogs.length})`} close={() => setShowConfirmationsModal(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {dietLogs.map((log) => (
              <div className="attendance-row" key={log._id}>
                <div className="mini-avatar">{initials(log.clientId?.name || 'C')}</div>
                <div className="mini-name">
                  <b>
                    {log.clientId?.name ? `${log.clientId.name} · ` : ''}
                    {log.mealName}
                  </b>
                  <small>
                    {log.foodItems} · Scheduled {formatTime12(log.scheduledTime)} · Confirmed {fmtDate(log.confirmedAt)} {fmtTime(log.confirmedAt)}
                  </small>
                </div>
                <span className="status-pill success"><Check size={12} /> Confirmed</span>
              </div>
            ))}
            {!dietLogs.length && <div className="empty-state">No meal confirmations recorded yet.</div>}
            <div className="form-actions">
              <button className="btn-outline" onClick={() => setShowConfirmationsModal(false)} type="button">
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
