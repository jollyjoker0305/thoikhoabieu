import { randomUUID } from 'crypto';
import { promises as fs, renameSync } from 'fs';
import path from 'path';
import {
  THU_HO_STUDENT_MAP,
  defaultThuHoDoc,
  type ThuHoDoc,
  type ThuHoPaymentRecord,
  type ThuHoWebhookLog,
  type ThuHoWebhookLogStatus,
} from './thu-ho-data';
import { stripBalance } from './thu-ho-webhook';

export const MAX_WEBHOOK_LOGS = 60;
export const MAX_PROCESSED_TX_IDS = 300;

const VALID_LOG_STATUSES: ReadonlySet<string> = new Set<ThuHoWebhookLogStatus>([
  'matched',
  'pending_review',
  'already_paid',
  'resolved',
  'dismissed',
]);

const FILE = path.join(process.cwd(), 'data', 'thu-ho.json');
export const BLOB_PREFIX = 'thu-ho/state-';
export const LEGACY_BLOB_PATH = 'thu-ho.json';
const KEEP_BLOB_VERSIONS = 5;

type BlobAccess = 'public' | 'private';
type BlobAuthAttempt = { token?: string };

interface ListedBlob {
  pathname: string;
  url: string;
  uploadedAt?: Date | string;
}

let latestMemoryState: ThuHoDoc | null = null;
let lastWrittenMs = 0;
let writeQueue: Promise<void> = Promise.resolve();

function envValue(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  if (!raw) return undefined;
  const unquoted =
    (raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))
      ? raw.slice(1, -1).trim()
      : raw;
  return unquoted || undefined;
}

function blobToken(): string | undefined {
  return envValue('BLOB_READ_WRITE_TOKEN');
}

function sanitizeBlobEnv() {
  for (const name of ['BLOB_READ_WRITE_TOKEN', 'BLOB_STORE_ID', 'BLOB_ACCESS']) {
    const clean = envValue(name);
    if (clean) process.env[name] = clean;
  }
}

function blobAccess(): BlobAccess {
  return envValue('BLOB_ACCESS') === 'private' ? 'private' : 'public';
}

function blobConfigured(): boolean {
  sanitizeBlobEnv();
  return Boolean(blobToken() || envValue('BLOB_STORE_ID'));
}

function blobAuthAttempts(): BlobAuthAttempt[] {
  const token = blobToken();
  return token && envValue('BLOB_STORE_ID') ? [{}, { token }] : [{}];
}

function parseUpdatedAtMs(value: string | null | undefined): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

function cloneWebhookLog(log: ThuHoWebhookLog): ThuHoWebhookLog {
  return {
    ...log,
    ...(log.candidateIds ? { candidateIds: [...log.candidateIds] } : {}),
  };
}

function cloneThuHoDoc(doc: ThuHoDoc): ThuHoDoc {
  const payments: Record<string, ThuHoPaymentRecord> = {};
  for (const [studentId, rec] of Object.entries(doc.payments)) {
    payments[studentId] = {
      paid: rec.paid,
      paidAt: rec.paidAt,
      note: rec.note,
    };
  }
  return {
    version: 1,
    updatedAt: doc.updatedAt,
    payments,
    ...(doc.webhookLogs && doc.webhookLogs.length > 0
      ? { webhookLogs: doc.webhookLogs.slice(0, MAX_WEBHOOK_LOGS).map(cloneWebhookLog) }
      : {}),
    ...(doc.processedTxIds && doc.processedTxIds.length > 0
      ? { processedTxIds: doc.processedTxIds.slice(0, MAX_PROCESSED_TX_IDS) }
      : {}),
  };
}

function isVersionedBlobPathname(pathname: string): boolean {
  return pathname.startsWith(BLOB_PREFIX) && pathname.endsWith('.json');
}

function sortBlobsNewestFirst<T extends { pathname: string; uploadedAt?: Date | string }>(blobs: T[]): T[] {
  return [...blobs].sort((a, b) => {
    if (a.pathname !== b.pathname) {
      return a.pathname < b.pathname ? 1 : -1;
    }
    const aTime = a.uploadedAt ? new Date(a.uploadedAt).getTime() : 0;
    const bTime = b.uploadedAt ? new Date(b.uploadedAt).getTime() : 0;
    return bTime - aTime;
  });
}

function withWriteLock<T>(task: () => Promise<T>): Promise<T> {
  const prev = writeQueue;
  let release!: () => void;
  writeQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  return prev.then(task, task).finally(release);
}

export function parseThuHoDoc(raw: unknown): ThuHoDoc | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const updatedAt = typeof obj.updatedAt === 'string' && obj.updatedAt.trim() ? obj.updatedAt.trim() : null;
  const rawPayments = obj.payments;
  const payments: Record<string, ThuHoPaymentRecord> = {};

  if (rawPayments && typeof rawPayments === 'object' && !Array.isArray(rawPayments)) {
    for (const [studentId, value] of Object.entries(rawPayments as Record<string, unknown>)) {
      if (!THU_HO_STUDENT_MAP.has(studentId)) continue;
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const entry = value as Record<string, unknown>;
      const paid = Boolean(entry.paid);
      const paidAt = paid && typeof entry.paidAt === 'string' && entry.paidAt.trim() ? entry.paidAt.trim() : null;
      const note = typeof entry.note === 'string' ? entry.note.trim().slice(0, 200) : '';
      if (paid || note) {
        payments[studentId] = { paid, paidAt, note };
      }
    }
  }

  const webhookLogs: ThuHoWebhookLog[] = [];
  if (Array.isArray(obj.webhookLogs)) {
    for (const item of obj.webhookLogs) {
      if (webhookLogs.length >= MAX_WEBHOOK_LOGS) break;
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const entry = item as Record<string, unknown>;
      const id = typeof entry.id === 'string' ? entry.id.trim().slice(0, 64) : '';
      const txId = typeof entry.txId === 'string' ? entry.txId.trim().slice(0, 64) : '';
      const receivedAt = typeof entry.receivedAt === 'string' ? entry.receivedAt.trim().slice(0, 64) : '';
      const txAt = typeof entry.txAt === 'string' ? entry.txAt.trim().slice(0, 64) : '';
      const status = typeof entry.status === 'string' ? entry.status : '';
      const amount = typeof entry.amount === 'number' && Number.isFinite(entry.amount) ? Math.round(entry.amount) : NaN;
      if (!id || !txId || !receivedAt || !txAt || !VALID_LOG_STATUSES.has(status) || !(amount > 0)) {
        continue;
      }
      const tier = entry.tier === 1 || entry.tier === 2 || entry.tier === 3 ? entry.tier : undefined;
      const studentId =
        typeof entry.studentId === 'string' && entry.studentId.trim()
          ? entry.studentId.trim().slice(0, 80)
          : undefined;
      const studentName =
        typeof entry.studentName === 'string' && entry.studentName.trim()
          ? entry.studentName.trim().slice(0, 120)
          : undefined;
      const candidateIds = Array.isArray(entry.candidateIds)
        ? entry.candidateIds
            .filter((cid): cid is string => typeof cid === 'string' && cid.trim().length > 0)
            .map((cid) => cid.trim().slice(0, 80))
            .slice(0, 10)
        : undefined;
      const displayNote =
        typeof entry.displayNote === 'string' ? stripBalance(entry.displayNote).slice(0, 200) : undefined;
      const reason =
        typeof entry.reason === 'string' ? stripBalance(entry.reason).slice(0, 240) : undefined;
      const resolvedAt =
        typeof entry.resolvedAt === 'string' && entry.resolvedAt.trim()
          ? entry.resolvedAt.trim().slice(0, 64)
          : undefined;
      const resolvedBy =
        typeof entry.resolvedBy === 'string' && entry.resolvedBy.trim()
          ? entry.resolvedBy.trim().slice(0, 64)
          : undefined;

      webhookLogs.push({
        id,
        txId,
        receivedAt,
        txAt,
        txTimeRaw: typeof entry.txTimeRaw === 'string' ? entry.txTimeRaw.trim().slice(0, 40) : '',
        account: typeof entry.account === 'string' ? entry.account.trim().slice(0, 32) : '',
        amount,
        sender: typeof entry.sender === 'string' ? stripBalance(entry.sender).slice(0, 160) : '',
        rawNote: typeof entry.rawNote === 'string' ? stripBalance(entry.rawNote).slice(0, 300) : '',
        cleanNote: typeof entry.cleanNote === 'string' ? stripBalance(entry.cleanNote).slice(0, 300) : '',
        ...(displayNote !== undefined ? { displayNote } : {}),
        status: status as ThuHoWebhookLogStatus,
        ...(tier !== undefined ? { tier } : {}),
        ...(studentId ? { studentId } : {}),
        ...(studentName ? { studentName } : {}),
        ...(candidateIds && candidateIds.length > 0 ? { candidateIds } : {}),
        ...(reason ? { reason } : {}),
        ...(resolvedAt ? { resolvedAt } : {}),
        ...(resolvedBy ? { resolvedBy } : {}),
      });
    }
  }

  const processedTxIds: string[] = [];
  if (Array.isArray(obj.processedTxIds)) {
    const seen = new Set<string>();
    for (const item of obj.processedTxIds) {
      if (processedTxIds.length >= MAX_PROCESSED_TX_IDS) break;
      if (typeof item !== 'string') continue;
      const cleanId = item.trim().slice(0, 64);
      if (!cleanId || seen.has(cleanId)) continue;
      seen.add(cleanId);
      processedTxIds.push(cleanId);
    }
  }

  return {
    version: 1,
    updatedAt,
    payments,
    ...(webhookLogs.length > 0 ? { webhookLogs } : {}),
    ...(processedTxIds.length > 0 ? { processedTxIds } : {}),
  };
}

async function listVersionedBlobs(preferredAttempt?: BlobAuthAttempt): Promise<ListedBlob[] | null> {
  const { list } = await import('@vercel/blob');
  const attempts = preferredAttempt ? [preferredAttempt] : blobAuthAttempts();

  for (const attempt of attempts) {
    try {
      const collected: ListedBlob[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 20; page += 1) {
        const result = await list({
          prefix: BLOB_PREFIX,
          limit: 1000,
          ...(cursor ? { cursor } : {}),
          ...(attempt.token ? { token: attempt.token } : {}),
        });
        for (const blob of result.blobs) {
          if (isVersionedBlobPathname(blob.pathname)) {
            collected.push({
              pathname: blob.pathname,
              url: blob.url,
              uploadedAt: blob.uploadedAt,
            });
          }
        }
        if (!result.hasMore || !result.cursor) break;
        cursor = result.cursor;
      }
      return collected;
    } catch {
      // Automatic Vercel login failed; try explicit read-write token next.
    }
  }
  return null;
}

async function readBlobText(pathname: string, fallbackPublicUrl?: string): Promise<string | null> {
  const { get } = await import('@vercel/blob');
  const access = blobAccess();
  for (const attempt of blobAuthAttempts()) {
    try {
      const result = await get(pathname, {
        access,
        useCache: false,
        ...(attempt.token ? { token: attempt.token } : {}),
      });
      if (result?.statusCode === 200 && result.stream) {
        return new Response(result.stream).text();
      }
    } catch {
      // Automatic Vercel login failed or blob not found; try next option.
    }
  }

  if (fallbackPublicUrl && access === 'public') {
    try {
      const res = await fetch(fallbackPublicUrl, { cache: 'no-store' });
      if (res.ok) {
        return res.text();
      }
    } catch {
      // Fallback fetch failed.
    }
  }

  return null;
}

async function cleanupOldVersionedBlobs(keepPathname: string, workingAttempt: BlobAuthAttempt): Promise<void> {
  try {
    const listed = await listVersionedBlobs(workingAttempt);
    if (!listed || listed.length <= KEEP_BLOB_VERSIONS) return;
    const sorted = sortBlobsNewestFirst(listed);
    const oldUrls = sorted
      .slice(KEEP_BLOB_VERSIONS)
      .filter((blob) => blob.pathname !== keepPathname)
      .map((blob) => blob.url);
    if (oldUrls.length === 0) return;
    const { del } = await import('@vercel/blob');
    await del(oldUrls, workingAttempt.token ? { token: workingAttempt.token } : undefined);
  } catch {
    // Cleanup is best-effort and must never fail a save.
  }
}

async function loadFromBlob(): Promise<ThuHoDoc | null> {
  const listed = await listVersionedBlobs();
  if (listed && listed.length > 0) {
    const sorted = sortBlobsNewestFirst(listed);
    for (const blob of sorted) {
      try {
        const text = await readBlobText(blob.pathname, blob.url);
        if (!text) continue;
        const parsed = parseThuHoDoc(JSON.parse(text));
        if (parsed) return parsed;
      } catch {
        // Try previous version if the newest blob was removed mid-read or unreadable.
      }
    }
  }

  // Seamless one-time fallback to legacy overwritten pathname if no versioned blob exists yet.
  try {
    const legacyText = await readBlobText(LEGACY_BLOB_PATH);
    if (legacyText) {
      const parsed = parseThuHoDoc(JSON.parse(legacyText));
      if (parsed) return parsed;
    }
  } catch {
    // No legacy blob yet.
  }

  return null;
}

async function loadThuHoStateUnlocked(): Promise<ThuHoDoc> {
  if (blobConfigured()) {
    try {
      const loaded = await loadFromBlob();
      const loadedMs = loaded ? parseUpdatedAtMs(loaded.updatedAt) : -1;
      const memMs = latestMemoryState ? parseUpdatedAtMs(latestMemoryState.updatedAt) : -1;

      if (latestMemoryState && memMs > loadedMs) {
        return cloneThuHoDoc(latestMemoryState);
      }
      if (loaded) {
        latestMemoryState = cloneThuHoDoc(loaded);
        lastWrittenMs = Math.max(lastWrittenMs, loadedMs);
        return cloneThuHoDoc(loaded);
      }
    } catch {
      if (latestMemoryState) {
        return cloneThuHoDoc(latestMemoryState);
      }
    }
  }

  try {
    const text = await fs.readFile(FILE, 'utf8');
    const parsed = parseThuHoDoc(JSON.parse(text));
    if (parsed) {
      lastWrittenMs = Math.max(lastWrittenMs, parseUpdatedAtMs(parsed.updatedAt));
      return parsed;
    }
  } catch {
    // No local file yet.
  }

  return defaultThuHoDoc();
}

export async function loadThuHoState(): Promise<ThuHoDoc> {
  return loadThuHoStateUnlocked();
}

async function saveThuHoStateUnlocked(doc: ThuHoDoc): Promise<{ doc: ThuHoDoc; storage: 'blob' | 'file' }> {
  const clean = parseThuHoDoc(doc);
  if (!clean) throw new Error('Dữ liệu thu hộ không hợp lệ');

  const prevMs = Math.max(
    lastWrittenMs,
    latestMemoryState ? parseUpdatedAtMs(latestMemoryState.updatedAt) : 0,
  );
  const requestedMs = parseUpdatedAtMs(clean.updatedAt);
  const nextMs = Math.max(Date.now(), requestedMs, prevMs + 1);
  clean.updatedAt = new Date(nextMs).toISOString();

  const json = JSON.stringify(clean);

  if (blobConfigured()) {
    const { put } = await import('@vercel/blob');
    const access = blobAccess();
    const pathname = `${BLOB_PREFIX}${String(nextMs).padStart(15, '0')}-${randomUUID().slice(0, 8)}.json`;
    const details: string[] = [];

    for (const attempt of blobAuthAttempts()) {
      try {
        await put(pathname, json, {
          access,
          addRandomSuffix: false,
          allowOverwrite: false,
          contentType: 'application/json',
          cacheControlMaxAge: 60,
          ...(attempt.token ? { token: attempt.token } : {}),
        });
        lastWrittenMs = nextMs;
        latestMemoryState = cloneThuHoDoc(clean);
        await cleanupOldVersionedBlobs(pathname, attempt);
        return { doc: cloneThuHoDoc(clean), storage: 'blob' };
      } catch (error) {
        details.push(error instanceof Error ? error.message : 'Không lưu được lên Blob');
      }
    }
    throw new Error([...new Set(details)].join(' — '));
  }

  const tmpFile = `${FILE}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(tmpFile, json, 'utf8');
    renameSync(tmpFile, FILE);
    lastWrittenMs = nextMs;
    latestMemoryState = cloneThuHoDoc(clean);
    return { doc: cloneThuHoDoc(clean), storage: 'file' };
  } catch {
    await fs.unlink(tmpFile).catch(() => {});
    throw new Error(
      'Không ghi được dữ liệu thu hộ. Trên Vercel, vào Storage và tạo Blob store rồi redeploy.',
    );
  }
}

export async function saveThuHoState(doc: ThuHoDoc): Promise<'blob' | 'file'> {
  const result = await withWriteLock(() => saveThuHoStateUnlocked(doc));
  return result.storage;
}

export async function updateThuHoState(
  mutator: (current: ThuHoDoc) => ThuHoDoc | Promise<ThuHoDoc>,
): Promise<{ doc: ThuHoDoc; storage: 'blob' | 'file' }> {
  return withWriteLock(async () => {
    const current = await loadThuHoStateUnlocked();
    const next = await mutator(current);
    return saveThuHoStateUnlocked(next);
  });
}

export async function updateThuHoStateIfChanged<R>(
  mutator: (
    current: ThuHoDoc,
  ) => { doc: ThuHoDoc | null; result: R } | Promise<{ doc: ThuHoDoc | null; result: R }>,
): Promise<{ doc: ThuHoDoc; result: R; changed: boolean; storage?: 'blob' | 'file' }> {
  return withWriteLock(async () => {
    const current = await loadThuHoStateUnlocked();
    const outcome = await mutator(current);
    if (!outcome.doc) {
      return { doc: current, result: outcome.result, changed: false };
    }
    const saved = await saveThuHoStateUnlocked(outcome.doc);
    return { doc: saved.doc, result: outcome.result, changed: true, storage: saved.storage };
  });
}
