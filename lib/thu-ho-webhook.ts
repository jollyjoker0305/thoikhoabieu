import { createHash, timingSafeEqual } from 'crypto';
import {
  THU_HO_STUDENTS,
  type ThuHoStudentDef,
} from './thu-ho-data';
import { THU_HO_BANK, stripVietnameseDiacritics } from './vietqr';

export const DEFAULT_WEBHOOK_SECRET = 'andnothoo';
export const VALID_FEE_AMOUNTS: ReadonlySet<number> = new Set([120_000, 240_000, 360_000, 480_000]);

const CONTEXT_RE =
  /\b(6a01|toanta|toan\s*ta|toan|tieng\s*anh|ta|hoc|hp|nop|dong\s*tien|ck|lop|con|thang)\b/i;

const MASKED_ACCOUNT_RE = /^09[0-9xX*]+542$/;

export function getWebhookSecret(): string {
  const configured = process.env.THU_HO_WEBHOOK_SECRET?.trim();
  return configured || DEFAULT_WEBHOOK_SECRET;
}

export function verifyWebhookSecret(provided: string | null | undefined): boolean {
  if (!provided || typeof provided !== 'string') return false;
  const expected = getWebhookSecret();
  const left = Buffer.from(provided.slice(0, 256), 'utf8');
  const right = Buffer.from(expected, 'utf8');
  if (left.length !== right.length) {
    timingSafeEqual(right, right);
    return false;
  }
  return timingSafeEqual(left, right);
}

/**
 * Collapses whitespace/newlines and strips MB Bank's `SD: ...` balance field
 * so account balances are never stored, returned, or logged.
 */
export function stripBalance(text: string): string {
  if (!text) return '';
  return text
    .replace(/\s+/g, ' ')
    .replace(/\|?\s*SD\s*:\s*[^|]*/gi, '')
    .replace(/\|{2,}/g, '|')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeMatchText(input: string): string {
  return stripVietnameseDiacritics(input)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasPhrase(haystack: string, phrase: string): boolean {
  if (!haystack || !phrase) return false;
  return ` ${haystack} `.includes(` ${phrase} `);
}

interface IndexedStudent {
  student: ThuHoStudentDef;
  full: string;
  suffix3: string | null;
  suffix2: string | null;
}

const INDEXED_STUDENTS: readonly IndexedStudent[] = THU_HO_STUDENTS.map((student) => {
  const full = normalizeMatchText(student.name);
  const words = full.split(' ').filter(Boolean);
  return {
    student,
    full,
    suffix3: words.length >= 4 ? words.slice(-3).join(' ') : null,
    suffix2: words.length >= 3 ? words.slice(-2).join(' ') : null,
  };
});

const SUFFIX3_COUNTS = new Map<string, number>();
const SUFFIX2_COUNTS = new Map<string, number>();

for (const entry of INDEXED_STUDENTS) {
  if (entry.suffix3) {
    SUFFIX3_COUNTS.set(entry.suffix3, (SUFFIX3_COUNTS.get(entry.suffix3) ?? 0) + 1);
  }
  if (entry.suffix2) {
    SUFFIX2_COUNTS.set(entry.suffix2, (SUFFIX2_COUNTS.get(entry.suffix2) ?? 0) + 1);
  }
}

export function isAcceptedAccount(account: string): boolean {
  const clean = account.trim();
  if (!clean) return false;
  return clean === THU_HO_BANK.account || MASKED_ACCOUNT_RE.test(clean);
}

export function parseMbTxTime(
  ddStr: string,
  moStr: string,
  yyStr: string,
  hhStr: string,
  miStr: string,
): { txAt: string; txTimeRaw: string } | null {
  const dd = Number.parseInt(ddStr, 10);
  const mo = Number.parseInt(moStr, 10);
  const hh = Number.parseInt(hhStr, 10);
  const mi = Number.parseInt(miStr, 10);
  if (mo < 1 || mo > 12 || dd < 1 || dd > 31 || hh > 23 || mi > 59) return null;

  const yyyy = yyStr.length === 2 ? `20${yyStr}` : yyStr;
  const isoInput = `${yyyy}-${moStr.padStart(2, '0')}-${ddStr.padStart(2, '0')}T${hhStr.padStart(2, '0')}:${miStr.padStart(2, '0')}:00+07:00`;
  const parsed = new Date(isoInput);
  if (Number.isNaN(parsed.getTime())) return null;

  return {
    txAt: parsed.toISOString(),
    txTimeRaw: `${ddStr}/${moStr}/${yyStr} ${hhStr}:${miStr}`,
  };
}

export function cleanTransferNote(rawNote: string): { displayNote: string; cleanNote: string } {
  let trimmed = stripBalance(rawNote);
  // 1. Strip leading MBVCB.<digits>.<digits>. and leading QR
  trimmed = trimmed.replace(/^MBVCB\.[\d.]+\s*/i, '');
  trimmed = trimmed.replace(/^QR\s+/i, '');
  // 2. Cut off VCB's appended sender/recipient clause: ".CT tu ..." or " CT tu ..."
  trimmed = trimmed.replace(/(?:\.|\s+)CT\s+tu\b.*$/i, '');
  // 3. Cut off bank reference codes
  trimmed = trimmed.replace(/-\s*Ma\s+GD\b.*$/i, '');
  trimmed = trimmed.replace(/\bMa\s+GD\b.*$/i, '');
  trimmed = trimmed.replace(/\bFT\d{8,}\b.*$/i, '');
  // Also trim trailing dots/dashes/spaces left after cutoffs
  const displayNote = trimmed.replace(/[\s.-]+$/, '').trim().slice(0, 200);
  const cleanNote = normalizeMatchText(displayNote);
  return { displayNote, cleanNote };
}

export function computeTxId(
  account: string,
  amount: number,
  txTimeRaw: string,
  cleanNote: string,
): string {
  const payload = `${account.toLowerCase()}|${amount}|${txTimeRaw}|${cleanNote}`;
  return createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 24);
}

export interface ParsedMbNotification {
  account: string;
  amount: number;
  txAt: string;
  txTimeRaw: string;
  sender: string;
  rawNote: string;
  displayNote: string;
  cleanNote: string;
  hasContext: boolean;
  txId: string;
}

export type ParseMbResult =
  | { ok: true; data: ParsedMbNotification }
  | { ok: false; ignored: true; reason: string };

export function parseMbNotification(rawText: string, nowIso = new Date().toISOString()): ParseMbResult {
  const sanitized = stripBalance(rawText);
  if (!sanitized) {
    return { ok: false, ignored: true, reason: 'Nội dung trống' };
  }

  const tkMatch = sanitized.match(/\bTK\s*:?\s*([0-9xX*]{6,20})(?![0-9xX*])/i);
  const account = tkMatch ? tkMatch[1].trim() : '';
  if (account && !isAcceptedAccount(account)) {
    return { ok: false, ignored: true, reason: 'Khác số tài khoản nhận' };
  }

  const gdSignMatch = sanitized.match(/\bGD\s*:\s*([+-])\s*([\d.,]+)\s*VND/i);
  if (!gdSignMatch) {
    return { ok: false, ignored: true, reason: 'Không phải thông báo biến động số dư MB Bank' };
  }
  if (gdSignMatch[1] !== '+') {
    return { ok: false, ignored: true, reason: 'Không phải giao dịch tiền vào' };
  }
  if (!account) {
    return { ok: false, ignored: true, reason: 'Thiếu số tài khoản MB Bank' };
  }

  const amount = Number.parseInt(gdSignMatch[2].replace(/[.,]/g, ''), 10);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, ignored: true, reason: 'Số tiền không hợp lệ' };
  }

  const timeAfterGd = sanitized.match(
    /\bGD\s*:\s*\+\s*[\d.,]+\s*VND\s+(\d{2})\/(\d{2})\/(\d{2,4})\s+(\d{2}):(\d{2})/i,
  );
  const timeMatch =
    timeAfterGd ?? sanitized.match(/\b(\d{2})\/(\d{2})\/(\d{2,4})\s+(\d{2}):(\d{2})\b/);
  const parsedTime = timeMatch
    ? parseMbTxTime(timeMatch[1], timeMatch[2], timeMatch[3], timeMatch[4], timeMatch[5])
    : null;
  const txAt = parsedTime?.txAt ?? nowIso;
  const txTimeRaw = parsedTime?.txTimeRaw ?? '';

  const senderMatch = sanitized.match(/(?:\||^)\s*TU\s*:\s*([^|]*)/i);
  const sender = senderMatch ? stripBalance(senderMatch[1]).slice(0, 160) : '';

  const noteMatch = sanitized.match(/(?:\||^)\s*ND\s*:\s*(.*)$/i);
  const rawNote = noteMatch ? stripBalance(noteMatch[1]).slice(0, 300) : '';
  const { displayNote, cleanNote } = cleanTransferNote(rawNote);
  const hasContext = CONTEXT_RE.test(cleanNote);
  const txId = computeTxId(account, amount, txTimeRaw, cleanNote);

  return {
    ok: true,
    data: {
      account,
      amount,
      txAt,
      txTimeRaw,
      sender,
      rawNote,
      displayNote,
      cleanNote,
      hasContext,
      txId,
    },
  };
}

export type StudentMatchResult =
  | { kind: 'unique'; student: ThuHoStudentDef; tier: 1 | 2 | 3 }
  | { kind: 'ambiguous'; students: ThuHoStudentDef[]; tier: 1 | 2 | 3 }
  | { kind: 'none' };

export function matchStudentFromNote(
  cleanNote: string,
  amount: number,
  hasContext: boolean,
): StudentMatchResult {
  if (!cleanNote) return { kind: 'none' };

  // Tier 1: Full normalized name (eligible even if hasContext is false)
  const tier1 = INDEXED_STUDENTS.filter((entry) => hasPhrase(cleanNote, entry.full)).map(
    (entry) => entry.student,
  );
  if (tier1.length === 1) return { kind: 'unique', student: tier1[0], tier: 1 };
  if (tier1.length > 1) return { kind: 'ambiguous', students: tier1, tier: 1 };

  // Tier 2: Unique last-3-word suffix across all 46 students + (hasContext OR exact amount)
  const tier2 = INDEXED_STUDENTS.filter(
    (entry) =>
      entry.suffix3 !== null &&
      SUFFIX3_COUNTS.get(entry.suffix3) === 1 &&
      hasPhrase(cleanNote, entry.suffix3) &&
      (hasContext || amount === entry.student.amount),
  ).map((entry) => entry.student);
  if (tier2.length === 1) return { kind: 'unique', student: tier2[0], tier: 2 };
  if (tier2.length > 1) return { kind: 'ambiguous', students: tier2, tier: 2 };

  // Tier 3: Unique last-2-word suffix (Tên đệm + Tên) across all 46 students + hasContext
  if (hasContext) {
    const tier3 = INDEXED_STUDENTS.filter(
      (entry) =>
        entry.suffix2 !== null &&
        SUFFIX2_COUNTS.get(entry.suffix2) === 1 &&
        hasPhrase(cleanNote, entry.suffix2),
    ).map((entry) => entry.student);
    if (tier3.length === 1) return { kind: 'unique', student: tier3[0], tier: 3 };
    if (tier3.length > 1) return { kind: 'ambiguous', students: tier3, tier: 3 };
  }

  return { kind: 'none' };
}
