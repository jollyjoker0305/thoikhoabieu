import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { StudySubjectClient } from '@/components/study-subject-client';
import { getSubjectById, studySubjects } from '@/lib/study-data';

export function generateStaticParams() {
  return studySubjects.map((subject) => ({ subject: subject.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ subject: string }>;
}): Promise<Metadata> {
  const { subject: slug } = await params;
  const subject = getSubjectById(slug);
  if (!subject) return { title: 'Ôn tập • Lớp 6A01' };
  return {
    title: `Ôn tập ${subject.name} • Lớp 6A01`,
    description: `Kiến thức trọng tâm, đề minh họa và đề luyện tập môn ${subject.name}.`,
  };
}

export default async function SubjectStudyPage({
  params,
}: {
  params: Promise<{ subject: string }>;
}) {
  const { subject: slug } = await params;
  const subject = getSubjectById(slug);
  if (!subject) notFound();
  return <StudySubjectClient subject={subject} />;
}
