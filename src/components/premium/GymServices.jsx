import React, { useEffect, useState } from 'react';
import {
  Check, ChevronLeft, ChevronRight, KeyRound, Lock, Plus, Repeat, Share2, Sparkles, Unlock, Users, Wrench, X,
} from 'lucide-react';
import { apiRequest } from '../../api';
import { fmtDate, fmtTime, initials } from '../../utils';
import { PanelHeader } from '../Shared';

export function SmartLockerFeature({ token, user, onNotify }) {
  const isOwner = user?.role === 'owner';
  const [lockers, setLockers] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [hours, setHours] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      const res = await apiRequest('/premium/lockers', token);
      setLockers(res.lockers || []);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => { load(); }, []);

  const selected = lockers.find((l) => l._id === selectedId);
  const myLocker = lockers.find((l) => l.status === 'reserved' && String(l.reservedBy?._id || l.reservedBy) === String(user?._id));

  const reserve = async (e) => {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest(`/premium/lockers/${selected._id}/reserve`, token, {
        method: 'POST',
        body: JSON.stringify({ pinCode, hours }),
      });
      onNotify?.(res.message);
      setPinCode('');
      setSelectedId('');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const release = async (id) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest(`/premium/lockers/${id}/release`, token, { method: 'POST' });
      onNotify?.(res.message);
      setSelectedId('');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleMaintenance = async (locker) => {
    setBusy(true);
    try {
      await apiRequest(`/premium/lockers/${locker._id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ status: locker.status === 'maintenance' ? 'available' : 'maintenance' }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const availableCount = lockers.filter((l) => l.status === 'available').length;
  const reservedCount = lockers.filter((l) => l.status === 'reserved').length;

  return (
    <div className="panel">
      <PanelHeader
        title="Smart Locker Reservation"
        subtitle={`${availableCount} available · ${reservedCount} reserved`}
      />
      {error && <div className="error-banner">{error}</div>}

      {myLocker && (
        <div className="compact-membership-bar" style={{ marginBottom: 14 }}>
          <div className="compact-membership-left">
            <div className="compact-membership-icon"><KeyRound size={16} /></div>
            <div>
              <b>Your Locker: {myLocker.lockerNumber} ({myLocker.zone})</b>
              <small>PIN: {myLocker.pinCode || '—'} · Until {fmtTime(myLocker.expiresAt)}</small>
            </div>
          </div>
          <button className="btn-outline small" onClick={() => release(myLocker._id)} disabled={busy} type="button">
            <Unlock size={14} /> Release
          </button>
        </div>
      )}

      <div className="locker-grid">
        {lockers.map((l) => {
          const isMine = l.status === 'reserved' && String(l.reservedBy?._id || l.reservedBy) === String(user?._id);
          const isSelected = l._id === selectedId;
          return (
            <button
              key={l._id}
              type="button"
              className={`locker-tile ${l.status} ${isMine ? 'mine' : ''} ${isSelected ? 'selected' : ''}`}
              onClick={() => setSelectedId(isSelected ? '' : l._id)}
            >
              <div className="locker-top">
                <b>{l.lockerNumber}</b>
                {l.status === 'available' ? <Unlock size={13} /> : l.status === 'maintenance' ? <Wrench size={13} /> : <Lock size={13} />}
              </div>
              <small>{l.zone}</small>
              <span className="locker-state">
                {isMine ? `Yours · PIN ${l.pinCode}` : l.status === 'reserved' ? (l.reservedBy?.name || 'Reserved') : l.status}
              </span>
            </button>
          );
        })}
      </div>

      {selected && (
        <div className="attendance-subblock">
          {selected.status === 'available' ? (
            <form className="form-grid" onSubmit={reserve}>
              <label className="field">
                <span>Custom 4-digit PIN (optional)</span>
                <input
                  maxLength={4}
                  inputMode="numeric"
                  value={pinCode}
                  onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="Auto-generate if empty"
                />
              </label>
              <label className="field">
                <span>Duration (hours)</span>
                <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                  {[1, 2, 3, 4, 6, 8].map((h) => <option key={h} value={h}>{h} hour{h > 1 ? 's' : ''}</option>)}
                </select>
              </label>
              <div className="form-actions">
                {isOwner && (
                  <button className="btn-outline small" onClick={() => toggleMaintenance(selected)} disabled={busy} type="button">
                    Set Maintenance
                  </button>
                )}
                <button className="btn-primary small" disabled={busy} type="submit">
                  Reserve {selected.lockerNumber}
                </button>
              </div>
            </form>
          ) : (
            <div className="row-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <small>
                Locker <b>{selected.lockerNumber}</b> · {selected.status === 'maintenance' ? 'Under maintenance' : `Reserved by ${selected.reservedBy?.name || 'Member'}`}
              </small>
              <div className="row-actions">
                {selected.status === 'reserved' && (isOwner || String(selected.reservedBy?._id || selected.reservedBy) === String(user?._id)) && (
                  <button className="btn-outline small" onClick={() => release(selected._id)} disabled={busy} type="button">
                    Release Locker
                  </button>
                )}
                {isOwner && (
                  <button className="btn-outline small" onClick={() => toggleMaintenance(selected)} disabled={busy} type="button">
                    {selected.status === 'maintenance' ? 'Mark Available' : 'Maintenance'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function TrainerSwapFeature({ token, user, onNotify, onRefreshData }) {
  const isOwner = user?.role === 'owner';
  const isClient = user?.role === 'client';
  const [data, setData] = useState({ trainers: [], requests: [] });
  const [requestedTrainerId, setRequestedTrainerId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      const res = await apiRequest('/premium/trainer-swap', token);
      setData(res);
      if (!requestedTrainerId && res.trainers?.length) {
        const currentId = user?.trainerId?._id || user?.trainerId;
        const other = res.trainers.find((t) => String(t._id) !== String(currentId)) || res.trainers[0];
        if (other) setRequestedTrainerId(other._id);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => { load(); }, []);

  const submitSwap = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest('/premium/trainer-swap', token, {
        method: 'POST',
        body: JSON.stringify({ requestedTrainerId, reason }),
      });
      onNotify?.(res.message);
      setReason('');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const updateSwap = async (id, status) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest(`/premium/trainer-swap/${id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onNotify?.(res.message);
      await load();
      if (status === 'approved') await onRefreshData?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <PanelHeader
        title="Trainer Swap"
        subtitle={isOwner ? 'Approve or decline client trainer change requests' : 'Request a different trainer or track swap status'}
      />
      {error && <div className="error-banner">{error}</div>}

      {isClient && (
        <form className="form-grid" style={{ marginBottom: 14 }} onSubmit={submitSwap}>
          <label className="field">
            <span>Preferred New Trainer</span>
            <select value={requestedTrainerId} onChange={(e) => setRequestedTrainerId(e.target.value)} required>
              {data.trainers.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name} ({t.specialty || 'Coach'})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Reason for Swap</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} required placeholder="e.g. Prefer morning slot or strength focus" />
          </label>
          <div className="form-actions">
            <button className="btn-primary small" disabled={busy || !data.trainers.length} type="submit">
              <Repeat size={14} /> {busy ? 'Submitting…' : 'Request Trainer Swap'}
            </button>
          </div>
        </form>
      )}

      <div className="attendance-scroll">
        {data.requests.map((r) => (
          <div className="attendance-row" key={r._id}>
            <div className="mini-avatar purple">{initials(r.clientId?.name || 'C')}</div>
            <div className="mini-name">
              <b>
                {r.clientId?.name || 'Client'} → {r.requestedTrainerId?.name || 'Trainer'}
              </b>
              <small>
                From: {r.currentTrainerId?.name || 'Unassigned'} · {r.reason} · {fmtDate(r.createdAt)}
              </small>
            </div>
            <div className="row-actions">
              <span className={`status-pill ${r.status === 'approved' ? 'success' : r.status === 'declined' ? 'danger' : r.status === 'pending' ? 'warning' : 'neutral'}`}>
                {r.status}
              </span>
              {isOwner && r.status === 'pending' && (
                <>
                  <button className="btn-primary small" onClick={() => updateSwap(r._id, 'approved')} disabled={busy} type="button">
                    <Check size={13} /> Approve
                  </button>
                  <button className="btn-outline small" onClick={() => updateSwap(r._id, 'declined')} disabled={busy} type="button">
                    <X size={13} /> Decline
                  </button>
                </>
              )}
              {isClient && r.status === 'pending' && (
                <button className="btn-outline small" onClick={() => updateSwap(r._id, 'cancelled')} disabled={busy} type="button">
                  Cancel
                </button>
              )}
            </div>
          </div>
        ))}
        {!data.requests.length && <div className="empty-state">No trainer swap requests yet.</div>}
      </div>
    </div>
  );
}

export function WorkoutPartnerFeature({ token, user, onNotify }) {
  const [posts, setPosts] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ workoutFocus: '', preferredTime: '', level: 'Intermediate', notes: '' });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await apiRequest('/premium/partners', token);
    setPosts(res.posts || []);
  };

  useEffect(() => { load(); }, []);

  const createPost = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/premium/partners', token, {
        method: 'POST',
        body: JSON.stringify(form),
      });
      onNotify?.(res.message);
      setForm({ workoutFocus: '', preferredTime: '', level: 'Intermediate', notes: '' });
      setShowForm(false);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const toggleJoin = async (id) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/premium/partners/${id}/join`, token, { method: 'POST' });
      onNotify?.(res.message);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const closePost = async (id) => {
    setBusy(true);
    try {
      await apiRequest(`/premium/partners/${id}`, token, { method: 'DELETE' });
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3>Workout Partner Connect</h3>
          <p>Find a gym buddy for your training slot and workout split</p>
        </div>
        <button className="btn-primary small" onClick={() => setShowForm(!showForm)} type="button">
          <Plus size={14} /> {showForm ? 'Close' : 'Find Partner'}
        </button>
      </div>

      {showForm && (
        <form className="form-grid" style={{ marginBottom: 14 }} onSubmit={createPost}>
          <label className="field">
            <span>Workout Focus</span>
            <input value={form.workoutFocus} onChange={(e) => setForm({ ...form, workoutFocus: e.target.value })} required placeholder="e.g. Chest & Triceps" />
          </label>
          <label className="field">
            <span>Preferred Time</span>
            <input value={form.preferredTime} onChange={(e) => setForm({ ...form, preferredTime: e.target.value })} required placeholder="e.g. 6:30 AM" />
          </label>
          <label className="field">
            <span>Experience Level</span>
            <select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}>
              <option value="Beginner">Beginner</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Advanced">Advanced</option>
            </select>
          </label>
          <label className="field">
            <span>Notes</span>
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Need a spotter for bench press" />
          </label>
          <div className="form-actions">
            <button className="btn-primary small" disabled={busy} type="submit">Post Request</button>
          </div>
        </form>
      )}

      <div className="attendance-scroll">
        {posts.map((p) => {
          const isMine = String(p.userId?._id || p.userId) === String(user?._id);
          const joined = (p.matchedUsers || []).some((m) => String(m._id || m) === String(user?._id));
          return (
            <div className="attendance-row" key={p._id}>
              <div className="mini-avatar">{initials(p.userId?.name || 'M')}</div>
              <div className="mini-name">
                <b>{p.workoutFocus} · {p.preferredTime}</b>
                <small>
                  By {p.userId?.name || 'Member'} · {p.level}
                  {p.notes ? ` · ${p.notes}` : ''}
                  {p.matchedUsers?.length ? ` · Joined: ${p.matchedUsers.map((m) => m.name).join(', ')}` : ''}
                </small>
              </div>
              <div className="row-actions">
                {isMine || user?.role === 'owner' ? (
                  <button className="btn-outline small" onClick={() => closePost(p._id)} disabled={busy} type="button">
                    Close
                  </button>
                ) : (
                  <button className={joined ? 'btn-outline small' : 'btn-primary small'} onClick={() => toggleJoin(p._id)} disabled={busy} type="button">
                    <Users size={13} /> {joined ? 'Leave' : 'Join'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {!posts.length && <div className="empty-state">No active partner requests. Be the first to post!</div>}
      </div>
    </div>
  );
}

export function MyGymWrappedFeature({ token, onNotify }) {
  const [data, setData] = useState(null);
  const [slide, setSlide] = useState(0);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await apiRequest('/premium/wrapped', token);
    setData(res);
  };

  useEffect(() => { load(); }, []);

  const saveSnapshot = async () => {
    setBusy(true);
    try {
      const res = await apiRequest('/premium/wrapped/snapshot', token, { method: 'POST' });
      onNotify?.(res.message);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const slides = data ? [
    { eyebrow: data.periodLabel, big: `${data.stats.totalVisits}`, title: 'Gym Check-Ins', sub: `Your favorite day to train is ${data.stats.favoriteDay}.` },
    { eyebrow: 'TRAINING EFFORT', big: `${data.stats.completedWorkouts}/${data.stats.workoutsTotal}`, title: 'Workouts Completed', sub: `${data.stats.replaysCount} guided replays (${data.stats.totalReplayMinutes} mins).` },
    { eyebrow: 'NUTRITION & STRENGTH', big: `${data.stats.mealsConfirmed}`, title: 'Meals Confirmed', sub: `Top PR: ${data.stats.topPr}` },
    { eyebrow: 'CONSISTENCY & BADGES', big: `${data.stats.longestStreak}d`, title: 'Longest Streak', sub: `${data.stats.unlockedBadges}/${data.stats.totalBadges} achievements unlocked.` },
    { eyebrow: 'YOUR GYM PERSONA', big: data.persona, title: data.userName, sub: 'Keep pushing every week at GYM!' },
  ] : [];

  const active = slides[slide];

  const shareSummary = async () => {
    if (!data) return;
    const text = `My GYM Wrapped (${data.periodLabel}): ${data.persona} | ${data.stats.totalVisits} visits, ${data.stats.completedWorkouts} workouts completed, ${data.stats.mealsConfirmed} meals confirmed, Longest streak: ${data.stats.longestStreak}d!`;
    try {
      await navigator.clipboard?.writeText(text);
      onNotify?.('Wrapped summary copied');
    } catch {
      onNotify?.(text);
    }
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3>My Gym Wrapped</h3>
          <p>Your live season highlights computed from MongoDB</p>
        </div>
        <div className="notice-actions">
          <button className="btn-outline small" onClick={shareSummary} type="button">
            <Share2 size={14} /> Copy
          </button>
          <button className="btn-primary small" onClick={saveSnapshot} disabled={busy || !data} type="button">
            <Sparkles size={14} /> Save Snapshot
          </button>
        </div>
      </div>

      {active && (
        <div className="wrapped-card">
          <span className="eyebrow">{active.eyebrow}</span>
          <div className="wrapped-big">{active.big}</div>
          <h4>{active.title}</h4>
          <p>{active.sub}</p>
          <div className="wrapped-nav">
            <button className="btn-outline small" onClick={() => setSlide((s) => (s - 1 + slides.length) % slides.length)} type="button">
              <ChevronLeft size={14} /> Prev
            </button>
            <small>{slide + 1} / {slides.length}</small>
            <button className="btn-outline small" onClick={() => setSlide((s) => (s + 1) % slides.length)} type="button">
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      {(data?.snapshots || []).length > 0 && (
        <div className="attendance-subblock">
          <div className="attendance-subhead">
            <span>Saved Snapshots</span>
            <small>{data.snapshots.length}</small>
          </div>
          {data.snapshots.map((snap) => (
            <div className="attendance-row" key={snap._id}>
              <div className="mini-name">
                <b>{snap.persona} · {snap.periodLabel}</b>
                <small>{snap.stats?.totalVisits || 0} visits · {snap.stats?.prsCount || 0} PRs · {fmtDate(snap.createdAt)}</small>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
