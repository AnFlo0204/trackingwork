import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import type { MealAnalysisResult } from '@/lib/healthTypes';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

const MAX_MEAL_PHOTO_BYTES = 220 * 1024;
const ALLOWED_MIMES = new Set(['image/webp', 'image/jpeg', 'image/png']);
const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

const MEAL_PROMPT = [
  'Bạn là chuyên gia dinh dưỡng & OCR bao bì thực phẩm.',
  'Hãy phân tích hình ảnh bữa ăn hoặc chai/gói đồ uống này (tối ưu cho món ăn Việt Nam như phở, cơm tấm, bún chả, bánh mì, gỏi cuốn, bún bò, cơm nhà, trà sữa, nước đóng chai và món quốc tế).',
  'NẾU LÀ ĐỒ ĐÓNG CHAI / BAO BÌ: Hãy đọc kỹ nhãn thể tích (ml/g) và thông tin trên bao bì như "Ít đường", "Không đường / Zero Sugar", "Calo/100ml" để tính tổng calo chính xác cho cả phần/chai.',
  'Trả về JSON đúng schema gồm: dish_name (tiếng Việt ngắn gọn), estimated_grams (số nguyên gram hoặc ml), calories (tổng kcal nguyên), protein_g (gram đạm), carbs_g (gram tinh bột), fat_g (gram chất béo).',
].join(' ');

function stripDataUrlPrefix(rawBase64: string): string {
  return rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/i, '').trim();
}

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const me = session.profile;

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
    const formData = verified.formData;
    if (!formData) {
      return NextResponse.json({ error: 'Dữ liệu ảnh không hợp lệ.' }, { status: 400 });
    }

    const photo = formData.get('photo');
    if (!(photo instanceof Blob)) {
      return NextResponse.json({ error: 'Vui lòng chọn hoặc chụp ảnh món ăn.' }, { status: 400 });
    }
    if (photo.size === 0 || photo.size > MAX_MEAL_PHOTO_BYTES) {
      return NextResponse.json(
        { error: 'Ảnh món ăn vượt quá giới hạn 200KB sau nén.' },
        { status: 400 },
      );
    }

    const mimeType = photo.type || 'image/webp';
    if (!ALLOWED_MIMES.has(mimeType)) {
      return NextResponse.json({ error: 'Chỉ hỗ trợ ảnh WebP, JPEG hoặc PNG.' }, { status: 400 });
    }

    const buffer = Buffer.from(await photo.arrayBuffer());
    const cleanBase64 = stripDataUrlPrefix(buffer.toString('base64'));

    const geminiRes = await fetch(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                inline_data: {
                  mime_type: mimeType,
                  data: cleanBase64,
                },
              },
              {
                text: MEAL_PROMPT,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              dish_name: { type: 'STRING' },
              estimated_grams: { type: 'NUMBER' },
              calories: { type: 'NUMBER' },
              protein_g: { type: 'NUMBER' },
              carbs_g: { type: 'NUMBER' },
              fat_g: { type: 'NUMBER' },
            },
            required: ['dish_name', 'estimated_grams', 'calories', 'protein_g', 'carbs_g', 'fat_g'],
          },
        },
      }),
    });

    const geminiJson = (await geminiRes.json().catch(() => null)) as {
      error?: { message?: string; status?: string };
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    } | null;

    if (!geminiRes.ok) {
      const apiMsg = geminiJson?.error?.message || `HTTP ${geminiRes.status}`;
      return NextResponse.json(
        { error: `Lỗi AI (${geminiRes.status}): ${apiMsg}` },
        { status: geminiRes.status >= 400 && geminiRes.status < 600 ? geminiRes.status : 502 },
      );
    }

    const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    let parsed: Partial<MealAnalysisResult> = {};
    try {
      parsed = JSON.parse(rawText) as Partial<MealAnalysisResult>;
    } catch {
      const match = rawText.match(/\{[\s\S]*\}/);
      if (match) {
        parsed = JSON.parse(match[0]) as Partial<MealAnalysisResult>;
      }
    }

    const analysis: MealAnalysisResult = {
      dish_name: String(parsed.dish_name || 'Món ăn').trim(),
      estimated_grams: Math.max(10, Math.round(Number(parsed.estimated_grams || 250))),
      calories: Math.max(0, Math.round(Number(parsed.calories || 0))),
      protein_g: Math.max(0, Math.round(Number(parsed.protein_g || 0))),
      carbs_g: Math.max(0, Math.round(Number(parsed.carbs_g || 0))),
      fat_g: Math.max(0, Math.round(Number(parsed.fat_g || 0))),
    };

    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp';
    const storagePath = `${me.id}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const supabase = getSupabaseAdmin();

    let signedUrl: string | null = null;
    let uploadedPath: string | null = null;
    const { error: uploadErr } = await supabase.storage
      .from('meal-photos')
      .upload(storagePath, buffer, {
        contentType: mimeType,
        cacheControl: '31536000',
        upsert: false,
      });

    if (!uploadErr) {
      uploadedPath = storagePath;
      const { data: signedData } = await supabase.storage
        .from('meal-photos')
        .createSignedUrl(storagePath, 3600);
      signedUrl = signedData?.signedUrl || null;
    }

    return NextResponse.json({
      analysis,
      storagePath: uploadedPath,
      signedUrl,
    });
  } catch (err) {
    console.error('Analyze meal error:', err);
    const detail = err instanceof Error ? err.message : 'Lỗi không xác định';
    return NextResponse.json({ error: `Lỗi AI: ${detail}` }, { status: 500 });
  }
}
