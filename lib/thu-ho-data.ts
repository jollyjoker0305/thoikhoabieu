import { THU_HO_BANK, formatTransferContent, stripVietnameseDiacritics } from './vietqr';

export const FEE_PER_MONTH = 120_000;
export const THU_HO_MONTHS = [9, 10, 11, 12] as const;

export type ThuHoMonth = (typeof THU_HO_MONTHS)[number];

export interface ThuHoStudentDef {
  id: string;
  stt: number;
  name: string;
  months: readonly ThuHoMonth[];
  monthCount: number;
  amount: number;
  transferContent: string;
}

export interface ThuHoPaymentRecord {
  paid: boolean;
  paidAt: string | null;
  note: string;
}

export type ThuHoWebhookLogStatus =
  | 'matched'
  | 'pending_review'
  | 'already_paid'
  | 'resolved'
  | 'dismissed';

export interface ThuHoWebhookLog {
  id: string;
  txId: string;
  receivedAt: string;
  txAt: string;
  txTimeRaw: string;
  account: string;
  amount: number;
  sender: string;
  rawNote: string;
  cleanNote: string;
  displayNote?: string;
  status: ThuHoWebhookLogStatus;
  tier?: 1 | 2 | 3;
  studentId?: string;
  studentName?: string;
  candidateIds?: string[];
  reason?: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export interface ThuHoDoc {
  version: 1;
  updatedAt: string | null;
  payments: Record<string, ThuHoPaymentRecord>;
  webhookLogs?: ThuHoWebhookLog[];
  processedTxIds?: string[];
}

export interface ThuHoStudent extends ThuHoStudentDef {
  paid: boolean;
  paidAt: string | null;
  note: string;
}

export interface ThuHoSummary {
  totalStudents: number;
  paidCount: number;
  unpaidCount: number;
  totalMonths: number;
  totalAmount: number;
  paidAmount: number;
  unpaidAmount: number;
}

export interface ThuHoPayload {
  bank: typeof THU_HO_BANK;
  feePerMonth: number;
  updatedAt: string | null;
  summary: ThuHoSummary;
  students: ThuHoStudent[];
  webhookLogs?: ThuHoWebhookLog[];
}

const SHEET_T9 = [
  'Nguyễn Đặng Thái An',
  'Nông Việt Anh',
  'Nguyễn Đức Anh',
  'Lê Phương Anh',
  'Nguyễn Như Bảo Anh',
  'Nguyễn Gia Bách',
  'Lê An Bảo',
  'Nguyễn Thị Khánh Chi',
  'Phạm Ngọc Kim Chi',
  'Trương Ngọc Diệp',
  'Tô Minh Đức',
  'Đoàn Nam Dũng',
  'Nguyễn Ngọc Quỳnh Dương',
  'Đỗ Minh Hà',
  'Nguyễn Diệp Hân',
  'Nguyễn Phùng Khôi',
  'Lương Minh Khang',
  'Trần Gia Khiêm',
  'Nguyễn Gia Linh',
  'Phạm Bảo Minh',
  'Phạm Bình Minh',
  'Nguyễn Gia Minh',
  'Đỗ Hoàng My',
  'Nguyễn Diệu My',
  'Vương Huỳnh Khánh My',
  'Nguyễn Đình Nghĩa',
  'Tô Bảo Ngọc',
  'Nguyễn Đức Khôi Nguyên',
  'Nguyễn Minh Nguyên',
  'Lại Thảo Nhi',
  'Dư Đình Phong',
  'Đỗ Văn Hải Phong',
  'Vũ Hồng Quang',
  'Trần Minh Sơn',
  'Dương Hoàng Sơn',
  'Tống Phước Gia Thịnh',
  'Đàm Anh Tú',
  'Trịnh Hoàng Tuấn',
  'Đỗ Khánh Tùng',
  'Trần Phương Uyên',
  'Nguyễn Hoàng Hoài Vũ',
  'Đỗ Hà Tường Vy',
  'Bùi An Khuê',
  'Nguyễn Duy Hưng',
  'Nguyễn Bích Ngọc',
  'Bùi Anh Việt',
] as const;

const SHEET_T10 = new Set<string>([
  'Nguyễn Đặng Thái An',
  'Nguyễn Như Bảo Anh',
  'Nguyễn Gia Bách',
  'Lê An Bảo',
  'Nguyễn Thị Khánh Chi',
  'Phạm Ngọc Kim Chi',
  'Trương Ngọc Diệp',
  'Đoàn Nam Dũng',
  'Nguyễn Ngọc Quỳnh Dương',
  'Đỗ Minh Hà',
  'Nguyễn Diệp Hân',
  'Lương Minh Khang',
  'Trần Gia Khiêm',
  'Bùi An Khuê',
  'Đỗ Hoàng My',
  'Nguyễn Diệu My',
  'Nguyễn Đình Nghĩa',
  'Nguyễn Bích Ngọc',
  'Nguyễn Đức Khôi Nguyên',
  'Dư Đình Phong',
  'Đỗ Văn Hải Phong',
  'Vũ Hồng Quang',
  'Dương Hoàng Sơn',
  'Trần Minh Sơn',
  'Tống Phước Gia Thịnh',
  'Đàm Anh Tú',
  'Trịnh Hoàng Tuấn',
  'Đỗ Khánh Tùng',
  'Nguyễn Hoàng Hoài Vũ',
]);

const SHEET_T11 = new Set<string>([
  'Nguyễn Đặng Thái An',
  'Nguyễn Như Bảo Anh',
  'Nguyễn Gia Bách',
  'Lê An Bảo',
  'Nguyễn Thị Khánh Chi',
  'Phạm Ngọc Kim Chi',
  'Trương Ngọc Diệp',
  'Đoàn Nam Dũng',
  'Nguyễn Ngọc Quỳnh Dương',
  'Đỗ Minh Hà',
  'Nguyễn Diệp Hân',
  'Lương Minh Khang',
  'Trần Gia Khiêm',
  'Bùi An Khuê',
  'Đỗ Hoàng My',
  'Nguyễn Diệu My',
  'Nguyễn Đình Nghĩa',
  'Nguyễn Bích Ngọc',
  'Nguyễn Đức Khôi Nguyên',
  'Dư Đình Phong',
  'Đỗ Văn Hải Phong',
  'Vũ Hồng Quang',
  'Dương Hoàng Sơn',
  'Trần Minh Sơn',
  'Tống Phước Gia Thịnh',
  'Đàm Anh Tú',
  'Trịnh Hoàng Tuấn',
  'Đỗ Khánh Tùng',
  'Nguyễn Hoàng Hoài Vũ',
]);

const SHEET_T12 = new Set<string>([
  'Nguyễn Đặng Thái An',
  'Nguyễn Như Bảo Anh',
  'Nguyễn Gia Bách',
  'Lê An Bảo',
  'Nguyễn Thị Khánh Chi',
  'Phạm Ngọc Kim Chi',
  'Trương Ngọc Diệp',
  'Đoàn Nam Dũng',
  'Nguyễn Ngọc Quỳnh Dương',
  'Đỗ Minh Hà',
  'Nguyễn Diệp Hân',
  'Lương Minh Khang',
  'Trần Gia Khiêm',
  'Bùi An Khuê',
  'Đỗ Hoàng My',
  'Nguyễn Diệu My',
  'Nguyễn Đình Nghĩa',
  'Nguyễn Bích Ngọc',
  'Nguyễn Đức Khôi Nguyên',
  'Dư Đình Phong',
  'Vũ Hồng Quang',
  'Dương Hoàng Sơn',
  'Trần Minh Sơn',
  'Tống Phước Gia Thịnh',
  'Đàm Anh Tú',
  'Trịnh Hoàng Tuấn',
  'Đỗ Khánh Tùng',
  'Nguyễn Hoàng Hoài Vũ',
]);

export function slugifyStudentName(name: string): string {
  return stripVietnameseDiacritics(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeSearch(input: string): string {
  return stripVietnameseDiacritics(input)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatVnd(amount: number): string {
  return Math.round(amount).toLocaleString('vi-VN');
}

function splitVietnameseName(name: string): { given: string; prefix: string } {
  const parts = name.trim().split(/\s+/);
  const given = parts.pop() ?? '';
  return { given, prefix: parts.join(' ') };
}

function compareVietnameseNames(a: string, b: string): number {
  const left = splitVietnameseName(a);
  const right = splitVietnameseName(b);
  return (
    left.given.localeCompare(right.given, 'vi', { sensitivity: 'base' }) ||
    left.given.localeCompare(right.given, 'vi', { sensitivity: 'variant' }) ||
    left.prefix.localeCompare(right.prefix, 'vi', { sensitivity: 'base' }) ||
    left.prefix.localeCompare(right.prefix, 'vi', { sensitivity: 'variant' })
  );
}

export const THU_HO_STUDENTS: readonly ThuHoStudentDef[] = [...SHEET_T9]
  .sort(compareVietnameseNames)
  .map((name, index) => {
    const months: ThuHoMonth[] = [9];
    if (SHEET_T10.has(name)) months.push(10);
    if (SHEET_T11.has(name)) months.push(11);
    if (SHEET_T12.has(name)) months.push(12);
    const monthCount = months.length;
    return {
      id: slugifyStudentName(name),
      stt: index + 1,
      name,
      months,
      monthCount,
      amount: monthCount * FEE_PER_MONTH,
      transferContent: formatTransferContent(name),
    };
  });

export const THU_HO_STUDENT_MAP: ReadonlyMap<string, ThuHoStudentDef> = new Map(
  THU_HO_STUDENTS.map((student) => [student.id, student]),
);

export function defaultThuHoDoc(): ThuHoDoc {
  return {
    version: 1,
    updatedAt: null,
    payments: {},
  };
}

export function buildThuHoPayload(doc: ThuHoDoc): ThuHoPayload {
  let paidCount = 0;
  let totalMonths = 0;
  let totalAmount = 0;
  let paidAmount = 0;

  const students: ThuHoStudent[] = THU_HO_STUDENTS.map((def) => {
    const rec = doc.payments[def.id];
    const paid = Boolean(rec?.paid);
    const paidAt = paid && rec?.paidAt ? rec.paidAt : null;
    const note = rec?.note ?? '';
    totalMonths += def.monthCount;
    totalAmount += def.amount;
    if (paid) {
      paidCount += 1;
      paidAmount += def.amount;
    }
    return {
      ...def,
      paid,
      paidAt,
      note,
    };
  });

  return {
    bank: THU_HO_BANK,
    feePerMonth: FEE_PER_MONTH,
    updatedAt: doc.updatedAt,
    summary: {
      totalStudents: students.length,
      paidCount,
      unpaidCount: students.length - paidCount,
      totalMonths,
      totalAmount,
      paidAmount,
      unpaidAmount: totalAmount - paidAmount,
    },
    students,
  };
}
