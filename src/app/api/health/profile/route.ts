import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import {
  computeBmi,
  computeSuggestedCalorieGoal,
  computeTdee,
  SAFE_DAILY_CALORIE_FLOOR,
} from '@/lib/healthCalc';
import type { ActivityLevel, HealthGender } from '@/lib/healthTypes';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { fetchAuthoritativeServerTime, getVnDateParts } from '@/lib/time';

const VALID_ACTIVITIES = new Set<ActivityLevel>([
  'sedentary',
  'light',
  'moderate',
  'active',
  'very_active',
]);

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const me = session.profile;

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const body = verified.rawText ? JSON.parse(verified.rawText) : {};
    const heightCm = Math.max(80, Math.min(250, Number(body?.height_cm || 0)));
    const currentWeight = Math.max(20, Math.min(350, Number(body?.current_weight_kg || 0)));
    const targetWeight = Math.max(20, Math.min(350, Number(body?.target_weight_kg || currentWeight)));
    const age = Math.max(10, Math.min(110, Math.floor(Number(body?.age || 25))));
    const gender: HealthGender = body?.gender === 'female' ? 'female' : 'male';
    const activityLevel: ActivityLevel = VALID_ACTIVITIES.has(body?.activity_level)
      ? body.activity_level
      : 'moderate';
    const rolloverEnabled = body?.rollover_enabled !== false;

    const tdee = computeTdee(currentWeight, heightCm, age, gender, activityLevel);
    const suggested = computeSuggestedCalorieGoal(tdee, currentWeight, targetWeight);
    const explicitGoal = Number(body?.daily_calorie_goal);
    const dailyGoal =
      Number.isFinite(explicitGoal) && explicitGoal >= SAFE_DAILY_CALORIE_FLOOR
        ? Math.min(8000, Math.round(explicitGoal))
        : suggested;

    const supabase = getSupabaseAdmin();
    const serverTime = await fetchAuthoritativeServerTime();
    const serverNowMs = Date.parse(serverTime.isoUtc) || Date.now();
    const todayDate = getVnDateParts(serverNowMs).dateStr;
    const nowIso = new Date(serverNowMs).toISOString();

    const { data: existing } = await supabase
      .from('health_profiles')
      .select('health_privacy_accepted_at')
      .eq('user_id', me.id)
      .maybeSingle();

    const { data: savedProfile, error } = await supabase
      .from('health_profiles')
      .upsert(
        {
          user_id: me.id,
          height_cm: Math.round(heightCm * 10) / 10,
          current_weight_kg: Math.round(currentWeight * 100) / 100,
          target_weight_kg: Math.round(targetWeight * 100) / 100,
          age,
          gender,
          activity_level: activityLevel,
          daily_calorie_goal: dailyGoal,
          rollover_enabled: rolloverEnabled,
          health_privacy_accepted_at: existing?.health_privacy_accepted_at || nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' },
      )
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: 'Không thể lưu hồ sơ sức khỏe.' }, { status: 500 });
    }

    const { bmi } = computeBmi(currentWeight, heightCm);
    const { data: latestWeight } = await supabase
      .from('weight_logs')
      .select('id, weight_kg, recorded_at')
      .eq('user_id', me.id)
      .eq('recorded_at', todayDate)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!latestWeight || Math.abs(Number(latestWeight.weight_kg) - currentWeight) >= 0.05) {
      await supabase.from('weight_logs').insert({
        user_id: me.id,
        weight_kg: Math.round(currentWeight * 100) / 100,
        bmi,
        recorded_at: todayDate,
      });
    }

    return NextResponse.json({ profile: savedProfile });
  } catch (err) {
    console.error('Save health profile error:', err);
    return NextResponse.json({ error: 'Lỗi lưu thông số cá nhân.' }, { status: 500 });
  }
}
