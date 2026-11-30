'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Flame,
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
import {
  DEFAULT_COACH_PHRASES,
  type ActivityLevel,
  type CoachMood,
  type HealthBootstrapPayload,
  type HealthGender,
} from '@/lib/healthTypes';
import { compressMealPhotoWebp } from '@/lib/mealPhotoClient';
import { haptic } from '@/lib/offlineQueue';
import { setInMemorySigningKey, signedFetch } from '@/lib/requestSigner';
import { addDaysToVnDateStr, formatIsoToVn } from '@/lib/time';
import { HealthCoachSettings } from './HealthCoachSettings';
import { HealthConsentModal } from './HealthConsentModal';
import { LoginScreen } from './LoginScreen';
import { WeightChart } from './WeightChart';

const CoachCharacter3D = dynamic(
  () => import('./CoachCharacter3D').then((m) => m.CoachCharacter3D),
  {
    ssr: false,
    loading: () => (
      <div className="h-[250px] flex items-center justify-center text-xs text-[#71717A]">
        Đang tải Coach 3D...
      </div>
    ),
  },
);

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

function formatShortTime(iso: string): string {
  const vn = formatIsoToVn(iso);
  const parts = vn.split(' ');
  return parts.length >= 2 ? parts[1].slice(0, 5) : vn;
}

function formatDateBadge(dateStr: string, todayStr: string): string {
  if (dateStr === todayStr) return 'Hôm nay';
  const yest = addDaysToVnDateStr(todayStr, -1);
  if (dateStr === yest) return 'Hôm qua';
  const [, mm, dd] = dateStr.split('-');
  return `${dd}/${mm}`;
}

export function HealthHub({ initialAuthed }: { initialAuthed: boolean }) {
  const router = useRouter();
  const [authed, setAuthed] = useState(initialAuthed);
  const [checkingSession, setCheckingSession] = useState(!initialAuthed);
  const [darkMode, setDarkMode] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [consentSaving, setConsentSaving] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'metrics' | 'coach'>('metrics');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualType, setManualType] = useState<'intake' | 'burn'>('intake');
  const [weightFormOpen, setWeightFormOpen] = useState(false);
  const [speechTriggerKey, setSpeechTriggerKey] = useState(0);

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

  // Settings metrics form state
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

  const bootstrapUrl = authed
    ? selectedDate
      ? `/api/health/bootstrap?date=${encodeURIComponent(selectedDate)}`
      : '/api/health/bootstrap'
    : null;

  const { data, isLoading, mutate } = useSWR<HealthBootstrapPayload | null>(
    bootstrapUrl,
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

  const coachState = useMemo<{ mood: CoachMood; phrase: string }>(() => {
    const dict = data?.profile?.coach_phrases || DEFAULT_COACH_PHRASES;
    let mood: CoachMood = 'on_track';

    if (data) {
      const weightIncreased =
        data.weightLogs.length >= 2 &&
        data.weightLogs[0].weight_kg > data.weightLogs[1].weight_kg + 0.05;

      if (data.remainingKcal < 0) {
        mood = 'over_calories';
      } else if (weightIncreased) {
        mood = 'weight_up';
      } else if (data.selectedDate === data.todayDate && data.todayCalorieLogs.length === 0) {
        mood = 'lazy_log';
      }
    }

    const pool = dict[mood]?.length ? dict[mood] : DEFAULT_COACH_PHRASES[mood];
    const seed = (data?.todayCalorieLogs.length || 0) + (data?.weightLogs.length || 0);
    const phrase = pool[seed % pool.length] || DEFAULT_COACH_PHRASES.on_track[0];
    return { mood, phrase };
  }, [data]);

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
      body: JSON.stringify({
        kind: 'water',
        amount_ml: 250,
        logged_date: data?.selectedDate,
      }),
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
      setWeightFormOpen(false);
      await mutate();
      setSpeechTriggerKey((k) => k + 1);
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
          logged_date: data?.selectedDate,
        }),
      });
      if (res.ok) {
        setAiDraft(null);
        await mutate();
        setSpeechTriggerKey((k) => k + 1);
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
          logged_date: data?.selectedDate,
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
        setSpeechTriggerKey((k) => k + 1);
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
      <div className="min-h-screen w-full bg-[#FAFAFA] dark:bg-[#09090B] flex items-center justify-center">
        <div className="w-7 h-7 border-2 border-[#10B981] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="min-h-screen w-full bg-[#FAFAFA] dark:bg-[#09090B]">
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
      <div className="min-h-screen w-full bg-[#FAFAFA] dark:bg-[#09090B] flex items-center justify-center">
        <div className="w-7 h-7 border-2 border-[#10B981] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!data) return null;

  const needsConsent = !data.profile?.health_privacy_accepted_at;
  const activeWeight = data.profile?.current_weight_kg || data.weightLogs[0]?.weight_kg || 0;
  const targetW = data.profile?.target_weight_kg || 0;
  const activeHeight = data.profile?.height_cm || 0;
  const bmiInfo = computeBmi(activeWeight, activeHeight);
  const weightDelta =
    activeWeight > 0 && targetW > 0 ? Math.round((targetW - activeWeight) * 10) / 10 : null;

  const ringBudget = Math.max(1, data.effectiveDailyGoal + data.todayBurnKcal);
  const progressRatio = Math.min(1, data.todayIntakeKcal / ringBudget);
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progressRatio);
  const isOverBudget = data.remainingKcal < 0;
  const isNearLimit = !isOverBudget && data.remainingKcal <= data.effectiveDailyGoal * 0.15;
  const ringStroke = isOverBudget ? '#F43F5E' : isNearLimit ? '#F59E0B' : '#10B981';

  // Daily Macro Targets (25% Protein, 45% Carbs, 30% Fat)
  const targetP = Math.max(40, Math.round((data.effectiveDailyGoal * 0.25) / 4));
  const targetC = Math.max(80, Math.round((data.effectiveDailyGoal * 0.45) / 4));
  const targetF = Math.max(25, Math.round((data.effectiveDailyGoal * 0.3) / 9));

  const waterSegments = 8;
  const filledWaterSegments = Math.min(waterSegments, Math.floor(data.todayWaterMl / 250));
  const canGoNextDate = data.selectedDate < data.todayDate;

  return (
    <div className="min-h-screen w-full bg-[#FAFAFA] dark:bg-[#09090B] text-[#18181B] dark:text-[#FAFAFA]">
      {needsConsent && (
        <HealthConsentModal
          saving={consentSaving}
          onAccept={handleAcceptConsent}
          onBackToChores={() => router.push('/?hub=chores')}
        />
      )}

      {/* Top Bar: ← Việc nhà | < Hôm nay > | ⚙️ Cài đặt */}
      <header className="sticky top-0 z-40 bg-[#FAFAFA]/90 dark:bg-[#09090B]/90 backdrop-blur-md border-b border-[#E4E4E7] dark:border-white/[0.07] px-4 pt-[calc(env(safe-area-inset-top,16px)+10px)] pb-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              haptic(10);
              router.push('/?hub=chores');
            }}
            className="h-9 px-3 rounded-full bg-white dark:bg-[#111114] border border-[#E4E4E7] dark:border-white/[0.08] text-xs font-semibold inline-flex items-center gap-1.5 hover:border-[#10B981] transition shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#10B981]" />
            <span>Việc nhà</span>
          </button>

          {/* Date Switcher */}
          <div className="inline-flex items-center gap-1 rounded-full bg-white dark:bg-[#111114] border border-[#E4E4E7] dark:border-white/[0.08] px-1.5 py-1 text-xs font-semibold tabular-nums">
            <button
              type="button"
              onClick={() => setSelectedDate(addDaysToVnDateStr(data.selectedDate, -1))}
              aria-label="Ngày trước"
              className="w-7 h-7 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 min-w-[68px] text-center">
              {formatDateBadge(data.selectedDate, data.todayDate)}
            </span>
            <button
              type="button"
              disabled={!canGoNextDate}
              onClick={() =>
                canGoNextDate && setSelectedDate(addDaysToVnDateStr(data.selectedDate, 1))
              }
              aria-label="Ngày sau"
              className="w-7 h-7 rounded-full hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 flex items-center justify-center"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSettingsTab('metrics');
                setSettingsOpen(true);
              }}
              aria-label="Cài đặt"
              className="h-9 px-3 rounded-full bg-white dark:bg-[#111114] border border-[#E4E4E7] dark:border-white/[0.08] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cài đặt</span>
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Giao diện"
              className="w-9 h-9 rounded-full bg-white dark:bg-[#111114] border border-[#E4E4E7] dark:border-white/[0.08] flex items-center justify-center"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Đăng xuất"
              className="w-9 h-9 rounded-full bg-white dark:bg-[#111114] border border-[#E4E4E7] dark:border-white/[0.08] flex items-center justify-center text-[#71717A] hover:text-[#F43F5E]"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-4 pb-32 space-y-3.5">
        {scanError && (
          <div className="rounded-2xl bg-[#F43F5E]/10 border border-[#F43F5E]/30 px-4 py-3 text-xs font-medium text-[#F43F5E] flex items-center justify-between gap-2">
            <span>{scanError}</span>
            <button type="button" onClick={() => setScanError(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* HERO BENTO BLOCK (Split 2-Column) */}
        <section className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
          {/* Left: Precision Calorie Ring + 3 Hairline Macro Bars + Compact Strip */}
          <div className="md:col-span-7 bg-white dark:bg-[#111114] border border-[#E4E4E7] dark:border-white/[0.07] rounded-3xl p-5 flex flex-col justify-between gap-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                  {isOverBudget ? 'Vượt ngân sách' : 'Còn lại hôm nay'}
                </p>
                <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                  <span
                    className={`text-[44px] sm:text-[52px] font-bold tracking-[-0.03em] leading-none ${
                      isOverBudget
                        ? 'text-[#F43F5E]'
                        : isNearLimit
                          ? 'text-[#F59E0B]'
                          : 'text-[#18181B] dark:text-[#FAFAFA]'
                    }`}
                  >
                    {Math.abs(data.remainingKcal).toLocaleString('vi-VN')}
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">
                    kcal
                  </span>
                </div>
              </div>

              <div className="relative w-28 h-28 shrink-0">
                <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                  <circle
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    className="text-[#F4F4F5] dark:text-white/[0.06]"
                    strokeWidth="9"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke={ringStroke}
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                    className="transition-all duration-300"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
                  <span className="text-xs font-bold">
                    {Math.min(100, Math.round(progressRatio * 100))}%
                  </span>
                  <span className="text-[9px] uppercase tracking-wider text-[#71717A]">
                    Mục tiêu
                  </span>
                </div>
              </div>
            </div>

            {/* 3 Hairline Macro Progress Bars */}
            <div className="grid grid-cols-3 gap-3 tabular-nums">
              {[
                { label: 'Đạm P', cur: data.todayProteinG, max: targetP, color: 'bg-[#10B981]' },
                { label: 'Tinh bột C', cur: data.todayCarbsG, max: targetC, color: 'bg-[#F59E0B]' },
                { label: 'Béo F', cur: data.todayFatG, max: targetF, color: 'bg-[#38BDF8]' },
              ].map((m) => (
                <div key={m.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#71717A]">{m.label}</span>
                    <span className="font-bold">
                      {m.cur}/{m.max}g
                    </span>
                  </div>
                  <div className="h-1 rounded-full bg-[#F4F4F5] dark:bg-white/[0.07] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${m.color} transition-all duration-300`}
                      style={{ width: `${Math.min(100, Math.round((m.cur / m.max) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Compact Strip: Nạp / Đốt / Bù hôm qua */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E4E4E7] dark:border-white/[0.07] text-xs tabular-nums">
              <div className="flex items-center gap-4">
                <span>
                  <span className="text-[#71717A] mr-1">Nạp</span>
                  <strong className="font-bold">{data.todayIntakeKcal.toLocaleString('vi-VN')}</strong>
                </span>
                <span>
                  <span className="text-[#71717A] mr-1">Đốt</span>
                  <strong className="font-bold text-[#F59E0B]">
                    {data.todayBurnKcal.toLocaleString('vi-VN')}
                  </strong>
                </span>
                <span>
                  <span className="text-[#71717A] mr-1">Chuẩn</span>
                  <strong className="font-bold">{data.effectiveDailyGoal.toLocaleString('vi-VN')}</strong>
                </span>
              </div>

              {data.rolloverDeduction > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#F59E0B]/15 text-[#F59E0B] text-[11px] font-semibold">
                  Bù hôm qua: -{data.rolloverDeduction}
                </span>
              )}
            </div>
          </div>

          {/* Right: Interactive 3D Talking Coach */}
          <div className="md:col-span-5 bg-white dark:bg-[#111114] border border-[#E4E4E7] dark:border-white/[0.07] rounded-3xl p-4">
            <CoachCharacter3D
              mood={coachState.mood}
              phrase={coachState.phrase}
              appearance={data.profile?.coach_appearance}
              customGlbUrl={data.profile?.custom_coach_glb_url}
              speechTriggerKey={speechTriggerKey}
              darkMode={darkMode}
            />
          </div>
        </section>

        {/* MIDDLE BENTO ROW (2 Equal Tiles) */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* Tile 1 — Cân nặng & BMI */}
          <div className="bg-white dark:bg-[#111114] border border-[#E4E4E7] dark:border-white/[0.07] rounded-3xl p-4 space-y-3 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                  Cân nặng &amp; BMI
                </p>
                <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-bold tracking-tight">
                    {activeWeight > 0 ? `${activeWeight} kg` : 'Chưa có'}
                  </span>
                  {activeWeight > 0 && activeHeight > 0 && (
                    <span className={`text-xs font-semibold ${bmiInfo.tone}`}>
                      BMI {bmiInfo.bmi} • {bmiInfo.label}
                    </span>
                  )}
                </div>
                {weightDelta !== null && (
                  <p className="text-[11px] text-[#71717A] tabular-nums mt-0.5">
                    {weightDelta === 0
                      ? 'Đạt mục tiêu'
                      : `Cách mục tiêu ${weightDelta > 0 ? '+' : ''}${weightDelta} kg`}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setWeightFormOpen((v) => !v)}
                className="h-8 px-3 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-xs font-semibold inline-flex items-center gap-1 shrink-0"
              >
                <Scale className="w-3.5 h-3.5 text-[#10B981]" />+ Cân
              </button>
            </div>

            {weightFormOpen && (
              <form onSubmit={handleQuickWeight} className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.1"
                  min={20}
                  max={350}
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  placeholder="Nhập kg..."
                  autoFocus
                  className="flex-1 h-9 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-xs tabular-nums"
                />
                <button
                  type="submit"
                  disabled={savingWeight}
                  className="h-9 px-3.5 rounded-xl bg-[#10B981] text-white text-xs font-semibold"
                >
                  {savingWeight ? '...' : 'Lưu'}
                </button>
              </form>
            )}

            <WeightChart
              logs={data.weightLogs}
              targetWeightKg={data.profile?.target_weight_kg ?? null}
            />
          </div>

          {/* Tile 2 — Nước & Vận động */}
          <div className="bg-white dark:bg-[#111114] border border-[#E4E4E7] dark:border-white/[0.07] rounded-3xl p-4 space-y-4 flex flex-col justify-between">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                    Nước uống
                  </p>
                  <p className="text-xl font-bold tabular-nums mt-0.5">
                    {data.todayWaterMl.toLocaleString('vi-VN')}{' '}
                    <span className="text-xs font-normal text-[#71717A]">/ 2.000 ml</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleQuickWater()}
                  className="h-9 px-3 rounded-full bg-[#38BDF8]/15 text-[#0284C7] dark:text-[#38BDF8] text-xs font-semibold inline-flex items-center gap-1 active:scale-95 transition"
                >
                  <Droplets className="w-3.5 h-3.5" />
                  +250ml
                </button>
              </div>

              {/* Segmented 8-Bar Water Meter */}
              <div className="grid grid-cols-8 gap-1.5 pt-1">
                {Array.from({ length: waterSegments }).map((_, idx) => (
                  <div
                    key={idx}
                    className={`h-2.5 rounded-full transition-colors ${
                      idx < filledWaterSegments
                        ? 'bg-[#38BDF8]'
                        : 'bg-[#F4F4F5] dark:bg-white/[0.07]'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-[#E4E4E7] dark:border-white/[0.07] flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                  Vận động
                </p>
                <p className="text-lg font-bold tabular-nums text-[#F59E0B] mt-0.5">
                  -{data.todayBurnKcal.toLocaleString('vi-VN')}{' '}
                  <span className="text-xs font-normal text-[#71717A]">kcal</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setManualType('burn');
                  setManualOpen(true);
                }}
                className="h-9 px-3 rounded-full bg-[#F59E0B]/15 text-[#D97706] dark:text-[#F59E0B] text-xs font-semibold inline-flex items-center gap-1"
              >
                <Flame className="w-3.5 h-3.5" />+ Tập
              </button>
            </div>
          </div>
        </section>

        {/* BOTTOM TIMELINE: Nhật ký hôm nay */}
        <section className="bg-white dark:bg-[#111114] border border-[#E4E4E7] dark:border-white/[0.07] rounded-3xl overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between border-b border-[#E4E4E7] dark:border-white/[0.07]">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#71717A]">
              Nhật ký hôm nay
            </h2>
            <span className="text-[11px] text-[#71717A] tabular-nums">
              {data.todayCalorieLogs.length + data.todayWaterLogs.length} mục
            </span>
          </div>

          {data.todayCalorieLogs.length === 0 && data.todayWaterLogs.length === 0 ? (
            <p className="p-6 text-center text-xs text-[#71717A]">Chưa có dữ liệu</p>
          ) : (
            <div className="divide-y divide-[#F4F4F5] dark:divide-white/[0.05]">
              {data.todayCalorieLogs.map((log) => (
                <div key={log.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {log.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={log.image_url}
                        alt={log.title}
                        className="w-10 h-10 rounded-xl object-cover shrink-0 bg-[#F4F4F5] dark:bg-white/5"
                      />
                    ) : (
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          log.type === 'burn'
                            ? 'bg-[#F59E0B]/15 text-[#F59E0B]'
                            : 'bg-[#10B981]/15 text-[#10B981]'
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
                      <p className="text-[11px] text-[#71717A] tabular-nums">
                        {formatShortTime(log.created_at)}
                        {log.type === 'intake' && (log.protein_g > 0 || log.carbs_g > 0 || log.fat_g > 0)
                          ? ` • P${log.protein_g} C${log.carbs_g} F${log.fat_g}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span
                      className={`text-sm font-bold ${
                        log.type === 'burn' ? 'text-[#F59E0B]' : 'text-[#18181B] dark:text-[#FAFAFA]'
                      }`}
                    >
                      {log.type === 'burn' ? '-' : '+'}
                      {log.calories} kcal
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteLog('calorie', log.id)}
                      aria-label="Xóa"
                      className="w-7 h-7 rounded-lg text-[#71717A] hover:text-[#F43F5E] flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {data.todayWaterLogs.map((w) => (
                <div key={w.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#38BDF8]/15 text-[#38BDF8] flex items-center justify-center shrink-0">
                      <Droplets className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold">Nước lọc</p>
                      <p className="text-[11px] text-[#71717A] tabular-nums">
                        {formatShortTime(w.created_at)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-sm font-bold text-[#38BDF8]">+{w.amount_ml} ml</span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteLog('water', w.id)}
                      aria-label="Xóa nước"
                      className="w-7 h-7 rounded-lg text-[#71717A] hover:text-[#F43F5E] flex items-center justify-center"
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

      {/* Floating Thumb-Zone Frosted Dock */}
      <div className="fixed bottom-0 inset-x-0 z-30 pb-[max(1rem,env(safe-area-inset-bottom))] px-4 pointer-events-none flex justify-center">
        <div className="pointer-events-auto flex items-center gap-2 p-1.5 rounded-full bg-white/85 dark:bg-[#111114]/85 backdrop-blur-xl border border-[#E4E4E7] dark:border-white/[0.1] shadow-xl">
          <button
            type="button"
            disabled={scanningAi}
            onClick={() => fileRef.current?.click()}
            className="h-11 px-5 rounded-full bg-[#10B981] hover:bg-[#059669] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 active:scale-[0.98] transition"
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
            className="h-11 px-4 rounded-full bg-[#F4F4F5] dark:bg-white/[0.08] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Nhập tay
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handlePickMealPhoto(e)}
            className="sr-only"
          />
        </div>
      </div>

      {/* Editable AI Scan Confirm Sheet */}
      {aiDraft && (
        <div
          onClick={() => setAiDraft(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,20px)+12px)] sm:p-4 bg-black/65 backdrop-blur-[2px]"
        >
          <form
            onSubmit={handleConfirmAiMeal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#111114] border-t sm:border border-[#E4E4E7] dark:border-white/10 rounded-t-3xl sm:rounded-2xl px-5 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:p-5 shadow-2xl space-y-3.5 max-h-full overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Xác nhận món AI</h3>
              <button
                type="button"
                onClick={() => setAiDraft(null)}
                className="w-9 h-9 rounded-full bg-[#F4F4F5] dark:bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {aiDraft.previewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={aiDraft.previewUrl}
                alt={aiDraft.dish_name}
                className="w-full h-40 object-cover rounded-xl border border-[#E4E4E7] dark:border-white/10"
              />
            )}

            <input
              type="text"
              value={aiDraft.dish_name}
              onChange={(e) => setAiDraft((d) => d && { ...d, dish_name: e.target.value })}
              placeholder="Tên món"
              required
              className="w-full h-11 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm"
            />

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                  Calo (kcal)
                </label>
                <input
                  type="number"
                  min={0}
                  value={aiDraft.calories}
                  onChange={(e) => setAiDraft((d) => d && { ...d, calories: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                  Khối lượng (g/ml)
                </label>
                <input
                  type="number"
                  min={0}
                  value={aiDraft.estimated_grams}
                  onChange={(e) => setAiDraft((d) => d && { ...d, estimated_grams: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                  Đạm P (g)
                </label>
                <input
                  type="number"
                  min={0}
                  value={aiDraft.protein_g}
                  onChange={(e) => setAiDraft((d) => d && { ...d, protein_g: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                  Tinh bột C (g)
                </label>
                <input
                  type="number"
                  min={0}
                  value={aiDraft.carbs_g}
                  onChange={(e) => setAiDraft((d) => d && { ...d, carbs_g: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                  Béo F (g)
                </label>
                <input
                  type="number"
                  min={0}
                  value={aiDraft.fat_g}
                  onChange={(e) => setAiDraft((d) => d && { ...d, fat_g: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-xs tabular-nums"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingEntry}
              className="w-full h-11 rounded-xl bg-[#10B981] text-white text-sm font-semibold"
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
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,20px)+12px)] sm:p-4 bg-black/65 backdrop-blur-[2px]"
        >
          <form
            onSubmit={handleSaveManual}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#111114] border-t sm:border border-[#E4E4E7] dark:border-white/10 rounded-t-3xl sm:rounded-2xl px-5 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:p-5 shadow-2xl space-y-3.5 max-h-full overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Thêm mục calo</h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="w-9 h-9 rounded-full bg-[#F4F4F5] dark:bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-[#F4F4F5] dark:bg-white/[0.06] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setManualType('intake')}
                className={`h-9 rounded-lg text-xs font-semibold ${
                  manualType === 'intake'
                    ? 'bg-white dark:bg-[#1E1E24] text-[#10B981]'
                    : 'text-[#71717A]'
                }`}
              >
                Ăn uống
              </button>
              <button
                type="button"
                onClick={() => setManualType('burn')}
                className={`h-9 rounded-lg text-xs font-semibold ${
                  manualType === 'burn'
                    ? 'bg-white dark:bg-[#1E1E24] text-[#F59E0B]'
                    : 'text-[#71717A]'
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
                  className="px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-white/10 text-[11px] font-medium"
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
              className="w-full h-11 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm"
            />
            <input
              type="number"
              min={1}
              value={manCal}
              onChange={(e) => setManCal(e.target.value)}
              placeholder="Số kcal"
              required
              className="w-full h-11 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm tabular-nums"
            />

            {manualType === 'intake' && (
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  min={0}
                  value={manP}
                  onChange={(e) => setManP(e.target.value)}
                  placeholder="P (g)"
                  className="h-10 px-2.5 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-xs tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  value={manC}
                  onChange={(e) => setManC(e.target.value)}
                  placeholder="C (g)"
                  className="h-10 px-2.5 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-xs tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  value={manF}
                  onChange={(e) => setManF(e.target.value)}
                  placeholder="F (g)"
                  className="h-10 px-2.5 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-xs tabular-nums"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={savingEntry}
              className="w-full h-11 rounded-xl bg-[#10B981] text-white text-sm font-semibold"
            >
              {savingEntry ? 'Đang lưu...' : 'Lưu'}
            </button>
          </form>
        </div>
      )}

      {/* Settings Drawer: Body Metrics + Coach 3D Studio + Wipe Data */}
      {settingsOpen && (
        <div
          onClick={() => setSettingsOpen(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,20px)+12px)] sm:p-4 bg-black/65 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#111114] border-t sm:border border-[#E4E4E7] dark:border-white/10 rounded-t-3xl sm:rounded-2xl px-5 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:p-5 shadow-2xl space-y-4 max-h-full overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Cài đặt /health</h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="w-9 h-9 rounded-full bg-[#F4F4F5] dark:bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 bg-[#F4F4F5] dark:bg-white/[0.06] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setSettingsTab('metrics')}
                className={`h-9 rounded-lg text-xs font-semibold ${
                  settingsTab === 'metrics'
                    ? 'bg-white dark:bg-[#1E1E24] text-[#10B981]'
                    : 'text-[#71717A]'
                }`}
              >
                Chỉ số cơ thể
              </button>
              <button
                type="button"
                onClick={() => setSettingsTab('coach')}
                className={`h-9 rounded-lg text-xs font-semibold ${
                  settingsTab === 'coach'
                    ? 'bg-white dark:bg-[#1E1E24] text-[#10B981]'
                    : 'text-[#71717A]'
                }`}
              >
                Coach 3D &amp; Thoại
              </button>
            </div>

            {settingsTab === 'coach' ? (
              <HealthCoachSettings
                initialAppearance={data.profile?.coach_appearance}
                initialPhrases={data.profile?.coach_phrases}
                customGlbUrl={data.profile?.custom_coach_glb_url}
                onSaved={async () => {
                  await mutate();
                }}
              />
            ) : (
              <form onSubmit={handleSaveProfile} className="space-y-3.5">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                      Cao (cm)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={heightCm}
                      onChange={(e) => setHeightCm(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                      Hiện tại (kg)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={curWeight}
                      onChange={(e) => setCurWeight(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                      Mục tiêu (kg)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={targetWeight}
                      onChange={(e) => setTargetWeight(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                      Tuổi
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={110}
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                      Giới tính
                    </label>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value as HealthGender)}
                      className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm"
                    >
                      <option value="male">Nam</option>
                      <option value="female">Nữ</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                    Vận động
                  </label>
                  <select
                    value={activity}
                    onChange={(e) => setActivity(e.target.value as ActivityLevel)}
                    className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm"
                  >
                    {ACTIVITY_LABELS.map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-white/10 p-3 text-xs tabular-nums flex items-center justify-between">
                  <span>
                    BMR {previewBmr} • TDEE {previewTdee}
                  </span>
                  <button
                    type="button"
                    onClick={() => setGoalInput(String(previewSuggestedGoal))}
                    className="font-semibold text-[#10B981]"
                  >
                    Gợi ý {previewSuggestedGoal} kcal
                  </button>
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                    Mục tiêu calo/ngày (tối thiểu {SAFE_DAILY_CALORIE_FLOOR} kcal)
                  </label>
                  <input
                    type="number"
                    min={SAFE_DAILY_CALORIE_FLOOR}
                    max={8000}
                    value={goalInput}
                    onChange={(e) => setGoalInput(e.target.value)}
                    placeholder={String(previewSuggestedGoal)}
                    className="w-full h-10 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-sm tabular-nums"
                  />
                </div>

                <label className="flex items-center justify-between text-xs font-medium cursor-pointer">
                  <span>Bù trừ calo vượt hôm qua (Rollover)</span>
                  <input
                    type="checkbox"
                    checked={rolloverOn}
                    onChange={(e) => setRolloverOn(e.target.checked)}
                    className="w-4 h-4 accent-[#10B981]"
                  />
                </label>

                <button
                  type="submit"
                  disabled={savingProfile}
                  className="w-full h-11 rounded-xl bg-[#10B981] text-white text-sm font-semibold"
                >
                  {savingProfile ? 'Đang lưu...' : 'Lưu chỉ số'}
                </button>

                <div className="pt-2 border-t border-[#E4E4E7] dark:border-white/10">
                  {!confirmWipe ? (
                    <button
                      type="button"
                      onClick={() => setConfirmWipe(true)}
                      className="w-full h-10 rounded-xl text-xs font-semibold text-[#F43F5E] hover:bg-[#F43F5E]/10"
                    >
                      Xóa toàn bộ dữ liệu sức khỏe
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmWipe(false)}
                        className="flex-1 h-10 rounded-xl border border-[#E4E4E7] dark:border-white/10 text-xs font-semibold"
                      >
                        Hủy
                      </button>
                      <button
                        type="button"
                        disabled={wiping}
                        onClick={() => void handleWipeAll()}
                        className="flex-1 h-10 rounded-xl bg-[#F43F5E] text-white text-xs font-semibold"
                      >
                        {wiping ? 'Đang xóa...' : 'Xóa vĩnh viễn'}
                      </button>
                    </div>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
