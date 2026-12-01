import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import {
  computeBmi,
  computeSuggestedCalorieGoal,
  computeTdee,
} from '@/lib/healthCalc';
import { getVnDateParts } from '@/lib/time';
import {
  DEFAULT_COACH_APPEARANCE,
  normalizeCoachPhrases,
  type ActivityLevel,
  type CoachAppearance,
  type CoachMood,
  type CoachPhrases,
  type CoachVoiceGender,
  type HealthGender,
} from '@/lib/healthTypes';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

const VALID_ACTIVITIES: ActivityLevel[] = [
  'sedentary',
  'light',
  'moderate',
  'active',
  'very_active',
];

function sanitizePhrasesForUser(raw: unknown, userId: string): CoachPhrases {
  const normalized = normalizeCoachPhrases(raw);
  const moods: CoachMood[] = ['over_calories', 'weight_up', 'lazy_log', 'on_track'];
  for (const m of moods) {
    normalized[m] = normalized[m].map((entry) => ({
      id: entry.id,
      text: entry.text,
      audioPath:
        entry.audioPath && entry.audioPath.startsWith(`${userId}/`)
          ? entry.audioPath
          : null,
    }));
  }
  return normalized;
}

function sanitizeAppearance(raw: unknown): CoachAppearance {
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

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const me = session.profile;

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const body = JSON.parse(verified.rawText || '{}') as {
      mode?: 'body' | 'coach' | 'quick_goal';
      height_cm?: number;
      current_weight_kg?: number;
      target_weight_kg?: number;
      age?: number;
      gender?: HealthGender;
      activity_level?: ActivityLevel;
      daily_calorie_goal?: number | null;
      rollover_enabled?: boolean;
      coach_phrases?: unknown;
      coach_appearance?: unknown;
      coach_voice_gender?: CoachVoiceGender;
    };

    const supabase = getSupabaseAdmin();
    const nowIso = new Date().toISOString();

    // Quick inline update of daily calorie goal or target weight
    if (body.mode === 'quick_goal') {
      const patch: Record<string, unknown> = { updated_at: nowIso };
      if (body.daily_calorie_goal !== undefined && body.daily_calorie_goal !== null) {
        const goal = Math.round(Number(body.daily_calorie_goal));
        if (!Number.isFinite(goal) || goal < 900 || goal > 6000) {
          return NextResponse.json(
            { error: 'Mục tiêu calo/ngày phải từ 900 đến 6000 kcal.' },
            { status: 400 },
          );
        }
        patch.daily_calorie_goal = goal;
      }
      if (body.target_weight_kg !== undefined && body.target_weight_kg !== null) {
        const targetKg = Math.round(Number(body.target_weight_kg) * 10) / 10;
        if (!Number.isFinite(targetKg) || targetKg < 25 || targetKg > 250) {
          return NextResponse.json(
            { error: 'Cân nặng mục tiêu phải từ 25 đến 250 kg.' },
            { status: 400 },
          );
        }
        patch.target_weight_kg = targetKg;
      }
      if (typeof body.rollover_enabled === 'boolean') {
        patch.rollover_enabled = body.rollover_enabled;
      }

      const { data: updated, error } = await supabase
        .from('health_profiles')
        .update(patch)
        .eq('user_id', me.id)
        .select('*')
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ profile: updated });
    }

    // Coach-only customization update (Admin only)
    if (body.mode === 'coach') {
      if (me.role !== 'admin') {
        return NextResponse.json(
          { error: 'Chỉ Quản trị viên mới có quyền chỉnh sửa Coach 3D & lời thoại.' },
          { status: 403 },
        );
      }
      const patch: Record<string, unknown> = { updated_at: nowIso };
      if (body.coach_phrases !== undefined) {
        patch.coach_phrases = sanitizePhrasesForUser(body.coach_phrases, me.id);
      }
      if (body.coach_appearance !== undefined) {
        patch.coach_appearance = sanitizeAppearance(body.coach_appearance);
      }
      if (body.coach_voice_gender === 'male' || body.coach_voice_gender === 'female') {
        patch.coach_voice_gender = body.coach_voice_gender;
      }

      const { data: updated, error } = await supabase
        .from('health_profiles')
        .update(patch)
        .eq('user_id', me.id)
        .select('*')
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ profile: updated });
    }

    const heightCm = Number(body.height_cm);
    const currentWeightKg = Number(body.current_weight_kg);
    const targetWeightKg = Number(body.target_weight_kg);
    const age = Math.round(Number(body.age));
    const gender: HealthGender = body.gender === 'female' ? 'female' : 'male';
    const activityLevel: ActivityLevel = VALID_ACTIVITIES.includes(
      body.activity_level as ActivityLevel,
    )
      ? (body.activity_level as ActivityLevel)
      : 'light';

    if (!Number.isFinite(heightCm) || heightCm < 100 || heightCm > 250) {
      return NextResponse.json({ error: 'Chiều cao không hợp lệ (100 - 250 cm).' }, { status: 400 });
    }
    if (!Number.isFinite(currentWeightKg) || currentWeightKg < 25 || currentWeightKg > 250) {
      return NextResponse.json({ error: 'Cân nặng hiện tại không hợp lệ (25 - 250 kg).' }, { status: 400 });
    }
    if (!Number.isFinite(targetWeightKg) || targetWeightKg < 25 || targetWeightKg > 250) {
      return NextResponse.json({ error: 'Cân nặng mục tiêu không hợp lệ (25 - 250 kg).' }, { status: 400 });
    }
    if (!Number.isFinite(age) || age < 12 || age > 110) {
      return NextResponse.json({ error: 'Tuổi không hợp lệ (12 - 110).' }, { status: 400 });
    }

    const tdee = computeTdee(currentWeightKg, heightCm, age, gender, activityLevel);
    const dailyGoal = computeSuggestedCalorieGoal(tdee, currentWeightKg, targetWeightKg);

    const manualGoal = Number(body.daily_calorie_goal);
    const finalDailyGoal =
      Number.isFinite(manualGoal) && manualGoal >= 1000 && manualGoal <= 5000
        ? Math.round(manualGoal)
        : dailyGoal;

    const rolloverEnabled = body.rollover_enabled !== false;

    const { data: existing } = await supabase
      .from('health_profiles')
      .select('health_privacy_accepted_at, coach_phrases, coach_appearance, coach_voice_gender')
      .eq('user_id', me.id)
      .maybeSingle();

    const upsertRow: Record<string, unknown> = {
      user_id: me.id,
      height_cm: Math.round(heightCm * 10) / 10,
      current_weight_kg: Math.round(currentWeightKg * 10) / 10,
      target_weight_kg: Math.round(targetWeightKg * 10) / 10,
      age,
      gender,
      activity_level: activityLevel,
      daily_calorie_goal: finalDailyGoal,
      rollover_enabled: rolloverEnabled,
      health_privacy_accepted_at: existing?.health_privacy_accepted_at || nowIso,
      updated_at: nowIso,
    };

    if (body.coach_phrases !== undefined) {
      upsertRow.coach_phrases = sanitizePhrasesForUser(body.coach_phrases, me.id);
    } else if (!existing?.coach_phrases) {
      upsertRow.coach_phrases = sanitizePhrasesForUser(null, me.id);
    }

    if (body.coach_appearance !== undefined) {
      upsertRow.coach_appearance = sanitizeAppearance(body.coach_appearance);
    } else if (!existing?.coach_appearance) {
      upsertRow.coach_appearance = DEFAULT_COACH_APPEARANCE;
    }

    if (body.coach_voice_gender === 'male' || body.coach_voice_gender === 'female') {
      upsertRow.coach_voice_gender = body.coach_voice_gender;
    }

    const { data: savedProfile, error } = await supabase
      .from('health_profiles')
      .upsert(upsertRow, { onConflict: 'user_id' })
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const { count: weightCount } = await supabase
      .from('weight_logs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', me.id);

    if (!weightCount) {
      const todayKey = getVnDateParts(Date.now()).dateStr;
      await supabase.from('weight_logs').insert({
        user_id: me.id,
        weight_kg: Math.round(currentWeightKg * 10) / 10,
        bmi: computeBmi(currentWeightKg, heightCm).bmi,
        recorded_at: todayKey,
      });
    }

    return NextResponse.json({ profile: savedProfile });
  } catch (err) {
    console.error('Save health profile error:', err);
    return NextResponse.json({ error: 'Không thể lưu hồ sơ sức khỏe.' }, { status: 500 });
  }
}
