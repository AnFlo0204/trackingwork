import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { callGeminiJson } from '@/lib/geminiClient';
import type { MealAnalysisResult } from '@/lib/healthTypes';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

const MAX_MEAL_PHOTO_BYTES = 1500 * 1024; // 1.5MB to preserve razor-sharp OCR text
const ALLOWED_MIMES = new Set(['image/webp', 'image/jpeg', 'image/png']);

const MEAL_PROMPT = [
  'Bạn là chuyên gia OCR đọc bảng dinh dưỡng, màn hình thiết bị thể thao và chuyên gia dinh dưỡng Việt Nam.',
  'QUY TẮC BẮT BUỘC ĐỂ ĐỌC CHÍNH XÁC 100% SỐ KCAL:',
  '1. ĐỌC CHỮ TRONG ẢNH TRƯỚC KHI TÍNH: Tìm mọi chữ số đi kèm đơn vị "kcal", "Kcal", "Cal", "Calories", "Năng lượng", "Energy", "Calo".',
  '2. PHÂN BIỆT KCAL VÀ KJ: Nếu nhãn ghi cả kJ và kcal (ví dụ "750 kJ / 180 kcal"), BẮT BUỘC lấy số kcal (180), TUYỆT ĐỐI KHÔNG lấy số kJ (750). Nếu chỉ ghi kJ thì chia cho 4.184 để ra kcal.',
  '3. QUY ĐỔI ĐÚNG THỂ TÍCH / KHẨU PHẦN:',
  '   - Nếu nhãn ghi theo 100ml hoặc 100g (ví dụ "45 kcal / 100ml") VÀ trên chai/gói có ghi dung tích tổng (ví dụ "455ml" hoặc "330ml"): BẮT BUỘC nhân lên tổng dung tích (45 × 4.55 = 205 kcal).',
  '   - Nếu nhãn ghi theo "1 khẩu phần / 1 serving / 1 gói" và tổng có nhiều khẩu phần thì kiểm tra kỹ ảnh chụp 1 phần hay cả hộp để tính chính xác.',
  '   - Nếu ảnh là đồ uống/thực phẩm không đường ("Zero Sugar / 0 kcal") thì calories = 0.',
  '4. ẢNH CHỤP MÀN HÌNH TẬP THỂ DỤC / ĐỒNG HỒ / MÁY CHẠY BỘ (Apple Watch, Garmin, Strava, Mi Fitness, Samsung Health, màn hình máy chạy bộ):',
  '   - Đặt detected_type = "burn".',
  '   - Đọc ĐÚNG con số "Active Calories / Calo vận động / Burned / Calo tiêu hao / kcal" (KHÔNG nhầm sang số bước chân, quãng đường km, hay nhịp tim BPM).',
  '5. Nếu ảnh là món ăn thực tế không có chữ số (phở, cơm tấm, bún bò, bánh mì...), ước tính chuẩn theo khẩu phần Việt Nam.',
  'Trả về JSON duy nhất đúng schema: {"raw_ocr_text": string (chép lại đúng dòng chữ/số calo đọc được trong ảnh, để trống nếu không có chữ), "dish_name": string (tiếng Việt ngắn gọn), "estimated_grams": integer, "calories": integer (số kcal cuối cùng chính xác nhất), "protein_g": integer, "carbs_g": integer, "fat_g": integer, "detected_type": "intake" | "burn", "ocr_note": string (1 câu ngắn tiếng Việt giải thích cách đọc/tính con số kcal)}.',
].join('\n');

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

  try {
    const formData = verified.formData;
    if (!formData) {
      return NextResponse.json({ error: 'Dữ liệu ảnh không hợp lệ.' }, { status: 400 });
    }

    const photo = formData.get('photo');
    if (!(photo instanceof Blob)) {
      return NextResponse.json({ error: 'Vui lòng chọn hoặc chụp ảnh.' }, { status: 400 });
    }
    if (photo.size === 0 || photo.size > MAX_MEAL_PHOTO_BYTES) {
      return NextResponse.json(
        { error: 'Ảnh vượt quá giới hạn 1.5MB sau nén.' },
        { status: 400 },
      );
    }

    const mimeType = photo.type || 'image/webp';
    if (!ALLOWED_MIMES.has(mimeType)) {
      return NextResponse.json({ error: 'Chỉ hỗ trợ ảnh WebP, JPEG hoặc PNG.' }, { status: 400 });
    }

    const buffer = Buffer.from(await photo.arrayBuffer());
    const cleanBase64 = stripDataUrlPrefix(buffer.toString('base64'));

    const aiRes = await callGeminiJson({
      temperature: 0.0,
      parts: [
        { text: MEAL_PROMPT },
        {
          inline_data: {
            mime_type: mimeType,
            data: cleanBase64,
          },
        },
      ],
    });

    if (!aiRes.ok) {
      return NextResponse.json({ error: aiRes.message }, { status: aiRes.status });
    }

    const parsed = aiRes.data as Partial<
      MealAnalysisResult & {
        detected_type?: 'intake' | 'burn';
        ocr_note?: string;
        raw_ocr_text?: string;
      }
    >;

    const detectedType: 'intake' | 'burn' =
      parsed.detected_type === 'burn' ? 'burn' : 'intake';
    const rawOcr = typeof parsed.raw_ocr_text === 'string' ? parsed.raw_ocr_text.trim() : '';
    const noteBody = typeof parsed.ocr_note === 'string' ? parsed.ocr_note.trim() : '';
    const ocrNote = rawOcr && !noteBody.includes(rawOcr)
      ? `Đọc từ ảnh: "${rawOcr}"${noteBody ? ` — ${noteBody}` : ''}`
      : noteBody;

    const analysis: MealAnalysisResult = {
      dish_name: String(
        parsed.dish_name || (detectedType === 'burn' ? 'Buổi tập từ ảnh' : 'Món ăn'),
      ).trim(),
      estimated_grams: Math.max(10, Math.round(Number(parsed.estimated_grams || 250))),
      calories: Math.max(0, Math.min(10000, Math.round(Number(parsed.calories || 0)))),
      protein_g:
        detectedType === 'burn' ? 0 : Math.max(0, Math.round(Number(parsed.protein_g || 0))),
      carbs_g:
        detectedType === 'burn' ? 0 : Math.max(0, Math.round(Number(parsed.carbs_g || 0))),
      fat_g:
        detectedType === 'burn' ? 0 : Math.max(0, Math.round(Number(parsed.fat_g || 0))),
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
      detectedType,
      ocrNote,
      storagePath: uploadedPath,
      signedUrl,
    });
  } catch (err) {
    console.error('Analyze meal error:', err);
    return NextResponse.json(
      { error: 'Máy chủ AI đang bận, vui lòng thử lại sau vài giây.' },
      { status: 500 },
    );
  }
}
