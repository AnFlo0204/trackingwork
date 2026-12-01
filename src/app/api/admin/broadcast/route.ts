import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.profile.role !== 'admin') {
    return NextResponse.json({ error: 'Chỉ Quản trị viên mới có quyền gửi thông báo toàn nhà.' }, { status: 403 });
  }

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const body = JSON.parse(verified.rawText || '{}') as { title?: string; message?: string };
    const title = String(body.title || 'Thông báo từ Quản trị viên').trim().slice(0, 120);
    const message = String(body.message || '').trim().slice(0, 400);

    if (!message) {
      return NextResponse.json({ error: 'Vui lòng nhập nội dung thông báo.' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data: members } = await supabase
      .from('profiles')
      .select('id')
      .eq('is_active', true);

    const rows = (members || []).map((m) => ({
      profile_id: m.id,
      type: 'admin_broadcast',
      title,
      body: message,
      is_read: false,
    }));

    if (rows.length > 0) {
      const { error } = await supabase.from('notifications').insert(rows);
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
    }

    await recordAuditLog({
      actorName: session.profile.display_name,
      actionType: 'EDIT_CHORE',
      targetSummary: `Gửi thông báo toàn nhà (${rows.length} thành viên): "${title}"`,
    });

    return NextResponse.json({ ok: true, count: rows.length });
  } catch (err) {
    console.error('Admin broadcast error:', err);
    return NextResponse.json({ error: 'Không thể gửi thông báo toàn nhà.' }, { status: 500 });
  }
}
