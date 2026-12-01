import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { callGeminiJson } from '@/lib/geminiClient';
import { computeBmi } from '@/lib/healthCalc';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

export const dynamic = 'force-dynamic';

const INTENSITY_VN: Record<string, string> = {
  light: 'Nhẹ',
  moderate: 'Vừa',
  vigorous: 'Mạnh',
};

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
      sport?: string;
      duration_minutes?: number;
      intensity?: 'light' | 'moderate' | 'vigorous';
    };

    const sport = String(body.sport || '').trim().slice(0, 120);
    const durationMinutes = Math.max(
      1,
      Math.min(600, Math.round(Number(body.duration_minutes || 0))),
    );
    const intensity =
      body.intensity === 'light' || body.intensity === 'vigorous' ? body.intensity : 'moderate';

    if (!sport) {
      return NextResponse.json(
        { error: 'Vui lòng nhập môn thể thao hoặc bài tập.' },
        { status: 400 },
      );
    }

    const supabase = getSupabaseAdmin();
    const { data: prof } = await supabase
      .from('health_profiles')
      .select('height_cm, current_weight_kg, age, gender')
      .eq('user_id', me.id)
      .maybeSingle();

    const weightKg = Number(prof?.current_weight_kg || 65);
    const heightCm = Number(prof?.height_cm || 168);
    const age = Number(prof?.age || 25);
    const genderLabel = prof?.gender === 'female' ? 'Nữ' : 'Nam';
    const { bmi, label: bmiLabel } = computeBmi(weightKg, heightCm);

    const prompt = [
      'Bạn là chuyên gia thể thao và sinh lý vận động (METs).',
      `Thông số người tập: Cân nặng ${weightKg}kg, Chiều cao ${heightCm}cm, BMI ${bmi} (${bmiLabel}), Tuổi ${age}, Giới tính ${genderLabel}.`,
      `Hoạt động: "${sport}", Thời gian: ${durationMinutes} phút, Cường độ: ${INTENSITY_VN[intensity]}.`,
      'Hãy tính số calo (kcal) tiêu hao chính xác theo công thức MET × cân nặng (kg) × thời gian (giờ), điều chỉnh phù hợp theo BMI và cường độ.',
      'Trả về JSON duy nhất đúng schema: {"title": string (ngắn gọn kèm thời gian + cường độ), "calories": integer, "note": string (1 câu ngắn tiếng Việt giải thích)}.',
    ].join(' ');

    const aiRes = await callGeminiJson({
      temperature: 0.0,
      parts: [{ text: prompt }],
    });

    if (!aiRes.ok) {
      return NextResponse.json({ error: aiRes.message }, { status: aiRes.status });
    }

    const parsed = aiRes.data;
    const fallbackTitle = `${sport} ${durationMinutes}p (${INTENSITY_VN[intensity]})`;
    return NextResponse.json({
      title: String(parsed.title || fallbackTitle).trim(),
      calories: Math.max(5, Math.min(5000, Math.round(Number(parsed.calories || 0)))),
      bmi,
      weightKg,
      heightCm,
      note: String(
        parsed.note || `Ước tính theo cân nặng ${weightKg}kg, chiều cao ${heightCm}cm, BMI ${bmi}.`,
      ).trim(),
    });
  } catch (err) {
    console.error('Estimate exercise error:', err);
    return NextResponse.json(
      { error: 'Máy chủ AI đang bận, vui lòng thử lại sau vài giây.' },
      { status: 500 },
    );
  }
}
