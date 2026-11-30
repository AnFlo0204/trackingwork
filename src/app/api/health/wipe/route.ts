import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

export async function DELETE(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const me = session.profile;

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const supabase = getSupabaseAdmin();

    const [{ data: mealLogs }, { data: prof }, { data: audioList }] = await Promise.all([
      supabase.from('calorie_logs').select('image_storage_path').eq('user_id', me.id),
      supabase.from('health_profiles').select('custom_coach_glb_path').eq('user_id', me.id).maybeSingle(),
      supabase.storage.from('health-audio').list(me.id, { limit: 100 }),
    ]);

    const paths = (mealLogs || [])
      .map((l) => l.image_storage_path)
      .filter((p): p is string => Boolean(p));

    if (paths.length > 0) {
      await supabase.storage.from('meal-photos').remove(paths).catch(() => undefined);
    }
    if (prof?.custom_coach_glb_path) {
      await supabase.storage.from('coach-models').remove([prof.custom_coach_glb_path]).catch(() => undefined);
    }
    const audioPaths = (audioList || [])
      .map((f) => `${me.id}/${f.name}`)
      .filter(Boolean);
    if (audioPaths.length > 0) {
      await supabase.storage.from('health-audio').remove(audioPaths).catch(() => undefined);
    }

    await Promise.all([
      supabase.from('calorie_logs').delete().eq('user_id', me.id),
      supabase.from('weight_logs').delete().eq('user_id', me.id),
      supabase.from('water_logs').delete().eq('user_id', me.id),
      supabase.from('health_profiles').delete().eq('user_id', me.id),
    ]);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Wipe health data error:', err);
    return NextResponse.json({ error: 'Không thể xóa dữ liệu sức khỏe.' }, { status: 500 });
  }
}
