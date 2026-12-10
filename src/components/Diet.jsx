import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  AlarmClock, Bell, BellRing, Check, CheckCircle2, ChevronDown, ChevronRight,
  Edit3, Plus, Search, Trash2, Utensils,
} from 'lucide-react';
import { fmtDate, fmtTime, formatTime12, getMealTimerState, initials } from '../utils';
import {
  getExternalNotificationPermission,
  requestExternalNotificationPermission,
  syncExternalMealSchedule,
} from '../utils/mealNotifications';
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

export const DietTimerBanner = memo(function DietTimerBanner({ diets = [], nowMs: externalNowMs, onConfirm, busy }) {
  const [localNowMs, setLocalNowMs] = useState(() => Date.now());
  const [extPermission, setExtPermission] = useState('default');
  const nowMs = externalNowMs ?? localNowMs;
  const activePlans = diets.filter((d) => d.active !== false);
  const hasPendingUpcoming = activePlans.some(
    (d) => !d.confirmedToday && getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs).status === 'upcoming'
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

  const dueMeal = activePlans.find((d) => getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs).status === 'due');
  const upcomingMeal = !dueMeal
    ? activePlans.find((d) => getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs).status === 'upcoming')
    : null;

  const target = dueMeal || upcomingMeal;
  if (!target) {
    return (
      <div className="diet-banner done">
        <div className="diet-banner-icon"><CheckCircle2 size={20} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>All diet meals confirmed today</b>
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
  const [selectedClientId, setSelectedClientId] = useState('All');
  const [expandedClients, setExpandedClients] = useState({});
  const [showConfirmationsModal, setShowConfirmationsModal] = useState(false);
  const [localNowMs, setLocalNowMs] = useState(() => Date.now());
  const nowMs = externalNowMs ?? localNowMs;
  const isStaff = user?.role === 'trainer' || user?.role === 'owner';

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
      if (!q) return true;
      return `${d.mealName} ${d.foodItems} ${d.clientId?.name || ''} ${d.clientId?.memberId || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [diets, isStaff, selectedClientId, query]);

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
        for (const m of meals) {
          if (m.confirmedToday) confirmedCount += 1;
          else if (getMealTimerState(m.scheduledTime, m.confirmedToday, nowMs).status === 'due') dueCount += 1;
        }
        return { ...group, meals, confirmedCount, dueCount };
      })
      .sort((a, b) => a.clientName.localeCompare(b.clientName));
  }, [filteredDiets, isStaff, nowMs]);

  const forceExpandAll = Boolean(query.trim()) || selectedClientId !== 'All';
  const isGroupExpanded = (group, idx) => {
    if (forceExpandAll) return true;
    if (Object.prototype.hasOwnProperty.call(expandedClients, group.key)) {
      return expandedClients[group.key];
    }
    return idx === 0;
  };

  const toggleGroup = (key, currentlyExpanded) => {
    setExpandedClients((prev) => ({ ...prev, [key]: !currentlyExpanded }));
  };

  const areAllExpanded =
    clientGroups.length > 0 && clientGroups.every((g, idx) => isGroupExpanded(g, idx));

  const setAllGroupsExpanded = (expand) => {
    const next = {};
    for (const g of clientGroups) next[g.key] = expand;
    setExpandedClients(next);
  };

  const renderDietRow = (d, includeClientName = false) => {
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
            {includeClientName && d.clientId?.name ? ` · ${d.clientId.name}` : ''}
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
  };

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
          <button className="btn-primary" onClick={() => onAddDiet?.()} type="button">
            <Plus size={16} /> Add diet meal
          </button>
          <button className="btn-outline" onClick={() => setShowConfirmationsModal(true)} type="button">
            <CheckCircle2 size={16} /> Meal confirmations ({dietLogs.length})
          </button>
        </div>
      )}

      <div className="panel">
        <PanelHeader
          title={isStaff ? `Scheduled meals by client (${clientGroups.length})` : 'Daily diet schedule'}
          subtitle={
            isStaff
              ? 'Tap any client to expand or collapse their daily meal schedule'
              : 'Tap confirm after eating to notify your trainer'
          }
          action={isStaff && clientGroups.length > 1 && !forceExpandAll ? (areAllExpanded ? 'Collapse all' : 'Expand all') : undefined}
          onAction={isStaff && clientGroups.length > 1 && !forceExpandAll ? () => setAllGroupsExpanded(!areAllExpanded) : undefined}
        />

        {isStaff ? (
          <div className="diet-client-list">
            {clientGroups.map((group, idx) => {
              const expanded = isGroupExpanded(group, idx);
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
                          {group.clientName}
                          {group.memberId ? <span className="member-chip">{group.memberId}</span> : null}
                        </b>
                        <small>
                          {group.meals.length} meal{group.meals.length === 1 ? '' : 's'} · {group.confirmedCount} confirmed
                          {group.dueCount > 0 ? ` · ${group.dueCount} due` : ''}
                        </small>
                      </div>
                      <span className="diet-chevron">
                        {expanded ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                      </span>
                    </button>
                    {group.clientObj && (
                      <button
                        type="button"
                        className="btn-outline small"
                        onClick={() => onAddDiet?.(group.clientObj)}
                        title={`Add meal for ${group.clientName}`}
                      >
                        <Plus size={14} /> Add
                      </button>
                    )}
                  </div>

                  {expanded && (
                    <div className="diet-client-body">
                      {group.meals.map((meal) => renderDietRow(meal, false))}
                    </div>
                  )}
                </div>
              );
            })}
            {!clientGroups.length && (
              <div className="empty-state">
                No diet meals scheduled yet. Tap &quot;+ Add diet meal&quot; to set a meal timer.
              </div>
            )}
          </div>
        ) : (
          <>
            {filteredDiets.map((d) => renderDietRow(d, false))}
            {!filteredDiets.length && (
              <div className="empty-state">No diet meals assigned yet.</div>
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
