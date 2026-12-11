import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, ArrowUpDown, Check, CheckCircle2, Clock3, Edit3, FileText,
  MessageCircle, Plus, RefreshCw, RotateCcw, Search, Send, Sparkles, Trash2, Zap,
} from 'lucide-react';
import { apiRequest } from '../api';
import { fmtDate, fmtTime, initials, openWhatsAppUrl } from '../utils';
import { Modal } from './Shared';

const CATEGORY_LABELS = {
  all: 'All',
  registration: 'Registration',
  subscription: 'Subscription',
  diet: 'Diet',
  workout: 'Workout',
  attendance: 'Attendance',
  custom: 'Custom',
};

const TEMPLATE_VARIABLES = [
  ['{{firstName}}', 'First name'],
  ['{{name}}', 'Full name'],
  ['{{memberId}}', 'Member ID'],
  ['{{plan}}', 'Plan name'],
  ['{{startDate}}', 'Start date'],
  ['{{expiryDate}}', 'Expiry date'],
  ['{{daysLeftText}}', 'Days left'],
  ['{{expiredDays}}', 'Days expired'],
  ['{{trainerName}}', 'Trainer'],
  ['{{mealName}}', 'Meal name'],
  ['{{foodItems}}', 'Food items'],
  ['{{scheduledTime}}', 'Meal time'],
  ['{{caloriesText}}', 'Calories'],
  ['{{notesText}}', 'Meal notes'],
  ['{{workoutTitle}}', 'Workout title'],
  ['{{workoutDay}}', 'Workout day'],
  ['{{workoutSets}}', 'Sets/reps'],
  ['{{checkInTime}}', 'Check-in time'],
  ['{{gymName}}', 'GYM'],
];

const SAMPLE_VARS = {
  gymName: 'GYM',
  firstName: 'Arjun',
  name: 'Arjun Kumar',
  memberId: '104',
  plan: 'Monthly Pro',
  startDate: '07 Dec 2026',
  expiryDate: '06 Jan 2027',
  daysLeft: '3',
  daysLeftText: 'in 3 days',
  expiredDays: '3',
  trainerName: 'Coach Vikram',
  mealName: 'Pre-Workout Meal',
  foodItems: 'Oats, 2 Boiled Eggs & Banana',
  scheduledTime: '06:30',
  calories: '420',
  caloriesText: ' (420 kcal)',
  notes: 'Drink 500ml water',
  notesText: ' · Note: Drink 500ml water',
  workoutTitle: 'Upper Body Push',
  workoutDay: 'Monday',
  workoutSets: '4 sets × 10 reps',
  checkInTime: '06:45 AM',
};

function renderPreview(body, vars = SAMPLE_VARS) {
  return String(body || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => vars[k] ?? '');
}

function renderClientDraft(body, client) {
  if (!client) return renderPreview(body);
  const firstName = String(client.name || 'Member').trim().split(/\s+/)[0];
  return renderPreview(body, {
    ...SAMPLE_VARS,
    name: client.name || 'Member',
    firstName,
    memberId: client.memberId || '—',
    plan: client.plan || 'Membership',
    startDate: client.startDate ? fmtDate(client.startDate) : 'Today',
    expiryDate: client.expiryDate ? fmtDate(client.expiryDate) : 'Active',
    trainerName: client.trainerId?.name || 'your coach',
  });
}

function LogSortableTh({ label, sortKey, sortBy, sortDir, onSort }) {
  const active = sortBy === sortKey;
  const Icon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th className={`sortable-th ${active ? 'active' : ''}`}>
      <button type="button" className="th-sort-btn" onClick={() => onSort(sortKey)}>
        <span>{label}</span>
        <Icon size={12} className="sort-icon" />
      </button>
    </th>
  );
}

export function AutoMessagesPage({
  token,
  user,
  clients = [],
  whatsappData,
  onConnectWhatsApp,
  onDisconnectWhatsApp,
  onRefresh,
  onOpenWhatsApp,
  onSendFollowUp,
  onNotify,
  busy = false,
}) {
  const [tab, setTab] = useState('');
  const [category, setCategory] = useState('all');
  const [tplSearch, setTplSearch] = useState('');
  const [logSearch, setLogSearch] = useState('');
  const [logStatus, setLogStatus] = useState('All');
  const [logStage, setLogStage] = useState('All');
  const [logSortBy, setLogSortBy] = useState('createdAt');
  const [logSortDir, setLogSortDir] = useState('desc');
  const [localBusy, setLocalBusy] = useState(false);

  // Template Modal state
  const [editingTpl, setEditingTpl] = useState(null);
  const [tplForm, setTplForm] = useState({ name: '', category: 'custom', description: '', body: '', enabled: true });
  const textareaRef = useRef(null);

  // Quick Send state
  const [quickClientId, setQuickClientId] = useState(clients[0]?._id || '');
  const [quickTemplateKey, setQuickTemplateKey] = useState('');
  const [quickMessage, setQuickMessage] = useState('');

  const templates = whatsappData?.templates || [];
  const followups = whatsappData?.followups || [];
  const queue = whatsappData?.queue || [];

  const stats = useMemo(() => {
    const enabledTriggers = templates.filter((t) => t.isSystem && t.enabled).length;
    const totalTriggers = templates.filter((t) => t.isSystem).length;
    const sent = followups.filter((f) => f.status === 'sent').length;
    const pending = followups.filter((f) => f.status === 'pending').length;
    const failed = followups.filter((f) => f.status === 'failed').length;
    return { enabledTriggers, totalTriggers, sent, pending, failed };
  }, [templates, followups]);

  const filteredTemplates = useMemo(() => {
    const q = tplSearch.toLowerCase();
    return templates.filter((t) => {
      const catOk = category === 'all' || t.category === category;
      const qOk = `${t.name} ${t.description} ${t.body} ${t.category}`.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [templates, category, tplSearch]);

  const stageOptions = useMemo(() => {
    const labels = new Set(followups.map((f) => f.stageLabel).filter(Boolean));
    return [...labels];
  }, [followups]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.toLowerCase();
    const list = followups.filter((f) => {
      const clientName = f.clientId?.name || '';
      const memberId = f.clientId?.memberId || '';
      const qOk = `${clientName} ${memberId} ${f.stageLabel} ${f.message} ${f.phone || ''}`.toLowerCase().includes(q);
      const statusOk = logStatus === 'All' || f.status === logStatus.toLowerCase();
      const stageOk = logStage === 'All' || f.stageLabel === logStage;
      return qOk && statusOk && stageOk;
    });

    const dir = logSortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const getVal = (row) => {
        if (logSortBy === 'name') return row.clientId?.name || '';
        if (logSortBy === 'memberId') return row.clientId?.memberId || '';
        if (logSortBy === 'createdAt') return new Date(row.sentAt || row.createdAt).getTime();
        return row[logSortBy] || '';
      };
      const va = getVal(a);
      const vb = getVal(b);
      if (typeof va === 'number' || typeof vb === 'number') return (Number(va) - Number(vb)) * dir;
      return String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }, [followups, logSearch, logStatus, logStage, logSortBy, logSortDir]);

  const handleSortLog = (key) => {
    if (logSortBy === key) {
      setLogSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setLogSortBy(key);
      setLogSortDir(key === 'createdAt' ? 'desc' : 'asc');
    }
  };

  const openNewTemplate = () => {
    setEditingTpl({ isNew: true });
    setTplForm({
      name: '',
      category: 'custom',
      description: 'Reusable message template',
      body: 'Hi {{firstName}}, ',
      enabled: true,
    });
  };

  const openEditTemplate = (tpl) => {
    setEditingTpl(tpl);
    setTplForm({
      name: tpl.name,
      category: tpl.category || 'custom',
      description: tpl.description || '',
      body: tpl.body || '',
      enabled: Boolean(tpl.enabled),
    });
  };

  const insertVariable = (varToken) => {
    const el = textareaRef.current;
    if (!el) {
      setTplForm((p) => ({ ...p, body: `${p.body}${varToken}` }));
      return;
    }
    const start = el.selectionStart ?? tplForm.body.length;
    const end = el.selectionEnd ?? tplForm.body.length;
    const next = tplForm.body.slice(0, start) + varToken + tplForm.body.slice(end);
    setTplForm((p) => ({ ...p, body: next }));
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + varToken.length, start + varToken.length);
    }, 0);
  };

  const saveTemplate = async (e) => {
    e.preventDefault();
    setLocalBusy(true);
    try {
      if (editingTpl?.isNew) {
        await apiRequest('/whatsapp/templates', token, {
          method: 'POST',
          body: JSON.stringify(tplForm),
        });
        onNotify?.('Template created');
      } else {
        await apiRequest(`/whatsapp/templates/${editingTpl._id}`, token, {
          method: 'PATCH',
          body: JSON.stringify(tplForm),
        });
        onNotify?.('Template updated');
      }
      setEditingTpl(null);
      await onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'Could not save template');
    } finally {
      setLocalBusy(false);
    }
  };

  const toggleTemplateEnabled = async (tpl) => {
    setLocalBusy(true);
    try {
      await apiRequest(`/whatsapp/templates/${tpl._id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !tpl.enabled }),
      });
      onNotify?.(`${tpl.name} ${!tpl.enabled ? 'enabled' : 'paused'}`);
      await onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'Failed to update template');
    } finally {
      setLocalBusy(false);
    }
  };

  const resetTemplateDefault = async (tpl) => {
    setLocalBusy(true);
    try {
      await apiRequest(`/whatsapp/templates/${tpl._id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ resetDefault: true }),
      });
      onNotify?.(`${tpl.name} reset to default wording`);
      await onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'Failed to reset template');
    } finally {
      setLocalBusy(false);
    }
  };

  const deleteCustomTemplate = async (tpl) => {
    setLocalBusy(true);
    try {
      await apiRequest(`/whatsapp/templates/${tpl._id}`, token, { method: 'DELETE' });
      onNotify?.('Template deleted');
      await onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'Failed to delete template');
    } finally {
      setLocalBusy(false);
    }
  };

  const flushPending = async () => {
    setLocalBusy(true);
    try {
      const res = await apiRequest('/whatsapp/flush-pending', token, { method: 'POST' });
      onNotify?.(res.sent ? `Auto-sent ${res.sent} pending message(s)` : 'Checked pending queue');
      await onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'Failed to flush pending queue');
    } finally {
      setLocalBusy(false);
    }
  };

  const applyTemplateToQuickSend = (tpl) => {
    const targetClient = clients.find((c) => c._id === quickClientId) || clients[0];
    if (targetClient && !quickClientId) setQuickClientId(targetClient._id);
    setQuickTemplateKey(tpl.key);
    setQuickMessage(renderClientDraft(tpl.body, targetClient));
    setTab('queue');
  };

  const handleQuickSendSubmit = async (e, mode = 'auto') => {
    e.preventDefault();
    if (!quickClientId || !quickMessage.trim()) return;
    await onSendFollowUp?.({
      clientId: quickClientId,
      stage: templates.find((t) => t.key === quickTemplateKey && t.isSystem)?.key || 'custom',
      templateKey: quickTemplateKey || undefined,
      message: quickMessage,
      mode,
    });
    setQuickMessage('');
  };

  const isWorking = busy || localBusy;

  return (
    <div className="auto-msg-page">
      {/* Compact Stats Strip */}
      <div className="mis-kpi-strip">
        <div className="mis-kpi-chip">
          <span className="mis-kpi-icon"><Zap size={14} /></span>
          <span className="mis-kpi-text">
            <small>Auto triggers</small>
            <em>Active lifecycle events</em>
          </span>
          <b className="mis-kpi-val">{stats.enabledTriggers}/{stats.totalTriggers}</b>
        </div>
        <div className="mis-kpi-chip">
          <span className="mis-kpi-icon"><FileText size={14} /></span>
          <span className="mis-kpi-text">
            <small>Templates</small>
            <em>Editable + custom</em>
          </span>
          <b className="mis-kpi-val">{templates.length}</b>
        </div>
        <div className="mis-kpi-chip">
          <span className="mis-kpi-icon"><CheckCircle2 size={14} /></span>
          <span className="mis-kpi-text">
            <small>Sent messages</small>
            <em>Delivered</em>
          </span>
          <b className="mis-kpi-val">{stats.sent}</b>
        </div>
        <div className="mis-kpi-chip">
          <span className="mis-kpi-icon"><Clock3 size={14} /></span>
          <span className="mis-kpi-text">
            <small>Pending queue</small>
            <em>{stats.failed ? `${stats.failed} failed` : 'Waiting send'}</em>
          </span>
          <b className="mis-kpi-val">{stats.pending}</b>
        </div>
      </div>

      {/* WhatsApp Connection & Automatic Dispatch Panel */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h3>Automatic WhatsApp Dispatch</h3>
            <p>
              Messages send automatically on member registration, subscription updates, expiry reminders, diet plans, meal times, workouts, and check-ins.
            </p>
          </div>
          <div className="notice-actions">
            <span className={`status-pill ${whatsappData?.automated ? 'success' : 'warning'}`}>
              {whatsappData?.automated
                ? 'Auto-Send Active'
                : whatsappData?.session?.paired && whatsappData?.session?.keepConnected
                  ? 'Reconnecting…'
                  : 'WhatsApp Link Needed'}
            </span>
            <button className="btn-outline small" onClick={onRefresh} type="button" disabled={isWorking}>
              <RefreshCw size={13} className={isWorking ? 'spin' : ''} /> Refresh
            </button>
          </div>
        </div>

        {user?.role === 'owner' && whatsappData?.mode !== 'cloud_api' && whatsappData?.mode !== 'webhook' && (
          <div className="wa-link-box" style={{ marginBottom: 0 }}>
            {whatsappData?.session?.status === 'connected' ? (
              <div className="wa-link-row">
                <div>
                  <b>Connected (+{whatsappData.session.connectedPhone || 'WhatsApp'}) · Always-On Lock</b>
                  <small>Saved permanently in cloud database and stays connected across restarts until you click Disconnect.</small>
                </div>
                {onDisconnectWhatsApp && (
                  <button className="btn-outline small" onClick={onDisconnectWhatsApp} type="button" disabled={isWorking}>
                    Disconnect
                  </button>
                )}
              </div>
            ) : whatsappData?.session?.paired && whatsappData?.session?.keepConnected ? (
              <div className="wa-link-row">
                <div>
                  <b>Auto-Reconnecting (+{whatsappData.session.connectedPhone || 'WhatsApp'})…</b>
                  <small>
                    Your linked WhatsApp session is saved and reconnecting automatically in the background. It will stay connected until you click Disconnect.
                  </small>
                </div>
                {onDisconnectWhatsApp && (
                  <button className="btn-outline small" onClick={onDisconnectWhatsApp} type="button" disabled={isWorking}>
                    Disconnect
                  </button>
                )}
              </div>
            ) : whatsappData?.session?.status === 'qr' && whatsappData?.session?.qrDataUrl ? (
              <div className="wa-qr-wrap">
                <img className="wa-qr-img" src={whatsappData.session.qrDataUrl} alt="Scan WhatsApp QR code" />
                <div className="wa-qr-copy">
                  <b>Scan with WhatsApp Linked Devices</b>
                  <small>Once scanned, queued &amp; future messages send automatically and stay connected until you disconnect.</small>
                  {onDisconnectWhatsApp && (
                    <button className="btn-outline small" onClick={onDisconnectWhatsApp} type="button" disabled={isWorking}>
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="wa-link-row">
                <div>
                  <b>{whatsappData?.session?.status === 'connecting' ? 'Connecting WhatsApp…' : 'Connect WhatsApp for Instant Background Sending'}</b>
                  <small>
                    {whatsappData?.session?.lastError || 'Messages are auto-created and queued until WhatsApp is connected via QR.'}
                  </small>
                </div>
                {whatsappData?.session?.status === 'connecting' ? (
                  onDisconnectWhatsApp && (
                    <button className="btn-outline small" onClick={onDisconnectWhatsApp} type="button" disabled={isWorking}>
                      Cancel
                    </button>
                  )
                ) : (
                  onConnectWhatsApp && (
                    <button className="btn-whatsapp small" onClick={onConnectWhatsApp} type="button" disabled={isWorking}>
                      <MessageCircle size={14} /> Connect WhatsApp (QR)
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Action Buttons — Templates & Message Log open on click */}
      <div className="hub-feature-pills" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className={`hub-pill ${tab === 'templates' ? 'active' : ''}`}
          onClick={() => setTab((prev) => (prev === 'templates' ? '' : 'templates'))}
        >
          <FileText size={14} /> <span>{tab === 'templates' ? 'Hide Templates' : `Templates (${templates.length})`}</span>
        </button>
        <button
          type="button"
          className={`hub-pill ${tab === 'log' ? 'active' : ''}`}
          onClick={() => setTab((prev) => (prev === 'log' ? '' : 'log'))}
        >
          <CheckCircle2 size={14} /> <span>{tab === 'log' ? 'Hide Message Log' : `Message Log (${followups.length})`}</span>
        </button>
        <button
          type="button"
          className={`hub-pill ${tab === 'queue' ? 'active' : ''}`}
          onClick={() => setTab((prev) => (prev === 'queue' ? '' : 'queue'))}
        >
          <Send size={14} /> <span>{tab === 'queue' ? 'Hide Quick Send' : `Pending & Quick Send (${queue.length})`}</span>
        </button>
      </div>

      {/* TAB 1: TEMPLATES SPACE */}
      {tab === 'templates' && (
        <div className="panel">
          <div className="mis-table-header">
            <div>
              <h3>Auto-Message Templates</h3>
              <p>Customize wording or toggle any automatic event ON/OFF, or create reusable templates.</p>
            </div>
            <div className="row-actions" style={{ flexWrap: 'wrap', marginLeft: 'auto' }}>
              <div className="search-box mis-table-search" style={{ marginLeft: 0 }}>
                <Search size={15} />
                <input
                  placeholder="Search templates…"
                  value={tplSearch}
                  onChange={(e) => setTplSearch(e.target.value)}
                />
              </div>
              {user?.role === 'owner' && (
                <button className="btn-primary small" onClick={openNewTemplate} type="button">
                  <Plus size={14} /> New Template
                </button>
              )}
            </div>
          </div>

          <div className="hub-feature-pills" style={{ marginBottom: 14 }}>
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`hub-pill ${category === key ? 'active' : ''}`}
                onClick={() => setCategory(key)}
              >
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="tpl-grid">
            {filteredTemplates.map((tpl) => (
              <div className={`tpl-card ${tpl.enabled ? '' : 'paused'}`} key={tpl._id || tpl.key}>
                <div className="tpl-card-top">
                  <div>
                    <div className="tpl-badges">
                      <span className="member-chip">{CATEGORY_LABELS[tpl.category] || 'Custom'}</span>
                      <span className={`status-pill ${tpl.isSystem ? 'success' : 'neutral'}`}>
                        {tpl.isSystem ? 'Auto Trigger' : 'Custom'}
                      </span>
                    </div>
                    <h4>{tpl.name}</h4>
                  </div>
                  {user?.role === 'owner' && tpl.isSystem && (
                    <button
                      type="button"
                      className={`tpl-toggle ${tpl.enabled ? 'on' : 'off'}`}
                      onClick={() => toggleTemplateEnabled(tpl)}
                      disabled={isWorking}
                      title={tpl.enabled ? 'Auto-send ON (click to pause)' : 'Auto-send OFF (click to enable)'}
                    >
                      {tpl.enabled ? 'ON' : 'OFF'}
                    </button>
                  )}
                </div>

                {tpl.description && <p className="tpl-desc">{tpl.description}</p>}
                <div className="tpl-body-box">{tpl.body}</div>

                <div className="tpl-card-actions">
                  {user?.role === 'owner' && (
                    <button className="btn-outline small" onClick={() => openEditTemplate(tpl)} type="button" disabled={isWorking}>
                      <Edit3 size={13} /> Edit
                    </button>
                  )}
                  {user?.role === 'owner' && tpl.isSystem && (
                    <button className="btn-outline small" onClick={() => resetTemplateDefault(tpl)} type="button" disabled={isWorking}>
                      <RotateCcw size={13} /> Reset
                    </button>
                  )}
                  <button className="btn-whatsapp small" onClick={() => applyTemplateToQuickSend(tpl)} type="button">
                    <Send size={13} /> Use
                  </button>
                  {user?.role === 'owner' && !tpl.isSystem && (
                    <button className="icon-btn small danger-hover" onClick={() => deleteCustomTemplate(tpl)} type="button" title="Delete template" disabled={isWorking}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {!filteredTemplates.length && <div className="empty-state">No templates match the current search or category.</div>}
        </div>
      )}

      {/* TAB 2: AUTO MESSAGE LOG */}
      {tab === 'log' && (
        <div className="panel">
          <div className="mis-table-header">
            <div>
              <h3>Auto &amp; Follow-Up Message Log</h3>
              <p>{filteredLogs.length} message(s) · Click any column to sort</p>
            </div>
            <div className="search-box mis-table-search">
              <Search size={15} />
              <input
                placeholder="Search member, ID, message…"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="mis-controls">
            <select className="inline-select" value={logStatus} onChange={(e) => setLogStatus(e.target.value)}>
              <option value="All">Status: All</option>
              <option value="sent">Sent</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
            </select>
            <select className="inline-select" value={logStage} onChange={(e) => setLogStage(e.target.value)}>
              <option value="All">Trigger: All</option>
              {stageOptions.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
            {(logSearch || logStatus !== 'All' || logStage !== 'All') && (
              <button
                className="btn-outline small"
                type="button"
                onClick={() => { setLogSearch(''); setLogStatus('All'); setLogStage('All'); }}
              >
                <RotateCcw size={13} /> Reset
              </button>
            )}
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <LogSortableTh label="Member" sortKey="name" sortBy={logSortBy} sortDir={logSortDir} onSort={handleSortLog} />
                  <LogSortableTh label="ID" sortKey="memberId" sortBy={logSortBy} sortDir={logSortDir} onSort={handleSortLog} />
                  <LogSortableTh label="Trigger" sortKey="stageLabel" sortBy={logSortBy} sortDir={logSortDir} onSort={handleSortLog} />
                  <LogSortableTh label="Message" sortKey="message" sortBy={logSortBy} sortDir={logSortDir} onSort={handleSortLog} />
                  <LogSortableTh label="Status" sortKey="status" sortBy={logSortBy} sortDir={logSortDir} onSort={handleSortLog} />
                  <LogSortableTh label="Date & Time" sortKey="createdAt" sortBy={logSortBy} sortDir={logSortDir} onSort={handleSortLog} />
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((f) => (
                  <tr key={f._id}>
                    <td><b>{f.clientId?.name || 'Member'}</b></td>
                    <td><span className="member-chip">{f.clientId?.memberId || '—'}</span></td>
                    <td><span className="member-chip">{f.stageLabel}</span></td>
                    <td style={{ maxWidth: 340, whiteSpace: 'normal' }}>
                      <span title={f.error || ''}>{f.message}</span>
                      {f.error && <small className="error-text" style={{ display: 'block', marginTop: 3 }}>{f.error}</small>}
                    </td>
                    <td>
                      <span className={`status-pill ${f.status === 'sent' ? 'success' : f.status === 'failed' ? 'danger' : 'warning'}`}>
                        {f.status}
                      </span>
                    </td>
                    <td>{fmtDate(f.sentAt || f.createdAt)} {fmtTime(f.sentAt || f.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filteredLogs.length && <div className="empty-state">No auto-messages logged yet.</div>}
          </div>
        </div>
      )}

      {/* TAB 3: PENDING QUEUE & QUICK SEND */}
      {tab === 'queue' && (
        <div className="dashboard-grid">
          <div className="panel">
            <div className="panel-header">
              <div>
                <h3>Due &amp; Pending Follow-Ups</h3>
                <p>Queued when WhatsApp is offline or expiring within 7 days</p>
              </div>
              {stats.pending > 0 && whatsappData?.automated && (
                <button className="btn-primary small" onClick={flushPending} type="button" disabled={isWorking}>
                  <Send size={13} /> Send Pending
                </button>
              )}
            </div>
            {queue.map((item) => (
              <div className="wa-row" key={item.client._id}>
                <div className="mini-avatar">{initials(item.client.name)}</div>
                <div className="wa-person">
                  <div className="wa-title-line">
                    <b>{item.client.name} (ID {item.client.memberId || '—'})</b>
                    <span className={`status-pill ${item.daysLeft < 0 ? 'danger' : 'warning'}`}>
                      {item.daysLeft < 0 ? `Ended ${Math.abs(item.daysLeft)}d ago` : item.daysLeft === 0 ? 'Ends today' : `Ends in ${item.daysLeft}d`}
                    </span>
                  </div>
                  <small>{item.stageLabel} · {item.rawPhone || 'No number'}</small>
                </div>
                {onOpenWhatsApp && (
                  <button className="btn-whatsapp small" onClick={() => onOpenWhatsApp(item.client, item)} type="button">
                    <MessageCircle size={14} /> Send
                  </button>
                )}
              </div>
            ))}
            {!queue.length && <div className="empty-state">No pending follow-ups in the queue.</div>}
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h3>Quick Send with Template</h3>
                <p>Pick a member and apply any saved template</p>
              </div>
            </div>
            <form className="form-grid" onSubmit={(e) => handleQuickSendSubmit(e, 'auto')}>
              <label className="field wide">
                <span>Member</span>
                <select
                  value={quickClientId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setQuickClientId(id);
                    const c = clients.find((x) => x._id === id);
                    const t = templates.find((x) => x.key === quickTemplateKey);
                    if (t && c) setQuickMessage(renderClientDraft(t.body, c));
                  }}
                  required
                >
                  <option value="">Select member</option>
                  {clients.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name} (ID {c.memberId || '—'}) · {c.whatsappNumber || c.phone || 'No phone'}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field wide">
                <span>Apply template</span>
                <select
                  value={quickTemplateKey}
                  onChange={(e) => {
                    const key = e.target.value;
                    setQuickTemplateKey(key);
                    const t = templates.find((x) => x.key === key);
                    const c = clients.find((x) => x._id === quickClientId);
                    if (t) setQuickMessage(renderClientDraft(t.body, c));
                  }}
                >
                  <option value="">Choose template…</option>
                  {templates.map((t) => (
                    <option key={t.key} value={t.key}>{t.name}</option>
                  ))}
                </select>
              </label>

              <label className="field wide">
                <span>Message</span>
                <textarea
                  value={quickMessage}
                  onChange={(e) => setQuickMessage(e.target.value)}
                  placeholder="Select a template or type a custom WhatsApp message…"
                  required
                />
              </label>

              <div className="form-actions">
                {whatsappData?.automated && quickClientId && quickMessage.trim() && (
                  <button
                    className="btn-outline"
                    type="button"
                    disabled={isWorking}
                    onClick={(e) => {
                      const c = clients.find((x) => x._id === quickClientId);
                      const phone = String(c?.whatsappNumber || c?.phone || '').replace(/\D/g, '');
                      if (phone) openWhatsAppUrl(`https://wa.me/${phone.length === 10 ? `91${phone}` : phone}?text=${encodeURIComponent(quickMessage)}`);
                    }}
                  >
                    Open WhatsApp App
                  </button>
                )}
                <button className="btn-whatsapp" type="submit" disabled={isWorking || !quickClientId || !quickMessage.trim()}>
                  <Send size={14} /> {whatsappData?.automated ? 'Send Now' : 'Open WhatsApp & Log'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TEMPLATE EDITOR MODAL */}
      {editingTpl && (
        <Modal title={editingTpl.isNew ? 'New Message Template' : `Edit · ${editingTpl.name}`} close={() => setEditingTpl(null)}>
          <form className="form-grid" onSubmit={saveTemplate}>
            <label className="field wide">
              <span>Template name</span>
              <input
                value={tplForm.name}
                onChange={(e) => setTplForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Monthly Offer Follow-up"
                required
              />
            </label>

            {editingTpl.isNew && (
              <label className="field">
                <span>Category</span>
                <select value={tplForm.category} onChange={(e) => setTplForm((p) => ({ ...p, category: e.target.value }))}>
                  <option value="custom">Custom</option>
                  <option value="registration">Registration</option>
                  <option value="subscription">Subscription</option>
                  <option value="diet">Diet</option>
                  <option value="workout">Workout</option>
                  <option value="attendance">Attendance</option>
                </select>
              </label>
            )}

            <label className="field">
              <span>Auto-send enabled</span>
              <select
                value={tplForm.enabled ? 'yes' : 'no'}
                onChange={(e) => setTplForm((p) => ({ ...p, enabled: e.target.value === 'yes' }))}
              >
                <option value="yes">Enabled (ON)</option>
                <option value="no">Paused (OFF)</option>
              </select>
            </label>

            <label className="field wide">
              <span>Description</span>
              <input
                value={tplForm.description}
                onChange={(e) => setTplForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="When should this message be used?"
              />
            </label>

            <div className="field wide">
              <span>Insert dynamic variable</span>
              <div className="tpl-var-chips">
                {TEMPLATE_VARIABLES.map(([tok, label]) => (
                  <button
                    key={tok}
                    type="button"
                    className="tpl-var-chip"
                    onClick={() => insertVariable(tok)}
                    title={tok}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <label className="field wide">
              <span>Message template</span>
              <textarea
                ref={textareaRef}
                value={tplForm.body}
                onChange={(e) => setTplForm((p) => ({ ...p, body: e.target.value }))}
                required
              />
            </label>

            <div className="field wide">
              <span><Sparkles size={12} style={{ verticalAlign: 'middle' }} /> Live sample preview</span>
              <div className="tpl-preview-box">{renderPreview(tplForm.body)}</div>
            </div>

            <div className="form-actions">
              <button className="btn-outline" onClick={() => setEditingTpl(null)} type="button">Cancel</button>
              <button className="btn-primary" disabled={localBusy} type="submit">
                {localBusy ? 'Saving…' : 'Save Template'} <Check size={15} />
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
