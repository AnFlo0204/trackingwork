import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

export const dynamic = 'force-dynamic';

const MAX_AUDIO_BYTES = 3 * 1024 * 1024; // 3MB
const ALLOWED_EXTS = new Set(['mp3', 'm4a', 'aac', 'wav', 'ogg', 'webm']);

function detectExt(fileName: string, mimeType: string): string | null {
  const lowerName = fileName.toLowerCase();
  const dotIdx = lowerName.lastIndexOf('.');
  if (dotIdx > -1) {
    const ext = lowerName.slice(dotIdx + 1);
    if (ALLOWED_EXTS.has(ext)) return ext;
  }
  const m = mimeType.toLowerCase();
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('wav')) return 'wav';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('webm')) return 'webm';
  return null;
}

function mimeForExt(ext: string): string {
  switch (ext) {
    case 'mp3':
      return 'audio/mpeg';
    case 'm4a':
      return 'audio/mp4';
    case 'aac':
      return 'audio/aac';
    case 'wav':
      return 'audio/wav';
    case 'ogg':
      return 'audio/ogg';
    case 'webm':
      return 'audio/webm';
    default:
      return 'audio/mpeg';
  }
}

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.profile.role !== 'admin') {
    return NextResponse.json(
      { error: 'Chỉ Quản trị viên mới có quyền chỉnh sửa âm thanh lời thoại 3D.' },
      { status: 403 },
    );
  }
  const me = session.profile;

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const formData = verified.formData;
    if (!formData) {
      return NextResponse.json({ error: 'Dữ liệu âm thanh không hợp lệ.' }, { status: 400 });
    }

    const file = formData.get('audio');
    if (!(file instanceof Blob)) {
      return NextResponse.json({ error: 'Vui lòng chọn tệp .mp3 hoặc .m4a.' }, { status: 400 });
    }

    if (file.size === 0 || file.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: 'Tệp âm thanh vượt quá giới hạn 3MB.' },
        { status: 400 },
      );
    }

    const fileName = 'name' in file && typeof file.name === 'string' ? file.name : '';
    const ext = detectExt(fileName, file.type || '');
    if (!ext) {
      return NextResponse.json(
        { error: 'Chỉ hỗ trợ tệp âm thanh .mp3 hoặc .m4a (tối đa 3MB).' },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const storagePath = `coach-audio/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const supabase = getSupabaseAdmin();

    const { error: uploadErr } = await supabase.storage
      .from('global-assets')
      .upload(storagePath, buffer, {
        contentType: mimeForExt(ext),
        cacheControl: '31536000',
        upsert: false,
      });

    if (uploadErr) {
      return NextResponse.json(
        { error: `Không thể tải tệp âm thanh: ${uploadErr.message}` },
        { status: 500 },
      );
    }

    const { data: pubData } = supabase.storage
      .from('global-assets')
      .getPublicUrl(storagePath);

    return NextResponse.json({
      audioPath: storagePath,
      audioUrl: pubData.publicUrl,
    });
  } catch (err) {
    console.error('Upload coach audio error:', err);
    return NextResponse.json({ error: 'Lỗi tải lên tệp âm thanh.' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.profile.role !== 'admin') {
    return NextResponse.json(
      { error: 'Chỉ Quản trị viên mới có quyền chỉnh sửa âm thanh lời thoại 3D.' },
      { status: 403 },
    );
  }
  const me = session.profile;

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const body = JSON.parse(verified.rawText || '{}') as { audioPath?: string };
    const audioPath = typeof body.audioPath === 'string' ? body.audioPath.trim() : '';
    const isGlobal = audioPath.startsWith('coach-audio/');
    const isLegacyOwn = audioPath.startsWith(`${me.id}/`);
    if (!audioPath || (!isGlobal && !isLegacyOwn)) {
      return NextResponse.json({ error: 'Đường dẫn âm thanh không hợp lệ.' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    await supabase.storage
      .from(isGlobal ? 'global-assets' : 'health-audio')
      .remove([audioPath]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Delete coach audio error:', err);
    return NextResponse.json({ error: 'Không thể xóa tệp âm thanh.' }, { status: 500 });
  }
}
