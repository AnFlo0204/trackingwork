import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import { computeBmi } from '@/lib/healthCalc';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { fetchAuthoritativeServerTime, getVnDateParts } from '@/lib/time';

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
    const kind = String(body?.kind || 'calorie');
    const supabase = getSupabaseAdmin();

    const serverTime = await fetchAuthoritativeServerTime();
    const serverNowMs = Date.parse(serverTime.isoUtc) || Date.now();
    const todayDate = getVnDateParts(serverNowMs).dateStr;
    const reqDate = String(body?.logged_date || '').trim();
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(reqDate) && reqDate <= todayDate ? reqDate : todayDate;

    if (kind === 'water') {
      const amountMl = Math.max(50, Math.min(3000, Math.round(Number(body?.amount_ml || 250))));
      const { data, error } = await supabase
        .from('water_logs')
        .insert({
          user_id: me.id,
          amount_ml: amountMl,
          logged_date: targetDate,
        })
        .select('*')
        .single();

      if (error) {
        return NextResponse.json({ error: 'Không thể lưu lượng nước.' }, { status: 500 });
      }
      return NextResponse.json({ item: data });
    }

    if (kind === 'weight') {
      const weightKg = Math.round(Number(body?.weight_kg || 0) * 100) / 100;
      if (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 350) {
        return NextResponse.json({ error: 'Cân nặng không hợp lệ (20–350 kg).' }, { status: 400 });
      }

      const { data: prof } = await supabase
        .from('health_profiles')
        .select('height_cm, health_privacy_accepted_at')
        .eq('user_id', me.id)
        .maybeSingle();

      const heightCm = Number(prof?.height_cm || 165);
      const { bmi } = computeBmi(weightKg, heightCm);

      const [{ data: logRow, error: logErr }] = await Promise.all([
        supabase
          .from('weight_logs')
          .insert({
            user_id: me.id,
            weight_kg: weightKg,
            bmi,
            recorded_at: todayDate,
          })
          .select('*')
          .single(),
        supabase.from('health_profiles').upsert(
          {
            user_id: me.id,
            current_weight_kg: weightKg,
            health_privacy_accepted_at:
              prof?.health_privacy_accepted_at || new Date(serverNowMs).toISOString(),
            updated_at: new Date(serverNowMs).toISOString(),
          },
          { onConflict: 'user_id' },
        ),
      ]);

      if (logErr) {
        return NextResponse.json({ error: 'Không thể lưu cân nặng.' }, { status: 500 });
      }
      return NextResponse.json({ item: logRow });
    }

    // Default: calorie log (intake or burn)
    const type = body?.type === 'burn' ? 'burn' : 'intake';
    const title = String(body?.title || '').trim();
    const calories = Math.max(0, Math.min(10000, Math.round(Number(body?.calories || 0))));
    const proteinG = Math.max(0, Math.min(1000, Math.round(Number(body?.protein_g || 0))));
    const carbsG = Math.max(0, Math.min(1000, Math.round(Number(body?.carbs_g || 0))));
    const fatG = Math.max(0, Math.min(1000, Math.round(Number(body?.fat_g || 0))));
    const storagePath =
      typeof body?.image_storage_path === 'string' &&
      body.image_storage_path.startsWith(`${me.id}/`)
        ? body.image_storage_path
        : null;

    if (!title) {
      return NextResponse.json({ error: 'Vui lòng nhập tên món hoặc hoạt động.' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('calorie_logs')
      .insert({
        user_id: me.id,
        type,
        title,
        calories,
        protein_g: proteinG,
        carbs_g: carbsG,
        fat_g: fatG,
        image_url: null,
        image_storage_path: storagePath,
        logged_date: targetDate,
      })
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: 'Không thể lưu nhật ký calo.' }, { status: 500 });
    }

    return NextResponse.json({ item: data });
  } catch (err) {
    console.error('Create health log error:', err);
    return NextResponse.json({ error: 'Lỗi lưu dữ liệu sức khỏe.' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const me = session.profile;

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const body = verified.rawText ? JSON.parse(verified.rawText) : {};
    const kind = String(body?.kind || 'calorie');
    const id = String(body?.id || '').trim();
    if (!id) {
      return NextResponse.json({ error: 'Thiếu ID bản ghi cần sửa.' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();

    if (kind === 'weight') {
      const weightKg = Math.round(Number(body?.weight_kg || 0) * 100) / 100;
      if (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 350) {
        return NextResponse.json({ error: 'Cân nặng không hợp lệ (20–350 kg).' }, { status: 400 });
      }

      const { data: prof } = await supabase
        .from('health_profiles')
        .select('height_cm')
        .eq('user_id', me.id)
        .maybeSingle();

      const heightCm = Number(prof?.height_cm || 165);
      const { bmi } = computeBmi(weightKg, heightCm);

      const { data: updatedWeight, error } = await supabase
        .from('weight_logs')
        .update({ weight_kg: weightKg, bmi })
        .eq('id', id)
        .eq('user_id', me.id)
        .select('*')
        .single();

      if (error) {
        return NextResponse.json({ error: 'Không thể cập nhật cân nặng.' }, { status: 500 });
      }

      // Sync current_weight_kg if this is the latest weight log
      const { data: latest } = await supabase
        .from('weight_logs')
        .select('id, weight_kg')
        .eq('user_id', me.id)
        .order('recorded_at', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latest && latest.id === id) {
        await supabase
          .from('health_profiles')
          .update({ current_weight_kg: weightKg, updated_at: new Date().toISOString() })
          .eq('user_id', me.id);
      }

      return NextResponse.json({ item: updatedWeight });
    }

    // Inline edit calorie_logs (intake or burn)
    const title = String(body?.title || '').trim();
    const calories = Math.max(0, Math.min(10000, Math.round(Number(body?.calories || 0))));
    const proteinG = Math.max(0, Math.min(1000, Math.round(Number(body?.protein_g || 0))));
    const carbsG = Math.max(0, Math.min(1000, Math.round(Number(body?.carbs_g || 0))));
    const fatG = Math.max(0, Math.min(1000, Math.round(Number(body?.fat_g || 0))));

    if (!title) {
      return NextResponse.json({ error: 'Tên món/hoạt động không được để trống.' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('calorie_logs')
      .update({
        title,
        calories,
        protein_g: proteinG,
        carbs_g: carbsG,
        fat_g: fatG,
      })
      .eq('id', id)
      .eq('user_id', me.id)
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: 'Không thể cập nhật bản ghi calo.' }, { status: 500 });
    }

    return NextResponse.json({ item: data });
  } catch (err) {
    console.error('Update health log error:', err);
    return NextResponse.json({ error: 'Lỗi cập nhật dữ liệu.' }, { status: 500 });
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

  const { searchParams } = new URL(req.url);
  const kind = searchParams.get('kind') || 'calorie';
  const id = String(searchParams.get('id') || '').trim();
  if (!id) {
    return NextResponse.json({ error: 'Thiếu ID bản ghi.' }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();

  if (kind === 'water') {
    await supabase.from('water_logs').delete().eq('id', id).eq('user_id', me.id);
    return NextResponse.json({ ok: true });
  }

  if (kind === 'weight') {
    await supabase.from('weight_logs').delete().eq('id', id).eq('user_id', me.id);
    return NextResponse.json({ ok: true });
  }

  // Delete calorie log strictly owned by current user + cleanup storage image
  const { data: target } = await supabase
    .from('calorie_logs')
    .select('id, image_storage_path')
    .eq('id', id)
    .eq('user_id', me.id)
    .maybeSingle();

  if (target) {
    if (target.image_storage_path) {
      await supabase.storage
        .from('meal-photos')
        .remove([target.image_storage_path])
        .catch(() => undefined);
    }
    await supabase.from('calorie_logs').delete().eq('id', id).eq('user_id', me.id);
  }

  return NextResponse.json({ ok: true });
}
