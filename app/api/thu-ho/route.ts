import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { THU_HO_STUDENT_MAP, buildThuHoPayload } from '@/lib/thu-ho-data';
import { loadThuHoState, updateThuHoState } from '@/lib/thu-ho-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
};

interface PaymentUpdateInput {
  studentId: string;
  paid: boolean;
  note?: string;
}

function parseUpdate(item: unknown): PaymentUpdateInput | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const obj = item as Record<string, unknown>;
  if (typeof obj.studentId !== 'string' || !THU_HO_STUDENT_MAP.has(obj.studentId)) return null;
  if (typeof obj.paid !== 'boolean') return null;
  if (obj.note !== undefined && typeof obj.note !== 'string') return null;
  return {
    studentId: obj.studentId,
    paid: obj.paid,
    ...(obj.note !== undefined ? { note: obj.note.trim().slice(0, 200) } : {}),
  };
}

export async function GET() {
  const doc = await loadThuHoState();
  return NextResponse.json(buildThuHoPayload(doc), {
    headers: NO_CACHE_HEADERS,
  });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Cần đăng nhập quản trị.' }, { status: 401 });
  }

  const raw = await request.text();
  if (raw.length > 100_000) {
    return NextResponse.json({ error: 'Dữ liệu quá lớn.' }, { status: 413 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  const updates: PaymentUpdateInput[] = [];

  if (Array.isArray(record.updates)) {
    if (record.updates.length === 0 || record.updates.length > 100) {
      return NextResponse.json({ error: 'Danh sách cập nhật không hợp lệ.' }, { status: 400 });
    }
    for (const item of record.updates) {
      const parsed = parseUpdate(item);
      if (!parsed) {
        return NextResponse.json({ error: 'Có học sinh hoặc trạng thái không hợp lệ.' }, { status: 400 });
      }
      updates.push(parsed);
    }
  } else {
    const parsed = parseUpdate(record);
    if (!parsed) {
      return NextResponse.json({ error: 'Học sinh hoặc trạng thái không hợp lệ.' }, { status: 400 });
    }
    updates.push(parsed);
  }

  try {
    const { doc, storage } = await updateThuHoState((current) => {
      const now = new Date().toISOString();
      for (const update of updates) {
        const prev = current.payments[update.studentId];
        const nextNote = update.note !== undefined ? update.note : (prev?.note ?? '');
        const nextPaidAt = update.paid ? (prev?.paid && prev.paidAt ? prev.paidAt : now) : null;
        if (update.paid || nextNote) {
          current.payments[update.studentId] = {
            paid: update.paid,
            paidAt: nextPaidAt,
            note: nextNote,
          };
        } else {
          delete current.payments[update.studentId];
        }
      }
      current.updatedAt = now;
      return current;
    });

    return NextResponse.json(
      {
        ok: true,
        storage,
        ...buildThuHoPayload(doc),
      },
      { headers: NO_CACHE_HEADERS },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Không lưu được dữ liệu.';
    return NextResponse.json({ error: message }, { status: 500, headers: NO_CACHE_HEADERS });
  }
}
