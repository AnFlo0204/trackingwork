'use client';

import { ArrowRight, CheckSquare, Lock, LogOut, Moon, Scale, Sun } from 'lucide-react';
import type { ProfilePublic } from '@/lib/types';
import { MemberAvatar } from './MemberAvatar';

interface DualHubLauncherProps {
  me: ProfilePublic;
  darkMode: boolean;
  onToggleDark: () => void;
  onSelectChores: () => void;
  onSelectHealth: () => void;
  onLogout: () => void;
}

export function DualHubLauncher({
  me,
  darkMode,
  onToggleDark,
  onSelectChores,
  onSelectHealth,
  onLogout,
}: DualHubLauncherProps) {
  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-[#F5F5F7] px-5 pt-[calc(env(safe-area-inset-top,16px)+20px)] pb-[max(2.5rem,env(safe-area-inset-bottom))] text-[#1D1D1F] dark:bg-[#000000] dark:text-white">
      <div className="w-full max-w-lg space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <MemberAvatar name={me.display_name} avatarUrl={me.avatar_url} size="md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{me.display_name}</p>
              <p className="text-xs text-zinc-500">@{me.username}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Giao diện"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-black/[0.06] bg-white text-zinc-600 shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition hover:bg-zinc-50 dark:border-white/[0.08] dark:bg-[#141416] dark:text-zinc-300 dark:hover:bg-white/10"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Đăng xuất"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-black/[0.06] bg-white text-zinc-600 shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition hover:text-rose-500 dark:border-white/[0.08] dark:bg-[#141416] dark:text-zinc-300"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={onSelectChores}
            className="group space-y-5 rounded-3xl border border-black/[0.05] bg-white p-6 text-left shadow-[0_2px_12px_rgba(0,0,0,0.04)] transition hover:border-emerald-500/40 active:scale-[0.98] dark:border-white/[0.08] dark:bg-[#141416]"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-500">
                <CheckSquare className="h-5 w-5" />
              </div>
              <ArrowRight className="h-4 w-4 text-zinc-400 transition group-hover:translate-x-0.5 group-hover:text-emerald-500" />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight">Việc nhà</h2>
              <p className="mt-1 text-xs text-zinc-500">Bảng việc, lịch sử &amp; quỹ tuần</p>
            </div>
          </button>

          <button
            type="button"
            onClick={onSelectHealth}
            className="group space-y-5 rounded-3xl border border-black/[0.05] bg-white p-6 text-left shadow-[0_2px_12px_rgba(0,0,0,0.04)] transition hover:border-emerald-500/40 active:scale-[0.98] dark:border-white/[0.08] dark:bg-[#141416]"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/12 text-sky-500">
                <Scale className="h-5 w-5" />
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-2.5 py-1 text-[11px] font-medium text-zinc-500 dark:bg-white/[0.06] dark:text-zinc-400">
                <Lock className="h-3 w-3" />
                Riêng tư
              </span>
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight">Sức khỏe</h2>
              <p className="mt-1 text-xs text-zinc-500">AI Calo, BMI &amp; Coach 3D</p>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
