import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { THU_HO_STUDENT_MAP, buildThuHoPayload, formatVnd } from '@/lib/thu-ho-data';
import { loadThuHoState, updateThuHoState, updateThuHoStateIfChanged } from '@/lib/thu-ho-store';
import { notifyThuHoPaid, type ThuHoPaidStudent } from '@/lib/zalo-bot';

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
  const [doc, user] = await Promise.all([loadThuHoState(), getSessionUser()]);
  const payload = buildThuHoPayload(doc);
  return NextResponse.json(
    user ? { ...payload, webhookLogs: doc.webhookLogs ?? [] } : payload,
    { headers: NO_CACHE_HEADERS },
  );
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

  if (record.action === 'resolveLog') {
    const logId = typeof record.logId === 'string' ? record.logId.trim() : '';
    if (!logId || logId.length > 64) {
      return NextResponse.json({ error: 'Thiếu mã nhật ký hợp lệ.' }, { status: 400 });
    }
    const rawStudentId = typeof record.studentId === 'string' ? record.studentId.trim() : '';
    if (rawStudentId && !THU_HO_STUDENT_MAP.has(rawStudentId)) {
      return NextResponse.json({ error: 'Học sinh không hợp lệ.' }, { status: 400 });
    }
    if (record.markPaid !== undefined && typeof record.markPaid !== 'boolean') {
      return NextResponse.json({ error: 'Trạng thái không hợp lệ.' }, { status: 400 });
    }
    const markPaid = record.markPaid ?? Boolean(rawStudentId);

    try {
      const { doc, result, storage } = await updateThuHoStateIfChanged<{
        found: boolean;
        newlyPaid?: ThuHoPaidStudent;
      }>((current) => {
        const logs = current.webhookLogs ?? [];
        const index = logs.findIndex((item) => item.id === logId);
        if (index === -1) {
          return { doc: null, result: { found: false } };
        }
        const now = new Date().toISOString();
        const target = logs[index];
        const student = rawStudentId ? THU_HO_STUDENT_MAP.get(rawStudentId) : undefined;
        let newlyPaid: ThuHoPaidStudent | undefined;

        if (student) {
          if (markPaid) {
            const prev = current.payments[student.id];
            const prevNote = prev?.note?.trim() ?? '';
            const nextNote = prevNote
              ? prevNote.includes('Auto MB')
                ? prevNote
                : `${prevNote} | Auto MB`.slice(0, 200)
              : `Auto MB +${formatVnd(target.amount)}đ`.slice(0, 200);
            if (!prev?.paid) {
              newlyPaid = { name: student.name, amount: student.amount, note: nextNote };
            }
            current.payments[student.id] = {
              paid: true,
              paidAt: prev?.paid && prev.paidAt ? prev.paidAt : target.txAt || now,
              note: nextNote,
            };
          }
          logs[index] = {
            ...target,
            status: 'resolved',
            studentId: student.id,
            studentName: student.name,
            resolvedAt: now,
            resolvedBy: user,
          };
        } else {
          logs[index] = {
            ...target,
            status: 'dismissed',
            resolvedAt: now,
            resolvedBy: user,
          };
        }

        current.webhookLogs = logs;
        current.updatedAt = now;
        return { doc: current, result: { found: true, ...(newlyPaid ? { newlyPaid } : {}) } };
      });

      if (!result.found) {
        return NextResponse.json(
          { error: 'Không tìm thấy mục nhật ký.' },
          { status: 404, headers: NO_CACHE_HEADERS },
        );
      }

      if (result.newlyPaid) {
        await notifyThuHoPaid([result.newlyPaid]);
      }

      return NextResponse.json(
        {
          ok: true,
          storage,
          ...buildThuHoPayload(doc),
          webhookLogs: doc.webhookLogs ?? [],
        },
        { headers: NO_CACHE_HEADERS },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không lưu được dữ liệu.';
      return NextResponse.json({ error: message }, { status: 500, headers: NO_CACHE_HEADERS });
    }
  }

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
    let newlyPaid: ThuHoPaidStudent[] = [];
    const { doc, storage } = await updateThuHoState((current) => {
      const now = new Date().toISOString();
      const initialPaid = new Map<string, boolean>();
      for (const update of updates) {
        const prev = current.payments[update.studentId];
        if (!initialPaid.has(update.studentId)) {
          initialPaid.set(update.studentId, Boolean(prev?.paid));
        }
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
      const transitions: ThuHoPaidStudent[] = [];
      for (const [studentId, wasPaid] of initialPaid) {
        const payment = current.payments[studentId];
        if (!wasPaid && payment?.paid) {
          const student = THU_HO_STUDENT_MAP.get(studentId);
          if (student) {
            transitions.push({ name: student.name, amount: student.amount, note: payment.note });
          }
        }
      }
      newlyPaid = transitions;
      current.updatedAt = now;
      return current;
    });

    if (newlyPaid.length > 0) {
      await notifyThuHoPaid(newlyPaid);
    }

    return NextResponse.json(
      {
        ok: true,
        storage,
        ...buildThuHoPayload(doc),
        webhookLogs: doc.webhookLogs ?? [],
      },
      { headers: NO_CACHE_HEADERS },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Không lưu được dữ liệu.';
    return NextResponse.json({ error: message }, { status: 500, headers: NO_CACHE_HEADERS });
  }
}
