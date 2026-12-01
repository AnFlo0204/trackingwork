import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { computeBmi } from '@/lib/healthCalc';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { getVnDateParts } from '@/lib/time';

export const dynamic = 'force-dynamic';

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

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

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ.' },
      { status: 503 },
    );
  }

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

    const geminiRes = await fetch(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.4,
          responseMimeType: 'application/json',
        },
      }),
    });

    const data = (await geminiRes.json().catch(() => ({}))) as {
      error?: { message?: string };
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };

    if (!geminiRes.ok) {
      return NextResponse.json(
        { error: `Lỗi AI (${geminiRes.status}): ${data?.error?.message || 'Không tạo được gợi ý.'}` },
        { status: geminiRes.status >= 400 && geminiRes.status < 600 ? geminiRes.status : 502 },
      );
    }

    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    let parsed: { summary?: string; suggestions?: WorkoutSuggestionItem[] } = {};
    try {
      parsed = JSON.parse(rawText) as { summary?: string; suggestions?: WorkoutSuggestionItem[] };
    } catch {
      const m = rawText.match(/\{[\s\S]*\}/);
      if (m) parsed = JSON.parse(m[0]) as { summary?: string; suggestions?: WorkoutSuggestionItem[] };
    }

    const suggestions = Array.isArray(parsed.suggestions)
      ? parsed.suggestions.slice(0, 3).map((s) => ({
          title: String(s.title || 'Đi bộ nhanh 15p').trim(),
          duration_minutes: Math.max(5, Math.min(120, Math.round(Number(s.duration_minutes || 15)))),
          intensity:
            s.intensity === 'Nhẹ' || s.intensity === 'Mạnh' ? s.intensity : ('Vừa' as const),
          estimated_calories: Math.max(15, Math.min(1200, Math.round(Number(s.estimated_calories || 100)))),
          reason: String(s.reason || 'Giữ nhịp vận động ổn định').trim(),
        }))
      : [
          { title: 'Chạy bộ 15p', duration_minutes: 15, intensity: 'Vừa' as const, estimated_calories: 140, reason: 'Đốt calo nhanh & tăng sức bền' },
          { title: 'Cardio 15p', duration_minutes: 15, intensity: 'Vừa' as const, estimated_calories: 130, reason: 'Gọn nhẹ, tập ngay tại nhà' },
          { title: 'Đi bộ nhanh 20p', duration_minutes: 20, intensity: 'Nhẹ' as const, estimated_calories: 95, reason: 'Thư giãn và tiêu hóa tốt' },
        ];

    return NextResponse.json({
      summary: String(parsed.summary || 'Một chút vận động nhẹ hôm nay sẽ giúp bạn khỏe khoắn hơn!').trim(),
      suggestions,
    });
  } catch (err) {
    console.error('Suggest workout error:', err);
    return NextResponse.json({ error: 'Không thể tạo gợi ý vận động AI.' }, { status: 500 });
  }
}
