import type { Metadata } from 'next';
import { StudyHub } from '@/components/study-hub';

export const metadata: Metadata = {
  title: 'Ôn tập cuối học kì I • Lớp 6A01',
  description: 'Ôn tập kiến thức trọng tâm, đề minh họa và luyện đề mới các môn khối 6.',
};

export default function OnTapPage() {
  return <StudyHub />;
}
