import type { ProfilePublic } from './types';

export type HealthGender = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';

export type CoachMood = 'over_calories' | 'weight_up' | 'lazy_log' | 'on_track';

export type CoachPhrases = Record<CoachMood, string[]>;

export interface CoachAppearance {
  skinTone: string;
  outfitColor: string;
  hairColor: string;
  accessory: 'none' | 'headband' | 'glasses' | 'whistle';
}

export const DEFAULT_COACH_PHRASES: CoachPhrases = {
  over_calories: [
    'Ê, hôm nay nạp hơi lố calo rồi đó! Dừng ăn vặt và đi bộ 20 phút ngay đi!',
    'Cảnh báo đỏ nha! Vượt ngưỡng calo hôm nay rồi, uống ly nước lọc thay trà sữa nào!',
    'Này này, thừa năng lượng rồi đấy! Tối nay ăn nhẹ lại hoặc tập bù ngay nhé!',
  ],
  weight_up: [
    'Cân nặng nhích lên một chút rồi kìa, kiểm soát lại khẩu phần tối nay nha!',
    'Ơ kìa số cân tăng nhẹ rồi, đừng nản, cắt bớt tinh bột hôm nay là về vạch ngay!',
    'Theo dõi sát cân nặng nhé, hôm nay nhớ uống đủ nước và ăn nhiều rau xanh!',
  ],
  lazy_log: [
    'Hôm nay chưa thấy bạn ghi món nào luôn á! Chụp bữa ăn ngay kẻo quên!',
    'Ê bạn ơi, đừng trốn ghi nhật ký calo nha! Bấm Quét món AI liền đi!',
    'Chưa có dữ liệu hôm nay kìa, ghi nhận bữa đầu tiên để mình tính giúp cho!',
  ],
  on_track: [
    'Tuyệt vời! Bạn đang đi đúng hướng cực kỳ ổn định, tiếp tục giữ phong độ nha!',
    'Đỉnh quá! Calo và cân nặng hôm nay chuẩn chỉnh luôn, tự hào về bạn!',
    'Giữ vững nhịp độ này nhé, mục tiêu cân nặng đang ở rất gần rồi!',
  ],
};

export const DEFAULT_COACH_APPEARANCE: CoachAppearance = {
  skinTone: '#F1C27D',
  outfitColor: '#10B981',
  hairColor: '#1F2937',
  accessory: 'headband',
};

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
  coach_phrases?: CoachPhrases | null;
  coach_appearance?: CoachAppearance | null;
  custom_coach_glb_url?: string | null;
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
  selectedDate: string;
  yesterdayDate: string;
  todayCalorieLogs: CalorieLogItem[];
  todayWaterLogs: WaterLogItem[];
  weightLogs: WeightLogItem[];
  todayIntakeKcal: number;
  todayBurnKcal: number;
  todayProteinG: number;
  todayCarbsG: number;
  todayFatG: number;
  todayWaterMl: number;
  yesterdayNetIntake: number;
  baseDailyGoal: number;
  rolloverDeduction: number;
  effectiveDailyGoal: number;
  remainingKcal: number;
  signingKey: string;
  serverNowMs: number;
}
