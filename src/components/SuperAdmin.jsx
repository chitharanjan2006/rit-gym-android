import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDown, ArrowUp, ArrowUpDown, Ban, Check, CheckCircle2, Cpu, Crown,
  Download, KeyRound, Loader2, Megaphone, Plus, RefreshCw, Search, ShieldAlert,
  ShieldCheck, Trash2, UserCheck, Users,
} from 'lucide-react';
import { apiRequest } from '../api';
import { fmtDate, fmtTime } from '../utils';
import { exportFile } from '../utils/fileDownload';
import { Modal } from './Shared';

function SaSortTh({ label, sortKey, sortBy, sortDir, onSort }) {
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

const ROLE_BADGE_MAP = {
  superadmin: 'sa-role-super',
  owner: 'sa-role-owner',
  trainer: 'sa-role-trainer',
  client: 'sa-role-client',
};

export function SuperAdminPage({ token, currentUser, onNotify, onRefreshParent }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('controls');

  // Config draft state
  const [cfgDraft, setCfgDraft] = useState(null);
  const [subDraft, setSubDraft] = useState({
    amount: '',
    durationDays: 30,
    freeClientLimit: 20,
    planName: 'Owner Unlimited Pro',
    paymentInstructions: '',
    upiId: '',
    upiNumber: '',
    payeeName: '',
    autoApprove: false,
  });

  // User governance state
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [uSortBy, setUSortBy] = useState('createdAt');
  const [uSortDir, setUSortDir] = useState('desc');

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({ name: '', email: '', password: '', role: 'owner', phone: '' });
  const [resetTarget, setResetTarget] = useState(null);
  const [newPass, setNewPass] = useState('');

  // Broadcast state
  const [bcForm, setBcForm] = useState({ audience: 'all', title: '', message: '', urgent: false });

  // Audit state
  const [auditSearch, setAuditSearch] = useState('');
  const [aSortBy, setASortBy] = useState('createdAt');
  const [aSortDir, setASortDir] = useState('desc');

  const loadOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/superadmin/overview', token);
      setData(res);
      setCfgDraft(res.config);
      const os = res.config?.ownerSubscription || {};
      setSubDraft({
        amount: os.amount !== null && os.amount !== undefined ? String(os.amount) : '',
        durationDays: Number(os.durationDays || 30),
        freeClientLimit: Number(os.freeClientLimit || 20),
        planName: os.planName || 'Owner Unlimited Pro',
        paymentInstructions: os.paymentInstructions || '',
        upiId: os.upiId || '',
        upiNumber: os.upiNumber || '',
        payeeName: os.payeeName || '',
        autoApprove: Boolean(os.autoApprove),
      });
    } catch (err) {
      setError(err.message || 'Failed to load Super Admin telemetry');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, [token]);

  const toggleFlag = async (patch) => {
    setBusy(true);
    try {
      const updated = await apiRequest('/superadmin/config', token, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setCfgDraft(updated);
      setData((prev) => (prev ? { ...prev, config: updated } : prev));
      onNotify?.('System control updated');
      onRefreshParent?.();
    } catch (err) {
      onNotify?.(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveBannerAndMessages = async (e) => {
    e.preventDefault();
    if (!cfgDraft) return;
    await toggleFlag({
      maintenanceMode: cfgDraft.maintenanceMode,
      maintenanceMessage: cfgDraft.maintenanceMessage,
      bannerActive: cfgDraft.bannerActive,
      bannerText: cfgDraft.bannerText,
    });
  };

  const updateOwnerSubscription = async (action = 'save_settings') => {
    setBusy(true);
    try {
      const res = await apiRequest('/superadmin/owner-subscription', token, {
        method: 'PATCH',
        body: JSON.stringify({
          action,
          amount: subDraft.amount === '' ? null : Number(subDraft.amount),
          durationDays: Number(subDraft.durationDays || 30),
          freeClientLimit: Number(subDraft.freeClientLimit || 20),
          planName: subDraft.planName,
          paymentInstructions: subDraft.paymentInstructions,
          upiId: subDraft.upiId,
          upiNumber: subDraft.upiNumber,
          payeeName: subDraft.payeeName,
          autoApprove: Boolean(subDraft.autoApprove),
        }),
      });
      setCfgDraft(res.config);
      setData((prev) => (prev ? { ...prev, config: res.config } : prev));
      onNotify?.(
        action === 'activate'
          ? 'Owner Subscription activated!'
          : action === 'revoke'
            ? 'Owner Subscription revoked to Free Tier'
            : 'Owner subscription settings saved'
      );
      onRefreshParent?.();
    } catch (err) {
      onNotify?.(err.message || 'Could not update owner subscription');
    } finally {
      setBusy(false);
    }
  };

  const handleSortUsers = (key) => {
    if (uSortBy === key) {
      setUSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setUSortBy(key);
      setUSortDir(key === 'createdAt' ? 'desc' : 'asc');
    }
  };

  const filteredUsers = useMemo(() => {
    const users = data?.users || [];
    const q = userSearch.toLowerCase();
    const list = users.filter((u) => {
      const qOk = `${u.name} ${u.email} ${u.phone || ''} ${u.memberId || ''} ${u.trainerCode || ''}`.toLowerCase().includes(q);
      const rOk = roleFilter === 'All'
        || (roleFilter === 'Suspended' ? Boolean(u.suspended) : u.role === roleFilter.toLowerCase());
      return qOk && rOk;
    });

    const dir = uSortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (uSortBy === 'createdAt') {
        return (new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()) * dir;
      }
      if (uSortBy === 'suspended') {
        return ((a.suspended ? 1 : 0) - (b.suspended ? 1 : 0)) * dir;
      }
      const getVal = (u) => {
        if (uSortBy === 'code') return u.memberId || u.trainerCode || u.phone || '';
        return u[uSortBy] || '';
      };
      return String(getVal(a)).localeCompare(String(getVal(b)), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }, [data?.users, userSearch, roleFilter, uSortBy, uSortDir]);

  const handleSortAudit = (key) => {
    if (aSortBy === key) {
      setASortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setASortBy(key);
      setASortDir(key === 'createdAt' ? 'desc' : 'asc');
    }
  };

  const filteredAudit = useMemo(() => {
    const logs = data?.config?.auditLogs || [];
    const q = auditSearch.toLowerCase();
    const list = logs.filter((l) =>
      `${l.action} ${l.actorName} ${l.target} ${l.details}`.toLowerCase().includes(q)
    );
    const dir = aSortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (aSortBy === 'createdAt') {
        return (new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()) * dir;
      }
      return String(a[aSortBy] || '').localeCompare(String(b[aSortBy] || '')) * dir;
    });
  }, [data?.config?.auditLogs, auditSearch, aSortBy, aSortDir]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/superadmin/users', token, {
        method: 'POST',
        body: JSON.stringify(createForm),
      });
      setShowCreateModal(false);
      setCreateForm({ name: '', email: '', password: '', role: 'owner', phone: '' });
      onNotify?.('Account created by Super Admin');
      await loadOverview();
      onRefreshParent?.();
    } catch (err) {
      onNotify?.(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleUserControl = async (targetUser, patch, successMsg) => {
    setBusy(true);
    try {
      await apiRequest(`/superadmin/users/${targetUser._id}/control`, token, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onNotify?.(successMsg);
      await loadOverview();
      onRefreshParent?.();
    } catch (err) {
      onNotify?.(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUser = async (targetUser) => {
    if (!window.confirm(`Permanently delete ${targetUser.name} (${targetUser.role})?`)) return;
    setBusy(true);
    try {
      await apiRequest(`/superadmin/users/${targetUser._id}`, token, { method: 'DELETE' });
      onNotify?.(`Deleted ${targetUser.name}`);
      await loadOverview();
      onRefreshParent?.();
    } catch (err) {
      onNotify?.(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleBroadcast = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/superadmin/broadcast', token, {
        method: 'POST',
        body: JSON.stringify(bcForm),
      });
      setBcForm({ audience: 'all', title: '', message: '', urgent: false });
      onNotify?.(`Broadcast delivered to ${res.count} user(s)`);
      await loadOverview();
    } catch (err) {
      onNotify?.(err.message);
    } finally {
      setBusy(false);
    }
  };

  const runMasterAction = async (action) => {
    setBusy(true);
    try {
      const res = await apiRequest('/superadmin/actions', token, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      if (action === 'export_snapshot' && res.snapshot) {
        const filename = `gym-system-backup-${new Date().toISOString().slice(0, 10)}.json`;
        const exportRes = await exportFile({
          filename,
          mimeType: 'application/json',
          data: JSON.stringify(res.snapshot, null, 2),
        });
        onNotify?.(
          exportRes?.mode === 'native'
            ? `Backup saved to Downloads (${filename})`
            : 'Full JSON backup exported'
        );
      } else {
        onNotify?.(res.message || 'Action completed');
      }
      await loadOverview();
    } catch (err) {
      onNotify?.(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="panel">
        <div className="empty-state large"><Loader2 size={18} className="spin" /> Loading Super Admin Command Center…</div>
      </div>
    );
  }

  const runtime = data?.runtime || {};
  const stats = data?.stats || {};
  const roleCounts = data?.roleCounts || {};
  const features = cfgDraft?.features || {};

  return (
    <div className="superadmin-page">
      {/* Sovereign Header Card */}
      <div className="panel superadmin-hero">
        <div className="panel-header" style={{ marginBottom: 10 }}>
          <div>
            <span className="sa-badge"><Crown size={13} /> MASTER CLEARANCE ACTIVE</span>
            <h3 style={{ marginTop: 6 }}>Sovereign System Control</h3>
            <p>
              Control feature switches, admin &amp; user roles, maintenance lock, broadcasts, and full backups.
            </p>
          </div>
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            <button className="btn-outline small" onClick={loadOverview} disabled={busy || loading} type="button">
              <RefreshCw size={13} className={loading ? 'spin' : ''} /> Refresh
            </button>
            <button className="btn-outline small" onClick={() => runMasterAction('sync_all')} disabled={busy} type="button">
              <Activity size={13} /> Sync &amp; Flush All
            </button>
            <button className="btn-primary small" onClick={() => runMasterAction('export_snapshot')} disabled={busy} type="button">
              <Download size={13} /> Backup JSON
            </button>
          </div>
        </div>

        <div className="mis-kpi-strip" style={{ marginBottom: 0 }}>
          <div className="mis-kpi-chip">
            <span className="mis-kpi-icon"><Crown size={14} /></span>
            <span className="mis-kpi-text"><small>Owners</small><em>Admins</em></span>
            <b className="mis-kpi-val">{roleCounts.owner ?? 0}</b>
          </div>
          <div className="mis-kpi-chip">
            <span className="mis-kpi-icon"><Users size={14} /></span>
            <span className="mis-kpi-text"><small>Trainers / Clients</small><em>{roleCounts.suspended || 0} suspended</em></span>
            <b className="mis-kpi-val">{roleCounts.trainer ?? 0} / {roleCounts.client ?? 0}</b>
          </div>
          <div className="mis-kpi-chip">
            <span className="mis-kpi-icon"><CheckCircle2 size={14} /></span>
            <span className="mis-kpi-text"><small>Check-ins Today</small><em>Total {stats.attendanceTotal ?? 0}</em></span>
            <b className="mis-kpi-val">{stats.attendanceToday ?? 0}</b>
          </div>
          <div className="mis-kpi-chip">
            <span className="mis-kpi-icon"><Cpu size={14} /></span>
            <span className="mis-kpi-text"><small>Server Runtime</small><em>Uptime {Math.floor((runtime.uptimeSeconds || 0) / 60)}m</em></span>
            <b className="mis-kpi-val">{runtime.memoryRssMb ?? 0} MB</b>
          </div>
          <div className="mis-kpi-chip">
            <span className="mis-kpi-icon"><ShieldCheck size={14} /></span>
            <span className="mis-kpi-text"><small>WhatsApp / AI</small><em>{stats.waSent ?? 0} WA sent</em></span>
            <b className="mis-kpi-val">{runtime.whatsappMode === 'wa_link' ? 'Offline' : 'Live'}</b>
          </div>
        </div>
      </div>

      {error && <div className="error-banner"><span>{error}</span><button type="button" onClick={loadOverview}>Retry</button></div>}

      {/* Section Switcher */}
      <div className="hub-feature-pills" style={{ marginBottom: 16 }}>
        <button type="button" className={`hub-pill ${tab === 'controls' ? 'active' : ''}`} onClick={() => setTab('controls')}>
          <ShieldAlert size={14} /> <span>Controls &amp; Switches</span>
        </button>
        <button type="button" className={`hub-pill ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
          <Users size={14} /> <span>All Users &amp; Controls ({data?.users?.length || 0})</span>
        </button>
        <button type="button" className={`hub-pill ${tab === 'broadcast' ? 'active' : ''}`} onClick={() => setTab('broadcast')}>
          <Megaphone size={14} /> <span>Global Broadcast</span>
        </button>
        <button type="button" className={`hub-pill ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}>
          <KeyRound size={14} /> <span>Security Audit ({data?.config?.auditLogs?.length || 0})</span>
        </button>
      </div>

      {/* TAB 1: FEATURE KILL-SWITCHES & BANNER */}
      {tab === 'controls' && cfgDraft && (
        <div className="dashboard-grid">
          <div className="panel">
            <div className="panel-header">
              <div>
                <h3>Master Feature Kill-Switches</h3>
                <p>Instantly enable or pause modules across mobile &amp; web portals</p>
              </div>
            </div>
            <div className="sa-switch-list">
              {[
                ['maintenanceMode', Boolean(cfgDraft.maintenanceMode), 'Maintenance Lock Mode', 'Blocks non-SuperAdmin logins across web & APK', true],
                ['allowAttendanceCheckIn', features.allowAttendanceCheckIn !== false, 'Attendance Check-Ins', 'Allow Member ID & Trainer ID check-ins', false],
                ['allowAutoWhatsapp', features.allowAutoWhatsapp !== false, 'Auto WhatsApp Engine', 'Automatic WhatsApp triggers & reminders', false],
                ['allowDietReminders', features.allowDietReminders !== false, 'Scheduled Diet Alerts', 'Timed meal alerts & confirmations', false],
                ['allowGymHub', features.allowGymHub !== false, 'Client Gym Hub', 'Muscle Map, PR Wall, Passport & Leagues', false],
              ].map(([key, enabled, label, desc, isRoot]) => (
                <div className="sa-switch-row" key={key}>
                  <div>
                    <b>{label}</b>
                    <small>{desc}</small>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    className={`tpl-toggle ${enabled ? (isRoot ? 'danger-on' : 'on') : 'off'}`}
                    onClick={() =>
                      isRoot
                        ? toggleFlag({ maintenanceMode: !enabled })
                        : toggleFlag({ features: { [key]: !enabled } })
                    }
                  >
                    {enabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h3>Global Announcement &amp; Maintenance Copy</h3>
                <p>Push a live top banner across every signed-in portal</p>
              </div>
            </div>
            <form className="form-grid" onSubmit={saveBannerAndMessages}>
              <label className="field wide" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <input
                  type="checkbox"
                  checked={Boolean(cfgDraft.bannerActive)}
                  onChange={(e) => setCfgDraft((p) => ({ ...p, bannerActive: e.target.checked }))}
                  style={{ width: 'auto' }}
                />
                <span>Show Global Top Banner on all portals</span>
              </label>

              <label className="field wide">
                <span>Announcement banner text</span>
                <input
                  value={cfgDraft.bannerText || ''}
                  onChange={(e) => setCfgDraft((p) => ({ ...p, bannerText: e.target.value }))}
                  placeholder="e.g. Sunday special workshop at 7 AM!"
                />
              </label>

              <label className="field wide">
                <span>Maintenance screen message</span>
                <textarea
                  value={cfgDraft.maintenanceMessage || ''}
                  onChange={(e) => setCfgDraft((p) => ({ ...p, maintenanceMessage: e.target.value }))}
                />
              </label>

              <div className="form-actions">
                <button className="btn-primary" type="submit" disabled={busy}>
                  <Check size={15} /> Save Global Copy
                </button>
              </div>
            </form>
          </div>

          {/* Owner Subscription Pricing & Client Limit Settings */}
          <div className="panel" style={{ gridColumn: '1 / -1' }}>
            <div className="panel-header">
              <div>
                <h3>Owner Subscription &amp; Client Limit Settings</h3>
                <p>
                  Configure subscription pricing for Owners wanting to add more than {subDraft.freeClientLimit || 20} clients.
                </p>
              </div>
              <span
                className={`status-pill ${
                  cfgDraft.ownerSubscription?.active
                    ? 'success'
                    : cfgDraft.ownerSubscription?.requestStatus === 'pending'
                      ? 'warning'
                      : 'neutral'
                }`}
              >
                {cfgDraft.ownerSubscription?.active
                  ? `Active · Expires ${fmtDate(cfgDraft.ownerSubscription.expiresAt)}`
                  : cfgDraft.ownerSubscription?.requestStatus === 'pending'
                    ? 'Upgrade Requested'
                    : `Free Tier (${subDraft.freeClientLimit || 20} Client Limit)`}
              </span>
            </div>

            {cfgDraft.ownerSubscription?.requestStatus === 'pending' && (
              <div className="sa-vault-banner" style={{ marginBottom: 14 }}>
                <Crown size={18} />
                <div style={{ flex: 1 }}>
                  <b>Pending Owner Request ({cfgDraft.ownerSubscription.requestedByName || 'Owner'})</b>
                  <small style={{ display: 'block' }}>
                    Requested {fmtDate(cfgDraft.ownerSubscription.requestedAt)}
                    {cfgDraft.ownerSubscription.requestedAmount !== null && cfgDraft.ownerSubscription.requestedAmount !== undefined
                      ? ` · ₹${cfgDraft.ownerSubscription.requestedAmount}`
                      : ''}
                    {cfgDraft.ownerSubscription.requestedTransactionId
                      ? ` · UPI UTR: ${cfgDraft.ownerSubscription.requestedTransactionId}`
                      : ''}
                    {cfgDraft.ownerSubscription.requestedNote ? ` · Note: ${cfgDraft.ownerSubscription.requestedNote}` : ''}
                  </small>
                </div>
                <div className="row-actions" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={busy}
                    onClick={() => updateOwnerSubscription('reject')}
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busy}
                    onClick={() => updateOwnerSubscription('activate')}
                  >
                    <CheckCircle2 size={14} /> Approve &amp; Activate
                  </button>
                </div>
              </div>
            )}

            <form
              className="form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                updateOwnerSubscription('save_settings');
              }}
            >
              <label className="field">
                <span>Subscription Amount (₹)</span>
                <input
                  type="number"
                  min={0}
                  value={subDraft.amount}
                  onChange={(e) => setSubDraft((p) => ({ ...p, amount: e.target.value }))}
                  placeholder="Set amount in ₹ (leave blank if custom)"
                />
              </label>
              <label className="field">
                <span>Duration (Days)</span>
                <input
                  type="number"
                  min={1}
                  value={subDraft.durationDays}
                  onChange={(e) => setSubDraft((p) => ({ ...p, durationDays: e.target.value }))}
                  required
                />
              </label>
              <label className="field">
                <span>Free Client Limit</span>
                <input
                  type="number"
                  min={1}
                  value={subDraft.freeClientLimit}
                  onChange={(e) => setSubDraft((p) => ({ ...p, freeClientLimit: e.target.value }))}
                  required
                />
              </label>
              <label className="field">
                <span>Plan Title</span>
                <input
                  value={subDraft.planName}
                  onChange={(e) => setSubDraft((p) => ({ ...p, planName: e.target.value }))}
                  placeholder="Owner Unlimited Pro"
                />
              </label>
              <label className="field">
                <span>Super Admin Payee Name</span>
                <input
                  value={subDraft.payeeName}
                  onChange={(e) => setSubDraft((p) => ({ ...p, payeeName: e.target.value }))}
                  placeholder="e.g. RIT Gym Admin"
                />
              </label>
              <label className="field">
                <span>Super Admin UPI ID</span>
                <input
                  value={subDraft.upiId}
                  onChange={(e) => setSubDraft((p) => ({ ...p, upiId: e.target.value }))}
                  placeholder="e.g. adminname@okicici or 9876543210@ybl"
                />
              </label>
              <label className="field">
                <span>Super Admin UPI / GPay / PhonePe Number</span>
                <input
                  value={subDraft.upiNumber}
                  onChange={(e) => setSubDraft((p) => ({ ...p, upiNumber: e.target.value }))}
                  placeholder="e.g. +91 98765 43210"
                />
              </label>
              <label className="field wide">
                <span>Payment / UPI Instructions for Owner (optional)</span>
                <input
                  value={subDraft.paymentInstructions}
                  onChange={(e) => setSubDraft((p) => ({ ...p, paymentInstructions: e.target.value }))}
                  placeholder="e.g. Pay via UPI QR or number and enter UTR / Transaction ID"
                />
              </label>
              <label className="field wide" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <input
                  type="checkbox"
                  checked={Boolean(subDraft.autoApprove)}
                  onChange={(e) => setSubDraft((p) => ({ ...p, autoApprove: e.target.checked }))}
                  style={{ width: 'auto' }}
                />
                <span>Allow Owner instant self-activation (without waiting for manual approval)</span>
              </label>
              <div className="form-actions" style={{ flexWrap: 'wrap' }}>
                {cfgDraft.ownerSubscription?.active && (
                  <button
                    className="btn-outline"
                    type="button"
                    disabled={busy}
                    onClick={() => updateOwnerSubscription('revoke')}
                  >
                    Revoke to Free Limit
                  </button>
                )}
                <button
                  className="btn-outline"
                  type="button"
                  disabled={busy}
                  onClick={() => updateOwnerSubscription('activate')}
                >
                  <CheckCircle2 size={15} /> {cfgDraft.ownerSubscription?.active ? 'Renew Pro Plan' : 'Activate Owner Pro'}
                </button>
                <button className="btn-primary" type="submit" disabled={busy}>
                  <Check size={15} /> Save Subscription Settings
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TAB 2: ALL USERS GOVERNANCE & PORTAL IMPERSONATION */}
      {tab === 'users' && (
        <div className="panel">
          <div className="mis-table-header">
            <div>
              <h3>All Accounts &amp; Role Governance</h3>
              <p>{filteredUsers.length} account(s) · Click any column to sort · Enter any portal in 1 click</p>
            </div>
            <div className="row-actions" style={{ flexWrap: 'wrap', marginLeft: 'auto' }}>
              <div className="search-box mis-table-search" style={{ marginLeft: 0 }}>
                <Search size={15} />
                <input
                  placeholder="Search name, email, ID, phone…"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />
              </div>
              <button className="btn-primary small" onClick={() => setShowCreateModal(true)} type="button">
                <Plus size={14} /> New Account
              </button>
            </div>
          </div>

          <div className="mis-controls">
            <select className="inline-select" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="All">Role: All</option>
              <option value="Owner">Owners</option>
              <option value="Trainer">Trainers</option>
              <option value="Client">Clients</option>
              <option value="Superadmin">Super Admins</option>
              <option value="Suspended">Suspended Only</option>
            </select>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <SaSortTh label="User" sortKey="name" sortBy={uSortBy} sortDir={uSortDir} onSort={handleSortUsers} />
                  <SaSortTh label="Role" sortKey="role" sortBy={uSortBy} sortDir={uSortDir} onSort={handleSortUsers} />
                  <SaSortTh label="ID / Phone" sortKey="code" sortBy={uSortBy} sortDir={uSortDir} onSort={handleSortUsers} />
                  <SaSortTh label="Status" sortKey="suspended" sortBy={uSortBy} sortDir={uSortDir} onSort={handleSortUsers} />
                  <SaSortTh label="Created" sortKey="createdAt" sortBy={uSortBy} sortDir={uSortDir} onSort={handleSortUsers} />
                  <th>Master Controls</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const isSelf = String(u._id) === String(currentUser?._id);
                  return (
                    <tr key={u._id}>
                      <td>
                        <b>{u.name}</b>
                        <small style={{ display: 'block', color: 'var(--muted)' }}>{u.email}</small>
                      </td>
                      <td>
                        <select
                          className={`inline-select ${ROLE_BADGE_MAP[u.role] || ''}`}
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          value={u.role}
                          disabled={busy || isSelf}
                          onChange={(e) => handleUserControl(u, { role: e.target.value }, `Changed ${u.name} role to ${e.target.value}`)}
                        >
                          <option value="owner">owner</option>
                          <option value="trainer">trainer</option>
                          <option value="client">client</option>
                          <option value="superadmin">superadmin</option>
                        </select>
                      </td>
                      <td>
                        {u.memberId ? <span className="member-chip">ID {u.memberId}</span> : u.trainerCode ? <span className="member-chip">TID {u.trainerCode}</span> : '—'}
                        {u.phone && <small style={{ display: 'block', color: 'var(--muted)', marginTop: 2 }}>{u.phone}</small>}
                      </td>
                      <td>
                        <span className={`status-pill ${u.suspended ? 'danger' : 'success'}`}>
                          {u.suspended ? 'Suspended' : 'Active'}
                        </span>
                      </td>
                      <td>{fmtDate(u.createdAt)}</td>
                      <td>
                        <div className="row-actions">
                          <button
                            className="btn-outline small"
                            type="button"
                            disabled={busy}
                            onClick={() => { setResetTarget(u); setNewPass(''); }}
                            title="Reset password"
                          >
                            <KeyRound size={13} /> Pass
                          </button>
                          {!isSelf && (
                            <>
                              <button
                                className="btn-outline small"
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleUserControl(
                                    u,
                                    { suspended: !u.suspended },
                                    `${u.name} ${u.suspended ? 'activated' : 'suspended'}`
                                  )
                                }
                                title={u.suspended ? 'Activate account' : 'Suspend account'}
                              >
                                {u.suspended ? <UserCheck size={13} /> : <Ban size={13} />}
                              </button>
                              <button
                                className="icon-btn small danger-hover"
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteUser(u)}
                                title="Delete user"
                              >
                                <Trash2 size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!filteredUsers.length && <div className="empty-state">No users match your filter.</div>}
          </div>
        </div>
      )}

      {/* TAB 3: GLOBAL BROADCAST */}
      {tab === 'broadcast' && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <h3>Global System Broadcast</h3>
              <p>Deliver an instant notification across Owners, Trainers, and Clients</p>
            </div>
          </div>
          <form className="form-grid" onSubmit={handleBroadcast}>
            <label className="field">
              <span>Audience</span>
              <select value={bcForm.audience} onChange={(e) => setBcForm((p) => ({ ...p, audience: e.target.value }))}>
                <option value="all">Everyone (Owners + Trainers + Clients)</option>
                <option value="owners">Owners / Admins Only</option>
                <option value="trainers">Trainers Only</option>
                <option value="clients">Clients Only</option>
              </select>
            </label>
            <label className="field">
              <span>Title</span>
              <input
                value={bcForm.title}
                onChange={(e) => setBcForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g. New Policy / App Update"
                required
              />
            </label>
            <label className="field wide">
              <span>Broadcast message</span>
              <textarea
                value={bcForm.message}
                onChange={(e) => setBcForm((p) => ({ ...p, message: e.target.value }))}
                placeholder="Write a system-wide announcement…"
                required
              />
            </label>
            <label className="field wide" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={bcForm.urgent}
                onChange={(e) => setBcForm((p) => ({ ...p, urgent: e.target.checked }))}
                style={{ width: 'auto' }}
              />
              <span>Mark as urgent system alert</span>
            </label>
            <div className="form-actions">
              <button className="btn-primary" type="submit" disabled={busy}>
                <Megaphone size={15} /> Send Broadcast
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 4: AUDIT LOG */}
      {tab === 'audit' && (
        <div className="panel">
          <div className="mis-table-header">
            <div>
              <h3>Master Security Audit Log</h3>
              <p>{filteredAudit.length} recent action(s) · Click any column to sort</p>
            </div>
            <div className="search-box mis-table-search">
              <Search size={15} />
              <input placeholder="Search audit logs…" value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} />
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <SaSortTh label="Action" sortKey="action" sortBy={aSortBy} sortDir={aSortDir} onSort={handleSortAudit} />
                  <SaSortTh label="Actor" sortKey="actorName" sortBy={aSortBy} sortDir={aSortDir} onSort={handleSortAudit} />
                  <SaSortTh label="Target" sortKey="target" sortBy={aSortBy} sortDir={aSortDir} onSort={handleSortAudit} />
                  <SaSortTh label="Details" sortKey="details" sortBy={aSortBy} sortDir={aSortDir} onSort={handleSortAudit} />
                  <SaSortTh label="Date & Time" sortKey="createdAt" sortBy={aSortBy} sortDir={aSortDir} onSort={handleSortAudit} />
                </tr>
              </thead>
              <tbody>
                {filteredAudit.map((l, idx) => (
                  <tr key={`${l.createdAt}-${idx}`}>
                    <td><span className="member-chip">{l.action}</span></td>
                    <td><b>{l.actorName}</b></td>
                    <td>{l.target || '—'}</td>
                    <td style={{ whiteSpace: 'normal', maxWidth: 320 }}>{l.details}</td>
                    <td>{fmtDate(l.createdAt)} {fmtTime(l.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filteredAudit.length && <div className="empty-state">No Super Admin actions recorded yet.</div>}
          </div>
        </div>
      )}

      {/* CREATE ANY ACCOUNT MODAL */}
      {showCreateModal && (
        <Modal title="Create Account (Any Role)" close={() => setShowCreateModal(false)}>
          <form className="form-grid" onSubmit={handleCreateUser}>
            <label className="field">
              <span>Role</span>
              <select value={createForm.role} onChange={(e) => setCreateForm((p) => ({ ...p, role: e.target.value }))}>
                <option value="owner">Owner / Admin</option>
                <option value="trainer">Trainer</option>
                <option value="client">Client</option>
                <option value="superadmin">Super Admin</option>
              </select>
            </label>
            <label className="field">
              <span>Full name</span>
              <input value={createForm.name} onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))} required />
            </label>
            <label className="field">
              <span>Email</span>
              <input type="email" value={createForm.email} onChange={(e) => setCreateForm((p) => ({ ...p, email: e.target.value }))} required />
            </label>
            <label className="field">
              <span>Password (min 6)</span>
              <input type="password" value={createForm.password} onChange={(e) => setCreateForm((p) => ({ ...p, password: e.target.value }))} required minLength={6} />
            </label>
            <label className="field wide">
              <span>Phone / WhatsApp (optional)</span>
              <input value={createForm.phone} onChange={(e) => setCreateForm((p) => ({ ...p, phone: e.target.value }))} placeholder="10-digit mobile number" />
            </label>
            <div className="form-actions">
              <button className="btn-outline" onClick={() => setShowCreateModal(false)} type="button">Cancel</button>
              <button className="btn-primary" disabled={busy} type="submit">Create Account</button>
            </div>
          </form>
        </Modal>
      )}

      {/* RESET PASSWORD MODAL */}
      {resetTarget && (
        <Modal title={`Reset Password · ${resetTarget.name}`} close={() => setResetTarget(null)}>
          <form
            className="form-grid"
            onSubmit={async (e) => {
              e.preventDefault();
              await handleUserControl(resetTarget, { newPassword: newPass }, `Password reset for ${resetTarget.name}`);
              setResetTarget(null);
            }}
          >
            <label className="field wide">
              <span>New password (min 6 characters)</span>
              <input
                type="password"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                minLength={6}
                required
                autoFocus
              />
            </label>
            <div className="form-actions">
              <button className="btn-outline" onClick={() => setResetTarget(null)} type="button">Cancel</button>
              <button className="btn-primary" disabled={busy || newPass.length < 6} type="submit">Save Password</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
