import type { ProfilePublic } from './types';

export type HealthGender = 'male' | 'female';
export type CoachVoiceGender = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';

export type CoachMood = 'over_calories' | 'weight_up' | 'lazy_log' | 'on_track';

export interface CoachPhraseEntry {
  id: string;
  text: string;
  audioUrl?: string | null;
  audioPath?: string | null;
}

export type CoachPhrases = Record<CoachMood, CoachPhraseEntry[]>;

export interface CoachAppearance {
  skinTone: string;
  outfitColor: string;
  hairColor: string;
  accessory: 'none' | 'headband' | 'glasses' | 'whistle';
}

export interface GlobalCoachConfig {
  glb_url: string | null;
  version_timestamp: number | null;
  model_scale: number;
  model_y_offset: number;
  coach_phrases?: CoachPhrases;
  coach_voice_gender?: CoachVoiceGender;
}

export interface FrequentMealItem {
  title: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  count: number;
}

export const DEFAULT_GLOBAL_COACH_CONFIG: GlobalCoachConfig = {
  glb_url: null,
  version_timestamp: null,
  model_scale: 1.0,
  model_y_offset: 0.0,
};

export const DEFAULT_COACH_PHRASES: CoachPhrases = {
  over_calories: [
    {
      id: 'oc-1',
      text: 'Ê, hôm nay nạp hơi lố calo rồi đó! Dừng ăn vặt và đi bộ 20 phút ngay đi!',
    },
    {
      id: 'oc-2',
      text: 'Cảnh báo đỏ nha! Vượt ngưỡng calo hôm nay rồi, uống ly nước lọc thay trà sữa nào!',
    },
    {
      id: 'oc-3',
      text: 'Này này, thừa năng lượng rồi đấy! Tối nay ăn nhẹ lại hoặc tập bù ngay nhé!',
    },
  ],
  weight_up: [
    {
      id: 'wu-1',
      text: 'Cân nặng nhích lên một chút rồi kìa, kiểm soát lại khẩu phần tối nay nha!',
    },
    {
      id: 'wu-2',
      text: 'Ơ kìa số cân tăng nhẹ rồi, đừng nản, cắt bớt tinh bột hôm nay là về vạch ngay!',
    },
    {
      id: 'wu-3',
      text: 'Theo dõi sát cân nặng nhé, hôm nay nhớ uống đủ nước và ăn nhiều rau xanh!',
    },
  ],
  lazy_log: [
    {
      id: 'll-1',
      text: 'Hôm nay chưa thấy bạn ghi món nào luôn á! Chụp bữa ăn ngay kẻo quên!',
    },
    {
      id: 'll-2',
      text: 'Ê bạn ơi, đừng trốn ghi nhật ký calo nha! Bấm Quét món AI liền đi!',
    },
    {
      id: 'll-3',
      text: 'Chưa có dữ liệu hôm nay kìa, ghi nhận bữa đầu tiên để mình tính giúp cho!',
    },
  ],
  on_track: [
    {
      id: 'ot-1',
      text: 'Tuyệt vời! Bạn đang đi đúng hướng cực kỳ ổn định, tiếp tục giữ phong độ nha!',
    },
    {
      id: 'ot-2',
      text: 'Đỉnh quá! Calo và cân nặng hôm nay chuẩn chỉnh luôn, tự hào về bạn!',
    },
    {
      id: 'ot-3',
      text: 'Giữ vững nhịp độ này nhé, mục tiêu cân nặng đang ở rất gần rồi!',
    },
  ],
};

export const DEFAULT_COACH_APPEARANCE: CoachAppearance = {
  skinTone: '#F1C27D',
  outfitColor: '#10B981',
  hairColor: '#1F2937',
  accessory: 'headband',
};

const MOOD_KEYS: CoachMood[] = ['over_calories', 'weight_up', 'lazy_log', 'on_track'];

export function normalizeCoachPhrases(raw: unknown): CoachPhrases {
  const result: CoachPhrases = {
    over_calories: DEFAULT_COACH_PHRASES.over_calories.map((p) => ({ ...p })),
    weight_up: DEFAULT_COACH_PHRASES.weight_up.map((p) => ({ ...p })),
    lazy_log: DEFAULT_COACH_PHRASES.lazy_log.map((p) => ({ ...p })),
    on_track: DEFAULT_COACH_PHRASES.on_track.map((p) => ({ ...p })),
  };

  if (!raw || typeof raw !== 'object') return result;
  const obj = raw as Record<string, unknown>;

  for (const mood of MOOD_KEYS) {
    const arr = obj[mood];
    if (!Array.isArray(arr)) continue;
    const cleaned: CoachPhraseEntry[] = [];
    arr.forEach((item, idx) => {
      if (typeof item === 'string') {
        const t = item.trim().slice(0, 220);
        if (t) {
          cleaned.push({ id: `${mood}-${idx + 1}`, text: t, audioPath: null, audioUrl: null });
        }
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const t = typeof rec.text === 'string' ? rec.text.trim().slice(0, 220) : '';
        if (t) {
          const id =
            typeof rec.id === 'string' && rec.id.trim()
              ? rec.id.trim().slice(0, 64)
              : `${mood}-${idx + 1}`;
          const audioPath =
            typeof rec.audioPath === 'string' && rec.audioPath.trim()
              ? rec.audioPath.trim().slice(0, 300)
              : null;
          const audioUrl =
            typeof rec.audioUrl === 'string' && rec.audioUrl.trim()
              ? rec.audioUrl.trim()
              : null;
          cleaned.push({ id, text: t, audioPath, audioUrl });
        }
      }
    });
    if (cleaned.length > 0) {
      result[mood] = cleaned.slice(0, 12);
    }
  }

  return result;
}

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
  coach_voice_gender?: CoachVoiceGender;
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
  globalCoach: GlobalCoachConfig;
  frequentMeals: FrequentMealItem[];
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
