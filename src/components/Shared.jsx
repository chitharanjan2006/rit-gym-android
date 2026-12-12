import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, ArrowUpRight, Bell, BellRing, CalendarCheck, Check, CheckCircle2,
  Dumbbell, Edit3, Eye, Flame, Lock, LogOut, MessageCircle, Send, Target, Trash2, TrendingUp, UserRound, Users, X,
} from 'lucide-react';
import { buildWhatsAppUrl, fmtDate, fmtTime, getStatusMeta, getTrainerName, initials, isSameDay, openWhatsAppUrl } from '../utils';
import { APP_THEMES } from '../utils/themes';
import {
  getExternalNotificationPermission,
  requestExternalNotificationPermission,
  sendTestExternalNotification,
} from '../utils/mealNotifications';

export const ThemeSelector = memo(function ThemeSelector({ theme, onSelectTheme }) {
  return (
    <div className="theme-switcher-grid">
      {APP_THEMES.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`theme-card ${theme === item.id ? 'active' : ''}`}
          onClick={() => onSelectTheme(item.id)}
        >
          <div className="theme-swatch-dots">
            {item.swatches.map((hex, i) => (
              <span key={`${item.id}-${i}`} style={{ background: hex }} />
            ))}
          </div>
          <b>{item.name}</b>
          <small>{item.tag}</small>
        </button>
      ))}
    </div>
  );
});

export function PanelHeader({ title, subtitle, action, onAction }) {
  return (
    <div className="panel-header">
      <div>
        <h3>{title}</h3>
        <p>{subtitle}</p>
      </div>
      {action && (
        <button className="text-action" onClick={onAction} type="button">
          {action} <ArrowUpRight size={14} />
        </button>
      )}
    </div>
  );
}

export const AttendanceBarChart = memo(function AttendanceBarChart({ title, subtitle, attendance = [], emptyText = 'No check-ins recorded in the last 7 days' }) {
  const { days, max, totalWeek } = useMemo(() => {
    const computed = Array.from({ length: 7 }, (_, idx) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - idx));
      const count = attendance.filter((a) => isSameDay(a.checkIn, d)).length;
      return {
        key: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3),
        count,
        isToday: idx === 6,
      };
    });
    return {
      days: computed,
      max: Math.max(1, ...computed.map((d) => d.count)),
      totalWeek: computed.reduce((s, d) => s + d.count, 0),
    };
  }, [attendance]);

  return (
    <div className="panel">
      <PanelHeader title={title} subtitle={`${subtitle} · ${totalWeek} total`} />
      {totalWeek === 0 && !attendance.length ? (
        <div className="empty-state">{emptyText}</div>
      ) : (
        <div className="bar-chart" role="img" aria-label={title}>
          {days.map((d) => {
            const heightPct = d.count ? Math.max(14, Math.round((d.count / max) * 100)) : 6;
            return (
              <div className={`bar-col ${d.isToday ? 'today' : ''}`} key={d.key}>
                <span className="bar-num">{d.count}</span>
                <div className="bar-track">
                  <div className={`bar-fill ${d.count > 0 ? 'has-data' : ''}`} style={{ height: `${heightPct}%` }} />
                </div>
                <small>{d.label}</small>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});

export const DonutSummaryChart = memo(function DonutSummaryChart({ title, subtitle, centerValue, centerLabel, segments = [] }) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, Number(s.value || 0)), 0);
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  let offsetAcc = 0;

  return (
    <div className="panel">
      <PanelHeader title={title} subtitle={subtitle} />
      <div className="donut-layout">
        <div className="donut-wrap">
          <svg viewBox="0 0 100 100" className="donut-svg">
            <circle cx="50" cy="50" r={radius} className="donut-bg" />
            {total > 0 &&
              segments.map((seg) => {
                const val = Math.max(0, Number(seg.value || 0));
                if (!val) return null;
                const arcLen = (val / total) * circumference;
                const dashOffset = -offsetAcc;
                offsetAcc += arcLen;
                return (
                  <circle
                    key={seg.label}
                    cx="50"
                    cy="50"
                    r={radius}
                    className="donut-seg"
                    stroke={seg.color}
                    strokeDasharray={`${arcLen} ${circumference}`}
                    strokeDashoffset={dashOffset}
                  />
                );
              })}
          </svg>
          <div className="donut-center">
            <b>{centerValue}</b>
            <small>{centerLabel}</small>
          </div>
        </div>
        <div className="donut-legend">
          {segments.map((seg) => (
            <div className="legend-row" key={seg.label}>
              <span className="legend-dot" style={{ background: seg.color }} />
              <span className="legend-label">{seg.label}</span>
              <b>{seg.value}</b>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

export const StatCard = memo(function StatCard({ item, index = 0 }) {
  const Icon = item.icon;
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span>{item.label}</span>
        <div className="stat-icon">
          <Icon size={18} />
        </div>
      </div>
      <div className="stat-value">{item.value}</div>
      <div className="stat-foot">
        <span className="stat-change">{item.change}</span>
        <span><TrendingUp size={13} /></span>
      </div>
      <div className="stat-accent" style={{ width: `${Math.min(100, 60 + index * 9)}%` }} />
    </div>
  );
});

export const StatusPill = memo(function StatusPill({ expiryDate }) {
  const { label, tone } = getStatusMeta(expiryDate);
  return <span className={`status-pill ${tone}`}>{label}</span>;
});

export function Field({ label, value, onChange, type = 'text', placeholder = '', required = false, minLength, min, max }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type={type}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        minLength={minLength}
        min={min}
        max={max}
      />
    </label>
  );
}

export function Modal({ title, close, children }) {
  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={close} type="button">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmModal({ title, message, confirmLabel = 'Confirm', danger = false, onConfirm, onClose, busy }) {
  return (
    <Modal title={title} close={onClose}>
      <p className="confirm-copy">{message}</p>
      <div className="form-actions">
        <button className="btn-outline" onClick={onClose} type="button" disabled={busy}>
          Cancel
        </button>
        <button className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm} type="button" disabled={busy}>
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

function TableSortTh({ label, sortKey, sortBy, sortDir, onSort }) {
  const active = sortBy === sortKey;
  const Icon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th className={`sortable-th ${active ? 'active' : ''}`}>
      <button type="button" className="th-sort-btn" onClick={() => onSort(sortKey)} title={`Sort by ${label}`}>
        <span>{label}</span>
        <Icon size={12} className="sort-icon" />
      </button>
    </th>
  );
}

export const ClientTable = memo(function ClientTable({ clients, trainers = [], onView, onEdit, onDelete, onWhatsApp }) {
  const [sortBy, setSortBy] = useState('name');
  const [sortDir, setSortDir] = useState('asc');

  const handleSort = (key) => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir('asc');
    }
  };

  const sortedClients = useMemo(() => [...clients].sort((a, b) => {
    const dir = sortDir === 'asc' ? 1 : -1;
    if (sortBy === 'expiryDate') {
      const ta = a.expiryDate ? new Date(a.expiryDate).getTime() : 0;
      const tb = b.expiryDate ? new Date(b.expiryDate).getTime() : 0;
      return (ta - tb) * dir;
    }
    if (sortBy === 'status') {
      const ra = getStatusMeta(a.expiryDate).days ?? 99999;
      const rb = getStatusMeta(b.expiryDate).days ?? 99999;
      return (ra - rb) * dir;
    }
    const getVal = (c) => {
      if (sortBy === 'trainer') return getTrainerName(c, trainers);
      if (sortBy === 'memberId') return c.memberId || '';
      if (sortBy === 'plan') return c.plan || '';
      return c.name || '';
    };
    return String(getVal(a)).localeCompare(String(getVal(b)), undefined, { numeric: true, sensitivity: 'base' }) * dir;
  }), [clients, trainers, sortBy, sortDir]);

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <TableSortTh label="Member" sortKey="name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
            <TableSortTh label="ID" sortKey="memberId" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
            <TableSortTh label="Plan" sortKey="plan" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
            <TableSortTh label="Trainer" sortKey="trainer" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
            <TableSortTh label="Expiry" sortKey="expiryDate" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
            <TableSortTh label="Status" sortKey="status" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
            <th></th>
          </tr>
        </thead>
        <tbody>
          {sortedClients.map((c) => (
            <tr key={c._id}>
              <td>
                <div className="table-person">
                  <div className="mini-avatar">{initials(c.name)}</div>
                  <div>
                    <b>{c.name}</b>
                    <small>{c.email}</small>
                  </div>
                </div>
              </td>
              <td><span className="member-chip">{c.memberId || '—'}</span></td>
              <td>{c.plan || '—'}</td>
              <td>{getTrainerName(c, trainers)}</td>
              <td>{fmtDate(c.expiryDate)}</td>
              <td><StatusPill expiryDate={c.expiryDate} /></td>
              <td>
                <div className="row-actions">
                  {onWhatsApp && (
                    <button
                      className="icon-btn small wa-icon-btn"
                      title="WhatsApp follow-up"
                      onClick={() => onWhatsApp(c)}
                      type="button"
                    >
                      <MessageCircle size={15} />
                    </button>
                  )}
                  <button className="icon-btn small" title="View" onClick={() => onView(c)} type="button">
                    <Eye size={15} />
                  </button>
                  {onEdit && (
                    <button className="icon-btn small" title="Edit" onClick={() => onEdit(c)} type="button">
                      <Edit3 size={15} />
                    </button>
                  )}
                  {onDelete && (
                    <button className="icon-btn small danger-hover" title="Delete" onClick={() => onDelete(c)} type="button">
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!clients.length && <div className="empty-state">No members found.</div>}
    </div>
  );
});

export const NotificationsPage = memo(function NotificationsPage({
  user,
  notices = [],
  notifications = [],
  trainers = [],
  whatsappData = { queue: [], followups: [], automated: false, session: null },
  onSync,
  onMarkOne,
  onMarkAll,
  onSendMessage,
  onOpenWhatsApp,
  onOpenAutoMessages,
  busy,
}) {
  const [recipientId, setRecipientId] = useState('all_trainers');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [showMembershipDetails, setShowMembershipDetails] = useState(false);
  const [extPerm, setExtPerm] = useState('default');
  const [testNote, setTestNote] = useState('');

  React.useEffect(() => {
    getExternalNotificationPermission().then(setExtPerm).catch(() => {});
  }, []);

  const handleEnableExternal = async () => {
    const perm = await requestExternalNotificationPermission();
    setExtPerm(perm);
    if (perm === 'granted') {
      const r = await sendTestExternalNotification();
      setTestNote(r.reason || 'External alerts enabled!');
    } else {
      setTestNote('Please allow notifications in phone/browser settings.');
    }
  };

  const handleTestAlert = async () => {
    const r = await sendTestExternalNotification();
    getExternalNotificationPermission().then(setExtPerm).catch(() => {});
    setTestNote(r.reason || '');
  };

  const submitMessage = async (e) => {
    e.preventDefault();
    const ok = await onSendMessage({ recipientId, title, message, urgent });
    if (ok) {
      setTitle('');
      setMessage('');
      setUrgent(false);
    }
  };

  const sortedAlerts = [...notices].sort((a, b) => a.days - b.days);
  const isTrainer = user?.role === 'trainer';
  const visibleNotifications = isTrainer
    ? notifications.filter((n) => ['diet_confirmed', 'owner_message'].includes(n.type))
    : notifications;

  return (
    <>
      <div className="notif-banner-bar">
        <div>
          <b>
            <BellRing size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
            Outside-App Alerts · {extPerm === 'granted' ? 'Active' : 'Setup Needed'}
          </b>
          <small>
            Receive floating heads-up alerts outside the app (status bar, lockscreen &amp; badge) like Instagram.
            {testNote ? ` (${testNote})` : ''}
          </small>
        </div>
        <div className="notif-banner-actions">
          {extPerm !== 'granted' && (
            <button className="btn-primary small" onClick={handleEnableExternal} type="button">
              <Bell size={14} /> Enable Alerts
            </button>
          )}
          <button className="btn-outline small" onClick={handleTestAlert} type="button">
            <BellRing size={14} /> Test Alert
          </button>
        </div>
      </div>

      {user?.role === 'owner' && (
        <div className="panel">
          <PanelHeader title="Notify trainers" subtitle="Send an announcement or alert directly to your coaching team" />
          <form className="form-grid" onSubmit={submitMessage}>
            <label className="field">
              <span>Recipient</span>
              <select value={recipientId} onChange={(e) => setRecipientId(e.target.value)}>
                <option value="all_trainers">All trainers</option>
                {trainers.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} (ID {t.trainerCode || '—'})
                  </option>
                ))}
              </select>
            </label>
            <Field label="Title" value={title} onChange={setTitle} placeholder="e.g. Schedule update" required />
            <label className="field wide">
              <span>Message</span>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write a message for your trainer(s)…"
                required
              />
            </label>
            <label className="field wide" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} style={{ width: 'auto' }} />
              <span>Mark as urgent</span>
            </label>
            <div className="form-actions">
              <button className="btn-primary" disabled={busy || !trainers.length} type="submit">
                <Send size={15} /> {busy ? 'Sending…' : 'Send notification'}
              </button>
            </div>
          </form>
        </div>
      )}

      {user?.role === 'owner' && (
        <>
          <div className="expiry-summary">
            <div className="expiry-summary-card">
              <span className="summary-dot red-dot" />
              <div>
                <b>{notices.filter((n) => n.days < 0).length}</b>
                <small>Expired</small>
              </div>
            </div>
            <div className="expiry-summary-card">
              <span className="summary-dot orange-dot" />
              <div>
                <b>{notices.filter((n) => n.days >= 0 && n.days <= 3).length}</b>
                <small>Critical · 0–3 days</small>
              </div>
            </div>
            <div className="expiry-summary-card">
              <span className="summary-dot yellow-dot" />
              <div>
                <b>{notices.filter((n) => n.days > 3).length}</b>
                <small>Upcoming · 4–7 days</small>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h3>Upcoming &amp; expired memberships</h3>
                <p>Clients expiring within 7 days or already expired.</p>
              </div>
              <div className="notice-actions">
                <button
                  className="btn-outline small"
                  onClick={() => setShowMembershipDetails((prev) => !prev)}
                  type="button"
                >
                  <Eye size={14} /> {showMembershipDetails ? 'Hide details' : `View details (${sortedAlerts.length})`}
                </button>
                <button className="btn-outline small" onClick={onSync} type="button" disabled={busy}>
                  <Activity size={15} /> Sync alerts
                </button>
                {onOpenAutoMessages && (
                  <button className="btn-whatsapp small" onClick={onOpenAutoMessages} type="button">
                    <MessageCircle size={14} /> Auto Messages
                  </button>
                )}
              </div>
            </div>
            {showMembershipDetails && (
              <>
                {sortedAlerts.map((n) => (
                  <div className="expiry-row" key={n._id}>
                    <div className={`expiry-icon ${n.days < 0 ? 'red' : n.days <= 3 ? 'orange' : 'yellow'}`}>
                      <Bell size={18} />
                    </div>
                    <div className="expiry-person">
                      <b>{n.name} (ID {n.memberId || '—'})</b>
                      <small>{n.phone || n.email} · {n.plan || 'Membership'}</small>
                    </div>
                    <div className="expiry-date">
                      <small>EXPIRY DATE</small>
                      <b>{fmtDate(n.expiryDate)}</b>
                    </div>
                    <div className="expiry-remaining">
                      <b className={n.days < 0 ? 'text-red' : n.days <= 3 ? 'text-orange' : 'text-yellow'}>
                        {n.days < 0 ? `${Math.abs(n.days)}d ago` : n.days === 0 ? 'Today' : `${n.days} days`}
                      </b>
                      <small>{n.days < 0 ? 'Expired' : 'remaining'}</small>
                    </div>
                    <StatusPill expiryDate={n.expiryDate} />
                    {onOpenWhatsApp && (
                      <button
                        className="btn-whatsapp small"
                        onClick={() => onOpenWhatsApp(n)}
                        type="button"
                        title="Send WhatsApp follow-up"
                      >
                        <MessageCircle size={14} /> WhatsApp
                      </button>
                    )}
                  </div>
                ))}
                {!sortedAlerts.length && (
                  <div className="empty-state large">
                    <CheckCircle2 size={22} /> No upcoming expirations in the next 7 days.
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      <div className="panel">
        <div className="panel-header">
          <div>
            <h3>Notification inbox</h3>
            <p>{isTrainer ? 'Client replies and owner messages' : 'All alerts and reminders in one place'}</p>
          </div>
          <div className="notice-actions">
            <button className="btn-outline small" onClick={onSync} type="button" disabled={busy}>
              Refresh
            </button>
            <button className="text-action" onClick={onMarkAll} type="button" disabled={busy}>
              Mark all read <Check size={14} />
            </button>
          </div>
        </div>
        {visibleNotifications.length ? (
          visibleNotifications.map((n) => (
            <div className="notice-item" key={n._id}>
              <span className={`notice-dot ${n.urgent ? 'urgent' : ''}`} />
              <div>
                <b>{n.title}</b>
                <small>{n.message}</small>
                <small>{fmtDate(n.createdAt)} · {fmtTime(n.createdAt)}</small>
              </div>
              {n.read ? (
                <span className="read-label">Read</span>
              ) : (
                <button className="btn-outline small" onClick={() => onMarkOne(n._id)} type="button">
                  Mark read
                </button>
              )}
            </div>
          ))
        ) : (
          <div className="empty-state">
            {isTrainer ? 'No client replies or owner messages yet.' : 'No notifications in your inbox yet.'}
          </div>
        )}
      </div>
    </>
  );
});

export function CheckInBox({
  user,
  openAttendance,
  onSubmitIdCheck,
  busy = false,
  error = '',
  gymWhatsapp = '',
  setPage,
  hideId,
}) {
  const [code, setCode] = useState('');
  const [localError, setLocalError] = useState('');
  const isClient = user?.role === 'client';
  const shouldHideId = hideId ?? isClient;
  const expectedLength = isClient ? 3 : 4;
  const userCode = isClient ? user?.memberId : user?.trainerCode;
  const { days } = isClient ? getStatusMeta(user?.expiryDate) : { days: null };
  const isExpired = isClient && days !== null && days < 0;
  const activeAction = openAttendance ? 'check-out' : 'check-in';
  const shownError = localError || error;

  const triggerAction = async (action) => {
    setLocalError('');
    const cleaned = code.trim();
    if (action === 'check-in' && isExpired) {
      setLocalError('Your subscription has ended. Please subscribe to check in.');
      return;
    }
    if (cleaned.length !== expectedLength) {
      setLocalError(`Enter your ${expectedLength}-digit ${isClient ? 'Member ID' : 'Trainer ID'}`);
      return;
    }
    if (onSubmitIdCheck) {
      const ok = await onSubmitIdCheck(action, cleaned);
      if (ok) setCode('');
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    triggerAction(activeAction);
  };

  return (
    <form className="checkin-black-box" onSubmit={handleSubmit}>
      <div className="member-id-top">
        <small>{isClient ? '3-DIGIT MEMBER CHECK-IN' : 'YOUR 4-DIGIT TRAINER ID'}</small>
        <span className={`status-pill ${isExpired && !openAttendance ? 'danger' : openAttendance ? 'success' : 'neutral'}`}>
          {isExpired && !openAttendance ? 'Please Subscribe' : openAttendance ? 'Checked In' : 'Checked Out'}
        </span>
      </div>

      {!shouldHideId && <strong className="checkin-id-display">{userCode || '—'}</strong>}
      {shouldHideId && (
        <div className="checkin-hidden-label">
          {openAttendance ? 'ACTIVE GYM SESSION' : 'ENTER ID BEFORE ENTRY'}
        </div>
      )}

      {openAttendance && (
        <p className="member-id-sub">
          Checked in at {fmtTime(openAttendance.checkIn)} on {fmtDate(openAttendance.checkIn)}
        </p>
      )}

      {isExpired && (
        <div className="checkin-subscribe-alert">
          <Lock size={16} />
          <div>
            <b>Subscription ended — Please subscribe</b>
            <small>
              Your {user?.plan || 'gym'} plan expired on {fmtDate(user?.expiryDate)}. Check-in is stopped until you subscribe.
            </small>
          </div>
          <div className="checkin-subscribe-actions">
            {setPage && (
              <button className="btn-primary small" type="button" onClick={() => setPage('Membership')}>
                Please subscribe
              </button>
            )}
            {gymWhatsapp && (
              <button
                className="btn-whatsapp small"
                type="button"
                onClick={() => openWhatsAppUrl(
                  buildWhatsAppUrl(
                    gymWhatsapp,
                    `Hi GYM, I'm ${user?.name || 'a member'} (Member ID ${user?.memberId || '—'}). My subscription ended and I would like to subscribe/renew.`
                  )
                )}
              >
                <MessageCircle size={13} /> Renew on WhatsApp
              </button>
            )}
          </div>
        </div>
      )}

      {(!isExpired || openAttendance) && (
        <div className="checkin-input-wrap">
          <input
            type="text"
            inputMode="numeric"
            maxLength={expectedLength}
            placeholder={`Enter ${expectedLength}-digit ${isClient ? 'Member ID' : 'Trainer ID'}`}
            value={code}
            onChange={(e) => {
              setLocalError('');
              setCode(e.target.value.replace(/\D/g, ''));
            }}
            disabled={busy}
          />
        </div>
      )}

      {shownError && <p className="error-text checkin-error">{shownError}</p>}

      <div className="actions">
        <button
          className="btn-primary"
          onClick={() => triggerAction('check-in')}
          disabled={busy || Boolean(openAttendance) || isExpired || code.trim().length !== expectedLength}
          type="button"
        >
          {busy && !openAttendance ? 'Checking in…' : isExpired ? 'Please subscribe' : 'Check in'}
        </button>
        <button
          className="btn-outline"
          onClick={() => triggerAction('check-out')}
          disabled={busy || !openAttendance || code.trim().length !== expectedLength}
          type="button"
        >
          {busy && openAttendance ? 'Checking out…' : 'Check out'}
        </button>
      </div>
    </form>
  );
}

function AttendanceColumn({
  role,
  title,
  subtitle,
  expectedLength,
  history = [],
  todayCount,
  detailsUnlocked = false,
  autoExpandDetails = false,
  onConsumeAutoExpand,
  onRequestUnlockDetails,
  onIdAttendance,
  onMarkUser,
  busy = false,
}) {
  const [code, setCode] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [showDetails, setShowDetails] = useState(false);
  const isTrainer = role === 'trainer';

  useEffect(() => {
    if (!detailsUnlocked) {
      setShowDetails(false);
      return;
    }
    if (autoExpandDetails) {
      setShowDetails(true);
      onConsumeAutoExpand?.();
    }
  }, [detailsUnlocked, autoExpandDetails, onConsumeAutoExpand]);

  useEffect(() => {
    if (!feedback) return undefined;
    const timer = setTimeout(() => setFeedback(null), 6000);
    return () => clearTimeout(timer);
  }, [feedback]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleaned = code.trim();
    if (cleaned.length !== expectedLength) {
      setFeedback({
        type: 'error',
        message: `Enter a ${expectedLength}-digit ${isTrainer ? 'Trainer ID' : 'Member ID'}`,
      });
      return;
    }
    if (!onIdAttendance) return;
    const res = await onIdAttendance(role, cleaned);
    if (res?.ok) {
      setCode('');
      setFeedback({
        type: 'success',
        message: res.message,
        action: res.action,
        time: new Date(),
      });
    } else if (res?.blocked) {
      setCode('');
      setFeedback({
        type: 'blocked',
        message: res.message,
        user: res.user,
      });
    } else {
      setFeedback({
        type: 'error',
        message: res?.message || 'Could not mark attendance',
      });
    }
  };

  return (
    <div className="panel attendance-column">
      <div className="panel-header">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        <span className="status-pill neutral">
          {detailsUnlocked ? `${todayCount} today` : <><Lock size={11} /> Locked</>}
        </span>
      </div>

      <form className="attendance-id-box" onSubmit={handleSubmit}>
        <div className="attendance-id-row">
          <input
            type="text"
            inputMode="numeric"
            maxLength={expectedLength}
            placeholder={`${expectedLength}-digit ${isTrainer ? 'Trainer ID' : 'Client ID'}`}
            value={code}
            onChange={(e) => {
              setFeedback(null);
              setCode(e.target.value.replace(/\D/g, ''));
            }}
            disabled={busy}
            aria-label={title}
          />
          <button
            className="btn-primary"
            type="submit"
            disabled={busy || code.trim().length !== expectedLength}
          >
            {busy ? 'Marking…' : 'Mark'}
          </button>
        </div>

        {feedback?.type === 'success' && (
          <div className="attendance-feedback success">
            <CheckCircle2 size={16} />
            <div>
              <b>{feedback.message}</b>
              <small>
                {feedback.action === 'check-out' ? 'Checked Out' : 'Checked In'} · {fmtTime(feedback.time)}
              </small>
            </div>
          </div>
        )}

        {feedback?.type === 'blocked' && (
          <div className="checkin-subscribe-alert attendance-feedback-block">
            <Lock size={16} />
            <div>
              <b>Subscription ended — Blocked</b>
              <small>{feedback.message}</small>
            </div>
          </div>
        )}

        {feedback?.type === 'error' && (
          <p className="error-text attendance-feedback-error">{feedback.message}</p>
        )}
      </form>

      <button
        className="btn-outline full small attendance-details-toggle"
        onClick={() => {
          if (!detailsUnlocked) {
            onRequestUnlockDetails?.(role);
            return;
          }
          setShowDetails((prev) => !prev);
        }}
        type="button"
      >
        {detailsUnlocked ? <Eye size={14} /> : <Lock size={14} />}
        {detailsUnlocked
          ? (showDetails ? 'Hide check-in / check-out details' : `Check-in / Check-out details (${history.length})`)
          : 'Check-in / Check-out details (Password required)'}
      </button>

      {detailsUnlocked && showDetails && (
        <div className="attendance-subblock">
          <div className="attendance-subhead">
            <span>{isTrainer ? 'Trainer' : 'Client'} check-in / check-out details</span>
            <small>{history.length}</small>
          </div>
          <div className="attendance-scroll">
            {history.slice(0, 20).map((a) => {
              const idBadge = isTrainer
                ? `TID ${a.trainerCode || a.userId?.trainerCode || '—'}`
                : `ID ${a.memberId || a.userId?.memberId || '—'}`;
              const targetUserId = a.userId?._id || a.userId;
              return (
                <div className="attendance-row" key={a._id}>
                  <div className={`mini-avatar ${isTrainer ? 'purple' : ''}`}>
                    {initials(a.userId?.name || 'U')}
                  </div>
                  <div className="mini-name">
                    <b>{a.userId?.name || 'User'} · {idBadge}</b>
                    <small>
                      {a.date || fmtDate(a.checkIn)} · In: {fmtTime(a.checkIn)} · Out: {a.checkOut ? fmtTime(a.checkOut) : 'Active'}
                    </small>
                  </div>
                  {a.checkOut ? (
                    <span className="status-pill neutral">Checked Out</span>
                  ) : (
                    <div className="row-actions">
                      <span className="status-pill success">Checked In</span>
                      {onMarkUser && targetUserId && (
                        <button
                          className="btn-outline small"
                          onClick={() => onMarkUser(targetUserId, 'check-out')}
                          type="button"
                          disabled={busy}
                        >
                          Check out
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {!history.length && (
              <div className="empty-state">No {isTrainer ? 'trainer' : 'client'} check-in / check-out details yet.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function AttendancePage({
  attendance = [],
  unlocked = false,
  detailsUnlocked = false,
  expandedRoleHint = null,
  onConsumeExpandedRoleHint,
  privacyBusy = false,
  privacyError = '',
  customPrivacyPassword = false,
  onUnlockAttendance,
  onCancelGate,
  onRequestUnlockDetails,
  onLockDetails,
  onRequestCloseAttendance,
  onSetPrivacyPassword,
  onMarkUser,
  onIdAttendance,
  busy = false,
}) {
  const [openPassword, setOpenPassword] = useState('');
  const [setPwdOpen, setSetPwdOpen] = useState(false);
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');

  useEffect(() => {
    if (!unlocked || !detailsUnlocked) {
      setSetPwdOpen(false);
    }
  }, [unlocked, detailsUnlocked]);

  if (!unlocked) {
    const handleOpenSubmit = async (e) => {
      e.preventDefault();
      if (!openPassword) return;
      const ok = await onUnlockAttendance?.(openPassword);
      if (ok) setOpenPassword('');
    };

    return (
      <div className="att-privacy-gate">
        <div className="att-privacy-icon"><Lock size={26} /></div>
        <div className="att-privacy-badge"><Lock size={12} /> ENCRYPTED PRIVACY GATE</div>
        <h3>Attendance Page Locked</h3>
        <p>
          For member privacy, check-in details, IDs, and attendance logs are encrypted behind your{' '}
          {customPrivacyPassword ? 'Attendance Privacy Password' : 'Account Password'}. Enter password to open. Once inside, viewing others&apos; details or leaving Attendance also requires password.
        </p>
        <form onSubmit={handleOpenSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input
            type="password"
            value={openPassword}
            onChange={(e) => setOpenPassword(e.target.value)}
            placeholder="Enter password to open Attendance"
            required
            autoFocus
            style={{
              background: 'var(--input-bg)',
              border: '1px solid var(--line)',
              borderRadius: 10,
              padding: '12px 14px',
              color: 'var(--white)',
              fontSize: 14,
              outline: 0,
            }}
          />
          {privacyError && <p className="error-text" style={{ margin: 0 }}>{privacyError}</p>}
          <button className="btn-primary full" disabled={privacyBusy} type="submit">
            <Lock size={15} /> {privacyBusy ? 'Unlocking…' : 'Open Attendance Page'}
          </button>
          {onCancelGate && (
            <button className="btn-outline full" onClick={onCancelGate} disabled={privacyBusy} type="button">
              Back to Dashboard
            </button>
          )}
        </form>
      </div>
    );
  }

  const todayRows = attendance.filter((a) => isSameDay(a.checkIn));
  const clientLogs = attendance.filter((a) => a.role !== 'trainer');
  const trainerLogs = attendance.filter((a) => a.role === 'trainer');
  const clientTodayCount = todayRows.filter((a) => a.role !== 'trainer').length;
  const trainerTodayCount = todayRows.filter((a) => a.role === 'trainer').length;

  const handleSetPwdSubmit = async (e) => {
    e.preventDefault();
    const ok = await onSetPrivacyPassword?.({ currentPassword: curPwd, newPassword: newPwd });
    if (ok) {
      setCurPwd('');
      setNewPwd('');
      setSetPwdOpen(false);
    }
  };

  return (
    <>
      <div className="att-privacy-bar">
        <div>
          <b>{detailsUnlocked ? 'Attendance Details Unlocked' : 'Attendance Kiosk Protected'}</b>
          <small>
            {detailsUnlocked
              ? 'Others’ check-in / check-out details are visible · Leaving Attendance still requires password'
              : 'ID check-in is active · Going outside or seeing others’ details requires password'}
          </small>
        </div>
        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          {detailsUnlocked ? (
            <>
              <button className="btn-outline small" onClick={() => onLockDetails?.()} type="button">
                <Lock size={14} /> Hide &amp; Lock Details
              </button>
              <button className="btn-outline small" onClick={() => setSetPwdOpen(true)} type="button">
                Privacy Password
              </button>
            </>
          ) : (
            <button className="btn-outline small" onClick={() => onRequestUnlockDetails?.('all')} type="button">
              <Eye size={14} /> View Details
            </button>
          )}
          <button
            className="btn-primary small"
            onClick={() => onRequestCloseAttendance?.()}
            type="button"
          >
            <Lock size={14} /> Close &amp; Lock Attendance
          </button>
        </div>
      </div>

      <div className="stat-grid">
        <StatCard
          item={{
            label: "Today's check-ins",
            value: detailsUnlocked ? todayRows.length : '••',
            change: detailsUnlocked ? 'Clients + trainers' : 'Locked · Password required',
            icon: CheckCircle2,
          }}
          index={0}
        />
        <StatCard
          item={{
            label: 'Active in gym',
            value: detailsUnlocked ? attendance.filter((a) => !a.checkOut).length : '••',
            change: detailsUnlocked ? 'Not checked out' : 'Locked · Password required',
            icon: CalendarCheck,
          }}
          index={1}
        />
        <StatCard
          item={{
            label: 'Clients today',
            value: detailsUnlocked ? clientTodayCount : '••',
            change: detailsUnlocked ? 'Member check-ins' : 'Locked · Password required',
            icon: Users,
          }}
          index={2}
        />
        <StatCard
          item={{
            label: 'Trainers today',
            value: detailsUnlocked ? trainerTodayCount : '••',
            change: detailsUnlocked ? 'Coach check-ins' : 'Locked · Password required',
            icon: Activity,
          }}
          index={3}
        />
      </div>

      <div className="attendance-split-grid">
        <AttendanceColumn
          role="client"
          title="Clients Attendance"
          subtitle="Enter a 3-digit Member ID to mark attendance"
          expectedLength={3}
          history={detailsUnlocked ? clientLogs : []}
          todayCount={clientTodayCount}
          detailsUnlocked={detailsUnlocked}
          autoExpandDetails={expandedRoleHint === 'client'}
          onConsumeAutoExpand={onConsumeExpandedRoleHint}
          onRequestUnlockDetails={onRequestUnlockDetails}
          onIdAttendance={onIdAttendance}
          onMarkUser={onMarkUser}
          busy={busy}
        />
        <AttendanceColumn
          role="trainer"
          title="Trainers Attendance"
          subtitle="Enter a 4-digit Trainer ID to mark attendance"
          expectedLength={4}
          history={detailsUnlocked ? trainerLogs : []}
          todayCount={trainerTodayCount}
          detailsUnlocked={detailsUnlocked}
          autoExpandDetails={expandedRoleHint === 'trainer'}
          onConsumeAutoExpand={onConsumeExpandedRoleHint}
          onRequestUnlockDetails={onRequestUnlockDetails}
          onIdAttendance={onIdAttendance}
          onMarkUser={onMarkUser}
          busy={busy}
        />
      </div>

      {setPwdOpen && (
        <Modal title="Attendance Privacy Password" close={() => setSetPwdOpen(false)}>
          <form className="form-grid" onSubmit={handleSetPwdSubmit}>
            <p className="confirm-copy field wide" style={{ marginBottom: 4 }}>
              Set a separate password for Attendance privacy, or leave the new password empty to use your login password.
            </p>
            <Field
              label="Current password"
              type="password"
              value={curPwd}
              onChange={setCurPwd}
              placeholder="Current password"
              required
            />
            <Field
              label="New attendance password (optional)"
              type="password"
              value={newPwd}
              onChange={setNewPwd}
              placeholder="Min 4 chars (or blank to reset)"
            />
            {privacyError && <p className="error-text field wide">{privacyError}</p>}
            <div className="form-actions">
              <button className="btn-outline" onClick={() => setSetPwdOpen(false)} type="button">Cancel</button>
              <button className="btn-primary" disabled={privacyBusy} type="submit">
                {privacyBusy ? 'Saving…' : 'Save Password'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

const SIMPLE_WORKOUT_STATUS = {
  Planned: 'Not Started',
  'In Progress': 'In Progress',
  Completed: 'Completed',
};

const splitWorkoutSteps = (details = '') =>
  String(details || '')
    .split(/[\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);

export const WorkoutPage = memo(function WorkoutPage({ workouts = [], canManage = false, onEditProgress, onDelete }) {
  const [selectedClient, setSelectedClient] = useState('All');
  const [sortBy, setSortBy] = useState('client');
  const [sortDir, setSortDir] = useState('asc');

  const handleSort = (key) => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir('asc');
    }
  };

  const clientNames = useMemo(
    () => [...new Set(workouts.map((w) => w.clientId?.name || 'Client'))].sort((a, b) => a.localeCompare(b)),
    [workouts]
  );

  const visibleWorkouts = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...workouts]
      .filter((w) => selectedClient === 'All' || (w.clientId?.name || 'Client') === selectedClient)
      .sort((a, b) => {
        const getVal = (w) => {
          if (sortBy === 'title') return w.title || '';
          if (sortBy === 'day') return w.day || '';
          if (sortBy === 'sets') return w.sets || '';
          if (sortBy === 'status') return SIMPLE_WORKOUT_STATUS[w.status] || w.status || 'Not Started';
          return w.clientId?.name || '';
        };
        return String(getVal(a)).localeCompare(String(getVal(b)), undefined, { numeric: true, sensitivity: 'base' }) * dir;
      });
  }, [workouts, selectedClient, sortBy, sortDir]);

  if (canManage) {

    return (
      <div className="panel">
        <div className="mis-table-header">
          <div>
            <h3>Client workouts</h3>
            <p>{visibleWorkouts.length} workout plan(s) · Click any column to sort</p>
          </div>
          {clientNames.length > 0 && (
            <select
              className="inline-select"
              value={selectedClient}
              onChange={(e) => setSelectedClient(e.target.value)}
              aria-label="Filter by client"
            >
              <option value="All">All Clients ({clientNames.length})</option>
              {clientNames.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          )}
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <TableSortTh label="Client" sortKey="client" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <TableSortTh label="Workout" sortKey="title" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <TableSortTh label="Day" sortKey="day" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <TableSortTh label="Sets & Reps" sortKey="sets" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <TableSortTh label="Status" sortKey="status" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleWorkouts.map((w) => {
                const statusLabel = SIMPLE_WORKOUT_STATUS[w.status] || w.status || 'Not Started';
                return (
                  <tr key={w._id}>
                    <td>
                      <b>{w.clientId?.name || 'Client'}</b>
                      {w.clientId?.memberId && (
                        <> <span className="member-chip">ID {w.clientId.memberId}</span></>
                      )}
                    </td>
                    <td>{w.title}</td>
                    <td>{w.day || 'Weekly'}</td>
                    <td>{w.sets || '3 sets × 12 reps'}</td>
                    <td>
                      <span className={`status-pill ${w.status === 'Completed' ? 'success' : w.status === 'In Progress' ? 'warning' : 'neutral'}`}>
                        {statusLabel}
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        <button className="btn-outline small" onClick={() => onEditProgress(w)} type="button">
                          <Edit3 size={13} /> Update
                        </button>
                        <button className="icon-btn small danger-hover" onClick={() => onDelete(w)} title="Delete workout" type="button">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!visibleWorkouts.length && <div className="empty-state">No workout plans available yet.</div>}
        </div>
      </div>
    );
  }

  return (
    <div className="workout-grid">
      {workouts.map((w) => {
        const pct = Number(w.progress || 0);
        const steps = splitWorkoutSteps(w.details);
        const statusLabel = SIMPLE_WORKOUT_STATUS[w.status] || w.status || 'Not Started';
        return (
          <div className="workout-card" key={w._id}>
            <div className="workout-top">
              <div className="workout-icon"><Dumbbell size={19} /></div>
              <span className="workout-day">{w.day || 'Weekly'}</span>
            </div>
            <h3>{w.title}</h3>

            <div className="workout-meta">
              <span><UserRound size={14} /> <b>Client:</b> {w.clientId?.name || 'Client'}</span>
              <span><Target size={14} /> <b>Sets &amp; Reps:</b> {w.sets || '3 sets of 12 reps'}</span>
            </div>

            <div className="workout-detail-box">
              <small>EXERCISES TO DO</small>
              {steps.length > 1 ? (
                <ul className="workout-step-list">
                  {steps.map((step, idx) => (
                    <li key={`${w._id}-step-${idx}`}>{step}</li>
                  ))}
                </ul>
              ) : (
                <p>{steps[0] || 'Follow your trainer’s warm-up and exercise routine.'}</p>
              )}
            </div>

            <div className="progress-box">
              <div className="progress-head">
                <span>Status: <b>{statusLabel}</b></span>
                <b>{pct}% done</b>
              </div>
              <div className="goal-track"><span style={{ width: `${pct}%` }} /></div>
              {w.progressNote && (
                <div className="progress-note">
                  <b>Note:</b> {w.progressNote}
                </div>
              )}
            </div>

            <div className="workout-bottom">
              <span>Trainer: {w.trainerId?.name || 'Trainer'}</span>
              <span className={`status-pill ${w.status === 'Completed' ? 'success' : w.status === 'In Progress' ? 'warning' : 'neutral'}`}>
                {statusLabel}
              </span>
            </div>
          </div>
        );
      })}
      {!workouts.length && <div className="empty-state">No workout plans available yet.</div>}
    </div>
  );
});

export const ReportsPage = memo(function ReportsPage({ clients, trainers, plans, attendance }) {
  const activeCount = clients.filter((c) => {
    const { days } = getStatusMeta(c.expiryDate);
    return days === null || days >= 0;
  }).length;
  const expiredCount = clients.length - activeCount;
  const todayRows = attendance.filter((a) => isSameDay(a.checkIn));
  const planNames = plans.length ? plans.map((p) => p.name) : [...new Set(clients.map((c) => c.plan).filter(Boolean))];
  const maxPlanCount = Math.max(1, ...planNames.map((name) => clients.filter((c) => c.plan === name).length));

  return (
    <>
      <div className="stat-grid">
        <StatCard item={{ label: 'Total members', value: clients.length, change: 'All registrations', icon: Users }} index={0} />
        <StatCard item={{ label: 'Active / Expired', value: `${activeCount} / ${expiredCount}`, change: 'Membership status', icon: CheckCircle2 }} index={1} />
        <StatCard item={{ label: 'Attendance today', value: todayRows.length, change: 'Clients + trainers', icon: CalendarCheck }} index={2} />
        <StatCard item={{ label: 'Coaching team', value: trainers.length, change: 'Active trainers', icon: Dumbbell }} index={3} />
      </div>
      <div className="dashboard-grid">
        <div className="panel">
          <PanelHeader title="Membership distribution" subtitle="Live members per plan" />
          {planNames.map((name) => {
            const count = clients.filter((c) => c.plan === name).length;
            const width = Math.round((count / maxPlanCount) * 100);
            return (
              <div className="distribution-row" key={name}>
                <span>{name}</span>
                <div className="distribution-track"><i style={{ width: `${width}%` }} /></div>
                <b>{count}</b>
              </div>
            );
          })}
          {!planNames.length && <div className="empty-state">No plans configured yet.</div>}
        </div>
        <div className="panel">
          <PanelHeader title="Today's attendance breakdown" subtitle="Verified ID check-ins" />
          <div className="report-big">
            {todayRows.length}
            <small>
              {todayRows.filter((a) => a.role !== 'trainer').length} clients · {todayRows.filter((a) => a.role === 'trainer').length} trainers checked in today
            </small>
          </div>
          <div className="report-note">
            <TrendingUp size={15} /> {attendance.length} total attendance records in MongoDB.
          </div>
        </div>
      </div>
    </>
  );
});

export const ProgressPage = memo(function ProgressPage({ user, clients = [], workouts = [], attendance = [], onEditUser, onEditWorkout }) {
  if (user?.role === 'trainer') {
    return (
      <>
        <div className="stat-grid">
          <StatCard item={{ label: 'Assigned clients', value: clients.length, change: 'Active roster', icon: Users }} index={0} />
          <StatCard item={{ label: 'Workout plans', value: workouts.length, change: 'Managed plans', icon: Dumbbell }} index={1} />
          <StatCard item={{ label: 'Completed plans', value: workouts.filter((w) => w.status === 'Completed').length, change: '100% finished', icon: CheckCircle2 }} index={2} />
          <StatCard item={{ label: 'Client check-ins', value: attendance.length, change: 'Recorded visits', icon: CalendarCheck }} index={3} />
        </div>

        <div className="panel">
          <PanelHeader title="Workout progress tracking" subtitle="Update completion % and coaching notes for assigned workouts" />
          {workouts.map((w) => (
            <div className="attendance-row" key={w._id}>
              <div className="workout-icon"><Dumbbell size={17} /></div>
              <div className="mini-name">
                <b>{w.clientId?.name || 'Client'} · {w.title}</b>
                <small>{w.status || 'Planned'} · {Number(w.progress || 0)}% {w.progressNote ? `· ${w.progressNote}` : ''}</small>
              </div>
              <button className="btn-outline small" onClick={() => onEditWorkout(w)} type="button">
                <Edit3 size={14} /> Update
              </button>
            </div>
          ))}
          {!workouts.length && <div className="empty-state">Create a workout plan first to track progress.</div>}
        </div>

        <div className="panel">
          <PanelHeader title="Client weight milestones" subtitle="Current vs target weight" />
          {clients.map((c) => (
            <div className="attendance-row" key={c._id}>
              <div className="mini-avatar">{initials(c.name)}</div>
              <div className="mini-name">
                <b>{c.name}</b>
                <small>Current: {c.weight ? `${c.weight} kg` : 'Not set'} · Target: {c.goalWeight ? `${c.goalWeight} kg` : 'Not set'}</small>
              </div>
              <button className="btn-outline small" onClick={() => onEditUser(c)} type="button">
                <Edit3 size={14} /> Metrics
              </button>
            </div>
          ))}
          {!clients.length && <div className="empty-state">No clients assigned yet.</div>}
        </div>
      </>
    );
  }

  const current = Number(user?.weight || 0);
  const goal = Number(user?.goalWeight || 0);
  const diff = current && goal ? Math.abs(current - goal).toFixed(1) : null;
  const pct = current && goal ? Math.min(100, Math.max(10, Math.round((Math.min(current, goal) / Math.max(current, goal)) * 100))) : 0;
  const avgWorkout = workouts.length ? Math.round(workouts.reduce((sum, w) => sum + Number(w.progress || 0), 0) / workouts.length) : 0;

  return (
    <>
      <div className="stat-grid">
        <StatCard item={{ label: 'Current weight', value: current ? `${current} kg` : 'Not set', change: 'Body weight', icon: Activity }} index={0} />
        <StatCard item={{ label: 'Goal weight', value: goal ? `${goal} kg` : 'Not set', change: diff ? `${diff} kg to goal` : 'Tap Update metrics', icon: Target }} index={1} />
        <StatCard item={{ label: 'Workout progress', value: `${avgWorkout}%`, change: `${workouts.length} plans`, icon: Flame }} index={2} />
        <StatCard item={{ label: 'Total sessions', value: attendance.length, change: 'Check-ins logged', icon: CheckCircle2 }} index={3} />
      </div>

      <div className="panel">
        <PanelHeader title="Your fitness milestone" subtitle="Keep your focus on the next target" action="Update metrics" onAction={() => onEditUser(user)} />
        <div className="goal-row">
          <div className="goal-icon"><Target size={19} /></div>
          <div className="goal-info">
            <b>{goal ? `Reach ${goal} kg` : 'Set your target weight'}</b>
            <small>Current: {current ? `${current} kg` : 'Not logged'} · Target: {goal ? `${goal} kg` : 'Not set'}</small>
            <div className="goal-track"><span style={{ width: `${pct}%` }} /></div>
          </div>
          <b>{pct}%</b>
        </div>
      </div>
    </>
  );
});

export const ProfilePage = memo(function ProfilePage({ user, buildId, theme, onSelectTheme, onCheckUpdate, onEdit }) {
  return (
    <div className="panel profile-panel">
      <div className="profile-cover" />
      <div className="profile-main">
        <div className="large-avatar">{initials(user?.name)}</div>
        <div>
          <h2>{user?.name}</h2>
          <p>{user?.role?.toUpperCase()} · GYM</p>
        </div>
        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          {onCheckUpdate && (
            <button className="btn-outline small" onClick={onCheckUpdate} type="button">
              <Activity size={14} /> Check update
            </button>
          )}
          <button className="btn-outline small" onClick={onEdit} type="button">
            <Edit3 size={15} /> Edit profile
          </button>
        </div>
      </div>
      <div className="detail-grid">
        {[
          ['Full name', user?.name || '—'],
          ['Email address', user?.email || '—'],
          ['Recovery email', user?.recoveryEmail || 'Not set (Add for forgot password)'],
          ['Phone number', user?.phone || 'Not set'],
          ['WhatsApp number', user?.whatsappNumber || user?.phone || 'Not set'],
          ['WhatsApp alerts', user?.whatsappOptIn === false ? 'Paused' : 'Connected'],
          ['Account role', user?.role || '—'],
          ['App live sync', buildId ? `Auto-update (${buildId})` : 'Auto-update'],
          ...(user?.role === 'client'
            ? [
                ['Member ID (3-digit)', user?.memberId || '—'],
                ['Weight', user?.weight ? `${user.weight} kg` : 'Not set'],
              ]
            : user?.role === 'trainer'
              ? [
                  ['Trainer ID (4-digit)', user?.trainerCode || '—'],
                  ['Specialty', user?.specialty || 'Not set'],
                  ['Experience', user?.experience || 'Not set'],
                ]
              : []),
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <b>{v}</b>
          </div>
        ))}
      </div>
      {onSelectTheme && (
        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
          <PanelHeader
            title="App Color Theme"
            subtitle="Switch seamlessly across 5 solid color themes"
          />
          <ThemeSelector theme={theme} onSelectTheme={onSelectTheme} />
        </div>
      )}
    </div>
  );
});

export const SettingsPage = memo(function SettingsPage({ user, onEditProfile, onRequestLogout }) {
  return (
    <div className="panel settings-panel">
      <PanelHeader title="Account & workspace" subtitle="Manage your profile details and account session" />
      <div className="setting-row">
        <div>
          <b>Profile details</b>
          <small>Signed in as {user?.name} ({user?.email})</small>
        </div>
        <button className="btn-outline small" onClick={onEditProfile} type="button">
          Edit profile
        </button>
      </div>
      <div className="setting-row">
        <div>
          <b>Session</b>
          <small>Sign out of your {user?.role} account</small>
        </div>
        <button className="btn-outline small" onClick={onRequestLogout} type="button">
          Sign out
        </button>
      </div>
    </div>
  );
});
