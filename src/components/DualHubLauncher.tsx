'use client';

import { ArrowRight, CheckSquare, Lock, LogOut, Moon, Scale, Sparkles, Sun } from 'lucide-react';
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
    <div className="vision-canvas flex min-h-screen w-full flex-col items-center justify-center px-5 pt-[calc(env(safe-area-inset-top,16px)+20px)] pb-[max(2.5rem,env(safe-area-inset-bottom))] text-slate-900 dark:text-white">
      <div className="w-full max-w-xl space-y-7">
        {/* Top Profile Glass Pill Bar */}
        <div className="glass-card flex items-center justify-between px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <MemberAvatar name={me.display_name} avatarUrl={me.avatar_url} size="md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{me.display_name}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">@{me.username}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Giao diện"
              className="glass-pill flex h-10 w-10 items-center justify-center rounded-full transition hover:scale-105 active:scale-95"
            >
              {darkMode ? (
                <Sun className="h-4 w-4 text-amber-300" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-600" />
              )}
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Đăng xuất"
              className="glass-pill flex h-10 w-10 items-center justify-center rounded-full text-slate-500 transition hover:text-rose-500 active:scale-95 dark:text-slate-300"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Hero Greeting */}
        <div className="px-1 text-center">
          <span className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold text-emerald-500">
            <Sparkles className="h-3.5 w-3.5" />
            trackingwork
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-[-0.03em] sm:text-4xl">
            Chọn không gian của bạn
          </h1>
        </div>

        {/* Two Spatial VisionOS Glass Hub Cards */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <button
            type="button"
            onClick={onSelectChores}
            className="glass-card group space-y-6 p-7 text-left transition hover:-translate-y-1 active:scale-[0.98]"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 text-white shadow-[0_10px_28px_-6px_rgba(16,185,129,0.55)]">
                <CheckSquare className="h-6 w-6" />
              </div>
              <ArrowRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-1 group-hover:text-emerald-400" />
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-tight">Việc nhà</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Bảng việc nhóm, xác thực ảnh &amp; quỹ thưởng minh bạch
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onSelectHealth}
            className="glass-card group space-y-6 p-7 text-left transition hover:-translate-y-1 active:scale-[0.98]"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-indigo-500 text-white shadow-[0_10px_28px_-6px_rgba(56,189,248,0.55)]">
                <Scale className="h-6 w-6" />
              </div>
              <span className="glass-pill inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-300">
                <Lock className="h-3 w-3" />
                Riêng tư
              </span>
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-tight">Sức khỏe</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Quét calo AI, theo dõi cân nặng &amp; Coach 3D nói tiếng Việt
              </p>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
