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
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Flame,
  ImagePlus,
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
    <div className="flex h-[320px] items-center justify-center rounded-3xl border border-white/[0.08] bg-[#141416] text-xs text-zinc-500">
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

const WORKOUT_PRAISE_MESSAGES = [
  '🎉 Bạn đã cố gắng rồi, giữ vững phong độ nhé!',
  '🔥 Tuyệt vời! Cơ thể bạn sẽ cảm ơn buổi tập hôm nay!',
  '💪 Quá đỉnh! Mỗi phút vận động đều đưa bạn gần mục tiêu hơn!',
  '✨ Xuất sắc! Duy trì năng lượng tích cực này nhé!',
];

interface WorkoutSuggestion {
  title: string;
  duration_minutes: number;
  intensity: 'Nhẹ' | 'Vừa' | 'Mạnh';
  estimated_calories: number;
  reason: string;
}

const DEFAULT_WORKOUT_SUGGESTIONS: WorkoutSuggestion[] = [
  {
    title: 'Chạy bộ 15p',
    duration_minutes: 15,
    intensity: 'Vừa',
    estimated_calories: 140,
    reason: 'Đốt calo nhanh & tăng sức bền',
  },
  {
    title: 'Cardio 15p',
    duration_minutes: 15,
    intensity: 'Vừa',
    estimated_calories: 130,
    reason: 'Gọn nhẹ, dễ tập ngay tại nhà',
  },
  {
    title: 'Đi bộ nhanh 20p',
    duration_minutes: 20,
    intensity: 'Nhẹ',
    estimated_calories: 95,
    reason: 'Nhẹ nhàng, hỗ trợ tiêu hóa tốt',
  },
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

  const [acceptingConsent, setAcceptingConsent] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);

  // Slide-Over Settings Drawer & Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'profile' | 'phrases' | 'admin'>('profile');
  const [manualModal, setManualModal] = useState<'intake' | 'burn' | 'weight' | null>(null);
  const [scanOpen, setScanOpen] = useState(false);

  // Inline Edits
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

  // Manual modal fields
  const [manualTitle, setManualTitle] = useState('');
  const [manualKcal, setManualKcal] = useState('');
  const [manualP, setManualP] = useState('');
  const [manualC, setManualC] = useState('');
  const [manualF, setManualF] = useState('');
  const [manualWeight, setManualWeight] = useState('');

  // AI Scanner fields (Camera + Device Gallery Upload OCR)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [scanStoragePath, setScanStoragePath] = useState<string | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanDetectedType, setScanDetectedType] = useState<'intake' | 'burn'>('intake');
  const [scanOcrNote, setScanOcrNote] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<{
    dish_name: string;
    estimated_grams: number;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
  } | null>(null);

  // Body profile settings fields (empty by default so new users fill their own goals)
  const [heightCm, setHeightCm] = useState('');
  const [curWeight, setCurWeight] = useState('');
  const [targetWeight, setTargetWeight] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<HealthGender>('male');
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>('light');
  const [customGoal, setCustomGoal] = useState('');
  const [rolloverEnabled, setRolloverEnabled] = useState(true);
  const [savingBody, setSavingBody] = useState(false);
  const [wiping, setWiping] = useState(false);

  // AI Food Name -> Calorie state
  const [estimatingFood, setEstimatingFood] = useState(false);
  const [foodAiNote, setFoodAiNote] = useState<string | null>(null);

  // AI Exercise Calculator ("Tính calo vận động") modal state
  const [exerciseModalOpen, setExerciseModalOpen] = useState(false);
  const [sportName, setSportName] = useState('');
  const [sportDuration, setSportDuration] = useState('30');
  const [sportIntensity, setSportIntensity] = useState<'light' | 'moderate' | 'vigorous'>('moderate');
  const [estimatingExercise, setEstimatingExercise] = useState(false);
  const [exerciseAiResult, setExerciseAiResult] = useState<{
    title: string;
    calories: number;
    bmi: number;
    note: string;
  } | null>(null);

  // AI Workout Suggestions state
  const [workoutSuggestions, setWorkoutSuggestions] = useState<WorkoutSuggestion[]>(
    DEFAULT_WORKOUT_SUGGESTIONS,
  );
  const [workoutSummary, setWorkoutSummary] = useState<string | null>(null);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);

  const showWorkoutPraise = useCallback(
    (kcal: number, title: string) => {
      const msg =
        WORKOUT_PRAISE_MESSAGES[Math.floor(Math.random() * WORKOUT_PRAISE_MESSAGES.length)];
      showToast('ok', `${msg} (+${kcal} kcal • ${title})`);
    },
    [showToast],
  );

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

  const ringColor =
    remainingKcal < 0 ? '#F43F5E' : progressRatio >= 0.85 ? '#F59E0B' : '#10B981';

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
      if (!seen.has(preset.title.toLowerCase())) merged.push(preset);
    }
    return merged.slice(0, 8);
  }, [data?.frequentMeals]);

  const bodyPreview = useMemo(() => {
    const h = Number(heightCm);
    const w = Number(curWeight);
    const tw = Number(targetWeight);
    const a = Number(age);
    if (!h || !w || !a) return null;
    const bmr = computeBmrMifflin(w, h, a, gender);
    const tdee = computeTdee(w, h, a, gender, activityLevel);
    const suggested = computeSuggestedCalorieGoal(tdee, w, tw || w);
    return { bmr, tdee, suggested };
  }, [heightCm, curWeight, targetWeight, age, gender, activityLevel]);

  const handleEstimateFoodByName = async () => {
    const clean = manualTitle.trim();
    if (!clean) {
      showToast('err', 'Hãy nhập tên món ăn trước để AI tính calo.');
      return;
    }
    setEstimatingFood(true);
    setFoodAiNote(null);
    try {
      const res = await signedFetch('/api/health/estimate-food', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dish_name: clean }),
      });
      const json = (await res.json()) as {
        dish_name?: string;
        calories?: number;
        protein_g?: number;
        carbs_g?: number;
        fat_g?: number;
        note?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'AI không tính được calo món này.');
      if (json.dish_name) setManualTitle(json.dish_name);
      setManualKcal(String(json.calories ?? 0));
      setManualP(String(json.protein_g ?? 0));
      setManualC(String(json.carbs_g ?? 0));
      setManualF(String(json.fat_g ?? 0));
      setFoodAiNote(
        json.note || 'Lưu ý: Số calo từ AI chỉ mang tính tham khảo, có thể có sai sót.',
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi tính calo AI.');
    } finally {
      setEstimatingFood(false);
    }
  };

  const handleEstimateExerciseByAi = async () => {
    const sport = sportName.trim();
    const mins = Math.round(Number(sportDuration) || 0);
    if (!sport) {
      showToast('err', 'Vui lòng nhập môn thể thao hoặc bài tập.');
      return;
    }
    if (mins <= 0 || mins > 600) {
      showToast('err', 'Thời gian tập phải từ 1 đến 600 phút.');
      return;
    }
    setEstimatingExercise(true);
    setExerciseAiResult(null);
    try {
      const res = await signedFetch('/api/health/estimate-exercise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sport,
          duration_minutes: mins,
          intensity: sportIntensity,
        }),
      });
      const json = (await res.json()) as {
        title?: string;
        calories?: number;
        bmi?: number;
        note?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'AI không tính được calo vận động.');
      setExerciseAiResult({
        title: json.title || `${sport} ${mins}p`,
        calories: Number(json.calories || 0),
        bmi: Number(json.bmi || 0),
        note: json.note || '',
      });
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi tính calo vận động.');
    } finally {
      setEstimatingExercise(false);
    }
  };

  const handleSaveAiExercise = async () => {
    if (!exerciseAiResult) return;
    setBusyAction('save-ai-ex');
    try {
      const res = await signedFetch('/api/health/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'calorie',
          type: 'burn',
          title: exerciseAiResult.title,
          calories: exerciseAiResult.calories,
          logged_date: effectiveDate,
        }),
      });
      if (!res.ok) throw new Error('Không thể lưu buổi tập.');
      setExerciseModalOpen(false);
      setSportName('');
      setExerciseAiResult(null);
      await mutate();
      showWorkoutPraise(exerciseAiResult.calories, exerciseAiResult.title);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi lưu buổi tập.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFetchAiWorkoutSuggestions = async () => {
    setLoadingSuggestions(true);
    try {
      const res = await fetch('/api/health/suggest-workout', { method: 'POST' });
      const json = (await res.json()) as {
        summary?: string;
        suggestions?: WorkoutSuggestion[];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Không tạo được gợi ý vận động.');
      if (json.summary) setWorkoutSummary(json.summary);
      if (Array.isArray(json.suggestions) && json.suggestions.length > 0) {
        setWorkoutSuggestions(json.suggestions);
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi gợi ý AI.');
    } finally {
      setLoadingSuggestions(false);
    }
  };

  // Handlers
  const handleShiftDate = (delta: number) => {
    if (!effectiveDate || !todayDate) return;
    const next = addDaysToVnDateStr(effectiveDate, delta);
    if (next > todayDate) return;
    setSelectedDate(next === todayDate ? '' : next);
  };

  const handleAcceptConsent = async () => {
    setAcceptingConsent(true);
    setConsentError(null);
    try {
      const res = await signedFetch('/api/health/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accepted: true }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Không thể lưu đồng ý bảo mật.');
      }
      await mutate();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi xác nhận bảo mật.';
      setConsentError(msg);
      showToast('err', msg);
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
      showToast('ok', `+${amountMl}ml nước`);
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
      if (!res.ok) throw new Error(json.error || 'Không thể cập nhật mục tiêu.');
      setEditingGoal(false);
      await mutate();
      showToast('ok', `Mục tiêu mới: ${val.toLocaleString('vi-VN')} kcal`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi cập nhật.');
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
      showToast('ok', `Mục tiêu: ${val.toFixed(1)} kg`);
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
      showToast('ok', `Cân nặng: ${val.toFixed(1)} kg`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Lỗi cập nhật.');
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
      showToast('ok', 'Đã lưu thay đổi');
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
        showToast('ok', `Đã ghi ${w.toFixed(1)} kg`);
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
        if (manualModal === 'burn') {
          showWorkoutPraise(kcal, manualTitle.trim());
        } else {
          showToast('ok', `Đã lưu ${manualTitle.trim()}`);
        }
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

  const handleSelectMealPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScanOpen(true);
    setScanBusy(true);
    setScanError(null);
    setScanResult(null);
    setScanStoragePath(null);
    setScanDetectedType('intake');
    setScanOcrNote(null);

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
        detectedType?: 'intake' | 'burn';
        ocrNote?: string;
        storagePath?: string | null;
        error?: string;
      };
      if (!res.ok || !json.analysis) {
        throw new Error(json.error || 'AI không thể phân tích ảnh.');
      }
      setScanResult(json.analysis);
      setScanDetectedType(json.detectedType === 'burn' ? 'burn' : 'intake');
      setScanOcrNote(json.ocrNote || null);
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
          type: scanDetectedType,
          title: scanResult.dish_name.trim() || (scanDetectedType === 'burn' ? 'Buổi tập' : 'Bữa ăn'),
          calories: Math.max(0, Math.round(Number(scanResult.calories) || 0)),
          protein_g:
            scanDetectedType === 'burn' ? 0 : Math.max(0, Math.round(Number(scanResult.protein_g) || 0)),
          carbs_g:
            scanDetectedType === 'burn' ? 0 : Math.max(0, Math.round(Number(scanResult.carbs_g) || 0)),
          fat_g:
            scanDetectedType === 'burn' ? 0 : Math.max(0, Math.round(Number(scanResult.fat_g) || 0)),
          image_storage_path: scanStoragePath,
          logged_date: effectiveDate,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Không thể lưu bản ghi.');
      setScanOpen(false);
      setScanResult(null);
      setScanStoragePath(null);
      setScanOcrNote(null);
      await mutate();
      if (scanDetectedType === 'burn') {
        showWorkoutPraise(Math.round(Number(scanResult.calories) || 0), scanResult.dish_name);
      } else {
        showToast('ok', `Đã thêm ${scanResult.dish_name}`);
      }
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
      showToast('ok', 'Đã lưu hồ sơ sức khỏe');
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

  const handleResetGlobalModelFromStage = async () => {
    if (data?.me.role !== 'admin') return;
    await signedFetch('/api/health/global-coach', { method: 'DELETE' }).catch(() => undefined);
    await mutate();
    showToast('ok', 'Đã đặt lại model 3D mặc định.');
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

  // VisionOS Liquid Glass Surface Tokens
  const canvasBg = 'vision-canvas text-slate-900 dark:text-white';
  const cardSurface = 'glass-card';

  if (isLoading || !data) {
    return (
      <div className={`flex min-h-screen items-center justify-center p-6 ${canvasBg}`}>
        <div className="glass-pill flex items-center gap-2.5 rounded-full px-5 py-3 text-sm font-medium">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
          Đang tải không gian sức khỏe...
        </div>
      </div>
    );
  }

  if (!data.profile?.health_privacy_accepted_at) {
    return (
      <div className={`min-h-screen ${canvasBg}`}>
        <HealthConsentModal
          saving={acceptingConsent}
          errorMessage={consentError}
          onAccept={handleAcceptConsent}
          onBackToChores={() => router.push('/')}
        />
      </div>
    );
  }

  // First-time Goal Setup right after Privacy Consent (no fake pre-filled defaults)
  const needsOnboarding =
    !data.profile?.height_cm ||
    !data.profile?.current_weight_kg ||
    !data.profile?.daily_calorie_goal;

  if (needsOnboarding) {
    return (
      <div className={`min-h-screen ${canvasBg} flex items-center justify-center p-4 sm:p-6`}>
        <form
          onSubmit={handleSaveBodyProfile}
          className="glass-card w-full max-w-lg p-6 sm:p-8 space-y-5"
        >
          <div>
            <span className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold text-emerald-500">
              <Sparkles className="h-3.5 w-3.5" />
              Thiết lập mục tiêu ban đầu
            </span>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight">
              Điền chỉ số &amp; mục tiêu của bạn
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Thông tin này chỉ lưu riêng cho tài khoản của bạn để tính BMI, calo ngày và lượng calo tiêu hao khi tập luyện.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-400">Chiều cao (cm) *</span>
              <input
                type="number"
                required
                min={100}
                max={250}
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
                placeholder="VD: 168"
                className="glass-card-inner mt-1 w-full px-3.5 py-2.5 text-sm tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-400">Tuổi *</span>
              <input
                type="number"
                required
                min={12}
                max={110}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="VD: 25"
                className="glass-card-inner mt-1 w-full px-3.5 py-2.5 text-sm tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-400">Cân nặng hiện tại (kg) *</span>
              <input
                type="number"
                step="0.1"
                required
                min={25}
                max={250}
                value={curWeight}
                onChange={(e) => setCurWeight(e.target.value)}
                placeholder="VD: 65.0"
                className="glass-card-inner mt-1 w-full px-3.5 py-2.5 text-sm tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-400">Cân nặng mục tiêu (kg) *</span>
              <input
                type="number"
                step="0.1"
                required
                min={25}
                max={250}
                value={targetWeight}
                onChange={(e) => setTargetWeight(e.target.value)}
                placeholder="VD: 60.0"
                className="glass-card-inner mt-1 w-full px-3.5 py-2.5 text-sm tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-400">Giới tính</span>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as HealthGender)}
                className="glass-card-inner mt-1 w-full px-3.5 py-2.5 text-sm bg-transparent"
              >
                <option value="male" className="text-slate-900">Nam</option>
                <option value="female" className="text-slate-900">Nữ</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-400">Mức vận động</span>
              <select
                value={activityLevel}
                onChange={(e) => setActivityLevel(e.target.value as ActivityLevel)}
                className="glass-card-inner mt-1 w-full px-3.5 py-2.5 text-sm bg-transparent"
              >
                {ACTIVITY_LABELS.map((item) => (
                  <option key={item.key} value={item.key} className="text-slate-900">
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {bodyPreview && (
            <div className="glass-card-inner px-4 py-2.5 text-xs tabular-nums">
              Gợi ý khoa học: BMR <strong>{bodyPreview.bmr}</strong> • TDEE{' '}
              <strong>{bodyPreview.tdee}</strong> • Nên nạp{' '}
              <strong className="text-emerald-500">{bodyPreview.suggested} kcal/ngày</strong>
            </div>
          )}

          <label className="block">
            <span className="text-xs font-medium text-slate-400">
              Mục tiêu calo/ngày (để trống nếu dùng mức gợi ý)
            </span>
            <input
              type="number"
              min={1000}
              max={5000}
              value={customGoal}
              onChange={(e) => setCustomGoal(e.target.value)}
              placeholder={bodyPreview ? `Gợi ý: ${bodyPreview.suggested} kcal` : 'VD: 1800'}
              className="glass-card-inner mt-1 w-full px-3.5 py-2.5 text-sm tabular-nums focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => router.push('/')}
              className="glass-pill h-12 px-5 rounded-full text-xs font-semibold"
            >
              Về Việc nhà
            </button>
            <button
              type="submit"
              disabled={savingBody}
              className="btn-luminous flex-1 h-12 rounded-full text-sm font-semibold disabled:opacity-50"
            >
              {savingBody ? 'Đang lưu...' : 'Lưu mục tiêu & Bắt đầu'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // Concentric Apple Watch / Oura Luminous Rings Geometry
  const outerRadius = 82;
  const outerCirc = 2 * Math.PI * outerRadius;
  const outerFilled = outerCirc * Math.min(1, Math.max(0.02, progressRatio));

  const waterTargetMl = 2000;
  const waterRatio = Math.min(1, Math.max(0, (data.todayWaterMl || 0) / waterTargetMl));
  const innerRadius = 64;
  const innerCirc = 2 * Math.PI * innerRadius;
  const innerFilled = innerCirc * Math.max(0.02, waterRatio);

  const waterSegments = 8;
  const filledWaterSegments = Math.min(
    waterSegments,
    Math.floor((data.todayWaterMl || 0) / (waterTargetMl / waterSegments)),
  );

  const ringGradStart =
    remainingKcal < 0 ? '#FB7185' : progressRatio >= 0.85 ? '#FBBF24' : '#34D399';
  const ringGradEnd =
    remainingKcal < 0 ? '#E11D48' : progressRatio >= 0.85 ? '#F97316' : '#06B6D4';

  const deltaWeight =
    currentWeightKg !== null && targetWeightKg !== null
      ? Math.round((currentWeightKg - targetWeightKg) * 10) / 10
      : null;

  return (
    <div className={`min-h-screen ${canvasBg} pb-36 transition-colors duration-300`}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void handleSelectMealPhoto(e)}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleSelectMealPhoto(e)}
      />

      {/* TOP BAR: VISIONOS TRANSLUCENT GLASS BAR */}
      <header
        className="glass-bar sticky top-0 z-30"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 10px)' }}
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 pb-3 sm:px-6">
          {/* VisionOS Glass Segmented Switcher */}
          <div className="glass-pill inline-flex items-center rounded-full p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => router.push('/')}
              className="rounded-full px-3.5 py-1.5 text-slate-600 transition hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              Việc nhà
            </button>
            <span className="btn-luminous rounded-full px-3.5 py-1.5">
              Sức khỏe
            </span>
          </div>

          {/* Clean Glass Date Capsule */}
          <div className="glass-pill inline-flex items-center gap-0.5 rounded-full px-1 py-1">
            <button
              type="button"
              onClick={() => handleShiftDate(-1)}
              aria-label="Ngày trước"
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition hover:text-emerald-500 dark:text-slate-400"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[68px] text-center text-xs font-semibold tabular-nums">
              {formatDateLabel(effectiveDate, todayDate)}
            </span>
            <button
              type="button"
              onClick={() => handleShiftDate(1)}
              disabled={isToday}
              aria-label="Ngày sau"
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition hover:text-emerald-500 disabled:opacity-30 dark:text-slate-400"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Theme + Settings Glass Buttons */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Đổi giao diện sáng/tối"
              className="glass-pill flex h-9 w-9 items-center justify-center rounded-full transition hover:scale-105 active:scale-95"
            >
              {darkMode ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4 text-indigo-600" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setSettingsTab('profile');
                setSettingsOpen(true);
              }}
              aria-label="Cài đặt"
              className="glass-pill flex h-9 w-9 items-center justify-center rounded-full transition hover:scale-105 active:scale-95"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* TOAST */}
      {toast && (
        <div className="fixed left-1/2 top-20 z-50 -translate-x-1/2">
          <div
            className={`glass-pill rounded-full px-4 py-2 text-xs font-semibold ${
              toast.type === 'ok' ? 'text-emerald-500' : 'text-rose-500'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* MAIN 3-TIER VISIONOS SPATIAL LAYOUT */}
      <main className="mx-auto max-w-5xl space-y-5 px-4 pt-5 sm:px-6 sm:pt-7">
        {/* TIER 1 — HERO SHOWCASE: LUMINOUS CONCENTRIC RINGS | 3D SPATIAL COACH */}
        <section className="grid grid-cols-1 gap-5 md:grid-cols-12">
          <div className={`${cardSurface} flex flex-col justify-between p-5 sm:p-7 md:col-span-7`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
                  Năng lượng hôm nay
                </span>
              </div>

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
                    className="w-20 rounded-xl border border-white/20 bg-black/40 px-2.5 py-1 text-right text-xs font-semibold tabular-nums focus:border-emerald-400 focus:outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveInlineGoal()}
                    disabled={busyAction === 'inline-goal'}
                    className="btn-luminous rounded-full p-1.5"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingGoal(false)}
                    className="rounded-full p-1.5 text-slate-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setGoalDraft(String(data.baseDailyGoal));
                    setEditingGoal(true);
                  }}
                  className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold tabular-nums transition hover:scale-[1.02]"
                >
                  Mục tiêu {effectiveGoal.toLocaleString('vi-VN')} kcal
                  <Pencil className="h-3 w-3 opacity-60" />
                </button>
              )}
            </div>

            {/* Concentric Glowing Apple Watch Activity Rings + Macro Capsules */}
            <div className="my-5 flex flex-col items-center gap-6 sm:flex-row">
              <div className="relative flex h-[206px] w-[206px] shrink-0 items-center justify-center">
                <svg viewBox="0 0 206 206" className="h-full w-full -rotate-90 overflow-visible">
                  <defs>
                    <linearGradient id="calRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor={ringGradStart} />
                      <stop offset="100%" stopColor={ringGradEnd} />
                    </linearGradient>
                    <linearGradient id="waterRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#38BDF8" />
                      <stop offset="100%" stopColor="#818CF8" />
                    </linearGradient>
                    <filter id="ringGlow" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="4" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>

                  {/* Outer Track (Calories) */}
                  <circle
                    cx="103"
                    cy="103"
                    r={outerRadius}
                    fill="none"
                    stroke={darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)'}
                    strokeWidth="12"
                  />
                  <circle
                    cx="103"
                    cy="103"
                    r={outerRadius}
                    fill="none"
                    stroke="url(#calRingGrad)"
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={`${outerFilled} ${outerCirc}`}
                    filter="url(#ringGlow)"
                    className="transition-all duration-700 ease-out"
                  />

                  {/* Inner Track (Hydration) */}
                  <circle
                    cx="103"
                    cy="103"
                    r={innerRadius}
                    fill="none"
                    stroke={darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)'}
                    strokeWidth="9"
                  />
                  <circle
                    cx="103"
                    cy="103"
                    r={innerRadius}
                    fill="none"
                    stroke="url(#waterRingGrad)"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={`${innerFilled} ${innerCirc}`}
                    className="transition-all duration-700 ease-out"
                  />
                </svg>

                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {remainingKcal >= 0 ? 'Còn lại' : 'Vượt'}
                  </span>
                  <span
                    className="mt-0.5 text-[42px] font-extrabold leading-none tracking-[-0.04em] tabular-nums"
                    style={{ color: remainingKcal < 0 ? '#FB7185' : undefined }}
                  >
                    {Math.abs(remainingKcal).toLocaleString('vi-VN')}
                  </span>
                  <span className="mt-1 text-[11px] font-medium text-slate-400">kcal</span>
                </div>
              </div>

              {/* 3 Luminous Glass Macro Capsules */}
              <div className="w-full flex-1 space-y-3">
                {[
                  {
                    label: 'Đạm',
                    value: data.todayProteinG,
                    target: macroTargets.pTarget,
                    grad: 'linear-gradient(90deg, #10B981, #06B6D4)',
                  },
                  {
                    label: 'Tinh bột',
                    value: data.todayCarbsG,
                    target: macroTargets.cTarget,
                    grad: 'linear-gradient(90deg, #F59E0B, #F97316)',
                  },
                  {
                    label: 'Béo',
                    value: data.todayFatG,
                    target: macroTargets.fTarget,
                    grad: 'linear-gradient(90deg, #F43F5E, #EC4899)',
                  },
                ].map((m) => {
                  const pct = Math.min(100, Math.round((m.value / Math.max(1, m.target)) * 100));
                  return (
                    <div key={m.label} className="glass-card-inner px-4 py-2.5">
                      <div className="mb-1.5 flex items-baseline justify-between text-xs">
                        <span className="font-semibold text-slate-500 dark:text-slate-400">
                          {m.label}
                        </span>
                        <span className="font-bold tabular-nums">
                          {m.value}g{' '}
                          <span className="font-normal text-slate-400">/ {m.target}g</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/10">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${pct}%`, background: m.grad }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Clean Glass Footer Strip */}
            <div className="glass-card-inner grid grid-cols-3 divide-x divide-slate-900/10 py-2.5 text-center text-xs dark:divide-white/10">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Nạp
                </div>
                <div className="mt-0.5 text-sm font-bold tabular-nums">
                  {intakeKcal.toLocaleString('vi-VN')}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Đốt
                </div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-emerald-500">
                  +{burnKcal.toLocaleString('vi-VN')}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Bù hôm qua
                </div>
                <div
                  className={`mt-0.5 text-sm font-bold tabular-nums ${
                    rolloverDeduction > 0 ? 'text-rose-500' : 'text-slate-400'
                  }`}
                >
                  {rolloverDeduction > 0 ? `-${rolloverDeduction.toLocaleString('vi-VN')}` : '0'}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: 3D COACH SHOWCASE */}
          <div className="md:col-span-5">
            <CoachCharacter3D
              mood={coachMood}
              appearance={data.profile?.coach_appearance || DEFAULT_COACH_APPEARANCE}
              phrases={
                data.globalCoach?.coach_phrases ||
                data.profile?.coach_phrases ||
                DEFAULT_COACH_PHRASES
              }
              voiceGender={
                data.globalCoach?.coach_voice_gender ||
                data.profile?.coach_voice_gender ||
                'female'
              }
              globalCoach={data.globalCoach || DEFAULT_GLOBAL_COACH_CONFIG}
              customGlbUrl={data.profile?.custom_coach_glb_url || null}
              darkMode={darkMode}
              onResetDefaultModel={handleResetGlobalModelFromStage}
            />
          </div>
        </section>

        {/* TIER 2 — TWO BALANCED BENTO CARDS */}
        <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* WEIGHT & BMI CARD */}
          <div className={`${cardSurface} p-5 sm:p-7`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-zinc-400">Cân nặng &amp; BMI</div>

                {editingWeightId !== null || weightInlineDraft !== '' ? (
                  <div className="mt-2 flex items-center gap-1.5">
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
                      className={`w-24 rounded-2xl border px-3 py-1.5 text-xl font-bold tabular-nums focus:border-emerald-500 focus:outline-none ${
                        darkMode ? 'border-white/15 bg-black text-white' : 'border-black/15 bg-[#F5F5F7]'
                      }`}
                      autoFocus
                    />
                    <span className="text-sm text-zinc-400">kg</span>
                    <button
                      type="button"
                      onClick={() => void handleSaveInlineWeight()}
                      className="rounded-full bg-emerald-500 p-2 text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingWeightId(null);
                        setWeightInlineDraft('');
                      }}
                      className="rounded-full p-2 text-zinc-400"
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
                    className="group mt-1.5 flex items-baseline gap-1.5 text-left"
                    title="Chạm để sửa cân nặng"
                  >
                    <span className="text-[48px] font-bold leading-none tracking-[-0.03em] tabular-nums">
                      {currentWeightKg !== null ? currentWeightKg.toFixed(1) : '--'}
                    </span>
                    <span className="text-sm font-medium text-zinc-400">kg</span>
                    <Pencil className="h-3.5 w-3.5 text-zinc-500 opacity-0 transition group-hover:opacity-100" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setManualWeight(currentWeightKg ? String(currentWeightKg) : '');
                  setManualModal('weight');
                }}
                className="btn-luminous inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
              >
                <Scale className="h-3.5 w-3.5" />
                Ghi cân nặng
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              {bmiInfo && (
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                    bmiInfo.label === 'Bình thường'
                      ? 'bg-emerald-500/12 text-emerald-500'
                      : bmiInfo.label === 'Béo phì'
                        ? 'bg-rose-500/12 text-rose-500'
                        : 'bg-amber-500/12 text-amber-500'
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
                    className={`w-16 rounded-xl border px-2 py-1 text-xs tabular-nums ${
                      darkMode ? 'border-white/15 bg-black text-white' : 'border-black/15 bg-[#F5F5F7]'
                    }`}
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveInlineTargetWeight()}
                    className="rounded-full bg-emerald-500 p-1 text-white"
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
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 transition hover:text-emerald-500 tabular-nums"
                >
                  {targetWeightKg !== null
                    ? `Mục tiêu ${targetWeightKg.toFixed(1)}kg${
                        deltaWeight !== null && deltaWeight !== 0
                          ? ` (${deltaWeight > 0 ? `-${deltaWeight.toFixed(1)}` : `+${Math.abs(deltaWeight).toFixed(1)}`}kg)`
                          : ''
                      }`
                    : 'Đặt mục tiêu'}
                  <Pencil className="h-3 w-3 opacity-60" />
                </button>
              )}
            </div>

            <div className="mt-3">
              {data.weightLogs.length > 0 ? (
                <WeightChart logs={data.weightLogs} targetWeightKg={targetWeightKg} />
              ) : (
                <div className="flex h-28 items-center justify-center text-xs text-zinc-500">
                  Bấm + Cân để bắt đầu theo dõi xu hướng cân nặng
                </div>
              )}
            </div>
          </div>

          {/* WATER & EXERCISE CARD */}
          <div className={`${cardSurface} flex flex-col justify-between gap-6 p-5 sm:p-7`}>
            {/* Water */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-zinc-400">Nước uống</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-3xl font-bold tracking-[-0.02em] tabular-nums">
                      {(data.todayWaterMl || 0).toLocaleString('vi-VN')}
                    </span>
                    <span className="text-xs text-zinc-400">
                      / {waterTargetMl.toLocaleString('vi-VN')} ml
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAddWater(250)}
                  disabled={busyAction === 'water'}
                  className="btn-luminous inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  <Droplets className="h-3.5 w-3.5" />
                  +250ml
                </button>
              </div>

              <div className="mt-4 grid grid-cols-8 gap-2">
                {Array.from({ length: waterSegments }).map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void handleAddWater(250)}
                    aria-label="Thêm 250ml nước"
                    className={`h-3 rounded-full transition-all duration-300 ${
                      idx < filledWaterSegments
                        ? 'bg-gradient-to-r from-sky-400 to-emerald-400 shadow-[0_0_12px_rgba(56,189,248,0.45)]'
                        : darkMode
                          ? 'bg-white/[0.08] hover:bg-white/15'
                          : 'bg-slate-900/[0.07] hover:bg-slate-900/12'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className={`h-px w-full ${darkMode ? 'bg-white/[0.08]' : 'bg-black/[0.06]'}`} />

            {/* Exercise Burn */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-zinc-400">Vận động đốt calo</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-3xl font-bold tracking-[-0.02em] tabular-nums text-emerald-500">
                      +{burnKcal.toLocaleString('vi-VN')}
                    </span>
                    <span className="text-xs text-zinc-400">kcal</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setExerciseAiResult(null);
                      setExerciseModalOpen(true);
                    }}
                    className="btn-luminous inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Tính calo vận động
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManualTitle('');
                      setManualKcal('');
                      setManualModal('burn');
                    }}
                    className="glass-pill inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-semibold transition active:scale-95"
                  >
                    <Flame className="h-3.5 w-3.5 text-amber-500" />+ Tập
                  </button>
                </div>
              </div>

              <div className="mt-3.5 flex flex-wrap gap-2">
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
                      showWorkoutPraise(preset.calories, preset.title);
                    }}
                    className="glass-pill rounded-full px-3 py-1.5 text-xs font-medium tabular-nums transition hover:scale-[1.02] active:scale-95"
                  >
                    {preset.title} • {preset.calories}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* AI WORKOUT RECOMMENDATIONS CARD (WITH EXPLICIT AI DISCLAIMER) */}
        <section className={`${cardSurface} p-5 sm:p-7`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-500">
                <Sparkles className="h-3.5 w-3.5" />
                Gợi ý thể dục bằng AI
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {workoutSummary ||
                  'Hành động đơn giản nên làm tiếp theo dựa trên lượng calo và BMI hiện tại của bạn.'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleFetchAiWorkoutSuggestions()}
              disabled={loadingSuggestions}
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition hover:scale-[1.02] active:scale-95 disabled:opacity-50"
            >
              {loadingSuggestions ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
              )}
              {loadingSuggestions ? 'AI đang gợi ý...' : 'Cập nhật gợi ý AI'}
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {workoutSuggestions.map((item) => (
              <div
                key={item.title}
                className="glass-card-inner flex flex-col justify-between gap-3 p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">{item.title}</span>
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-500 tabular-nums">
                      ~{item.estimated_calories} kcal
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Cường độ {item.intensity} • {item.reason}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    haptic(15);
                    await signedFetch('/api/health/logs', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        kind: 'calorie',
                        type: 'burn',
                        title: item.title,
                        calories: item.estimated_calories,
                        logged_date: effectiveDate,
                      }),
                    });
                    await mutate();
                    showWorkoutPraise(item.estimated_calories, item.title);
                  }}
                  className="glass-pill w-full rounded-full py-1.5 text-xs font-semibold text-emerald-500 transition hover:bg-emerald-500/15 active:scale-95"
                >
                  + Đã tập xong
                </button>
              </div>
            ))}
          </div>

          <p className="mt-3 text-[11px] text-amber-500/90">
            * Lưu ý: Gợi ý bài tập và số calo do AI ước tính chỉ mang tính tham khảo, có thể có sai sót và không thay thế tư vấn y tế.
          </p>
        </section>

        {/* TIER 3 — ACTIVITY TIMELINE & MÓN HAY ĂN */}
        <section className={`${cardSurface} p-5 sm:p-7`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              Nhật ký {formatDateLabel(effectiveDate, todayDate).toLowerCase()}
            </h2>
            <span className="text-xs text-zinc-400">Chạm dòng để sửa nhanh</span>
          </div>

          {/* Horizontal Món hay ăn chips */}
          <div className="mt-4">
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 no-scrollbar">
              {quickMealChips.map((chip) => {
                const isChipBusy = busyAction === `chip:${chip.title}`;
                return (
                  <button
                    key={chip.title}
                    type="button"
                    disabled={isChipBusy}
                    onClick={() => void handleQuickReuseMeal(chip)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition active:scale-95 ${
                      darkMode
                        ? 'bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                        : 'bg-[#F5F5F7] text-zinc-800 hover:bg-zinc-200/80'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5 text-emerald-500" />
                    <span>{chip.title}</span>
                    <span className="tabular-nums text-zinc-400">{chip.calories}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Clean Borderless Timeline Rows */}
          <div
            className={`mt-4 divide-y ${
              darkMode ? 'divide-white/[0.06]' : 'divide-black/[0.05]'
            }`}
          >
            {data.todayCalorieLogs.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                Chưa có hoạt động nào. Bấm <strong>Quét món AI</strong> hoặc chọn nhanh món ở trên.
              </div>
            ) : (
              data.todayCalorieLogs.map((log) => {
                const isEditing = editingLogId === log.id;
                const isBurn = log.type === 'burn';
                const timeStr = formatIsoToVn(log.created_at).slice(11, 16);

                if (isEditing) {
                  return (
                    <div key={log.id} className="space-y-3 py-4">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <input
                          type="text"
                          value={logDraft.title}
                          onChange={(e) =>
                            setLogDraft((d) => ({ ...d, title: e.target.value }))
                          }
                          className={`sm:col-span-6 rounded-2xl border px-3.5 py-2 text-sm ${
                            darkMode
                              ? 'border-white/15 bg-black text-white'
                              : 'border-black/15 bg-[#F5F5F7]'
                          }`}
                        />
                        <input
                          type="number"
                          value={logDraft.calories}
                          onChange={(e) =>
                            setLogDraft((d) => ({ ...d, calories: e.target.value }))
                          }
                          className={`sm:col-span-3 rounded-2xl border px-3.5 py-2 text-sm tabular-nums ${
                            darkMode
                              ? 'border-white/15 bg-black text-white'
                              : 'border-black/15 bg-[#F5F5F7]'
                          }`}
                        />
                        <div className="flex items-center justify-end gap-1.5 sm:col-span-3">
                          <button
                            type="button"
                            onClick={() => void handleSaveInlineLog(log)}
                            disabled={busyAction === `edit:${log.id}`}
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Lưu
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingLogId(null)}
                            className="rounded-full px-3 py-2 text-xs text-zinc-400"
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
                              <span className="text-[11px] text-zinc-400">{f.label}</span>
                              <input
                                type="number"
                                value={logDraft[f.k]}
                                onChange={(e) =>
                                  setLogDraft((d) => ({ ...d, [f.k]: e.target.value }))
                                }
                                className={`mt-1 w-full rounded-xl border px-2.5 py-1.5 text-xs tabular-nums ${
                                  darkMode
                                    ? 'border-white/10 bg-black text-white'
                                    : 'border-black/10 bg-[#F5F5F7]'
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
                    className="group flex items-center justify-between gap-3 py-3.5"
                  >
                    <button
                      type="button"
                      onClick={() => startEditLog(log)}
                      className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                    >
                      {log.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={log.image_url}
                          alt={log.title}
                          className="h-11 w-11 shrink-0 rounded-2xl object-cover"
                        />
                      ) : (
                        <div
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                            isBurn
                              ? 'bg-emerald-500/12 text-emerald-500'
                              : darkMode
                                ? 'bg-white/[0.06] text-zinc-300'
                                : 'bg-[#F5F5F7] text-zinc-600'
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
                        <div className="mt-0.5 flex items-center gap-2 text-xs tabular-nums text-zinc-400">
                          <span>{timeStr}</span>
                          {!isBurn && (log.protein_g > 0 || log.carbs_g > 0 || log.fat_g > 0) && (
                            <span>
                              P {log.protein_g} • C {log.carbs_g} • F {log.fat_g}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2">
                      <span
                        className={`text-sm font-semibold tabular-nums ${
                          isBurn ? 'text-emerald-500' : ''
                        }`}
                      >
                        {isBurn ? '-' : '+'}
                        {log.calories.toLocaleString('vi-VN')}
                        <span className="ml-1 text-xs font-normal text-zinc-500">kcal</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteLog(log.id)}
                        disabled={busyAction === `del:${log.id}`}
                        aria-label="Xóa mục nhật ký"
                        className="rounded-full p-2 text-zinc-500 transition hover:bg-rose-500/10 hover:text-rose-500"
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

      {/* FLOATING VISIONOS LIQUID GLASS DOCK */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-2.5 pb-[calc(1.1rem+env(safe-area-inset-bottom))]">
        <div className="glass-dock pointer-events-auto flex max-w-full items-center gap-1 sm:gap-1.5 rounded-full p-1.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-luminous inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold"
          >
            <Camera className="h-4 w-4" />
            Chụp AI
          </button>
          <button
            type="button"
            onClick={() => {
              setManualWeight(currentWeightKg ? String(currentWeightKg) : '');
              setManualModal('weight');
            }}
            className="glass-pill inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-3 sm:px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-emerald-500 transition hover:scale-[1.02] hover:bg-emerald-500/20 active:scale-95"
          >
            <Scale className="h-4 w-4" />
            <span>Cân nặng</span>
          </button>
          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            className="glass-pill inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 sm:px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition hover:scale-[1.02] active:scale-95"
          >
            <ImagePlus className="h-4 w-4 text-emerald-500" />
            <span className="hidden xs:inline sm:inline">Tải ảnh</span>
            <span className="xs:hidden sm:hidden">Ảnh</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setManualTitle('');
              setManualKcal('');
              setManualP('');
              setManualC('');
              setManualF('');
              setFoodAiNote(null);
              setManualModal('intake');
            }}
            className="glass-pill inline-flex shrink-0 items-center gap-1 rounded-full px-3 sm:px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition hover:scale-[1.02] active:scale-95"
          >
            <Plus className="h-4 w-4" />
            Nhập tay
          </button>
        </div>
      </div>

      {/* AI MEAL SCANNER RESULT MODAL */}
      {scanOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-md sm:items-center sm:p-4"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 20px) + 12px)' }}
        >
          <div
            className={`w-full max-w-md rounded-t-3xl border p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:rounded-3xl ${
              darkMode ? 'border-white/10 bg-[#141416]' : 'border-black/5 bg-white'
            }`}
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="inline-flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="h-4 w-4 text-emerald-500" />
                Phân tích bữa ăn AI
              </div>
              <button
                type="button"
                onClick={() => setScanOpen(false)}
                className={`flex h-9 w-9 items-center justify-center rounded-full ${
                  darkMode ? 'bg-white/10' : 'bg-[#F5F5F7]'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {scanPreviewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={scanPreviewUrl}
                alt="Preview"
                className="mb-4 h-44 w-full rounded-2xl object-cover"
              />
            )}

            {scanBusy && (
              <div className="flex items-center justify-center gap-2 py-6 text-sm text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
                Gemini AI đang phân tích món ăn &amp; nhãn chai...
              </div>
            )}

            {scanError && (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-500">
                {scanError}
              </div>
            )}

            {scanResult && !scanBusy && (
              <div className="space-y-3.5">
                {scanOcrNote && (
                  <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-[11px] font-medium text-emerald-500">
                    {scanOcrNote}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-black/20 p-1 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setScanDetectedType('intake')}
                    className={`rounded-xl py-2 transition ${
                      scanDetectedType === 'intake'
                        ? 'bg-emerald-500 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Nạp vào (Món ăn)
                  </button>
                  <button
                    type="button"
                    onClick={() => setScanDetectedType('burn')}
                    className={`rounded-xl py-2 transition ${
                      scanDetectedType === 'burn'
                        ? 'bg-amber-500 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Đốt tập (Thể dục)
                  </button>
                </div>

                <label className="block">
                  <span className="text-xs text-zinc-400">
                    {scanDetectedType === 'burn' ? 'Tên buổi tập' : 'Tên món ăn'}
                  </span>
                  <input
                    type="text"
                    value={scanResult.dish_name}
                    onChange={(e) =>
                      setScanResult((r) => (r ? { ...r, dish_name: e.target.value } : r))
                    }
                    className={`mt-1 w-full rounded-2xl border px-3.5 py-2.5 text-sm ${
                      darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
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
                      <span className="text-[11px] text-zinc-400">{field.label}</span>
                      <input
                        type="number"
                        value={scanResult[field.k]}
                        onChange={(e) =>
                          setScanResult((r) =>
                            r ? { ...r, [field.k]: Number(e.target.value) || 0 } : r,
                          )
                        }
                        className={`mt-1 w-full rounded-2xl border px-3 py-2 text-sm font-semibold tabular-nums ${
                          darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
                        }`}
                      />
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void handleSaveScannedMeal()}
                  disabled={busyAction === 'save-scan'}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                >
                  {busyAction === 'save-scan' && <Loader2 className="h-4 w-4 animate-spin" />}
                  Lưu vào nhật ký
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MANUAL INPUT MODAL */}
      {manualModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-md sm:items-center sm:p-4"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 20px) + 12px)' }}
        >
          <form
            onSubmit={handleManualSubmit}
            className={`w-full max-w-md space-y-4 rounded-t-3xl border p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:rounded-3xl ${
              darkMode ? 'border-white/10 bg-[#141416]' : 'border-black/5 bg-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {manualModal === 'weight'
                  ? 'Ghi cân nặng mới'
                  : manualModal === 'burn'
                    ? 'Thêm vận động'
                    : 'Nhập món ăn'}
              </h3>
              <button
                type="button"
                onClick={() => setManualModal(null)}
                className={`flex h-9 w-9 items-center justify-center rounded-full ${
                  darkMode ? 'bg-white/10' : 'bg-[#F5F5F7]'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {manualModal === 'weight' ? (
              <label className="block">
                <span className="text-xs text-zinc-400">Cân nặng (kg)</span>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={manualWeight}
                  onChange={(e) => setManualWeight(e.target.value)}
                  placeholder="VD: 63.5"
                  className={`mt-1.5 w-full rounded-2xl border px-4 py-3 text-xl font-bold tabular-nums ${
                    darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
                  }`}
                  autoFocus
                />
              </label>
            ) : (
              <>
                <div className="space-y-2">
                  <label className="block">
                    <span className="text-xs text-zinc-400">
                      {manualModal === 'burn' ? 'Hoạt động' : 'Tên món ăn'}
                    </span>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        type="text"
                        required
                        value={manualTitle}
                        onChange={(e) => {
                          setManualTitle(e.target.value);
                          setFoodAiNote(null);
                        }}
                        placeholder={manualModal === 'burn' ? 'VD: Chạy bộ 30p' : 'VD: 1 tô phở bò tái'}
                        className={`flex-1 rounded-2xl border px-3.5 py-2.5 text-sm ${
                          darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
                        }`}
                        autoFocus
                      />
                      {manualModal === 'intake' && (
                        <button
                          type="button"
                          onClick={() => void handleEstimateFoodByName()}
                          disabled={estimatingFood || !manualTitle.trim()}
                          className="btn-luminous inline-flex shrink-0 items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                        >
                          {estimatingFood ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          AI tính calo
                        </button>
                      )}
                    </div>
                  </label>
                  {manualModal === 'intake' && foodAiNote && (
                    <p className="text-[11px] text-emerald-500">{foodAiNote}</p>
                  )}
                </div>

                <label className="block">
                  <span className="text-xs text-zinc-400">Calo (kcal)</span>
                  <input
                    type="number"
                    required
                    value={manualKcal}
                    onChange={(e) => setManualKcal(e.target.value)}
                    placeholder="VD: 450"
                    className={`mt-1.5 w-full rounded-2xl border px-3.5 py-2.5 text-sm font-semibold tabular-nums ${
                      darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
                    }`}
                  />
                </label>

                {manualModal === 'intake' && (
                  <div className="grid grid-cols-3 gap-2.5">
                    {[
                      { val: manualP, set: setManualP, label: 'Đạm (g)' },
                      { val: manualC, set: setManualC, label: 'Tinh bột (g)' },
                      { val: manualF, set: setManualF, label: 'Béo (g)' },
                    ].map((f) => (
                      <label key={f.label} className="block">
                        <span className="text-[11px] text-zinc-400">{f.label}</span>
                        <input
                          type="number"
                          value={f.val}
                          onChange={(e) => f.set(e.target.value)}
                          placeholder="0"
                          className={`mt-1 w-full rounded-2xl border px-3 py-2 text-xs tabular-nums ${
                            darkMode
                              ? 'border-white/10 bg-black text-white'
                              : 'border-black/10 bg-[#F5F5F7]'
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
              className="w-full rounded-2xl bg-emerald-500 py-3 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
            >
              Lưu ngay
            </button>
          </form>
        </div>
      )}

      {/* AI EXERCISE CALORIE CALCULATOR MODAL ("TÍNH CALO VẬN ĐỘNG") */}
      {exerciseModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-md sm:items-center sm:p-4"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 20px) + 12px)' }}
        >
          <div className="glass-card w-full max-w-md space-y-4 rounded-b-none sm:rounded-[28px] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between">
              <div className="inline-flex items-center gap-2 text-base font-bold">
                <Sparkles className="h-4 w-4 text-emerald-500" />
                Tính calo vận động bằng AI
              </div>
              <button
                type="button"
                onClick={() => setExerciseModalOpen(false)}
                className="glass-pill flex h-9 w-9 items-center justify-center rounded-full"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="glass-card-inner px-3.5 py-2 text-[11px] text-slate-400 tabular-nums">
              Tính theo hồ sơ của bạn:{' '}
              <strong className="text-slate-900 dark:text-white">
                {currentWeightKg ? `${currentWeightKg}kg` : '--'} • {profileHeightCm}cm
                {bmiInfo ? ` • BMI ${bmiInfo.bmi.toFixed(1)}` : ''}
              </strong>
            </div>

            <label className="block">
              <span className="text-xs text-slate-400">Môn thể thao / Bài tập</span>
              <input
                type="text"
                value={sportName}
                onChange={(e) => setSportName(e.target.value)}
                placeholder="VD: Chạy bộ, Cầu lông, Đá bóng, Bơi lội..."
                className="glass-card-inner mt-1.5 w-full px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                autoFocus
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Thời gian chơi (phút)</span>
              <input
                type="number"
                min={1}
                max={600}
                value={sportDuration}
                onChange={(e) => setSportDuration(e.target.value)}
                placeholder="30"
                className="glass-card-inner mt-1.5 w-full px-3.5 py-2.5 text-sm font-semibold tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </label>

            <div>
              <span className="text-xs text-slate-400">Cường độ tập luyện</span>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {(
                  [
                    { key: 'light', label: 'Nhẹ' },
                    { key: 'moderate', label: 'Vừa' },
                    { key: 'vigorous', label: 'Mạnh' },
                  ] as const
                ).map((lvl) => (
                  <button
                    key={lvl.key}
                    type="button"
                    onClick={() => setSportIntensity(lvl.key)}
                    className={`rounded-2xl py-2.5 text-xs font-bold transition ${
                      sportIntensity === lvl.key
                        ? 'btn-luminous'
                        : 'glass-pill text-slate-500 dark:text-slate-300'
                    }`}
                  >
                    {lvl.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleEstimateExerciseByAi()}
              disabled={estimatingExercise || !sportName.trim()}
              className="btn-luminous inline-flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold disabled:opacity-50"
            >
              {estimatingExercise ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {estimatingExercise ? 'AI đang tính calo...' : 'Tính calo đã đốt'}
            </button>

            {exerciseAiResult && (
              <div className="glass-card-inner space-y-3 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-400">
                    {exerciseAiResult.title}
                  </span>
                  <span className="text-2xl font-extrabold text-emerald-500 tabular-nums">
                    -{exerciseAiResult.calories} kcal
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">{exerciseAiResult.note}</p>
                <p className="text-[10px] text-amber-500/90">
                  * Số calo do AI ước tính có thể chênh lệch nhẹ so với thực tế.
                </p>
                <button
                  type="button"
                  onClick={() => void handleSaveAiExercise()}
                  disabled={busyAction === 'save-ai-ex'}
                  className="btn-luminous w-full rounded-full py-2.5 text-sm font-semibold disabled:opacity-50"
                >
                  {busyAction === 'save-ai-ex' ? 'Đang ghi nhận...' : 'Ghi nhận buổi tập'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SLIDE-OVER SETTINGS SHEET (ADMIN: HỒ SƠ | LỜI THOẠI 3D | QUẢN TRỊ 3D; MEMBER: CHỈ HỒ SƠ) */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSettingsOpen(false);
          }}
        >
          <div
            className={`flex h-full w-full max-w-lg flex-col border-l shadow-2xl ${
              darkMode
                ? 'border-white/[0.08] bg-[#000000] text-white'
                : 'border-black/[0.06] bg-[#F5F5F7] text-[#1D1D1F]'
            }`}
            style={{ paddingTop: 'calc(env(safe-area-inset-top, 12px) + 8px)' }}
          >
            {/* Sheet Header + Clean Segmented Tabs */}
            <div
              className={`space-y-3 border-b px-5 pb-4 pt-2 ${
                darkMode ? 'border-white/[0.08]' : 'border-black/[0.06]'
              }`}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Cài đặt Sức khỏe</h2>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Đóng cài đặt"
                  className={`flex h-9 w-9 items-center justify-center rounded-full ${
                    darkMode ? 'bg-white/10 text-white' : 'bg-black/[0.06] text-zinc-800'
                  }`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {data.me.role === 'admin' && (
                <div
                  className={`grid grid-cols-3 gap-1 rounded-2xl p-1 text-xs font-semibold ${
                    darkMode ? 'bg-[#141416]' : 'bg-black/[0.06]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSettingsTab('profile')}
                    className={`rounded-xl py-2 transition ${
                      settingsTab === 'profile'
                        ? darkMode
                          ? 'bg-white text-black'
                          : 'bg-white text-zinc-900 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Hồ sơ &amp; Calo
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsTab('phrases')}
                    className={`rounded-xl py-2 transition ${
                      settingsTab === 'phrases'
                        ? darkMode
                          ? 'bg-white text-black'
                          : 'bg-white text-zinc-900 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Lời thoại 3D
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsTab('admin')}
                    className={`rounded-xl py-2 transition ${
                      settingsTab === 'admin'
                        ? darkMode
                          ? 'bg-white text-black'
                          : 'bg-white text-zinc-900 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Quản trị 3D
                  </button>
                </div>
              )}
            </div>

            {/* Sheet Body */}
            <div className="flex-1 overflow-y-auto p-5 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
              {data.me.role === 'admin' && (settingsTab === 'phrases' || settingsTab === 'admin') ? (
                <HealthCoachSettings
                  section={settingsTab}
                  userRole={data.me.role}
                  appearance={data.profile?.coach_appearance}
                  phrases={data.globalCoach?.coach_phrases || data.profile?.coach_phrases}
                  voiceGender={
                    data.globalCoach?.coach_voice_gender ||
                    data.profile?.coach_voice_gender ||
                    'female'
                  }
                  globalCoach={data.globalCoach}
                  customGlbUrl={data.profile?.custom_coach_glb_url}
                  darkMode={darkMode}
                  onSaved={() => void mutate()}
                />
              ) : (
                <form onSubmit={handleSaveBodyProfile} className="space-y-4">
                  <div className={`${cardSurface} space-y-4 p-5`}>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block">
                        <span className="text-xs text-zinc-400">Chiều cao (cm)</span>
                        <input
                          type="number"
                          value={heightCm}
                          onChange={(e) => setHeightCm(e.target.value)}
                          className={`mt-1 w-full rounded-2xl border px-3.5 py-2.5 text-sm tabular-nums ${
                            darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
                          }`}
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs text-zinc-400">Tuổi</span>
                        <input
                          type="number"
                          value={age}
                          onChange={(e) => setAge(e.target.value)}
                          className={`mt-1 w-full rounded-2xl border px-3.5 py-2.5 text-sm tabular-nums ${
                            darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
                          }`}
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs text-zinc-400">Cân hiện tại (kg)</span>
                        <input
                          type="number"
                          step="0.1"
                          value={curWeight}
                          onChange={(e) => setCurWeight(e.target.value)}
                          className={`mt-1 w-full rounded-2xl border px-3.5 py-2.5 text-sm tabular-nums ${
                            darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
                          }`}
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs text-zinc-400">Cân mục tiêu (kg)</span>
                        <input
                          type="number"
                          step="0.1"
                          value={targetWeight}
                          onChange={(e) => setTargetWeight(e.target.value)}
                          className={`mt-1 w-full rounded-2xl border px-3.5 py-2.5 text-sm tabular-nums ${
                            darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
                          }`}
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <label className="block">
                        <span className="text-xs text-zinc-400">Giới tính</span>
                        <select
                          value={gender}
                          onChange={(e) => setGender(e.target.value as HealthGender)}
                          className={`mt-1 w-full rounded-2xl border px-3.5 py-2.5 text-sm ${
                            darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
                          }`}
                        >
                          <option value="male">Nam</option>
                          <option value="female">Nữ</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-xs text-zinc-400">Mức vận động</span>
                        <select
                          value={activityLevel}
                          onChange={(e) => setActivityLevel(e.target.value as ActivityLevel)}
                          className={`mt-1 w-full rounded-2xl border px-3.5 py-2.5 text-sm ${
                            darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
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

                    {bodyPreview && (
                      <div
                        className={`rounded-2xl px-3.5 py-2.5 text-xs tabular-nums ${
                          darkMode ? 'bg-white/[0.04] text-zinc-300' : 'bg-[#F5F5F7] text-zinc-700'
                        }`}
                      >
                        BMR <strong>{bodyPreview.bmr}</strong> • TDEE{' '}
                        <strong>{bodyPreview.tdee}</strong> • Gợi ý{' '}
                        <strong className="text-emerald-500">
                          {bodyPreview.suggested} kcal/ngày
                        </strong>
                      </div>
                    )}

                    <label className="block">
                      <span className="text-xs text-zinc-400">
                        Mục tiêu calo/ngày (tối thiểu {SAFE_DAILY_CALORIE_FLOOR})
                      </span>
                      <input
                        type="number"
                        value={customGoal}
                        onChange={(e) => setCustomGoal(e.target.value)}
                        placeholder={bodyPreview ? String(bodyPreview.suggested) : 'VD: 1800'}
                        className={`mt-1 w-full rounded-2xl border px-3.5 py-2.5 text-sm tabular-nums ${
                          darkMode ? 'border-white/10 bg-black text-white' : 'border-black/10 bg-[#F5F5F7]'
                        }`}
                      />
                    </label>

                    <label className="flex items-center justify-between gap-3 pt-1 text-xs">
                      <span>Tự động bù trừ calo dư từ hôm qua</span>
                      <input
                        type="checkbox"
                        checked={rolloverEnabled}
                        onChange={(e) => setRolloverEnabled(e.target.checked)}
                        className="h-4 w-4 accent-emerald-500"
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={savingBody}
                    className="w-full rounded-2xl bg-emerald-500 py-3 text-sm font-semibold text-white transition hover:bg-emerald-600 disabled:opacity-50"
                  >
                    {savingBody ? 'Đang lưu...' : 'Lưu hồ sơ & mục tiêu'}
                  </button>

                  <div
                    className={`flex items-center justify-between gap-3 border-t pt-4 ${
                      darkMode ? 'border-white/[0.08]' : 'border-black/[0.06]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleWipeHealthData()}
                      disabled={wiping}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-500 hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {wiping ? 'Đang xóa...' : 'Xóa dữ liệu sức khỏe'}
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
