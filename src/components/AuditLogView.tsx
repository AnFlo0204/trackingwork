'use client';

import { useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, Lock, Search, ShieldCheck } from 'lucide-react';
import type { AuditLogItem } from '@/lib/types';
import { formatIsoToVn } from '@/lib/time';

interface AuditLogViewProps {
  initialItems: AuditLogItem[];
  initialNextCursor: string | null;
}

const ACTION_FILTERS = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'CHORE', label: 'Việc nhà' },
  { key: 'FUND', label: 'Quỹ & Thưởng' },
  { key: 'PHOTO', label: 'Duyệt ảnh' },
  { key: 'SECURITY', label: 'Bảo mật' },
] as const;

type FilterGroup = (typeof ACTION_FILTERS)[number]['key'];

function readableActionMeta(item: AuditLogItem): {
  label: string;
  sentence: string;
  tone: string;
} {
  switch (item.action_type) {
    case 'AWARD_BONUS':
      return {
        label: 'Thưởng nóng',
        sentence: `${item.actor_name} đã thưởng cho thành viên: ${item.target_summary}`,
        tone: 'bg-emerald-500/15 text-emerald-500',
      };
    case 'REJECT_PROOF':
    case 'DELETE_PHOTO':
      return {
        label: 'Từ chối / Xóa ảnh',
        sentence: `${item.actor_name} đã xóa hoặc từ chối ảnh xác thực: ${item.target_summary}`,
        tone: 'bg-rose-500/15 text-rose-500',
      };
    case 'REWORK_HALF_PENALTY':
      return {
        label: 'Yêu cầu làm lại',
        sentence: `${item.actor_name} yêu cầu làm lại (phạt 50%): ${item.target_summary}`,
        tone: 'bg-amber-500/15 text-amber-500',
      };
    case 'ADJUST_FUND':
    case 'CLOSE_WEEK':
    case 'RESET_PARTY_FUND':
      return {
        label: 'Quỹ tuần',
        sentence: `${item.actor_name} cập nhật quỹ nhà: ${item.target_summary}`,
        tone: 'bg-emerald-500/15 text-emerald-500',
      };
    case 'UPDATE_CHORE_POINTS':
      return {
        label: 'Sửa điểm việc',
        sentence: `${item.actor_name} điều chỉnh điểm/thưởng việc nhà: ${item.target_summary}`,
        tone: 'bg-cyan-500/15 text-cyan-500',
      };
    case 'UPDATE_AVATAR':
      return {
        label: 'Đổi ảnh đại diện',
        sentence: `${item.actor_name} cập nhật ảnh đại diện: ${item.target_summary}`,
        tone: 'bg-violet-500/15 text-violet-400',
      };
    case 'DELETE_CHORE':
    case 'EDIT_CHORE':
      return {
        label: 'Cập nhật việc nhà',
        sentence: `${item.actor_name} chỉnh sửa danh mục việc: ${item.target_summary}`,
        tone: 'bg-sky-500/15 text-sky-500',
      };
    case 'CHANGE_ROLE':
      return {
        label: 'Phân quyền',
        sentence: `${item.actor_name} thay đổi quyền thành viên: ${item.target_summary}`,
        tone: 'bg-violet-500/15 text-violet-400',
      };
    case 'DEVTOOLS_TAMPER_ATTEMPT':
    case 'HMAC_SPOOF_ATTEMPT':
    case 'BINARY_TAMPER_ATTEMPT':
    case 'AUTH_BRUTE_FORCE_LOCK':
      return {
        label: 'Cảnh báo bảo mật',
        sentence: `Hệ thống chặn thao tác bất thường liên quan đến ${item.actor_name}: ${item.target_summary}`,
        tone: 'bg-rose-500/15 text-rose-500',
      };
    default:
      return {
        label: 'Hoạt động hệ thống',
        sentence: `${item.actor_name} • ${item.target_summary}`,
        tone: 'bg-slate-500/15 text-slate-400',
      };
  }
}

function matchesGroup(actionType: string, group: FilterGroup): boolean {
  if (group === 'ALL') return true;
  if (group === 'PHOTO') {
    return (
      actionType === 'DELETE_PHOTO' ||
      actionType === 'REJECT_PROOF' ||
      actionType === 'REWORK_HALF_PENALTY' ||
      actionType === 'MANUAL_CLEANUP'
    );
  }
  if (group === 'FUND') {
    return (
      actionType === 'AWARD_BONUS' ||
      actionType === 'ADJUST_FUND' ||
      actionType === 'CLOSE_WEEK' ||
      actionType === 'RESET_PARTY_FUND'
    );
  }
  if (group === 'CHORE') {
    return (
      actionType === 'DELETE_CHORE' ||
      actionType === 'EDIT_CHORE' ||
      actionType === 'UPDATE_CHORE_POINTS' ||
      actionType === 'CHANGE_ROLE' ||
      actionType === 'UPDATE_AVATAR'
    );
  }
  return (
    actionType === 'DEVTOOLS_TAMPER_ATTEMPT' ||
    actionType === 'HMAC_SPOOF_ATTEMPT' ||
    actionType === 'BINARY_TAMPER_ATTEMPT' ||
    actionType === 'AUTH_BRUTE_FORCE_LOCK'
  );
}

export function AuditLogView({ initialItems, initialNextCursor }: AuditLogViewProps) {
  const [items, setItems] = useState<AuditLogItem[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filterGroup, setFilterGroup] = useState<FilterGroup>('ALL');
  const [query, setQuery] = useState('');
  const [detailedMode, setDetailedMode] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    setItems(initialItems);
    setNextCursor(initialNextCursor);
  }, [initialItems, initialNextCursor]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (!matchesGroup(item.action_type, filterGroup)) return false;
      if (!q) return true;
      return (
        item.actor_name.toLowerCase().includes(q) ||
        item.target_summary.toLowerCase().includes(q) ||
        item.action_type.toLowerCase().includes(q)
      );
    });
  }, [items, filterGroup, query]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/audit-logs?cursor=${encodeURIComponent(nextCursor)}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        items?: AuditLogItem[];
        nextCursor?: string | null;
      };
      if (Array.isArray(json.items)) {
        setItems((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          const merged = [...prev];
          for (const it of json.items!) {
            if (!seen.has(it.id)) merged.push(it);
          }
          return merged;
        });
      }
      setNextCursor(json.nextCursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* HEADER + READABILITY TOGGLE */}
      <section className="glass-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-500">
              <ShieldCheck className="h-3.5 w-3.5" />
              Nhật ký Minh bạch
            </span>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight">
              Mọi thay đổi đều được ghi nhận rõ ràng
            </h2>
          </div>

          {/* Small toggle button for clearer/detailed reading */}
          <button
            type="button"
            onClick={() => setDetailedMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
              detailedMode ? 'btn-luminous' : 'glass-pill hover:scale-[1.02]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            {detailedMode ? 'Thu gọn' : 'Đọc rõ ràng hơn'}
          </button>
        </div>

        {/* Filter Pills + Search */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="glass-pill inline-flex items-center gap-0.5 rounded-full p-1 overflow-x-auto no-scrollbar">
            {ACTION_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilterGroup(f.key)}
                className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition ${
                  filterGroup === f.key
                    ? 'btn-luminous'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative sm:w-56">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm người hoặc nội dung..."
              className="glass-pill h-9 w-full rounded-full pl-9 pr-3.5 text-xs outline-none focus:border-emerald-400"
            />
          </div>
        </div>
      </section>

      {/* READABLE AUDIT TIMELINE */}
      <section className="space-y-3">
        {filtered.length === 0 ? (
          <div className="glass-card p-10 text-center text-xs text-slate-400">
            <Lock className="mx-auto mb-2 h-5 w-5 opacity-60" />
            Chưa có bản ghi minh bạch nào phù hợp.
          </div>
        ) : (
          filtered.map((item) => {
            const meta = readableActionMeta(item);
            const fullTime = formatIsoToVn(item.created_at);
            const [datePart, timePart] = fullTime.split(' ');
            const isOpen = detailedMode || expandedId === item.id;

            return (
              <div
                key={item.id}
                className={`glass-card transition ${detailedMode ? 'p-5' : 'p-4'}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${meta.tone}`}
                      >
                        {meta.label}
                      </span>
                      <span className="text-xs font-bold">{item.actor_name}</span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        • {timePart ? timePart.slice(0, 5) : ''} {datePart ? datePart.slice(0, 5) : ''}
                      </span>
                    </div>

                    <p
                      className={`leading-relaxed ${
                        detailedMode
                          ? 'text-sm font-medium text-slate-900 dark:text-white'
                          : 'text-xs text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {detailedMode ? meta.sentence : item.target_summary}
                    </p>
                  </div>

                  {!detailedMode && (
                    <button
                      type="button"
                      onClick={() => setExpandedId((prev) => (prev === item.id ? null : item.id))}
                      aria-label="Xem rõ hơn"
                      className="glass-pill flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-emerald-500"
                    >
                      {isOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {isOpen && (
                  <div className="glass-card-inner mt-3 grid grid-cols-1 gap-2 p-3 text-xs sm:grid-cols-3">
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-400">
                        Thời gian chuẩn (VN)
                      </span>
                      <div className="mt-0.5 font-semibold tabular-nums">{fullTime}</div>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-400">
                        Người thực hiện
                      </span>
                      <div className="mt-0.5 font-semibold">{item.actor_name}</div>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-400">
                        Mã sự kiện
                      </span>
                      <div className="mt-0.5 font-mono text-[11px] text-emerald-500">
                        {item.action_type}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}

        {nextCursor && (
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => void handleLoadMore()}
              disabled={loadingMore}
              className="glass-pill rounded-full px-5 py-2.5 text-xs font-semibold transition hover:scale-[1.02] disabled:opacity-50"
            >
              {loadingMore ? 'Đang tải thêm...' : 'Xem thêm nhật ký cũ hơn'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
