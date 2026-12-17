import type { Metadata } from 'next';
import { unstable_noStore as noStore } from 'next/cache';
import { ThuHoClient } from '@/components/thu-ho-client';
import { getSessionUser } from '@/lib/auth';
import { buildThuHoPayload } from '@/lib/thu-ho-data';
import { loadThuHoState } from '@/lib/thu-ho-store';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Thu hộ Toán Tiếng Anh — Lớp 6A01',
  description: 'Tra cứu học phí Toán Tiếng Anh lớp 6A01, tạo mã VietQR nhanh và theo dõi trạng thái đã đóng.',
};

export default async function ThuHoPage() {
  noStore();
  const [doc, user] = await Promise.all([loadThuHoState(), getSessionUser()]);
  return <ThuHoClient initialData={buildThuHoPayload(doc)} initialUser={user} />;
}
