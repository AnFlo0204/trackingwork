import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { computeSmartRollover } from '@/lib/healthCalc';
import type { CalorieLogItem, HealthProfile, WaterLogItem, WeightLogItem } from '@/lib/healthTypes';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { addDaysToVnDateStr, fetchAuthoritativeServerTime, getVnDateParts } from '@/lib/time';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const me = session.profile;

  try {
    const serverTime = await fetchAuthoritativeServerTime();
    const serverNowMs = Date.parse(serverTime.isoUtc) || Date.now();
    const todayDate = getVnDateParts(serverNowMs).dateStr;
    const yesterdayDate = addDaysToVnDateStr(todayDate, -1);

    const supabase = getSupabaseAdmin();

    const [profileRes, weightRes, calorieRes, waterRes] = await Promise.all([
      supabase.from('health_profiles').select('*').eq('user_id', me.id).maybeSingle(),
      supabase
        .from('weight_logs')
        .select('*')
        .eq('user_id', me.id)
        .order('recorded_at', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(60),
      supabase
        .from('calorie_logs')
        .select('*')
        .eq('user_id', me.id)
        .gte('logged_date', yesterdayDate)
        .lte('logged_date', todayDate)
        .order('created_at', { ascending: false })
        .limit(120),
      supabase
        .from('water_logs')
        .select('*')
        .eq('user_id', me.id)
        .eq('logged_date', todayDate)
        .order('created_at', { ascending: false }),
    ]);

    const profile: HealthProfile | null = profileRes.data
      ? {
          user_id: profileRes.data.user_id,
          height_cm:
            profileRes.data.height_cm !== null ? Number(profileRes.data.height_cm) : null,
          current_weight_kg:
            profileRes.data.current_weight_kg !== null
              ? Number(profileRes.data.current_weight_kg)
              : null,
          target_weight_kg:
            profileRes.data.target_weight_kg !== null
              ? Number(profileRes.data.target_weight_kg)
              : null,
          age: profileRes.data.age !== null ? Number(profileRes.data.age) : null,
          gender: profileRes.data.gender || null,
          activity_level: profileRes.data.activity_level || 'moderate',
          daily_calorie_goal:
            profileRes.data.daily_calorie_goal !== null
              ? Number(profileRes.data.daily_calorie_goal)
              : null,
          rollover_enabled: Boolean(profileRes.data.rollover_enabled ?? true),
          health_privacy_accepted_at: profileRes.data.health_privacy_accepted_at || null,
          updated_at: profileRes.data.updated_at,
        }
      : null;

    const rawCalorieLogs = (calorieRes.data || []) as Array<Record<string, unknown>>;
    const todayRaw = rawCalorieLogs.filter((l) => l.logged_date === todayDate);
    const yesterdayRaw = rawCalorieLogs.filter((l) => l.logged_date === yesterdayDate);

    // Resolve private meal photo signed URLs exclusively for owner
    const storagePaths = todayRaw
      .map((l) => (typeof l.image_storage_path === 'string' ? l.image_storage_path : null))
      .filter((p): p is string => Boolean(p));

    const signedUrlMap = new Map<string, string>();
    if (storagePaths.length > 0) {
      const { data: signedList } = await supabase.storage
        .from('meal-photos')
        .createSignedUrls(storagePaths, 3600);
      for (const item of signedList || []) {
        if (item.path && item.signedUrl) {
          signedUrlMap.set(item.path, item.signedUrl);
        }
      }
    }

    const todayCalorieLogs: CalorieLogItem[] = todayRaw.map((l) => {
      const sp = typeof l.image_storage_path === 'string' ? l.image_storage_path : null;
      return {
        id: String(l.id),
        user_id: String(l.user_id),
        type: l.type === 'burn' ? 'burn' : 'intake',
        title: String(l.title || ''),
        calories: Number(l.calories || 0),
        protein_g: Number(l.protein_g || 0),
        carbs_g: Number(l.carbs_g || 0),
        fat_g: Number(l.fat_g || 0),
        image_url: (sp ? signedUrlMap.get(sp) : null) || (l.image_url as string | null) || null,
        image_storage_path: sp,
        logged_date: String(l.logged_date),
        created_at: String(l.created_at),
      };
    });

    const todayIntakeKcal = todayCalorieLogs
      .filter((l) => l.type === 'intake')
      .reduce((acc, l) => acc + l.calories, 0);
    const todayBurnKcal = todayCalorieLogs
      .filter((l) => l.type === 'burn')
      .reduce((acc, l) => acc + l.calories, 0);

    const yesterdayIntake = yesterdayRaw
      .filter((l) => l.type === 'intake')
      .reduce((acc, l) => acc + Number(l.calories || 0), 0);
    const yesterdayBurn = yesterdayRaw
      .filter((l) => l.type === 'burn')
      .reduce((acc, l) => acc + Number(l.calories || 0), 0);
    const yesterdayNetIntake = Math.max(0, yesterdayIntake - yesterdayBurn);

    const baseDailyGoal = Number(profile?.daily_calorie_goal || 1800);
    const { rolloverDeduction, effectiveDailyGoal } = computeSmartRollover({
      baseGoal: baseDailyGoal,
      rolloverEnabled: profile?.rollover_enabled ?? true,
      yesterdayNetIntake,
    });

    const remainingKcal = effectiveDailyGoal + todayBurnKcal - todayIntakeKcal;

    const todayWaterLogs: WaterLogItem[] = (waterRes.data || []).map((w) => ({
      id: w.id,
      user_id: w.user_id,
      amount_ml: Number(w.amount_ml || 0),
      logged_date: w.logged_date,
      created_at: w.created_at,
    }));
    const todayWaterMl = todayWaterLogs.reduce((acc, w) => acc + w.amount_ml, 0);

    const weightLogs: WeightLogItem[] = (weightRes.data || []).map((w) => ({
      id: w.id,
      user_id: w.user_id,
      weight_kg: Number(w.weight_kg),
      bmi: Number(w.bmi),
      recorded_at: w.recorded_at,
      created_at: w.created_at,
    }));

    return NextResponse.json({
      me,
      profile,
      todayDate,
      yesterdayDate,
      todayCalorieLogs,
      todayWaterLogs,
      weightLogs,
      todayIntakeKcal,
      todayBurnKcal,
      todayWaterMl,
      yesterdayNetIntake,
      baseDailyGoal,
      rolloverDeduction,
      effectiveDailyGoal,
      remainingKcal,
      signingKey: session.signingKey,
      serverNowMs: Date.now(),
    });
  } catch (err) {
    console.error('Health bootstrap error:', err);
    return NextResponse.json({ error: 'Không thể tải dữ liệu sức khỏe.' }, { status: 500 });
  }
}
