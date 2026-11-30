import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const me = session.profile;

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const body = verified.rawText ? JSON.parse(verified.rawText) : {};
    if (body?.accepted !== true) {
      return NextResponse.json(
        { error: 'Vui lòng xác nhận đồng ý Chính sách Bảo mật.' },
        { status: 400 },
      );
    }

    const nowIso = new Date().toISOString();
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
      .from('health_profiles')
      .upsert(
        {
          user_id: me.id,
          health_privacy_accepted_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' },
      )
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: 'Không thể lưu xác nhận bảo mật.' }, { status: 500 });
    }

    return NextResponse.json({ profile: data });
  } catch (err) {
    console.error('Health consent error:', err);
    return NextResponse.json({ error: 'Lỗi xác nhận bảo mật.' }, { status: 500 });
  }
}
