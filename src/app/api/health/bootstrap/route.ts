import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { addDaysToVnDateStr, getVnDateParts } from '@/lib/time';
import {
  DEFAULT_COACH_APPEARANCE,
  DEFAULT_GLOBAL_COACH_CONFIG,
  normalizeCoachPhrases,
  type CalorieLogItem,
  type CoachAppearance,
  type CoachMood,
  type CoachVoiceGender,
  type FrequentMealItem,
  type GlobalCoachConfig,
  type HealthBootstrapPayload,
  type HealthProfile,
  type WaterLogItem,
  type WeightLogItem,
} from '@/lib/healthTypes';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

export const dynamic = 'force-dynamic';

function isValidDateKey(raw: string | null): raw is string {
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw);
}

function sanitizeCoachAppearance(raw: unknown): CoachAppearance {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_COACH_APPEARANCE };
  const obj = raw as Record<string, unknown>;
  const acc = obj.accessory;
  return {
    skinTone:
      typeof obj.skinTone === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.skinTone)
        ? obj.skinTone
        : DEFAULT_COACH_APPEARANCE.skinTone,
    outfitColor:
      typeof obj.outfitColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.outfitColor)
        ? obj.outfitColor
        : DEFAULT_COACH_APPEARANCE.outfitColor,
    hairColor:
      typeof obj.hairColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.hairColor)
        ? obj.hairColor
        : DEFAULT_COACH_APPEARANCE.hairColor,
    accessory:
      acc === 'none' || acc === 'headband' || acc === 'glasses' || acc === 'whistle'
        ? acc
        : DEFAULT_COACH_APPEARANCE.accessory,
  };
}

function sanitizeGlobalCoach(raw: unknown): GlobalCoachConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_GLOBAL_COACH_CONFIG };
  const obj = raw as Record<string, unknown>;
  const glb_url = typeof obj.glb_url === 'string' && obj.glb_url.trim() ? obj.glb_url.trim() : null;
  const version_timestamp =
    typeof obj.version_timestamp === 'number' && Number.isFinite(obj.version_timestamp)
      ? obj.version_timestamp
      : null;
  const rawScale = Number(obj.model_scale);
  const model_scale = Number.isFinite(rawScale)
    ? Math.max(0.2, Math.min(4.0, Math.round(rawScale * 100) / 100))
    : 1.0;
  const rawOffset = Number(obj.model_y_offset);
  const model_y_offset = Number.isFinite(rawOffset)
    ? Math.max(-3.0, Math.min(3.0, Math.round(rawOffset * 100) / 100))
    : 0.0;

  return {
    glb_url,
    version_timestamp,
    model_scale,
    model_y_offset,
    coach_phrases: normalizeCoachPhrases(obj.coach_phrases),
    coach_voice_gender: obj.coach_voice_gender === 'male' ? 'male' : 'female',
  };
}

export async function GET(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const me = session.profile;
  const supabase = getSupabaseAdmin();
  const serverNowMs = Date.now();
  const todayDate = getVnDateParts(serverNowMs).dateStr;

  const url = new URL(req.url);
  const requestedDate = url.searchParams.get('date');
  const selectedDate =
    isValidDateKey(requestedDate) && requestedDate <= todayDate ? requestedDate : todayDate;
  const yesterdayDate = addDaysToVnDateStr(selectedDate, -1);

  const [
    profileRes,
    selectedCalorieRes,
    yesterdayCalorieRes,
    waterRes,
    weightRes,
    globalCoachRes,
    recentIntakeRes,
  ] = await Promise.all([
    supabase
      .from('health_profiles')
      .select(
        'user_id, height_cm, current_weight_kg, target_weight_kg, age, gender, activity_level, daily_calorie_goal, rollover_enabled, health_privacy_accepted_at, coach_phrases, coach_appearance, coach_voice_gender, custom_coach_glb_url, custom_coach_glb_path, updated_at',
      )
      .eq('user_id', me.id)
      .maybeSingle(),
    supabase
      .from('calorie_logs')
      .select(
        'id, user_id, type, title, calories, protein_g, carbs_g, fat_g, image_url, image_storage_path, logged_date, created_at',
      )
      .eq('user_id', me.id)
      .eq('logged_date', selectedDate)
      .order('created_at', { ascending: false }),
    supabase
      .from('calorie_logs')
      .select('type, calories')
      .eq('user_id', me.id)
      .eq('logged_date', yesterdayDate),
    supabase
      .from('water_logs')
      .select('id, user_id, amount_ml, logged_date, created_at')
      .eq('user_id', me.id)
      .eq('logged_date', selectedDate)
      .order('created_at', { ascending: false }),
    supabase
      .from('weight_logs')
      .select('id, user_id, weight_kg, bmi, recorded_at, created_at')
      .eq('user_id', me.id)
      .order('recorded_at', { ascending: true })
      .limit(90),
    supabase
      .from('app_config')
      .select('value')
      .eq('key', 'global_3d_coach')
      .maybeSingle(),
    supabase
      .from('calorie_logs')
      .select('title, calories, protein_g, carbs_g, fat_g')
      .eq('user_id', me.id)
      .eq('type', 'intake')
      .order('created_at', { ascending: false })
      .limit(80),
  ]);

  const rawProfile = profileRes.data as
    | (HealthProfile & { custom_coach_glb_path?: string | null })
    | null;

  let profile: HealthProfile | null = null;
  if (rawProfile) {
    let customGlbSignedUrl: string | null = rawProfile.custom_coach_glb_url || null;
    const normalizedPhrases = normalizeCoachPhrases(rawProfile.coach_phrases);

    // Collect private health-audio paths owned strictly by me.id
    const moods: CoachMood[] = ['over_calories', 'weight_up', 'lazy_log', 'on_track'];
    const audioPaths = new Set<string>();
    for (const m of moods) {
      for (const entry of normalizedPhrases[m]) {
        if (entry.audioPath && entry.audioPath.startsWith(`${me.id}/`)) {
          audioPaths.add(entry.audioPath);
        } else {
          entry.audioPath = null;
          entry.audioUrl = null;
        }
      }
    }

    const [glbSignedRes, audioSignedRes] = await Promise.all([
      rawProfile.custom_coach_glb_path
        ? supabase.storage
            .from('coach-models')
            .createSignedUrl(rawProfile.custom_coach_glb_path, 3600)
        : Promise.resolve({ data: null }),
      audioPaths.size > 0
        ? supabase.storage
            .from('health-audio')
            .createSignedUrls(Array.from(audioPaths), 3600)
        : Promise.resolve({ data: null }),
    ]);

    if (glbSignedRes.data?.signedUrl) {
      customGlbSignedUrl = glbSignedRes.data.signedUrl;
    }

    const audioUrlMap = new Map<string, string>();
    if (Array.isArray(audioSignedRes.data)) {
      for (const item of audioSignedRes.data) {
        if (item.path && item.signedUrl) {
          audioUrlMap.set(item.path, item.signedUrl);
        }
      }
    }

    for (const m of moods) {
      for (const entry of normalizedPhrases[m]) {
        if (entry.audioPath) {
          entry.audioUrl = audioUrlMap.get(entry.audioPath) || null;
        }
      }
    }

    const voiceGender: CoachVoiceGender =
      rawProfile.coach_voice_gender === 'male' ? 'male' : 'female';

    profile = {
      user_id: rawProfile.user_id,
      height_cm: rawProfile.height_cm,
      current_weight_kg: rawProfile.current_weight_kg,
      target_weight_kg: rawProfile.target_weight_kg,
      age: rawProfile.age,
      gender: rawProfile.gender,
      activity_level: rawProfile.activity_level,
      daily_calorie_goal: rawProfile.daily_calorie_goal,
      rollover_enabled: rawProfile.rollover_enabled,
      health_privacy_accepted_at: rawProfile.health_privacy_accepted_at,
      coach_phrases: normalizedPhrases,
      coach_appearance: sanitizeCoachAppearance(rawProfile.coach_appearance),
      coach_voice_gender: voiceGender,
      custom_coach_glb_url: customGlbSignedUrl,
      updated_at: rawProfile.updated_at,
    };
  }

  const rawSelectedLogs = (selectedCalorieRes.data || []) as CalorieLogItem[];
  const mealPaths = rawSelectedLogs
    .map((l) => l.image_storage_path)
    .filter((p): p is string => Boolean(p && p.startsWith(`${me.id}/`)));

  const mealSignedMap = new Map<string, string>();
  if (mealPaths.length > 0) {
    const { data: signedBatch } = await supabase.storage
      .from('meal-photos')
      .createSignedUrls(mealPaths, 3600);
    if (Array.isArray(signedBatch)) {
      for (const item of signedBatch) {
        if (item.path && item.signedUrl) {
          mealSignedMap.set(item.path, item.signedUrl);
        }
      }
    }
  }

  const todayCalorieLogs: CalorieLogItem[] = rawSelectedLogs.map((log) => ({
    ...log,
    image_url:
      (log.image_storage_path ? mealSignedMap.get(log.image_storage_path) : null) || log.image_url,
  }));

  const todayWaterLogs = (waterRes.data || []) as WaterLogItem[];
  const weightLogs = (weightRes.data || []) as WeightLogItem[];

  // Compute top 8 "Món hay ăn" quick-chips from recent intake logs
  const freqMap = new Map<string, FrequentMealItem>();
  for (const row of recentIntakeRes.data || []) {
    const cleanTitle = String(row.title || '').trim();
    if (!cleanTitle) continue;
    const key = cleanTitle.toLowerCase();
    const existing = freqMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      freqMap.set(key, {
        title: cleanTitle,
        calories: Number(row.calories || 0),
        protein_g: Number(row.protein_g || 0),
        carbs_g: Number(row.carbs_g || 0),
        fat_g: Number(row.fat_g || 0),
        count: 1,
      });
    }
  }
  const frequentMeals = Array.from(freqMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  let todayIntakeKcal = 0;
  let todayBurnKcal = 0;
  let todayProteinG = 0;
  let todayCarbsG = 0;
  let todayFatG = 0;

  for (const row of todayCalorieLogs) {
    if (row.type === 'intake') {
      todayIntakeKcal += Number(row.calories || 0);
      todayProteinG += Number(row.protein_g || 0);
      todayCarbsG += Number(row.carbs_g || 0);
      todayFatG += Number(row.fat_g || 0);
    } else {
      todayBurnKcal += Number(row.calories || 0);
    }
  }

  const todayWaterMl = todayWaterLogs.reduce((acc, w) => acc + Number(w.amount_ml || 0), 0);

  let yIntake = 0;
  let yBurn = 0;
  for (const row of yesterdayCalorieRes.data || []) {
    if (row.type === 'intake') yIntake += Number(row.calories || 0);
    else yBurn += Number(row.calories || 0);
  }
  const yesterdayNetIntake = Math.max(0, yIntake - yBurn);

  const baseDailyGoal = Number(profile?.daily_calorie_goal || 1800);
  const rolloverEnabled = profile?.rollover_enabled ?? true;
  const rolloverDeduction =
    rolloverEnabled && yesterdayNetIntake > baseDailyGoal
      ? yesterdayNetIntake - baseDailyGoal
      : 0;
  const effectiveDailyGoal = Math.max(1000, baseDailyGoal - rolloverDeduction);
  const remainingKcal = effectiveDailyGoal - todayIntakeKcal + todayBurnKcal;

  const payload: HealthBootstrapPayload = {
    me,
    profile,
    globalCoach: sanitizeGlobalCoach(globalCoachRes.data?.value),
    frequentMeals,
    todayDate,
    selectedDate,
    yesterdayDate,
    todayCalorieLogs,
    todayWaterLogs,
    weightLogs,
    todayIntakeKcal,
    todayBurnKcal,
    todayProteinG,
    todayCarbsG,
    todayFatG,
    todayWaterMl,
    yesterdayNetIntake,
    baseDailyGoal,
    rolloverDeduction,
    effectiveDailyGoal,
    remainingKcal,
    signingKey: session.signingKey,
    serverNowMs,
  };

  return NextResponse.json(payload);
}
