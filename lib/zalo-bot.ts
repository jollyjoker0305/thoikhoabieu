import { formatVnd } from './thu-ho-data';
import { stripBalance } from './thu-ho-webhook';

export const DEFAULT_ZALO_GROUP_ID = 'zgr-38b526009d6c74322d7d';

const ZALO_BOT_API_ORIGIN = 'https://bot-api.zaloplatforms.com';
const REQUEST_TIMEOUT_MS = 6000;
const BATCH_SPACING_MS = 100;
const MAX_NOTE_LENGTH = 500;

export interface ZaloSendResult {
  ok: boolean;
  skipped?: boolean;
  status?: number;
  error?: string;
}

export interface ThuHoPaidStudent {
  name: string;
  amount: number;
  note?: string | null;
}

function readEnvValue(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  if (!raw) return undefined;
  const unquoted =
    raw.length >= 2 &&
    ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))
      ? raw.slice(1, -1).trim()
      : raw;
  return unquoted || undefined;
}

function getZaloBotToken(): string | undefined {
  const value = readEnvValue('ZALO_BOT_TOKEN');
  if (!value) return undefined;
  const stripped = value.replace(/^bot/i, '').trim();
  return stripped || undefined;
}

function getZaloGroupId(): string {
  return readEnvValue('ZALO_GROUP_ID') ?? DEFAULT_ZALO_GROUP_ID;
}

function sanitizeForLog(message: string, token: string): string {
  let clean = message;
  if (token) {
    clean = clean.split(token).join('[REDACTED]');
    const encoded = encodeURIComponent(token);
    if (encoded !== token) {
      clean = clean.split(encoded).join('[REDACTED]');
    }
  }
  return clean.replace(/bot-api\.zaloplatforms\.com\/bot[^\s/]+/gi, 'bot-api.zaloplatforms.com/bot[REDACTED]');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendZaloGroupMessage(text: string): Promise<ZaloSendResult> {
  const token = getZaloBotToken();
  if (!token) {
    console.info('[zalo-bot] skipped: ZALO_BOT_TOKEN not set');
    return { ok: false, skipped: true };
  }

  const groupId = getZaloGroupId();
  const url = `${ZALO_BOT_API_ORIGIN}/bot${token}/sendMessage`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: groupId, text }),
      signal: controller.signal,
      cache: 'no-store',
    });

    let data: unknown = null;
    try {
      const rawBody = await res.text();
      if (rawBody.trim()) {
        data = JSON.parse(rawBody);
      }
    } catch {
      // Non-JSON response body; rely on HTTP status.
    }

    const payload =
      data && typeof data === 'object' && !Array.isArray(data)
        ? (data as Record<string, unknown>)
        : null;
    const apiOk = payload ? payload.ok !== false && payload.error === undefined : true;

    if (!res.ok || !apiOk) {
      const rawError =
        (typeof payload?.description === 'string' && payload.description.trim()) ||
        (typeof payload?.message === 'string' && payload.message.trim()) ||
        (typeof payload?.error === 'string' && payload.error.trim()) ||
        (payload?.error !== undefined ? `API error ${String(payload.error)}` : '') ||
        `HTTP ${res.status}`;
      const safeError = sanitizeForLog(rawError, token).slice(0, 200);
      console.error(`[zalo-bot] sendMessage failed (status=${res.status}): ${safeError}`);
      return { ok: false, status: res.status, error: safeError };
    }

    return { ok: true, status: res.status };
  } catch (error) {
    const isAbort = error instanceof Error && error.name === 'AbortError';
    const rawError = isAbort
      ? `Request timed out after ${REQUEST_TIMEOUT_MS}ms`
      : error instanceof Error
        ? error.message
        : 'Network error';
    const safeError = sanitizeForLog(rawError, token).slice(0, 200);
    console.error(`[zalo-bot] sendMessage error: ${safeError}`);
    return { ok: false, error: safeError };
  } finally {
    clearTimeout(timer);
  }
}

function sanitizeNote(note?: string | null): string {
  if (!note) return '';
  const stripped = stripBalance(note)
    .replace(/^\|+\s*|\s*\|+$/g, '')
    .trim();
  if (!stripped) return '';
  return stripped.slice(0, MAX_NOTE_LENGTH).trim();
}

export function formatThuHoPaidMessage(student: ThuHoPaidStudent): string {
  const base = `Đã ghi nhận thu hộ của ${student.name}: ${formatVnd(student.amount)}đ`;
  const cleanNote = sanitizeNote(student.note);
  const body = cleanNote ? `${base}\nGhi chú: ${cleanNote}` : base;
  return `${body}\nKiểm tra tại https://a01.versehub.io/thu-ho/`;
}

export async function notifyThuHoPaid(students: readonly ThuHoPaidStudent[]): Promise<void> {
  if (students.length === 0) return;

  for (let i = 0; i < students.length; i += 1) {
    const student = students[i];
    if (i > 0) {
      await sleep(BATCH_SPACING_MS);
    }
    const text = formatThuHoPaidMessage(student);
    try {
      const result = await sendZaloGroupMessage(text);
      if (result.skipped) break;
    } catch {
      // sendZaloGroupMessage never throws; guard here so payment saves can never fail.
    }
  }
}
