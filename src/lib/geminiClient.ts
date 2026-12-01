const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const DEFAULT_MODEL_CASCADE = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
] as const;

interface GeminiCallOptions {
  parts: Array<Record<string, unknown>>;
  temperature?: number;
  models?: readonly string[];
}

export interface GeminiJsonResult {
  ok: true;
  data: Record<string, unknown>;
  modelUsed: string;
}

export interface GeminiJsonError {
  ok: false;
  status: number;
  message: string;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]) as Record<string, unknown>;
    }
    return {};
  }
}

export async function callGeminiJson(
  opts: GeminiCallOptions,
): Promise<GeminiJsonResult | GeminiJsonError> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      message: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ.',
    };
  }

  const models = opts.models || DEFAULT_MODEL_CASCADE;
  const temperature = opts.temperature ?? 0.1;

  let lastStatus = 503;
  let lastRawError = '';

  for (let mIdx = 0; mIdx < models.length; mIdx++) {
    const model = models[mIdx];
    const url = `${GEMINI_BASE}/${model}:generateContent`;

    // Up to 2 attempts per model on transient overload (429 / 503)
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 22_000);

        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ parts: opts.parts }],
            generationConfig: {
              temperature,
              responseMimeType: 'application/json',
            },
          }),
          signal: controller.signal,
        });

        clearTimeout(timeout);

        const payload = (await res.json().catch(() => ({}))) as {
          error?: { message?: string; status?: string };
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };

        if (res.ok) {
          const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
          const parsed = extractJsonObject(text);
          return {
            ok: true,
            data: parsed,
            modelUsed: model,
          };
        }

        lastStatus = res.status;
        lastRawError = payload?.error?.message || `HTTP ${res.status}`;

        // If overloaded or transient error, wait briefly then retry / cascade to next model
        if (isRetryableStatus(res.status)) {
          if (attempt === 0) {
            await sleep(550);
            continue;
          }
          break; // Move to fallback model in cascade
        }

        // Non-retryable 4xx (e.g., invalid image 400 / invalid key 401/403)
        return {
          ok: false,
          status: res.status,
          message: `Lỗi AI (${res.status}): ${lastRawError}`,
        };
      } catch (err) {
        lastStatus = 504;
        lastRawError = err instanceof Error ? err.message : 'Timeout kết nối AI';
        if (attempt === 0) {
          await sleep(500);
          continue;
        }
        break;
      }
    }
  }

  return {
    ok: false,
    status: lastStatus === 429 ? 429 : 503,
    message:
      'Máy chủ AI đang tạm thời quá tải. Vui lòng thử bấm lại sau vài giây nhé!',
  };
}
