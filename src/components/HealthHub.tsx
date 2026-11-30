'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import {
  Camera,
  CheckSquare,
  Droplets,
  Flame,
  Lock,
  LogOut,
  Moon,
  Plus,
  Scale,
  Settings,
  Sun,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import {
  ACTIVITY_LABELS,
  computeBmi,
  computeBmrMifflin,
  computeSuggestedCalorieGoal,
  computeTdee,
  SAFE_DAILY_CALORIE_FLOOR,
} from '@/lib/healthCalc';
import type {
  ActivityLevel,
  HealthBootstrapPayload,
  HealthGender,
} from '@/lib/healthTypes';
import { compressMealPhotoWebp } from '@/lib/mealPhotoClient';
import { haptic } from '@/lib/offlineQueue';
import { setInMemorySigningKey, signedFetch } from '@/lib/requestSigner';
import { HealthConsentModal } from './HealthConsentModal';
import { LoginScreen } from './LoginScreen';
import { MemberAvatar } from './MemberAvatar';
import { WeightChart } from './WeightChart';

async function healthFetcher(url: string): Promise<HealthBootstrapPayload | null> {
  const res = await fetch(url, { cache: 'no-store' });
  if (res.status === 401) {
    const err = new Error('UNAUTHORIZED') as Error & { status?: number };
    err.status = 401;
    throw err;
  }
  if (!res.ok) {
    throw new Error('Không thể tải dữ liệu sức khỏe.');
  }
  const payload = (await res.json()) as HealthBootstrapPayload;
  if (payload?.signingKey) {
    setInMemorySigningKey(payload.signingKey, payload.serverNowMs);
  }
  return payload;
}

type QuickPreset = {
  title: string;
  calories: number;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
};

const QUICK_FOOD_PRESETS: QuickPreset[] = [
  { title: 'Cơm trắng (1 chén)', calories: 200, protein_g: 4, carbs_g: 44, fat_g: 0 },
  { title: 'Phở bò', calories: 450, protein_g: 25, carbs_g: 55, fat_g: 12 },
  { title: 'Trứng luộc (1 quả)', calories: 75, protein_g: 6, carbs_g: 1, fat_g: 5 },
  { title: 'Ức gà 150g', calories: 245, protein_g: 46, carbs_g: 0, fat_g: 5 },
];

const QUICK_BURN_PRESETS: QuickPreset[] = [
  { title: 'Đi bộ 30p', calories: 130 },
  { title: 'Chạy bộ 30p', calories: 280 },
  { title: 'Tập tạ 45p', calories: 220 },
  { title: 'Đạp xe 30p', calories: 240 },
];

export function HealthHub({ initialAuthed }: { initialAuthed: boolean }) {
  const router = useRouter();
  const [authed, setAuthed] = useState(initialAuthed);
  const [checkingSession, setCheckingSession] = useState(!initialAuthed);
  const [darkMode, setDarkMode] = useState(false);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [consentSaving, setConsentSaving] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualType, setManualType] = useState<'intake' | 'burn'>('intake');

  // AI scan confirm sheet state
  const [scanningAi, setScanningAi] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [aiDraft, setAiDraft] = useState<{
    dish_name: string;
    estimated_grams: string;
    calories: string;
    protein_g: string;
    carbs_g: string;
    fat_g: string;
    previewUrl: string | null;
    storagePath: string | null;
  } | null>(null);

  // Manual entry state
  const [manTitle, setManTitle] = useState('');
  const [manCal, setManCal] = useState('');
  const [manP, setManP] = useState('0');
  const [manC, setManC] = useState('0');
  const [manF, setManF] = useState('0');
  const [savingEntry, setSavingEntry] = useState(false);

  // Quick weight input
  const [weightInput, setWeightInput] = useState('');
  const [savingWeight, setSavingWeight] = useState(false);

  // Settings form state
  const [heightCm, setHeightCm] = useState('168');
  const [curWeight, setCurWeight] = useState('62');
  const [targetWeight, setTargetWeight] = useState('58');
  const [age, setAge] = useState('26');
  const [gender, setGender] = useState<HealthGender>('male');
  const [activity, setActivity] = useState<ActivityLevel>('moderate');
  const [goalInput, setGoalInput] = useState('');
  const [rolloverOn, setRolloverOn] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [wiping, setWiping] = useState(false);

  const { data, isLoading, mutate } = useSWR<HealthBootstrapPayload | null>(
    authed ? '/api/health/bootstrap' : null,
    healthFetcher,
    {
      revalidateOnFocus: true,
      keepPreviousData: true,
      onError: (err) => {
        if ((err as { status?: number })?.status === 401) {
          setAuthed(false);
        }
      },
    },
  );

  useEffect(() => {
    const saved = localStorage.getItem('hct_dark');
    if (saved === '1') setDarkMode(true);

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

  useEffect(() => {
    const p = data?.profile;
    if (!p) return;
    if (p.height_cm) setHeightCm(String(p.height_cm));
    if (p.current_weight_kg) {
      setCurWeight(String(p.current_weight_kg));
      setWeightInput((prev) => prev || String(p.current_weight_kg));
    }
    if (p.target_weight_kg) setTargetWeight(String(p.target_weight_kg));
    if (p.age) setAge(String(p.age));
    if (p.gender) setGender(p.gender);
    if (p.activity_level) setActivity(p.activity_level);
    if (p.daily_calorie_goal) setGoalInput(String(p.daily_calorie_goal));
    setRolloverOn(p.rollover_enabled);
  }, [data?.profile]);

  const previewTdee = useMemo(() => {
    const w = Number(curWeight || 0);
    const h = Number(heightCm || 0);
    const a = Number(age || 25);
    return computeTdee(w, h, a, gender, activity);
  }, [curWeight, heightCm, age, gender, activity]);

  const previewBmr = useMemo(
    () => computeBmrMifflin(Number(curWeight || 0), Number(heightCm || 0), Number(age || 25), gender),
    [curWeight, heightCm, age, gender],
  );

  const previewSuggestedGoal = useMemo(
    () =>
      computeSuggestedCalorieGoal(
        previewTdee,
        Number(curWeight || 0),
        Number(targetWeight || 0),
      ),
    [previewTdee, curWeight, targetWeight],
  );

  const handleAcceptConsent = useCallback(async () => {
    setConsentSaving(true);
    try {
      const res = await signedFetch('/api/health/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accepted: true }),
      });
      if (res.ok) {
        await mutate();
      }
    } finally {
      setConsentSaving(false);
    }
  }, [mutate]);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setAuthed(false);
    router.push('/');
  }

  async function handleQuickWater() {
    haptic(15);
    await signedFetch('/api/health/logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'water', amount_ml: 250 }),
    });
    await mutate();
  }

  async function handleQuickWeight(e: FormEvent) {
    e.preventDefault();
    const val = Number(weightInput);
    if (!Number.isFinite(val) || val < 20 || val > 350) return;
    setSavingWeight(true);
    haptic(15);
    try {
      await signedFetch('/api/health/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'weight', weight_kg: val }),
      });
      await mutate();
    } finally {
      setSavingWeight(false);
    }
  }

  async function handlePickMealPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScanError(null);
    setScanningAi(true);
    haptic(15);

    try {
      const compressed = await compressMealPhotoWebp(file);
      const ext = compressed.mimeType === 'image/jpeg' ? 'jpg' : 'webp';
      const fd = new FormData();
      fd.append('photo', compressed.blob, `meal.${ext}`);

      const res = await signedFetch('/api/health/analyze-meal', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        URL.revokeObjectURL(compressed.previewUrl);
        setScanError(json?.error || 'Không thể phân tích món ăn.');
        return;
      }

      const a = json.analysis;
      setAiDraft({
        dish_name: String(a?.dish_name || 'Món ăn'),
        estimated_grams: String(a?.estimated_grams ?? 250),
        calories: String(a?.calories ?? 300),
        protein_g: String(a?.protein_g ?? 0),
        carbs_g: String(a?.carbs_g ?? 0),
        fat_g: String(a?.fat_g ?? 0),
        previewUrl: json.signedUrl || compressed.previewUrl,
        storagePath: json.storagePath || null,
      });
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Lỗi quét ảnh AI.');
    } finally {
      setScanningAi(false);
    }
  }

  async function handleConfirmAiMeal(e: FormEvent) {
    e.preventDefault();
    if (!aiDraft) return;
    setSavingEntry(true);
    haptic(15);
    try {
      const label = aiDraft.estimated_grams
        ? `${aiDraft.dish_name.trim()} (${aiDraft.estimated_grams}g)`
        : aiDraft.dish_name.trim();
      const res = await signedFetch('/api/health/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'calorie',
          type: 'intake',
          title: label || 'Bữa ăn AI',
          calories: Number(aiDraft.calories || 0),
          protein_g: Number(aiDraft.protein_g || 0),
          carbs_g: Number(aiDraft.carbs_g || 0),
          fat_g: Number(aiDraft.fat_g || 0),
          image_storage_path: aiDraft.storagePath,
        }),
      });
      if (res.ok) {
        setAiDraft(null);
        await mutate();
      }
    } finally {
      setSavingEntry(false);
    }
  }

  async function handleSaveManual(e: FormEvent) {
    e.preventDefault();
    if (!manTitle.trim()) return;
    setSavingEntry(true);
    haptic(15);
    try {
      const res = await signedFetch('/api/health/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'calorie',
          type: manualType,
          title: manTitle.trim(),
          calories: Number(manCal || 0),
          protein_g: manualType === 'intake' ? Number(manP || 0) : 0,
          carbs_g: manualType === 'intake' ? Number(manC || 0) : 0,
          fat_g: manualType === 'intake' ? Number(manF || 0) : 0,
        }),
      });
      if (res.ok) {
        setManTitle('');
        setManCal('');
        setManP('0');
        setManC('0');
        setManF('0');
        setManualOpen(false);
        await mutate();
      }
    } finally {
      setSavingEntry(false);
    }
  }

  async function handleDeleteLog(kind: 'calorie' | 'water', id: string) {
    haptic(10);
    await signedFetch(`/api/health/logs?kind=${kind}&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    await mutate();
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    haptic(15);
    try {
      const explicit = Number(goalInput || 0);
      const res = await signedFetch('/api/health/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          height_cm: Number(heightCm || 168),
          current_weight_kg: Number(curWeight || 62),
          target_weight_kg: Number(targetWeight || 58),
          age: Number(age || 26),
          gender,
          activity_level: activity,
          daily_calorie_goal:
            explicit >= SAFE_DAILY_CALORIE_FLOOR ? explicit : previewSuggestedGoal,
          rollover_enabled: rolloverOn,
        }),
      });
      if (res.ok) {
        setSettingsOpen(false);
        await mutate();
      }
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleWipeAll() {
    setWiping(true);
    try {
      const res = await signedFetch('/api/health/wipe', { method: 'DELETE' });
      if (res.ok) {
        setConfirmWipe(false);
        setSettingsOpen(false);
        await mutate();
      }
    } finally {
      setWiping(false);
    }
  }

  if (checkingSession) {
    return (
      <div className="min-h-screen w-full bg-[#F8F9FA] dark:bg-[#0F172A] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-[#059669] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="min-h-screen w-full bg-[#F8F9FA] dark:bg-[#0F172A]">
        <LoginScreen
          onSuccess={() => setAuthed(true)}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
        />
      </div>
    );
  }

  if (isLoading && !data) {
    return (
      <div className="min-h-screen w-full bg-[#F8F9FA] dark:bg-[#0F172A] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-[#059669] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!data) return null;

  const needsConsent = !data.profile?.health_privacy_accepted_at;
  const activeWeight = data.profile?.current_weight_kg || data.weightLogs[0]?.weight_kg || 0;
  const activeHeight = data.profile?.height_cm || 0;
  const bmiInfo = computeBmi(activeWeight, activeHeight);

  const ringBudget = Math.max(1, data.effectiveDailyGoal + data.todayBurnKcal);
  const progressRatio = Math.min(1, data.todayIntakeKcal / ringBudget);
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progressRatio);
  const isOverBudget = data.remainingKcal < 0;

  return (
    <div className="min-h-screen w-full bg-[#F8F9FA] dark:bg-[#0F172A] text-[#111827] dark:text-[#F8FAFC]">
      {needsConsent && (
        <HealthConsentModal
          saving={consentSaving}
          onAccept={handleAcceptConsent}
          onBackToChores={() => router.push('/?hub=chores')}
        />
      )}

      {/* Sticky Safe-Area Header */}
      <header className="sticky top-0 z-40 bg-white dark:bg-[#0B1215] border-b border-[#E5E7EB] dark:border-[#334155] px-4 pt-[calc(env(safe-area-inset-top,16px)+12px)] pb-3">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <MemberAvatar name={data.me.display_name} avatarUrl={data.me.avatar_url} size="md" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-sm font-bold truncate">Cân nặng</h1>
                <Lock className="w-3 h-3 text-[#059669] shrink-0" />
              </div>
              <p className="text-[11px] text-[#6B7280] dark:text-[#94A3B8] truncate">
                {data.me.display_name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                haptic(10);
                router.push('/?hub=chores');
              }}
              aria-label="Chuyển sang Việc nhà"
              title="Việc nhà"
              className="h-10 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#1E293B] text-xs font-semibold inline-flex items-center gap-1.5 text-[#059669] dark:text-[#34D399]"
            >
              <CheckSquare className="w-4 h-4" />
              <span className="hidden sm:inline">Việc nhà</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Chỉ số & Cài đặt"
              className="w-10 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#1E293B] flex items-center justify-center text-[#374151] dark:text-[#CBD5E1]"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Giao diện"
              className="w-10 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#1E293B] flex items-center justify-center text-[#374151] dark:text-[#CBD5E1]"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Đăng xuất"
              className="w-10 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#1E293B] flex items-center justify-center text-[#374151] dark:text-[#CBD5E1]"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-4 pb-[max(2.5rem,env(safe-area-inset-bottom))] space-y-4">
        {scanError && (
          <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#450A0A] border border-[#FECACA] dark:border-[#991B1B] px-3.5 py-2.5 text-xs text-[#DC2626] dark:text-[#FCA5A5] flex items-center justify-between gap-2">
            <span>{scanError}</span>
            <button type="button" onClick={() => setScanError(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Hero Calorie Ring Card */}
        <section className="bg-white dark:bg-[#1E293B] border border-[#E5E7EB] dark:border-[#334155] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="relative w-28 h-28 shrink-0">
              <svg viewBox="0 0 112 112" className="w-full h-full -rotate-90">
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  className="text-[#F3F4F6] dark:text-[#0F172A]"
                  strokeWidth="10"
                />
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  fill="none"
                  stroke={isOverBudget ? '#DC2626' : '#059669'}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-300"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span
                  className={`text-lg font-bold tabular-nums leading-none ${
                    isOverBudget ? 'text-[#DC2626]' : 'text-[#111827] dark:text-[#F8FAFC]'
                  }`}
                >
                  {Math.abs(data.remainingKcal).toLocaleString('vi-VN')}
                </span>
                <span className="text-[10px] font-medium text-[#6B7280] dark:text-[#94A3B8] mt-1">
                  {isOverBudget ? 'Vượt kcal' : 'Còn kcal'}
                </span>
              </div>
            </div>

            <div className="flex-1 min-w-0 space-y-2.5">
              <div className="grid grid-cols-3 gap-1.5 text-center tabular-nums">
                <div className="rounded-xl bg-[#F8F9FA] dark:bg-[#0F172A] py-2 px-1">
                  <p className="text-[10px] text-[#6B7280] dark:text-[#94A3B8]">Nạp</p>
                  <p className="text-sm font-bold text-[#111827] dark:text-[#F8FAFC]">
                    {data.todayIntakeKcal.toLocaleString('vi-VN')}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F8F9FA] dark:bg-[#0F172A] py-2 px-1">
                  <p className="text-[10px] text-[#6B7280] dark:text-[#94A3B8]">Đốt</p>
                  <p className="text-sm font-bold text-[#D97706]">
                    {data.todayBurnKcal.toLocaleString('vi-VN')}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F8F9FA] dark:bg-[#0F172A] py-2 px-1">
                  <p className="text-[10px] text-[#6B7280] dark:text-[#94A3B8]">Mục tiêu</p>
                  <p className="text-sm font-bold text-[#059669]">
                    {data.effectiveDailyGoal.toLocaleString('vi-VN')}
                  </p>
                </div>
              </div>

              {data.rolloverDeduction > 0 && (
                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FEF3C7] dark:bg-[#451A03] text-[#B45309] dark:text-[#FCD34D] text-[11px] font-semibold tabular-nums">
                  Bù hôm qua: -{data.rolloverDeduction} kcal
                </div>
              )}
            </div>
          </div>

          {/* 2 Primary Buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={scanningAi}
              onClick={() => fileRef.current?.click()}
              className="h-11 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition"
            >
              <Camera className="w-4 h-4" />
              {scanningAi ? 'Đang quét...' : 'Quét món AI'}
            </button>
            <button
              type="button"
              onClick={() => {
                setManualType('intake');
                setManualOpen(true);
              }}
              className="h-11 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Nhập tay / Tập
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handlePickMealPhoto(e)}
              className="sr-only"
            />
          </div>
        </section>

        {/* Compact Weight / BMI & Water Strip */}
        <section className="bg-white dark:bg-[#1E293B] border border-[#E5E7EB] dark:border-[#334155] rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-[#0284C7]" />
              {activeWeight > 0 && activeHeight > 0 ? (
                <div className="flex items-center gap-2 text-xs tabular-nums">
                  <span className="text-sm font-bold">{activeWeight} kg</span>
                  <span className={`font-semibold ${bmiInfo.tone}`}>
                    BMI {bmiInfo.bmi} ({bmiInfo.label})
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-xs font-semibold text-[#0284C7]"
                >
                  + Thiết lập chiều cao &amp; cân nặng
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleQuickWater()}
              className="h-9 px-3 rounded-xl bg-[#F0F9FF] dark:bg-[#0C4A6E]/50 text-[#0284C7] dark:text-[#38BDF8] text-xs font-semibold inline-flex items-center gap-1.5 tabular-nums active:scale-95 transition"
            >
              <Droplets className="w-3.5 h-3.5" />
              +250ml ({data.todayWaterMl}ml)
            </button>
          </div>

          <form onSubmit={handleQuickWeight} className="flex items-center gap-2">
            <input
              type="number"
              step="0.1"
              min={20}
              max={350}
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              placeholder="Cập nhật cân nặng (kg)"
              className="flex-1 h-9 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-xs tabular-nums"
            />
            <button
              type="submit"
              disabled={savingWeight}
              className="h-9 px-3.5 rounded-xl bg-[#111827] dark:bg-[#F8FAFC] text-white dark:text-[#0F172A] text-xs font-semibold"
            >
              {savingWeight ? '...' : 'Lưu cân'}
            </button>
          </form>

          <WeightChart
            logs={data.weightLogs}
            targetWeightKg={data.profile?.target_weight_kg ?? null}
          />
        </section>

        {/* 1-Line Daily Timeline */}
        <section className="bg-white dark:bg-[#1E293B] border border-[#E5E7EB] dark:border-[#334155] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#F3F4F6] dark:border-[#334155] flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#6B7280] dark:text-[#94A3B8]">
              Hôm nay
            </h2>
            <span className="text-xs text-[#9CA3AF] tabular-nums">
              {data.todayCalorieLogs.length} mục
            </span>
          </div>

          {data.todayCalorieLogs.length === 0 && data.todayWaterLogs.length === 0 ? (
            <p className="p-6 text-center text-xs text-[#6B7280] dark:text-[#94A3B8]">
              Chưa có dữ liệu
            </p>
          ) : (
            <div className="divide-y divide-[#F3F4F6] dark:divide-[#334155]">
              {data.todayCalorieLogs.map((log) => (
                <div key={log.id} className="px-4 py-2.5 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {log.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={log.image_url}
                        alt={log.title}
                        className="w-10 h-10 rounded-lg object-cover border border-[#E5E7EB] dark:border-[#334155] shrink-0"
                      />
                    ) : (
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          log.type === 'burn'
                            ? 'bg-[#FFFBEB] dark:bg-[#451A03] text-[#D97706]'
                            : 'bg-[#ECFDF5] dark:bg-[#064E3B] text-[#059669]'
                        }`}
                      >
                        {log.type === 'burn' ? (
                          <Flame className="w-4 h-4" />
                        ) : (
                          <Utensils className="w-4 h-4" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{log.title}</p>
                      {log.type === 'intake' && (log.protein_g > 0 || log.carbs_g > 0 || log.fat_g > 0) && (
                        <p className="text-[11px] text-[#6B7280] dark:text-[#94A3B8] tabular-nums">
                          P {log.protein_g}g • C {log.carbs_g}g • F {log.fat_g}g
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span
                      className={`text-xs font-bold ${
                        log.type === 'burn' ? 'text-[#D97706]' : 'text-[#059669]'
                      }`}
                    >
                      {log.type === 'burn' ? '-' : '+'}
                      {log.calories} kcal
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteLog('calorie', log.id)}
                      aria-label="Xóa"
                      className="w-7 h-7 rounded-lg text-[#9CA3AF] hover:text-[#DC2626] flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {data.todayWaterLogs.map((w) => (
                <div key={w.id} className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5 text-[#0284C7]">
                    <Droplets className="w-4 h-4" />
                    <span className="font-medium">Nước lọc</span>
                  </div>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="font-semibold text-[#0284C7]">+{w.amount_ml}ml</span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteLog('water', w.id)}
                      aria-label="Xóa nước"
                      className="w-7 h-7 rounded-lg text-[#9CA3AF] hover:text-[#DC2626] flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Editable AI Scan Confirm Sheet */}
      {aiDraft && (
        <div
          onClick={() => setAiDraft(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,20px)+12px)] sm:p-4 bg-black/55 backdrop-blur-[2px]"
        >
          <form
            onSubmit={handleConfirmAiMeal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#0B1215] border-t sm:border border-[#E5E7EB] dark:border-[#334155] rounded-t-3xl sm:rounded-2xl px-5 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:p-5 shadow-2xl space-y-3.5 max-h-full overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Xác nhận món AI</h3>
              <button type="button" onClick={() => setAiDraft(null)} className="w-9 h-9 rounded-full bg-[#F3F4F6] dark:bg-[#1E293B] flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>

            {aiDraft.previewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={aiDraft.previewUrl}
                alt={aiDraft.dish_name}
                className="w-full h-40 object-cover rounded-xl border border-[#E5E7EB] dark:border-[#334155]"
              />
            )}

            <input
              type="text"
              value={aiDraft.dish_name}
              onChange={(e) => setAiDraft((d) => d && { ...d, dish_name: e.target.value })}
              placeholder="Tên món"
              required
              className="w-full h-11 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm"
            />

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">
                  Calo (kcal)
                </label>
                <input
                  type="number"
                  min={0}
                  value={aiDraft.calories}
                  onChange={(e) => setAiDraft((d) => d && { ...d, calories: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">
                  Khối lượng (g)
                </label>
                <input
                  type="number"
                  min={0}
                  value={aiDraft.estimated_grams}
                  onChange={(e) => setAiDraft((d) => d && { ...d, estimated_grams: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">
                  Protein (g)
                </label>
                <input
                  type="number"
                  min={0}
                  value={aiDraft.protein_g}
                  onChange={(e) => setAiDraft((d) => d && { ...d, protein_g: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">
                  Carbs (g)
                </label>
                <input
                  type="number"
                  min={0}
                  value={aiDraft.carbs_g}
                  onChange={(e) => setAiDraft((d) => d && { ...d, carbs_g: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">
                  Fat (g)
                </label>
                <input
                  type="number"
                  min={0}
                  value={aiDraft.fat_g}
                  onChange={(e) => setAiDraft((d) => d && { ...d, fat_g: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-xs tabular-nums"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingEntry}
              className="w-full h-11 rounded-xl bg-[#059669] text-white text-sm font-semibold"
            >
              {savingEntry ? 'Đang lưu...' : 'Lưu bữa ăn'}
            </button>
          </form>
        </div>
      )}

      {/* Manual Meal / Exercise Entry Sheet */}
      {manualOpen && (
        <div
          onClick={() => setManualOpen(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,20px)+12px)] sm:p-4 bg-black/55 backdrop-blur-[2px]"
        >
          <form
            onSubmit={handleSaveManual}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#0B1215] border-t sm:border border-[#E5E7EB] dark:border-[#334155] rounded-t-3xl sm:rounded-2xl px-5 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:p-5 shadow-2xl space-y-3.5 max-h-full overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Thêm mục calo</h3>
              <button type="button" onClick={() => setManualOpen(false)} className="w-9 h-9 rounded-full bg-[#F3F4F6] dark:bg-[#1E293B] flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-[#F3F4F6] dark:bg-[#1E293B] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setManualType('intake')}
                className={`h-9 rounded-lg text-xs font-semibold ${
                  manualType === 'intake' ? 'bg-white dark:bg-[#0F172A] text-[#059669]' : 'text-[#6B7280]'
                }`}
              >
                Ăn uống
              </button>
              <button
                type="button"
                onClick={() => setManualType('burn')}
                className={`h-9 rounded-lg text-xs font-semibold ${
                  manualType === 'burn' ? 'bg-white dark:bg-[#0F172A] text-[#D97706]' : 'text-[#6B7280]'
                }`}
              >
                Tập luyện
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(manualType === 'intake' ? QUICK_FOOD_PRESETS : QUICK_BURN_PRESETS).map((p) => (
                <button
                  key={p.title}
                  type="button"
                  onClick={() => {
                    setManTitle(p.title);
                    setManCal(String(p.calories));
                    if (manualType === 'intake') {
                      setManP(String(p.protein_g ?? 0));
                      setManC(String(p.carbs_g ?? 0));
                      setManF(String(p.fat_g ?? 0));
                    }
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#F8F9FA] dark:bg-[#1E293B] border border-[#E5E7EB] dark:border-[#334155] text-[11px] font-medium"
                >
                  {p.title} • {p.calories}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={manTitle}
              onChange={(e) => setManTitle(e.target.value)}
              placeholder={manualType === 'intake' ? 'Tên món ăn' : 'Hoạt động (VD: Chạy bộ)'}
              required
              className="w-full h-11 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm"
            />
            <input
              type="number"
              min={1}
              value={manCal}
              onChange={(e) => setManCal(e.target.value)}
              placeholder="Số kcal"
              required
              className="w-full h-11 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm tabular-nums"
            />

            {manualType === 'intake' && (
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  min={0}
                  value={manP}
                  onChange={(e) => setManP(e.target.value)}
                  placeholder="P (g)"
                  className="h-10 px-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-xs tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  value={manC}
                  onChange={(e) => setManC(e.target.value)}
                  placeholder="C (g)"
                  className="h-10 px-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-xs tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  value={manF}
                  onChange={(e) => setManF(e.target.value)}
                  placeholder="F (g)"
                  className="h-10 px-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-xs tabular-nums"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={savingEntry}
              className="w-full h-11 rounded-xl bg-[#059669] text-white text-sm font-semibold"
            >
              {savingEntry ? 'Đang lưu...' : 'Lưu'}
            </button>
          </form>
        </div>
      )}

      {/* Health Profile Settings & Wipe Data Modal */}
      {settingsOpen && (
        <div
          onClick={() => setSettingsOpen(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,20px)+12px)] sm:p-4 bg-black/55 backdrop-blur-[2px]"
        >
          <form
            onSubmit={handleSaveProfile}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#0B1215] border-t sm:border border-[#E5E7EB] dark:border-[#334155] rounded-t-3xl sm:rounded-2xl px-5 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:p-5 shadow-2xl space-y-3.5 max-h-full overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Chỉ số cơ thể &amp; Mục tiêu</h3>
              <button type="button" onClick={() => setSettingsOpen(false)} className="w-9 h-9 rounded-full bg-[#F3F4F6] dark:bg-[#1E293B] flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">Cao (cm)</label>
                <input
                  type="number"
                  step="0.5"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">Hiện tại (kg)</label>
                <input
                  type="number"
                  step="0.1"
                  value={curWeight}
                  onChange={(e) => setCurWeight(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">Mục tiêu (kg)</label>
                <input
                  type="number"
                  step="0.1"
                  value={targetWeight}
                  onChange={(e) => setTargetWeight(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">Tuổi</label>
                <input
                  type="number"
                  min={10}
                  max={110}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">Giới tính</label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as HealthGender)}
                  className="w-full h-10 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm"
                >
                  <option value="male">Nam</option>
                  <option value="female">Nữ</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">Vận động</label>
              <select
                value={activity}
                onChange={(e) => setActivity(e.target.value as ActivityLevel)}
                className="w-full h-10 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm"
              >
                {ACTIVITY_LABELS.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-xl bg-[#F8F9FA] dark:bg-[#0F172A] border border-[#E5E7EB] dark:border-[#334155] p-3 text-xs tabular-nums flex items-center justify-between">
              <span>BMR {previewBmr} • TDEE {previewTdee}</span>
              <button
                type="button"
                onClick={() => setGoalInput(String(previewSuggestedGoal))}
                className="font-semibold text-[#059669]"
              >
                Gợi ý {previewSuggestedGoal} kcal
              </button>
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">
                Mục tiêu calo/ngày (tối thiểu {SAFE_DAILY_CALORIE_FLOOR} kcal)
              </label>
              <input
                type="number"
                min={SAFE_DAILY_CALORIE_FLOOR}
                max={8000}
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                placeholder={String(previewSuggestedGoal)}
                className="w-full h-10 px-3 rounded-xl border border-[#E5E7EB] dark:border-[#334155] bg-[#F8F9FA] dark:bg-[#0F172A] text-sm tabular-nums"
              />
            </div>

            <label className="flex items-center justify-between text-xs font-medium cursor-pointer">
              <span>Bù trừ calo vượt hôm qua (Rollover)</span>
              <input
                type="checkbox"
                checked={rolloverOn}
                onChange={(e) => setRolloverOn(e.target.checked)}
                className="w-4 h-4 accent-[#059669]"
              />
            </label>

            <button
              type="submit"
              disabled={savingProfile}
              className="w-full h-11 rounded-xl bg-[#059669] text-white text-sm font-semibold"
            >
              {savingProfile ? 'Đang lưu...' : 'Lưu chỉ số'}
            </button>

            <div className="pt-2 border-t border-[#E5E7EB] dark:border-[#334155]">
              {!confirmWipe ? (
                <button
                  type="button"
                  onClick={() => setConfirmWipe(true)}
                  className="w-full h-10 rounded-xl text-xs font-semibold text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-[#450A0A]"
                >
                  Xóa toàn bộ dữ liệu sức khỏe
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmWipe(false)}
                    className="flex-1 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#334155] text-xs font-semibold"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={wiping}
                    onClick={() => void handleWipeAll()}
                    className="flex-1 h-10 rounded-xl bg-[#DC2626] text-white text-xs font-semibold"
                  >
                    {wiping ? 'Đang xóa...' : 'Xóa vĩnh viễn'}
                  </button>
                </div>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
