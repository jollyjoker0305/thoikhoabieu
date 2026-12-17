import { markStudySyncDirty, syncStudyHistorySilently } from '@/lib/study-sync';
import type { EssayGradeResult, StudyExam, SubjectId } from '@/lib/study-types';

const STORAGE_KEY = 'lop-6a01-on-tap-v1';
const MAX_ATTEMPTS = 30;

export type ExamRecord = {
  score: number;
  maxScore: number;
  updatedAt: number;
};

export type ExamAttemptRecord = {
  id: string;
  subjectId: SubjectId;
  examId: string;
  examTitle: string;
  mode: 'sample' | 'practice';
  submittedAt: number;
  score: number;
  maxScore: number;
  objectiveScore: number;
  objectiveMax: number;
  essayScore: number;
  essayMax: number;
  examSnapshot: StudyExam;
  mcqAnswers: Record<string, number>;
  tfAnswers: Record<string, boolean>;
  essayAnswers: Record<string, string>;
  /** Small JPEG thumbnails (<= 480px) of handwritten Math essay photos for history review */
  essayImages?: Record<string, string>;
  essayGrades: Record<string, EssayGradeResult>;
  imperfectIds: string[];
};

export type StudyProgress = {
  /** IDs of KnowledgePoints the student marked as memorized */
  mastered: string[];
  /** Best score per exam ID */
  bestExams: Record<string, ExamRecord>;
  /** Saved exam attempts (newest first, up to 30) */
  attempts: ExamAttemptRecord[];
};

export function emptyStudyProgress(): StudyProgress {
  return { mastered: [], bestExams: {}, attempts: [] };
}

function isValidAttemptRecord(value: unknown): value is ExamAttemptRecord {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<ExamAttemptRecord>;
  return (
    typeof item.id === 'string' &&
    typeof item.subjectId === 'string' &&
    typeof item.examId === 'string' &&
    typeof item.examTitle === 'string' &&
    (item.mode === 'sample' || item.mode === 'practice') &&
    typeof item.submittedAt === 'number' &&
    typeof item.score === 'number' &&
    typeof item.maxScore === 'number' &&
    Boolean(item.examSnapshot) &&
    typeof item.examSnapshot === 'object' &&
    Array.isArray(item.examSnapshot?.questions)
  );
}

function normalizeAttemptRecord(item: ExamAttemptRecord): ExamAttemptRecord {
  const rawEssayImages =
    item.essayImages && typeof item.essayImages === 'object'
      ? Object.fromEntries(
          Object.entries(item.essayImages).filter(
            (entry): entry is [string, string] =>
              typeof entry[0] === 'string' &&
              typeof entry[1] === 'string' &&
              entry[1].startsWith('data:image/'),
          ),
        )
      : undefined;
  const essayImages =
    rawEssayImages && Object.keys(rawEssayImages).length > 0 ? rawEssayImages : undefined;

  return {
    ...item,
    objectiveScore: typeof item.objectiveScore === 'number' ? item.objectiveScore : 0,
    objectiveMax: typeof item.objectiveMax === 'number' ? item.objectiveMax : 0,
    essayScore: typeof item.essayScore === 'number' ? item.essayScore : 0,
    essayMax: typeof item.essayMax === 'number' ? item.essayMax : 0,
    mcqAnswers: item.mcqAnswers && typeof item.mcqAnswers === 'object' ? item.mcqAnswers : {},
    tfAnswers: item.tfAnswers && typeof item.tfAnswers === 'object' ? item.tfAnswers : {},
    essayAnswers: item.essayAnswers && typeof item.essayAnswers === 'object' ? item.essayAnswers : {},
    ...(essayImages ? { essayImages } : { essayImages: undefined }),
    essayGrades: item.essayGrades && typeof item.essayGrades === 'object' ? item.essayGrades : {},
    imperfectIds: Array.isArray(item.imperfectIds)
      ? item.imperfectIds.filter((id): id is string => typeof id === 'string')
      : [],
  };
}

export function loadStudyProgress(): StudyProgress {
  if (typeof window === 'undefined') return emptyStudyProgress();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStudyProgress();
    const parsed = JSON.parse(raw) as Partial<StudyProgress>;
    return {
      mastered: Array.isArray(parsed.mastered)
        ? parsed.mastered.filter((item): item is string => typeof item === 'string')
        : [],
      bestExams:
        parsed.bestExams && typeof parsed.bestExams === 'object' ? (parsed.bestExams as Record<string, ExamRecord>) : {},
      attempts: Array.isArray(parsed.attempts)
        ? parsed.attempts.filter(isValidAttemptRecord).map(normalizeAttemptRecord)
        : [],
    };
  } catch {
    return emptyStudyProgress();
  }
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

function persistStudyProgress(progress: StudyProgress): StudyProgress {
  if (typeof window === 'undefined') return progress;

  let candidate: StudyProgress = {
    ...progress,
    attempts: progress.attempts.slice(0, MAX_ATTEMPTS),
  };

  while (true) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(candidate));
      return candidate;
    } catch (err) {
      if (candidate.attempts.length > 1 && isQuotaError(err)) {
        candidate = {
          ...candidate,
          attempts: candidate.attempts.slice(0, -1),
        };
        continue;
      }
      if (candidate.attempts.length === 1 && candidate.attempts[0]?.essayImages) {
        const { essayImages: _dropped, ...rest } = candidate.attempts[0];
        void _dropped;
        candidate = {
          ...candidate,
          attempts: [rest],
        };
        continue;
      }
      // Fallback: try pruning oldest attempts even if browser throws a generic DOMException on quota
      if (candidate.attempts.length > 0) {
        candidate = {
          ...candidate,
          attempts: candidate.attempts.slice(0, -1),
        };
        continue;
      }
      // Privacy mode / storage completely unavailable
      return progress;
    }
  }
}

export function saveStudyProgress(progress: StudyProgress): void {
  persistStudyProgress(progress);
  markStudySyncDirty();
}

export function recordExamScore(examId: string, score: number, maxScore: number): StudyProgress {
  const current = loadStudyProgress();
  const prev = current.bestExams[examId];
  const next: StudyProgress = {
    ...current,
    bestExams: {
      ...current.bestExams,
      [examId]:
        prev && prev.score > score
          ? prev
          : {
              score,
              maxScore,
              updatedAt: Date.now(),
            },
    },
  };
  const saved = persistStudyProgress(next);
  markStudySyncDirty();
  return saved;
}

export function saveExamAttempt(attempt: ExamAttemptRecord): StudyProgress {
  const current = loadStudyProgress();
  const prevBest = current.bestExams[attempt.examId];
  const nextAttempts = [attempt, ...current.attempts.filter((item) => item.id !== attempt.id)].slice(0, MAX_ATTEMPTS);

  const next: StudyProgress = {
    ...current,
    bestExams: {
      ...current.bestExams,
      [attempt.examId]:
        prevBest && prevBest.score > attempt.score
          ? prevBest
          : {
              score: attempt.score,
              maxScore: attempt.maxScore,
              updatedAt: attempt.submittedAt,
            },
    },
    attempts: nextAttempts,
  };

  const saved = persistStudyProgress(next);
  markStudySyncDirty();
  void syncStudyHistorySilently(saved, { force: true });
  return saved;
}

export function deleteExamAttempt(attemptId: string): StudyProgress {
  const current = loadStudyProgress();
  const next: StudyProgress = {
    ...current,
    attempts: current.attempts.filter((item) => item.id !== attemptId),
  };
  const saved = persistStudyProgress(next);
  markStudySyncDirty();
  return saved;
}

export function formatAttemptDateTime(timestamp: number): string {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
}
