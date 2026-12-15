import { congNgheSubject } from '@/lib/study/cong-nghe';
import { diaLiSubject } from '@/lib/study/dia-li';
import { gdcdSubject } from '@/lib/study/gdcd';
import { khtnSubject } from '@/lib/study/khtn';
import { lichSuSubject } from '@/lib/study/lich-su';
import { nguVanSubject } from '@/lib/study/ngu-van';
import { tiengAnhSubject } from '@/lib/study/tieng-anh';
import { tinHocSubject } from '@/lib/study/tin-hoc';
import { toanSubject } from '@/lib/study/toan';
import type { EssayQuestion, ExamScheduleEntry, SubjectStudy } from '@/lib/study-types';

export const studySubjects: SubjectStudy[] = [
  congNgheSubject,
  gdcdSubject,
  diaLiSubject,
  lichSuSubject,
  khtnSubject,
  tiengAnhSubject,
  toanSubject,
  nguVanSubject,
  tinHocSubject,
];

export const examSchedule: ExamScheduleEntry[] = [
  { day: 'Thứ 3', date: '22/12', subjects: 'Công nghệ 6 • GDCD 6', duration: '45 phút / môn' },
  { day: 'Thứ 4', date: '23/12', subjects: 'Địa lí 6 • Lịch sử 6', duration: '45 phút / môn' },
  { day: 'Thứ 5', date: '24/12', subjects: 'KHTN 6', duration: '90 phút' },
  { day: 'Thứ 6', date: '25/12', subjects: 'Tiếng Anh 6', duration: '60 phút' },
  { day: 'Thứ 2', date: '28/12', subjects: 'Toán 6 (15h30 – 17h00)', duration: '90 phút' },
  { day: 'Thứ 3', date: '29/12', subjects: 'Ngữ văn 6 (15h30 – 17h00)', duration: '90 phút' },
  { day: 'Theo TKB', date: 'Trong tuần', subjects: 'Tin học 6', duration: '45 phút' },
];

export function getSubjectById(id: string): SubjectStudy | undefined {
  return studySubjects.find((item) => item.id === id);
}

export function findEssayQuestion(
  subjectId: string,
  examId: string,
  questionId: string,
): { subjectName: string; question: EssayQuestion } | null {
  const subject = getSubjectById(subjectId);
  if (!subject) return null;

  const isRandomExam = examId.startsWith(`${subject.id}-random`);

  if (!isRandomExam) {
    const exams = [subject.sampleExam, ...subject.practiceExams];
    const exam = exams.find((item) => item.id === examId);
    if (exam) {
      const question = exam.questions.find(
        (q): q is EssayQuestion => q.kind === 'essay' && q.id === questionId,
      );
      if (question) {
        return { subjectName: subject.name, question };
      }
    }
  }

  // Search questionPool.essays (used by random exams, and safe fallback if not in fixed exams)
  const poolEssay = subject.questionPool?.essays.find((q) => q.id === questionId);
  if (poolEssay) {
    let points = poolEssay.points;
    if (isRandomExam && poolEssay.tag && subject.examBlueprint?.essaySlotTags) {
      const slotIdx = subject.examBlueprint.essaySlotTags.indexOf(poolEssay.tag);
      if (slotIdx >= 0 && subject.examBlueprint.essaySlotPoints[slotIdx] !== undefined) {
        points = subject.examBlueprint.essaySlotPoints[slotIdx];
      }
    }
    return {
      subjectName: subject.name,
      question: points === poolEssay.points ? poolEssay : { ...poolEssay, points },
    };
  }

  // Final fallback: search across sampleExam and practiceExams in case examId differed
  const allFixedExams = [subject.sampleExam, ...subject.practiceExams];
  for (const exam of allFixedExams) {
    const question = exam.questions.find(
      (q): q is EssayQuestion => q.kind === 'essay' && q.id === questionId,
    );
    if (question) {
      return { subjectName: subject.name, question };
    }
  }

  return null;
}
