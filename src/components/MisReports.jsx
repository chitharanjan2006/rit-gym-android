import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDown, ArrowUp, ArrowUpDown, CalendarCheck, CheckCircle2, ClipboardList,
  Dumbbell, FileSpreadsheet, FileText, Loader2, RefreshCw, RotateCcw, Search, TrendingUp, Users,
} from 'lucide-react';
import { apiRequest } from '../api';
import { fmtDate, fmtTime } from '../utils';
import { exportMisExcel, exportMisPdf } from '../utils/misExport';

const STATUS_RANK = {
  Active: 1,
  'Expiring Soon': 2,
  Expired: 3,
  Paid: 1,
  'Pending Renewal': 2,
  'No Fee': 3,
  Present: 1,
  Absent: 2,
};

function sortRows(rows, sortBy, sortDir) {
  const dir = sortDir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = a[sortBy];
    const vb = b[sortBy];

    if (['status', 'membershipStatus', 'paymentStatus', 'presenceStatus'].includes(sortBy)) {
      const ra = STATUS_RANK[va] || 99;
      const rb = STATUS_RANK[vb] || 99;
      return (ra - rb) * dir;
    }
    if (['date', 'startDate', 'expiryDate', 'lastCheckIn', 'lastActiveDate'].includes(sortBy)) {
      const ta = va ? new Date(va).getTime() : 0;
      const tb = vb ? new Date(vb).getTime() : 0;
      return (ta - tb) * dir;
    }
    if (typeof va === 'number' || typeof vb === 'number') {
      const na = va === null || va === undefined ? -1 : Number(va);
      const nb = vb === null || vb === undefined ? -1 : Number(vb);
      return (na - nb) * dir;
    }
    return String(va || '').localeCompare(String(vb || ''), undefined, { numeric: true, sensitivity: 'base' }) * dir;
  });
}

function MisCompactKpi({ label, value, sub, icon: Icon, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      className={`mis-kpi-chip ${onClick ? 'clickable' : ''}`}
      onClick={onClick}
      title={sub ? `${label}: ${value} (${sub})` : `${label}: ${value}`}
    >
      <span className="mis-kpi-icon"><Icon size={14} /></span>
      <span className="mis-kpi-text">
        <small>{label}</small>
        {sub && <em>{sub}</em>}
      </span>
      <b className="mis-kpi-val">{value}</b>
    </Tag>
  );
}

function TableTopHeader({
  title,
  subtitle,
  search,
  onSearchChange,
  searchPlaceholder,
  onExportExcel,
  onExportPdf,
  disabled,
}) {
  return (
    <div className="mis-table-header">
      <div>
        <h3>{title}</h3>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="mis-table-tools">
        {(onExportExcel || onExportPdf) && (
          <div className="mis-table-export-row">
            {onExportExcel && (
              <button
                className="btn-outline small mis-table-export-btn"
                onClick={onExportExcel}
                disabled={disabled}
                type="button"
                title="Export current table to Excel (.csv)"
              >
                <FileSpreadsheet size={12} /> Export Excel
              </button>
            )}
            {onExportPdf && (
              <button
                className="btn-primary small mis-table-export-btn"
                onClick={onExportPdf}
                disabled={disabled}
                type="button"
                title="Export current table to PDF"
              >
                <FileText size={12} /> Export PDF
              </button>
            )}
          </div>
        )}
        <div className="search-box mis-table-search">
          <Search size={15} />
          <input
            placeholder={searchPlaceholder}
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}

function ReportFilters({ state, setState, defaultState, filters = [] }) {
  const hasChanges =
    state.search !== defaultState.search ||
    state.sortBy !== defaultState.sortBy ||
    state.sortDir !== defaultState.sortDir ||
    filters.some((f) => state[f.key] !== defaultState[f.key]);

  if (!filters.length && !hasChanges) return null;

  return (
    <div className="mis-controls">
      {filters.map((f) => (
        <select
          key={f.key}
          className="inline-select"
          value={state[f.key]}
          onChange={(e) => setState((prev) => ({ ...prev, [f.key]: e.target.value }))}
          aria-label={f.label}
        >
          <option value="All">{f.label}: All</option>
          {f.options.map((opt) => (
            <option key={opt} value={opt}>{opt}</option>
          ))}
        </select>
      ))}

      {hasChanges && (
        <button
          className="btn-outline small"
          type="button"
          onClick={() => setState({ ...defaultState })}
        >
          <RotateCcw size={13} /> Reset
        </button>
      )}
    </div>
  );
}

function SortableTh({ label, sortKey, state, setState }) {
  const isActive = state.sortBy === sortKey;
  const Icon = !isActive ? ArrowUpDown : state.sortDir === 'asc' ? ArrowUp : ArrowDown;
  const toggle = () => {
    setState((prev) => ({
      ...prev,
      sortBy: sortKey,
      sortDir: prev.sortBy === sortKey && prev.sortDir === 'asc' ? 'desc' : 'asc',
    }));
  };

  return (
    <th className={`sortable-th ${isActive ? 'active' : ''}`}>
      <button type="button" className="th-sort-btn" onClick={toggle} title={`Sort by ${label}`}>
        <span>{label}</span>
        <Icon size={12} className="sort-icon" />
      </button>
    </th>
  );
}

const DEFAULT_ATT = { search: '', presence: 'All', status: 'All', trainer: 'All', sortBy: 'attendanceCount', sortDir: 'desc' };
const DEFAULT_MEM = { search: '', status: 'All', plan: 'All', trainer: 'All', sortBy: 'expiryDate', sortDir: 'asc' };
const DEFAULT_FIN = { search: '', paymentStatus: 'All', plan: 'All', sortBy: 'amount', sortDir: 'desc' };
const DEFAULT_TRN = { search: '', status: 'All', sortBy: 'completedSessions', sortDir: 'desc' };
const DEFAULT_PRG = { search: '', status: 'All', trainer: 'All', sortBy: 'goalCompletionPct', sortDir: 'desc' };

const TABS = [
  ['overview', 'Overview'],
  ['attendance', 'Attendance'],
  ['membership', 'Memberships'],
  ['financial', 'Financial'],
  ['trainers', 'Trainers'],
  ['progress', 'Member Progress'],
];

export function MisReportsPage({ token, onNotify }) {
  const [period, setPeriod] = useState('monthly');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Independent state per report section
  const [attState, setAttState] = useState(DEFAULT_ATT);
  const [memState, setMemState] = useState(DEFAULT_MEM);
  const [finState, setFinState] = useState(DEFAULT_FIN);
  const [trnState, setTrnState] = useState(DEFAULT_TRN);
  const [progState, setProgState] = useState(DEFAULT_PRG);

  const loadReports = async (opts = {}) => {
    const p = opts.period ?? period;
    const f = opts.from ?? fromDate;
    const t = opts.to ?? toDate;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ period: p });
      if (f) params.set('from', f);
      if (t) params.set('to', t);
      const res = await apiRequest(`/mis/reports?${params.toString()}`, token);
      setData(res);
    } catch (err) {
      setError(err.message || 'Failed to load MIS reports');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, [period, fromDate, toDate]);

  const resetDateFilters = () => {
    setPeriod('monthly');
    setFromDate('');
    setToDate('');
  };

  const filteredAttendance = useMemo(() => {
    const rows = data?.attendanceReport?.memberRows || [];
    const q = attState.search.toLowerCase();
    const filtered = rows.filter((r) => {
      const matchQ = `${r.name} ${r.memberId} ${r.trainerName}`.toLowerCase().includes(q);
      const matchPres = attState.presence === 'All' || r.presenceStatus === attState.presence;
      const matchStat = attState.status === 'All' || r.membershipStatus === attState.status;
      const matchTrn = attState.trainer === 'All' || r.trainerName === attState.trainer;
      return matchQ && matchPres && matchStat && matchTrn;
    });
    return sortRows(filtered, attState.sortBy, attState.sortDir);
  }, [data, attState]);

  const filteredMemberships = useMemo(() => {
    const rows = data?.membershipReport?.rows || [];
    const q = memState.search.toLowerCase();
    const filtered = rows.filter((r) => {
      const matchQ = `${r.name} ${r.memberId} ${r.plan} ${r.trainerName}`.toLowerCase().includes(q);
      const matchStat = memState.status === 'All' || r.status === memState.status;
      const matchPlan = memState.plan === 'All' || r.plan === memState.plan;
      const matchTrn = memState.trainer === 'All' || r.trainerName === memState.trainer;
      return matchQ && matchStat && matchPlan && matchTrn;
    });
    return sortRows(filtered, memState.sortBy, memState.sortDir);
  }, [data, memState]);

  const filteredFinancial = useMemo(() => {
    const rows = data?.financialReport?.transactions || [];
    const q = finState.search.toLowerCase();
    const filtered = rows.filter((r) => {
      const matchQ = `${r.name} ${r.memberId} ${r.plan} ${r.trainerName || ''}`.toLowerCase().includes(q);
      const matchPay = finState.paymentStatus === 'All' || r.paymentStatus === finState.paymentStatus;
      const matchPlan = finState.plan === 'All' || r.plan === finState.plan;
      return matchQ && matchPay && matchPlan;
    });
    return sortRows(filtered, finState.sortBy, finState.sortDir);
  }, [data, finState]);

  const filteredTrainers = useMemo(() => {
    const rows = data?.trainerReport?.rows || [];
    const q = trnState.search.toLowerCase();
    const filtered = rows.filter((r) => {
      const matchQ = `${r.name} ${r.trainerCode} ${r.specialty}`.toLowerCase().includes(q);
      const matchStat = trnState.status === 'All' || r.status === trnState.status;
      return matchQ && matchStat;
    });
    return sortRows(filtered, trnState.sortBy, trnState.sortDir);
  }, [data, trnState]);

  const filteredProgress = useMemo(() => {
    const rows = data?.memberProgressReport?.rows || [];
    const q = progState.search.toLowerCase();
    const filtered = rows.filter((r) => {
      const matchQ = `${r.name} ${r.memberId} ${r.trainerName}`.toLowerCase().includes(q);
      const matchStat = progState.status === 'All' || r.membershipStatus === progState.status;
      const matchTrn = progState.trainer === 'All' || r.trainerName === progState.trainer;
      return matchQ && matchStat && matchTrn;
    });
    return sortRows(filtered, progState.sortBy, progState.sortDir);
  }, [data, progState]);

  const getSectionMap = () => {
    if (!data) return {};
    return {
      overview: {
        title: 'Overview Summary',
        headers: ['Metric', 'Value'],
        rows: [
          ['Total Members', data.overview.totalMembers],
          ['Active Members', data.overview.activeMembers],
          ['Expired Memberships', data.overview.expiredMemberships],
          ['New Registrations', data.overview.newRegistrations],
          ['Total Trainers', data.overview.totalTrainers],
          ['Total Revenue', `Rs.${data.overview.totalRevenue}`],
          ['Pending Renewals', `Rs.${data.overview.pendingRevenue}`],
        ],
      },
      attendance: {
        title: 'Attendance Report',
        headers: ['Member', 'ID', 'Trainer', 'Status', 'Check-Ins', 'Presence', 'Last Check-In'],
        rows: filteredAttendance.map((r) => [
          r.name, r.memberId, r.trainerName, r.membershipStatus, r.attendanceCount, r.presenceStatus, r.lastCheckIn ? fmtDate(r.lastCheckIn) : 'Never',
        ]),
      },
      membership: {
        title: 'Membership Report',
        headers: ['Member', 'ID', 'Plan', 'Amount', 'Trainer', 'Start', 'Expiry', 'Status'],
        rows: filteredMemberships.map((r) => [
          r.name, r.memberId, r.plan, `Rs.${r.amount}`, r.trainerName, fmtDate(r.startDate), fmtDate(r.expiryDate), r.status,
        ]),
      },
      financial: {
        title: 'Financial Report',
        headers: ['Member', 'ID', 'Plan', 'Amount', 'Date', 'Trainer', 'Payment Status'],
        rows: filteredFinancial.map((r) => [
          r.name, r.memberId, r.plan, `Rs.${r.amount}`, fmtDate(r.date), r.trainerName, r.paymentStatus,
        ]),
      },
      trainers: {
        title: 'Trainer Report',
        headers: ['Trainer', 'TID', 'Specialty', 'Attendance', 'Assigned', 'Sessions', 'Completed', 'Avg Progress'],
        rows: filteredTrainers.map((r) => [
          r.name, r.trainerCode, r.specialty, r.attendanceCount, r.assignedMembers, r.totalSessions, r.completedSessions, `${r.avgProgress}%`,
        ]),
      },
      progress: {
        title: 'Member Progress Report',
        headers: ['Member', 'ID', 'Trainer', 'Weight', 'Goal', 'Workouts', 'Consistency', 'Goal Completion'],
        rows: filteredProgress.map((r) => [
          r.name, r.memberId, r.trainerName, r.currentWeight ?? '—', r.goalWeight ?? '—', `${r.completedWorkouts}/${r.workoutsTotal}`, `${r.consistencyPct}%`, `${r.goalCompletionPct}%`,
        ]),
      },
    };
  };

  const runExport = async (format, sectionKey = null) => {
    const map = getSectionMap();
    const target = sectionKey ? map[sectionKey] : null;
    const sections = sectionKey ? (target ? [target] : []) : Object.values(map);
    if (!sections.length) return;

    const label = target ? target.title : 'MIS Report';
    try {
      if (format === 'excel') {
        const tag = data?.range ? `${data.range.from}_to_${data.range.to}` : 'report';
        const res = await exportMisExcel(`mis-${sectionKey || 'reports'}-${tag}.csv`, sections);
        onNotify?.(
          res?.mode === 'native'
            ? `${label} saved to Downloads (${res.filename})`
            : `${label} exported to Excel (.csv)`
        );
        return;
      }

      const rangeLabel = data?.range ? `Period: ${data.range.period.toUpperCase()} (${data.range.from} to ${data.range.to})` : '';
      const heading = target ? `GYM MIS - ${target.title}` : 'GYM MIS Reports';
      const res = await exportMisPdf(`mis-${sectionKey || 'reports'}-${data?.range?.from || 'report'}.pdf`, heading, rangeLabel, sections);
      onNotify?.(
        res?.mode === 'native'
          ? `${label} saved to Downloads (${res.filename})`
          : `${label} exported to PDF`
      );
    } catch (err) {
      onNotify?.(err?.message || 'Export failed');
    }
  };

  const handleExportExcel = (sectionKey = null) => runExport('excel', sectionKey);
  const handleExportPdf = (sectionKey = null) => runExport('pdf', sectionKey);

  const planOptions = data?.filtersMeta?.plans || [];
  const trainerOptions = [...new Set([...(data?.filtersMeta?.trainers || []), 'Unassigned'])];

  return (
    <div className="mis-page">
      {/* Global Filter & Export Toolbar */}
      <div className="panel mis-toolbar-panel">
        <div className="mis-global-top">
          <div className="mis-period-pills">
            {[
              ['daily', 'Daily'],
              ['weekly', 'Weekly'],
              ['monthly', 'Monthly'],
              ['yearly', 'Yearly'],
              ['all', 'All Time'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={period === key && !fromDate && !toDate ? 'btn-primary small' : 'btn-outline small'}
                onClick={() => { setFromDate(''); setToDate(''); setPeriod(key); }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="mis-date-range">
            <label>
              <span>From</span>
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </label>
            <label>
              <span>To</span>
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </label>
            {(fromDate || toDate || period !== 'monthly') && (
              <button className="btn-outline small" onClick={resetDateFilters} type="button">
                <RotateCcw size={13} /> Clear
              </button>
            )}
          </div>
        </div>

        <div className="mis-global-actions">
          <small className="mis-range-badge">
            {data?.range ? `Showing ${data.range.from} to ${data.range.to}` : 'Loading date range…'}
          </small>
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            <button className="btn-outline small" onClick={() => loadReports()} disabled={loading} type="button">
              <RefreshCw size={13} className={loading ? 'spin' : ''} /> Refresh
            </button>
            <button className="btn-outline small" onClick={() => handleExportExcel()} disabled={!data || loading} type="button">
              <FileSpreadsheet size={13} /> Export Excel
            </button>
            <button className="btn-primary small" onClick={() => handleExportPdf()} disabled={!data || loading} type="button">
              <FileText size={13} /> Export PDF
            </button>
          </div>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="hub-feature-pills" style={{ marginBottom: 16 }}>
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`hub-pill ${activeTab === id ? 'active' : ''}`}
            onClick={() => setActiveTab(id)}
          >
            <span>{label}</span>
          </button>
        ))}
      </div>

      {loading && !data && (
        <div className="panel">
          <div className="empty-state large"><Loader2 size={18} className="spin" /> Loading MIS Reports…</div>
        </div>
      )}

      {error && (
        <div className="error-banner">
          <span>{error}</span>
          <button type="button" onClick={() => loadReports()}>Retry</button>
        </div>
      )}

      {data && activeTab === 'overview' && (
        <div className="mis-kpi-strip">
          <MisCompactKpi
            label="Total members"
            value={data.overview.totalMembers}
            sub={`${data.overview.newRegistrations} new in range`}
            icon={Users}
            onClick={() => setActiveTab('membership')}
          />
          <MisCompactKpi
            label="Active members"
            value={data.overview.activeMembers}
            sub={`${data.overview.expiringSoon} expiring soon`}
            icon={CheckCircle2}
            onClick={() => setActiveTab('membership')}
          />
          <MisCompactKpi
            label="Expired memberships"
            value={data.overview.expiredMemberships}
            sub="Needs renewal"
            icon={ClipboardList}
            onClick={() => setActiveTab('membership')}
          />
          <MisCompactKpi
            label="New registrations"
            value={data.overview.newRegistrations}
            sub={`${data.range.from} → ${data.range.to}`}
            icon={TrendingUp}
            onClick={() => setActiveTab('attendance')}
          />
          <MisCompactKpi
            label="Total trainers"
            value={data.overview.totalTrainers}
            sub="Coaching team"
            icon={Dumbbell}
            onClick={() => setActiveTab('trainers')}
          />
          <MisCompactKpi
            label="Total revenue"
            value={`₹${data.overview.totalRevenue.toLocaleString('en-IN')}`}
            sub={`₹${data.overview.pendingRevenue.toLocaleString('en-IN')} pending`}
            icon={Activity}
            onClick={() => setActiveTab('financial')}
          />
        </div>
      )}

      {data && activeTab === 'attendance' && (
        <>
          <div className="mis-kpi-strip">
            <MisCompactKpi label="Daily attendance" value={data.attendanceReport.dailyCount} sub="Today" icon={CalendarCheck} />
            <MisCompactKpi label="Weekly attendance" value={data.attendanceReport.weeklyCount} sub="Last 7 days" icon={CalendarCheck} />
            <MisCompactKpi label="Monthly attendance" value={data.attendanceReport.monthlyCount} sub="Last 30 days" icon={CalendarCheck} />
            <MisCompactKpi
              label="Present / Absent"
              value={`${data.attendanceReport.presentCount} / ${data.attendanceReport.absentCount}`}
              sub={data.attendanceReport.peakHour?.count ? `Peak ${data.attendanceReport.peakHour.label}` : 'No peak yet'}
              icon={Users}
            />
          </div>

          <div className="panel">
            <TableTopHeader
              title="Member attendance breakdown"
              subtitle={`${filteredAttendance.length} member(s) matching filters · Click any column to sort`}
              search={attState.search}
              onSearchChange={(val) => setAttState((prev) => ({ ...prev, search: val }))}
              searchPlaceholder="Search member, ID, trainer…"
              onExportExcel={() => handleExportExcel('attendance')}
              onExportPdf={() => handleExportPdf('attendance')}
              disabled={!data || loading}
            />
            <ReportFilters
              state={attState}
              setState={setAttState}
              defaultState={DEFAULT_ATT}
              filters={[
                { key: 'presence', label: 'Presence', options: ['Present', 'Absent'] },
                { key: 'status', label: 'Membership', options: ['Active', 'Expiring Soon', 'Expired'] },
                { key: 'trainer', label: 'Trainer', options: trainerOptions },
              ]}
            />
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <SortableTh label="Member" sortKey="name" state={attState} setState={setAttState} />
                    <SortableTh label="Member ID" sortKey="memberId" state={attState} setState={setAttState} />
                    <SortableTh label="Trainer" sortKey="trainerName" state={attState} setState={setAttState} />
                    <SortableTh label="Membership" sortKey="membershipStatus" state={attState} setState={setAttState} />
                    <SortableTh label="Check-Ins" sortKey="attendanceCount" state={attState} setState={setAttState} />
                    <SortableTh label="Presence" sortKey="presenceStatus" state={attState} setState={setAttState} />
                    <SortableTh label="Last Check-In" sortKey="lastCheckIn" state={attState} setState={setAttState} />
                  </tr>
                </thead>
                <tbody>
                  {filteredAttendance.map((r) => (
                    <tr key={r._id}>
                      <td><b>{r.name}</b></td>
                      <td><span className="member-chip">{r.memberId}</span></td>
                      <td>{r.trainerName}</td>
                      <td><span className={`status-pill ${r.membershipStatus === 'Expired' ? 'danger' : r.membershipStatus === 'Expiring Soon' ? 'warning' : 'success'}`}>{r.membershipStatus}</span></td>
                      <td><b>{r.attendanceCount}</b></td>
                      <td><span className={`status-pill ${r.presenceStatus === 'Present' ? 'success' : 'neutral'}`}>{r.presenceStatus}</span></td>
                      <td>{r.lastCheckIn ? `${fmtDate(r.lastCheckIn)} ${fmtTime(r.lastCheckIn)}` : 'None'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!filteredAttendance.length && <div className="empty-state">No attendance records match the current filters.</div>}
            </div>
          </div>
        </>
      )}

      {data && activeTab === 'membership' && (
        <>
          <div className="mis-kpi-strip">
            <MisCompactKpi label="Active plans" value={data.membershipReport.activeCount} sub="Valid" icon={CheckCircle2} />
            <MisCompactKpi label="Expired plans" value={data.membershipReport.expiredCount} sub="Ended" icon={ClipboardList} />
            <MisCompactKpi label="Expiring soon" value={data.membershipReport.expiringCount} sub="Next 7 days" icon={Activity} />
            <MisCompactKpi label="Renewals" value={data.membershipReport.renewalsCount} sub="In range" icon={TrendingUp} />
          </div>

          <div className="panel">
            <TableTopHeader
              title="Membership & upcoming expiry details"
              subtitle={`${filteredMemberships.length} member(s) · Click any column to sort`}
              search={memState.search}
              onSearchChange={(val) => setMemState((prev) => ({ ...prev, search: val }))}
              searchPlaceholder="Search member, ID, plan…"
              onExportExcel={() => handleExportExcel('membership')}
              onExportPdf={() => handleExportPdf('membership')}
              disabled={!data || loading}
            />
            <ReportFilters
              state={memState}
              setState={setMemState}
              defaultState={DEFAULT_MEM}
              filters={[
                { key: 'status', label: 'Status', options: ['Active', 'Expiring Soon', 'Expired'] },
                { key: 'plan', label: 'Plan', options: planOptions },
                { key: 'trainer', label: 'Trainer', options: trainerOptions },
              ]}
            />
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <SortableTh label="Member" sortKey="name" state={memState} setState={setMemState} />
                    <SortableTh label="Member ID" sortKey="memberId" state={memState} setState={setMemState} />
                    <SortableTh label="Plan" sortKey="plan" state={memState} setState={setMemState} />
                    <SortableTh label="Amount" sortKey="amount" state={memState} setState={setMemState} />
                    <SortableTh label="Trainer" sortKey="trainerName" state={memState} setState={setMemState} />
                    <SortableTh label="Start Date" sortKey="startDate" state={memState} setState={setMemState} />
                    <SortableTh label="Expiry Date" sortKey="expiryDate" state={memState} setState={setMemState} />
                    <SortableTh label="Status" sortKey="status" state={memState} setState={setMemState} />
                  </tr>
                </thead>
                <tbody>
                  {filteredMemberships.map((r) => (
                    <tr key={r._id}>
                      <td><b>{r.name}</b></td>
                      <td><span className="member-chip">{r.memberId}</span></td>
                      <td>{r.plan}</td>
                      <td>₹{r.amount.toLocaleString('en-IN')}</td>
                      <td>{r.trainerName}</td>
                      <td>{fmtDate(r.startDate)}</td>
                      <td>{fmtDate(r.expiryDate)}</td>
                      <td><span className={`status-pill ${r.status === 'Expired' ? 'danger' : r.status === 'Expiring Soon' ? 'warning' : 'success'}`}>{r.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!filteredMemberships.length && <div className="empty-state">No membership records match the current filters.</div>}
            </div>
          </div>
        </>
      )}

      {data && activeTab === 'financial' && (
        <>
          <div className="mis-kpi-strip">
            <MisCompactKpi label="Daily revenue" value={`₹${data.financialReport.dailyRevenue.toLocaleString('en-IN')}`} sub="Today" icon={TrendingUp} />
            <MisCompactKpi label="Monthly revenue" value={`₹${data.financialReport.monthlyRevenue.toLocaleString('en-IN')}`} sub="Last 30 days" icon={TrendingUp} />
            <MisCompactKpi label="Period revenue" value={`₹${data.financialReport.totalRevenue.toLocaleString('en-IN')}`} sub="Selected range" icon={Activity} />
            <MisCompactKpi label="Pending payments" value={`₹${data.financialReport.pendingPayments.toLocaleString('en-IN')}`} sub="Renewals due" icon={ClipboardList} />
          </div>

          <div className="panel">
            <TableTopHeader
              title="Payment history & pending renewals"
              subtitle={`${filteredFinancial.length} record(s) · Click any column to sort`}
              search={finState.search}
              onSearchChange={(val) => setFinState((prev) => ({ ...prev, search: val }))}
              searchPlaceholder="Search member, ID, plan…"
              onExportExcel={() => handleExportExcel('financial')}
              onExportPdf={() => handleExportPdf('financial')}
              disabled={!data || loading}
            />
            <ReportFilters
              state={finState}
              setState={setFinState}
              defaultState={DEFAULT_FIN}
              filters={[
                { key: 'paymentStatus', label: 'Payment', options: ['Paid', 'Pending Renewal', 'No Fee'] },
                { key: 'plan', label: 'Plan', options: planOptions },
              ]}
            />
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <SortableTh label="Member" sortKey="name" state={finState} setState={setFinState} />
                    <SortableTh label="Member ID" sortKey="memberId" state={finState} setState={setFinState} />
                    <SortableTh label="Plan" sortKey="plan" state={finState} setState={setFinState} />
                    <SortableTh label="Amount" sortKey="amount" state={finState} setState={setFinState} />
                    <SortableTh label="Date" sortKey="date" state={finState} setState={setFinState} />
                    <SortableTh label="Trainer" sortKey="trainerName" state={finState} setState={setFinState} />
                    <SortableTh label="Payment Status" sortKey="paymentStatus" state={finState} setState={setFinState} />
                  </tr>
                </thead>
                <tbody>
                  {filteredFinancial.map((r) => (
                    <tr key={r._id}>
                      <td><b>{r.name}</b></td>
                      <td><span className="member-chip">{r.memberId}</span></td>
                      <td>{r.plan}</td>
                      <td><b>₹{r.amount.toLocaleString('en-IN')}</b></td>
                      <td>{fmtDate(r.date)}</td>
                      <td>{r.trainerName}</td>
                      <td><span className={`status-pill ${r.paymentStatus === 'Paid' ? 'success' : r.paymentStatus === 'Pending Renewal' ? 'danger' : 'neutral'}`}>{r.paymentStatus}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!filteredFinancial.length && <div className="empty-state">No financial records match the current filters.</div>}
            </div>
          </div>
        </>
      )}

      {data && activeTab === 'trainers' && (
        <div className="panel">
          <TableTopHeader
            title="Trainer performance & attendance report"
            subtitle={`${filteredTrainers.length} trainer(s) · Click any column to sort`}
            search={trnState.search}
            onSearchChange={(val) => setTrnState((prev) => ({ ...prev, search: val }))}
            searchPlaceholder="Search trainer, TID, specialty…"
            onExportExcel={() => handleExportExcel('trainers')}
            onExportPdf={() => handleExportPdf('trainers')}
            disabled={!data || loading}
          />
          <ReportFilters
            state={trnState}
            setState={setTrnState}
            defaultState={DEFAULT_TRN}
            filters={[
              { key: 'status', label: 'Status', options: ['Active', 'Expiring Soon', 'Expired'] },
            ]}
          />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <SortableTh label="Trainer" sortKey="name" state={trnState} setState={setTrnState} />
                  <SortableTh label="Trainer ID" sortKey="trainerCode" state={trnState} setState={setTrnState} />
                  <SortableTh label="Specialty" sortKey="specialty" state={trnState} setState={setTrnState} />
                  <SortableTh label="Attendance" sortKey="attendanceCount" state={trnState} setState={setTrnState} />
                  <SortableTh label="Assigned Members" sortKey="assignedMembers" state={trnState} setState={setTrnState} />
                  <SortableTh label="Completed Sessions" sortKey="completedSessions" state={trnState} setState={setTrnState} />
                  <SortableTh label="Avg Progress" sortKey="avgProgress" state={trnState} setState={setTrnState} />
                  <SortableTh label="Status" sortKey="status" state={trnState} setState={setTrnState} />
                </tr>
              </thead>
              <tbody>
                {filteredTrainers.map((r) => (
                  <tr key={r._id}>
                    <td><b>{r.name}</b></td>
                    <td><span className="member-chip">{r.trainerCode}</span></td>
                    <td>{r.specialty}</td>
                    <td><b>{r.attendanceCount}</b></td>
                    <td>{r.assignedMembers}</td>
                    <td>{r.completedSessions} / {r.totalSessions}</td>
                    <td><b>{r.avgProgress}%</b></td>
                    <td><span className={`status-pill ${r.status === 'Expired' ? 'danger' : r.status === 'Expiring Soon' ? 'warning' : 'success'}`}>{r.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filteredTrainers.length && <div className="empty-state">No trainers match the current filters.</div>}
          </div>
        </div>
      )}

      {data && activeTab === 'progress' && (
        <div className="panel">
          <TableTopHeader
            title="Member progress report"
            subtitle={`${filteredProgress.length} member(s) · Click any column to sort`}
            search={progState.search}
            onSearchChange={(val) => setProgState((prev) => ({ ...prev, search: val }))}
            searchPlaceholder="Search member, ID, trainer…"
            onExportExcel={() => handleExportExcel('progress')}
            onExportPdf={() => handleExportPdf('progress')}
            disabled={!data || loading}
          />
          <ReportFilters
            state={progState}
            setState={setProgState}
            defaultState={DEFAULT_PRG}
            filters={[
              { key: 'status', label: 'Membership', options: ['Active', 'Expiring Soon', 'Expired'] },
              { key: 'trainer', label: 'Trainer', options: trainerOptions },
            ]}
          />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <SortableTh label="Member" sortKey="name" state={progState} setState={setProgState} />
                  <SortableTh label="Member ID" sortKey="memberId" state={progState} setState={setProgState} />
                  <SortableTh label="Trainer" sortKey="trainerName" state={progState} setState={setProgState} />
                  <SortableTh label="Weight / Goal" sortKey="currentWeight" state={progState} setState={setProgState} />
                  <SortableTh label="Workouts Done" sortKey="completedWorkouts" state={progState} setState={setProgState} />
                  <SortableTh label="Consistency" sortKey="consistencyPct" state={progState} setState={setProgState} />
                  <SortableTh label="Goal Completion" sortKey="goalCompletionPct" state={progState} setState={setProgState} />
                  <SortableTh label="Last Active" sortKey="lastActiveDate" state={progState} setState={setProgState} />
                </tr>
              </thead>
              <tbody>
                {filteredProgress.map((r) => (
                  <tr key={r._id}>
                    <td><b>{r.name}</b></td>
                    <td><span className="member-chip">{r.memberId}</span></td>
                    <td>{r.trainerName}</td>
                    <td>
                      {r.currentWeight !== null ? `${r.currentWeight} kg` : '—'}
                      {' / '}
                      {r.goalWeight !== null ? `${r.goalWeight} kg` : '—'}
                    </td>
                    <td>{r.completedWorkouts} / {r.workoutsTotal}</td>
                    <td><b>{r.consistencyPct}%</b> ({r.attendanceCount} visits)</td>
                    <td><b>{r.goalCompletionPct}%</b></td>
                    <td>{fmtDate(r.lastActiveDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filteredProgress.length && <div className="empty-state">No member progress records match the current filters.</div>}
          </div>
        </div>
      )}
    </div>
  );
}
