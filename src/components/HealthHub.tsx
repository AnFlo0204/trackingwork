'use client';

import dynamic from 'next/dynamic';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Flame,
  Loader2,
  LogOut,
  Moon,
  Pencil,
  Plus,
  Scale,
  Settings,
  Sparkles,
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
  DEFAULT_COACH_APPEARANCE,
  DEFAULT_COACH_PHRASES,
  DEFAULT_GLOBAL_COACH_CONFIG,
  type ActivityLevel,
  type CalorieLogItem,
  type CoachMood,
  type FrequentMealItem,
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

const CoachCharacter3D = dynamic(() => import('./CoachCharacter3D'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[296px] items-center justify-center rounded-[22px] border border-white/[0.07] bg-[#111114] text-xs text-zinc-500">
      Đang tải Coach 3D...
    </div>
  ),
});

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

const DEFAULT_QUICK_MEALS: FrequentMealItem[] = [
  { title: 'Cơm trắng (1 chén)', calories: 200, protein_g: 4, carbs_g: 44, fat_g: 0, count: 0 },
  { title: 'Phở bò', calories: 450, protein_g: 25, carbs_g: 55, fat_g: 12, count: 0 },
  { title: 'Trứng luộc (1 quả)', calories: 75, protein_g: 6, carbs_g: 1, fat_g: 5, count: 0 },
  { title: 'Ức gà 150g', calories: 245, protein_g: 46, carbs_g: 0, fat_g: 5, count: 0 },
  { title: 'Cà phê sữa đá', calories: 160, protein_g: 3, carbs_g: 24, fat_g: 5, count: 0 },
];

const QUICK_BURN_PRESETS = [
  { title: 'Đi bộ 30p', calories: 130 },
  { title: 'Chạy bộ 30p', calories: 280 },
  { title: 'Tập tạ 45p', calories: 220 },
  { title: 'Đạp xe 30p', calories: 240 },
];

function formatDateLabel(dateStr: string, todayStr: string): string {
  if (!dateStr || dateStr === todayStr) return 'Hôm nay';
  const yesterday = addDaysToVnDateStr(todayStr, -1);
  if (dateStr === yesterday) return 'Hôm qua';
  const [, m, d] = dateStr.split('-');
  return `${d}/${m}`;
}

export function HealthHub({ initialAuthed = true }: { initialAuthed?: boolean }) {
  const router = useRouter();
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [darkMode, setDarkMode] = useState<boolean>(true);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [authed, setAuthed] = useState<boolean>(initialAuthed);

  const swrKey = selectedDate
    ? `/api/health/bootstrap?date=${encodeURIComponent(selectedDate)}`
    : '/api/health/bootstrap';

  const { data, error, isLoading, mutate } = useSWR<HealthBootstrapPayload | null>(
    authed ? swrKey : null,
    healthFetcher,
    {
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  );

  // Sync theme with document root
  useEffect(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('tw-health-theme') : null;
    if (saved === 'light') setDarkMode(false);
    else if (saved === 'dark') setDarkMode(true);
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', darkMode);
      localStorage.setItem('tw-health-theme', darkMode ? 'dark' : 'light');
    }
  }, [darkMode]);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Consent state
  const [acceptingConsent, setAcceptingConsent] = useState(false);

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'body' | 'coach'>('body');
  const [manualModal, setManualModal] = useState<'intake' | 'burn' | 'weight' | null>(null);
  const [scanOpen, setScanOpen] = useState(false);

  // Inline edits (daily goal, target weight, latest weight, timeline rows)
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');
  const [editingTargetWeight, setEditingTargetWeight] = useState(false);
  const [targetWeightDraft, setTargetWeightDraft] = useState('');
  const [editingWeightId, setEditingWeightId] = useState<string | null>(null);
  const [weightInlineDraft, setWeightInlineDraft] = useState('');

  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [logDraft, setLogDraft] = useState({
    title: '',
    calories: '',
    protein_g: '',
    carbs_g: '',
    fat_g: '',
  });
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Manual entry form
  const [manualTitle, setManualTitle] = useState('');
  const [manualKcal, setManualKcal] = useState('');
  const [manualP, setManualP] = useState('');
  const [manualC, setManualC] = useState('');
  const [manualF, setManualF] = useState('');
  const [manualWeight, setManualWeight] = useState('');

  // AI Meal Scanner form
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [scanStoragePath, setScanStoragePath] = useState<string | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<{
    dish_name: string;
    estimated_grams: number;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
  } | null>(null);

  // Body profile settings form
  const [heightCm, setHeightCm] = useState('168');
  const [curWeight, setCurWeight] = useState('65');
  const [targetWeight, setTargetWeight] = useState('60');
  const [age, setAge] = useState('26');
  const [gender, setGender] = useState<HealthGender>('male');
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>('light');
  const [customGoal, setCustomGoal] = useState('');
  const [rolloverEnabled, setRolloverEnabled] = useState(true);
  const [savingBody, setSavingBody] = useState(false);
  const [wiping, setWiping] = useState(false);

  useEffect(() => {
    const p = data?.profile;
    if (!p) return;
    if (p.height_cm) setHeightCm(String(p.height_cm));
    if (p.current_weight_kg) setCurWeight(String(p.current_weight_kg));
    if (p.target_weight_kg) setTargetWeight(String(p.target_weight_kg));
    if (p.age) setAge(String(p.age));
    if (p.gender) setGender(p.gender);
    if (p.activity_level) setActivityLevel(p.activity_level);
    if (p.daily_calorie_goal) setCustomGoal(String(p.daily_calorie_goal));
    setRolloverEnabled(p.rollover_enabled ?? true);
  }, [data?.profile]);

  const effectiveDate = data?.selectedDate || selectedDate || data?.todayDate || '';
  const todayDate = data?.todayDate || '';
  const isToday = !effectiveDate || effectiveDate === todayDate;

  // Derived metrics
  const latestWeightLog = useMemo(() => {
    const logs = data?.weightLogs || [];
    return logs.length > 0 ? logs[logs.length - 1] : null;
  }, [data?.weightLogs]);

  const prevWeightLog = useMemo(() => {
    const logs = data?.weightLogs || [];
    return logs.length > 1 ? logs[logs.length - 2] : null;
  }, [data?.weightLogs]);

  const currentWeightKg =
    latestWeightLog?.weight_kg ?? data?.profile?.current_weight_kg ?? null;
  const targetWeightKg = data?.profile?.target_weight_kg ?? null;
  const profileHeightCm = data?.profile?.height_cm ?? 165;

  const bmiInfo = useMemo(() => {
    if (!currentWeightKg) return null;
    return computeBmi(currentWeightKg, profileHeightCm);
  }, [currentWeightKg, profileHeightCm]);

  const effectiveGoal = data?.effectiveDailyGoal ?? 1800;
  const intakeKcal = data?.todayIntakeKcal ?? 0;
  const burnKcal = data?.todayBurnKcal ?? 0;
  const rolloverDeduction = data?.rolloverDeduction ?? 0;
  const remainingKcal = data?.remainingKcal ?? effectiveGoal;
  const netKcal = Math.max(0, intakeKcal - burnKcal);
  const progressRatio = effectiveGoal > 0 ? netKcal / effectiveGoal : 0;

  const statusTone: 'emerald' | 'amber' | 'crimson' =
    remainingKcal < 0 ? 'crimson' : progressRatio >= 0.85 ? 'amber' : 'emerald';

  const ringColor =
    statusTone === 'crimson' ? '#F43F5E' : statusTone === 'amber' ? '#F59E0B' : '#10B981';

  const coachMood: CoachMood = useMemo(() => {
    if (remainingKcal < 0) return 'over_calories';
    if (
      latestWeightLog &&
      prevWeightLog &&
      latestWeightLog.weight_kg > prevWeightLog.weight_kg + 0.15
    ) {
      return 'weight_up';
    }
    if (intakeKcal === 0) return 'lazy_log';
    return 'on_track';
  }, [remainingKcal, latestWeightLog, prevWeightLog, intakeKcal]);

  // Macro targets (30% P, 45% C, 25% F)
  const macroTargets = useMemo(() => {
    const pTarget = Math.max(50, Math.round((effectiveGoal * 0.3) / 4));
    const cTarget = Math.max(80, Math.round((effectiveGoal * 0.45) / 4));
    const fTarget = Math.max(30, Math.round((effectiveGoal * 0.25) / 9));
    return { pTarget, cTarget, fTarget };
  }, [effectiveGoal]);

  const quickMealChips = useMemo(() => {
    const freq = data?.frequentMeals || [];
    if (freq.length >= 4) return freq;
    const seen = new Set(freq.map((f) => f.title.toLowerCase()));
    const merged = [...freq];
    for (const preset of DEFAULT_QUICK_MEALS) {
      if (!seen.has(preset.title.toLowerCase())) {
        merged.push(preset);
      }
    }
    return merged.slice(0, 8);
  }, [data?.frequentMeals]);

  // Body profile live calculator preview
  const bodyPreview = useMemo(() => {
    const h = Number(heightCm) || 168;
    const w = Number(curWeight) || 65;
    const tw = Number(targetWeight) || 60;
    const a = Number(age) || 26;
    const bmr = computeBmrMifflin(w, h, a, gender);
    const tdee = computeTdee(w, h, a, gender, activityLevel);
    const suggested = computeSuggestedCalorieGoal(tdee, w, tw);
    return { bmr, tdee, suggested };
  }, [heightCm, curWeight, targetWeight, age, gender, activityLevel]);

  // Handlers
  const handleShiftDate = (delta: number) => {
    if (!effectiveDate || !todayDate) return;
    const next = addDaysToVnDateStr(effectiveDate, delta);
    if (next > todayDate) return;
    setSelectedDate(next === todayDate ? '' : next);
  };

  const handleAcceptConsent = async () => {
    setAcceptingConsent(true);
    try {
      const res = await signedFetch('/api/health/consent', { method: 'POST' });
      if (!res.ok) throw new Error('Không thể lưu đồng ý bảo mật.');
      await mutate();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi xác nhận.');
    } finally {
      setAcceptingConsent(false);
    }
  };

  const handleAddWater = async (amountMl = 250) => {
    haptic(15);
    setBusyAction('water');
    try {
      const res = await signedFetch('/api/health/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'water',
          amount_ml: amountMl,
          logged_date: effectiveDate,
        }),
      });
      if (!res.ok) throw new Error('Không thể ghi nhận nước.');
      await mutate();
      showToast('ok', `+${amountMl}ml nước đã ghi nhận`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi ghi nước.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickReuseMeal = async (meal: FrequentMealItem) => {
    haptic(15);
    setBusyAction(`chip:${meal.title}`);
    try {
      const res = await signedFetch('/api/health/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'calorie',
          type: 'intake',
          title: meal.title,
          calories: meal.calories,
          protein_g: meal.protein_g,
          carbs_g: meal.carbs_g,
          fat_g: meal.fat_g,
          logged_date: effectiveDate,
        }),
      });
      if (!res.ok) throw new Error('Không thể thêm nhanh món ăn.');
      await mutate();
      showToast('ok', `Đã thêm ${meal.title} (${meal.calories} kcal)`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi thêm nhanh.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveInlineGoal = async () => {
    const val = Math.round(Number(goalDraft));
    if (!Number.isFinite(val) || val < 900 || val > 6000) {
      showToast('err', 'Mục tiêu calo phải từ 900 đến 6,000 kcal.');
      return;
    }
    setBusyAction('inline-goal');
    try {
      const res = await signedFetch('/api/health/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'quick_goal', daily_calorie_goal: val }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Không thể cập nhật mục tiêu calo.');
      setEditingGoal(false);
      await mutate();
      showToast('ok', `Đã cập nhật mục tiêu ${val.toLocaleString('vi-VN')} kcal/ngày`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi cập nhật mục tiêu.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveInlineTargetWeight = async () => {
    const val = Math.round(Number(targetWeightDraft) * 10) / 10;
    if (!Number.isFinite(val) || val < 25 || val > 250) {
      showToast('err', 'Cân nặng mục tiêu không hợp lệ.');
      return;
    }
    setBusyAction('inline-target-weight');
    try {
      const res = await signedFetch('/api/health/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'quick_goal', target_weight_kg: val }),
      });
      if (!res.ok) throw new Error('Không thể cập nhật mục tiêu cân nặng.');
      setEditingTargetWeight(false);
      await mutate();
      showToast('ok', `Mục tiêu mới: ${val.toFixed(1)} kg`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi cập nhật.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveInlineWeight = async () => {
    const val = Math.round(Number(weightInlineDraft) * 10) / 10;
    if (!Number.isFinite(val) || val < 20 || val > 350) {
      showToast('err', 'Cân nặng không hợp lệ.');
      return;
    }
    setBusyAction('inline-weight');
    try {
      if (editingWeightId) {
        const res = await signedFetch('/api/health/logs', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'weight', id: editingWeightId, weight_kg: val }),
        });
        if (!res.ok) throw new Error('Không thể sửa cân nặng.');
      } else {
        const res = await signedFetch('/api/health/logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'weight', weight_kg: val }),
        });
        if (!res.ok) throw new Error('Không thể lưu cân nặng.');
      }
      setEditingWeightId(null);
      setWeightInlineDraft('');
      await mutate();
      showToast('ok', `Đã cập nhật cân nặng ${val.toFixed(1)} kg`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi cập nhật cân nặng.');
    } finally {
      setBusyAction(null);
    }
  };

  const startEditLog = (log: CalorieLogItem) => {
    setEditingLogId(log.id);
    setLogDraft({
      title: log.title,
      calories: String(log.calories),
      protein_g: String(log.protein_g || 0),
      carbs_g: String(log.carbs_g || 0),
      fat_g: String(log.fat_g || 0),
    });
  };

  const handleSaveInlineLog = async (log: CalorieLogItem) => {
    setBusyAction(`edit:${log.id}`);
    try {
      const res = await signedFetch('/api/health/logs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'calorie',
          id: log.id,
          title: logDraft.title.trim() || log.title,
          calories: Math.max(0, Math.round(Number(logDraft.calories) || 0)),
          protein_g: Math.max(0, Math.round(Number(logDraft.protein_g) || 0)),
          carbs_g: Math.max(0, Math.round(Number(logDraft.carbs_g) || 0)),
          fat_g: Math.max(0, Math.round(Number(logDraft.fat_g) || 0)),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Không thể sửa mục nhật ký.');
      setEditingLogId(null);
      await mutate();
      showToast('ok', 'Đã lưu thay đổi nhật ký');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi cập nhật.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteLog = async (id: string) => {
    setBusyAction(`del:${id}`);
    try {
      const res = await signedFetch(`/api/health/logs?kind=calorie&id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Không thể xóa mục này.');
      if (editingLogId === id) setEditingLogId(null);
      await mutate();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi xóa mục.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualModal) return;
    setBusyAction('manual-submit');
    try {
      if (manualModal === 'weight') {
        const w = Number(manualWeight);
        if (!Number.isFinite(w) || w < 20 || w > 350) {
          throw new Error('Vui lòng nhập cân nặng hợp lệ (20–350 kg).');
        }
        const res = await signedFetch('/api/health/logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'weight', weight_kg: w }),
        });
        const json = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(json.error || 'Không thể lưu cân nặng.');
        showToast('ok', `Đã ghi cân nặng ${w.toFixed(1)} kg`);
      } else {
        const kcal = Math.round(Number(manualKcal) || 0);
        if (!manualTitle.trim()) throw new Error('Vui lòng nhập tên món hoặc hoạt động.');
        const res = await signedFetch('/api/health/logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: 'calorie',
            type: manualModal,
            title: manualTitle.trim(),
            calories: kcal,
            protein_g: manualModal === 'intake' ? Math.round(Number(manualP) || 0) : 0,
            carbs_g: manualModal === 'intake' ? Math.round(Number(manualC) || 0) : 0,
            fat_g: manualModal === 'intake' ? Math.round(Number(manualF) || 0) : 0,
            logged_date: effectiveDate,
          }),
        });
        const json = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(json.error || 'Không thể lưu nhật ký.');
        showToast('ok', `Đã lưu ${manualTitle.trim()}`);
      }
      setManualModal(null);
      setManualTitle('');
      setManualKcal('');
      setManualP('');
      setManualC('');
      setManualF('');
      setManualWeight('');
      await mutate();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi lưu dữ liệu.');
    } finally {
      setBusyAction(null);
    }
  };

  // AI Meal Photo Scanner
  const handleSelectMealPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScanOpen(true);
    setScanBusy(true);
    setScanError(null);
    setScanResult(null);
    setScanStoragePath(null);

    try {
      const compressed = await compressMealPhotoWebp(file);
      if (scanPreviewUrl) URL.revokeObjectURL(scanPreviewUrl);
      setScanPreviewUrl(compressed.previewUrl);

      const fd = new FormData();
      const ext = compressed.mimeType === 'image/webp' ? 'webp' : 'jpg';
      fd.set('photo', compressed.blob, `meal.${ext}`);

      const res = await signedFetch('/api/health/analyze-meal', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as {
        analysis?: {
          dish_name: string;
          estimated_grams: number;
          calories: number;
          protein_g: number;
          carbs_g: number;
          fat_g: number;
        };
        storagePath?: string | null;
        error?: string;
      };
      if (!res.ok || !json.analysis) {
        throw new Error(json.error || 'AI không thể phân tích ảnh món ăn.');
      }
      setScanResult(json.analysis);
      setScanStoragePath(json.storagePath || null);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Lỗi phân tích ảnh.');
    } finally {
      setScanBusy(false);
    }
  };

  const handleSaveScannedMeal = async () => {
    if (!scanResult) return;
    setBusyAction('save-scan');
    try {
      const res = await signedFetch('/api/health/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'calorie',
          type: 'intake',
          title: scanResult.dish_name.trim() || 'Bữa ăn',
          calories: Math.max(0, Math.round(Number(scanResult.calories) || 0)),
          protein_g: Math.max(0, Math.round(Number(scanResult.protein_g) || 0)),
          carbs_g: Math.max(0, Math.round(Number(scanResult.carbs_g) || 0)),
          fat_g: Math.max(0, Math.round(Number(scanResult.fat_g) || 0)),
          image_storage_path: scanStoragePath,
          logged_date: effectiveDate,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Không thể lưu món ăn.');
      setScanOpen(false);
      setScanResult(null);
      setScanStoragePath(null);
      await mutate();
      showToast('ok', `Đã thêm ${scanResult.dish_name}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi lưu bữa ăn.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveBodyProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingBody(true);
    try {
      const res = await signedFetch('/api/health/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'body',
          height_cm: Number(heightCm),
          current_weight_kg: Number(curWeight),
          target_weight_kg: Number(targetWeight),
          age: Number(age),
          gender,
          activity_level: activityLevel,
          daily_calorie_goal: customGoal ? Number(customGoal) : null,
          rollover_enabled: rolloverEnabled,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Không thể lưu hồ sơ.');
      await mutate();
      showToast('ok', 'Đã lưu chỉ số cơ thể');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi lưu hồ sơ.');
    } finally {
      setSavingBody(false);
    }
  };

  const handleWipeHealthData = async () => {
    if (!window.confirm('Xóa toàn bộ dữ liệu cân nặng, calo, nước, ảnh món ăn và ghi âm cá nhân của bạn?')) {
      return;
    }
    setWiping(true);
    try {
      const res = await signedFetch('/api/health/wipe', { method: 'DELETE' });
      if (!res.ok) throw new Error('Không thể xóa dữ liệu sức khỏe.');
      setSettingsOpen(false);
      await mutate();
      showToast('ok', 'Đã xóa sạch dữ liệu sức khỏe cá nhân.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi xóa dữ liệu.');
    } finally {
      setWiping(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/');
    router.refresh();
  };

  // Auth gate
  const errStatus = (error as (Error & { status?: number }) | undefined)?.status;
  if (!authed || errStatus === 401) {
    return (
      <LoginScreen
        onSuccess={() => {
          setAuthed(true);
          void mutate();
        }}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
      />
    );
  }

  const canvasBg = darkMode ? 'bg-[#09090B] text-zinc-100' : 'bg-[#FAFAFA] text-zinc-900';
  const tileClass = darkMode
    ? 'rounded-[22px] border border-white/[0.07] bg-[#111114]'
    : 'rounded-[22px] border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]';

  if (isLoading || !data) {
    return (
      <div className={`min-h-screen ${canvasBg} flex items-center justify-center p-6`}>
        <div className="flex items-center gap-2.5 text-sm text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
          Đang tải không gian sức khỏe riêng tư...
        </div>
      </div>
    );
  }

  // Privacy consent gate
  if (!data.profile?.health_privacy_accepted_at) {
    return (
      <div className={`min-h-screen ${canvasBg}`}>
        <HealthConsentModal
          saving={acceptingConsent}
          onAccept={handleAcceptConsent}
          onBackToChores={() => router.push('/')}
        />
      </div>
    );
  }

  // SVG Calorie Ring Geometry
  const ringRadius = 74;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringProgress = Math.min(1, Math.max(0, progressRatio));
  const ringDashOffset = ringCircumference * (1 - ringProgress);

  const waterTargetMl = 2000;
  const waterSegments = 8;
  const filledWaterSegments = Math.min(
    waterSegments,
    Math.floor((data.todayWaterMl || 0) / (waterTargetMl / waterSegments)),
  );

  const deltaWeight =
    currentWeightKg !== null && targetWeightKg !== null
      ? Math.round((currentWeightKg - targetWeightKg) * 10) / 10
      : null;

  return (
    <div className={`min-h-screen ${canvasBg} pb-32 transition-colors duration-200`}>
      {/* Hidden AI Meal Camera / Photo Picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void handleSelectMealPhoto(e)}
      />

      {/* TOP BAR */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-xl ${
          darkMode
            ? 'border-white/[0.07] bg-[#09090B]/85'
            : 'border-zinc-200/80 bg-[#FAFAFA]/85'
        }`}
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 10px)' }}
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 pb-3">
          <button
            type="button"
            onClick={() => router.push('/')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
              darkMode
                ? 'border-white/10 bg-[#111114] text-zinc-200 hover:bg-white/10'
                : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-100'
            }`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Việc nhà
          </button>

          {/* Date Switcher */}
          <div
            className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-1 ${
              darkMode
                ? 'border-white/10 bg-[#111114]'
                : 'border-zinc-200 bg-white'
            }`}
          >
            <button
              type="button"
              onClick={() => handleShiftDate(-1)}
              aria-label="Ngày trước"
              className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-emerald-500"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[76px] text-center text-xs font-semibold tabular-nums">
              {formatDateLabel(effectiveDate, todayDate)}
            </span>
            <button
              type="button"
              onClick={() => handleShiftDate(1)}
              disabled={isToday}
              aria-label="Ngày sau"
              className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-emerald-500 disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Theme + Settings */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Đổi giao diện sáng/tối"
              className={`flex h-8 w-8 items-center justify-center rounded-full border transition ${
                darkMode
                  ? 'border-white/10 bg-[#111114] text-zinc-300 hover:bg-white/10'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setSettingsTab('body');
                setSettingsOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                darkMode
                  ? 'border-white/10 bg-[#111114] text-zinc-200 hover:bg-white/10'
                  : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-100'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Cài đặt</span>
            </button>
          </div>
        </div>
      </header>

      {/* TOAST */}
      {toast && (
        <div className="fixed left-1/2 top-20 z-50 -translate-x-1/2">
          <div
            className={`rounded-full border px-4 py-2 text-xs font-semibold shadow-xl backdrop-blur-xl ${
              toast.type === 'ok'
                ? 'border-emerald-500/30 bg-emerald-950/90 text-emerald-300'
                : 'border-rose-500/30 bg-rose-950/90 text-rose-300'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      <main className="mx-auto max-w-5xl space-y-4 px-4 pt-4">
        {/* HERO BENTO BLOCK (SPLIT 2-COLUMN) */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-12">
          {/* LEFT: PRECISION CALORIE RING + 3 HAIRLINE MACRO BARS + COMPACT STRIP */}
          <div className={`${tileClass} flex flex-col justify-between p-5 md:col-span-7`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-400">
                Năng lượng hôm nay
              </span>

              {/* Inline Editable Daily Goal Pill */}
              {editingGoal ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    value={goalDraft}
                    onChange={(e) => setGoalDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSaveInlineGoal();
                      if (e.key === 'Escape') setEditingGoal(false);
                    }}
                    className={`w-20 rounded-lg border px-2 py-0.5 text-right text-xs font-semibold tabular-nums focus:border-emerald-500 focus:outline-none ${
                      darkMode ? 'border-white/15 bg-zinc-900 text-white' : 'border-zinc-300 bg-zinc-50 text-zinc-900'
                    }`}
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveInlineGoal()}
                    disabled={busyAction === 'inline-goal'}
                    className="rounded-lg bg-emerald-500 p-1 text-white"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingGoal(false)}
                    className="rounded-lg p-1 text-zinc-400 hover:text-zinc-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setGoalDraft(String(data.baseDailyGoal));
                    setEditingGoal(true);
                  }}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums transition ${
                    darkMode
                      ? 'border-white/10 bg-white/5 text-zinc-300 hover:border-emerald-500/40'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-emerald-500/40'
                  }`}
                >
                  Mục tiêu {effectiveGoal.toLocaleString('vi-VN')} kcal
                  <Pencil className="h-2.5 w-2.5 opacity-60" />
                </button>
              )}
            </div>

            {/* Ring + Hero Metric */}
            <div className="my-4 flex flex-col items-center gap-5 sm:flex-row sm:items-center">
              <div className="relative flex h-[176px] w-[176px] shrink-0 items-center justify-center">
                <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90">
                  <circle
                    cx="90"
                    cy="90"
                    r={ringRadius}
                    fill="none"
                    stroke={darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(24,24,27,0.08)'}
                    strokeWidth="12"
                  />
                  <circle
                    cx="90"
                    cy="90"
                    r={ringRadius}
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringDashOffset}
                    className="transition-all duration-700 ease-out"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-400">
                    {remainingKcal >= 0 ? 'Còn lại' : 'Vượt ngưỡng'}
                  </span>
                  <span
                    className="mt-0.5 text-[42px] font-bold leading-none tracking-[-0.03em] tabular-nums"
                    style={{ color: remainingKcal < 0 ? '#F43F5E' : undefined }}
                  >
                    {Math.abs(remainingKcal).toLocaleString('vi-VN')}
                  </span>
                  <span className="mt-1 text-[11px] font-medium text-zinc-400">kcal</span>
                </div>
              </div>

              {/* 3 Hairline Macro Bars */}
              <div className="w-full flex-1 space-y-3">
                {[
                  {
                    label: 'Đạm (P)',
                    value: data.todayProteinG,
                    target: macroTargets.pTarget,
                    barColor: '#10B981',
                  },
                  {
                    label: 'Tinh bột (C)',
                    value: data.todayCarbsG,
                    target: macroTargets.cTarget,
                    barColor: '#F59E0B',
                  },
                  {
                    label: 'Béo (F)',
                    value: data.todayFatG,
                    target: macroTargets.fTarget,
                    barColor: '#F43F5E',
                  },
                ].map((m) => {
                  const pct = Math.min(100, Math.round((m.value / Math.max(1, m.target)) * 100));
                  return (
                    <div key={m.label}>
                      <div className="mb-1 flex items-baseline justify-between text-xs">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                          {m.label}
                        </span>
                        <span className="tabular-nums font-semibold">
                          {m.value}g{' '}
                          <span className="font-normal text-zinc-500">/ {m.target}g</span>
                        </span>
                      </div>
                      <div
                        className={`h-1.5 w-full overflow-hidden rounded-full ${
                          darkMode ? 'bg-white/[0.07]' : 'bg-zinc-200/80'
                        }`}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${pct}%`, backgroundColor: m.barColor }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Compact Strip: Nạp / Đốt / Bù hôm qua */}
            <div
              className={`grid grid-cols-3 divide-x rounded-2xl border py-2.5 text-center ${
                darkMode
                  ? 'divide-white/[0.07] border-white/[0.07] bg-zinc-900/50'
                  : 'divide-zinc-200 border-zinc-200/80 bg-zinc-50'
              }`}
            >
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Nạp
                </div>
                <div className="mt-0.5 text-sm font-bold tabular-nums">
                  {intakeKcal.toLocaleString('vi-VN')}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Đốt
                </div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-emerald-500">
                  +{burnKcal.toLocaleString('vi-VN')}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Bù hôm qua
                </div>
                <div
                  className={`mt-0.5 text-sm font-bold tabular-nums ${
                    rolloverDeduction > 0 ? 'text-rose-500' : 'text-zinc-400'
                  }`}
                >
                  {rolloverDeduction > 0 ? `-${rolloverDeduction.toLocaleString('vi-VN')}` : '0'}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: INTERACTIVE 3D COACH */}
          <div className="md:col-span-5">
            <CoachCharacter3D
              mood={coachMood}
              appearance={data.profile?.coach_appearance || DEFAULT_COACH_APPEARANCE}
              phrases={data.profile?.coach_phrases || DEFAULT_COACH_PHRASES}
              voiceGender={data.profile?.coach_voice_gender || 'female'}
              globalCoach={data.globalCoach || DEFAULT_GLOBAL_COACH_CONFIG}
              customGlbUrl={data.profile?.custom_coach_glb_url || null}
              darkMode={darkMode}
            />
          </div>
        </section>

        {/* MIDDLE BENTO ROW (2 TILES) */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* TILE 1: WEIGHT & BMI SPARKLINE */}
          <div className={`${tileClass} p-5`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-400">
                  Cân nặng &amp; BMI
                </div>

                {/* Inline Editable Current Weight */}
                {editingWeightId !== null || weightInlineDraft !== '' ? (
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.1"
                      value={weightInlineDraft}
                      onChange={(e) => setWeightInlineDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSaveInlineWeight();
                        if (e.key === 'Escape') {
                          setEditingWeightId(null);
                          setWeightInlineDraft('');
                        }
                      }}
                      className={`w-24 rounded-xl border px-2.5 py-1 text-xl font-bold tabular-nums focus:border-emerald-500 focus:outline-none ${
                        darkMode ? 'border-white/15 bg-zinc-900 text-white' : 'border-zinc-300 bg-zinc-50'
                      }`}
                      autoFocus
                    />
                    <span className="text-sm text-zinc-400">kg</span>
                    <button
                      type="button"
                      onClick={() => void handleSaveInlineWeight()}
                      className="rounded-lg bg-emerald-500 p-1.5 text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingWeightId(null);
                        setWeightInlineDraft('');
                      }}
                      className="rounded-lg p-1.5 text-zinc-400"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingWeightId(latestWeightLog?.id || null);
                      setWeightInlineDraft(currentWeightKg ? String(currentWeightKg) : '');
                    }}
                    className="group mt-1 flex items-baseline gap-1.5 text-left"
                    title="Chạm để sửa cân nặng trực tiếp"
                  >
                    <span className="text-[44px] font-bold leading-none tracking-[-0.03em] tabular-nums">
                      {currentWeightKg !== null ? currentWeightKg.toFixed(1) : '--'}
                    </span>
                    <span className="text-sm font-medium text-zinc-400">kg</span>
                    <Pencil className="h-3 w-3 text-zinc-500 opacity-0 transition group-hover:opacity-100" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setManualWeight(currentWeightKg ? String(currentWeightKg) : '');
                  setManualModal('weight');
                }}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-500 transition hover:bg-emerald-500/25 active:scale-95"
              >
                <Scale className="h-3.5 w-3.5" />+ Cân
              </button>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
              {bmiInfo && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                    bmiInfo.label === 'Bình thường'
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : bmiInfo.label === 'Béo phì'
                        ? 'bg-rose-500/15 text-rose-500'
                        : 'bg-amber-500/15 text-amber-500'
                  }`}
                >
                  BMI {bmiInfo.bmi.toFixed(1)} • {bmiInfo.label}
                </span>
              )}

              {editingTargetWeight ? (
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    step="0.1"
                    value={targetWeightDraft}
                    onChange={(e) => setTargetWeightDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSaveInlineTargetWeight();
                      if (e.key === 'Escape') setEditingTargetWeight(false);
                    }}
                    className={`w-16 rounded-lg border px-1.5 py-0.5 text-xs tabular-nums ${
                      darkMode ? 'border-white/15 bg-zinc-900 text-white' : 'border-zinc-300 bg-zinc-50'
                    }`}
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveInlineTargetWeight()}
                    className="rounded bg-emerald-500 p-0.5 text-white"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTargetWeightDraft(targetWeightKg ? String(targetWeightKg) : '60');
                    setEditingTargetWeight(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium tabular-nums text-zinc-400 hover:text-emerald-500"
                >
                  {targetWeightKg !== null
                    ? `Mục tiêu ${targetWeightKg.toFixed(1)}kg (${
                        deltaWeight !== null
                          ? deltaWeight > 0
                            ? `còn -${deltaWeight.toFixed(1)}kg`
                            : deltaWeight < 0
                              ? `còn +${Math.abs(deltaWeight).toFixed(1)}kg`
                              : 'Đạt mục tiêu!'
                          : ''
                      })`
                    : 'Đặt mục tiêu cân nặng'}
                  <Pencil className="h-2.5 w-2.5 opacity-60" />
                </button>
              )}
            </div>

            <div className="mt-2">
              {data.weightLogs.length > 0 ? (
                <WeightChart logs={data.weightLogs} targetWeightKg={targetWeightKg} />
              ) : (
                <div className="flex h-24 items-center justify-center text-xs text-zinc-500">
                  Bấm + Cân để vẽ biểu đồ xu hướng cân nặng
                </div>
              )}
            </div>
          </div>

          {/* TILE 2: SEGMENTED WATER BAR & EXERCISE BURN */}
          <div className={`${tileClass} flex flex-col justify-between gap-5 p-5`}>
            {/* Water */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-400">
                    Nước uống
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-3xl font-bold tracking-[-0.02em] tabular-nums">
                      {(data.todayWaterMl || 0).toLocaleString('vi-VN')}
                    </span>
                    <span className="text-xs font-medium text-zinc-400">
                      / {waterTargetMl.toLocaleString('vi-VN')} ml
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAddWater(250)}
                  disabled={busyAction === 'water'}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-600 active:scale-95 disabled:opacity-50"
                >
                  <Droplets className="h-3.5 w-3.5" />
                  +250ml
                </button>
              </div>

              <div className="mt-3 grid grid-cols-8 gap-1.5">
                {Array.from({ length: waterSegments }).map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void handleAddWater(250)}
                    aria-label="Thêm 250ml nước"
                    className={`h-2.5 rounded-full transition-all duration-300 ${
                      idx < filledWaterSegments
                        ? 'bg-emerald-500'
                        : darkMode
                          ? 'bg-white/[0.08] hover:bg-white/15'
                          : 'bg-zinc-200 hover:bg-zinc-300'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className={`h-px w-full ${darkMode ? 'bg-white/[0.07]' : 'bg-zinc-200/80'}`} />

            {/* Exercise Burn */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-400">
                    Vận động đốt calo
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-3xl font-bold tracking-[-0.02em] tabular-nums text-emerald-500">
                      +{burnKcal.toLocaleString('vi-VN')}
                    </span>
                    <span className="text-xs font-medium text-zinc-400">kcal</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setManualTitle('');
                    setManualKcal('');
                    setManualModal('burn');
                  }}
                  className={`inline-flex items-center gap-1 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                    darkMode
                      ? 'border-white/15 bg-white/5 text-zinc-100 hover:bg-white/10'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-800 hover:bg-zinc-100'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5 text-amber-500" />+ Tập
                </button>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {QUICK_BURN_PRESETS.map((preset) => (
                  <button
                    key={preset.title}
                    type="button"
                    onClick={async () => {
                      haptic(15);
                      await signedFetch('/api/health/logs', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          kind: 'calorie',
                          type: 'burn',
                          title: preset.title,
                          calories: preset.calories,
                          logged_date: effectiveDate,
                        }),
                      });
                      await mutate();
                      showToast('ok', `Đã cộng +${preset.calories} kcal (${preset.title})`);
                    }}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium tabular-nums transition active:scale-95 ${
                      darkMode
                        ? 'border-white/10 bg-zinc-900 text-zinc-300 hover:border-emerald-500/40'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-emerald-500/40'
                    }`}
                  >
                    {preset.title} • {preset.calories}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* TIMELINE & QUICK-REUSE ("NHẬT KÝ HÔM NAY") */}
        <section className={`${tileClass} p-5`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-400">
              Nhật ký {formatDateLabel(effectiveDate, todayDate).toLowerCase()}
            </h2>
            <span className="text-[11px] text-zinc-500">Chạm từng dòng để sửa trực tiếp</span>
          </div>

          {/* Horizontal "Món hay ăn" 1-Tap Quick-Chips */}
          <div className="mt-3">
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Món hay ăn • Chạm 1 lần để ghi lại
            </div>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1.5 no-scrollbar">
              {quickMealChips.map((chip) => {
                const isChipBusy = busyAction === `chip:${chip.title}`;
                return (
                  <button
                    key={chip.title}
                    type="button"
                    disabled={isChipBusy}
                    onClick={() => void handleQuickReuseMeal(chip)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition active:scale-95 ${
                      darkMode
                        ? 'border-white/10 bg-zinc-900/90 text-zinc-200 hover:border-emerald-500/50 hover:bg-emerald-500/10'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-emerald-500/50 hover:bg-emerald-50'
                    }`}
                  >
                    <Plus className="h-3 w-3 text-emerald-500" />
                    <span>{chip.title}</span>
                    <span className="tabular-nums text-[11px] text-zinc-400">
                      {chip.calories} kcal
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Borderless Timeline List */}
          <div
            className={`mt-3 divide-y ${
              darkMode ? 'divide-white/[0.06]' : 'divide-zinc-100'
            }`}
          >
            {data.todayCalorieLogs.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500">
                Chưa có bữa ăn hoặc buổi tập nào. Bấm <strong>Quét món AI</strong> hoặc chọn nhanh ở trên.
              </div>
            ) : (
              data.todayCalorieLogs.map((log) => {
                const isEditing = editingLogId === log.id;
                const isBurn = log.type === 'burn';
                const timeStr = formatIsoToVn(log.created_at).slice(11, 16);

                if (isEditing) {
                  return (
                    <div key={log.id} className="space-y-2.5 py-3">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <input
                          type="text"
                          value={logDraft.title}
                          onChange={(e) =>
                            setLogDraft((d) => ({ ...d, title: e.target.value }))
                          }
                          placeholder="Tên món / bài tập"
                          className={`sm:col-span-6 rounded-xl border px-3 py-1.5 text-sm ${
                            darkMode
                              ? 'border-white/15 bg-zinc-900 text-white'
                              : 'border-zinc-300 bg-zinc-50 text-zinc-900'
                          }`}
                        />
                        <input
                          type="number"
                          value={logDraft.calories}
                          onChange={(e) =>
                            setLogDraft((d) => ({ ...d, calories: e.target.value }))
                          }
                          placeholder="Kcal"
                          className={`sm:col-span-3 rounded-xl border px-3 py-1.5 text-sm tabular-nums ${
                            darkMode
                              ? 'border-white/15 bg-zinc-900 text-white'
                              : 'border-zinc-300 bg-zinc-50 text-zinc-900'
                          }`}
                        />
                        <div className="flex items-center justify-end gap-1.5 sm:col-span-3">
                          <button
                            type="button"
                            onClick={() => void handleSaveInlineLog(log)}
                            disabled={busyAction === `edit:${log.id}`}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Lưu
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingLogId(null)}
                            className="rounded-xl px-2.5 py-1.5 text-xs text-zinc-400 hover:text-zinc-200"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                      {!isBurn && (
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { k: 'protein_g' as const, label: 'Đạm (g)' },
                            { k: 'carbs_g' as const, label: 'Tinh bột (g)' },
                            { k: 'fat_g' as const, label: 'Béo (g)' },
                          ].map((f) => (
                            <label key={f.k} className="block">
                              <span className="text-[10px] uppercase tracking-wider text-zinc-400">
                                {f.label}
                              </span>
                              <input
                                type="number"
                                value={logDraft[f.k]}
                                onChange={(e) =>
                                  setLogDraft((d) => ({ ...d, [f.k]: e.target.value }))
                                }
                                className={`mt-0.5 w-full rounded-lg border px-2 py-1 text-xs tabular-nums ${
                                  darkMode
                                    ? 'border-white/10 bg-zinc-900 text-white'
                                    : 'border-zinc-200 bg-zinc-50'
                                }`}
                              />
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <div
                    key={log.id}
                    className="group flex items-center justify-between gap-3 py-3"
                  >
                    <button
                      type="button"
                      onClick={() => startEditLog(log)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      {log.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={log.image_url}
                          alt={log.title}
                          className="h-10 w-10 shrink-0 rounded-xl object-cover"
                        />
                      ) : (
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                            isBurn
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : darkMode
                                ? 'bg-white/[0.06] text-zinc-300'
                                : 'bg-zinc-100 text-zinc-600'
                          }`}
                        >
                          {isBurn ? (
                            <Flame className="h-4 w-4" />
                          ) : (
                            <Utensils className="h-4 w-4" />
                          )}
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold">{log.title}</span>
                          <Pencil className="h-3 w-3 shrink-0 text-zinc-500 opacity-0 transition group-hover:opacity-100" />
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] tabular-nums text-zinc-400">
                          <span>{timeStr}</span>
                          {!isBurn && (log.protein_g > 0 || log.carbs_g > 0 || log.fat_g > 0) && (
                            <span>
                              P {log.protein_g}g • C {log.carbs_g}g • F {log.fat_g}g
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2">
                      <span
                        className={`text-sm font-bold tabular-nums ${
                          isBurn ? 'text-emerald-500' : ''
                        }`}
                      >
                        {isBurn ? '-' : '+'}
                        {log.calories.toLocaleString('vi-VN')}
                        <span className="ml-0.5 text-[11px] font-normal text-zinc-500">kcal</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteLog(log.id)}
                        disabled={busyAction === `del:${log.id}`}
                        aria-label="Xóa mục nhật ký"
                        className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-rose-500/10 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </main>

      {/* FLOATING THUMB-ZONE DOCK */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div
          className={`pointer-events-auto flex items-center gap-2 rounded-full border p-1.5 shadow-2xl backdrop-blur-xl ${
            darkMode
              ? 'border-white/15 bg-[#111114]/85 shadow-black/60'
              : 'border-zinc-200 bg-white/90 shadow-zinc-900/10'
          }`}
        >
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-full bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-emerald-500/25 transition hover:bg-emerald-600 active:scale-95"
          >
            <Camera className="h-4 w-4" />
            Quét món AI
          </button>
          <button
            type="button"
            onClick={() => {
              setManualTitle('');
              setManualKcal('');
              setManualP('');
              setManualC('');
              setManualF('');
              setManualModal('intake');
            }}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-semibold transition active:scale-95 ${
              darkMode
                ? 'bg-white/10 text-zinc-100 hover:bg-white/15'
                : 'bg-zinc-100 text-zinc-900 hover:bg-zinc-200'
            }`}
          >
            <Plus className="h-4 w-4" />
            Nhập tay
          </button>
        </div>
      </div>

      {/* AI MEAL SCANNER RESULT MODAL */}
      {scanOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 20px) + 12px)' }}
        >
          <div
            className={`w-full max-w-md rounded-t-3xl border p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:rounded-3xl ${
              darkMode ? 'border-white/10 bg-[#111114]' : 'border-zinc-200 bg-white'
            }`}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="inline-flex items-center gap-1.5 text-sm font-bold">
                <Sparkles className="h-4 w-4 text-emerald-500" />
                Phân tích bữa ăn AI
              </div>
              <button
                type="button"
                onClick={() => setScanOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {scanPreviewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={scanPreviewUrl}
                alt="Preview"
                className="mb-3 h-44 w-full rounded-2xl object-cover"
              />
            )}

            {scanBusy && (
              <div className="flex items-center justify-center gap-2 py-6 text-sm text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
                Gemini AI đang đọc món ăn &amp; nhãn bao bì...
              </div>
            )}

            {scanError && (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
                {scanError}
              </div>
            )}

            {scanResult && !scanBusy && (
              <div className="space-y-3">
                <label className="block">
                  <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                    Tên món ăn
                  </span>
                  <input
                    type="text"
                    value={scanResult.dish_name}
                    onChange={(e) =>
                      setScanResult((r) => (r ? { ...r, dish_name: e.target.value } : r))
                    }
                    className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm ${
                      darkMode
                        ? 'border-white/10 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-zinc-50'
                    }`}
                  />
                </label>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    { k: 'calories' as const, label: 'Kcal' },
                    { k: 'protein_g' as const, label: 'Đạm (g)' },
                    { k: 'carbs_g' as const, label: 'Tinh bột (g)' },
                    { k: 'fat_g' as const, label: 'Béo (g)' },
                  ].map((field) => (
                    <label key={field.k} className="block">
                      <span className="text-[10px] uppercase tracking-wider text-zinc-400">
                        {field.label}
                      </span>
                      <input
                        type="number"
                        value={scanResult[field.k]}
                        onChange={(e) =>
                          setScanResult((r) =>
                            r ? { ...r, [field.k]: Number(e.target.value) || 0 } : r,
                          )
                        }
                        className={`mt-1 w-full rounded-xl border px-2.5 py-2 text-sm font-semibold tabular-nums ${
                          darkMode
                            ? 'border-white/10 bg-zinc-900 text-white'
                            : 'border-zinc-200 bg-zinc-50'
                        }`}
                      />
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void handleSaveScannedMeal()}
                  disabled={busyAction === 'save-scan'}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                >
                  {busyAction === 'save-scan' && <Loader2 className="h-4 w-4 animate-spin" />}
                  Lưu vào nhật ký hôm nay
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MANUAL INPUT MODAL (MEAL / EXERCISE / WEIGHT) */}
      {manualModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 20px) + 12px)' }}
        >
          <form
            onSubmit={handleManualSubmit}
            className={`w-full max-w-md space-y-3 rounded-t-3xl border p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:rounded-3xl ${
              darkMode ? 'border-white/10 bg-[#111114]' : 'border-zinc-200 bg-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {manualModal === 'weight'
                  ? 'Ghi cân nặng mới'
                  : manualModal === 'burn'
                    ? 'Thêm buổi vận động'
                    : 'Nhập món ăn thủ công'}
              </h3>
              <button
                type="button"
                onClick={() => setManualModal(null)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {manualModal === 'weight' ? (
              <label className="block">
                <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                  Cân nặng (kg)
                </span>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={manualWeight}
                  onChange={(e) => setManualWeight(e.target.value)}
                  placeholder="VD: 63.5"
                  className={`mt-1 w-full rounded-xl border px-3 py-2.5 text-lg font-bold tabular-nums ${
                    darkMode ? 'border-white/10 bg-zinc-900 text-white' : 'border-zinc-200 bg-zinc-50'
                  }`}
                  autoFocus
                />
              </label>
            ) : (
              <>
                <label className="block">
                  <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                    {manualModal === 'burn' ? 'Hoạt động' : 'Tên món ăn'}
                  </span>
                  <input
                    type="text"
                    required
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    placeholder={manualModal === 'burn' ? 'VD: Chạy bộ 30p' : 'VD: Cơm tấm sườn'}
                    className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm ${
                      darkMode ? 'border-white/10 bg-zinc-900 text-white' : 'border-zinc-200 bg-zinc-50'
                    }`}
                    autoFocus
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                    Calo (kcal)
                  </span>
                  <input
                    type="number"
                    required
                    value={manualKcal}
                    onChange={(e) => setManualKcal(e.target.value)}
                    placeholder="VD: 450"
                    className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm font-semibold tabular-nums ${
                      darkMode ? 'border-white/10 bg-zinc-900 text-white' : 'border-zinc-200 bg-zinc-50'
                    }`}
                  />
                </label>

                {manualModal === 'intake' && (
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { val: manualP, set: setManualP, label: 'Đạm (g)' },
                      { val: manualC, set: setManualC, label: 'Tinh bột (g)' },
                      { val: manualF, set: setManualF, label: 'Béo (g)' },
                    ].map((f) => (
                      <label key={f.label} className="block">
                        <span className="text-[10px] uppercase tracking-wider text-zinc-400">
                          {f.label}
                        </span>
                        <input
                          type="number"
                          value={f.val}
                          onChange={(e) => f.set(e.target.value)}
                          placeholder="0"
                          className={`mt-1 w-full rounded-xl border px-2.5 py-2 text-xs tabular-nums ${
                            darkMode
                              ? 'border-white/10 bg-zinc-900 text-white'
                              : 'border-zinc-200 bg-zinc-50'
                          }`}
                        />
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}

            <button
              type="submit"
              disabled={busyAction === 'manual-submit'}
              className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
            >
              Lưu ngay
            </button>
          </form>
        </div>
      )}

      {/* SETTINGS MODAL (TABBED: CHỈ SỐ CƠ THỂ | COACH 3D & THOẠI) */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 20px) + 12px)' }}
        >
          <div
            className={`flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border sm:rounded-3xl ${
              darkMode ? 'border-white/10 bg-[#09090B]' : 'border-zinc-200 bg-[#FAFAFA]'
            }`}
          >
            {/* Modal Header */}
            <div
              className={`flex items-center justify-between border-b px-5 py-4 ${
                darkMode ? 'border-white/[0.08]' : 'border-zinc-200'
              }`}
            >
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setSettingsTab('body')}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    settingsTab === 'body'
                      ? 'bg-emerald-500 text-white'
                      : darkMode
                        ? 'bg-white/5 text-zinc-400 hover:text-white'
                        : 'bg-zinc-200/70 text-zinc-600'
                  }`}
                >
                  Chỉ số cơ thể
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsTab('coach')}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    settingsTab === 'coach'
                      ? 'bg-emerald-500 text-white'
                      : darkMode
                        ? 'bg-white/5 text-zinc-400 hover:text-white'
                        : 'bg-zinc-200/70 text-zinc-600'
                  }`}
                >
                  Coach 3D &amp; Thoại
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 pb-[max(2rem,env(safe-area-inset-bottom))]">
              {settingsTab === 'coach' ? (
                <HealthCoachSettings
                  userRole={data.me.role}
                  appearance={data.profile?.coach_appearance}
                  phrases={data.profile?.coach_phrases}
                  voiceGender={data.profile?.coach_voice_gender || 'female'}
                  globalCoach={data.globalCoach}
                  customGlbUrl={data.profile?.custom_coach_glb_url}
                  darkMode={darkMode}
                  onSaved={() => void mutate()}
                />
              ) : (
                <form onSubmit={handleSaveBodyProfile} className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                        Chiều cao (cm)
                      </span>
                      <input
                        type="number"
                        value={heightCm}
                        onChange={(e) => setHeightCm(e.target.value)}
                        className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm tabular-nums ${
                          darkMode ? 'border-white/10 bg-[#111114] text-white' : 'border-zinc-200 bg-white'
                        }`}
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                        Tuổi
                      </span>
                      <input
                        type="number"
                        value={age}
                        onChange={(e) => setAge(e.target.value)}
                        className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm tabular-nums ${
                          darkMode ? 'border-white/10 bg-[#111114] text-white' : 'border-zinc-200 bg-white'
                        }`}
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                        Cân hiện tại (kg)
                      </span>
                      <input
                        type="number"
                        step="0.1"
                        value={curWeight}
                        onChange={(e) => setCurWeight(e.target.value)}
                        className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm tabular-nums ${
                          darkMode ? 'border-white/10 bg-[#111114] text-white' : 'border-zinc-200 bg-white'
                        }`}
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                        Cân mục tiêu (kg)
                      </span>
                      <input
                        type="number"
                        step="0.1"
                        value={targetWeight}
                        onChange={(e) => setTargetWeight(e.target.value)}
                        className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm tabular-nums ${
                          darkMode ? 'border-white/10 bg-[#111114] text-white' : 'border-zinc-200 bg-white'
                        }`}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                        Giới tính
                      </span>
                      <select
                        value={gender}
                        onChange={(e) => setGender(e.target.value as HealthGender)}
                        className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm ${
                          darkMode ? 'border-white/10 bg-[#111114] text-white' : 'border-zinc-200 bg-white'
                        }`}
                      >
                        <option value="male">Nam</option>
                        <option value="female">Nữ</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                        Mức vận động
                      </span>
                      <select
                        value={activityLevel}
                        onChange={(e) => setActivityLevel(e.target.value as ActivityLevel)}
                        className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm ${
                          darkMode ? 'border-white/10 bg-[#111114] text-white' : 'border-zinc-200 bg-white'
                        }`}
                      >
                        {ACTIVITY_LABELS.map((item) => (
                          <option key={item.key} value={item.key}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div
                    className={`rounded-2xl border p-3 text-xs tabular-nums ${
                      darkMode ? 'border-white/[0.08] bg-[#111114]' : 'border-zinc-200 bg-white'
                    }`}
                  >
                    BMR: <strong>{bodyPreview.bmr}</strong> • TDEE:{' '}
                    <strong>{bodyPreview.tdee}</strong> • Gợi ý:{' '}
                    <strong className="text-emerald-500">{bodyPreview.suggested} kcal/ngày</strong>
                  </div>

                  <label className="block">
                    <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                      Mục tiêu calo thủ công (để trống = dùng gợi ý, tối thiểu {SAFE_DAILY_CALORIE_FLOOR})
                    </span>
                    <input
                      type="number"
                      value={customGoal}
                      onChange={(e) => setCustomGoal(e.target.value)}
                      placeholder={String(bodyPreview.suggested)}
                      className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm tabular-nums ${
                        darkMode ? 'border-white/10 bg-[#111114] text-white' : 'border-zinc-200 bg-white'
                      }`}
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] p-3 text-xs">
                    <span>Tự động bù trừ calo dư từ hôm qua</span>
                    <input
                      type="checkbox"
                      checked={rolloverEnabled}
                      onChange={(e) => setRolloverEnabled(e.target.checked)}
                      className="h-4 w-4 accent-emerald-500"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={savingBody}
                    className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                  >
                    {savingBody ? 'Đang lưu...' : 'Lưu chỉ số cơ thể'}
                  </button>

                  <div className="flex items-center justify-between gap-3 pt-4 border-t border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => void handleWipeHealthData()}
                      disabled={wiping}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-500 hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {wiping ? 'Đang xóa...' : 'Xóa sạch dữ liệu sức khỏe'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleLogout()}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-zinc-200"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Đăng xuất
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
