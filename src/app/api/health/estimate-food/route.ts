import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { verifySignedRequest } from '@/lib/requestIntegrity';

export const dynamic = 'force-dynamic';

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ.' },
      { status: 503 },
    );
  }

  try {
    const body = JSON.parse(verified.rawText || '{}') as { dish_name?: string };
    const dishName = String(body.dish_name || '').trim().slice(0, 160);
    if (!dishName) {
      return NextResponse.json({ error: 'Vui lòng nhập tên món ăn.' }, { status: 400 });
    }

    const prompt = [
      'Bạn là chuyên gia dinh dưỡng Việt Nam.',
      `Người dùng nhập món ăn: "${dishName}".`,
      'Hãy ước tính lượng calo và các chất dinh dưỡng (đạm, tinh bột, chất béo) cho đúng khẩu phần người dùng mô tả (nếu không ghi rõ khẩu phần thì tính 1 phần phổ biến tại Việt Nam).',
      'Trả về JSON duy nhất đúng schema: {"dish_name": string, "calories": integer, "protein_g": integer, "carbs_g": integer, "fat_g": integer, "note": string (1 câu ngắn tiếng Việt)}.',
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
          temperature: 0.2,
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
        { error: `Lỗi AI (${geminiRes.status}): ${data?.error?.message || 'Không thể ước tính calo.'}` },
        { status: geminiRes.status >= 400 && geminiRes.status < 600 ? geminiRes.status : 502 },
      );
    }

    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      const m = rawText.match(/\{[\s\S]*\}/);
      if (m) parsed = JSON.parse(m[0]) as Record<string, unknown>;
    }

    return NextResponse.json({
      dish_name: String(parsed.dish_name || dishName).trim(),
      calories: Math.max(0, Math.min(8000, Math.round(Number(parsed.calories || 0)))),
      protein_g: Math.max(0, Math.min(500, Math.round(Number(parsed.protein_g || 0)))),
      carbs_g: Math.max(0, Math.min(800, Math.round(Number(parsed.carbs_g || 0)))),
      fat_g: Math.max(0, Math.min(400, Math.round(Number(parsed.fat_g || 0)))),
      note: String(parsed.note || 'Ước tính từ AI có thể chênh lệch nhẹ theo khẩu phần thực tế.').trim(),
    });
  } catch (err) {
    console.error('Estimate food error:', err);
    return NextResponse.json({ error: 'Không thể tính calo món ăn lúc này.' }, { status: 500 });
  }
}
