import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  AlarmClock, Bell, BellRing, Calendar, Check, CheckCircle2, ChevronDown, ChevronRight,
  Edit3, Plus, Search, Trash2, Utensils,
} from 'lucide-react';
import {
  DAYS, DIET_DAYS, doesDietApplyToday, fmtDate, fmtTime, formatTime12,
  getMealTimerState, getTodayWeekdayName, initials,
} from '../utils';
import {
  getExternalNotificationPermission,
  requestExternalNotificationPermission,
  syncExternalMealSchedule,
} from '../utils/mealNotifications';
import { Field, Modal, PanelHeader } from './Shared';

const MEAL_PRESETS = [
  { mealName: 'Breakfast', scheduledTime: '08:00', foodItems: '' },
  { mealName: 'Lunch', scheduledTime: '13:00', foodItems: '' },
  { mealName: 'Pre-Workout', scheduledTime: '17:00', foodItems: '' },
  { mealName: 'Dinner', scheduledTime: '20:30', foodItems: '' },
];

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

export const DietTimerBanner = memo(function DietTimerBanner({ diets = [], nowMs: externalNowMs, onConfirm, busy }) {
  const [localNowMs, setLocalNowMs] = useState(() => Date.now());
  const [extPermission, setExtPermission] = useState('default');
  const nowMs = externalNowMs ?? localNowMs;
  const activePlans = diets.filter((d) => d.active !== false && doesDietApplyToday(d, nowMs));
  const hasPendingUpcoming = activePlans.some(
    (d) => !d.confirmedToday && getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs, d.dayOfWeek).status === 'upcoming'
  );

  useEffect(() => {
    getExternalNotificationPermission().then(setExtPermission).catch(() => {});
  }, []);

  useEffect(() => {
    if (externalNowMs !== undefined || !hasPendingUpcoming) return undefined;
    const id = setInterval(() => setLocalNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [externalNowMs, hasPendingUpcoming]);

  const handleEnableExternalAlerts = async () => {
    const result = await requestExternalNotificationPermission();
    setExtPermission(result);
    if (result === 'granted') {
      await syncExternalMealSchedule(diets).catch(() => {});
    }
  };

  if (!activePlans.length) return null;

  const dueMeal = activePlans.find(
    (d) => getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs, d.dayOfWeek).status === 'due'
  );
  const upcomingMeal = !dueMeal
    ? activePlans.find((d) => getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs, d.dayOfWeek).status === 'upcoming')
    : null;

  const target = dueMeal || upcomingMeal;
  if (!target) {
    return (
      <div className="diet-banner done">
        <div className="diet-banner-icon"><CheckCircle2 size={20} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>All diet meals confirmed today ({getTodayWeekdayName(nowMs)})</b>
          <small>Your trainer has received your meal confirmations.</small>
        </div>
        {(extPermission === 'default' || extPermission === 'denied') && (
          <button className="btn-outline small" onClick={handleEnableExternalAlerts} type="button">
            <Bell size={14} /> {extPermission === 'denied' ? 'Allow alerts in settings' : 'Enable outside-app alerts'}
          </button>
        )}
      </div>
    );
  }

  const state = getMealTimerState(target.scheduledTime, target.confirmedToday, nowMs, target.dayOfWeek);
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
        {(extPermission === 'default' || extPermission === 'denied') && (
          <button className="btn-outline small" onClick={handleEnableExternalAlerts} type="button">
            <Bell size={14} /> {extPermission === 'denied' ? 'Notifications blocked in settings' : 'Notify me outside app & browser'}
          </button>
        )}
      </div>
      {extPermission === 'granted' && (
        <div className="diet-ext-row">
          <BellRing size={12} /> Outside-app meal alerts enabled
        </div>
      )}
    </div>
  );
});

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
  const [clientId, setClientId] = useState(initial?.clientId?._id || initial?.clientId || clients[0]?._id || '');
  const [form, setForm] = useState({
    dayOfWeek: initial?.dayOfWeek || 'Everyday',
    mealName: initial?.mealName || '',
    scheduledTime: initial?.scheduledTime || '08:00',
    foodItems: initial?.foodItems || '',
    calories: initial?.calories ?? '',
    notes: initial?.notes || '',
  });

  // Bulk timetable state when adding multiple meals across Mon-Sun
  const [selectedDays, setSelectedDays] = useState(['Everyday']);
  const [mealRows, setMealRows] = useState([
    { mealName: 'Breakfast', scheduledTime: '08:00', foodItems: '', calories: '', notes: '' },
  ]);

  const toggleDay = (day) => {
    if (day === 'Everyday') {
      setSelectedDays(['Everyday']);
      return;
    }
    setSelectedDays((prev) => {
      const filtered = prev.filter((d) => d !== 'Everyday');
      const next = filtered.includes(day) ? filtered.filter((d) => d !== day) : [...filtered, day];
      return next.length ? next : ['Everyday'];
    });
  };

  const updateRow = (idx, patch) => {
    setMealRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const addRow = (preset = null) => {
    setMealRows((prev) => [
      ...prev,
      {
        mealName: preset?.mealName || '',
        scheduledTime: preset?.scheduledTime || '12:00',
        foodItems: preset?.foodItems || '',
        calories: '',
        notes: '',
      },
    ]);
  };

  const removeRow = (idx) => {
    setMealRows((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  };

  const submit = (e) => {
    e.preventDefault();
    if (editing) {
      onSave({ clientId, ...form }, initial._id);
    } else {
      onSave({ clientId, days: selectedDays, meals: mealRows }, null);
    }
  };

  if (editing) {
    return (
      <Modal title={`Edit ${initial.mealName}`} close={onClose}>
        <form className="form-grid" onSubmit={submit}>
          <label className="field wide">
            <span>Timetable Day (Monday – Sunday)</span>
            <select value={form.dayOfWeek} onChange={(e) => setForm({ ...form, dayOfWeek: e.target.value })}>
              {DIET_DAYS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </label>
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
            <button className="btn-primary" disabled={busy} type="submit">
              {busy ? 'Saving…' : 'Save changes'} <Check size={16} />
            </button>
          </div>
        </form>
      </Modal>
    );
  }

  return (
    <Modal title="Schedule Monday – Sunday Diet Timetable" close={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label className="field wide">
          <span>Client</span>
          <select value={clientId} onChange={(e) => setClientId(e.target.value)} required>
            <option value="">Select client</option>
            {clients.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name} (ID {c.memberId || '—'})
              </option>
            ))}
          </select>
        </label>

        <div className="field wide">
          <span>Select Day(s) · Monday to Sunday Timetable</span>
          <div className="diet-day-strip compact" style={{ marginBottom: 0 }}>
            {DIET_DAYS.map((day) => {
              const active = selectedDays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  className={`diet-day-pill ${active ? 'active' : ''}`}
                  onClick={() => toggleDay(day)}
                >
                  {day === 'Everyday' ? 'Everyday' : day.slice(0, 3)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="field wide">
          <div className="diet-form-list-head">
            <span>Meals List ({mealRows.length} meal{mealRows.length === 1 ? '' : 's'})</span>
            <div className="diet-preset-bar">
              {MEAL_PRESETS.map((p) => (
                <button
                  key={p.mealName}
                  type="button"
                  className="tpl-var-chip"
                  onClick={() => addRow(p)}
                >
                  + {p.mealName}
                </button>
              ))}
              <button type="button" className="btn-outline small" onClick={() => addRow()}>
                <Plus size={13} /> Row
              </button>
            </div>
          </div>

          <div className="diet-bulk-list">
            {mealRows.map((row, idx) => (
              <div className="diet-bulk-row" key={idx}>
                <div className="diet-bulk-head">
                  <b>MEAL #{idx + 1}</b>
                  {mealRows.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn small danger-hover"
                      onClick={() => removeRow(idx)}
                      title="Remove meal row"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
                <label className="field">
                  <span>Meal name</span>
                  <input
                    value={row.mealName}
                    onChange={(e) => updateRow(idx, { mealName: e.target.value })}
                    placeholder="e.g. Breakfast"
                    required
                  />
                </label>
                <label className="field">
                  <span>Alert time</span>
                  <input
                    type="time"
                    value={row.scheduledTime}
                    onChange={(e) => updateRow(idx, { scheduledTime: e.target.value })}
                    required
                  />
                </label>
                <label className="field wide">
                  <span>Food items</span>
                  <input
                    value={row.foodItems}
                    onChange={(e) => updateRow(idx, { foodItems: e.target.value })}
                    placeholder="e.g. 50g oats, 4 boiled eggs, 1 banana"
                    required
                  />
                </label>
                <label className="field">
                  <span>Calories (optional)</span>
                  <input
                    type="number"
                    value={row.calories}
                    onChange={(e) => updateRow(idx, { calories: e.target.value })}
                    placeholder="e.g. 420"
                  />
                </label>
                <label className="field">
                  <span>Coach note (optional)</span>
                  <input
                    value={row.notes}
                    onChange={(e) => updateRow(idx, { notes: e.target.value })}
                    placeholder="e.g. Drink 500ml water"
                  />
                </label>
              </div>
            ))}
          </div>
        </div>

        <div className="form-actions">
          <button className="btn-outline" onClick={onClose} type="button">Cancel</button>
          <button className="btn-primary" disabled={busy || !clients.length} type="submit">
            {busy
              ? 'Saving…'
              : `Save ${mealRows.length * selectedDays.length} timetable meal${mealRows.length * selectedDays.length === 1 ? '' : 's'}`}
            <Check size={16} />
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
  const isStaff = user?.role === 'trainer' || user?.role === 'owner';
  const [query, setQuery] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('All');
  const [selectedDay, setSelectedDay] = useState(() => (isStaff ? 'All' : 'Today'));
  const [expandedClients, setExpandedClients] = useState({});
  const [showConfirmationsModal, setShowConfirmationsModal] = useState(false);
  const [localNowMs, setLocalNowMs] = useState(() => Date.now());
  const nowMs = externalNowMs ?? localNowMs;
  const todayWeekday = getTodayWeekdayName(nowMs);

  useEffect(() => {
    if (externalNowMs !== undefined || !diets.some((d) => d.active !== false && !d.confirmedToday)) return undefined;
    const id = setInterval(() => setLocalNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [externalNowMs, diets]);

  const staffClientOptions = useMemo(() => {
    if (!isStaff) return [];
    const seen = new Map();
    for (const d of diets) {
      const id = String(d.clientId?._id || d.clientId || 'unassigned');
      if (!seen.has(id)) {
        seen.set(id, {
          id,
          name: d.clientId?.name || 'Client',
          memberId: d.clientId?.memberId || '',
        });
      }
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [diets, isStaff]);

  const filteredDiets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return diets.filter((d) => {
      const cId = String(d.clientId?._id || d.clientId || 'unassigned');
      if (isStaff && selectedClientId !== 'All' && cId !== selectedClientId) {
        return false;
      }
      const mealDay = d.dayOfWeek || 'Everyday';
      if (selectedDay === 'Today') {
        if (mealDay !== 'Everyday' && mealDay !== todayWeekday) return false;
      } else if (selectedDay === 'Everyday') {
        if (mealDay !== 'Everyday') return false;
      } else if (selectedDay !== 'All') {
        if (mealDay !== selectedDay && mealDay !== 'Everyday') return false;
      }
      if (!q) return true;
      return `${d.mealName} ${d.foodItems} ${mealDay} ${d.clientId?.name || ''} ${d.clientId?.memberId || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [diets, isStaff, selectedClientId, selectedDay, todayWeekday, query]);

  const clientGroups = useMemo(() => {
    if (!isStaff) return [];
    const grouped = new Map();
    for (const d of filteredDiets) {
      const clientObj = typeof d.clientId === 'object' && d.clientId ? d.clientId : null;
      const key = String(clientObj?._id || d.clientId || 'unassigned');
      if (!grouped.has(key)) {
        grouped.set(key, {
          key,
          clientObj,
          clientName: clientObj?.name || 'Unassigned Client',
          memberId: clientObj?.memberId || '',
          meals: [],
        });
      }
      grouped.get(key).meals.push(d);
    }
    return [...grouped.values()]
      .map((group) => {
        const meals = [...group.meals].sort((a, b) =>
          String(a.scheduledTime || '').localeCompare(String(b.scheduledTime || ''))
        );
        let confirmedCount = 0;
        let dueCount = 0;
        let totalCalories = 0;
        const daySet = new Set();
        for (const m of meals) {
          const cal = Number(m.calories);
          if (Number.isFinite(cal) && cal > 0) totalCalories += cal;
          daySet.add(m.dayOfWeek || 'Everyday');
          if (m.confirmedToday && doesDietApplyToday(m, nowMs)) confirmedCount += 1;
          else if (getMealTimerState(m.scheduledTime, m.confirmedToday, nowMs, m.dayOfWeek).status === 'due') dueCount += 1;
        }
        const daySummary = daySet.has('Everyday')
          ? 'Mon–Sun (Everyday)'
          : [...daySet].map((d) => d.slice(0, 3)).join(', ');
        return { ...group, meals, confirmedCount, dueCount, totalCalories, daySummary };
      })
      .sort((a, b) => a.clientName.localeCompare(b.clientName));
  }, [filteredDiets, isStaff, nowMs]);

  const dayTabs = useMemo(() => {
    const countFor = (day) =>
      diets.filter((d) => {
        if (isStaff && selectedClientId !== 'All' && String(d.clientId?._id || d.clientId) !== selectedClientId) {
          return false;
        }
        const mDay = d.dayOfWeek || 'Everyday';
        if (day === 'All') return true;
        if (day === 'Today') return mDay === 'Everyday' || mDay === todayWeekday;
        if (day === 'Everyday') return mDay === 'Everyday';
        return mDay === day || mDay === 'Everyday';
      }).length;
    return [
      { id: 'Today', label: `Today (${todayWeekday.slice(0, 3)})`, count: countFor('Today') },
      { id: 'All', label: 'All Week', count: countFor('All') },
      ...DAYS.map((d) => ({ id: d, label: d.slice(0, 3), count: countFor(d) })),
      { id: 'Everyday', label: 'Everyday', count: countFor('Everyday') },
    ];
  }, [diets, isStaff, selectedClientId, todayWeekday]);

  const forceExpandAll = Boolean(query.trim()) || selectedClientId !== 'All';
  const isGroupExpanded = (group) => {
    if (forceExpandAll) return true;
    return Boolean(expandedClients[group.key]);
  };

  const toggleGroup = (key, currentlyExpanded) => {
    setExpandedClients((prev) => ({ ...prev, [key]: !currentlyExpanded }));
  };

  const areAllExpanded =
    clientGroups.length > 0 && clientGroups.every((g) => isGroupExpanded(g));

  const setAllGroupsExpanded = (expand) => {
    const next = {};
    for (const g of clientGroups) next[g.key] = expand;
    setExpandedClients(next);
  };

  const renderDietRow = (d, includeClientName = false) => {
    const timer = getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs, d.dayOfWeek);
    const dayTag = (d.dayOfWeek || 'Everyday') === 'Everyday' ? 'Everyday' : d.dayOfWeek.slice(0, 3);
    const appliesToday = doesDietApplyToday(d, nowMs);
    return (
      <div className="diet-row" key={d._id}>
        <div className="diet-time-box">
          <Utensils size={14} />
          <b>{formatTime12(d.scheduledTime)}</b>
        </div>
        <div className="mini-name diet-meal-info">
          <b>
            {d.mealName}
            <span className="diet-day-tag">{dayTag}</span>
            {includeClientName && d.clientId?.name ? ` · ${d.clientId.name}` : ''}
          </b>
          <small>{d.foodItems}{d.calories ? ` · ${d.calories} kcal` : ''}</small>
          {d.notes && <small className="diet-row-note">Note: {d.notes}</small>}
        </div>

        {isStaff ? (
          <div className="row-actions diet-row-actions">
            <span
              className={`status-pill ${
                appliesToday && d.confirmedToday
                  ? 'success'
                  : timer.status === 'due'
                    ? 'warning'
                    : 'neutral'
              }`}
            >
              {appliesToday && d.confirmedToday
                ? `Confirmed ${fmtTime(d.confirmedAt)}`
                : timer.status === 'due'
                  ? 'Due'
                  : timer.status === 'other_day'
                    ? d.dayOfWeek.slice(0, 3)
                    : 'Pending'}
            </span>
            <button className="icon-btn small" onClick={() => onEditDiet(d)} title="Edit" type="button">
              <Edit3 size={14} />
            </button>
            <button className="icon-btn small danger-hover" onClick={() => onDeleteDiet(d)} title="Delete" type="button">
              <Trash2 size={14} />
            </button>
          </div>
        ) : !appliesToday ? (
          <span className="status-pill neutral">
            <Calendar size={12} /> {d.dayOfWeek}
          </span>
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
  };

  return (
    <>
      {!isStaff && <DietTimerBanner diets={diets} nowMs={nowMs} onConfirm={onConfirmMeal} busy={busy} />}

      {isStaff && (
        <div className="toolbar diet-toolbar">
          <div className="search-box">
            <Search size={17} />
            <input
              placeholder="Search meals, day or client…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {staffClientOptions.length > 0 && (
            <select
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              aria-label="Filter meals by client"
            >
              <option value="All">All clients ({staffClientOptions.length})</option>
              {staffClientOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.memberId ? ` (#${c.memberId})` : ''}
                </option>
              ))}
            </select>
          )}
          <div className="diet-toolbar-actions">
            <button className="btn-primary small" onClick={() => onAddDiet?.()} type="button">
              <Plus size={15} /> Add timetable
            </button>
            <button className="btn-outline small" onClick={() => setShowConfirmationsModal(true)} type="button">
              <CheckCircle2 size={15} /> Logs ({dietLogs.length})
            </button>
          </div>
        </div>
      )}

      <div className="diet-day-strip" role="tablist" aria-label="Monday to Sunday Timetable">
        {dayTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`diet-day-pill ${selectedDay === t.id ? 'active' : ''}`}
            onClick={() => setSelectedDay(t.id)}
          >
            {t.label} <span>({t.count})</span>
          </button>
        ))}
      </div>

      <div className="panel">
        <PanelHeader
          title={
            isStaff
              ? `Client Diet Timetable (${clientGroups.length})`
              : `${selectedDay === 'Today' ? `${todayWeekday} Schedule` : selectedDay === 'All' ? 'Monday–Sunday Diet Timetable' : `${selectedDay} Diet Schedule`}`
          }
          subtitle={
            isStaff
              ? 'Tap any client name to view their diet details'
              : 'Tap confirm on today’s meal after eating to notify your trainer'
          }
          action={isStaff && clientGroups.length > 1 && !forceExpandAll ? (areAllExpanded ? 'Collapse all' : 'Expand all') : undefined}
          onAction={isStaff && clientGroups.length > 1 && !forceExpandAll ? () => setAllGroupsExpanded(!areAllExpanded) : undefined}
        />

        {isStaff ? (
          <div className="diet-client-list">
            {clientGroups.map((group) => {
              const expanded = isGroupExpanded(group);
              return (
                <div className={`diet-client-group ${expanded ? 'open' : ''}`} key={group.key}>
                  <div className="diet-client-head">
                    <button
                      type="button"
                      className="diet-client-toggle"
                      onClick={() => toggleGroup(group.key, expanded)}
                      aria-expanded={expanded}
                    >
                      <div className="mini-avatar">{initials(group.clientName)}</div>
                      <div className="diet-client-title">
                        <b>
                          <span className="diet-client-name-text">{group.clientName}</span>
                          {group.memberId ? <span className="member-chip">{group.memberId}</span> : null}
                        </b>
                        <small>
                          {group.meals.length} meal{group.meals.length === 1 ? '' : 's'}
                          {group.totalCalories > 0 ? ` · ${group.totalCalories} kcal` : ''}
                          {group.confirmedCount > 0 ? ` · ${group.confirmedCount} done` : ''}
                          {group.dueCount > 0 ? ` · ${group.dueCount} due` : ''}
                        </small>
                      </div>
                      <span className="diet-chevron">
                        {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </span>
                    </button>
                    {group.clientObj && (
                      <button
                        type="button"
                        className="btn-outline small diet-client-add-btn"
                        onClick={() => onAddDiet?.(group.clientObj)}
                        title={`Add meals for ${group.clientName}`}
                      >
                        <Plus size={13} /> Add
                      </button>
                    )}
                  </div>

                  {expanded && (
                    <div className="diet-client-body">
                      <div className="diet-details-summary">
                        <span className="diet-detail-chip">Schedule: {group.daySummary}</span>
                        {group.totalCalories > 0 && (
                          <span className="diet-detail-chip">Total: {group.totalCalories} kcal</span>
                        )}
                        <span className="diet-detail-chip">
                          Confirmed today: {group.confirmedCount}/{group.meals.length}
                        </span>
                      </div>
                      {group.meals.map((meal) => renderDietRow(meal, false))}
                    </div>
                  )}
                </div>
              );
            })}
            {!clientGroups.length && (
              <div className="empty-state">
                No diet meals scheduled for this day filter. Tap &quot;+ Add meal timetable&quot; to assign multiple meals.
              </div>
            )}
          </div>
        ) : (
          <>
            {filteredDiets.map((d) => renderDietRow(d, false))}
            {!filteredDiets.length && (
              <div className="empty-state">No diet meals scheduled for {selectedDay}.</div>
            )}
          </>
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
