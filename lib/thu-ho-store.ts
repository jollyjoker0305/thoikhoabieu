import { promises as fs } from 'fs';
import path from 'path';
import {
  THU_HO_STUDENT_MAP,
  defaultThuHoDoc,
  type ThuHoDoc,
  type ThuHoPaymentRecord,
} from './thu-ho-data';

const FILE = path.join(process.cwd(), 'data', 'thu-ho.json');
const BLOB_PATH = 'thu-ho.json';

type BlobAccess = 'public' | 'private';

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

  return {
    version: 1,
    updatedAt,
    payments,
  };
}

async function readBlob(): Promise<string | null> {
  if (!blobConfigured()) return null;
  const { get } = await import('@vercel/blob');
  const access = blobAccess();
  const token = blobToken();
  const attempts: Array<{ token?: string }> = token && envValue('BLOB_STORE_ID') ? [{}, { token }] : [{}];
  for (const attempt of attempts) {
    try {
      const result = await get(BLOB_PATH, {
        access,
        useCache: false,
        ...(attempt.token ? { token: attempt.token } : {}),
      });
      if (result?.statusCode === 200 && result.stream) {
        return new Response(result.stream).text();
      }
    } catch {
      // Automatic Vercel login failed; try explicit read-write token next.
    }
  }
  return null;
}

export async function loadThuHoState(): Promise<ThuHoDoc> {
  if (blobConfigured()) {
    try {
      const text = await readBlob();
      if (text) {
        const parsed = parseThuHoDoc(JSON.parse(text));
        if (parsed) return parsed;
      }
    } catch {
      // No blob yet; fall through to local file then default.
    }
  }

  try {
    const text = await fs.readFile(FILE, 'utf8');
    const parsed = parseThuHoDoc(JSON.parse(text));
    if (parsed) return parsed;
  } catch {
    // No local file yet.
  }

  return defaultThuHoDoc();
}

export async function saveThuHoState(doc: ThuHoDoc): Promise<'blob' | 'file'> {
  const clean = parseThuHoDoc(doc);
  if (!clean) throw new Error('Dữ liệu thu hộ không hợp lệ');
  const json = JSON.stringify(clean);

  if (blobConfigured()) {
    const { put } = await import('@vercel/blob');
    const access = blobAccess();
    const token = blobToken();
    const attempts: Array<{ token?: string }> = token && envValue('BLOB_STORE_ID') ? [{}, { token }] : [{}];
    const details: string[] = [];
    for (const attempt of attempts) {
      try {
        await put(BLOB_PATH, json, {
          access,
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: 'application/json',
          cacheControlMaxAge: 60,
          ...(attempt.token ? { token: attempt.token } : {}),
        });
        return 'blob';
      } catch (error) {
        details.push(error instanceof Error ? error.message : 'Không lưu được lên Blob');
      }
    }
    throw new Error([...new Set(details)].join(' — '));
  }

  try {
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(FILE, json, 'utf8');
    return 'file';
  } catch {
    throw new Error(
      'Không ghi được dữ liệu thu hộ. Trên Vercel, vào Storage và tạo Blob store rồi redeploy.',
    );
  }
}
