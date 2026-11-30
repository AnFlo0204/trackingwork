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
    <div className="min-h-screen w-full bg-[#F8F9FA] dark:bg-[#0F172A] text-[#111827] dark:text-[#F8FAFC] flex flex-col items-center justify-center px-4 pt-[calc(env(safe-area-inset-top,16px)+16px)] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <MemberAvatar name={me.display_name} avatarUrl={me.avatar_url} size="md" />
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">{me.display_name}</p>
              <p className="text-[11px] text-[#6B7280] dark:text-[#94A3B8]">@{me.username}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Giao diện"
              className="w-10 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-white dark:bg-[#1E293B] flex items-center justify-center text-[#6B7280] dark:text-[#CBD5E1]"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Đăng xuất"
              className="w-10 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-white dark:bg-[#1E293B] flex items-center justify-center text-[#6B7280] dark:text-[#CBD5E1] hover:text-[#DC2626]"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <button
            type="button"
            onClick={onSelectChores}
            className="group text-left bg-white dark:bg-[#1E293B] border border-[#E5E7EB] dark:border-[#334155] hover:border-[#059669] rounded-2xl p-5 space-y-4 transition active:scale-[0.98]"
          >
            <div className="flex items-center justify-between">
              <div className="w-11 h-11 rounded-2xl bg-[#ECFDF5] dark:bg-[#064E3B] text-[#059669] dark:text-[#34D399] flex items-center justify-center">
                <CheckSquare className="w-5 h-5" />
              </div>
              <ArrowRight className="w-4 h-4 text-[#9CA3AF] group-hover:text-[#059669] transition" />
            </div>
            <div>
              <h2 className="text-base font-bold">Việc nhà</h2>
              <p className="text-xs text-[#6B7280] dark:text-[#94A3B8] mt-0.5">
                Bảng việc &amp; Quỹ tuần
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onSelectHealth}
            className="group text-left bg-white dark:bg-[#1E293B] border border-[#E5E7EB] dark:border-[#334155] hover:border-[#0EA5E9] rounded-2xl p-5 space-y-4 transition active:scale-[0.98]"
          >
            <div className="flex items-center justify-between">
              <div className="w-11 h-11 rounded-2xl bg-[#F0F9FF] dark:bg-[#0C4A6E]/50 text-[#0284C7] dark:text-[#38BDF8] flex items-center justify-center">
                <Scale className="w-5 h-5" />
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F3F4F6] dark:bg-[#0F172A] text-[10px] font-semibold text-[#6B7280] dark:text-[#94A3B8]">
                <Lock className="w-2.5 h-2.5" />
                Riêng tư
              </span>
            </div>
            <div>
              <h2 className="text-base font-bold">Cân nặng</h2>
              <p className="text-xs text-[#6B7280] dark:text-[#94A3B8] mt-0.5">
                AI Calo &amp; BMI cá nhân
              </p>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
