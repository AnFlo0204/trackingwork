'use client';

import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import {
  BarChart3,
  Bell,
  CheckSquare,
  ClipboardList,
  History,
  Lock,
  LogOut,
  Moon,
  RefreshCw,
  Scale,
  Shield,
  Sun,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { getSupabaseBrowser } from '@/lib/supabaseClient';
import { flushOfflineProofQueue, haptic, listOfflineProofs } from '@/lib/offlineQueue';
import { setInMemorySigningKey, signedFetch } from '@/lib/requestSigner';
import type {
  AssignedChoreItem,
  BootstrapPayload,
  ChoreLogItem,
  ProfilePublic,
} from '@/lib/types';
import { DualHubLauncher } from './DualHubLauncher';
import { MemberAvatar } from './MemberAvatar';
import { LoginScreen } from './LoginScreen';
import { InstallBanner } from './InstallBanner';
import { ChoreBoard } from './ChoreBoard';
import { ActivityHistory } from './ActivityHistory';
import { AuditLogView } from './AuditLogView';
import { AnalyticsView } from './AnalyticsView';
import { AdminPanel } from './AdminPanel';
import { AssignTasksPanel } from './AssignTasksPanel';
import { CameraCaptureSheet, type CaptureTarget } from './CameraCaptureSheet';
import { PhotoViewerModal } from './PhotoViewerModal';
import { WeeklyWalletDrawer } from './WeeklyWalletDrawer';
import { NotificationDrawer } from './NotificationDrawer';
import { ShiftSwapSheet } from './ShiftSwapSheet';
import { AwardBonusModal, type BonusTarget } from './AwardBonusModal';

type TabKey = 'chores' | 'history' | 'audit' | 'stats' | 'assign' | 'admin';

async function bootstrapFetcher(url: string): Promise<BootstrapPayload | null> {
  const res = await fetch(url, { cache: 'no-store' });
  if (res.status === 401) {
    const err = new Error('UNAUTHORIZED') as Error & { status?: number };
    err.status = 401;
    throw err;
  }
  if (!res.ok) {
    throw new Error('Không thể tải dữ liệu');
  }
  const payload = (await res.json()) as BootstrapPayload;
  if (payload?.signingKey) {
    setInMemorySigningKey(payload.signingKey, payload.serverNowMs);
  }
  return payload;
}

export function HouseholdApp({
  initialAuthed,
  initialSkipHub = false,
}: {
  initialAuthed: boolean;
  initialSkipHub?: boolean;
}) {
  const router = useRouter();
  const [darkMode, setDarkMode] = useState(false);
  const [authed, setAuthed] = useState(initialAuthed);
  const [checkingSession, setCheckingSession] = useState(!initialAuthed);
  const [showHubLauncher, setShowHubLauncher] = useState(false);
  const [tab, setTab] = useState<TabKey>('chores');

  const [captureTarget, setCaptureTarget] = useState<CaptureTarget | null>(null);
  const [inspectingLog, setInspectingLog] = useState<ChoreLogItem | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [swapAssignment, setSwapAssignment] = useState<AssignedChoreItem | null>(null);
  const [bonusTarget, setBonusTarget] = useState<BonusTarget | null>(null);

  const [offlineCount, setOfflineCount] = useState(0);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const [liveLockToast, setLiveLockToast] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [pullDist, setPullDist] = useState(0);
  const touchStartY = useRef<number | null>(null);
  const sentLocalPushKeys = useRef<Set<string>>(new Set());
  const prevLockMapRef = useRef<Map<string, string> | null>(null);

  const { data, isLoading, isValidating, mutate } = useSWR<BootstrapPayload | null>(
    authed ? '/api/bootstrap' : null,
    bootstrapFetcher,
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      keepPreviousData: true,
      dedupingInterval: 2000,
      onError: (err) => {
        if ((err as { status?: number })?.status === 401) {
          setAuthed(false);
        }
      },
    },
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => Promise.all(registrations.map((reg) => reg.unregister())))
        .catch(() => undefined);
    }

    if ('caches' in window) {
      window.caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => window.caches.delete(key))))
        .catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem('hct_dark');
    if (saved === '1') setDarkMode(true);

    if (typeof Notification !== 'undefined') {
      setNotifPermission(Notification.permission);
    } else {
      setNotifPermission('unsupported');
    }

    if (!initialAuthed) {
      let active = true;
      fetch('/api/auth/session', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((json) => {
          if (active && json?.authed) {
            setAuthed(true);
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (active) setCheckingSession(false);
        });
      return () => {
        active = false;
      };
    }
    setCheckingSession(false);
  }, [initialAuthed]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('hct_dark', darkMode ? '1' : '0');
  }, [darkMode]);

  const refreshData = useCallback(async () => {
    await mutate();
  }, [mutate]);

  const syncOfflineQueue = useCallback(async () => {
    const queued = await listOfflineProofs();
    setOfflineCount(queued.length);
    if (queued.length > 0 && navigator.onLine) {
      const res = await flushOfflineProofQueue();
      setOfflineCount(res.remaining);
      if (res.synced > 0) {
        setOfflineNotice(`Đã tự động đồng bộ ${res.synced} ảnh từ hàng đợi ngoại tuyến.`);
        setTimeout(() => setOfflineNotice(null), 4000);
        await mutate();
      }
    }
  }, [mutate]);

  useEffect(() => {
    if (authed) {
      void syncOfflineQueue();
    }
  }, [authed, syncOfflineQueue]);

  useEffect(() => {
    if (!authed) return;
    const supabase = getSupabaseBrowser();
    const channel = supabase
      ?.channel('household-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sync_signals' },
        () => {
          void mutate();
        },
      )
      .subscribe();

    function handleVisible() {
      if (document.visibilityState === 'visible') {
        void mutate();
        void syncOfflineQueue();
      }
    }
    function handleOnline() {
      void syncOfflineQueue();
    }

    window.addEventListener('visibilitychange', handleVisible);
    window.addEventListener('focus', handleVisible);
    window.addEventListener('online', handleOnline);

    return () => {
      if (channel && supabase) {
        void supabase.removeChannel(channel);
      }
      window.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('focus', handleVisible);
      window.removeEventListener('online', handleOnline);
    };
  }, [authed, mutate, syncOfflineQueue]);

  useEffect(() => {
    if (!authed || !data) return;

    const currentLocks = new Map<string, string>();
    for (const s of data.activeSessions) {
      if (s.status === 'in_progress') {
        currentLocks.set(s.chore_id, s.id);
      }
    }

    if (!prevLockMapRef.current) {
      prevLockMapRef.current = currentLocks;
      return;
    }

    const prevMap = prevLockMapRef.current;
    for (const s of data.activeSessions) {
      if (s.status !== 'in_progress' || s.profile_id === data.me.id) continue;
      if (prevMap.get(s.chore_id) !== s.id) {
        const choreTitle = data.chores.find((c) => c.id === s.chore_id)?.title || 'việc nhà';
        setLiveLockToast(`🔒 ${s.member_name || 'Thành viên'} đang làm ${choreTitle}`);
        const timer = setTimeout(() => setLiveLockToast(null), 4000);
        prevLockMapRef.current = currentLocks;
        return () => clearTimeout(timer);
      }
    }

    prevLockMapRef.current = currentLocks;
  }, [authed, data]);

  useEffect(() => {
    if (!authed || !data) return;

    async function checkLocalDeadlineReminders() {
      if (!data || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      const nowMs = Date.now();
      const myPending = data.assignedChores.filter(
        (a) =>
          a.is_active &&
          a.effective_assignee_id === data.me.id &&
          a.cycle_status === 'pending' &&
          a.deadline_iso,
      );

      for (const a of myPending) {
        const deadlineMs = Date.parse(a.deadline_iso!);
        const remainMin = Math.ceil((deadlineMs - nowMs) / 60_000);
        if (remainMin > 0 && remainMin <= 30) {
          const bucket = remainMin <= 5 ? '5m' : '30m';
          const key = `${a.id}::${a.current_cycle_key}::${bucket}`;
          if (sentLocalPushKeys.current.has(key)) continue;
          sentLocalPushKeys.current.add(key);

          const title = `Nhắc việc: Còn ${remainMin} phút — ${a.chore_title}`;
          const body =
            a.penalty_amount > 0
              ? `Hoàn thành trước ${a.due_time} để tránh bị trừ ${a.penalty_amount.toLocaleString('vi-VN')}đ.`
              : `Hạn chót ${a.due_time}.`;

          try {
            const reg = navigator.serviceWorker?.getRegistration
              ? await navigator.serviceWorker.getRegistration()
              : undefined;
            if (reg?.showNotification) {
              await reg.showNotification(title, {
                body,
                icon: '/icon-192.png',
                badge: '/icon-192.png',
                tag: key,
              });
            } else {
              new Notification(title, { body, icon: '/icon-192.png', tag: key });
            }
          } catch {
            // ignore OS notification error
          }
        }
      }
    }

    void checkLocalDeadlineReminders();
    const timer = setInterval(() => void checkLocalDeadlineReminders(), 60_000);
    return () => clearInterval(timer);
  }, [authed, data]);

  async function handleRequestNotifPermission() {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    haptic(15);
  }

  async function handleMarkAllRead() {
    if (data) {
      await mutate(
        {
          ...data,
          notifications: data.notifications.map((n) => ({ ...n, is_read: true })),
        },
        false,
      );
    }
    await signedFetch('/api/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    await mutate();
  }

  async function handleLoginSuccess(_user: ProfilePublic) {
    setAuthed(true);
    setTab('chores');
    if (!initialSkipHub) {
      setShowHubLauncher(true);
    }
    await mutate();
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().then(setNotifPermission).catch(() => undefined);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setInMemorySigningKey(null);
    setAuthed(false);
    setShowHubLauncher(false);
    await mutate(null, false);
  }

  async function handleModerateLog(
    log: ChoreLogItem,
    action: 'reject' | 'rework_half_penalty' = 'reject',
  ) {
    const res = await signedFetch('/api/admin/moderate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logId: log.id, action }),
    });
    if (res.ok) {
      await mutate();
    }
  }

  async function handleReactLog(log: ChoreLogItem, reaction: 'ok' | 'sloppy') {
    if (data) {
      const updatedLogs = data.logs.map((l) => {
        if (l.id !== log.id) return l;
        const prev = l.my_reaction;
        let ok = l.ok_count;
        let sloppy = l.sloppy_count;
        if (prev === 'ok') ok = Math.max(0, ok - 1);
        if (prev === 'sloppy') sloppy = Math.max(0, sloppy - 1);
        if (reaction === 'ok') ok += 1;
        if (reaction === 'sloppy') sloppy += 1;
        return {
          ...l,
          my_reaction: reaction,
          ok_count: ok,
          sloppy_count: sloppy,
          quality_status: sloppy > 0 ? ('flagged' as const) : ok > 0 ? ('ok' as const) : l.quality_status,
        };
      });
      await mutate({ ...data, logs: updatedLogs }, false);
    }
    const res = await signedFetch('/api/logs/react', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logId: log.id, reaction }),
    });
    if (res.ok) {
      await mutate();
    }
  }

  function onTouchStart(e: TouchEvent<HTMLDivElement>) {
    if (window.scrollY <= 2 && e.touches.length === 1) {
      touchStartY.current = e.touches[0].clientY;
    } else {
      touchStartY.current = null;
    }
  }

  function onTouchMove(e: TouchEvent<HTMLDivElement>) {
    if (touchStartY.current === null || e.touches.length !== 1) return;
    const delta = e.touches[0].clientY - touchStartY.current;
    if (delta > 0 && window.scrollY <= 2) {
      setPullDist(Math.min(84, Math.round(delta * 0.45)));
    }
  }

  function onTouchEnd() {
    if (pullDist >= 56) {
      haptic(15);
      void mutate();
      void syncOfflineQueue();
    }
    setPullDist(0);
    touchStartY.current = null;
  }

  const showStatsTab = Boolean(
    data &&
      (data.featureFlags.gamification ||
        data.featureFlags.analytics ||
        data.featureFlags.penalty_fund),
  );
  const isAdmin = data?.me.role === 'admin';
  const isDelegatedAssigner = Boolean(data && !isAdmin && data.me.can_assign_tasks);
  const unreadNotifs = (data?.notifications || []).filter((n) => !n.is_read).length;

  useEffect(() => {
    if (tab === 'stats' && !showStatsTab) setTab('chores');
    if (tab === 'admin' && !isAdmin) setTab('chores');
    if (tab === 'assign' && !isDelegatedAssigner) setTab('chores');
  }, [tab, showStatsTab, isAdmin, isDelegatedAssigner]);

  const pageTitle =
    tab === 'chores'
      ? 'Việc nhà'
      : tab === 'history'
        ? 'Lịch sử'
        : tab === 'audit'
          ? 'Minh bạch'
          : tab === 'stats'
            ? 'Thống kê'
            : tab === 'assign'
              ? 'Giao việc'
              : 'Quản trị';

  if (checkingSession) {
    return (
      <div className="min-h-screen w-full bg-[#F8F9FA] dark:bg-[#0F172A] flex flex-col items-center justify-center p-8 space-y-3">
        <div className="w-8 h-8 border-2 border-[#059669] border-t-transparent rounded-full animate-spin" />
        <p className="text-sm text-[#6B7280] dark:text-[#94A3B8]">Đang kiểm tra phiên đăng nhập...</p>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="min-h-screen w-full bg-[#F8F9FA] dark:bg-[#0F172A]">
        <InstallBanner />
        <LoginScreen
          onSuccess={handleLoginSuccess}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
        />
      </div>
    );
  }

  if (isLoading && !data) {
    return (
      <div className="min-h-screen w-full bg-[#F8F9FA] dark:bg-[#0F172A] flex flex-col items-center justify-center p-8 space-y-3">
        <div className="w-8 h-8 border-2 border-[#059669] border-t-transparent rounded-full animate-spin" />
        <p className="text-sm text-[#6B7280] dark:text-[#94A3B8]">Đang tải dữ liệu việc nhà...</p>
      </div>
    );
  }

  if (!data) return null;

  if (showHubLauncher) {
    return (
      <DualHubLauncher
        me={data.me}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        onSelectChores={() => setShowHubLauncher(false)}
        onSelectHealth={() => router.push('/health')}
        onLogout={handleLogout}
      />
    );
  }

  const bonusRewardConfig = data.bonusRewardConfig || { enabled: true, max_delegated_bonus: 100000 };
  const canAwardBonus = (isAdmin || isDelegatedAssigner) && bonusRewardConfig.enabled;
  const maxDelegatedCap = isAdmin ? null : bonusRewardConfig.max_delegated_bonus;

  const navItems = (
    [
      { key: 'chores' as const, label: 'Việc nhà', short: 'Việc', icon: CheckSquare, show: true },
      { key: 'history' as const, label: 'Lịch sử', short: 'Lịch sử', icon: History, show: true },
      { key: 'audit' as const, label: 'Minh bạch', short: 'Minh bạch', icon: Lock, show: true },
      { key: 'stats' as const, label: 'Thống kê', short: 'Thống kê', icon: BarChart3, show: showStatsTab },
      {
        key: 'assign' as const,
        label: 'Giao việc',
        short: 'Giao',
        icon: ClipboardList,
        show: isDelegatedAssigner,
      },
      { key: 'admin' as const, label: 'Quản trị', short: 'Quản trị', icon: Shield, show: isAdmin },
    ]
  ).filter((item) => item.show);

  return (
    <div
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      className="vision-canvas min-h-screen w-full text-slate-900 dark:text-white transition-colors duration-300"
    >
      {/* UNIFIED VISIONOS FLOATING TOP GLASS BAR (MATCHES /health PIXEL-FOR-PIXEL) */}
      <header
        className="glass-bar sticky top-0 z-40"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 10px)' }}
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 pb-3 sm:px-6">
          {/* Left: Luminous Segmented Hub Switcher (Việc nhà | Cân nặng) */}
          <div className="glass-pill inline-flex shrink-0 items-center rounded-full p-1 text-xs font-semibold">
            <span className="btn-luminous rounded-full px-3.5 py-1.5">
              Việc nhà
            </span>
            <button
              type="button"
              onClick={() => {
                haptic(10);
                router.push('/health');
              }}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-emerald-500 font-bold transition hover:bg-emerald-500/10"
            >
              <Scale className="h-3.5 w-3.5" />
              <span>Cân nặng</span>
            </button>
          </div>

          {/* Center (Desktop): Sleek VisionOS Segmented Tab Bar */}
          <nav
            aria-label="Điều hướng chính"
            className="glass-pill hidden md:inline-flex items-center gap-0.5 rounded-full p-1"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setTab(item.key);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-slate-900 text-white shadow-sm dark:bg-white dark:text-slate-950'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: Compact Glass Utility Pills */}
          <div className="flex shrink-0 items-center gap-1.5">
            {isValidating && (
              <RefreshCw className="hidden sm:block h-3.5 w-3.5 animate-spin text-emerald-500 mr-0.5" />
            )}

            <button
              type="button"
              onClick={() => {
                haptic(10);
                setNotifOpen(true);
              }}
              aria-label="Thông báo"
              className="glass-pill relative flex h-9 w-9 items-center justify-center rounded-full transition hover:scale-105 active:scale-95"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifs > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white tabular-nums shadow-sm">
                  {unreadNotifs > 9 ? '9+' : unreadNotifs}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Đổi giao diện sáng tối"
              className="glass-pill flex h-9 w-9 items-center justify-center rounded-full transition hover:scale-105 active:scale-95"
            >
              {darkMode ? (
                <Sun className="h-4 w-4 text-amber-300" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-600" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                haptic(10);
                setWalletOpen(true);
              }}
              aria-label="Ví & Hồ sơ"
              className="glass-pill hidden sm:inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-xs font-semibold transition hover:scale-[1.02] active:scale-95"
            >
              <MemberAvatar
                name={data.me.display_name}
                avatarUrl={data.me.avatar_url}
                size="sm"
              />
              <span className="max-w-[80px] truncate">{data.me.display_name}</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              aria-label="Đăng xuất"
              title="Đăng xuất"
              className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:text-rose-500 active:scale-95 dark:text-slate-300"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area (Spacious Centered VisionOS Spatial Canvas) */}
      <div className="mx-auto flex w-full max-w-5xl flex-col">
        {pullDist > 12 && (
          <div
            style={{ height: `${pullDist}px` }}
            className="md:hidden flex items-center justify-center text-xs font-semibold text-emerald-500 overflow-hidden"
          >
            {pullDist >= 56 ? 'Thả tay để làm mới...' : 'Kéo xuống để làm mới'}
          </div>
        )}

        <InstallBanner />

        {liveLockToast && (
          <div className="mx-4 sm:mx-6 mt-4 glass-pill rounded-2xl px-4 py-2.5 text-xs font-semibold">
            {liveLockToast}
          </div>
        )}

        {(offlineCount > 0 || offlineNotice) && (
          <div className="mx-4 sm:mx-6 mt-4 glass-card border-amber-500/30 px-4 py-3 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-500 font-semibold">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                {offlineNotice || `Đang chờ mạng để đồng bộ ${offlineCount} ảnh xác thực`}
              </span>
            </div>
            {offlineCount > 0 && (
              <button
                type="button"
                onClick={() => void syncOfflineQueue()}
                className="h-8 px-3 rounded-full bg-amber-500 text-white font-semibold shrink-0"
              >
                Đồng bộ
              </button>
            )}
          </div>
        )}

        <main className="flex-1 w-full px-4 sm:px-6 pt-5 sm:pt-7 pb-32 md:pb-12">
            {tab === 'chores' && (
              <ChoreBoard
                me={data.me}
                chores={data.chores}
                activeSessions={data.activeSessions}
                logs={data.logs}
                assignedChores={data.assignedChores}
                shiftSwaps={data.shiftSwaps}
                fundTransactions={data.fundTransactions}
                sharedPartyFund={data.sharedPartyFund}
                featureFlags={data.featureFlags}
                weeklyFundConfig={data.weeklyFundConfig}
                serverNowIso={data.serverNowIso}
                canAwardBonus={canAwardBonus}
                onAwardBonus={(t) => setBonusTarget(t)}
                onStartCapture={(target) => setCaptureTarget(target)}
                onInspectPhoto={(log) => setInspectingLog(log)}
                onOpenWallet={() => setWalletOpen(true)}
                onOpenSwapSheet={(a) => setSwapAssignment(a)}
                onRefresh={refreshData}
              />
            )}

            {tab === 'history' && (
              <ActivityHistory
                logs={data.logs}
                logsNextCursor={data.logsNextCursor}
                auditLogs={data.auditLogs}
                auditNextCursor={data.auditNextCursor}
                chores={data.chores}
                members={data.members}
                subView="feed"
                onChangeSubView={(v) => setTab(v === 'audit' ? 'audit' : 'history')}
                featureFlags={data.featureFlags}
                isAdmin={isAdmin}
                canAwardBonus={canAwardBonus}
                currentUserId={data.me.id}
                onInspectPhoto={(log) => setInspectingLog(log)}
                onModerate={handleModerateLog}
                onReact={handleReactLog}
                onAwardBonus={(t) => setBonusTarget(t)}
              />
            )}

            {tab === 'audit' && (
              <AuditLogView
                initialItems={data.auditLogs}
                initialNextCursor={data.auditNextCursor}
              />
            )}

            {tab === 'stats' && showStatsTab && (
              <AnalyticsView
                chores={data.chores}
                logs={data.logs}
                members={data.members}
                penalties={data.penalties}
                weeklySettlement={data.weeklySettlement}
                sharedPartyFund={data.sharedPartyFund}
                weeklyFundConfig={data.weeklyFundConfig}
                featureFlags={data.featureFlags}
                serverNowIso={data.serverNowIso}
                isAdmin={isAdmin}
                meId={data.me.id}
                onRefresh={refreshData}
              />
            )}

            {tab === 'assign' && isDelegatedAssigner && (
              <div className="max-w-3xl">
                <AssignTasksPanel
                  chores={data.chores}
                  members={data.members}
                  assignedChores={data.assignedChores}
                  currentVnDate={data.currentVnDate}
                  canAwardBonus={canAwardBonus}
                  currentUserId={data.me.id}
                  onAwardBonus={(t) => setBonusTarget(t)}
                  onRefresh={refreshData}
                />
              </div>
            )}

            {tab === 'admin' && isAdmin && (
              <AdminPanel
                chores={data.chores}
                activeSessions={data.activeSessions}
                logs={data.logs}
                members={data.members}
                assignedChores={data.assignedChores}
                fundTransactions={data.fundTransactions}
                weeklySettlement={data.weeklySettlement}
                sharedPartyFund={data.sharedPartyFund}
                featureFlags={data.featureFlags}
                weeklyFundConfig={data.weeklyFundConfig}
                bonusRewardConfig={bonusRewardConfig}
                retentionDays={data.retentionDays}
                lastCleanupAt={data.lastCleanupAt}
                currentVnDate={data.currentVnDate}
                currentUserId={data.me.id}
                onRefresh={refreshData}
                onModerate={handleModerateLog}
                onInspectPhoto={(log) => setInspectingLog(log)}
                onAwardBonus={(t) => setBonusTarget(t)}
              />
            )}
        </main>
      </div>

      {/* Mobile Floating VisionOS Glass Capsule Dock (< 768px) */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[calc(0.85rem+env(safe-area-inset-bottom))] md:hidden">
        <nav
          aria-label="Điều hướng di động"
          className="glass-dock pointer-events-auto flex w-full max-w-md items-center justify-around gap-1 rounded-full p-1.5"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  haptic(10);
                  setTab(item.key);
                }}
                className={`flex-1 flex flex-col items-center justify-center gap-0.5 rounded-full py-2 text-[10px] font-semibold transition active:scale-95 ${
                  active
                    ? 'btn-luminous'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-4 w-4" strokeWidth={active ? 2.3 : 1.8} />
                <span className="truncate">{item.short}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Modals & Drawers */}
      <CameraCaptureSheet
        target={captureTarget}
        userId={data.me.id}
        memberName={data.me.display_name}
        onClose={() => setCaptureTarget(null)}
        onCompleted={async (offlineSaved) => {
          if (offlineSaved) {
            const q = await listOfflineProofs();
            setOfflineCount(q.length);
            setOfflineNotice('Mất mạng — Ảnh đã lưu tạm và sẽ tự động tải lên khi có kết nối!');
            setTimeout(() => setOfflineNotice(null), 5000);
          } else {
            await mutate();
          }
        }}
      />

      <WeeklyWalletDrawer
        open={walletOpen}
        me={data.me}
        transactions={data.fundTransactions}
        onClose={() => setWalletOpen(false)}
      />

      <NotificationDrawer
        open={notifOpen}
        notifications={data.notifications}
        notifPermission={notifPermission}
        onRequestPermission={handleRequestNotifPermission}
        onMarkAllRead={handleMarkAllRead}
        onClose={() => setNotifOpen(false)}
      />

      <ShiftSwapSheet
        assignment={swapAssignment}
        members={data.members}
        me={data.me}
        onClose={() => setSwapAssignment(null)}
        onCreated={refreshData}
      />

      <PhotoViewerModal
        log={inspectingLog}
        allLogs={data.logs}
        onSelectLog={(nextLog) => setInspectingLog(nextLog)}
        isAdmin={isAdmin}
        canAwardBonus={canAwardBonus}
        currentUserId={data.me.id}
        onClose={() => setInspectingLog(null)}
        onModerate={handleModerateLog}
        onReact={handleReactLog}
        onAwardBonus={(t) => setBonusTarget(t)}
      />

      <AwardBonusModal
        target={bonusTarget}
        maxDelegatedCap={maxDelegatedCap}
        onClose={() => setBonusTarget(null)}
        onSuccess={refreshData}
      />
    </div>
  );
}
