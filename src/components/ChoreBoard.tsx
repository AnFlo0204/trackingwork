'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Columns2,
  Eye,
  Gift,
  HandHelping,
  Lock,
  MoreHorizontal,
  PartyPopper,
  Play,
  Search,
  Sparkles,
  Timer,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AssignedChoreItem,
  Chore,
  ChoreLogItem,
  ChoreSessionItem,
  FeatureFlags,
  FundTransactionItem,
  ProfilePublic,
  SharedPartyFund,
  ShiftSwapItem,
  WeeklyFundConfig,
} from '@/lib/types';
import { formatIsoToVn, getVnPeriodBounds } from '@/lib/time';
import { haptic } from '@/lib/offlineQueue';
import { signedFetch } from '@/lib/requestSigner';
import { ChoreIcon } from './ChoreIcon';
import { MemberAvatar } from './MemberAvatar';
import { ProtectedImage } from './ProtectedImage';
import type { CaptureTarget } from './CameraCaptureSheet';
import type { BonusTarget } from './AwardBonusModal';

interface ChoreBoardProps {
  me: ProfilePublic;
  chores: Chore[];
  activeSessions: ChoreSessionItem[];
  logs: ChoreLogItem[];
  assignedChores: AssignedChoreItem[];
  shiftSwaps: ShiftSwapItem[];
  fundTransactions: FundTransactionItem[];
  sharedPartyFund: SharedPartyFund;
  featureFlags: FeatureFlags;
  weeklyFundConfig: WeeklyFundConfig;
  serverNowIso: string;
  canAwardBonus?: boolean;
  onAwardBonus?: (target: BonusTarget) => void;
  onStartCapture: (target: CaptureTarget) => void;
  onInspectPhoto: (log: ChoreLogItem) => void;
  onOpenWallet: () => void;
  onOpenSwapSheet: (assignment: AssignedChoreItem) => void;
  onRefresh: () => Promise<void>;
}

type FilterKey = 'all' | 'pending' | 'daily' | 'weekly';

type DetailTarget =
  | { kind: 'chore'; chore: Chore; latest?: ChoreLogItem }
  | { kind: 'assigned'; assignment: AssignedChoreItem; chore?: Chore; latest?: ChoreLogItem };

const DAY_LABELS: Record<number, string> = {
  1: 'T2',
  2: 'T3',
  3: 'T4',
  4: 'T5',
  5: 'T6',
  6: 'T7',
  0: 'CN',
};

function describeAssignmentSchedule(a: AssignedChoreItem): string {
  if (a.schedule_type === 'daily') return `Hôm nay • ${a.due_time}`;
  if (a.schedule_type === 'once') {
    const d = a.due_date ? a.due_date.split('-').reverse().join('/') : '';
    return `${d} • ${a.due_time}`;
  }
  const days = a.days_of_week.map((d) => DAY_LABELS[d]).filter(Boolean).join(', ');
  return `${days} • ${a.due_time}`;
}

function compactTimeOnly(iso: string): string {
  const full = formatIsoToVn(iso);
  const parts = full.split(' ');
  return parts.length >= 2 ? parts[1].slice(0, 5) : full;
}

function formatK(v: number): string {
  if (v >= 1000 && v % 1000 === 0) return `${v / 1000}k`;
  return `${v.toLocaleString('vi-VN')}đ`;
}

export function ChoreBoard({
  me,
  chores,
  activeSessions,
  logs,
  assignedChores,
  shiftSwaps,
  fundTransactions,
  sharedPartyFund,
  featureFlags,
  weeklyFundConfig,
  serverNowIso,
  canAwardBonus = false,
  onAwardBonus,
  onStartCapture,
  onInspectPhoto,
  onOpenWallet,
  onOpenSwapSheet,
  onRefresh,
}: ChoreBoardProps) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [query, setQuery] = useState('');
  const [tickMs, setTickMs] = useState(() => Date.parse(serverNowIso) || Date.now());
  const [busySwapId, setBusySwapId] = useState<string | null>(null);
  const [busyLockId, setBusyLockId] = useState<string | null>(null);
  const [lockToast, setLockToast] = useState<string | null>(null);
  const [detailTarget, setDetailTarget] = useState<DetailTarget | null>(null);

  useEffect(() => {
    const baseServer = Date.parse(serverNowIso);
    const baseLocal = Date.now();
    setTickMs(Number.isNaN(baseServer) ? baseLocal : baseServer);

    const timer = setInterval(() => {
      const elapsed = Date.now() - baseLocal;
      setTickMs((Number.isNaN(baseServer) ? baseLocal : baseServer) + elapsed);
    }, 1000);
    return () => clearInterval(timer);
  }, [serverNowIso]);

  const activeChores = useMemo(() => chores.filter((c) => c.is_active), [chores]);
  const choreById = useMemo(() => new Map(chores.map((c) => [c.id, c])), [chores]);

  const myAssignments = useMemo(
    () =>
      assignedChores.filter(
        (a) =>
          a.is_active &&
          (a.effective_assignee_id === me.id ||
            (a.assignee_id === me.id && a.active_swap?.status === 'open')),
      ),
    [assignedChores, me.id],
  );

  const openSwapsForMe = useMemo(
    () =>
      shiftSwaps.filter(
        (sw) =>
          sw.status === 'open' &&
          sw.requester_id !== me.id &&
          (sw.target_id === null || sw.target_id === me.id),
      ),
    [shiftSwaps, me.id],
  );

  const latestLogByChore = useMemo(() => {
    const map = new Map<string, ChoreLogItem>();
    for (const log of logs) {
      if (!map.has(log.chore_id)) {
        map.set(log.chore_id, log);
      }
    }
    return map;
  }, [logs]);

  const { startOfDayUtcMs, startOfWeekUtcMs } = useMemo(
    () => getVnPeriodBounds(tickMs),
    [tickMs],
  );

  function isCompletedInCurrentPeriod(chore: Chore, latest?: ChoreLogItem): boolean {
    if (!latest || !featureFlags.recurring_tasks) return false;
    const logMs = Date.parse(latest.server_timestamp);
    if (chore.frequency === 'daily') return logMs >= startOfDayUtcMs;
    if (chore.frequency === 'weekly') return logMs >= startOfWeekUtcMs;
    return false;
  }

  const recurringSummary = useMemo(() => {
    const recurring = activeChores.filter((c) => c.frequency === 'daily' || c.frequency === 'weekly');
    const done = recurring.filter((c) => isCompletedInCurrentPeriod(c, latestLogByChore.get(c.id)));
    return { total: recurring.length, done: done.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChores, latestLogByChore, startOfDayUtcMs, startOfWeekUtcMs, featureFlags.recurring_tasks]);

  const activeSessionChoreIds = useMemo(
    () => new Set(activeSessions.map((s) => s.chore_id)),
    [activeSessions],
  );

  const filteredChores = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = activeChores.filter((c) => {
      if (q && !c.title.toLowerCase().includes(q)) return false;
      if (!featureFlags.recurring_tasks) return true;
      if (filter === 'daily') return c.frequency === 'daily';
      if (filter === 'weekly') return c.frequency === 'weekly';
      if (filter === 'pending') return !isCompletedInCurrentPeriod(c, latestLogByChore.get(c.id));
      return true;
    });
    return [...list].sort((a, b) => {
      const aActive = activeSessionChoreIds.has(a.id) ? 0 : 1;
      const bActive = activeSessionChoreIds.has(b.id) ? 0 : 1;
      return aActive - bActive;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeChores,
    activeSessionChoreIds,
    filter,
    query,
    featureFlags.recurring_tasks,
    latestLogByChore,
    startOfDayUtcMs,
    startOfWeekUtcMs,
  ]);

  const myBonusTotal = useMemo(
    () =>
      fundTransactions
        .filter(
          (tx) =>
            tx.profile_id === me.id &&
            (tx.tx_type === 'BONUS_REWARD' ||
              tx.tx_type === 'bonus_reward' ||
              tx.category === 'bonus_reward'),
        )
        .reduce((acc, tx) => acc + Math.max(0, tx.amount), 0),
    [fundTransactions, me.id],
  );

  async function respondSwap(swapId: string, action: 'accept' | 'cancel') {
    setBusySwapId(swapId);
    haptic(15);
    try {
      await signedFetch('/api/swaps', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ swapId, action }),
      });
      await onRefresh();
    } finally {
      setBusySwapId(null);
    }
  }

  async function startLockOnly(chore: Chore, assignedChore?: AssignedChoreItem | null) {
    setBusyLockId(chore.id);
    haptic(15);
    try {
      const res = await signedFetch('/api/chores/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          choreId: chore.id,
          assignedChoreId: assignedChore?.id || null,
          cycleKey: assignedChore?.current_cycle_key || null,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setLockToast(d?.error || 'Công việc đang có người khác làm.');
        setTimeout(() => setLockToast(null), 3500);
      }
      await onRefresh();
    } finally {
      setBusyLockId(null);
    }
  }

  async function cancelSession(sessionId: string) {
    setBusyLockId(sessionId);
    haptic(15);
    try {
      await signedFetch(`/api/chores/start?sessionId=${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      });
      await onRefresh();
    } finally {
      setBusyLockId(null);
    }
  }

  function findActiveSession(choreId: string, assignedChoreId: string | null) {
    const valid = activeSessions.filter(
      (s) => s.status === 'in_progress' && (!s.expires_at || Date.parse(s.expires_at) > tickMs),
    );
    return (
      valid.find(
        (s) =>
          s.chore_id === choreId &&
          (assignedChoreId ? s.assigned_chore_id === assignedChoreId : !s.assigned_chore_id),
      ) ||
      valid.find((s) => s.chore_id === choreId) ||
      null
    );
  }

  function formatCountdown(ms: number): string {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  const pendingPersonalCount = myAssignments.filter((a) => a.cycle_status === 'pending').length;
  const hasActivePersonal =
    pendingPersonalCount > 0 || myAssignments.some((a) => a.cycle_status === 'missed');
  const visibleAssignments = myAssignments.filter(
    (a) => a.cycle_status === 'pending' || a.cycle_status === 'missed',
  );

  const progressPct =
    recurringSummary.total > 0
      ? Math.round((recurringSummary.done / recurringSummary.total) * 100)
      : 0;
  const heroRingR = 54;
  const heroRingCirc = 2 * Math.PI * heroRingR;
  const heroRingFilled = heroRingCirc * Math.max(0.02, progressPct / 100);
  const remainingChoresCount = Math.max(0, recurringSummary.total - recurringSummary.done);
  const inProgressCount = activeSessions.length;

  return (
    <div className="space-y-6">
      {/* TIER 1 — FLAGSHIP VISIONOS HERO BENTO ROW */}
      <section className="grid grid-cols-1 gap-5 md:grid-cols-12">
        {/* LEFT HERO: LUMINOUS PROGRESS RING & LIVE HOUSEHOLD TELEMETRY */}
        <div className="glass-card flex flex-col justify-between p-6 sm:p-7 md:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                Bảng việc hôm nay
              </span>
              <h2 className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">
                Xin chào, {me.display_name}
              </h2>
            </div>
            {pendingPersonalCount > 0 && (
              <span className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-amber-500 tabular-nums">
                <span className="h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_8px_#FBBF24]" />
                {pendingPersonalCount} việc riêng
              </span>
            )}
          </div>

          <div className="my-5 flex flex-col items-center gap-6 sm:flex-row">
            {/* Luminous Apple Watch Progress Ring */}
            <div className="relative flex h-[136px] w-[136px] shrink-0 items-center justify-center">
              <svg viewBox="0 0 136 136" className="h-full w-full -rotate-90 overflow-visible">
                <defs>
                  <linearGradient id="choreHeroGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#34D399" />
                    <stop offset="100%" stopColor="#06B6D4" />
                  </linearGradient>
                  <filter id="choreHeroGlow" x="-25%" y="-25%" width="150%" height="150%">
                    <feGaussianBlur stdDeviation="3.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>
                <circle
                  cx="68"
                  cy="68"
                  r={heroRingR}
                  fill="none"
                  stroke="currentColor"
                  className="text-slate-900/10 dark:text-white/10"
                  strokeWidth="10"
                />
                <circle
                  cx="68"
                  cy="68"
                  r={heroRingR}
                  fill="none"
                  stroke="url(#choreHeroGrad)"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={`${heroRingFilled} ${heroRingCirc}`}
                  filter="url(#choreHeroGlow)"
                  className="transition-all duration-700 ease-out"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-extrabold leading-none tracking-[-0.04em] tabular-nums">
                  {progressPct}%
                </span>
                <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Hoàn thành
                </span>
              </div>
            </div>

            {/* 3 Clean Glass Telemetry Tiles */}
            <div className="grid w-full flex-1 grid-cols-3 gap-2.5">
              <div className="glass-card-inner p-3.5 text-center">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Đã xong
                </div>
                <div className="mt-1.5 text-2xl font-extrabold text-emerald-500 tabular-nums">
                  {recurringSummary.done}
                </div>
              </div>
              <div className="glass-card-inner p-3.5 text-center">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Còn lại
                </div>
                <div className="mt-1.5 text-2xl font-extrabold tabular-nums">
                  {remainingChoresCount}
                </div>
              </div>
              <div className="glass-card-inner p-3.5 text-center">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Đang làm
                </div>
                <div className="mt-1.5 text-2xl font-extrabold text-amber-500 tabular-nums">
                  {inProgressCount}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT HERO: EXPRESSIVE WALLET & SHARED FUND GLASS CARD */}
        <div className="glass-card flex flex-col justify-between p-6 sm:p-7 md:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
              {weeklyFundConfig.enabled ? 'Ví quỹ tuần của bạn' : 'Quỹ chung cả nhà'}
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400/20 to-cyan-400/20 text-emerald-500">
              <Wallet className="h-4 w-4" />
            </div>
          </div>

          <div className="my-4">
            {weeklyFundConfig.enabled ? (
              <>
                <div className="text-[40px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">
                  {me.current_balance.toLocaleString('vi-VN')}
                  <span className="ml-1 text-lg font-semibold text-slate-400">đ</span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {myBonusTotal > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-500 tabular-nums">
                      <Sparkles className="h-3 w-3" />+{myBonusTotal.toLocaleString('vi-VN')}đ thưởng
                    </span>
                  )}
                  {sharedPartyFund.show_banner && (
                    <span className="glass-pill inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-amber-500 tabular-nums">
                      <PartyPopper className="h-3 w-3" />
                      Quỹ chung {sharedPartyFund.balance.toLocaleString('vi-VN')}đ
                    </span>
                  )}
                </div>
              </>
            ) : (
              <div className="text-[40px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">
                {sharedPartyFund.balance.toLocaleString('vi-VN')}
                <span className="ml-1 text-lg font-semibold text-slate-400">đ</span>
              </div>
            )}
          </div>

          {weeklyFundConfig.enabled && (
            <button
              type="button"
              onClick={() => {
                haptic(10);
                onOpenWallet();
              }}
              className="glass-pill inline-flex w-full items-center justify-between rounded-2xl px-4 py-2.5 text-xs font-semibold transition hover:scale-[1.01] active:scale-[0.98]"
            >
              <span>Xem chi tiết ví &amp; lịch sử quỹ</span>
              <ChevronRight className="h-4 w-4 text-emerald-500" />
            </button>
          )}
        </div>
      </section>

      {/* Open Shift Swaps & Bounty Requests */}
      {openSwapsForMe.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#D97706] px-0.5 flex items-center gap-1.5">
            <HandHelping className="w-3.5 h-3.5" />
            Đổi ca ({openSwapsForMe.length})
          </h2>
          <div className="bg-[#FFFBEB] dark:bg-[#451A03]/40 border border-[#FDE68A] dark:border-[#92400E] rounded-2xl divide-y divide-[#FDE68A]/70 dark:divide-[#92400E]/60 overflow-hidden">
            {openSwapsForMe.map((sw) => (
              <div key={sw.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#111827] dark:text-[#F8FAFC] truncate">
                    {sw.chore_title}{' '}
                    <span className="text-xs font-normal text-[#B45309] dark:text-[#FCD34D]">
                      • {sw.requester_name}
                    </span>
                  </p>
                  <p className="text-xs text-[#6B7280] dark:text-[#CBD5E1] tabular-nums">
                    Hạn {sw.due_time}
                    {sw.bounty_amount > 0 && (
                      <span className="font-semibold text-[#059669] dark:text-[#34D399]">
                        {' '}
                        • +{sw.bounty_amount.toLocaleString('vi-VN')}đ
                      </span>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={busySwapId === sw.id}
                  onClick={() => respondSwap(sw.id, 'accept')}
                  className="h-9 px-3.5 rounded-xl bg-[#059669] text-white text-xs font-semibold shrink-0"
                >
                  {busySwapId === sw.id ? '...' : 'Nhận ca'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {lockToast && (
        <div className="rounded-xl bg-[#FFFBEB] dark:bg-[#451A03] border border-[#FDE68A] dark:border-[#92400E] px-3.5 py-2 text-xs font-semibold text-[#B45309] dark:text-[#FCD34D]">
          {lockToast}
        </div>
      )}

      {/* Section 1: My Assigned Chores (Completely hidden when 0 pending/missed tasks) */}
      {hasActivePersonal && visibleAssignments.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#111827] dark:text-[#F8FAFC]">
              Việc riêng ({visibleAssignments.length})
            </h2>
          </div>

          <div className="glass-card divide-y divide-slate-900/[0.06] dark:divide-white/[0.08] overflow-hidden">
            {visibleAssignments.map((a) => {
              const linkedChore = choreById.get(a.chore_id);
              const isMissed = a.cycle_status === 'missed';
              const isPending = a.cycle_status === 'pending';
              const isSwappedToMe =
                a.active_swap?.status === 'accepted' && a.active_swap.accepted_by === me.id;
              const isOpenSwapByMe =
                a.active_swap?.status === 'open' && a.active_swap.requester_id === me.id;

              const session = linkedChore ? findActiveSession(linkedChore.id, a.id) : null;
              const unlockRemainMs = session ? Math.max(0, Date.parse(session.unlock_at) - tickMs) : 0;
              const lockedByOther = Boolean(session && session.profile_id !== me.id);
              const lockedByMe = Boolean(session && session.profile_id === me.id);
              const canReleaseLock = Boolean(session && (lockedByMe || me.role === 'admin'));

              return (
                <div
                  key={a.id}
                  className="px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                >
                  <div className="flex items-start sm:items-center justify-between gap-2.5 sm:flex-1 sm:min-w-0">
                    <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 ${
                          isMissed
                            ? 'bg-[#FEF2F2] dark:bg-[#450A0A] text-[#DC2626]'
                            : 'bg-[#FFFBEB] dark:bg-[#451A03] text-[#D97706]'
                        }`}
                      >
                        <ChoreIcon icon={a.chore_icon} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="text-sm font-semibold text-[#111827] dark:text-[#F8FAFC] leading-snug">
                            {a.chore_title}
                          </h3>
                          {isMissed && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#DC2626] whitespace-nowrap">
                              <AlertCircle className="w-3 h-3" />
                              Quá hạn
                            </span>
                          )}
                          {isSwappedToMe && (
                            <span className="px-1.5 py-0.5 rounded bg-[#ECFDF5] dark:bg-[#064E3B] text-[#059669] text-[10px] font-bold whitespace-nowrap">
                              Làm hộ
                            </span>
                          )}
                          {isOpenSwapByMe && a.active_swap && (
                            <button
                              type="button"
                              onClick={() => respondSwap(a.active_swap!.id, 'cancel')}
                              className="px-1.5 py-0.5 rounded bg-[#FFFBEB] dark:bg-[#451A03] text-[#B45309] text-[10px] font-semibold whitespace-nowrap"
                            >
                              Hủy đổi ca
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-[#6B7280] dark:text-[#94A3B8] flex items-center gap-1 tabular-nums mt-0.5">
                          <CalendarClock className="w-3 h-3 shrink-0" />
                          <span className="truncate">{describeAssignmentSchedule(a)}</span>
                          {a.bonus_amount > 0 && (
                            <span className="text-[#059669] font-semibold whitespace-nowrap">
                              • +{formatK(a.bonus_amount)}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        haptic(10);
                        setDetailTarget({ kind: 'assigned', assignment: a, chore: linkedChore });
                      }}
                      aria-label={`Tùy chọn ${a.chore_title}`}
                      className="sm:hidden w-8 h-8 rounded-lg hover:bg-[#F3F4F6] dark:hover:bg-[#0F172A] flex items-center justify-center text-[#6B7280] dark:text-[#94A3B8] shrink-0"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 w-full sm:w-auto sm:shrink-0">
                    {isMissed ? (
                      <span className="w-full sm:w-auto text-center px-2.5 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-[#FEF2F2] dark:bg-[#450A0A] text-xs sm:text-[11px] font-semibold text-[#DC2626]">
                        Trừ quỹ
                      </span>
                    ) : isPending && linkedChore ? (
                      lockedByOther && session ? (
                        <div className={`w-full sm:w-auto ${canReleaseLock ? 'grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-1' : 'flex'}`}>
                          <span className="h-10 sm:h-9 px-3 rounded-xl bg-[#F3F4F6] dark:bg-[#0F172A] text-[#6B7280] dark:text-[#94A3B8] text-xs font-semibold inline-flex items-center justify-center gap-1.5 w-full sm:w-auto">
                            <Lock className="w-3 h-3 shrink-0" />
                            <MemberAvatar
                              name={session.member_name || ''}
                              avatarUrl={session.member_avatar_url}
                              size="xs"
                            />
                            <span className="truncate">{session.member_name} đang làm</span>
                          </span>
                          {canReleaseLock && (
                            <button
                              type="button"
                              disabled={busyLockId === session.id}
                              onClick={() => cancelSession(session.id)}
                              className="h-10 sm:h-9 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] text-xs font-semibold text-[#DC2626] w-full sm:w-auto"
                            >
                              Hủy
                            </button>
                          )}
                        </div>
                      ) : linkedChore.require_before_after ? (
                        !session ? (
                          <button
                            type="button"
                            onClick={() =>
                              onStartCapture({ chore: linkedChore, assignedChore: a, phase: 'before' })
                            }
                            className="w-full sm:w-auto h-10 sm:h-9 px-3.5 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Bắt đầu
                          </button>
                        ) : unlockRemainMs > 0 ? (
                          <div className={`w-full sm:w-auto ${canReleaseLock ? 'grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-1' : 'flex'}`}>
                            <span className="h-10 sm:h-9 px-3 rounded-xl bg-[#FEF3C7] dark:bg-[#451A03] text-[#B45309] dark:text-[#FCD34D] text-xs font-bold inline-flex items-center justify-center gap-1 tabular-nums w-full sm:w-auto">
                              <Timer className="w-3.5 h-3.5" />
                              {formatCountdown(unlockRemainMs)}
                            </span>
                            {canReleaseLock && (
                              <button
                                type="button"
                                disabled={busyLockId === session.id}
                                onClick={() => cancelSession(session.id)}
                                className="h-10 sm:h-9 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] text-xs font-semibold text-[#DC2626] w-full sm:w-auto"
                              >
                                Hủy
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className={`w-full sm:w-auto ${canReleaseLock ? 'grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-1' : 'flex'}`}>
                            <button
                              type="button"
                              onClick={() =>
                                onStartCapture({
                                  chore: linkedChore,
                                  assignedChore: a,
                                  phase: 'after',
                                  sessionId: session.id,
                                })
                              }
                              className="h-10 sm:h-9 px-3.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 w-full sm:w-auto"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              Chụp xong
                            </button>
                            {canReleaseLock && (
                              <button
                                type="button"
                                disabled={busyLockId === session.id}
                                onClick={() => cancelSession(session.id)}
                                className="h-10 sm:h-9 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] text-xs font-semibold text-[#DC2626] w-full sm:w-auto"
                              >
                                Hủy
                              </button>
                            )}
                          </div>
                        )
                      ) : lockedByMe && session ? (
                        <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:items-center sm:gap-1 sm:w-auto">
                          <button
                            type="button"
                            onClick={() =>
                              onStartCapture({
                                chore: linkedChore,
                                assignedChore: a,
                                phase: 'single',
                                sessionId: session.id,
                              })
                            }
                            className="h-10 sm:h-9 px-3.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 w-full sm:w-auto"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            Chụp xong
                          </button>
                          <button
                            type="button"
                            disabled={busyLockId === session.id}
                            onClick={() => cancelSession(session.id)}
                            className="h-10 sm:h-9 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] text-xs font-semibold text-[#DC2626] w-full sm:w-auto"
                          >
                            Hủy
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:items-center sm:gap-1 sm:w-auto">
                          <button
                            type="button"
                            disabled={busyLockId === linkedChore.id}
                            onClick={() => void startLockOnly(linkedChore, a)}
                            className="h-10 sm:h-9 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] text-[#374151] dark:text-[#CBD5E1] text-xs font-semibold inline-flex items-center justify-center gap-1 w-full sm:w-auto"
                          >
                            <Play className="w-3 h-3" />
                            Bắt đầu
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onStartCapture({ chore: linkedChore, assignedChore: a, phase: 'single' })
                            }
                            className="h-10 sm:h-9 px-3.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 w-full sm:w-auto"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            Chụp xong
                          </button>
                        </div>
                      )
                    ) : null}

                    <button
                      type="button"
                      onClick={() => {
                        haptic(10);
                        setDetailTarget({ kind: 'assigned', assignment: a, chore: linkedChore });
                      }}
                      aria-label={`Tùy chọn ${a.chore_title}`}
                      className="hidden sm:flex w-8 h-8 rounded-lg hover:bg-[#F3F4F6] dark:hover:bg-[#0F172A] items-center justify-center text-[#6B7280] dark:text-[#94A3B8] shrink-0"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TIER 2 & 3 — GENERAL CHORES: VISIONOS FILTER PILLS + SPATIAL 2-COL GLASS GRID */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-0.5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold tracking-tight">
              Việc chung
            </h2>
            <span className="glass-pill rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-slate-500 dark:text-slate-300">
              {filteredChores.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeChores.length >= 6 && (
              <div className="relative flex-1 sm:flex-initial min-w-[160px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm nhanh..."
                  className="glass-pill w-full sm:w-44 h-9 pl-9 pr-3.5 rounded-full text-xs outline-none focus:border-emerald-400"
                />
              </div>
            )}

            {featureFlags.recurring_tasks && (
              <div className="glass-pill inline-flex items-center gap-0.5 rounded-full p-1 overflow-x-auto no-scrollbar">
                {(
                  [
                    { key: 'all', label: 'Tất cả' },
                    { key: 'pending', label: 'Chưa xong' },
                    { key: 'daily', label: 'Ngày' },
                    { key: 'weekly', label: 'Tuần' },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setFilter(chip.key)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition ${
                      filter === chip.key
                        ? 'btn-luminous'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {filteredChores.length === 0 ? (
          <div className="glass-card p-10 text-center">
            <Sparkles className="w-6 h-6 text-emerald-500 mx-auto mb-2" />
            <p className="text-sm font-bold">
              {query.trim() ? 'Không tìm thấy việc phù hợp' : 'Tuyệt vời — Đã hoàn thành hết!'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {filteredChores.map((chore) => {
              const latest = latestLogByChore.get(chore.id);
              const cooldownMs = Math.max(0, chore.cooldown_minutes) * 60_000;
              const lastMs = latest ? Date.parse(latest.server_timestamp) : 0;
              const remainMs = latest && cooldownMs > 0 ? Math.max(0, lastMs + cooldownMs - tickMs) : 0;
              const onCooldown = remainMs > 0;
              const doneThisPeriod = isCompletedInCurrentPeriod(chore, latest);

              const session = findActiveSession(chore.id, null);
              const unlockRemainMs = session ? Math.max(0, Date.parse(session.unlock_at) - tickMs) : 0;
              const lockedByOther = Boolean(session && session.profile_id !== me.id);
              const lockedByMe = Boolean(session && session.profile_id === me.id);
              const canReleaseLock = Boolean(session && (lockedByMe || me.role === 'admin'));

              return (
                <div
                  key={chore.id}
                  className="glass-card group flex flex-col justify-between gap-4 p-5 hover:-translate-y-0.5"
                >
                  {/* Top Row: Luminous Squircle Icon + Full Title + Badges + Photo/Menu */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition ${
                          doneThisPeriod
                            ? 'bg-gradient-to-br from-emerald-400/25 to-cyan-400/25 text-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.25)]'
                            : session
                              ? 'bg-amber-500/20 text-amber-500 shadow-[0_0_18px_rgba(245,158,11,0.25)]'
                              : 'glass-card-inner text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <ChoreIcon icon={chore.icon} className="w-5 h-5" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <h3 className="text-[15px] font-bold leading-snug tracking-tight">
                          {chore.title}
                        </h3>

                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {featureFlags.gamification && chore.points > 0 && (
                            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-500 tabular-nums">
                              +{chore.points} điểm
                            </span>
                          )}
                          {chore.bonus_amount > 0 && (
                            <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-500 tabular-nums">
                              +{formatK(chore.bonus_amount)}
                            </span>
                          )}
                          {doneThisPeriod && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-500">
                              <CheckCircle2 className="h-3 w-3" />
                              Đã xong
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {latest && (
                        <button
                          type="button"
                          onClick={() => onInspectPhoto(latest)}
                          aria-label={`Xem ảnh ${chore.title}`}
                          className="relative h-9 w-9 overflow-hidden rounded-xl border border-white/20 shadow-sm transition hover:scale-105 active:scale-95"
                        >
                          <ProtectedImage
                            src={latest.thumb_url || latest.proof_url}
                            alt={chore.title}
                            className="w-full h-full"
                          />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          haptic(10);
                          setDetailTarget({ kind: 'chore', chore, latest });
                        }}
                        aria-label={`Chi tiết ${chore.title}`}
                        className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition hover:text-slate-900 dark:hover:text-white"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Middle: Live Status Chip */}
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums min-w-0">
                    {session ? (
                      <span className="inline-flex items-center gap-1.5 text-amber-500 font-semibold truncate">
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <MemberAvatar
                          name={session.member_name || ''}
                          avatarUrl={session.member_avatar_url}
                          size="xs"
                        />
                        <span className="truncate">{session.member_name} đang thực hiện</span>
                      </span>
                    ) : latest ? (
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <MemberAvatar
                          name={latest.member_name}
                          avatarUrl={latest.member_avatar_url}
                          size="xs"
                        />
                        <span className="truncate">
                          Gần nhất: <strong className="font-semibold text-slate-700 dark:text-slate-200">{latest.member_name}</strong> • {compactTimeOnly(latest.server_timestamp)}
                        </span>
                      </span>
                    ) : (
                      <span className="text-slate-400">Chưa có lượt làm hôm nay</span>
                    )}
                  </div>

                  {/* Bottom: Full-Width Tactile Pill Actions */}
                  <div className="pt-1">
                    {lockedByOther && session ? (
                      <div className={canReleaseLock ? 'grid grid-cols-2 gap-2' : 'flex'}>
                        <span className="glass-card-inner h-10 px-3 rounded-full text-slate-400 text-xs font-semibold inline-flex items-center justify-center gap-1.5 w-full">
                          <Lock className="w-3.5 h-3.5" />
                          Đang khóa
                        </span>
                        {canReleaseLock && (
                          <button
                            type="button"
                            disabled={busyLockId === session.id}
                            onClick={() => cancelSession(session.id)}
                            className="h-10 px-3 rounded-full border border-rose-500/30 bg-rose-500/10 text-xs font-semibold text-rose-500 transition hover:bg-rose-500/20 w-full"
                          >
                            Mở khóa
                          </button>
                        )}
                      </div>
                    ) : onCooldown ? (
                      <span className="h-10 px-4 rounded-full bg-amber-500/15 text-amber-500 text-xs font-bold inline-flex items-center justify-center gap-1.5 tabular-nums w-full">
                        <Clock className="w-3.5 h-3.5" />
                        Chờ {formatCountdown(remainMs)}
                      </span>
                    ) : chore.require_before_after ? (
                      !session ? (
                        <button
                          type="button"
                          onClick={() => onStartCapture({ chore, assignedChore: null, phase: 'before' })}
                          className="w-full h-10 px-4 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 shadow-[0_8px_20px_-6px_rgba(245,158,11,0.55)] active:scale-[0.98] transition"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Bắt đầu (Chụp Trước)
                        </button>
                      ) : unlockRemainMs > 0 ? (
                        <div className={canReleaseLock ? 'grid grid-cols-2 gap-2' : 'flex'}>
                          <span className="h-10 px-3 rounded-full bg-amber-500/15 text-amber-500 text-xs font-bold inline-flex items-center justify-center gap-1.5 tabular-nums w-full">
                            <Timer className="w-3.5 h-3.5" />
                            {formatCountdown(unlockRemainMs)}
                          </span>
                          {canReleaseLock && (
                            <button
                              type="button"
                              disabled={busyLockId === session.id}
                              onClick={() => cancelSession(session.id)}
                              className="h-10 px-3 rounded-full border border-rose-500/30 bg-rose-500/10 text-xs font-semibold text-rose-500 w-full"
                            >
                              Hủy
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className={canReleaseLock ? 'grid grid-cols-2 gap-2' : 'flex'}>
                          <button
                            type="button"
                            onClick={() =>
                              onStartCapture({
                                chore,
                                assignedChore: null,
                                phase: 'after',
                                sessionId: session.id,
                              })
                            }
                            className="btn-luminous h-10 px-4 rounded-full font-semibold text-xs inline-flex items-center justify-center gap-1.5 w-full"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            Chụp xong
                          </button>
                          {canReleaseLock && (
                            <button
                              type="button"
                              disabled={busyLockId === session.id}
                              onClick={() => cancelSession(session.id)}
                              className="h-10 px-3 rounded-full border border-rose-500/30 bg-rose-500/10 text-xs font-semibold text-rose-500 w-full"
                            >
                              Hủy
                            </button>
                          )}
                        </div>
                      )
                    ) : lockedByMe && session ? (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onStartCapture({
                              chore,
                              assignedChore: null,
                              phase: 'single',
                              sessionId: session.id,
                            })
                          }
                          className="btn-luminous h-10 px-4 rounded-full font-semibold text-xs inline-flex items-center justify-center gap-1.5 w-full"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Chụp xong
                        </button>
                        <button
                          type="button"
                          disabled={busyLockId === session.id}
                          onClick={() => cancelSession(session.id)}
                          className="h-10 px-3 rounded-full border border-rose-500/30 bg-rose-500/10 text-xs font-semibold text-rose-500 w-full"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={busyLockId === chore.id}
                          onClick={() => void startLockOnly(chore, null)}
                          className="glass-pill h-10 px-3 rounded-full font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition hover:scale-[1.02] active:scale-95 w-full"
                        >
                          <Play className="w-3.5 h-3.5 text-emerald-500" />
                          Bắt đầu
                        </button>
                        <button
                          type="button"
                          onClick={() => onStartCapture({ chore, assignedChore: null, phase: 'single' })}
                          className="btn-luminous h-10 px-4 rounded-full font-semibold text-xs inline-flex items-center justify-center gap-1.5 w-full"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Chụp xong
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Compact Chore Details / Actions Sheet (•••) */}
      {detailTarget && (
        <div
          onClick={() => setDetailTarget(null)}
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center pt-[calc(env(safe-area-inset-top,20px)+12px)] md:p-4 bg-black/55 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#0B1215] border-t md:border border-[#E5E7EB] dark:border-[#334155] rounded-t-3xl md:rounded-2xl px-5 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] md:p-5 shadow-2xl space-y-4 max-h-full overflow-y-auto"
          >
            <div className="w-10 h-1 rounded-full bg-[#D1D5DB] dark:bg-[#475569] mx-auto -mt-1 md:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
                  {detailTarget.kind === 'assigned' ? 'Nhiệm vụ được giao' : 'Chi tiết đầu việc'}
                </p>
                <h3 className="text-lg font-bold text-[#111827] dark:text-[#F8FAFC] mt-0.5">
                  {detailTarget.kind === 'assigned'
                    ? detailTarget.assignment.chore_title
                    : detailTarget.chore.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                aria-label="Đóng"
                className="w-11 h-11 rounded-full bg-[#F3F4F6] dark:bg-[#1E293B] flex items-center justify-center text-[#374151] dark:text-[#F8FAFC] shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#F8F9FA] dark:bg-[#0F172A] border border-[#E5E7EB] dark:border-[#334155] p-3.5 space-y-2 text-xs">
              {detailTarget.chore && (
                <>
                  <div className="flex justify-between">
                    <span className="text-[#6B7280] dark:text-[#94A3B8]">Xác thực ảnh</span>
                    <span className="font-semibold inline-flex items-center gap-1">
                      {detailTarget.chore.require_before_after ? (
                        <>
                          <Columns2 className="w-3.5 h-3.5 text-[#D97706]" />
                          Trước &amp; Sau (tối thiểu {detailTarget.chore.min_duration_minutes}p)
                        </>
                      ) : (
                        '1 ảnh hoàn thành'
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span className="text-[#6B7280] dark:text-[#94A3B8]">Thời gian chờ</span>
                    <span className="font-semibold">{detailTarget.chore.cooldown_minutes} phút</span>
                  </div>
                  {featureFlags.gamification && (
                    <div className="flex justify-between tabular-nums">
                      <span className="text-[#6B7280] dark:text-[#94A3B8]">Điểm thưởng</span>
                      <span className="font-bold text-[#059669]">+{detailTarget.chore.points} điểm</span>
                    </div>
                  )}
                </>
              )}

              {detailTarget.kind === 'assigned' && (
                <>
                  <div className="flex justify-between tabular-nums">
                    <span className="text-[#6B7280] dark:text-[#94A3B8]">Giao bởi</span>
                    <span className="font-semibold">{detailTarget.assignment.assigned_by_name}</span>
                  </div>
                  {detailTarget.assignment.bonus_amount > 0 && (
                    <div className="flex justify-between tabular-nums">
                      <span className="text-[#6B7280] dark:text-[#94A3B8]">Thưởng đúng hạn</span>
                      <span className="font-bold text-[#059669]">
                        +{detailTarget.assignment.bonus_amount.toLocaleString('vi-VN')}đ
                      </span>
                    </div>
                  )}
                  {detailTarget.assignment.penalty_amount > 0 && (
                    <div className="flex justify-between tabular-nums">
                      <span className="text-[#6B7280] dark:text-[#94A3B8]">Phạt trễ hạn</span>
                      <span className="font-bold text-[#DC2626]">
                        -{detailTarget.assignment.penalty_amount.toLocaleString('vi-VN')}đ
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="space-y-2">
              {detailTarget.latest && (
                <button
                  type="button"
                  onClick={() => {
                    const log = detailTarget.latest!;
                    setDetailTarget(null);
                    onInspectPhoto(log);
                  }}
                  className="w-full h-11 rounded-xl border border-[#E5E7EB] dark:border-[#334155] text-sm font-semibold flex items-center justify-center gap-2"
                >
                  <Eye className="w-4 h-4 text-[#059669]" />
                  Xem ảnh
                </button>
              )}

              {detailTarget.kind === 'chore' &&
                detailTarget.latest &&
                canAwardBonus &&
                onAwardBonus &&
                detailTarget.latest.profile_id !== me.id && (
                  <button
                    type="button"
                    onClick={() => {
                      const l = detailTarget.latest!;
                      setDetailTarget(null);
                      onAwardBonus({
                        logId: l.id,
                        recipientId: l.profile_id,
                        recipientName: l.member_name,
                        defaultNote: l.chore_title,
                      });
                    }}
                    className="w-full h-11 rounded-xl bg-gradient-to-r from-[#059669] to-[#D97706] text-white text-sm font-bold flex items-center justify-center gap-2"
                  >
                    <Gift className="w-4 h-4" />
                    Thưởng ({detailTarget.latest.member_name})
                  </button>
                )}

              {detailTarget.kind === 'assigned' &&
                detailTarget.assignment.cycle_status === 'pending' &&
                !(
                  detailTarget.assignment.active_swap?.status === 'accepted' &&
                  detailTarget.assignment.active_swap.accepted_by === me.id
                ) &&
                !(
                  detailTarget.assignment.active_swap?.status === 'open' &&
                  detailTarget.assignment.active_swap.requester_id === me.id
                ) && (
                  <button
                    type="button"
                    onClick={() => {
                      const a = detailTarget.assignment;
                      setDetailTarget(null);
                      onOpenSwapSheet(a);
                    }}
                    className="w-full h-11 rounded-xl bg-[#FFFBEB] dark:bg-[#451A03] border border-[#FDE68A] dark:border-[#92400E] text-[#B45309] dark:text-[#FCD34D] text-sm font-bold flex items-center justify-center gap-2"
                  >
                    <ArrowRightLeft className="w-4 h-4" />
                    Đổi ca
                  </button>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
