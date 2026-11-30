import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import type { MealAnalysisResult } from '@/lib/healthTypes';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

const MAX_MEAL_PHOTO_BYTES = 220 * 1024;
const ALLOWED_MIMES = new Set(['image/webp', 'image/jpeg', 'image/png']);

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
    if (!ALLOWED_MIMES.has(photo.type)) {
      return NextResponse.json({ error: 'Chỉ hỗ trợ ảnh WebP, JPEG hoặc PNG.' }, { status: 400 });
    }

    const buffer = Buffer.from(await photo.arrayBuffer());
    const base64 = buffer.toString('base64');

    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: photo.type,
                data: base64,
              },
            },
            {
              text: 'Hãy phân tích ảnh bữa ăn này (tối ưu cho món Việt Nam như phở, cơm tấm, bún chả, bánh mì, gỏi cuốn, cơm nhà và các món quốc tế). Trả về tên món ngắn gọn bằng tiếng Việt, ước lượng khối lượng (gram), tổng calo (kcal), protein (g), carbs (g), và chất béo (g) cho phần ăn nhìn thấy trong ảnh.',
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            dish_name: { type: Type.STRING },
            estimated_grams: { type: Type.NUMBER },
            calories: { type: Type.NUMBER },
            protein_g: { type: Type.NUMBER },
            carbs_g: { type: Type.NUMBER },
            fat_g: { type: Type.NUMBER },
          },
          required: ['dish_name', 'estimated_grams', 'calories', 'protein_g', 'carbs_g', 'fat_g'],
        },
      },
    });

    const rawJson = response.text || '{}';
    const parsed = JSON.parse(rawJson) as Partial<MealAnalysisResult>;
    const analysis: MealAnalysisResult = {
      dish_name: String(parsed.dish_name || 'Món ăn').trim(),
      estimated_grams: Math.max(10, Math.round(Number(parsed.estimated_grams || 250))),
      calories: Math.max(0, Math.round(Number(parsed.calories || 0))),
      protein_g: Math.max(0, Math.round(Number(parsed.protein_g || 0))),
      carbs_g: Math.max(0, Math.round(Number(parsed.carbs_g || 0))),
      fat_g: Math.max(0, Math.round(Number(parsed.fat_g || 0))),
    };

    const ext = photo.type === 'image/png' ? 'png' : photo.type === 'image/jpeg' ? 'jpg' : 'webp';
    const storagePath = `${me.id}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const supabase = getSupabaseAdmin();

    let signedUrl: string | null = null;
    let uploadedPath: string | null = null;
    const { error: uploadErr } = await supabase.storage
      .from('meal-photos')
      .upload(storagePath, buffer, {
        contentType: photo.type,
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
    return NextResponse.json(
      { error: 'AI không thể phân tích ảnh lúc này. Bạn có thể nhập calo thủ công.' },
      { status: 500 },
    );
  }
}
