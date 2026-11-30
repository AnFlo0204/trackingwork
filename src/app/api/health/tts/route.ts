import { NextResponse } from 'next/server';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { getAuthenticatedSession } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function POST(req: Request) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { text?: string; voiceGender?: string };
  try {
    body = (await req.json()) as { text?: string; voiceGender?: string };
  } catch {
    return NextResponse.json({ error: 'Payload không hợp lệ.' }, { status: 400 });
  }

  const rawText = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : '';
  if (!rawText) {
    return NextResponse.json({ error: 'Thiếu nội dung lời thoại.' }, { status: 400 });
  }

  const cleanText = escapeXml(rawText.slice(0, 260));
  const voiceGender = body.voiceGender === 'male' ? 'male' : 'female';
  const voiceName =
    voiceGender === 'male' ? 'vi-VN-NamMinhNeural' : 'vi-VN-HoaiMyNeural';
  const rate = voiceGender === 'female' ? '+5%' : '+0%';

  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 10000,
    synthesisTimeoutMs: 15000,
  });

  try {
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(cleanText, { rate });

    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      audioStream.on('data', (chunk: Buffer | Uint8Array) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', () => resolve());
      audioStream.on('error', (err: Error) => reject(err));
    });

    const audioBuffer = Buffer.concat(chunks);
    if (audioBuffer.length === 0) {
      return NextResponse.json(
        { error: 'Không tạo được âm thanh giọng nói tiếng Việt.' },
        { status: 502 },
      );
    }

    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(audioBuffer.length),
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (err) {
    console.error('Vietnamese TTS error:', err);
    const detail = err instanceof Error ? err.message : 'Lỗi kết nối máy chủ giọng nói';
    return NextResponse.json(
      { error: `Lỗi tạo giọng nói tiếng Việt: ${detail}` },
      { status: 502 },
    );
  } finally {
    try {
      tts.close();
    } catch {
      // Ignore socket close error
    }
  }
}
