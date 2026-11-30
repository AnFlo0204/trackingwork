import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

const MAX_GLB_BYTES = 5 * 1024 * 1024;

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const me = session.profile;

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const fd = verified.formData;
    const model = fd?.get('model');
    if (!(model instanceof Blob)) {
      return NextResponse.json({ error: 'Vui lòng chọn tệp .glb hợp lệ.' }, { status: 400 });
    }
    if (model.size === 0 || model.size > MAX_GLB_BYTES) {
      return NextResponse.json({ error: 'Tệp .glb tối đa 5MB.' }, { status: 400 });
    }

    const storagePath = `${me.id}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.glb`;
    const buffer = Buffer.from(await model.arrayBuffer());
    const supabase = getSupabaseAdmin();

    const { data: existing } = await supabase
      .from('health_profiles')
      .select('custom_coach_glb_path, health_privacy_accepted_at')
      .eq('user_id', me.id)
      .maybeSingle();

    const { error: uploadErr } = await supabase.storage
      .from('coach-models')
      .upload(storagePath, buffer, {
        contentType: 'model/gltf-binary',
        cacheControl: '31536000',
        upsert: false,
      });

    if (uploadErr) {
      return NextResponse.json({ error: 'Không thể tải tệp .glb lên.' }, { status: 500 });
    }

    const nowIso = new Date().toISOString();
    await supabase.from('health_profiles').upsert(
      {
        user_id: me.id,
        custom_coach_glb_path: storagePath,
        custom_coach_glb_url: null,
        health_privacy_accepted_at: existing?.health_privacy_accepted_at || nowIso,
        updated_at: nowIso,
      },
      { onConflict: 'user_id' },
    );

    if (existing?.custom_coach_glb_path) {
      await supabase.storage
        .from('coach-models')
        .remove([existing.custom_coach_glb_path])
        .catch(() => undefined);
    }

    const { data: signed } = await supabase.storage
      .from('coach-models')
      .createSignedUrl(storagePath, 3600);

    return NextResponse.json({ custom_coach_glb_url: signed?.signedUrl || null });
  } catch (err) {
    console.error('Upload coach GLB error:', err);
    return NextResponse.json({ error: 'Lỗi tải mô hình 3D.' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const me = session.profile;

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  const supabase = getSupabaseAdmin();
  const { data: existing } = await supabase
    .from('health_profiles')
    .select('custom_coach_glb_path')
    .eq('user_id', me.id)
    .maybeSingle();

  if (existing?.custom_coach_glb_path) {
    await supabase.storage
      .from('coach-models')
      .remove([existing.custom_coach_glb_path])
      .catch(() => undefined);
  }

  await supabase
    .from('health_profiles')
    .update({ custom_coach_glb_path: null, custom_coach_glb_url: null, updated_at: new Date().toISOString() })
    .eq('user_id', me.id);

  return NextResponse.json({ ok: true });
}
