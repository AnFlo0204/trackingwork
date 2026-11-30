import type { ProfilePublic } from './types';

export type HealthGender = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';

export interface HealthProfile {
  user_id: string;
  height_cm: number | null;
  current_weight_kg: number | null;
  target_weight_kg: number | null;
  age: number | null;
  gender: HealthGender | null;
  activity_level: ActivityLevel;
  daily_calorie_goal: number | null;
  rollover_enabled: boolean;
  health_privacy_accepted_at: string | null;
  updated_at: string;
}

export interface WeightLogItem {
  id: string;
  user_id: string;
  weight_kg: number;
  bmi: number;
  recorded_at: string;
  created_at: string;
}

export interface CalorieLogItem {
  id: string;
  user_id: string;
  type: 'intake' | 'burn';
  title: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  image_url: string | null;
  image_storage_path: string | null;
  logged_date: string;
  created_at: string;
}

export interface WaterLogItem {
  id: string;
  user_id: string;
  amount_ml: number;
  logged_date: string;
  created_at: string;
}

export interface MealAnalysisResult {
  dish_name: string;
  estimated_grams: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface HealthBootstrapPayload {
  me: ProfilePublic;
  profile: HealthProfile | null;
  todayDate: string;
  yesterdayDate: string;
  todayCalorieLogs: CalorieLogItem[];
  todayWaterLogs: WaterLogItem[];
  weightLogs: WeightLogItem[];
  todayIntakeKcal: number;
  todayBurnKcal: number;
  todayWaterMl: number;
  yesterdayNetIntake: number;
  baseDailyGoal: number;
  rolloverDeduction: number;
  effectiveDailyGoal: number;
  remainingKcal: number;
  signingKey: string;
  serverNowMs: number;
}
