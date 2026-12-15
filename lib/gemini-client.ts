const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const MODEL_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const DEFAULT_TIMEOUT_MS = 14000;
const DEFAULT_MAX_ATTEMPTS = 5;

const STATIC_GEMMA_FALLBACK_MODELS = [
  'gemma-4-26b-a4b-it',
  'gemma-4-31b-it',
];

const GEMMA_503_BACKOFFS_MS = [400, 800, 1200];
const MAX_GEMMA_503_RETRY_WINDOW_MS = 8000;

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
  preferGemma?: boolean;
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

export function isGemmaModel(modelId: string): boolean {
  return modelId.trim().toLowerCase().startsWith('gemma');
}

export function formatGeminiProviderLabel(model?: string): string {
  const normalized = normalizeGeminiModelName(model);
  if (!normalized) return 'Google Gemini';
  return isGemmaModel(normalized)
    ? `Google Gemma (${normalized})`
    : `Google Gemini (${normalized})`;
}

export function getDefaultGeminiDisplayLabel(preferGemma = false): string {
  const configured = normalizeGeminiModelName(process.env.GEMINI_MODEL);
  if (configured) {
    return configured;
  }
  return preferGemma ? 'Gemma 4 26B / Gemini' : 'Google Gemini';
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

function scoreModelCandidate(modelId: string, preferGemma = false): number {
  const lower = modelId.toLowerCase();

  const ver = parseVersionNumber(lower);
  const verScore = Math.round(ver * 1000);

  if (preferGemma && lower.startsWith('gemma-')) {
    if (lower === 'gemma-4-26b-a4b-it') return 125000;
    if (lower.startsWith('gemma-4-26b')) return 124000;
    if (lower.startsWith('gemma-4-31b')) return 120000;
    if (lower.startsWith('gemma-4-e4b')) return 116000;
    if (lower.startsWith('gemma-4-')) return 114000 + verScore;
    if (lower.startsWith('gemma-3-27b')) return 110000;
    return 105000 + verScore;
  }

  if (lower === 'gemini-flash-lite-latest') return 100000;
  if (lower === 'gemini-flash-latest') return 89000;
  if (lower === 'gemini-pro-latest') return 45000;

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

export function rankGeminiModels(
  models: string[],
  requireAudio = false,
  preferGemma = false,
): string[] {
  const effectivePreferGemma = preferGemma && !requireAudio;
  const unique = new Set<string>();
  for (const raw of models) {
    const normalized = normalizeGeminiModelName(raw);
    if (!normalized) continue;
    if (isExcludedModel(normalized, requireAudio)) continue;
    unique.add(normalized);
  }

  return [...unique].sort((a, b) => {
    const diff =
      scoreModelCandidate(b, effectivePreferGemma) - scoreModelCandidate(a, effectivePreferGemma);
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
    const res = await fetch(`${GEMINI_API_BASE}/models?pageSize=200`, {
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

function sanitizeLogSnippet(raw: string, maxLen = 180): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/\s+/g, ' ')
    .replace(/"/g, "'")
    .trim()
    .slice(0, maxLen);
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

type GeminiApiResponse = {
  candidates?: Array<{
    finishReason?: unknown;
    content?: {
      parts?: Array<{ text?: unknown; thought?: unknown }>;
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: unknown;
    thoughtsTokenCount?: unknown;
    candidatesTokenCount?: unknown;
  };
};

function toTokenCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function extractTextFromResponse(data: GeminiApiResponse): {
  hasCandidate: boolean;
  text: string;
  finishReason: string;
  promptTokens: number;
  thoughtsTokens: number;
  outTokens: number;
} {
  const promptTokens = toTokenCount(data.usageMetadata?.promptTokenCount);
  const thoughtsTokens = toTokenCount(data.usageMetadata?.thoughtsTokenCount);
  const outTokens = toTokenCount(data.usageMetadata?.candidatesTokenCount);

  const firstCandidate = data.candidates?.[0];
  if (!firstCandidate) {
    return {
      hasCandidate: false,
      text: '',
      finishReason: 'NO_CANDIDATE',
      promptTokens,
      thoughtsTokens,
      outTokens,
    };
  }

  const finishReason =
    typeof firstCandidate.finishReason === 'string' && firstCandidate.finishReason.trim()
      ? firstCandidate.finishReason.trim()
      : 'UNKNOWN';

  const parts = firstCandidate.content?.parts ?? [];
  const hasThoughtPart = parts.some((p) => Boolean(p.thought));
  const answerParts = parts.filter((p) => !p.thought && typeof p.text === 'string');

  // If the model emitted thinking parts but ran out of tokens before producing a final answer,
  // do not leak raw thought prose as the response text.
  if (hasThoughtPart && answerParts.length === 0) {
    return {
      hasCandidate: true,
      text: '',
      finishReason,
      promptTokens,
      thoughtsTokens,
      outTokens,
    };
  }

  const usableParts =
    answerParts.length > 0 ? answerParts : parts.filter((p) => typeof p.text === 'string');

  const text = usableParts
    .map((p) => (typeof p.text === 'string' ? p.text : ''))
    .join('')
    .trim();

  return {
    hasCandidate: true,
    text,
    finishReason,
    promptTokens,
    thoughtsTokens,
    outTokens,
  };
}

function prepareBodyForModel(
  model: string,
  body: Record<string, unknown>,
  options: {
    forceStripResponseMimeType?: boolean;
    forceStripThinkingConfig?: boolean;
  } = {},
): {
  payload: Record<string, unknown>;
  hadResponseMimeType: boolean;
  hadThinkingConfig: boolean;
  thinkingLabel: string | null;
} {
  const { forceStripResponseMimeType = false, forceStripThinkingConfig = false } = options;

  if (!isGemmaModel(model)) {
    return {
      payload: body,
      hadResponseMimeType: false,
      hadThinkingConfig: false,
      thinkingLabel: null,
    };
  }

  const isGemma4 = model.toLowerCase().startsWith('gemma-4');
  const rawGenConfig = body.generationConfig;
  const genConfig: Record<string, unknown> =
    rawGenConfig && typeof rawGenConfig === 'object' && !Array.isArray(rawGenConfig)
      ? { ...(rawGenConfig as Record<string, unknown>) }
      : {};

  let modified = false;
  let hadThinkingConfig = false;
  let thinkingLabel: string | null = null;

  if (isGemma4 && !forceStripThinkingConfig) {
    // Gemma 4 models are thinking models by default and can burn thousands of thought tokens (>40s).
    // Google's API accepts thinkingLevel: "MINIMAL" (or "HIGH") on Gemma 4 while rejecting "LOW"
    // and thinkingBudget with HTTP 400. Default to "MINIMAL" for fast, accurate structured outputs.
    const existing = genConfig.thinkingConfig;
    const existingLevel =
      existing && typeof existing === 'object' && !Array.isArray(existing)
        ? (existing as Record<string, unknown>).thinkingLevel
        : undefined;
    const normalizedLevel =
      typeof existingLevel === 'string' &&
      (existingLevel.toUpperCase() === 'MINIMAL' || existingLevel.toUpperCase() === 'HIGH')
        ? existingLevel.toUpperCase()
        : 'MINIMAL';

    genConfig.thinkingConfig = { thinkingLevel: normalizedLevel };
    hadThinkingConfig = true;
    thinkingLabel = normalizedLevel;
    modified = true;
  } else if ('thinkingConfig' in genConfig) {
    // Older Gemma models (e.g. Gemma 3) or fallback retries reject thinkingConfig with HTTP 400.
    delete genConfig.thinkingConfig;
    modified = true;
  }

  // Gemma 4 supports responseMimeType, while Gemma 3 and older Gemma models reject it with HTTP 400.
  const hasResponseMimeType = typeof genConfig.responseMimeType === 'string';
  if (hasResponseMimeType && (forceStripResponseMimeType || !isGemma4)) {
    delete genConfig.responseMimeType;
    modified = true;
  }

  if (!modified) {
    return {
      payload: body,
      hadResponseMimeType: hasResponseMimeType,
      hadThinkingConfig,
      thinkingLabel,
    };
  }

  return {
    payload: {
      ...body,
      generationConfig: genConfig,
    },
    hadResponseMimeType: hasResponseMimeType && !forceStripResponseMimeType && isGemma4,
    hadThinkingConfig,
    thinkingLabel,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function invokeModelOnce(
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
  timeoutMs: number,
  allowEmptyText: boolean,
  retryFlags: {
    forceStripResponseMimeType?: boolean;
    forceStripThinkingConfig?: boolean;
  } = {},
): Promise<
  | { ok: true; text: string; model: string; elapsedMs: number }
  | { ok: false; status: number; message: string; retryable: boolean; elapsedMs: number }
> {
  const { forceStripResponseMimeType = false, forceStripThinkingConfig = false } = retryFlags;
  const { payload, hadResponseMimeType, hadThinkingConfig, thinkingLabel } = prepareBodyForModel(
    model,
    body,
    { forceStripResponseMimeType, forceStripThinkingConfig },
  );

  const thinkingInfo = thinkingLabel ? ` thinkingLevel=${thinkingLabel}` : '';
  console.info(`[gemini-client] try model=${model} timeout=${timeoutMs}ms${thinkingInfo}`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const res = await fetch(
      `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      },
    );

    const elapsedMs = Date.now() - startedAt;

    if (!res.ok) {
      const rawErr = await res.text().catch(() => '');
      const message = extractErrorMessage(rawErr, res.status);
      console.warn(
        `[gemini-client] model=${model} FAILED status=${res.status} in ${elapsedMs}ms reason="${sanitizeLogSnippet(message)}"`,
      );
      if (res.status === 404) {
        markModelDead(model);
      }
      // If a Gemma model rejects thinkingConfig or responseMimeType with HTTP 400, retry safely without it.
      if (res.status === 400 && isGemmaModel(model)) {
        if (hadThinkingConfig && !forceStripThinkingConfig && /thinking/i.test(message)) {
          clearTimeout(timer);
          console.info(`[gemini-client] model=${model} retrying without thinkingConfig`);
          return invokeModelOnce(apiKey, model, body, timeoutMs, allowEmptyText, {
            forceStripResponseMimeType,
            forceStripThinkingConfig: true,
          });
        }
        if (hadResponseMimeType && !forceStripResponseMimeType) {
          clearTimeout(timer);
          console.info(`[gemini-client] model=${model} retrying without responseMimeType`);
          return invokeModelOnce(apiKey, model, body, timeoutMs, allowEmptyText, {
            forceStripResponseMimeType: true,
            forceStripThinkingConfig,
          });
        }
        if (hadThinkingConfig && !forceStripThinkingConfig) {
          clearTimeout(timer);
          console.info(`[gemini-client] model=${model} retrying without thinkingConfig`);
          return invokeModelOnce(apiKey, model, body, timeoutMs, allowEmptyText, {
            forceStripResponseMimeType,
            forceStripThinkingConfig: true,
          });
        }
      }
      // Do not waste attempts retrying authentication / permission errors across models
      const retryable = res.status !== 401 && res.status !== 403;
      return { ok: false, status: res.status, message, retryable, elapsedMs };
    }

    const data = (await res.json()) as GeminiApiResponse;

    const { hasCandidate, text, finishReason, promptTokens, thoughtsTokens, outTokens } =
      extractTextFromResponse(data);
    if (text || (allowEmptyText && hasCandidate)) {
      console.info(
        `[gemini-client] model=${model} OK in ${elapsedMs}ms (prompt=${promptTokens} thoughts=${thoughtsTokens} out=${outTokens})`,
      );
      return { ok: true, text, model, elapsedMs };
    }

    console.warn(
      `[gemini-client] model=${model} EMPTY/UNUSABLE finishReason=${finishReason} thoughtsTokens=${thoughtsTokens} outTokens=${outTokens} in ${elapsedMs}ms`,
    );
    return {
      ok: false,
      status: 502,
      message: `Model ${model} returned an empty response (finishReason=${finishReason}, thoughtsTokens=${thoughtsTokens}, outTokens=${outTokens}).`,
      retryable: true,
      elapsedMs,
    };
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    if (isAbort) {
      console.warn(`[gemini-client] model=${model} TIMEOUT after ${elapsedMs}ms -> falling back`);
    } else {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.warn(
        `[gemini-client] model=${model} FAILED status=502 in ${elapsedMs}ms reason="${sanitizeLogSnippet(errMsg || 'Network error')}"`,
      );
    }
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      message: isAbort
        ? `Request to ${model} timed out after ${timeoutMs}ms.`
        : `Network error calling ${model}.`,
      retryable: true,
      elapsedMs,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls Google Gemini/Gemma generateContent with automatic model normalization,
 * live model discovery (cached 30 min), and fallback across healthy models.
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
  const preferGemma = Boolean(options.preferGemma) && !requireAudio;
  const allowEmptyText = Boolean(options.allowEmptyText);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);

  const configuredModel = normalizeGeminiModelName(
    options.configuredModel ?? process.env.GEMINI_MODEL,
  );

  const triedModels: string[] = [];
  let lastErrorStatus = 502;
  let lastErrorMessage = 'All Gemini model candidates failed.';

  // 1. If a model was explicitly configured, is compatible with audio requirement, and is not known-404, try it first.
  if (
    configuredModel &&
    !isExcludedModel(configuredModel, requireAudio) &&
    !isModelMarkedDead(configuredModel)
  ) {
    console.info(
      `[gemini-client] configuredModel=${configuredModel} (preferGemma=${preferGemma}, requireAudio=${requireAudio})`,
    );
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
  const rankedDiscovered = rankGeminiModels(discoveredRaw, requireAudio, preferGemma);
  const staticPoolSource = preferGemma
    ? [...STATIC_GEMMA_FALLBACK_MODELS, ...STATIC_FALLBACK_MODELS]
    : STATIC_FALLBACK_MODELS;
  const fallbackPool = rankGeminiModels(staticPoolSource, requireAudio, preferGemma);

  const candidates: string[] = [];
  const seen = new Set<string>(triedModels);

  for (const model of [...rankedDiscovered, ...fallbackPool]) {
    if (seen.has(model) || isModelMarkedDead(model)) continue;
    seen.add(model);
    candidates.push(model);
  }

  const candidatePreview =
    candidates.length > 8
      ? `${candidates.slice(0, 8).join(', ')} (+${candidates.length - 8} more)`
      : candidates.join(', ');
  console.info(
    `[gemini-client] candidates (preferGemma=${preferGemma}): ${candidatePreview || '(none)'}`,
  );

  const remainingBudget = Math.max(1, maxAttempts - triedModels.length);
  let attemptsMade = 0;
  let gemmaTimedOut = false;

  for (let idx = 0; idx < candidates.length && attemptsMade < remainingBudget; idx += 1) {
    const model = candidates[idx];
    // If a Gemma model already timed out, skip other Gemma models and fall straight back to fast Gemini Flash models.
    if (gemmaTimedOut && isGemmaModel(model)) {
      console.info(
        `[gemini-client] skipping model=${model} (prior Gemma timed out -> falling back to Gemini Flash)`,
      );
      continue;
    }

    attemptsMade += 1;
    triedModels.push(model);
    let attempt = await invokeModelOnce(apiKey, model, body, timeoutMs, allowEmptyText);

    // Gemma 4 endpoints frequently return brief (<1s) HTTP 503 high-demand spikes before succeeding;
    // do up to 3 quick retries on the primary Gemma candidate while staying inside a tight 8s retry budget.
    if (!attempt.ok && attempt.status === 503 && attemptsMade === 1 && isGemmaModel(model)) {
      let spent503Ms = attempt.elapsedMs;
      for (
        let retryIdx = 0;
        retryIdx < GEMMA_503_BACKOFFS_MS.length && spent503Ms < MAX_GEMMA_503_RETRY_WINDOW_MS;
        retryIdx += 1
      ) {
        const backoffMs = GEMMA_503_BACKOFFS_MS[retryIdx];
        console.info(
          `[gemini-client] model=${model} transient 503 retry ${retryIdx + 1}/${GEMMA_503_BACKOFFS_MS.length} in ${backoffMs}ms`,
        );
        await sleep(backoffMs);
        attempt = await invokeModelOnce(apiKey, model, body, timeoutMs, allowEmptyText);
        if (attempt.ok || attempt.status !== 503) {
          break;
        }
        spent503Ms += backoffMs + attempt.elapsedMs;
      }
    }

    if (attempt.ok) {
      return { text: attempt.text, model: attempt.model };
    }
    if (attempt.status === 504 && isGemmaModel(model)) {
      gemmaTimedOut = true;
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
