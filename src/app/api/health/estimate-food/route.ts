import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { callGeminiJson } from '@/lib/geminiClient';
import { verifySignedRequest } from '@/lib/requestIntegrity';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const body = JSON.parse(verified.rawText || '{}') as { dish_name?: string };
    const dishName = String(body.dish_name || '').trim().slice(0, 160);
    if (!dishName) {
      return NextResponse.json({ error: 'Vui lòng nhập tên món ăn.' }, { status: 400 });
    }

    const prompt = [
      'Bạn là chuyên gia dinh dưỡng Việt Nam.',
      `Người dùng nhập món ăn: "${dishName}".`,
      'Hãy ước tính lượng calo (kcal) và các chất dinh dưỡng (đạm, tinh bột, chất béo) thật sát thực tế cho đúng khẩu phần người dùng mô tả (nếu không ghi rõ thì tính 1 khẩu phần tiêu chuẩn tại Việt Nam).',
      'Trả về JSON duy nhất đúng schema: {"dish_name": string, "calories": integer, "protein_g": integer, "carbs_g": integer, "fat_g": integer, "note": string (1 câu ngắn tiếng Việt)}.',
    ].join(' ');

    const aiRes = await callGeminiJson({
      temperature: 0.0,
      parts: [{ text: prompt }],
    });

    if (!aiRes.ok) {
      return NextResponse.json({ error: aiRes.message }, { status: aiRes.status });
    }

    const parsed = aiRes.data;
    return NextResponse.json({
      dish_name: String(parsed.dish_name || dishName).trim(),
      calories: Math.max(0, Math.min(8000, Math.round(Number(parsed.calories || 0)))),
      protein_g: Math.max(0, Math.min(500, Math.round(Number(parsed.protein_g || 0)))),
      carbs_g: Math.max(0, Math.min(800, Math.round(Number(parsed.carbs_g || 0)))),
      fat_g: Math.max(0, Math.min(400, Math.round(Number(parsed.fat_g || 0)))),
      note: String(
        parsed.note || 'Ước tính từ AI có thể chênh lệch nhẹ theo khẩu phần thực tế.',
      ).trim(),
    });
  } catch (err) {
    console.error('Estimate food error:', err);
    return NextResponse.json(
      { error: 'Máy chủ AI đang bận, vui lòng thử lại sau vài giây.' },
      { status: 500 },
    );
  }
}
