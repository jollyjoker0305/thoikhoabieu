import { NextRequest, NextResponse } from 'next/server';
import { callGeminiGenerateContent, isGeminiSuccess } from '@/lib/gemini-client';

export const runtime = 'nodejs';

const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10MB
const MIN_AUDIO_BYTES = 128;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT = 40;

const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT) {
    ipHits.set(ip, hits);
    return true;
  }
  hits.push(now);
  ipHits.set(ip, hits);
  return false;
}

type SttProvider = {
  id: 'groq' | 'gemini';
  label: string;
};

function getConfiguredProviders(): SttProvider[] {
  const providers: SttProvider[] = [];
  if (process.env.GROQ_API_KEY?.trim()) {
    providers.push({ id: 'groq', label: 'Groq Whisper' });
  }
  if (process.env.GEMINI_API_KEY?.trim()) {
    providers.push({ id: 'gemini', label: 'Google Gemini' });
  }
  return providers;
}

function normalizeAudioMime(rawType: string): { mimeType: string; ext: string } | null {
  const base = rawType.split(';')[0]?.trim().toLowerCase() || '';

  if (base === 'audio/webm' || base === 'video/webm') {
    return { mimeType: 'audio/webm', ext: 'webm' };
  }
  if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'audio/x-m4a' || base === 'video/mp4') {
    return { mimeType: 'audio/mp4', ext: 'm4a' };
  }
  if (base === 'audio/ogg' || base === 'application/ogg') {
    return { mimeType: 'audio/ogg', ext: 'ogg' };
  }
  if (base === 'audio/mpeg' || base === 'audio/mp3') {
    return { mimeType: 'audio/mpeg', ext: 'mp3' };
  }
  if (base === 'audio/wav' || base === 'audio/x-wav' || base === 'audio/wave') {
    return { mimeType: 'audio/wav', ext: 'wav' };
  }
  if (!base || base === 'application/octet-stream') {
    return { mimeType: 'audio/webm', ext: 'webm' };
  }
  return null;
}

async function transcribeWithGroq(
  audioBytes: Uint8Array,
  mimeType: string,
  ext: string,
  lang: 'vi' | 'en',
): Promise<string | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  try {
    const formData = new FormData();
    const copy = new Uint8Array(audioBytes.byteLength);
    copy.set(audioBytes);
    const audioBlob = new Blob([copy.buffer], { type: mimeType });
    formData.append('file', audioBlob, `recording.${ext}`);
    formData.append('model', 'whisper-large-v3-turbo');
    formData.append('language', lang);
    formData.append('response_format', 'json');
    formData.append('temperature', '0');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
      signal: controller.signal,
    });

    if (!res.ok) return null;
    const data = (await res.json()) as { text?: unknown };
    if (typeof data.text !== 'string') return null;
    return data.text.trim();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type SttAttemptResult =
  | { ok: true; text: string; model?: string }
  | { ok: false; errorStatus: number; errorMessage: string };

async function transcribeWithGemini(
  audioBytes: Uint8Array,
  mimeType: string,
  lang: 'vi' | 'en',
): Promise<SttAttemptResult> {
  const base64Audio = Buffer.from(audioBytes).toString('base64');
  const instruction =
    lang === 'en'
      ? 'Transcribe the spoken English student answer in this audio accurately with proper punctuation. Return ONLY the plain transcript text without quotes, markdown, or extra commentary. If the audio is silent or unintelligible, return an empty string.'
      : 'Hãy chép lại chính xác câu trả lời bằng tiếng Việt của học sinh trong đoạn ghi âm này, có dấu câu tự nhiên và đúng chính tả. CHỈ trả về duy nhất nội dung văn bản thuần (không dấu ngoặc kép, không markdown, không giải thích thêm). Nếu không nghe thấy lời nói rõ ràng, trả về chuỗi rỗng.';

  const result = await callGeminiGenerateContent(
    {
      contents: [
        {
          parts: [
            { text: instruction },
            {
              inlineData: {
                mimeType,
                data: base64Audio,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 1024,
      },
    },
    {
      requireAudio: true,
      allowEmptyText: true,
      timeoutMs: 20000,
    },
  );

  if (isGeminiSuccess(result)) {
    return {
      ok: true,
      text: result.text.replace(/^["“]+|["”]+$/g, '').trim(),
      model: result.model,
    };
  }

  const tried = result.triedModels?.length ? result.triedModels.join(', ') : 'none';
  console.warn(
    `[stt] Gemini failed (status=${result.errorStatus}, tried=[${tried}]): ${result.errorMessage}`,
  );
  return {
    ok: false,
    errorStatus: result.errorStatus,
    errorMessage: result.errorMessage,
  };
}

export async function GET() {
  const providers = getConfiguredProviders();
  const primary = providers[0] ?? null;
  return NextResponse.json({
    sttEnabled: Boolean(primary),
    provider: primary?.label ?? null,
  });
}

export async function POST(request: NextRequest) {
  const providers = getConfiguredProviders();
  if (providers.length === 0) {
    return NextResponse.json(
      {
        error:
          'Chưa bật chuyển giọng nói trên máy chủ. Hãy thêm GROQ_API_KEY hoặc GEMINI_API_KEY để sử dụng trên mọi thiết bị.',
        needsKey: true,
      },
      { status: 503 },
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: 'Em đã dùng quá giới hạn lượt ghi âm trong 10 phút. Hãy thử lại sau ít phút nhé.' },
      { status: 429 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'Yêu cầu phải gửi ở định dạng multipart/form-data.' },
      { status: 400 },
    );
  }

  const audioField = formData.get('audio');
  if (!audioField || !(audioField instanceof Blob)) {
    return NextResponse.json({ error: 'Thiếu tệp âm thanh (trường audio).' }, { status: 400 });
  }

  if (audioField.size > MAX_AUDIO_BYTES) {
    return NextResponse.json(
      { error: 'Đoạn ghi âm vượt quá giới hạn 10MB. Hãy ghi ngắn hơn nhé.' },
      { status: 413 },
    );
  }

  if (audioField.size < MIN_AUDIO_BYTES) {
    return NextResponse.json(
      { error: 'Đoạn ghi âm quá ngắn. Em hãy nói rõ hơn rồi thử lại nhé.' },
      { status: 400 },
    );
  }

  const normalized = normalizeAudioMime(audioField.type);
  if (!normalized) {
    return NextResponse.json(
      { error: `Định dạng âm thanh không được hỗ trợ (${audioField.type}).` },
      { status: 400 },
    );
  }

  const rawLang = formData.get('lang');
  const lang: 'vi' | 'en' = rawLang === 'en' ? 'en' : 'vi';
  const audioBytes = new Uint8Array(await audioField.arrayBuffer());

  let lastErrorStatus = 502;
  let lastErrorMessage = '';

  for (const provider of providers) {
    if (provider.id === 'groq') {
      const transcript = await transcribeWithGroq(
        audioBytes,
        normalized.mimeType,
        normalized.ext,
        lang,
      );
      if (transcript !== null) {
        return NextResponse.json({
          text: transcript,
          provider: provider.label,
        });
      }
      lastErrorStatus = 502;
      lastErrorMessage = 'Groq Whisper transcription failed.';
    } else if (provider.id === 'gemini') {
      const attempt = await transcribeWithGemini(audioBytes, normalized.mimeType, lang);
      if (attempt.ok) {
        return NextResponse.json({
          text: attempt.text,
          provider: attempt.model ? `${provider.label} (${attempt.model})` : provider.label,
        });
      }
      lastErrorStatus = attempt.errorStatus;
      lastErrorMessage = attempt.errorMessage;
    }
  }

  const responseStatus =
    lastErrorStatus === 429 || lastErrorStatus === 503 || lastErrorStatus === 504
      ? lastErrorStatus
      : 502;
  const userMessage =
    lastErrorStatus === 429
      ? 'Dịch vụ nhận diện giọng nói đang tạm hết lượt miễn phí. Em hãy thử lại sau ít phút nhé.'
      : lastErrorStatus === 401 || lastErrorStatus === 403
        ? 'Khóa API nhận diện giọng nói chưa hợp lệ hoặc chưa được cấp quyền.'
        : 'Không thể nhận diện giọng nói lúc này. Em hãy thử lại nhé.';

  return NextResponse.json(
    {
      error: userMessage,
      upstreamStatus: lastErrorStatus,
      ...(lastErrorMessage ? { detail: lastErrorMessage } : {}),
    },
    { status: responseStatus },
  );
}
