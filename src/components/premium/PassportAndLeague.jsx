import React, { useEffect, useState } from 'react';
import { Award, Check, Flame, Lock, Pin, QrCode, Shield, ShieldCheck, Star, Trophy } from 'lucide-react';
import { apiRequest } from '../../api';
import { fmtDate } from '../../utils';
import { PanelHeader } from '../Shared';

export function FitnessPassportFeature({ token, user, clients = [], onNotify }) {
  const isStaff = ['owner', 'trainer'].includes(user?.role);
  const [targetUserId, setTargetUserId] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    homeBranch: '',
    fitnessGoal: '',
    bloodGroup: '',
    emergencyContact: '',
    bio: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async (uid = targetUserId) => {
    setLoading(true);
    setError('');
    try {
      const qs = isStaff && uid ? `?userId=${encodeURIComponent(uid)}` : '';
      const res = await apiRequest(`/premium/passport${qs}`, token);
      setData(res);
      setForm({
        homeBranch: res.passport?.homeBranch || 'GYM Main',
        fitnessGoal: res.passport?.fitnessGoal || '',
        bloodGroup: res.passport?.bloodGroup || '',
        emergencyContact: res.passport?.emergencyContact || '',
        bio: res.passport?.bio || '',
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(targetUserId);
  }, [targetUserId]);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiRequest('/premium/passport', token, {
        method: 'PATCH',
        body: JSON.stringify(form),
      });
      setEditing(false);
      onNotify?.('Fitness Passport updated');
      await load('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const viewingSelf = !targetUserId || String(data?.user?._id) === String(user?._id);

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3>Fitness Passport</h3>
          <p>Verified digital gym identity, QR pass, and milestone stamps</p>
        </div>
        <div className="notice-actions">
          {isStaff && clients.length > 0 && (
            <select
              className="inline-select"
              value={targetUserId}
              onChange={(e) => setTargetUserId(e.target.value)}
            >
              <option value="">My Passport</option>
              {clients.map((c) => (
                <option key={c._id} value={c._id}>{c.name} (ID {c.memberId || '—'})</option>
              ))}
            </select>
          )}
          {viewingSelf && (
            <button className="btn-outline small" onClick={() => setEditing(!editing)} type="button">
              {editing ? 'Cancel' : 'Edit Passport'}
            </button>
          )}
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {loading && <div className="empty-state">Loading Fitness Passport…</div>}

      {!loading && data && (
        <>
          <div className="passport-card">
            <div className="passport-info">
              <div className="eyebrow"><QrCode size={13} /> {data.passport?.passportCode}</div>
              <h2>{data.user?.name}</h2>
              <p className="passport-meta">
                {data.user?.role?.toUpperCase()} · {data.user?.memberId ? `ID ${data.user.memberId}` : data.user?.trainerCode ? `TID ${data.user.trainerCode}` : 'OWNER'} · {data.passport?.homeBranch}
              </p>
              <div className="detail-grid" style={{ marginTop: 10 }}>
                <div><small>Plan</small><b>{data.user?.plan || 'Staff / Active'}</b></div>
                <div><small>Goal</small><b>{data.passport?.fitnessGoal || 'General Fitness'}</b></div>
                <div><small>Blood Group</small><b>{data.passport?.bloodGroup || 'Not set'}</b></div>
                <div><small>Emergency</small><b>{data.passport?.emergencyContact || 'Not set'}</b></div>
              </div>
              {data.passport?.bio && <p className="passport-bio">{data.passport.bio}</p>}
            </div>
            {data.qrDataUrl && (
              <div className="passport-qr">
                <img src={data.qrDataUrl} alt="Fitness Passport QR" />
                <small>Scan at Desk</small>
              </div>
            )}
          </div>

          {editing && viewingSelf && (
            <form className="form-grid" style={{ marginTop: 14 }} onSubmit={save}>
              <label className="field">
                <span>Home Branch</span>
                <input value={form.homeBranch} onChange={(e) => setForm({ ...form, homeBranch: e.target.value })} />
              </label>
              <label className="field">
                <span>Fitness Goal</span>
                <input value={form.fitnessGoal} onChange={(e) => setForm({ ...form, fitnessGoal: e.target.value })} placeholder="e.g. Lean Muscle" />
              </label>
              <label className="field">
                <span>Blood Group</span>
                <input value={form.bloodGroup} onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })} placeholder="e.g. O+" />
              </label>
              <label className="field">
                <span>Emergency Contact</span>
                <input value={form.emergencyContact} onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })} placeholder="Phone number" />
              </label>
              <label className="field wide">
                <span>Passport Note / Bio</span>
                <input value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="Training focus or medical note" />
              </label>
              <div className="form-actions">
                <button className="btn-primary small" disabled={busy} type="submit">
                  <Check size={14} /> {busy ? 'Saving…' : 'Save Passport'}
                </button>
              </div>
            </form>
          )}

          <div className="attendance-subblock">
            <div className="attendance-subhead">
              <span>Passport Stamps</span>
              <small>{data.stamps.filter((s) => s.earned).length}/{data.stamps.length} earned</small>
            </div>
            <div className="stamp-grid">
              {data.stamps.map((s) => (
                <div key={s.id} className={`stamp-pill ${s.earned ? 'earned' : ''}`}>
                  {s.earned ? <Check size={13} /> : <Lock size={13} />}
                  <span>{s.label}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function StreakProtectionFeature({ token, user, clients = [], onNotify }) {
  const isStaff = ['owner', 'trainer'].includes(user?.role);
  const [data, setData] = useState(null);
  const [dateInput, setDateInput] = useState('');
  const [grantUserId, setGrantUserId] = useState(clients[0]?._id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      const res = await apiRequest('/premium/streak', token);
      setData(res);
      setDateInput(res.yesterdayKey || '');
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => { load(); }, []);

  const protectDate = async (targetDate) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest('/premium/streak/protect', token, {
        method: 'POST',
        body: JSON.stringify({ date: targetDate || dateInput }),
      });
      onNotify?.(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleAuto = async () => {
    setBusy(true);
    try {
      await apiRequest('/premium/streak', token, {
        method: 'PATCH',
        body: JSON.stringify({ autoProtect: !data?.profile?.autoProtect }),
      });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const grantShield = async () => {
    if (!grantUserId) return;
    setBusy(true);
    try {
      const res = await apiRequest('/premium/streak', token, {
        method: 'PATCH',
        body: JSON.stringify({ userId: grantUserId, addShields: 1 }),
      });
      onNotify?.(res.message || 'Shield granted');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <PanelHeader title="Streak Protection" subtitle="Keep your gym streak alive using Streak Shields on rest or missed days" />
      {error && <div className="error-banner">{error}</div>}
      {data && (
        <>
          <div className="expiry-summary">
            <div className="expiry-summary-card">
              <Flame size={20} className="orange" />
              <div>
                <b>{data.currentStreak} days</b>
                <small>Current Streak</small>
              </div>
            </div>
            <div className="expiry-summary-card">
              <Trophy size={20} className="orange" />
              <div>
                <b>{data.longestStreak} days</b>
                <small>Best Streak</small>
              </div>
            </div>
            <div className="expiry-summary-card">
              <Shield size={20} className="orange" />
              <div>
                <b>{data.profile?.shieldsRemaining ?? 0}</b>
                <small>Shields Left</small>
              </div>
            </div>
          </div>

          <div className="compact-membership-bar" style={{ marginBottom: 14 }}>
            <div className="compact-membership-left">
              <div className="compact-membership-icon"><ShieldCheck size={16} /></div>
              <div>
                <b>Auto-Protect Mode: {data.profile?.autoProtect ? 'ON' : 'OFF'}</b>
                <small>Automatically guard missed days when shields are available</small>
              </div>
            </div>
            <button className="btn-outline small" onClick={toggleAuto} disabled={busy} type="button">
              {data.profile?.autoProtect ? 'Disable' : 'Enable'}
            </button>
          </div>

          <div className="form-grid">
            <label className="field">
              <span>Select date to protect</span>
              <input type="date" value={dateInput} onChange={(e) => setDateInput(e.target.value)} />
            </label>
            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <button
                className="btn-primary"
                disabled={busy || (data.profile?.shieldsRemaining ?? 0) < 1 || !dateInput}
                onClick={() => protectDate(dateInput)}
                type="button"
              >
                <Shield size={15} /> {busy ? 'Applying…' : 'Use 1 Streak Shield'}
              </button>
            </div>
          </div>

          {(data.profile?.protectedDates || []).length > 0 && (
            <div className="attendance-subblock">
              <div className="attendance-subhead">
                <span>Protected Dates</span>
                <small>{data.profile.protectedDates.length}</small>
              </div>
              <div className="stamp-grid">
                {data.profile.protectedDates.slice(-8).map((d) => (
                  <span key={d} className="stamp-pill earned"><Shield size={12} /> {d}</span>
                ))}
              </div>
            </div>
          )}

          {isStaff && clients.length > 0 && (
            <div className="attendance-subblock">
              <div className="attendance-subhead">
                <span>Staff Action · Grant Bonus Shield</span>
              </div>
              <div className="row-actions" style={{ marginTop: 8 }}>
                <select className="inline-select" style={{ flex: 1 }} value={grantUserId} onChange={(e) => setGrantUserId(e.target.value)}>
                  {clients.map((c) => (
                    <option key={c._id} value={c._id}>{c.name} (ID {c.memberId || '—'})</option>
                  ))}
                </select>
                <button className="btn-outline small" onClick={grantShield} disabled={busy} type="button">
                  +1 Shield
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function GymLeagueFeature({ token, user, clients = [], onNotify }) {
  const isStaff = ['owner', 'trainer'].includes(user?.role);
  const [data, setData] = useState({ leaderboard: [], myStanding: null });
  const [handle, setHandle] = useState('');
  const [bonusUserId, setBonusUserId] = useState(clients[0]?._id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      const res = await apiRequest('/premium/league', token);
      setData(res);
      if (res.myStanding?.handle) setHandle(res.myStanding.handle);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => { load(); }, []);

  const saveHandle = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/premium/league/join', token, {
        method: 'POST',
        body: JSON.stringify({ handle }),
      });
      onNotify?.(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const awardBonus = async () => {
    if (!bonusUserId) return;
    setBusy(true);
    try {
      const res = await apiRequest('/premium/league/bonus', token, {
        method: 'POST',
        body: JSON.stringify({ userId: bonusUserId, points: 25 }),
      });
      onNotify?.(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const mine = data.myStanding;

  return (
    <div className="panel">
      <PanelHeader title="Gym League System" subtitle="Earn XP from check-ins (+20), completed workouts (+30), meals (+10), and PRs (+25)" />
      {error && <div className="error-banner">{error}</div>}

      {mine && (
        <div className="compact-membership-bar" style={{ marginBottom: 14 }}>
          <div className="compact-membership-left">
            <div className="compact-membership-icon"><Trophy size={16} /></div>
            <div>
              <b>Rank #{mine.rank} · {mine.division} Division</b>
              <small>
                {mine.points} XP {mine.nextAt ? `· ${mine.nextAt - mine.points} XP to next tier` : '· Top Tier'}
              </small>
            </div>
          </div>
          <span className="status-pill success">{mine.points} XP</span>
        </div>
      )}

      {user?.role === 'client' && (
        <form className="row-actions" style={{ marginBottom: 14 }} onSubmit={saveHandle}>
          <input
            className="inline-input"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="Your League nickname"
          />
          <button className="btn-outline small" disabled={busy || !handle.trim()} type="submit">
            Save Name
          </button>
        </form>
      )}

      {isStaff && clients.length > 0 && (
        <div className="row-actions" style={{ marginBottom: 14 }}>
          <select className="inline-select" style={{ flex: 1 }} value={bonusUserId} onChange={(e) => setBonusUserId(e.target.value)}>
            {clients.map((c) => (
              <option key={c._id} value={c._id}>{c.name} (ID {c.memberId || '—'})</option>
            ))}
          </select>
          <button className="btn-primary small" onClick={awardBonus} disabled={busy} type="button">
            Award +25 XP
          </button>
        </div>
      )}

      <div className="attendance-scroll">
        {data.leaderboard.map((row) => (
          <div className="attendance-row" key={row.userId}>
            <div className="mini-avatar" style={{ borderColor: row.divisionColor }}>#{row.rank}</div>
            <div className="mini-name">
              <b>{row.handle} {row.handle !== row.name ? `(${row.name})` : ''}</b>
              <small>
                {row.division} · {row.breakdown.visits} visits · {row.breakdown.completed} workouts · {row.breakdown.prs} PRs
              </small>
            </div>
            <span className="status-pill neutral">{row.points} XP</span>
          </div>
        ))}
        {!data.leaderboard.length && <div className="empty-state">No league members ranked yet.</div>}
      </div>
    </div>
  );
}

export function AchievementCollectionFeature({ token, onNotify }) {
  const [data, setData] = useState({ achievements: [], unlockedCount: 0, totalCount: 0 });
  const [category, setCategory] = useState('All');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await apiRequest('/premium/achievements', token);
    setData(res);
  };

  useEffect(() => { load(); }, []);

  const togglePin = async (badgeKey) => {
    setBusy(true);
    try {
      await apiRequest(`/premium/achievements/${badgeKey}/pin`, token, { method: 'PATCH' });
      onNotify?.('Badge showcase updated');
      await load();
    } catch (err) {
      onNotify?.(err.message);
    } finally {
      setBusy(false);
    }
  };

  const categories = ['All', 'Consistency', 'Strength', 'Nutrition', 'Community', 'Milestones'];
  const visible = data.achievements.filter((a) => category === 'All' || a.category === category);

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3>Achievement Collection</h3>
          <p>{data.unlockedCount} of {data.totalCount} badges unlocked · Pin up to 3 favorites</p>
        </div>
        <select className="inline-select" value={category} onChange={(e) => setCategory(e.target.value)}>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      <div className="badge-grid">
        {visible.map((b) => (
          <div className={`badge-card ${b.unlocked ? 'unlocked' : ''}`} key={b.key}>
            <div className="badge-card-top">
              <div className="workout-icon"><Award size={17} /></div>
              {b.unlocked ? (
                <button
                  className={`icon-btn small ${b.pinned ? 'active-pin' : ''}`}
                  onClick={() => togglePin(b.key)}
                  disabled={busy}
                  title={b.pinned ? 'Unpin badge' : 'Pin badge'}
                  type="button"
                >
                  <Pin size={13} />
                </button>
              ) : (
                <Lock size={14} className="muted-icon" />
              )}
            </div>
            <b>{b.title}</b>
            <small>{b.description}</small>
            <div className="goal-track" style={{ marginTop: 8 }}>
              <span style={{ width: `${b.progressPct}%` }} />
            </div>
            <div className="badge-foot">
              <span>{b.category}</span>
              <span>{b.unlocked ? `Unlocked ${fmtDate(b.unlockedAt)}` : `${b.current}/${b.target}`}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
