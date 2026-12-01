'use client';

import { useEffect, useMemo, useState } from 'react';
import { Award, CalendarClock, CheckCircle2, Crown, Flame, Medal, Trophy } from 'lucide-react';
import type {
  Chore,
  ChoreLogItem,
  FeatureFlags,
  PenaltyItem,
  ProfilePublic,
  SharedPartyFund,
  WeeklyFundConfig,
  WeeklySettlementRow,
} from '@/lib/types';
import { formatUtcMsToVn, getVnPeriodBounds } from '@/lib/time';
import { MemberAvatar } from './MemberAvatar';

interface AnalyticsViewProps {
  chores: Chore[];
  logs: ChoreLogItem[];
  members: ProfilePublic[];
  penalties: PenaltyItem[];
  weeklySettlement: WeeklySettlementRow[];
  sharedPartyFund: SharedPartyFund;
  weeklyFundConfig: WeeklyFundConfig;
  featureFlags: FeatureFlags;
  serverNowIso: string;
  isAdmin: boolean;
  meId: string;
  onRefresh: () => Promise<void>;
}

function formatResetCountdown(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (days > 0) return `${days} ngày ${hours}g ${mins}p`;
  return `${hours}g ${mins}p`;
}

export function AnalyticsView({
  chores,
  logs,
  members,
  serverNowIso,
  meId,
}: AnalyticsViewProps) {
  const initialNowMs = Date.parse(serverNowIso) || Date.now();
  const [nowMs, setNowMs] = useState(initialNowMs);

  useEffect(() => {
    setNowMs(Date.parse(serverNowIso) || Date.now());
  }, [serverNowIso]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs((prev) => prev + 30_000), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Exact Vietnam Calendar Week (Monday 00:00:00 -> Sunday 23:59:59 UTC+7)
  const { startOfWeekUtcMs, nextWeekUtcMs, weekRangeLabel, timeToResetMs } = useMemo(() => {
    const { startOfWeekUtcMs: startMs } = getVnPeriodBounds(nowMs);
    const nextMs = startMs + 7 * 86_400_000;
    const endDisplayMs = nextMs - 1000;
    const startStr = formatUtcMsToVn(startMs).slice(0, 10);
    const endStr = formatUtcMsToVn(endDisplayMs).slice(0, 10);
    return {
      startOfWeekUtcMs: startMs,
      nextWeekUtcMs: nextMs,
      weekRangeLabel: `T2 ${startStr.slice(0, 5)} 00:00 → CN ${endStr.slice(0, 5)} 23:59`,
      timeToResetMs: Math.max(0, nextMs - nowMs),
    };
  }, [nowMs]);

  const chorePointsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of chores) map.set(c.id, Number(c.points || 1));
    return map;
  }, [chores]);

  // Weekly Leaderboard strictly filtered to current calendar week [Mon 00:00, next Mon 00:00)
  const { leaderboard, totalWeekChores, totalWeekPoints, topChores } = useMemo(() => {
    const activeMembers = members.filter((m) => m.is_active);
    const map = new Map<
      string,
      {
        profile: ProfilePublic;
        points: number;
        count: number;
      }
    >();

    for (const m of activeMembers) {
      map.set(m.id, { profile: m, points: 0, count: 0 });
    }

    const choreCounts = new Map<string, { title: string; count: number }>();
    let totalCount = 0;
    let totalPts = 0;

    for (const log of logs) {
      if (log.quality_status === 'reopened') continue;
      const ts = Date.parse(log.server_timestamp);
      if (!Number.isFinite(ts) || ts < startOfWeekUtcMs || ts >= nextWeekUtcMs) continue;

      const pts = Number(log.points_awarded ?? chorePointsMap.get(log.chore_id) ?? 1);
      totalCount += 1;
      totalPts += pts;

      const existing = map.get(log.profile_id);
      if (existing) {
        existing.points += pts;
        existing.count += 1;
      }

      const prevChore = choreCounts.get(log.chore_id);
      if (prevChore) {
        prevChore.count += 1;
      } else {
        choreCounts.set(log.chore_id, { title: log.chore_title, count: 1 });
      }
    }

    const sorted = Array.from(map.values()).sort(
      (a, b) =>
        b.points - a.points ||
        b.count - a.count ||
        a.profile.display_name.localeCompare(b.profile.display_name, 'vi'),
    );

    const sortedChores = Array.from(choreCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    return {
      leaderboard: sorted,
      totalWeekChores: totalCount,
      totalWeekPoints: totalPts,
      topChores: sortedChores,
    };
  }, [members, logs, startOfWeekUtcMs, nextWeekUtcMs, chorePointsMap]);

  const maxPoints = Math.max(1, leaderboard[0]?.points || 1);
  const topThree = leaderboard.slice(0, 3);

  return (
    <div className="space-y-6">
      {/* HERO HEADER: CALENDAR WEEK RESET STATUS */}
      <section className="glass-card p-6 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-500">
              <Trophy className="h-3.5 w-3.5" />
              Bảng xếp hạng điểm tuần chuẩn
            </span>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight">
              Thi đua việc nhà tuần này
            </h2>
            <p className="mt-1 text-xs text-slate-400 tabular-nums">{weekRangeLabel} (Giờ VN)</p>
          </div>

          <div className="glass-card-inner flex items-center gap-3 px-4 py-3">
            <CalendarClock className="h-5 w-5 text-cyan-400 shrink-0" />
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Tự động reset Thứ 2 • 00:00
              </div>
              <div className="mt-0.5 text-sm font-bold text-emerald-500 tabular-nums">
                Còn {formatResetCountdown(timeToResetMs)}
              </div>
            </div>
          </div>
        </div>

        {/* Weekly Summary Strip */}
        <div className="mt-5 grid grid-cols-3 gap-3">
          <div className="glass-card-inner p-3.5 text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Lượt hoàn thành
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums">{totalWeekChores}</div>
          </div>
          <div className="glass-card-inner p-3.5 text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Tổng điểm tuần
            </div>
            <div className="mt-1 text-2xl font-extrabold text-emerald-500 tabular-nums">
              {totalWeekPoints}
            </div>
          </div>
          <div className="glass-card-inner p-3.5 text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Thành viên
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums">{leaderboard.length}</div>
          </div>
        </div>
      </section>

      {/* TOP 3 PODIUM SHOWCASE */}
      {topThree.length > 0 && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {topThree.map((entry, idx) => {
            const isFirst = idx === 0;
            const isSecond = idx === 1;
            const badgeColor = isFirst
              ? 'from-amber-400 to-yellow-500 text-amber-950 shadow-[0_0_24px_rgba(251,191,36,0.45)]'
              : isSecond
                ? 'from-slate-300 to-slate-400 text-slate-900 shadow-[0_0_18px_rgba(148,163,184,0.35)]'
                : 'from-amber-600 to-orange-700 text-white shadow-[0_0_18px_rgba(217,119,6,0.35)]';

            return (
              <div
                key={entry.profile.id}
                className={`glass-card flex flex-col items-center p-6 text-center transition hover:-translate-y-0.5 ${
                  isFirst ? 'ring-1 ring-amber-400/40' : ''
                }`}
              >
                <div
                  className={`mb-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br font-extrabold text-xs ${badgeColor}`}
                >
                  {isFirst ? (
                    <Crown className="h-4 w-4" />
                  ) : isSecond ? (
                    <Medal className="h-4 w-4" />
                  ) : (
                    <Award className="h-4 w-4" />
                  )}
                </div>

                <MemberAvatar
                  name={entry.profile.display_name}
                  avatarUrl={entry.profile.avatar_url}
                  size="lg"
                />

                <div className="mt-3 flex items-center gap-1.5">
                  <span className="text-base font-bold">{entry.profile.display_name}</span>
                  {entry.profile.id === meId && (
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-500">
                      Bạn
                    </span>
                  )}
                </div>

                <div className="mt-2 text-3xl font-extrabold tracking-[-0.03em] text-emerald-500 tabular-nums">
                  {entry.points}
                  <span className="ml-1 text-xs font-semibold text-slate-400">điểm</span>
                </div>
                <div className="mt-1 inline-flex items-center gap-1 text-xs text-slate-400 tabular-nums">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  {entry.count} lượt làm việc
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* FULL WEEKLY RANKING LIST */}
      <section className="glass-card p-5 sm:p-7">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-bold">Chi tiết xếp hạng toàn nhà</h3>
          <span className="text-xs text-slate-400 tabular-nums">Hạng 1 → {leaderboard.length}</span>
        </div>

        <div className="space-y-3">
          {leaderboard.map((entry, idx) => {
            const pct = Math.round((entry.points / maxPoints) * 100);
            const isMe = entry.profile.id === meId;
            return (
              <div
                key={entry.profile.id}
                className={`glass-card-inner p-4 transition ${
                  isMe ? 'ring-1 ring-emerald-500/40' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold tabular-nums ${
                        idx === 0
                          ? 'bg-amber-400/20 text-amber-400'
                          : idx === 1
                            ? 'bg-slate-400/20 text-slate-300'
                            : idx === 2
                              ? 'bg-orange-500/20 text-orange-400'
                              : 'bg-white/5 text-slate-400'
                      }`}
                    >
                      #{idx + 1}
                    </span>
                    <MemberAvatar
                      name={entry.profile.display_name}
                      avatarUrl={entry.profile.avatar_url}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-bold">
                          {entry.profile.display_name}
                        </span>
                        {isMe && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-500">
                            Bạn
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {entry.count} việc đã hoàn thành tuần này
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-lg font-extrabold text-emerald-500 tabular-nums">
                      {entry.points}
                    </span>
                    <span className="ml-1 text-[11px] text-slate-400">điểm</span>
                  </div>
                </div>

                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-500"
                    style={{ width: `${Math.max(entry.points > 0 ? 6 : 0, pct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* TOP CHORES COMPLETED THIS WEEK */}
      {topChores.length > 0 && (
        <section className="glass-card p-5 sm:p-7">
          <div className="mb-4 flex items-center gap-2">
            <Flame className="h-4 w-4 text-amber-500" />
            <h3 className="text-sm font-bold">Việc được làm nhiều nhất tuần này</h3>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {topChores.map((c) => (
              <div
                key={c.title}
                className="glass-card-inner flex items-center justify-between px-4 py-3 text-xs"
              >
                <span className="font-semibold truncate">{c.title}</span>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-bold text-emerald-500 tabular-nums shrink-0">
                  {c.count} lượt
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
