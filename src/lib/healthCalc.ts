import type { ActivityLevel, HealthGender } from './healthTypes';

export const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

export const ACTIVITY_LABELS: Array<{ key: ActivityLevel; label: string }> = [
  { key: 'sedentary', label: 'Ít vận động' },
  { key: 'light', label: 'Nhẹ (1–2 buổi/tuần)' },
  { key: 'moderate', label: 'Vừa (3–5 buổi/tuần)' },
  { key: 'active', label: 'Năng động (6–7 buổi/tuần)' },
  { key: 'very_active', label: 'Cường độ cao' },
];

export const SAFE_DAILY_CALORIE_FLOOR = 1200;

export function computeBmi(weightKg: number, heightCm: number): {
  bmi: number;
  label: 'Thiếu cân' | 'Bình thường' | 'Thừa cân' | 'Béo phì';
  tone: string;
} {
  if (weightKg <= 0 || heightCm <= 0) {
    return { bmi: 0, label: 'Bình thường', tone: 'text-[#6B7280]' };
  }
  const hM = heightCm / 100;
  const raw = weightKg / (hM * hM);
  const bmi = Math.round(raw * 10) / 10;

  if (bmi < 18.5) {
    return { bmi, label: 'Thiếu cân', tone: 'text-[#0284C7] dark:text-[#38BDF8]' };
  }
  if (bmi < 25) {
    return { bmi, label: 'Bình thường', tone: 'text-[#059669] dark:text-[#34D399]' };
  }
  if (bmi < 30) {
    return { bmi, label: 'Thừa cân', tone: 'text-[#D97706] dark:text-[#FCD34D]' };
  }
  return { bmi, label: 'Béo phì', tone: 'text-[#DC2626] dark:text-[#F87171]' };
}

export function computeBmrMifflin(
  weightKg: number,
  heightCm: number,
  age: number,
  gender: HealthGender,
): number {
  if (weightKg <= 0 || heightCm <= 0 || age <= 0) return 0;
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return Math.round(gender === 'male' ? base + 5 : base - 161);
}

export function computeTdee(
  weightKg: number,
  heightCm: number,
  age: number,
  gender: HealthGender,
  activity: ActivityLevel,
): number {
  const bmr = computeBmrMifflin(weightKg, heightCm, age, gender);
  if (bmr <= 0) return 0;
  return Math.round(bmr * (ACTIVITY_MULTIPLIERS[activity] || 1.55));
}

export function computeSuggestedCalorieGoal(
  tdee: number,
  currentWeightKg: number,
  targetWeightKg: number,
): number {
  if (tdee <= 0) return 1800;
  if (targetWeightKg > 0 && currentWeightKg > 0) {
    if (targetWeightKg < currentWeightKg - 0.3) {
      return Math.max(SAFE_DAILY_CALORIE_FLOOR, Math.round(tdee - 450));
    }
    if (targetWeightKg > currentWeightKg + 0.3) {
      return Math.round(tdee + 300);
    }
  }
  return Math.max(SAFE_DAILY_CALORIE_FLOOR, Math.round(tdee));
}

export function computeSmartRollover(params: {
  baseGoal: number;
  rolloverEnabled: boolean;
  yesterdayNetIntake: number;
}): {
  rolloverDeduction: number;
  effectiveDailyGoal: number;
} {
  const baseGoal = Math.max(SAFE_DAILY_CALORIE_FLOOR, Math.round(params.baseGoal || 1800));
  if (!params.rolloverEnabled || params.yesterdayNetIntake <= baseGoal) {
    return { rolloverDeduction: 0, effectiveDailyGoal: baseGoal };
  }
  const excess = Math.round(params.yesterdayNetIntake - baseGoal);
  const effectiveDailyGoal = Math.max(SAFE_DAILY_CALORIE_FLOOR, baseGoal - excess);
  const rolloverDeduction = Math.max(0, baseGoal - effectiveDailyGoal);
  return { rolloverDeduction, effectiveDailyGoal };
}
