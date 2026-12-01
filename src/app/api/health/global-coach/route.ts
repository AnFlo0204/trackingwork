import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth';
import {
  DEFAULT_GLOBAL_COACH_CONFIG,
  normalizeCoachPhrases,
  type CoachPhrases,
  type CoachVoiceGender,
  type GlobalCoachConfig,
} from '@/lib/healthTypes';
import { verifySignedRequest } from '@/lib/requestIntegrity';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

export const dynamic = 'force-dynamic';

const MAX_GLOBAL_GLB_BYTES = 30 * 1024 * 1024; // 30MB
const CONFIG_KEY = 'global_3d_coach';

interface StoredGlobalCoachRow extends GlobalCoachConfig {
  storage_path?: string | null;
}

function parseGlobalCoachRow(raw: unknown): StoredGlobalCoachRow {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GLOBAL_COACH_CONFIG, storage_path: null };
  }
  const obj = raw as Record<string, unknown>;
  const glb_url = typeof obj.glb_url === 'string' && obj.glb_url.trim() ? obj.glb_url.trim() : null;
  const version_timestamp =
    typeof obj.version_timestamp === 'number' && Number.isFinite(obj.version_timestamp)
      ? obj.version_timestamp
      : null;
  const rawScale = Number(obj.model_scale);
  const model_scale = Number.isFinite(rawScale)
    ? Math.max(0.2, Math.min(4.0, Math.round(rawScale * 100) / 100))
    : 1.0;
  const rawOffset = Number(obj.model_y_offset);
  const model_y_offset = Number.isFinite(rawOffset)
    ? Math.max(-3.0, Math.min(3.0, Math.round(rawOffset * 100) / 100))
    : 0.0;
  const storage_path =
    typeof obj.storage_path === 'string' && obj.storage_path.trim()
      ? obj.storage_path.trim()
      : null;
  const coach_phrases = normalizeCoachPhrases(obj.coach_phrases);
  const coach_voice_gender: CoachVoiceGender =
    obj.coach_voice_gender === 'male' ? 'male' : 'female';

  return {
    glb_url,
    version_timestamp,
    model_scale,
    model_y_offset,
    coach_phrases,
    coach_voice_gender,
    storage_path,
  };
}

function stripVersionQuery(url: string): string {
  return url.split('?')[0];
}

export async function GET() {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  const { data } = await supabase
    .from('app_config')
    .select('value')
    .eq('key', CONFIG_KEY)
    .maybeSingle();

  const parsed = parseGlobalCoachRow(data?.value);
  const globalCoach: GlobalCoachConfig = {
    glb_url: parsed.glb_url,
    version_timestamp: parsed.version_timestamp,
    model_scale: parsed.model_scale,
    model_y_offset: parsed.model_y_offset,
  };

  return NextResponse.json({ globalCoach });
}

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.profile.role !== 'admin') {
    return NextResponse.json(
      { error: 'Chỉ Quản trị viên mới có quyền đồng bộ Model 3D toàn web.' },
      { status: 403 },
    );
  }

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  try {
    const body = JSON.parse(verified.rawText || '{}') as {
      action?: 'create_upload_url' | 'publish' | 'save_phrases';
      fileName?: string;
      fileSize?: number;
      storagePath?: string | null;
      model_scale?: number;
      model_y_offset?: number;
      coach_phrases?: unknown;
      coach_voice_gender?: CoachVoiceGender;
    };

    const supabase = getSupabaseAdmin();

    if (body.action === 'save_phrases') {
      const { data: existingRow } = await supabase
        .from('app_config')
        .select('value')
        .eq('key', CONFIG_KEY)
        .maybeSingle();

      const current = parseGlobalCoachRow(existingRow?.value);
      const nextPhrases: CoachPhrases = normalizeCoachPhrases(body.coach_phrases);
      const nextVoice: CoachVoiceGender =
        body.coach_voice_gender === 'male' ? 'male' : 'female';

      const nextValue: StoredGlobalCoachRow = {
        ...current,
        coach_phrases: nextPhrases,
        coach_voice_gender: nextVoice,
      };

      const { error: upsertErr } = await supabase.from('app_config').upsert(
        {
          key: CONFIG_KEY,
          value: nextValue,
          updated_at: new Date().toISOString(),
          updated_by: session.profile.id,
        },
        { onConflict: 'key' },
      );

      if (upsertErr) {
        return NextResponse.json({ error: upsertErr.message }, { status: 500 });
      }

      return NextResponse.json({
        globalCoach: {
          glb_url: nextValue.glb_url,
          version_timestamp: nextValue.version_timestamp,
          model_scale: nextValue.model_scale,
          model_y_offset: nextValue.model_y_offset,
          coach_phrases: nextValue.coach_phrases,
          coach_voice_gender: nextValue.coach_voice_gender,
        } satisfies GlobalCoachConfig,
      });
    }

    if (body.action === 'create_upload_url') {
      const fileName = String(body.fileName || '').trim().toLowerCase();
      const fileSize = Number(body.fileSize || 0);

      if (!fileName.endsWith('.glb')) {
        return NextResponse.json(
          { error: 'Chỉ hỗ trợ tệp mô hình 3D định dạng .glb.' },
          { status: 400 },
        );
      }
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_GLOBAL_GLB_BYTES) {
        return NextResponse.json(
          { error: 'Dung lượng tệp .glb không hợp lệ (tối đa 25MB).' },
          { status: 400 },
        );
      }

      const storagePath = `coach-3d/global-coach-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.glb`;
      const { data: signed, error: signErr } = await supabase.storage
        .from('global-assets')
        .createSignedUploadUrl(storagePath);

      if (signErr || !signed) {
        return NextResponse.json(
          { error: `Không tạo được đường dẫn tải lên: ${signErr?.message || 'Lỗi storage'}` },
          { status: 500 },
        );
      }

      const { data: pub } = supabase.storage.from('global-assets').getPublicUrl(storagePath);

      return NextResponse.json({
        signedUrl: signed.signedUrl,
        token: signed.token,
        storagePath,
        publicUrl: pub.publicUrl,
      });
    }

    // Default action: 'publish'
    const { data: existingRow } = await supabase
      .from('app_config')
      .select('value')
      .eq('key', CONFIG_KEY)
      .maybeSingle();

    const current = parseGlobalCoachRow(existingRow?.value);
    const nowTs = Date.now();

    const nextScale = Number.isFinite(Number(body.model_scale))
      ? Math.max(0.2, Math.min(4.0, Math.round(Number(body.model_scale) * 100) / 100))
      : current.model_scale;

    const nextYOffset = Number.isFinite(Number(body.model_y_offset))
      ? Math.max(-3.0, Math.min(3.0, Math.round(Number(body.model_y_offset) * 100) / 100))
      : current.model_y_offset;

    let nextStoragePath = current.storage_path || null;
    let nextGlbUrl = current.glb_url ? `${stripVersionQuery(current.glb_url)}?v=${nowTs}` : null;

    if (typeof body.storagePath === 'string' && body.storagePath.trim()) {
      const candidate = body.storagePath.trim();
      const validPath =
        (candidate.startsWith('coach-3d/') || candidate.startsWith('coach-')) &&
        candidate.toLowerCase().endsWith('.glb') &&
        !candidate.includes('..');
      if (!validPath) {
        return NextResponse.json({ error: 'Đường dẫn tệp .glb không hợp lệ.' }, { status: 400 });
      }
      const { data: pub } = supabase.storage.from('global-assets').getPublicUrl(candidate);
      nextGlbUrl = `${pub.publicUrl}?v=${nowTs}`;

      if (current.storage_path && current.storage_path !== candidate) {
        await supabase.storage.from('global-assets').remove([current.storage_path]);
      }
      nextStoragePath = candidate;
    }

    const nextValue: StoredGlobalCoachRow = {
      ...current,
      glb_url: nextGlbUrl,
      version_timestamp: nowTs,
      model_scale: nextScale,
      model_y_offset: nextYOffset,
      storage_path: nextStoragePath,
    };

    const { error: upsertErr } = await supabase.from('app_config').upsert(
      {
        key: CONFIG_KEY,
        value: nextValue,
        updated_at: new Date(nowTs).toISOString(),
        updated_by: session.profile.id,
      },
      { onConflict: 'key' },
    );

    if (upsertErr) {
      return NextResponse.json({ error: upsertErr.message }, { status: 500 });
    }

    return NextResponse.json({
      globalCoach: {
        glb_url: nextValue.glb_url,
        version_timestamp: nextValue.version_timestamp,
        model_scale: nextValue.model_scale,
        model_y_offset: nextValue.model_y_offset,
      } satisfies GlobalCoachConfig,
    });
  } catch (err) {
    console.error('Global coach sync error:', err);
    return NextResponse.json({ error: 'Lỗi đồng bộ Model 3D toàn web.' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.profile.role !== 'admin') {
    return NextResponse.json(
      { error: 'Chỉ Quản trị viên mới có quyền gỡ Model 3D toàn web.' },
      { status: 403 },
    );
  }

  const verified = await verifySignedRequest(req, session);
  if (!verified.ok) return verified.response;

  const supabase = getSupabaseAdmin();
  const { data: existingRow } = await supabase
    .from('app_config')
    .select('value')
    .eq('key', CONFIG_KEY)
    .maybeSingle();

  const current = parseGlobalCoachRow(existingRow?.value);
  if (current.storage_path) {
    await supabase.storage.from('global-assets').remove([current.storage_path]);
  }

  const resetValue: StoredGlobalCoachRow = {
    ...DEFAULT_GLOBAL_COACH_CONFIG,
    version_timestamp: Date.now(),
    storage_path: null,
  };

  await supabase.from('app_config').upsert(
    {
      key: CONFIG_KEY,
      value: resetValue,
      updated_at: new Date().toISOString(),
      updated_by: session.profile.id,
    },
    { onConflict: 'key' },
  );

  return NextResponse.json({
    globalCoach: {
      glb_url: null,
      version_timestamp: resetValue.version_timestamp,
      model_scale: 1.0,
      model_y_offset: 0.0,
    } satisfies GlobalCoachConfig,
  });
}
