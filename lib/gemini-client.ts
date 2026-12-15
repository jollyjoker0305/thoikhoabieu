const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const MODEL_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const DEFAULT_TIMEOUT_MS = 14000;
const DEFAULT_MAX_ATTEMPTS = 5;

const STATIC_FALLBACK_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
  'gemini-3.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
];

const EXCLUDED_MODEL_SUBSTRINGS = [
  'embedding',
  'imagen',
  'veo',
  'tts',
  'aqa',
  'bisheng',
  'robotics',
  'computer-use',
  'deep-research',
  'thinking-exp',
  'image',
  'lyria',
  'nano-banana',
  'customtools',
  'antigravity',
  'transcribe',
];

type DiscoveryCache = {
  keyTag: string;
  expiresAt: number;
  models: string[];
};

let discoveryCache: DiscoveryCache | null = null;
const deadModelsUntil = new Map<string, number>();

export type GeminiCallOptions = {
  apiKey?: string;
  configuredModel?: string;
  requireAudio?: boolean;
  allowEmptyText?: boolean;
  timeoutMs?: number;
  maxAttempts?: number;
};

export type GeminiGenerateSuccess = {
  text: string;
  model: string;
};

export type GeminiGenerateFailure = {
  errorStatus: number;
  errorMessage: string;
  triedModels?: string[];
};

export type GeminiGenerateResult = GeminiGenerateSuccess | GeminiGenerateFailure;

export function isGeminiSuccess(result: GeminiGenerateResult): result is GeminiGenerateSuccess {
  return 'text' in result;
}

/**
 * Normalizes a configured model string:
 * - trims whitespace
 * - strips leading "models/" prefix (case-insensitive)
 * - strips trailing ":generateContent" if accidentally included
 */
export function normalizeGeminiModelName(raw: string | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  if (!cleaned) return null;
  cleaned = cleaned.replace(/^models\//i, '');
  cleaned = cleaned.replace(/:generateContent$/i, '');
  cleaned = cleaned.trim();
  if (!cleaned || /[\s/\\?#]/.test(cleaned)) return null;
  return cleaned;
}

function hashKeyTag(apiKey: string): string {
  // Non-reversible FNV-1a 32-bit hash just to detect key changes without storing the key in cache
  let hash = 0x811c9dc5;
  for (let i = 0; i < apiKey.length; i += 1) {
    hash ^= apiKey.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

function parseVersionNumber(modelId: string): number {
  const geminiMatch = modelId.match(/^gemini-(\d+(?:\.\d+)?)/i);
  if (geminiMatch) {
    const parsed = Number.parseFloat(geminiMatch[1]);
    if (Number.isFinite(parsed)) return parsed;
  }
  const gemmaMatch = modelId.match(/^gemma-(\d+(?:\.\d+)?)/i);
  if (gemmaMatch) {
    const parsed = Number.parseFloat(gemmaMatch[1]);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function isExcludedModel(modelId: string, requireAudio: boolean): boolean {
  const lower = modelId.toLowerCase();
  if (EXCLUDED_MODEL_SUBSTRINGS.some((token) => lower.includes(token))) {
    return true;
  }
  if (requireAudio && lower.startsWith('gemma')) {
    return true;
  }
  return false;
}

function scoreModelCandidate(modelId: string): number {
  const lower = modelId.toLowerCase();

  if (lower === 'gemini-flash-lite-latest') return 100000;
  if (lower === 'gemini-flash-latest') return 89000;
  if (lower === 'gemini-pro-latest') return 45000;

  const ver = parseVersionNumber(lower);
  const verScore = Math.round(ver * 1000);
  const isPreview = lower.includes('preview') || lower.includes('-exp');
  const isLite = lower.includes('flash-lite');
  const isFlash = lower.includes('flash');
  const isOmni = lower.includes('omni');

  if (lower.startsWith('gemini-') && isFlash && !isOmni) {
    if (isLite && !isPreview && ver >= 3) return 90000 + verScore;
    if (!isPreview && ver >= 3) return 80000 + verScore;
    if (isPreview) return 70000 + verScore + (isLite ? 50 : 0);
    return 60000 + verScore + (isLite ? 50 : 0);
  }

  if (lower.startsWith('gemini-') && lower.includes('-pro')) {
    return (isPreview ? 35000 : 40000) + verScore;
  }

  if (lower.startsWith('gemma-')) {
    return 30000 + verScore;
  }

  if (lower.startsWith('gemini-')) {
    return 20000 + verScore;
  }

  return 10000 + verScore;
}

export function rankGeminiModels(models: string[], requireAudio = false): string[] {
  const unique = new Set<string>();
  for (const raw of models) {
    const normalized = normalizeGeminiModelName(raw);
    if (!normalized) continue;
    if (isExcludedModel(normalized, requireAudio)) continue;
    unique.add(normalized);
  }

  return [...unique].sort((a, b) => {
    const diff = scoreModelCandidate(b) - scoreModelCandidate(a);
    if (diff !== 0) return diff;
    return b.localeCompare(a);
  });
}

async function discoverGeminiModels(apiKey: string, timeoutMs = 8000): Promise<string[]> {
  const now = Date.now();
  const keyTag = hashKeyTag(apiKey);

  if (discoveryCache && discoveryCache.keyTag === keyTag && discoveryCache.expiresAt > now) {
    return discoveryCache.models;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${GEMINI_API_BASE}/models?pageSize=100`, {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return [];
    }

    const data = (await res.json()) as {
      models?: Array<{
        name?: unknown;
        supportedGenerationMethods?: unknown;
      }>;
    };

    const discovered: string[] = [];
    for (const entry of data.models ?? []) {
      if (typeof entry.name !== 'string') continue;
      const methods = Array.isArray(entry.supportedGenerationMethods)
        ? entry.supportedGenerationMethods
        : [];
      if (!methods.includes('generateContent')) continue;
      const normalized = normalizeGeminiModelName(entry.name);
      if (normalized) {
        discovered.push(normalized);
      }
    }

    if (discovered.length > 0) {
      discoveryCache = {
        keyTag,
        expiresAt: now + MODEL_CACHE_TTL_MS,
        models: discovered,
      };
    }

    return discovered;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function isModelMarkedDead(model: string): boolean {
  const until = deadModelsUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    deadModelsUntil.delete(model);
    return false;
  }
  return true;
}

function markModelDead(model: string): void {
  deadModelsUntil.set(model, Date.now() + MODEL_CACHE_TTL_MS);
}

function extractErrorMessage(rawText: string, status: number): string {
  try {
    const parsed = JSON.parse(rawText) as { error?: { message?: unknown } };
    if (typeof parsed.error?.message === 'string' && parsed.error.message.trim()) {
      return parsed.error.message.trim().slice(0, 280);
    }
  } catch {
    // Non-JSON error body
  }
  const compact = rawText.replace(/\s+/g, ' ').trim();
  return compact ? compact.slice(0, 280) : `HTTP ${status}`;
}

function extractTextFromResponse(data: {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: unknown; thought?: unknown }>;
    };
  }>;
}): { hasCandidate: boolean; text: string } {
  const firstCandidate = data.candidates?.[0];
  if (!firstCandidate) {
    return { hasCandidate: false, text: '' };
  }

  const parts = firstCandidate.content?.parts ?? [];
  const answerParts = parts.filter((p) => !p.thought && typeof p.text === 'string');
  const usableParts =
    answerParts.length > 0 ? answerParts : parts.filter((p) => typeof p.text === 'string');

  const text = usableParts
    .map((p) => (typeof p.text === 'string' ? p.text : ''))
    .join('')
    .trim();

  return { hasCandidate: true, text };
}

async function invokeModelOnce(
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
  timeoutMs: number,
  allowEmptyText: boolean,
): Promise<
  | { ok: true; text: string; model: string }
  | { ok: false; status: number; message: string; retryable: boolean }
> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(
      `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      },
    );

    if (!res.ok) {
      const rawErr = await res.text().catch(() => '');
      const message = extractErrorMessage(rawErr, res.status);
      if (res.status === 404) {
        markModelDead(model);
      }
      // Do not waste attempts retrying authentication / permission errors across models
      const retryable = res.status !== 401 && res.status !== 403;
      return { ok: false, status: res.status, message, retryable };
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: unknown; thought?: unknown }>;
        };
      }>;
    };

    const { hasCandidate, text } = extractTextFromResponse(data);
    if (text || (allowEmptyText && hasCandidate)) {
      return { ok: true, text, model };
    }

    return {
      ok: false,
      status: 502,
      message: `Model ${model} returned an empty response.`,
      retryable: true,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      message: isAbort
        ? `Request to ${model} timed out after ${timeoutMs}ms.`
        : `Network error calling ${model}.`,
      retryable: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls Google Gemini generateContent with automatic model normalization,
 * live model discovery (cached 30 min), and fallback across healthy Flash models.
 */
export async function callGeminiGenerateContent(
  body: Record<string, unknown>,
  options: GeminiCallOptions = {},
): Promise<GeminiGenerateResult> {
  const apiKey = (options.apiKey ?? process.env.GEMINI_API_KEY)?.trim();
  if (!apiKey) {
    return {
      errorStatus: 503,
      errorMessage: 'GEMINI_API_KEY is not configured.',
    };
  }

  const requireAudio = Boolean(options.requireAudio);
  const allowEmptyText = Boolean(options.allowEmptyText);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);

  const configuredModel = normalizeGeminiModelName(
    options.configuredModel ?? process.env.GEMINI_MODEL,
  );

  const triedModels: string[] = [];
  let lastErrorStatus = 502;
  let lastErrorMessage = 'All Gemini model candidates failed.';

  // 1. If a model was explicitly configured and is not known-404, try it first.
  if (configuredModel && !isModelMarkedDead(configuredModel)) {
    triedModels.push(configuredModel);
    const attempt = await invokeModelOnce(
      apiKey,
      configuredModel,
      body,
      timeoutMs,
      allowEmptyText,
    );
    if (attempt.ok) {
      return { text: attempt.text, model: attempt.model };
    }
    lastErrorStatus = attempt.status;
    lastErrorMessage = attempt.message;
    if (!attempt.retryable) {
      return {
        errorStatus: lastErrorStatus,
        errorMessage: lastErrorMessage,
        triedModels,
      };
    }
  }

  // 2. Dynamically discover live models (cached 30 min) and merge with static fallbacks.
  const discoveredRaw = await discoverGeminiModels(apiKey, Math.min(timeoutMs, 8000));
  const rankedDiscovered = rankGeminiModels(discoveredRaw, requireAudio);
  const fallbackPool = rankGeminiModels(STATIC_FALLBACK_MODELS, requireAudio);

  const candidates: string[] = [];
  const seen = new Set<string>(triedModels);

  for (const model of [...rankedDiscovered, ...fallbackPool]) {
    if (seen.has(model) || isModelMarkedDead(model)) continue;
    seen.add(model);
    candidates.push(model);
  }

  const remainingBudget = Math.max(1, maxAttempts - triedModels.length);
  for (const model of candidates.slice(0, remainingBudget)) {
    triedModels.push(model);
    const attempt = await invokeModelOnce(apiKey, model, body, timeoutMs, allowEmptyText);
    if (attempt.ok) {
      return { text: attempt.text, model: attempt.model };
    }
    lastErrorStatus = attempt.status;
    lastErrorMessage = attempt.message;
    if (!attempt.retryable) {
      break;
    }
  }

  return {
    errorStatus: lastErrorStatus,
    errorMessage: lastErrorMessage,
    triedModels,
  };
}
