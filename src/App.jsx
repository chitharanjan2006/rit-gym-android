import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight, BarChart3, Bell, CalendarCheck, CheckCircle2, ChevronDown, ChevronRight,
  CircleUserRound, ClipboardList, Clock3, Crown, Download, Dumbbell, KeyRound, LayoutDashboard, Loader2, Lock,
  LogOut, Menu, MessageCircle, Palette, Plus, Search, Settings, ShieldCheck, ShoppingBag, Trash2, Trophy, UserRoundCog, Users, Utensils, X,
} from 'lucide-react';
import { apiRequest, fetchWithTimeout, getApiBaseUrl, getCurrentAppBuildId, getDefaultApiBaseUrl, NGROK_HEADERS, setApiBaseUrl } from './api';
import { dateDiff, doesDietApplyToday, fmtDate, getMealTimerState, getTrainerName, initials, openWhatsAppUrl } from './utils';
import {
  AttendancePage, ClientTable, ConfirmModal, Modal, NotificationsPage, ProfilePage,
  StatusPill, ThemeSelector, WorkoutPage,
} from './components/Shared';
import {
  ClientDashboard, ClientFormModal, ClientMembership, MembershipPage,
  MyTrainer, OwnerDashboard, OwnerSubscriptionPage, PlanFormModal, ProfileEditModal, TrainerDashboard,
  TrainerFormModal, WhatsAppFollowUpModal, WorkoutFormModal, WorkoutProgressModal,
} from './components/Portals';
import { DietAlertModal, DietFormModal, DietPage, playDietAlertSound } from './components/Diet';
import {
  clearExternalMealSchedule,
  getExternalNotificationPermission,
  getNativeDietPlugin,
  initExternalMealNotifications,
  pushExternalMealAlert,
  pushExternalNotification,
  requestExternalNotificationPermission,
  syncExternalMealSchedule,
  syncNativeBackgroundNotificationService,
} from './utils/mealNotifications';
import { applyAppTheme, getSavedTheme } from './utils/themes';

const PremiumHubPage = lazy(() => import('./components/PremiumHub').then((m) => ({ default: m.PremiumHubPage })));
const MisReportsPage = lazy(() => import('./components/MisReports').then((m) => ({ default: m.MisReportsPage })));
const AutoMessagesPage = lazy(() => import('./components/AutoMessages').then((m) => ({ default: m.AutoMessagesPage })));
const SuperAdminPage = lazy(() => import('./components/SuperAdmin').then((m) => ({ default: m.SuperAdminPage })));
const GymStorePage = lazy(() => import('./components/GymStore').then((m) => ({ default: m.GymStorePage })));

const ATTENDANCE_KIOSK_STORAGE_KEY = 'ritMobileAttendanceKioskLock';

const getStoredUser = () => {
  try {
    return JSON.parse(localStorage.getItem('ritMobileUser') || 'null');
  } catch {
    return null;
  }
};

const isAttendanceKioskPersisted = (storedUser, activeToken) => {
  if (!activeToken || !storedUser || (storedUser.role !== 'owner' && storedUser.role !== 'superadmin')) {
    return false;
  }
  return localStorage.getItem(ATTENDANCE_KIOSK_STORAGE_KEY) === String(storedUser._id || '1');
};

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('ritMobileToken') || '');
  const [user, setUser] = useState(() => getStoredUser());
  const [page, setPage] = useState(() => {
    const storedUser = getStoredUser();
    const storedToken = localStorage.getItem('ritMobileToken') || '';
    if (isAttendanceKioskPersisted(storedUser, storedToken)) return 'Attendance';
    return storedUser?.role === 'superadmin' ? 'Command Center' : 'Dashboard';
  });
  const [publicConfig, setPublicConfig] = useState({
    maintenanceMode: false,
    maintenanceMessage: '',
    bannerActive: false,
    bannerText: '',
    features: { allowGymHub: true, allowAttendanceCheckIn: true },
  });
  const [vaultEmail, setVaultEmail] = useState('');
  const [vaultPassword, setVaultPassword] = useState('');
  const [vaultKey, setVaultKey] = useState('');
  const [vaultError, setVaultError] = useState('');
  const logoTapsRef = useRef({ count: 0, lastAt: 0 });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenu, setProfileMenu] = useState(false);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [fpStep, setFpStep] = useState('request');
  const [fpIdentifier, setFpIdentifier] = useState('');
  const [fpCode, setFpCode] = useState('');
  const [fpNewPass, setFpNewPass] = useState('');
  const [fpConfirmPass, setFpConfirmPass] = useState('');
  const [fpError, setFpError] = useState('');
  const [fpInfo, setFpInfo] = useState('');
  const [fpBusy, setFpBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [summary, setSummary] = useState(null);
  const [users, setUsers] = useState([]);
  const [plans, setPlans] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [workouts, setWorkouts] = useState([]);
  const [diets, setDiets] = useState([]);
  const [dietLogs, setDietLogs] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [whatsappData, setWhatsappData] = useState({ queue: [], followups: [], templates: [], automated: false });
  const [gymWhatsapp, setGymWhatsapp] = useState('');
  const [waTarget, setWaTarget] = useState(null);

  const [dueAlertMeal, setDueAlertMeal] = useState(null);
  const [updatePrompt, setUpdatePrompt] = useState(null);
  const [theme, setTheme] = useState(() => getSavedTheme());
  const [attendanceUnlocked, setAttendanceUnlocked] = useState(() =>
    isAttendanceKioskPersisted(getStoredUser(), localStorage.getItem('ritMobileToken') || '')
  );
  const [attendanceDetailsUnlocked, setAttendanceDetailsUnlocked] = useState(false);
  const [attendanceDetailsToken, setAttendanceDetailsToken] = useState('');
  const [attendanceExpandedRole, setAttendanceExpandedRole] = useState(null);
  const [attendanceExitPrompt, setAttendanceExitPrompt] = useState(null);
  const [attendanceExitPassword, setAttendanceExitPassword] = useState('');
  const [attendanceDetailsPrompt, setAttendanceDetailsPrompt] = useState(null);
  const [attendanceDetailsPassword, setAttendanceDetailsPassword] = useState('');
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [privacyError, setPrivacyError] = useState('');
  const attendanceDetailsRef = useRef({ unlocked: false, token: '' });
  const alertedMealsRef = useRef(new Set());
  const seenNotifIdsRef = useRef(new Set());
  const notifSeededRef = useRef(false);
  const lastOtaCheckAtRef = useRef(0);
  const dismissedUpdateKeyRef = useRef('');
  const toastTimerRef = useRef(null);

  const handleSelectTheme = (nextId) => {
    const applied = applyAppTheme(nextId);
    setTheme(applied);
    notify('Theme updated');
  };

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [modal, setModal] = useState('');
  const [selected, setSelected] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [toast, setToast] = useState('');
  const [apiInput, setApiInput] = useState(getApiBaseUrl());
  const [apiTestStatus, setApiTestStatus] = useState('');

  const notify = (msg) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast('');
      toastTimerRef.current = null;
    }, 2800);
  };

  const clearSession = () => {
    localStorage.removeItem('ritMobileToken');
    localStorage.removeItem('ritMobileUser');
    localStorage.removeItem('ritMobileSuperBackup');
    localStorage.removeItem(ATTENDANCE_KIOSK_STORAGE_KEY);
    setToken('');
    setUser(null);
    setSummary(null);
    setUsers([]);
    setPlans([]);
    setAttendance([]);
    setWorkouts([]);
    setDiets([]);
    setDietLogs([]);
    setNotifications([]);
    setUnreadCount(0);
    setWhatsappData({ queue: [], followups: [], automated: false });
    setGymWhatsapp('');
    setWaTarget(null);
    setDueAlertMeal(null);
    setAttendanceUnlocked(false);
    setAttendanceDetailsUnlocked(false);
    setAttendanceDetailsToken('');
    attendanceDetailsRef.current = { unlocked: false, token: '' };
    setAttendanceExpandedRole(null);
    setAttendanceExitPrompt(null);
    setAttendanceExitPassword('');
    setAttendanceDetailsPrompt(null);
    setAttendanceDetailsPassword('');
    setPrivacyError('');
    alertedMealsRef.current.clear();
    seenNotifIdsRef.current.clear();
    notifSeededRef.current = false;
    clearExternalMealSchedule();
    setPage('Dashboard');
    setProfileMenu(false);
    setConfirmState(null);
  };

  const isAttendanceLockedIn = Boolean(
    token && (user?.role === 'owner' || user?.role === 'superadmin') && page === 'Attendance' && attendanceUnlocked
  );

  const openAttendanceExitPrompt = (action) => {
    setProfileMenu(false);
    setMobileOpen(false);
    setPrivacyError('');
    setAttendanceExitPassword('');
    setAttendanceExitPrompt(action);
  };

  const navigateToPage = (targetPage) => {
    if (targetPage === page) {
      setProfileMenu(false);
      setMobileOpen(false);
      return;
    }
    if (isAttendanceLockedIn && targetPage !== 'Attendance') {
      openAttendanceExitPrompt({ type: 'page', page: targetPage, label: targetPage });
      return;
    }
    setPage(targetPage);
    setQuery('');
    setMobileOpen(false);
    setProfileMenu(false);
  };

  const requestLogout = ({ bypassAttendanceGuard = false } = {}) => {
    setProfileMenu(false);
    setMobileOpen(false);
    if (!bypassAttendanceGuard && isAttendanceLockedIn) {
      openAttendanceExitPrompt({ type: 'logout', label: 'Sign out' });
      return;
    }
    setConfirmState({
      title: 'Sign out',
      message: `Are you sure you want to sign out of ${user?.name || 'your account'}?`,
      confirmLabel: 'Sign out',
      danger: false,
      onConfirm: clearSession,
    });
  };

  const syncNotificationFeed = (items = [], nextUnread = 0, activeToken = token) => {
    setNotifications(items);
    setUnreadCount(nextUnread);

    const ids = items.map((n) => String(n._id)).filter(Boolean);
    if (activeToken) {
      syncNativeBackgroundNotificationService({
        apiBaseUrl: getApiBaseUrl(),
        token: activeToken,
        knownIds: ids.slice(0, 150),
      }).catch(() => {});
    }

    if (!notifSeededRef.current) {
      ids.forEach((id) => seenNotifIdsRef.current.add(id));
      notifSeededRef.current = true;
      return;
    }

    const newlyArrived = items.filter((n) => n?._id && !n.read && !seenNotifIdsRef.current.has(String(n._id)));
    ids.forEach((id) => seenNotifIdsRef.current.add(id));

    for (const n of newlyArrived.slice(0, 3)) {
      const t = String(n.type || '');
      const category = t === 'diet_reminder'
        ? 'Meal Timer'
        : t === 'diet_confirmed'
          ? 'Meal Confirmed'
          : t === 'owner_message'
            ? 'Owner Notice'
            : t.startsWith('expiry') || t === 'expired'
              ? 'Membership'
              : 'Alert';
      const targetPage = t.startsWith('diet') ? 'Diet' : 'Notifications';
      pushExternalNotification({
        id: `srv:${n._id}`,
        title: n.title || 'New Alert',
        body: n.message || '',
        category,
        targetPage,
        badgeCount: nextUnread || 1,
        serverNotifId: String(n._id),
      }).catch(() => {});
    }
  };

  const loadData = async (activeToken = token, { silent = false } = {}) => {
    if (!activeToken) return;
    if (!silent) {
      setLoading(true);
      setErrorMsg('');
    }
    try {
      let role = user?.role;
      if (!role) {
        const meRes = await apiRequest('/auth/me', activeToken);
        role = meRes.user?.role;
        setUser(meRes.user);
        localStorage.setItem('ritMobileUser', JSON.stringify(meRes.user));
      }

      if (role === 'owner' || role === 'superadmin') {
        const b = await apiRequest('/owner/bootstrap', activeToken);
        if (b.publicConfig) setPublicConfig(b.publicConfig);
        setUser(b.user);
        localStorage.setItem('ritMobileUser', JSON.stringify(b.user));
        setSummary(b.summary);
        setUsers(b.users || []);
        setPlans(b.plans || []);
        if (attendanceDetailsRef.current.unlocked && attendanceDetailsRef.current.token) {
          const freshRows = await apiRequest('/attendance', activeToken, {
            headers: { 'x-attendance-token': attendanceDetailsRef.current.token },
          }).catch(() => null);
          if (Array.isArray(freshRows)) setAttendance(freshRows);
        } else {
          setAttendance([]);
        }
        setWorkouts([]);
        setDiets([]);
        setDietLogs([]);
        syncNotificationFeed(b.notifications || [], b.unreadCount || 0, activeToken);
        setWhatsappData(b.whatsappData || { queue: [], followups: [], automated: false });
      } else if (role === 'trainer') {
        const tRes = await apiRequest('/trainer/summary', activeToken);
        if (tRes.publicConfig) setPublicConfig(tRes.publicConfig);
        setUser(tRes.user);
        localStorage.setItem('ritMobileUser', JSON.stringify(tRes.user));
        setUsers(tRes.clients || []);
        setWorkouts(tRes.workouts || []);
        setDiets(tRes.diets || []);
        setDietLogs(tRes.dietLogs || []);
        setAttendance([...(tRes.myAttendance || []), ...(tRes.clientAttendance || [])].sort(
          (a, b) => new Date(b.checkIn) - new Date(a.checkIn)
        ));
        syncNotificationFeed(tRes.notifications || [], tRes.unreadCount || 0, activeToken);
      } else {
        const cRes = await apiRequest('/client/summary', activeToken);
        if (cRes.publicConfig) setPublicConfig(cRes.publicConfig);
        setUser(cRes.user);
        localStorage.setItem('ritMobileUser', JSON.stringify(cRes.user));
        setGymWhatsapp(cRes.gymWhatsapp || '');
        setAttendance(cRes.attendance || []);
        setWorkouts(cRes.workouts || []);
        setDiets(cRes.diets || []);
        setDietLogs(cRes.dietLogs || []);
        syncNotificationFeed(cRes.notifications || [], cRes.unreadCount || 0, activeToken);
      }
    } catch (err) {
      if (/sign in|expired/i.test(err.message)) {
        clearSession();
      } else if (!silent) {
        setErrorMsg(err.message);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    initExternalMealNotifications();
    // Signed-in bootstrap/summary calls already include publicConfig; only pre-fetch when logged out
    if (!token) {
      fetchWithTimeout(`${getApiBaseUrl()}/system/public-config`, { cache: 'no-store', headers: NGROK_HEADERS }, 4500)
        .then((r) => r.json())
        .then((cfg) => { if (cfg) setPublicConfig(cfg); })
        .catch(() => {});
    }
    if (window.location.search.includes('superadmin=1') || window.location.hash === '#superadmin') {
      setVaultError('');
      setModal('superVault');
    }
    const onKey = (e) => {
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setVaultError('');
        setModal('superVault');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (token) loadData(token);
  }, [token]);

  useEffect(() => {
    if (token && page === 'Subscription' && (user?.role === 'owner' || user?.role === 'superadmin')) {
      apiRequest('/system/public-config', token)
        .then((cfg) => { if (cfg) setPublicConfig(cfg); })
        .catch(() => {});
    }
  }, [token, page, user?.role]);

  const checkLiveUpdate = async (manual = false) => {
    const now = Date.now();
    if (!manual && now - lastOtaCheckAtRef.current < 45_000) return;
    lastOtaCheckAtRef.current = now;

    const apiBase = getApiBaseUrl();
    const currentBuildId = getCurrentAppBuildId();
    const livePlugin = window.Capacitor?.isNativePlatform?.() && window.Capacitor?.Plugins?.LiveUpdate;

    if (!livePlugin && import.meta.env.DEV) {
      if (manual) notify('Running in dev mode; update prompts activate on live & APK builds.');
      return;
    }

    try {
      if (manual) notify('Checking for app update…');
      const res = await fetchWithTimeout(`${apiBase}/app-version`, { cache: 'no-store', headers: NGROK_HEADERS }, 20000);
      if (!res.ok) {
        if (manual) notify('Could not reach update server');
        return;
      }
      const remote = await res.json().catch(() => ({}));
      const remoteBuildId = String(remote?.buildId || '').trim();
      const remoteTs = parseInt(remoteBuildId, 36);
      const localTs = parseInt(String(currentBuildId || ''), 36);
      const hasNewerWebBuild = Boolean(
        remoteBuildId &&
          remoteBuildId !== currentBuildId &&
          (!Number.isFinite(remoteTs) || !Number.isFinite(localTs) || remoteTs > localTs)
      );

      if (livePlugin) {
        const appInfo = await livePlugin.getAppInfo?.().catch(() => null);
        const localVersionCode = Number(appInfo?.versionCode || 0);
        const remoteNativeCode = Number(remote?.nativeVersionCode || 0);
        const needsNativeApk = Boolean(localVersionCode > 0 && remoteNativeCode > localVersionCode);

        if (needsNativeApk) {
          const updateKey = `native:${remoteNativeCode}`;
          if (manual || dismissedUpdateKeyRef.current !== updateKey) {
            setUpdatePrompt({
              key: updateKey,
              kind: 'native',
              buildId: remoteBuildId,
              nativeVersionCode: remoteNativeCode,
              nativeVersionName: remote?.nativeVersionName || remote?.version || 'Latest',
              releaseNotes: remote?.releaseNotes || 'New Android app features and fixes are ready to install.',
              apkUrl: remote?.apkUrl || '/download/apk',
              updating: false,
              statusText: '',
            });
          }
          return;
        }

        if (hasNewerWebBuild) {
          // Automatic silent OTA live bundle update on Android phones when source changes
          const otaRes = await livePlugin.syncFromServer({ apiBaseUrl: apiBase, currentBuildId });
          if (otaRes?.updated) {
            notify('App updated to latest version!');
          } else if (manual) {
            notify(otaRes?.error ? `Update check failed: ${otaRes.error}` : 'Mobile app is already up to date');
          }
          return;
        }

        if (manual) notify('Mobile app is already up to date');
        return;
      }

      if (hasNewerWebBuild) {
        const lastAutoBuild = sessionStorage.getItem('ritAutoReloadedBuild');
        if (lastAutoBuild !== remoteBuildId) {
          sessionStorage.setItem('ritAutoReloadedBuild', remoteBuildId);
          notify('Applying new app update…');
          window.location.reload();
          return;
        }
        if (manual) window.location.reload();
        return;
      }

      if (manual) notify('App is already on the latest version');
    } catch {
      if (manual) notify('Could not reach update server');
    }
  };

  const dismissUpdatePrompt = () => {
    if (updatePrompt?.updating) return;
    if (updatePrompt?.key) dismissedUpdateKeyRef.current = updatePrompt.key;
    setUpdatePrompt(null);
  };

  const applyPendingUpdate = async () => {
    if (!updatePrompt || updatePrompt.updating) return;
    const apiBase = getApiBaseUrl();
    const currentBuildId = getCurrentAppBuildId();
    const livePlugin = window.Capacitor?.isNativePlatform?.() && window.Capacitor?.Plugins?.LiveUpdate;

    if (updatePrompt.kind === 'web') {
      setUpdatePrompt((prev) => (prev ? { ...prev, updating: true, statusText: 'Refreshing to latest build…' } : prev));
      window.location.reload();
      return;
    }

    if (updatePrompt.kind === 'native') {
      const originBase = apiBase.replace(/\/api$/, '');
      const fullApkUrl = `${originBase}${updatePrompt.apkUrl || '/download/apk'}`;
      setUpdatePrompt((prev) => (prev ? { ...prev, updating: true, statusText: 'Downloading latest APK…' } : prev));
      try {
        if (livePlugin?.installApkUpdate) {
          const res = await livePlugin.installApkUpdate({ apkUrl: fullApkUrl });
          if (res?.launchedInstaller) {
            setUpdatePrompt(null);
            notify('Opening Android installer…');
            return;
          }
          if (res?.permissionRequired) {
            setUpdatePrompt((prev) =>
              prev ? { ...prev, updating: false, statusText: res.message || 'Enable Unknown Sources and tap Update Now again.' } : prev
            );
            return;
          }
          throw new Error(res?.error || 'Could not launch installer');
        }
        window.open(fullApkUrl, '_blank', 'noopener,noreferrer');
        setUpdatePrompt(null);
      } catch (err) {
        setUpdatePrompt((prev) =>
          prev ? { ...prev, updating: false, statusText: err?.message || 'Download failed. Please try again.' } : prev
        );
      }
      return;
    }

    // OTA live bundle update inside APK
    setUpdatePrompt((prev) => (prev ? { ...prev, updating: true, statusText: 'Downloading and applying update…' } : prev));
    try {
      const res = await livePlugin?.syncFromServer({ apiBaseUrl: apiBase, currentBuildId });
      if (res?.updated) {
        setUpdatePrompt(null);
        notify('Updated to latest version!');
      } else {
        setUpdatePrompt((prev) =>
          prev ? { ...prev, updating: false, statusText: res?.error || 'Update check returned no new files.' } : prev
        );
      }
    } catch {
      setUpdatePrompt((prev) =>
        prev ? { ...prev, updating: false, statusText: 'Update download failed. Check internet and retry.' } : prev
      );
    }
  };

  useEffect(() => {
    const bootTimer = setTimeout(() => { checkLiveUpdate(false); }, 2500);
    const intervalId = setInterval(() => { checkLiveUpdate(false); }, 3 * 60 * 1000);
    const onVis = () => {
      if (document.visibilityState === 'visible') checkLiveUpdate(false);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearTimeout(bootTimer);
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Keep WhatsApp connection status live while pairing or viewing Auto Messages
  useEffect(() => {
    const status = whatsappData?.session?.status;
    const isLinking = status === 'connecting' || status === 'qr';
    if (!token || user?.role !== 'owner' || (!isLinking && page !== 'Auto Messages')) return undefined;
    const id = setInterval(async () => {
      try {
        const session = await apiRequest('/whatsapp/session', token);
        setWhatsappData((prev) => {
          const prevStatus = prev?.session?.status;
          const prevQr = prev?.session?.qrDataUrl;
          const prevPhone = prev?.session?.connectedPhone;
          const prevKeep = prev?.session?.keepConnected;
          if (
            prevStatus === session.status &&
            prevQr === session.qrDataUrl &&
            prevPhone === session.connectedPhone &&
            prevKeep === session.keepConnected
          ) {
            return prev;
          }
          if (session.status === 'connected' && prevStatus !== 'connected') {
            notify(`WhatsApp connected (+${session.connectedPhone || 'linked'})`);
            loadData(token);
          }
          return {
            ...prev,
            session,
            automated: session.status === 'connected' || prev.mode === 'cloud_api' || prev.mode === 'webhook',
          };
        });
      } catch {
        // ignore transient polling error
      }
    }, isLinking ? 2500 : 5000);
    return () => clearInterval(id);
  }, [token, user?.role, page, whatsappData?.session?.status]);

  // Real-time cross-portal sync (Trainer <-> Client <-> Owner) + Instagram-style external notification polling
  useEffect(() => {
    if (!token || !user?.role) return undefined;
    if (getNativeDietPlugin()) {
      getExternalNotificationPermission().then((perm) => {
        if (perm === 'default') requestExternalNotificationPermission().catch(() => {});
      });
    }

    const syncPortalLive = () => {
      if (document.visibilityState === 'hidden') return;
      loadData(token, { silent: true });
    };

    const id = setInterval(syncPortalLive, 15_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        loadData(token, { silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [token, user?.role]);

  // Smart timeout-based meal alert check + external Android/Web OS notifications
  useEffect(() => {
    if (!token || user?.role !== 'client') return undefined;

    syncExternalMealSchedule(diets).catch(() => {});

    if (!diets.length) return undefined;
    let timerId;

    const checkMeals = () => {
      const nowMs = Date.now();
      const todayKey = new Date(nowMs).toISOString().slice(0, 10);
      let nextDelayMs = 60_000;
      let triggeredInApp = false;

      for (const d of diets) {
        if (d.active === false || d.confirmedToday || !doesDietApplyToday(d, nowMs)) continue;
        const state = getMealTimerState(d.scheduledTime, d.confirmedToday, nowMs, d.dayOfWeek);
        const alertKey = `${d._id}:${todayKey}`;
        if (state.status === 'due' && !alertedMealsRef.current.has(alertKey)) {
          alertedMealsRef.current.add(alertKey);
          pushExternalMealAlert(d).catch(() => {});
          if (!triggeredInApp) {
            triggeredInApp = true;
            playDietAlertSound();
            setDueAlertMeal(d);
            const now = new Date(nowMs);
            const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
            apiRequest('/diets/sync-reminders', token, {
              method: 'POST',
              body: JSON.stringify({ currentHHmm: hhmm }),
            })
              .then((res) => {
                (res.notifications || []).forEach((n) => n?._id && seenNotifIdsRef.current.add(String(n._id)));
                setNotifications(res.notifications || []);
                setUnreadCount(res.unreadCount || 0);
              })
              .catch(() => {});
          }
        }
        if (state.status === 'upcoming' && state.diffSec > 0) {
          nextDelayMs = Math.min(nextDelayMs, state.diffSec * 1000 + 250);
        }
      }
      timerId = setTimeout(checkMeals, Math.max(1000, nextDelayMs));
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        clearTimeout(timerId);
        checkMeals();
      }
    };

    checkMeals();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [diets, token, user?.role]);

  useEffect(() => {
    if (!isAttendanceLockedIn) return undefined;
    if (!window.history.state?.attendanceLock) {
      window.history.pushState({ attendanceLock: true }, '');
    }
    const onPopState = () => {
      window.history.pushState({ attendanceLock: true }, '');
      setPrivacyError('');
      setAttendanceExitPassword('');
      setAttendanceExitPrompt((prev) => prev || { type: 'page', page: 'Dashboard', label: 'Dashboard' });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isAttendanceLockedIn]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    setLoginError('');
    try {
      const d = await apiRequest('/auth/login', '', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });
      localStorage.setItem('ritMobileToken', d.token);
      localStorage.setItem('ritMobileUser', JSON.stringify(d.user));
      localStorage.removeItem('ritMobileSuperBackup');
      localStorage.removeItem(ATTENDANCE_KIOSK_STORAGE_KEY);
      attendanceDetailsRef.current = { unlocked: false, token: '' };
      setAttendanceUnlocked(false);
      setAttendanceDetailsUnlocked(false);
      setAttendanceDetailsToken('');
      setAttendanceExpandedRole(null);
      setAttendanceExitPrompt(null);
      setAttendanceDetailsPrompt(null);
      setToken(d.token);
      setUser(d.user);
      setPage(d.user?.role === 'superadmin' ? 'Command Center' : 'Dashboard');
      setLoginPassword('');
    } catch (err) {
      setLoginError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const openForgotPasswordModal = () => {
    setFpStep('request');
    setFpIdentifier(loginEmail.trim());
    setFpCode('');
    setFpNewPass('');
    setFpConfirmPass('');
    setFpError('');
    setFpInfo('');
    setModal('forgotPassword');
  };

  const handleRequestResetCode = async (e) => {
    e.preventDefault();
    setFpBusy(true);
    setFpError('');
    setFpInfo('');
    try {
      const res = await apiRequest('/auth/forgot-password', '', {
        method: 'POST',
        body: JSON.stringify({ identifier: fpIdentifier.trim() }),
      });
      setFpInfo(res.message || 'Recovery code sent. Check your recovery email.');
      setFpStep('verify');
    } catch (err) {
      setFpError(err.message || 'Could not send recovery code');
    } finally {
      setFpBusy(false);
    }
  };

  const handleConfirmPasswordReset = async (e) => {
    e.preventDefault();
    setFpError('');
    if (fpNewPass.length < 6) {
      setFpError('New password must be at least 6 characters');
      return;
    }
    if (fpNewPass !== fpConfirmPass) {
      setFpError('Passwords do not match');
      return;
    }
    setFpBusy(true);
    try {
      const res = await apiRequest('/auth/reset-password', '', {
        method: 'POST',
        body: JSON.stringify({
          identifier: fpIdentifier.trim(),
          code: fpCode.trim(),
          newPassword: fpNewPass,
        }),
      });
      setModal('');
      if (fpIdentifier.includes('@')) setLoginEmail(fpIdentifier.trim());
      setLoginPassword('');
      setLoginError('');
      notify(res.message || 'Password reset successful. Sign in now.');
    } catch (err) {
      setFpError(err.message || 'Could not reset password');
    } finally {
      setFpBusy(false);
    }
  };

  const handleVaultUnlock = async (e) => {
    e.preventDefault();
    setBusy(true);
    setVaultError('');
    try {
      const d = await apiRequest('/superadmin/unlock', '', {
        method: 'POST',
        body: JSON.stringify({
          email: vaultEmail.trim(),
          password: vaultPassword,
          accessKey: vaultKey.trim(),
        }),
      });
      localStorage.setItem('ritMobileToken', d.token);
      localStorage.setItem('ritMobileUser', JSON.stringify(d.user));
      localStorage.removeItem('ritMobileSuperBackup');
      localStorage.removeItem(ATTENDANCE_KIOSK_STORAGE_KEY);
      attendanceDetailsRef.current = { unlocked: false, token: '' };
      setAttendanceUnlocked(false);
      setAttendanceDetailsUnlocked(false);
      setAttendanceDetailsToken('');
      setAttendanceExpandedRole(null);
      setAttendanceExitPrompt(null);
      setAttendanceDetailsPrompt(null);
      setToken(d.token);
      setUser(d.user);
      setPage('Command Center');
      setModal('');
      setVaultPassword('');
      setVaultKey('');
      notify('Super Admin Vault Unlocked');
    } catch (err) {
      setVaultError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleLogoTapUnlock = () => {
    const now = Date.now();
    const cur = logoTapsRef.current;
    const count = now - cur.lastAt < 1800 ? cur.count + 1 : 1;
    logoTapsRef.current = { count, lastAt: now };
    if (count >= 5) {
      logoTapsRef.current = { count: 0, lastAt: 0 };
      setVaultError('');
      setModal('superVault');
    }
  };

  const clients = useMemo(() => {
    if (user?.role === 'trainer') return users;
    return users.filter((u) => u.role === 'client');
  }, [users, user?.role]);

  const trainers = useMemo(() => users.filter((u) => u.role === 'trainer'), [users]);

  const allNotices = useMemo(() => {
    const source = user?.role === 'client' ? (user ? [user] : []) : clients;
    return source
      .map((c) => ({ ...c, days: dateDiff(c.expiryDate) }))
      .filter((c) => c.days !== null && c.days <= 7);
  }, [clients, user]);

  const filteredClients = useMemo(() => {
    const q = query.toLowerCase();
    return clients.filter((c) => {
      const matchesText = `${c.name} ${c.email} ${c.phone || ''} ${c.memberId || ''}`.toLowerCase().includes(q);
      const days = dateDiff(c.expiryDate);
      const isExpired = days !== null && days < 0;
      const isSoon = days !== null && days >= 0 && days <= 7;
      const matchesFilter =
        filter === 'All' ||
        (filter === 'Active' ? !isExpired : filter === 'Expired' ? isExpired : isSoon);
      return matchesText && matchesFilter;
    });
  }, [clients, query, filter]);

  const navItems = useMemo(() => {
    if (user?.role === 'superadmin') {
      return [
        ['Command Center', Crown],
        ['Dashboard', LayoutDashboard],
        ['Clients', Users],
        ['Trainers', UserRoundCog],
        ['Memberships', ClipboardList],
        ['Attendance', CalendarCheck],
        ['MIS Reports', BarChart3],
        ['Auto Messages', MessageCircle],
        ['Notifications', Bell],
        ['My Profile', CircleUserRound],
      ];
    }
    if (user?.role === 'owner') {
      return [
        ['Dashboard', LayoutDashboard],
        ['Clients', Users],
        ['Trainers', UserRoundCog],
        ['Memberships', ClipboardList],
        ['Subscription', Crown],
        ['Gym Store', ShoppingBag],
        ['Attendance', CalendarCheck],
        ['MIS Reports', BarChart3],
        ['Auto Messages', MessageCircle],
        ['Notifications', Bell],
        ['My Profile', CircleUserRound],
      ];
    }
    if (user?.role === 'trainer') {
      return [
        ['Dashboard', LayoutDashboard],
        ['Clients', Users],
        ['Diet', Utensils],
        ['Workouts', Dumbbell],
        ['Gym Store', ShoppingBag],
        ['Notifications', Bell],
        ['My Profile', CircleUserRound],
      ];
    }
    const clientItems = [
      ['Dashboard', LayoutDashboard],
      ['Diet', Utensils],
      ['Membership', ShieldCheck],
      ['Trainer', UserRoundCog],
      ['Workouts', Dumbbell],
      ['Gym Store', ShoppingBag],
    ];
    if (publicConfig?.features?.allowGymHub !== false) {
      clientItems.push(['Gym Hub', Trophy]);
    }
    clientItems.push(['Notifications', Bell], ['My Profile', CircleUserRound]);
    return clientItems;
  }, [user?.role, publicConfig]);

  const bottomTabs = useMemo(() => {
    if (user?.role === 'superadmin') {
      return [
        ['Command Center', 'Master', Crown],
        ['Dashboard', 'Home', LayoutDashboard],
        ['Clients', 'Clients', Users],
        ['MIS Reports', 'Reports', BarChart3],
        ['Auto Messages', 'Auto', MessageCircle],
      ];
    }
    if (user?.role === 'owner') {
      return [
        ['Dashboard', 'Home', LayoutDashboard],
        ['Clients', 'Clients', Users],
        ['Trainers', 'Trainers', UserRoundCog],
        ['Attendance', 'Attend', CalendarCheck],
        ['Notifications', 'Alerts', Bell],
      ];
    }
    if (user?.role === 'trainer') {
      return [
        ['Dashboard', 'Home', LayoutDashboard],
        ['Clients', 'Clients', Users],
        ['Diet', 'Diet', Utensils],
        ['Workouts', 'Workouts', Dumbbell],
        ['Notifications', 'Alerts', Bell],
      ];
    }
    return [
      ['Dashboard', 'Home', LayoutDashboard],
      ['Diet', 'Diet', Utensils],
      ['Gym Hub', 'Hub', Trophy],
      ['Workouts', 'Workouts', Dumbbell],
      ['Notifications', 'Alerts', Bell],
    ];
  }, [user?.role]);

  const ownerSub = publicConfig?.ownerSubscription || {
    freeClientLimit: 20,
    planName: 'Owner Unlimited Pro',
    amount: null,
    durationDays: 30,
    active: false,
  };

  const openAddClient = (preset = null, { bypassAttendanceGuard = false } = {}) => {
    if (!bypassAttendanceGuard && isAttendanceLockedIn) {
      openAttendanceExitPrompt({ type: 'addClient', preset, label: 'Add client' });
      return;
    }
    if (!ownerSub.active && clients.length >= (ownerSub.freeClientLimit || 20)) {
      setModal('');
      setSelected(null);
      setPage('Subscription');
      notify(`Free limit (${ownerSub.freeClientLimit || 20} clients) reached — upgrade Owner Subscription to add more.`);
      return;
    }
    setSelected(preset);
    setModal('clientForm');
  };

  const requestOwnerSubscription = async (payload) => {
    const body =
      typeof payload === 'string'
        ? { note: payload, transactionId: '' }
        : {
            note: payload?.note || '',
            transactionId: payload?.transactionId || '',
          };
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiRequest('/owner/subscription/request', token, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (res.publicConfig) {
        setPublicConfig(res.publicConfig);
      }
      notify(res.message || 'Subscription request sent to Super Admin');
      await loadData();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveClient = async (form, id) => {
    setBusy(true);
    setErrorMsg('');
    try {
      if (id) {
        await apiRequest(`/users/${id}`, token, { method: 'PATCH', body: JSON.stringify(form) });
        notify('Client updated');
      } else {
        const res = await apiRequest('/users', token, {
          method: 'POST',
          body: JSON.stringify({ ...form, role: 'client' }),
        });
        notify(`Client added · Member ID ${res.user.memberId}`);
      }
      setModal('');
      setSelected(null);
      await loadData();
    } catch (err) {
      if (/Owner Subscription|Free limit/i.test(err.message || '')) {
        setModal('');
        setSelected(null);
        setPage('Subscription');
      }
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveTrainer = async (form, id) => {
    setBusy(true);
    setErrorMsg('');
    try {
      if (id) {
        await apiRequest(`/users/${id}`, token, { method: 'PATCH', body: JSON.stringify(form) });
        notify('Trainer updated');
      } else {
        const res = await apiRequest('/users', token, {
          method: 'POST',
          body: JSON.stringify({ ...form, role: 'trainer' }),
        });
        notify(`Trainer added · Trainer ID ${res.user.trainerCode}`);
      }
      setModal('');
      setSelected(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const confirmDeleteUser = (target) => {
    setConfirmState({
      title: `Delete ${target.role}`,
      message: `Are you sure you want to delete ${target.name}?`,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          await apiRequest(`/users/${target._id}`, token, { method: 'DELETE' });
          setConfirmState(null);
          notify(`${target.name} deleted`);
          await loadData();
        } catch (err) {
          setErrorMsg(err.message);
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const savePlan = async (form, id) => {
    setBusy(true);
    setErrorMsg('');
    try {
      if (id) {
        await apiRequest(`/plans/${id}`, token, { method: 'PATCH', body: JSON.stringify(form) });
        notify('Plan updated');
      } else {
        await apiRequest('/plans', token, { method: 'POST', body: JSON.stringify(form) });
        notify('Plan created');
      }
      setModal('');
      setSelected(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const confirmDeletePlan = (plan) => {
    setConfirmState({
      title: 'Delete membership plan',
      message: `Delete the "${plan.name}" plan?`,
      confirmLabel: 'Delete plan',
      danger: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          await apiRequest(`/plans/${plan._id}`, token, { method: 'DELETE' });
          setConfirmState(null);
          notify(`${plan.name} deleted`);
          await loadData();
        } catch (err) {
          setErrorMsg(err.message);
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const saveWorkout = async (form) => {
    setBusy(true);
    setErrorMsg('');
    try {
      await apiRequest('/workouts', token, { method: 'POST', body: JSON.stringify(form) });
      setModal('');
      notify('Workout plan created');
      await loadData();
      return true;
    } catch (err) {
      setErrorMsg(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveWorkoutProgress = async (id, form) => {
    setBusy(true);
    setErrorMsg('');
    try {
      await apiRequest(`/workouts/${id}`, token, { method: 'PATCH', body: JSON.stringify(form) });
      setModal('');
      setSelected(null);
      notify('Workout progress updated');
      await loadData();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const confirmDeleteWorkout = (w) => {
    setConfirmState({
      title: 'Delete workout plan',
      message: `Delete workout "${w.title}"?`,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          await apiRequest(`/workouts/${w._id}`, token, { method: 'DELETE' });
          setConfirmState(null);
          notify('Workout deleted');
          await loadData();
        } catch (err) {
          setErrorMsg(err.message);
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const saveDiet = async (form, id) => {
    setBusy(true);
    setErrorMsg('');
    try {
      if (id) {
        await apiRequest(`/diets/${id}`, token, { method: 'PATCH', body: JSON.stringify(form) });
        notify('Diet meal updated');
      } else if (Array.isArray(form?.meals)) {
        const res = await apiRequest('/diets/bulk', token, { method: 'POST', body: JSON.stringify(form) });
        notify(`Scheduled ${res.createdCount || form.meals.length} timetable meal(s)`);
      } else {
        await apiRequest('/diets', token, { method: 'POST', body: JSON.stringify(form) });
        notify('Diet timer scheduled');
      }
      setModal('');
      setSelected(null);
      await loadData();
      return true;
    } catch (err) {
      setErrorMsg(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const unlockAttendanceWithPassword = async (password) => {
    setPrivacyBusy(true);
    setPrivacyError('');
    try {
      await apiRequest('/attendance/privacy/open', token, {
        method: 'POST',
        body: JSON.stringify({ password, mode: 'kiosk' }),
      });
      localStorage.setItem(ATTENDANCE_KIOSK_STORAGE_KEY, String(user?._id || '1'));
      setAttendance([]);
      setAttendanceDetailsToken('');
      attendanceDetailsRef.current = { unlocked: false, token: '' };
      setAttendanceUnlocked(true);
      setAttendanceDetailsUnlocked(false);
      setAttendanceExpandedRole(null);
      notify('Encrypted Attendance opened · Leaving or viewing details requires password');
      return true;
    } catch (err) {
      setPrivacyError(err.message || 'Incorrect password');
      return false;
    } finally {
      setPrivacyBusy(false);
    }
  };

  const unlockAttendanceDetailsWithPassword = async (password, targetRole = 'all') => {
    setPrivacyBusy(true);
    setPrivacyError('');
    try {
      const res = await apiRequest('/attendance/privacy/open', token, {
        method: 'POST',
        body: JSON.stringify({ password, mode: 'details' }),
      });
      const nextToken = res.attendanceToken || '';
      attendanceDetailsRef.current = { unlocked: true, token: nextToken };
      setAttendanceDetailsToken(nextToken);
      if (Array.isArray(res.attendance)) {
        setAttendance(res.attendance);
      }
      setAttendanceDetailsUnlocked(true);
      if (targetRole === 'client' || targetRole === 'trainer') {
        setAttendanceExpandedRole(targetRole);
      }
      setAttendanceDetailsPrompt(null);
      setAttendanceDetailsPassword('');
      notify('Attendance details unlocked');
      return true;
    } catch (err) {
      setPrivacyError(err.message || 'Incorrect password');
      return false;
    } finally {
      setPrivacyBusy(false);
    }
  };

  const closeAttendanceWithPassword = async (password, pendingAction = null) => {
    setPrivacyBusy(true);
    setPrivacyError('');
    try {
      await apiRequest('/attendance/privacy/close', token, {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      localStorage.removeItem(ATTENDANCE_KIOSK_STORAGE_KEY);
      attendanceDetailsRef.current = { unlocked: false, token: '' };
      setAttendanceUnlocked(false);
      setAttendanceDetailsUnlocked(false);
      setAttendanceDetailsToken('');
      setAttendance([]);
      setAttendanceExpandedRole(null);
      setAttendanceDetailsPrompt(null);
      setAttendanceDetailsPassword('');
      setAttendanceExitPrompt(null);
      setAttendanceExitPassword('');
      const action = pendingAction || { type: 'page', page: 'Dashboard' };
      if (action.type === 'logout') {
        notify('Attendance locked');
        requestLogout({ bypassAttendanceGuard: true });
      } else if (action.type === 'addClient') {
        notify('Attendance locked');
        setPage('Clients');
        setQuery('');
        openAddClient(action.preset || null, { bypassAttendanceGuard: true });
      } else if (action.type === 'theme') {
        notify('Attendance locked');
        setPage('Dashboard');
        setQuery('');
        setModal('themePicker');
      } else {
        setPage(action.page || 'Dashboard');
        setQuery('');
        notify('Attendance locked & closed for privacy');
      }
      return true;
    } catch (err) {
      setPrivacyError(err.message || 'Incorrect password');
      return false;
    } finally {
      setPrivacyBusy(false);
    }
  };

  const saveAttendancePrivacyPassword = async ({ currentPassword, newPassword }) => {
    setPrivacyBusy(true);
    setPrivacyError('');
    try {
      const res = await apiRequest('/attendance/privacy/set-password', token, {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setPublicConfig((prev) => ({
        ...prev,
        attendancePrivacyCustomPassword: Boolean(res.attendancePrivacyCustomPassword),
      }));
      notify(res.message || 'Attendance privacy password saved');
      return true;
    } catch (err) {
      setPrivacyError(err.message || 'Could not update password');
      return false;
    } finally {
      setPrivacyBusy(false);
    }
  };

  const confirmDeleteDiet = (d) => {
    setConfirmState({
      title: 'Delete diet meal',
      message: `Delete "${d.mealName}" scheduled at ${d.scheduledTime}?`,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          await apiRequest(`/diets/${d._id}`, token, { method: 'DELETE' });
          setConfirmState(null);
          notify('Diet meal deleted');
          await loadData();
        } catch (err) {
          setErrorMsg(err.message);
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const confirmMealTaken = async (meal) => {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiRequest(`/diets/${meal._id}/confirm`, token, { method: 'POST' });
      setDueAlertMeal(null);
      notify(res.message);
      if (!res.trainerWhatsappSent && res.trainerWhatsappUrl) {
        openWhatsAppUrl(res.trainerWhatsappUrl);
      }
      await loadData();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = async (form, id) => {
    setBusy(true);
    setErrorMsg('');
    try {
      if (id === user?._id) {
        await apiRequest('/auth/me', token, { method: 'PATCH', body: JSON.stringify(form) });
      } else {
        await apiRequest(`/users/${id}`, token, { method: 'PATCH', body: JSON.stringify(form) });
      }
      setModal('');
      setSelected(null);
      notify('Profile updated');
      await loadData();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerIdAttendance = async (role, code) => {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiRequest('/attendance/id', token, {
        method: 'POST',
        body: JSON.stringify({ role, code, action: 'auto' }),
      });
      notify(res.message);
      await loadData(token, { silent: true });
      return { ok: true, ...res };
    } catch (err) {
      return {
        ok: false,
        blocked: Boolean(err.data?.blocked) || err.status === 403,
        message: err.message,
        user: err.data?.user || null,
      };
    } finally {
      setBusy(false);
    }
  };

  const handleMarkAttendance = async (userId, action) => {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiRequest('/attendance/mark', token, {
        method: 'POST',
        body: JSON.stringify({ userId, action }),
      });
      notify(res.message);
      await loadData();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const syncNotifications = async () => {
    setBusy(true);
    try {
      const res = await apiRequest('/notifications/sync', token, { method: 'POST' });
      syncNotificationFeed(res.notifications || [], res.unreadCount || 0, token);
      if (user?.role === 'owner') {
        const waRes = await apiRequest('/whatsapp/followups', token);
        setWhatsappData(waRes || { queue: [], followups: [], automated: false });
      }
      notify('Notifications synced');
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const openWhatsAppFollowUp = (client, item = null) => {
    const matchedItem = item || (whatsappData.queue || []).find((q) => String(q.client?._id) === String(client?._id)) || null;
    setWaTarget({ client, item: matchedItem });
    setModal('whatsapp');
  };

  const syncWhatsApp = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const waRes = await apiRequest('/whatsapp/sync', token, { method: 'POST' });
      setWhatsappData(waRes || { queue: [], followups: [], automated: false });
      notify('WhatsApp follow-ups synced');
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const connectWhatsAppSession = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const session = await apiRequest('/whatsapp/session/connect', token, { method: 'POST' });
      setWhatsappData((prev) => ({ ...prev, session }));
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const disconnectWhatsAppSession = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const session = await apiRequest('/whatsapp/session/disconnect', token, { method: 'POST' });
      setWhatsappData((prev) => ({
        ...prev,
        session,
        automated: prev.mode === 'cloud_api' || prev.mode === 'webhook',
      }));
      notify('WhatsApp disconnected');
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const sendWhatsAppFollowUp = async (payload) => {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiRequest('/whatsapp/send', token, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.channel === 'wa_link' && res.waUrl) {
        openWhatsAppUrl(res.waUrl);
      }
      setModal('');
      setWaTarget(null);
      notify(res.message || 'WhatsApp follow-up logged');
      await loadData();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const markOneRead = async (id) => {
    try {
      await apiRequest(`/notifications/${id}/read`, token, { method: 'PATCH' });
      await loadData();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const markAllRead = async () => {
    setBusy(true);
    try {
      await apiRequest('/notifications/read-all', token, { method: 'PATCH' });
      notify('All notifications marked as read');
      await loadData();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const sendOwnerMessage = async (payload) => {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiRequest('/notifications/send', token, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      notify(`Sent notification to ${res.count} recipient(s)`);
      await loadData();
      return true;
    } catch (err) {
      setErrorMsg(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const updateModalEl = updatePrompt ? (
    <Modal
      title={updatePrompt.kind === 'native' ? `App Update · v${updatePrompt.nativeVersionName}` : 'Update Available'}
      close={dismissUpdatePrompt}
    >
      <div className="update-modal-box">
        <div className="update-badge">
          <Download size={14} /> NEW SOURCE UPDATE READY
        </div>
        <h3>
          {updatePrompt.kind === 'native'
            ? `New Android APK v${updatePrompt.nativeVersionName} is available`
            : 'A newer version of RIT GYM is ready'}
        </h3>
        <p>{updatePrompt.releaseNotes}</p>
        {updatePrompt.buildId && <small className="update-build-tag">Build {updatePrompt.buildId}</small>}
        {updatePrompt.statusText && <p className="error-text" style={{ marginTop: 10 }}>{updatePrompt.statusText}</p>}
        <div className="form-actions" style={{ marginTop: 18 }}>
          <button className="btn-outline" onClick={dismissUpdatePrompt} type="button" disabled={updatePrompt.updating}>
            Later
          </button>
          <button className="btn-primary" onClick={applyPendingUpdate} type="button" disabled={updatePrompt.updating}>
            <Download size={16} />{' '}
            {updatePrompt.updating
              ? 'Updating…'
              : updatePrompt.kind === 'native'
                ? 'Update APK Now'
                : 'Update Now'}
          </button>
        </div>
      </div>
    </Modal>
  ) : null;

  const themeModalEl = modal === 'themePicker' ? (
    <Modal title="Choose Color Theme" close={() => setModal('')}>
      <p className="confirm-copy" style={{ marginBottom: 14 }}>
        Pick your preferred theme across mobile &amp; desktop portals.
      </p>
      <ThemeSelector theme={theme} onSelectTheme={handleSelectTheme} />
      <div className="form-actions" style={{ marginTop: 14 }}>
        <button className="btn-primary" onClick={() => setModal('')} type="button">Done</button>
      </div>
    </Modal>
  ) : null;

  if (!token || !user) {
    return (
      <>
        <div className="auth-shell">
          <div className="auth-left">
            <div className="brand">
              <div className="brand-mark"><Dumbbell size={22} /></div>
              <span><span className="orange">GYM</span></span>
            </div>
            <div className="auth-copy">
              <h1>Train<br /><em>stronger.</em></h1>
              <p>Manage memberships, workouts, attendance, and progress in one place.</p>
            </div>
            <div className="auth-footer">© 2026 GYM</div>
          </div>

          <div className="auth-right">
            <div className="auth-top">
              <span><span className="orange">GYM</span></span>
              <span className="secure"><ShieldCheck size={14} /> SECURE SIGN IN</span>
            </div>
            <form className="login-card glass-login" onSubmit={handleLogin}>
              <div className="login-icon" onClick={handleLogoTapUnlock} title="GYM" style={{ cursor: 'pointer' }}>
                <Dumbbell size={22} />
              </div>
              <h2>Sign in</h2>
              {publicConfig?.maintenanceMode && (
                <div className="error-banner" style={{ marginBottom: 12 }}>
                  <span>{publicConfig.maintenanceMessage || 'System under maintenance.'}</span>
                </div>
              )}
              <p>Sign in with your Owner, Trainer, or Client account.</p>
              <div className="input-row">
                <label>Email address</label>
                <input
                  type="email"
                  placeholder="you@example.com"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  required
                />
              </div>
              <div className="input-row">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <label>Password</label>
                  <button
                    className="text-action"
                    onClick={openForgotPasswordModal}
                    type="button"
                    style={{ fontSize: 11.5 }}
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  type="password"
                  placeholder="Your password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                />
              </div>
              {loginError && <p className="error-text">{loginError}</p>}
              <button className="btn-primary full" disabled={busy} type="submit">
                {busy ? 'Signing in…' : 'Sign in'} <ArrowUpRight size={17} />
              </button>
            </form>
            <div className="auth-bottom">
              {!window.Capacitor?.isNativePlatform?.() && (
                <a
                  className="text-action"
                  href={`${getApiBaseUrl().replace(/\/api$/, '')}/download/apk`}
                  download="GYM.apk"
                >
                  <Download size={13} /> Download Android APK
                </a>
              )}
              <button
                className="text-action"
                onClick={() => {
                  setApiInput(getApiBaseUrl());
                  setApiTestStatus('');
                  setModal('serverConfig');
                }}
                type="button"
              >
                <Settings size={13} /> Server URL ({getApiBaseUrl().replace(/^https?:\/\//, '').replace(/\/api$/, '')})
              </button>
              <button
                className="text-action"
                onClick={() => setModal('themePicker')}
                type="button"
              >
                <Palette size={13} /> Theme
              </button>
              <button
                className="text-action sa-vault-trigger"
                onClick={() => { setVaultError(''); setModal('superVault'); }}
                type="button"
                title="Super Admin Master Vault (Alt + Shift + S)"
              >
                <KeyRound size={13} /> Master Vault
              </button>
            </div>
          </div>
        </div>
        {modal === 'forgotPassword' && (
          <Modal title="Forgot Password & Recovery" close={() => setModal('')}>
            {fpStep === 'request' ? (
              <form className="form-grid" onSubmit={handleRequestResetCode}>
                <p className="confirm-copy field wide" style={{ marginBottom: 4 }}>
                  Enter your account email or saved Recovery Email. We will send a 6-digit verification code to reset your password.
                </p>
                <label className="field wide">
                  <span>Login Email or Recovery Email</span>
                  <input
                    type="email"
                    value={fpIdentifier}
                    onChange={(e) => setFpIdentifier(e.target.value)}
                    placeholder="you@gmail.com"
                    required
                    autoFocus
                  />
                </label>
                {fpError && <p className="error-text field wide">{fpError}</p>}
                <div className="form-actions">
                  <button className="btn-outline" onClick={() => setModal('')} type="button">Cancel</button>
                  <button className="btn-primary" disabled={fpBusy} type="submit">
                    {fpBusy ? 'Sending…' : 'Send Recovery Code'} <ArrowUpRight size={16} />
                  </button>
                </div>
              </form>
            ) : (
              <form className="form-grid" onSubmit={handleConfirmPasswordReset}>
                {fpInfo && (
                  <p className="positive field wide" style={{ marginBottom: 4 }}>
                    {fpInfo}
                  </p>
                )}
                <label className="field wide">
                  <span>6-Digit Recovery Code</span>
                  <input
                    inputMode="numeric"
                    maxLength={6}
                    value={fpCode}
                    onChange={(e) => setFpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit code"
                    required
                    autoFocus
                  />
                </label>
                <label className="field">
                  <span>New Password (min 6 chars)</span>
                  <input
                    type="password"
                    minLength={6}
                    value={fpNewPass}
                    onChange={(e) => setFpNewPass(e.target.value)}
                    placeholder="New password"
                    required
                  />
                </label>
                <label className="field">
                  <span>Confirm Password</span>
                  <input
                    type="password"
                    minLength={6}
                    value={fpConfirmPass}
                    onChange={(e) => setFpConfirmPass(e.target.value)}
                    placeholder="Confirm password"
                    required
                  />
                </label>
                {fpError && <p className="error-text field wide">{fpError}</p>}
                <div className="form-actions">
                  <button className="btn-outline" onClick={() => { setFpError(''); setFpStep('request'); }} type="button">
                    Change email
                  </button>
                  <button className="btn-primary" disabled={fpBusy} type="submit">
                    {fpBusy ? 'Resetting…' : 'Reset Password'}
                  </button>
                </div>
              </form>
            )}
          </Modal>
        )}
        {modal === 'superVault' && (
          <Modal title="Super Admin Master Vault" close={() => setModal('')}>
            <form className="form-grid" onSubmit={handleVaultUnlock}>
              <div className="sa-vault-banner field wide">
                <Crown size={18} />
                <div>
                  <b>Sovereign Master Access</b>
                  <small>Authenticate with Super Admin credentials + Master Access Key.</small>
                </div>
              </div>
              <label className="field wide">
                <span>Super Admin email</span>
                <input
                  type="email"
                  value={vaultEmail}
                  onChange={(e) => setVaultEmail(e.target.value)}
                  placeholder="superadmin@ritgym.local"
                  required
                  autoFocus
                />
              </label>
              <label className="field">
                <span>Password</span>
                <input
                  type="password"
                  value={vaultPassword}
                  onChange={(e) => setVaultPassword(e.target.value)}
                  placeholder="Super Admin password"
                  required
                />
              </label>
              <label className="field">
                <span>Master Access Key</span>
                <input
                  type="password"
                  value={vaultKey}
                  onChange={(e) => setVaultKey(e.target.value)}
                  placeholder="Master Key"
                  required
                />
              </label>
              {vaultError && <p className="error-text field wide">{vaultError}</p>}
              <div className="form-actions">
                <button className="btn-outline" onClick={() => setModal('')} type="button">Cancel</button>
                <button className="btn-primary" disabled={busy} type="submit">
                  <KeyRound size={15} /> {busy ? 'Unlocking…' : 'Unlock Vault'}
                </button>
              </div>
            </form>
          </Modal>
        )}
        {modal === 'serverConfig' && (
          <Modal title="Backend Server URL" close={() => setModal('')}>
            <form
              className="form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                const saved = setApiBaseUrl(apiInput);
                setApiInput(saved);
                setModal('');
                notify(`Server set to ${saved}`);
                checkLiveUpdate(false);
              }}
            >
              <div className="field wide">
                <span>API Base URL (must end with /api)</span>
                <input
                  type="url"
                  value={apiInput}
                  onChange={(e) => setApiInput(e.target.value)}
                  placeholder="http://192.168.1.7:5001/api"
                  required
                />
              </div>
              <div className="field wide" style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn-outline small"
                  onClick={() => setApiInput(getDefaultApiBaseUrl())}
                  type="button"
                >
                  Public Cloud / Default
                </button>
                <button
                  className="btn-outline small"
                  onClick={() => setApiInput('http://192.168.1.7:5001/api')}
                  type="button"
                >
                  Same Wi-Fi (192.168.1.7)
                </button>
                <button
                  className="btn-outline small"
                  onClick={() => setApiInput('http://10.0.2.2:5001/api')}
                  type="button"
                >
                  Emulator (10.0.2.2)
                </button>
              </div>
              {apiTestStatus && (
                <p className={apiTestStatus.startsWith('OK:') ? 'positive field wide' : 'error-text field wide'}>
                  {apiTestStatus}
                </p>
              )}
              <div className="form-actions">
                <button
                  className="btn-outline"
                  onClick={async () => {
                    setApiTestStatus('Testing connection…');
                    try {
                      const url = apiInput.trim().replace(/\/+$/, '');
                      const r = await fetch(`${url}/health`, { headers: NGROK_HEADERS });
                      const j = await r.json();
                      setApiTestStatus(j.ok ? `OK: Connected to ${j.app}` : `Failed (${r.status})`);
                    } catch {
                      setApiTestStatus('Failed: Cannot reach server. Check internet connection or Server URL.');
                    }
                  }}
                  type="button"
                >
                  Test connection
                </button>
                <button className="btn-primary" type="submit">Save URL</button>
              </div>
            </form>
          </Modal>
        )}
        {updateModalEl}
        {themeModalEl}
        {toast && <div className="toast"><CheckCircle2 size={17} /> {toast}</div>}
      </>
    );
  }

  const isAdmin = user.role === 'owner' || user.role === 'superadmin';
  const roleLabel = user.role === 'superadmin' ? 'Super Admin' : user.role === 'owner' ? 'Owner' : user.role === 'trainer' ? 'Trainer' : 'Client';

  return (
    <div className={isAttendanceLockedIn ? 'app-shell attendance-kiosk-shell' : 'app-shell'}>
      {!isAttendanceLockedIn && (
        <>
          <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
            <div className="sidebar-brand">
              <div className="brand-mark"><Dumbbell size={20} /></div>
              <div>
                <b><span className="orange">GYM</span></b>
                <small>{roleLabel.toUpperCase()} PORTAL</small>
              </div>
              <button className="mobile-close" onClick={() => setMobileOpen(false)} type="button">
                <X size={18} />
              </button>
            </div>

            <nav className="side-nav">
              {navItems.map(([label, Icon]) => {
                const showNavLock = isAttendanceLockedIn && label !== 'Attendance';
                return (
                  <button
                    key={label}
                    className={`nav-item ${page === label ? 'active' : ''}`}
                    onClick={() => navigateToPage(label)}
                    type="button"
                  >
                    <Icon size={18} />
                    <span>{label}</span>
                    {label === 'Notifications' && unreadCount > 0 && <i className="nav-count">{unreadCount}</i>}
                    {showNavLock && <Lock size={13} className="nav-lock-icon" />}
                  </button>
                );
              })}
            </nav>

            <div className="sidebar-bottom">
              <button className="nav-item logout" onClick={() => requestLogout()} type="button">
                <LogOut size={18} />
                <span>Sign out</span>
                {isAttendanceLockedIn && <Lock size={13} className="nav-lock-icon" />}
              </button>
            </div>
          </aside>

          {mobileOpen && <div className="mobile-backdrop" onClick={() => setMobileOpen(false)} />}
        </>
      )}

      <main className="main-area">
        {isAttendanceLockedIn ? (
          <header className="topbar attendance-kiosk-topbar">
            <div className="top-left">
              <div className="brand-mark"><Dumbbell size={18} /></div>
              <div className="att-kiosk-title">
                <b><span className="orange">GYM</span></b>
                <span className="att-kiosk-pill"><Lock size={11} /> ENCRYPTED ATTENDANCE</span>
              </div>
            </div>
            <div className="top-actions">
              <button
                className="btn-primary small"
                onClick={() => openAttendanceExitPrompt({ type: 'page', page: 'Dashboard', label: 'Dashboard' })}
                type="button"
              >
                <Lock size={14} /> Leave Attendance
              </button>
            </div>
          </header>
        ) : (
          <header className="topbar">
            <div className="top-left">
              <button className="menu-btn" onClick={() => setMobileOpen(true)} type="button">
                <Menu size={22} />
              </button>
              <div className="breadcrumb">
                {roleLabel} <ChevronRight size={14} /> <b>{page}</b>
              </div>
            </div>

            <div className="top-actions">
              {isAdmin && (
                <button
                  className="btn-primary small"
                  onClick={() => openAddClient()}
                  type="button"
                >
                  <Plus size={15} /> Add client
                </button>
              )}
              <button
                className="icon-btn"
                onClick={() => {
                  if (isAttendanceLockedIn) {
                    openAttendanceExitPrompt({ type: 'theme', label: 'Color Theme' });
                    return;
                  }
                  setModal('themePicker');
                }}
                title="Color Theme"
                type="button"
              >
                <Palette size={18} />
              </button>
              <button
                className="icon-btn"
                onClick={() => navigateToPage('Notifications')}
                title="Notifications"
                type="button"
              >
                <Bell size={19} />
                {unreadCount > 0 && <span className="bell-badge">{unreadCount}</span>}
              </button>
              <div className="profile-wrap">
                <button className="profile-button" onClick={() => setProfileMenu(!profileMenu)} type="button">
                  <div className="avatar">{initials(user.name)}</div>
                  <span>
                    <b>{user.name}</b>
                    <small>{roleLabel}</small>
                  </span>
                  <ChevronDown size={14} />
                </button>
                {profileMenu && (
                  <div className="profile-dropdown">
                    <button onClick={() => navigateToPage('My Profile')} type="button">
                      <CircleUserRound size={16} /> My profile
                    </button>
                    <button onClick={() => requestLogout()} type="button">
                      <LogOut size={16} /> Sign out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>
        )}

        <div className="page-content page-enter" key={page}>
          {!isAttendanceLockedIn && publicConfig?.bannerActive && publicConfig?.bannerText && (
            <div className="sys-announcement-bar">
              <span>{publicConfig.bannerText}</span>
            </div>
          )}

          {loading && (
            <div className="loading-bar">
              <Loader2 size={16} className="spin" /> Loading…
            </div>
          )}

          {errorMsg && (
            <div className="error-banner">
              <span>{errorMsg}</span>
              <button onClick={() => setErrorMsg('')} type="button">Dismiss</button>
            </div>
          )}

          <div className="page-heading">
            <div>
              <h1>{page}<span className="heading-period">.</span></h1>
            </div>
            <div className="heading-actions">
              {isAdmin && page === 'Clients' && (
                <button className="btn-primary" onClick={() => openAddClient()} type="button">
                  <Plus size={17} /> Add client
                </button>
              )}
              {isAdmin && page === 'Trainers' && (
                <button className="btn-primary" onClick={() => { setSelected(null); setModal('trainerForm'); }} type="button">
                  <Plus size={17} /> Add trainer
                </button>
              )}
              {isAdmin && page === 'Memberships' && (
                <button className="btn-primary" onClick={() => { setSelected(null); setModal('planForm'); }} type="button">
                  <Plus size={17} /> Add plan
                </button>
              )}
              {user.role === 'trainer' && page === 'Workouts' && (
                <button className="btn-primary" onClick={() => setModal('workoutForm')} type="button">
                  <Plus size={17} /> Create workout
                </button>
              )}
            </div>
          </div>

          {user.role === 'superadmin' && page === 'Command Center' && (
            <Suspense fallback={<div className="loading-bar"><Loader2 size={16} className="spin" /> Loading Command Center…</div>}>
              <SuperAdminPage
                token={token}
                currentUser={user}
                onNotify={notify}
                onRefreshParent={() => loadData(token)}
              />
            </Suspense>
          )}

          {isAdmin && page === 'Dashboard' && (
            <OwnerDashboard
              summary={summary}
              clients={clients}
              trainers={trainers}
              notices={allNotices}
              attendance={attendance}
              setPage={setPage}
              onAddClient={() => openAddClient()}
              onAddTrainer={() => { setSelected(null); setModal('trainerForm'); }}
              onWhatsAppClient={openWhatsAppFollowUp}
            />
          )}

          {isAdmin && page === 'Clients' && (
            <>
              {!ownerSub.active && (
                <div className="att-privacy-bar" style={{ marginBottom: 14 }}>
                  <div>
                    <b>Free Client Quota: {clients.length} / {ownerSub.freeClientLimit || 20} used</b>
                    <small>
                      {clients.length >= (ownerSub.freeClientLimit || 20)
                        ? 'Limit reached. Activate Owner Subscription to add more clients.'
                        : `${Math.max(0, (ownerSub.freeClientLimit || 20) - clients.length)} free slots left before Owner Subscription is required.`}
                    </small>
                  </div>
                  <button className="btn-outline small" onClick={() => setPage('Subscription')} type="button">
                    <Crown size={14} /> Subscription
                  </button>
                </div>
              )}
              <div className="toolbar">
                <div className="search-box">
                  <Search size={17} />
                  <input placeholder="Search by name, email, phone, or 3-digit ID…" value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
                <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                  <option value="All">All</option>
                  <option value="Active">Active</option>
                  <option value="Expiring">Expiring soon</option>
                  <option value="Expired">Expired</option>
                </select>
              </div>
              <div className="panel">
                <ClientTable
                  clients={filteredClients}
                  trainers={trainers}
                  onView={(c) => { setSelected(c); setModal('viewClient'); }}
                  onEdit={(c) => { setSelected(c); setModal('clientForm'); }}
                  onDelete={confirmDeleteUser}
                  onWhatsApp={openWhatsAppFollowUp}
                />
              </div>
            </>
          )}

          {isAdmin && page === 'Trainers' && (
            <>
              <div className="toolbar">
                <div className="search-box">
                  <Search size={17} />
                  <input placeholder="Search trainers by name, email, or 4-digit ID…" value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
              </div>
              <div className="trainer-grid">
                {trainers
                  .filter((t) => `${t.name} ${t.email} ${t.trainerCode || ''}`.toLowerCase().includes(query.toLowerCase()))
                  .map((t) => {
                    const count = clients.filter((c) => (c.trainerId?._id || c.trainerId) === t._id).length;
                    return (
                      <div className="trainer-card" key={t._id}>
                        <div className="trainer-top">
                          <div className="trainer-avatar">{initials(t.name)}</div>
                          <span className="member-chip">TID {t.trainerCode || '—'}</span>
                        </div>
                        <h3>{t.name}</h3>
                        <p>{t.specialty || 'Fitness Coach'}</p>
                        <div className="trainer-meta">
                          <span><Users size={15} /> {count} clients</span>
                          <span><Clock3 size={15} /> {t.experience || 'Coach'}</span>
                          {t.expiryDate && <StatusPill expiryDate={t.expiryDate} />}
                        </div>
                        <div className="trainer-actions">
                          <button className="btn-outline small" onClick={() => { setSelected(t); setModal('viewTrainer'); }} type="button">
                            View
                          </button>
                          <button className="icon-btn small" onClick={() => { setSelected(t); setModal('trainerForm'); }} title="Edit" type="button">
                            <Settings size={15} />
                          </button>
                          <button className="icon-btn small danger-hover" onClick={() => confirmDeleteUser(t)} title="Delete" type="button">
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
              {!trainers.length && <div className="panel"><div className="empty-state">No trainers registered yet.</div></div>}
            </>
          )}

          {isAdmin && page === 'Memberships' && (
            <MembershipPage
              plans={plans}
              clients={clients}
              trainers={trainers}
              onAddPlan={() => { setSelected(null); setModal('planForm'); }}
              onEditPlan={(p) => { setSelected(p); setModal('planForm'); }}
              onDeletePlan={confirmDeletePlan}
              onViewClient={(c) => { setSelected(c); setModal('viewClient'); }}
              onEditClient={(c) => { setSelected(c); setModal('clientForm'); }}
              onSelectPlanForClient={(p) => openAddClient({ plan: p.name, planId: p._id })}
            />
          )}

          {isAdmin && page === 'Subscription' && (
            <OwnerSubscriptionPage
              clientsCount={clients.length}
              subscription={ownerSub}
              onRequestUpgrade={requestOwnerSubscription}
              busy={busy}
            />
          )}

          {isAdmin && page === 'Gym Store' && (
            <Suspense fallback={<div className="loading-bar"><Loader2 size={16} className="spin" /> Loading Gym Store…</div>}>
              <GymStorePage token={token} user={user} onNotify={notify} />
            </Suspense>
          )}

          {isAdmin && page === 'Attendance' && (
            <AttendancePage
              attendance={attendanceUnlocked && attendanceDetailsUnlocked ? attendance : []}
              unlocked={attendanceUnlocked}
              detailsUnlocked={attendanceDetailsUnlocked}
              expandedRoleHint={attendanceExpandedRole}
              onConsumeExpandedRoleHint={() => setAttendanceExpandedRole(null)}
              privacyBusy={privacyBusy}
              privacyError={privacyError}
              customPrivacyPassword={Boolean(publicConfig?.attendancePrivacyCustomPassword)}
              onUnlockAttendance={unlockAttendanceWithPassword}
              onRequestUnlockDetails={(targetRole = 'all') => {
                setPrivacyError('');
                setAttendanceDetailsPassword('');
                setAttendanceDetailsPrompt({ role: targetRole });
              }}
              onLockDetails={() => {
                attendanceDetailsRef.current = { unlocked: false, token: '' };
                setAttendanceDetailsUnlocked(false);
                setAttendanceDetailsToken('');
                setAttendance([]);
                setAttendanceExpandedRole(null);
                notify('Attendance details locked');
              }}
              onCancelGate={() => navigateToPage(user?.role === 'superadmin' ? 'Command Center' : 'Dashboard')}
              onRequestCloseAttendance={() => openAttendanceExitPrompt({ type: 'page', page: 'Dashboard', label: 'Dashboard' })}
              onSetPrivacyPassword={saveAttendancePrivacyPassword}
              onMarkUser={handleMarkAttendance}
              onIdAttendance={handleOwnerIdAttendance}
              busy={busy}
            />
          )}

          {isAdmin && page === 'MIS Reports' && (
            <Suspense fallback={<div className="loading-bar"><Loader2 size={16} className="spin" /> Loading MIS Reports…</div>}>
              <MisReportsPage token={token} onNotify={notify} />
            </Suspense>
          )}

          {isAdmin && page === 'Auto Messages' && (
            <Suspense fallback={<div className="loading-bar"><Loader2 size={16} className="spin" /> Loading Auto Messages…</div>}>
              <AutoMessagesPage
                token={token}
                user={user}
                clients={clients}
                whatsappData={whatsappData}
                onConnectWhatsApp={connectWhatsAppSession}
                onDisconnectWhatsApp={disconnectWhatsAppSession}
                onRefresh={() => loadData()}
                onOpenWhatsApp={openWhatsAppFollowUp}
                onSendFollowUp={sendWhatsAppFollowUp}
                onNotify={notify}
                busy={busy}
              />
            </Suspense>
          )}

          {isAdmin && page === 'Notifications' && (
            <NotificationsPage
              user={user}
              notices={allNotices}
              notifications={notifications}
              trainers={trainers}
              onSync={syncNotifications}
              onMarkOne={markOneRead}
              onMarkAll={markAllRead}
              onSendMessage={sendOwnerMessage}
              onOpenWhatsApp={openWhatsAppFollowUp}
              onOpenAutoMessages={() => setPage('Auto Messages')}
              busy={busy}
            />
          )}

          {isAdmin && page === 'My Profile' && (
            <ProfilePage user={user} buildId={getCurrentAppBuildId()} theme={theme} onSelectTheme={handleSelectTheme} onCheckUpdate={() => checkLiveUpdate(true)} onEdit={() => { setSelected(user); setModal('editProfile'); }} />
          )}

          {user.role === 'trainer' && page === 'Dashboard' && (
            <TrainerDashboard
              clients={clients}
              workouts={workouts}
              notices={allNotices}
              onAddWorkout={() => setModal('workoutForm')}
              onEditWorkout={(w) => { setSelected(w); setModal('workoutProgress'); }}
              onAddDiet={(clientObj) => { setSelected(clientObj?._id ? { clientId: clientObj } : null); setModal('dietForm'); }}
              onWhatsAppClient={openWhatsAppFollowUp}
              setPage={setPage}
            />
          )}

          {user.role === 'trainer' && page === 'Clients' && (
            <>
              <div className="toolbar">
                <div className="search-box">
                  <Search size={17} />
                  <input placeholder="Search assigned clients…" value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
              </div>
              <div className="panel">
                <ClientTable
                  clients={filteredClients}
                  trainers={[user]}
                  onView={(c) => { setSelected(c); setModal('viewClient'); }}
                  onEdit={(c) => { setSelected(c); setModal('editProfile'); }}
                  onWhatsApp={openWhatsAppFollowUp}
                />
              </div>
            </>
          )}

          {user.role === 'trainer' && page === 'Diet' && (
            <DietPage
              user={user}
              diets={diets}
              dietLogs={dietLogs}
              onAddDiet={(clientObj) => { setSelected(clientObj?._id ? { clientId: clientObj } : null); setModal('dietForm'); }}
              onEditDiet={(d) => { setSelected(d); setModal('dietForm'); }}
              onDeleteDiet={confirmDeleteDiet}
              busy={busy}
            />
          )}

          {user.role === 'trainer' && page === 'Workouts' && (
            <>
              <div className="toolbar">
                <div className="search-box">
                  <Search size={17} />
                  <input placeholder="Search workouts…" value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
              </div>
              <WorkoutPage
                workouts={workouts.filter((w) => `${w.title} ${w.clientId?.name || ''}`.toLowerCase().includes(query.toLowerCase()))}
                canManage
                onEditProgress={(w) => { setSelected(w); setModal('workoutProgress'); }}
                onDelete={confirmDeleteWorkout}
              />
            </>
          )}

          {user.role === 'trainer' && page === 'Gym Store' && (
            <Suspense fallback={<div className="loading-bar"><Loader2 size={16} className="spin" /> Loading Gym Store…</div>}>
              <GymStorePage token={token} user={user} onNotify={notify} />
            </Suspense>
          )}

          {user.role === 'trainer' && page === 'Notifications' && (
            <NotificationsPage
              user={user}
              notices={allNotices}
              notifications={notifications}
              whatsappData={whatsappData}
              onSync={syncNotifications}
              onMarkOne={markOneRead}
              onMarkAll={markAllRead}
              onOpenWhatsApp={openWhatsAppFollowUp}
              onSyncWhatsApp={syncWhatsApp}
              busy={busy}
            />
          )}

          {user.role === 'trainer' && page === 'My Profile' && (
            <ProfilePage user={user} buildId={getCurrentAppBuildId()} theme={theme} onSelectTheme={handleSelectTheme} onCheckUpdate={() => checkLiveUpdate(true)} onEdit={() => { setSelected(user); setModal('editProfile'); }} />
          )}

          {user.role === 'client' && page === 'Dashboard' && (
            <ClientDashboard
              user={user}
              gymWhatsapp={gymWhatsapp}
              workouts={workouts}
              attendance={attendance}
              notifications={notifications}
              diets={diets}
              onConfirmMeal={confirmMealTaken}
              busy={busy}
              setPage={setPage}
            />
          )}

          {user.role === 'client' && page === 'Diet' && (
            <DietPage
              user={user}
              diets={diets}
              dietLogs={dietLogs}
              onConfirmMeal={confirmMealTaken}
              busy={busy}
            />
          )}

          {user.role === 'client' && page === 'Membership' && <ClientMembership user={user} gymWhatsapp={gymWhatsapp} />}
          {user.role === 'client' && page === 'Trainer' && <MyTrainer user={user} />}
          {user.role === 'client' && page === 'Workouts' && <WorkoutPage workouts={workouts} />}
          {user.role === 'client' && page === 'Gym Store' && (
            <Suspense fallback={<div className="loading-bar"><Loader2 size={16} className="spin" /> Loading Gym Store…</div>}>
              <GymStorePage token={token} user={user} onNotify={notify} />
            </Suspense>
          )}

          {user.role === 'client' && page === 'Notifications' && (
            <NotificationsPage
              user={user}
              notifications={notifications}
              onSync={syncNotifications}
              onMarkOne={markOneRead}
              onMarkAll={markAllRead}
              busy={busy}
            />
          )}

          {user.role === 'client' && page === 'My Profile' && (
            <ProfilePage user={user} buildId={getCurrentAppBuildId()} theme={theme} onSelectTheme={handleSelectTheme} onCheckUpdate={() => checkLiveUpdate(true)} onEdit={() => { setSelected(user); setModal('editProfile'); }} />
          )}

          {user.role === 'client' && page === 'Gym Hub' && (
            <Suspense fallback={<div className="loading-bar"><Loader2 size={16} className="spin" /> Loading Gym Hub…</div>}>
              <PremiumHubPage
                token={token}
                user={user}
                clients={clients}
                onNotify={notify}
                onRefreshData={() => loadData(token)}
              />
            </Suspense>
          )}
        </div>
      </main>

      {!isAttendanceLockedIn && bottomTabs.length > 0 && (
        <nav className="bottom-nav visible-mobile">
          {bottomTabs.map(([targetPage, shortLabel, Icon]) => (
            <button
              key={targetPage}
              className={page === targetPage ? 'active' : ''}
              onClick={() => navigateToPage(targetPage)}
              type="button"
            >
              <Icon size={19} />
              <span>{shortLabel}</span>
              {targetPage === 'Notifications' && unreadCount > 0 && <i className="bottom-badge">{unreadCount}</i>}
            </button>
          ))}
        </nav>
      )}

      {!isAttendanceLockedIn && (
        <>
          {modal === 'clientForm' && (
        <ClientFormModal
          initial={selected}
          trainers={trainers}
          plans={plans}
          onSave={saveClient}
          onClose={() => { setModal(''); setSelected(null); }}
          busy={busy}
        />
      )}

      {modal === 'trainerForm' && (
        <TrainerFormModal
          initial={selected}
          plans={plans}
          onSave={saveTrainer}
          onClose={() => { setModal(''); setSelected(null); }}
          busy={busy}
        />
      )}

      {modal === 'planForm' && (
        <PlanFormModal
          initial={selected}
          onSave={savePlan}
          onClose={() => { setModal(''); setSelected(null); }}
          busy={busy}
        />
      )}

      {modal === 'workoutForm' && (
        <WorkoutFormModal clients={clients} onSave={saveWorkout} onClose={() => setModal('')} busy={busy} />
      )}

      {modal === 'workoutProgress' && selected && (
        <WorkoutProgressModal
          workout={selected}
          onSave={saveWorkoutProgress}
          onClose={() => { setModal(''); setSelected(null); }}
          busy={busy}
        />
      )}

      {modal === 'dietForm' && (
        <DietFormModal
          initial={selected}
          clients={clients}
          onSave={saveDiet}
          onClose={() => { setModal(''); setSelected(null); }}
          busy={busy}
        />
      )}

      {modal === 'editProfile' && selected && (
        <ProfileEditModal
          user={selected}
          selfMode={selected._id === user._id}
          onSave={saveProfile}
          onClose={() => { setModal(''); setSelected(null); }}
          busy={busy}
        />
      )}

      {dueAlertMeal && (
        <DietAlertModal
          meal={dueAlertMeal}
          onConfirm={confirmMealTaken}
          onDismiss={() => setDueAlertMeal(null)}
          busy={busy}
        />
      )}

      {modal === 'viewClient' && selected && (
        <Modal title="Client details" close={() => { setModal(''); setSelected(null); }}>
          <div className="detail-view">
            <div className="detail-person">
              <div className="large-avatar">{initials(selected.name)}</div>
              <div>
                <h3>{selected.name}</h3>
                <p>{selected.email}</p>
                <StatusPill expiryDate={selected.expiryDate} />
              </div>
            </div>
            <div className="detail-grid">
              {[
                ['Member ID (3-digit)', selected.memberId || '—'],
                ['Phone', selected.phone || 'Not set'],
                ['WhatsApp', selected.whatsappNumber || selected.phone || 'Not set'],
                ['WhatsApp alerts', selected.whatsappOptIn === false ? 'Paused' : 'Enabled'],
                ['Age', selected.age ? `${selected.age} years` : 'Not set'],
                ['Weight', selected.weight ? `${selected.weight} kg` : 'Not set'],
                ['Membership plan', selected.plan || 'Not set'],
                ['Trainer', getTrainerName(selected, trainers)],
                ['Start date', fmtDate(selected.startDate)],
                ['Expiry date', fmtDate(selected.expiryDate)],
              ].map(([k, v]) => (
                <div key={k}><small>{k}</small><b>{v}</b></div>
              ))}
            </div>
            {(user?.role === 'owner' || user?.role === 'trainer') && (
              <div className="form-actions" style={{ marginTop: 14 }}>
                <button
                  className="btn-whatsapp"
                  type="button"
                  onClick={() => openWhatsAppFollowUp(selected)}
                >
                  <MessageCircle size={15} /> Send WhatsApp Follow-up
                </button>
              </div>
            )}
          </div>
        </Modal>
      )}

      {modal === 'whatsapp' && waTarget?.client && (
        <WhatsAppFollowUpModal
          client={waTarget.client}
          initialItem={waTarget.item}
          automated={Boolean(whatsappData?.automated)}
          onSend={sendWhatsAppFollowUp}
          onClose={() => { setModal(''); setWaTarget(null); }}
          busy={busy}
        />
      )}

      {modal === 'viewTrainer' && selected && (
        <Modal title="Trainer details" close={() => { setModal(''); setSelected(null); }}>
          <div className="detail-view">
            <div className="detail-person">
              <div className="large-avatar">{initials(selected.name)}</div>
              <div>
                <h3>{selected.name}</h3>
                <p>{selected.specialty || 'Fitness Coach'}</p>
              </div>
            </div>
            <div className="detail-grid">
              {[
                ['Trainer ID (4-digit)', selected.trainerCode || '—'],
                ['Email', selected.email],
                ['Phone', selected.phone || 'Not set'],
                ['Experience', selected.experience || 'Not set'],
                ['Subscription plan', selected.plan || 'No plan'],
                ['Start date', fmtDate(selected.startDate)],
                ['Expiry date', fmtDate(selected.expiryDate)],
                ['Assigned clients', clients.filter((c) => (c.trainerId?._id || c.trainerId) === selected._id).length],
              ].map(([k, v]) => (
                <div key={k}><small>{k}</small><b>{v}</b></div>
              ))}
            </div>
          </div>
        </Modal>
      )}

      {confirmState && (
        <ConfirmModal
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          danger={confirmState.danger}
          onConfirm={confirmState.onConfirm}
          onClose={() => setConfirmState(null)}
          busy={busy}
        />
      )}
        </>
      )}

      {attendanceDetailsPrompt && (
        <Modal
          title="Unlock Others' Attendance Details"
          close={() => {
            setAttendanceDetailsPrompt(null);
            setAttendanceDetailsPassword('');
            setPrivacyError('');
          }}
        >
          <form
            className="form-grid"
            onSubmit={async (e) => {
              e.preventDefault();
              await unlockAttendanceDetailsWithPassword(attendanceDetailsPassword, attendanceDetailsPrompt.role);
            }}
          >
            <p className="confirm-copy field wide" style={{ marginBottom: 4 }}>
              Enter your {publicConfig?.attendancePrivacyCustomPassword ? 'Attendance Privacy Password' : 'Account Password'} to view clients&apos; and trainers&apos; check-in / check-out details.
            </p>
            <label className="field wide">
              <span>Password</span>
              <input
                type="password"
                value={attendanceDetailsPassword}
                onChange={(e) => setAttendanceDetailsPassword(e.target.value)}
                placeholder="Enter password to view details"
                required
                autoFocus
              />
            </label>
            {privacyError && <p className="error-text field wide">{privacyError}</p>}
            <div className="form-actions">
              <button
                className="btn-outline"
                onClick={() => {
                  setAttendanceDetailsPrompt(null);
                  setAttendanceDetailsPassword('');
                  setPrivacyError('');
                }}
                type="button"
              >
                Cancel
              </button>
              <button className="btn-primary" disabled={privacyBusy} type="submit">
                <Lock size={14} /> {privacyBusy ? 'Unlocking…' : 'Unlock Details'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {attendanceExitPrompt && (
        <Modal
          title="Password Required to Leave Attendance"
          close={() => {
            setAttendanceExitPrompt(null);
            setAttendanceExitPassword('');
            setPrivacyError('');
          }}
        >
          <form
            className="form-grid"
            onSubmit={async (e) => {
              e.preventDefault();
              await closeAttendanceWithPassword(attendanceExitPassword, attendanceExitPrompt);
            }}
          >
            <p className="confirm-copy field wide" style={{ marginBottom: 4 }}>
              {attendanceExitPrompt.type === 'logout'
                ? 'Signing out from Attendance is locked for privacy. Enter your password to continue.'
                : `Going outside Attendance to "${attendanceExitPrompt.label || 'another page'}" is locked for privacy. Enter your password to leave.`}
            </p>
            <label className="field wide">
              <span>Password</span>
              <input
                type="password"
                value={attendanceExitPassword}
                onChange={(e) => setAttendanceExitPassword(e.target.value)}
                placeholder="Enter password to leave Attendance"
                required
                autoFocus
              />
            </label>
            {privacyError && <p className="error-text field wide">{privacyError}</p>}
            <div className="form-actions">
              <button
                className="btn-outline"
                onClick={() => {
                  setAttendanceExitPrompt(null);
                  setAttendanceExitPassword('');
                  setPrivacyError('');
                }}
                type="button"
              >
                Stay on Attendance
              </button>
              <button className="btn-primary" disabled={privacyBusy} type="submit">
                <Lock size={14} /> {privacyBusy ? 'Verifying…' : 'Verify & Leave'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {!isAttendanceLockedIn && updateModalEl}
      {!isAttendanceLockedIn && themeModalEl}
      {toast && <div className="toast"><CheckCircle2 size={17} /> {toast}</div>}
    </div>
  );
}
