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

async function synthesizeVietnameseMp3(
  voiceName: string,
  rate: string,
  cleanText: string,
): Promise<Buffer> {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 10000,
    synthesisTimeoutMs: 15000,
  });

  try {
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, {
      voiceLocale: 'vi-VN',
    });

    const ssml =
      rate && rate !== '+0%'
        ? `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="vi-VN"><voice name="${voiceName}"><prosody rate="${rate}">${cleanText}</prosody></voice></speak>`
        : `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="vi-VN"><voice name="${voiceName}">${cleanText}</voice></speak>`;
    const { audioStream } = tts.rawToStream(ssml);

    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      audioStream.on('data', (chunk: Buffer | Uint8Array) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', () => resolve());
      audioStream.on('error', (err: Error) => reject(err));
    });

    const buf = Buffer.concat(chunks);
    if (buf.length === 0) {
      throw new Error('Không nhận được dữ liệu âm thanh MP3 từ Edge TTS.');
    }
    return buf;
  } finally {
    try {
      tts.close();
    } catch {
      // Ignore socket close error
    }
  }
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

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const audioBuffer = await synthesizeVietnameseMp3(
        voiceName,
        attempt === 2 ? '+0%' : rate,
        cleanText,
      );
      return new NextResponse(new Uint8Array(audioBuffer), {
        status: 200,
        headers: {
          'Content-Type': 'audio/mpeg',
          'Content-Length': String(audioBuffer.length),
          'Cache-Control': 'private, max-age=3600',
        },
      });
    } catch (err) {
      lastError = err;
    }
  }

  console.error('Vietnamese TTS error:', lastError);
  const detail =
    lastError instanceof Error ? lastError.message : 'Lỗi kết nối máy chủ giọng nói';
  return NextResponse.json(
    { error: `Lỗi tạo giọng nói tiếng Việt: ${detail}` },
    { status: 502 },
  );
}
