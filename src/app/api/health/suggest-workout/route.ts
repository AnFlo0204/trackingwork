import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { callGeminiJson } from '@/lib/geminiClient';
import { computeBmi } from '@/lib/healthCalc';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { getVnDateParts } from '@/lib/time';

export const dynamic = 'force-dynamic';

export interface WorkoutSuggestionItem {
  title: string;
  duration_minutes: number;
  intensity: 'Nhẹ' | 'Vừa' | 'Mạnh';
  estimated_calories: number;
  reason: string;
}

export async function POST() {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const me = session.profile;

  try {
    const supabase = getSupabaseAdmin();
    const todayDate = getVnDateParts(Date.now()).dateStr;

    const [{ data: prof }, { data: todayLogs }] = await Promise.all([
      supabase
        .from('health_profiles')
        .select('height_cm, current_weight_kg, target_weight_kg, daily_calorie_goal')
        .eq('user_id', me.id)
        .maybeSingle(),
      supabase
        .from('calorie_logs')
        .select('type, calories')
        .eq('user_id', me.id)
        .eq('logged_date', todayDate),
    ]);

    const weightKg = Number(prof?.current_weight_kg || 65);
    const targetKg = Number(prof?.target_weight_kg || weightKg);
    const heightCm = Number(prof?.height_cm || 168);
    const goalKcal = Number(prof?.daily_calorie_goal || 1800);
    const { bmi, label: bmiLabel } = computeBmi(weightKg, heightCm);

    let intake = 0;
    let burn = 0;
    for (const row of todayLogs || []) {
      if (row.type === 'intake') intake += Number(row.calories || 0);
      else burn += Number(row.calories || 0);
    }
    const remaining = goalKcal - intake + burn;

    const prompt = [
      'Bạn là huấn luyện viên thể dục cá nhân thân thiện.',
      `Thông số người dùng: Cân nặng ${weightKg}kg, Mục tiêu ${targetKg}kg, Chiều cao ${heightCm}cm, BMI ${bmi} (${bmiLabel}).`,
      `Hôm nay: Đã nạp ${intake} kcal, đã đốt ${burn} kcal, mục tiêu ${goalKcal} kcal (còn lại ${remaining} kcal).`,
      'Hãy gợi ý đúng 3 hành động vận động đơn giản, dễ làm ngay tiếp theo (ví dụ: "Chạy bộ 15p", "Cardio 15p", "Đi bộ nhanh 20p", "Nhảy dây 10p", "Plank & giãn cơ 10p").',
      'Trả về JSON duy nhất đúng schema: {"summary": string (1 câu ngắn tiếng Việt), "suggestions": [{"title": string, "duration_minutes": integer, "intensity": "Nhẹ"|"Vừa"|"Mạnh", "estimated_calories": integer, "reason": string (rất ngắn dưới 10 từ)}]}.',
    ].join(' ');

    const aiRes = await callGeminiJson({
      temperature: 0.3,
      parts: [{ text: prompt }],
    });

    if (!aiRes.ok) {
      return NextResponse.json({ error: aiRes.message }, { status: aiRes.status });
    }

    const parsed = aiRes.data as { summary?: string; suggestions?: WorkoutSuggestionItem[] };

    const suggestions = Array.isArray(parsed.suggestions)
      ? parsed.suggestions.slice(0, 3).map((s) => ({
          title: String(s.title || 'Đi bộ nhanh 15p').trim(),
          duration_minutes: Math.max(
            5,
            Math.min(120, Math.round(Number(s.duration_minutes || 15))),
          ),
          intensity:
            s.intensity === 'Nhẹ' || s.intensity === 'Mạnh' ? s.intensity : ('Vừa' as const),
          estimated_calories: Math.max(
            15,
            Math.min(1200, Math.round(Number(s.estimated_calories || 100))),
          ),
          reason: String(s.reason || 'Giữ nhịp vận động ổn định').trim(),
        }))
      : [
          {
            title: 'Chạy bộ 15p',
            duration_minutes: 15,
            intensity: 'Vừa' as const,
            estimated_calories: 140,
            reason: 'Đốt calo nhanh & tăng sức bền',
          },
          {
            title: 'Cardio 15p',
            duration_minutes: 15,
            intensity: 'Vừa' as const,
            estimated_calories: 130,
            reason: 'Gọn nhẹ, tập ngay tại nhà',
          },
          {
            title: 'Đi bộ nhanh 20p',
            duration_minutes: 20,
            intensity: 'Nhẹ' as const,
            estimated_calories: 95,
            reason: 'Thư giãn và tiêu hóa tốt',
          },
        ];

    return NextResponse.json({
      summary: String(
        parsed.summary || 'Một chút vận động nhẹ hôm nay sẽ giúp bạn khỏe khoắn hơn!',
      ).trim(),
      suggestions,
    });
  } catch (err) {
    console.error('Suggest workout error:', err);
    return NextResponse.json(
      { error: 'Máy chủ AI đang bận, vui lòng thử lại sau vài giây.' },
      { status: 500 },
    );
  }
}
