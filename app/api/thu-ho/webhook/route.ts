import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { formatVnd, type ThuHoWebhookLog } from '@/lib/thu-ho-data';
import {
  MAX_PROCESSED_TX_IDS,
  MAX_WEBHOOK_LOGS,
  updateThuHoStateIfChanged,
} from '@/lib/thu-ho-store';
import {
  VALID_FEE_AMOUNTS,
  matchStudentFromNote,
  parseMbNotification,
  stripBalance,
  verifyWebhookSecret,
} from '@/lib/thu-ho-webhook';
import { notifyThuHoPaid } from '@/lib/zalo-bot';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
};

const MAX_BODY_LENGTH = 50_000;

interface IncomingNotification {
  title: string;
  text: string;
}

function firstString(obj: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val;
    }
  }
  return '';
}

function firstParam(params: URLSearchParams, keys: readonly string[]): string {
  for (const key of keys) {
    const val = params.get(key);
    if (val && val.trim()) {
      return val;
    }
  }
  return '';
}

const TEXT_KEYS = ['text', 'notification', 'message', 'body', 'bigText', 'content'] as const;
const TITLE_KEYS = ['title', 'subject', 'header'] as const;

function extractIncoming(raw: string, contentType: string): IncomingNotification {
  const ct = contentType.toLowerCase();
  const trimmed = raw.trim();
  if (!trimmed) return { title: '', text: '' };

  if (ct.includes('application/json') || trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        return {
          title: firstString(obj, TITLE_KEYS),
          text: firstString(obj, TEXT_KEYS),
        };
      }
      if (typeof parsed === 'string') {
        return { title: '', text: parsed };
      }
    } catch {
      // Fall through to form/plain parsing if malformed JSON
    }
  }

  if (ct.includes('application/x-www-form-urlencoded')) {
    const params = new URLSearchParams(raw);
    const text = firstParam(params, TEXT_KEYS);
    const title = firstParam(params, TITLE_KEYS);
    if (text || title) return { title, text };
  }

  return { title: '', text: raw };
}

type WebhookOutcome =
  | { ok: true; status: 'duplicate'; txId: string }
  | {
      ok: true;
      status: 'matched';
      txId: string;
      logId: string;
      studentId: string;
      studentName: string;
      tier: 1 | 2 | 3;
      amount: number;
      paidAt: string;
    }
  | {
      ok: true;
      status: 'already_paid';
      txId: string;
      logId: string;
      studentId: string;
      studentName: string;
      tier: 1 | 2 | 3;
      amount: number;
    }
  | {
      ok: true;
      status: 'pending_review';
      txId: string;
      logId: string;
      amount: number;
      reason: string;
      studentId?: string;
      studentName?: string;
      candidateIds?: string[];
    };

export async function POST(request: Request) {
  const url = new URL(request.url);
  const providedSecret =
    request.headers.get('x-webhook-secret') ||
    url.searchParams.get('secret') ||
    url.searchParams.get('key');

  if (!verifyWebhookSecret(providedSecret)) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized' },
      { status: 401, headers: NO_CACHE_HEADERS },
    );
  }

  let raw = '';
  try {
    raw = await request.text();
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Không đọc được nội dung yêu cầu.' },
      { status: 400, headers: NO_CACHE_HEADERS },
    );
  }

  if (raw.length > MAX_BODY_LENGTH) {
    return NextResponse.json(
      { ok: false, error: 'Dữ liệu quá lớn.' },
      { status: 413, headers: NO_CACHE_HEADERS },
    );
  }

  const contentType = request.headers.get('content-type') ?? '';
  const incoming = extractIncoming(raw, contentType);
  // Immediately strip any SD: balance from candidate text before further processing
  const primaryText = stripBalance(incoming.text);
  const fallbackTitle = stripBalance(incoming.title);

  const nowIso = new Date().toISOString();
  let parsed = parseMbNotification(primaryText, nowIso);
  if (!parsed.ok && fallbackTitle && /\bGD\s*:/i.test(fallbackTitle)) {
    parsed = parseMbNotification(fallbackTitle, nowIso);
  }
  if (!parsed.ok && primaryText && fallbackTitle) {
    const combined = parseMbNotification(`${fallbackTitle} ${primaryText}`, nowIso);
    if (combined.ok) parsed = combined;
  }

  if (!parsed.ok) {
    return NextResponse.json(
      { ok: true, status: 'ignored', reason: parsed.reason },
      { headers: NO_CACHE_HEADERS },
    );
  }

  const tx = parsed.data;
  const match = matchStudentFromNote(tx.cleanNote, tx.amount, tx.hasContext);

  // Ignore unrelated transfers (no match, no fee context, non-standard amount) without writing storage
  if (match.kind === 'none' && !tx.hasContext && !VALID_FEE_AMOUNTS.has(tx.amount)) {
    return NextResponse.json(
      { ok: true, status: 'ignored', reason: 'Giao dịch không liên quan thu hộ' },
      { headers: NO_CACHE_HEADERS },
    );
  }

  try {
    const { doc, result } = await updateThuHoStateIfChanged<WebhookOutcome>((current) => {
      const processed = current.processedTxIds ?? [];
      if (processed.includes(tx.txId)) {
        return { doc: null, result: { ok: true, status: 'duplicate', txId: tx.txId } };
      }

      const logId = randomUUID().slice(0, 12);
      const baseLog = {
        id: logId,
        txId: tx.txId,
        receivedAt: nowIso,
        txAt: tx.txAt,
        txTimeRaw: tx.txTimeRaw,
        account: tx.account,
        amount: tx.amount,
        sender: tx.sender,
        rawNote: tx.rawNote,
        displayNote: tx.displayNote,
        cleanNote: tx.cleanNote,
      };

      let logEntry: ThuHoWebhookLog;
      let outcome: WebhookOutcome;

      if (match.kind === 'unique' && tx.amount === match.student.amount) {
        const student = match.student;
        const existing = current.payments[student.id];
        if (existing?.paid) {
          logEntry = {
            ...baseLog,
            status: 'already_paid',
            tier: match.tier,
            studentId: student.id,
            studentName: student.name,
            reason: 'Học sinh đã được đánh dấu đã đóng trước đó',
          };
          outcome = {
            ok: true,
            status: 'already_paid',
            txId: tx.txId,
            logId,
            studentId: student.id,
            studentName: student.name,
            tier: match.tier,
            amount: tx.amount,
          };
        } else {
          const prevNote = existing?.note?.trim() ?? '';
          const autoNote = prevNote
            ? `${prevNote} | Auto MB`.slice(0, 200)
            : `Auto MB +${formatVnd(tx.amount)}đ`.slice(0, 200);
          current.payments[student.id] = {
            paid: true,
            paidAt: tx.txAt,
            note: autoNote,
          };
          logEntry = {
            ...baseLog,
            status: 'matched',
            tier: match.tier,
            studentId: student.id,
            studentName: student.name,
          };
          outcome = {
            ok: true,
            status: 'matched',
            txId: tx.txId,
            logId,
            studentId: student.id,
            studentName: student.name,
            tier: match.tier,
            amount: tx.amount,
            paidAt: tx.txAt,
          };
        }
      } else if (match.kind === 'unique') {
        const student = match.student;
        const reason = `Thiếu/dư tiền: nhận ${formatVnd(tx.amount)}đ, cần ${formatVnd(student.amount)}đ`;
        logEntry = {
          ...baseLog,
          status: 'pending_review',
          tier: match.tier,
          studentId: student.id,
          studentName: student.name,
          reason,
        };
        outcome = {
          ok: true,
          status: 'pending_review',
          txId: tx.txId,
          logId,
          amount: tx.amount,
          reason,
          studentId: student.id,
          studentName: student.name,
        };
      } else if (match.kind === 'ambiguous') {
        const candidateIds = match.students.map((s) => s.id);
        const reason = `Trùng tên nhiều học sinh: ${match.students.map((s) => s.name).join(', ')}`;
        logEntry = {
          ...baseLog,
          status: 'pending_review',
          tier: match.tier,
          candidateIds,
          reason,
        };
        outcome = {
          ok: true,
          status: 'pending_review',
          txId: tx.txId,
          logId,
          amount: tx.amount,
          reason,
          candidateIds,
        };
      } else {
        const reason = 'Chưa khớp tên học sinh';
        logEntry = {
          ...baseLog,
          status: 'pending_review',
          reason,
        };
        outcome = {
          ok: true,
          status: 'pending_review',
          txId: tx.txId,
          logId,
          amount: tx.amount,
          reason,
        };
      }

      current.webhookLogs = [logEntry, ...(current.webhookLogs ?? [])].slice(0, MAX_WEBHOOK_LOGS);
      current.processedTxIds = [tx.txId, ...processed].slice(0, MAX_PROCESSED_TX_IDS);
      current.updatedAt = nowIso;

      return { doc: current, result: outcome };
    });

    if (result.status === 'matched') {
      const savedNote = doc.payments[result.studentId]?.note;
      await notifyThuHoPaid([{ name: result.studentName, amount: result.amount, note: savedNote }]);
    }

    return NextResponse.json(result, { headers: NO_CACHE_HEADERS });
  } catch (error) {
    // Never log request body or balance
    const message = error instanceof Error ? stripBalance(error.message) : 'Không lưu được dữ liệu.';
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500, headers: NO_CACHE_HEADERS },
    );
  }
}
