import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

export const dynamic = 'force-dynamic';

const MAX_GLB_BYTES = 30 * 1024 * 1024; // 30MB

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.profile.role !== 'admin') {
    return NextResponse.json(
      { error: 'Chỉ Quản trị viên mới có quyền tải lên Model 3D toàn web.' },
      { status: 403 },
    );
  }

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const body = verified.rawText
      ? (JSON.parse(verified.rawText) as { fileName?: string; fileSize?: number })
      : {};

    const fileName = String(body.fileName || 'model.glb').trim().toLowerCase();
    const fileSize = Number(body.fileSize || 0);

    if (!fileName.endsWith('.glb')) {
      return NextResponse.json(
        { error: 'Chỉ hỗ trợ tệp mô hình 3D định dạng .glb.' },
        { status: 400 },
      );
    }
    if (fileSize > 0 && fileSize > MAX_GLB_BYTES) {
      return NextResponse.json(
        { error: 'Dung lượng tệp .glb vượt quá giới hạn 30MB.' },
        { status: 400 },
      );
    }

    const storagePath = `coach-${Date.now()}.glb`;
    const supabaseAdmin = getSupabaseAdmin();

    const { data: signed, error: signErr } = await supabaseAdmin.storage
      .from('global-assets')
      .createSignedUploadUrl(storagePath);

    if (signErr || !signed) {
      return NextResponse.json(
        { error: `Không tạo được URL tải lên: ${signErr?.message || 'Lỗi Supabase Storage'}` },
        { status: 500 },
      );
    }

    const { data: pub } = supabaseAdmin.storage
      .from('global-assets')
      .getPublicUrl(storagePath);

    return NextResponse.json({
      signedUrl: signed.signedUrl,
      token: signed.token,
      storagePath,
      publicUrl: pub.publicUrl,
    });
  } catch (err) {
    console.error('Create GLB upload URL error:', err);
    return NextResponse.json(
      { error: 'Lỗi khởi tạo đường dẫn tải lên .glb.' },
      { status: 500 },
    );
  }
}
