import { getSubjectById } from '@/lib/study-data';
import { markStudySyncDirty, syncStudyHistorySilently } from '@/lib/study-sync';
import type {
  EssayGradeResult,
  EssayQuestion,
  ExamQuestion,
  McqQuestion,
  StudyExam,
  SubjectId,
  TrueFalseQuestion,
} from '@/lib/study-types';

const STORAGE_KEY = 'lop-6a01-on-tap-v1';
export const MAX_ATTEMPTS = 1000;

export type ExamRecord = {
  score: number;
  maxScore: number;
  updatedAt: number;
};

export type CompactQuestionRef =
  | {
      id: string;
      kind: 'mcq';
      points?: number;
      optionOrder?: number[];
    }
  | {
      id: string;
      kind: 'true-false';
      pointsPerStatement?: number;
    }
  | {
      id: string;
      kind: 'essay';
      points?: number;
    };

export type CompactExamQuestionEntry = CompactQuestionRef | ExamQuestion;

export type CompactExamSnapshot = {
  id: string;
  title: string;
  subtitle: string;
  durationMinutes: number;
  sourceLabel: string;
  questions: CompactExamQuestionEntry[];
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

export type StoredExamAttemptRecord = Omit<ExamAttemptRecord, 'examSnapshot'> & {
  examSnapshot?: StudyExam;
  compactExam?: CompactExamSnapshot;
};

type StoredStudyProgress = {
  mastered: string[];
  bestExams: Record<string, ExamRecord>;
  attempts: StoredExamAttemptRecord[];
};

export type StudyProgress = {
  /** IDs of KnowledgePoints the student marked as memorized */
  mastered: string[];
  /** Best score per exam ID */
  bestExams: Record<string, ExamRecord>;
  /** Saved exam attempts (newest first, up to 1000) */
  attempts: ExamAttemptRecord[];
};

type SubjectQuestionIndex = {
  byExamId: Map<string, Map<string, ExamQuestion>>;
  poolByKey: Map<string, ExamQuestion>;
  allByKey: Map<string, ExamQuestion>;
};

const subjectQuestionIndexCache = new Map<string, SubjectQuestionIndex | null>();

function questionKey(kind: ExamQuestion['kind'], id: string): string {
  return `${kind}:${id}`;
}

function getSubjectQuestionIndex(subjectId: string): SubjectQuestionIndex | null {
  if (subjectQuestionIndexCache.has(subjectId)) {
    return subjectQuestionIndexCache.get(subjectId) ?? null;
  }

  const subject = getSubjectById(subjectId);
  if (!subject) {
    subjectQuestionIndexCache.set(subjectId, null);
    return null;
  }

  const byExamId = new Map<string, Map<string, ExamQuestion>>();
  const poolByKey = new Map<string, ExamQuestion>();
  const allByKey = new Map<string, ExamQuestion>();

  const registerExam = (exam: StudyExam) => {
    const examMap = new Map<string, ExamQuestion>();
    for (const q of exam.questions) {
      const key = questionKey(q.kind, q.id);
      if (!examMap.has(key)) examMap.set(key, q);
      if (!allByKey.has(key)) allByKey.set(key, q);
    }
    byExamId.set(exam.id, examMap);
  };

  registerExam(subject.sampleExam);
  for (const exam of subject.practiceExams) {
    registerExam(exam);
  }

  const pool = subject.questionPool;
  for (const q of pool.mcqs) {
    const key = questionKey('mcq', q.id);
    if (!poolByKey.has(key)) poolByKey.set(key, q);
    if (!allByKey.has(key)) allByKey.set(key, q);
  }
  for (const q of pool.trueFalses ?? []) {
    const key = questionKey('true-false', q.id);
    if (!poolByKey.has(key)) poolByKey.set(key, q);
    if (!allByKey.has(key)) allByKey.set(key, q);
  }
  for (const q of pool.essays) {
    const key = questionKey('essay', q.id);
    if (!poolByKey.has(key)) poolByKey.set(key, q);
    if (!allByKey.has(key)) allByKey.set(key, q);
  }

  const index: SubjectQuestionIndex = { byExamId, poolByKey, allByKey };
  subjectQuestionIndexCache.set(subjectId, index);
  return index;
}

function findSourceQuestion(
  subjectId: string,
  examId: string,
  kind: ExamQuestion['kind'],
  questionId: string,
): ExamQuestion | undefined {
  const index = getSubjectQuestionIndex(subjectId);
  if (!index) return undefined;
  const key = questionKey(kind, questionId);

  const fromExam = index.byExamId.get(examId)?.get(key);
  if (fromExam) return fromExam;

  const fromPool = index.poolByKey.get(key);
  if (fromPool) return fromPool;

  return index.allByKey.get(key);
}

function isFullExamQuestion(entry: unknown): entry is ExamQuestion {
  if (!entry || typeof entry !== 'object') return false;
  const candidate = entry as Partial<ExamQuestion>;
  if (typeof candidate.id !== 'string' || typeof candidate.prompt !== 'string') return false;
  if (candidate.kind === 'mcq') {
    return Array.isArray((candidate as Partial<McqQuestion>).options);
  }
  if (candidate.kind === 'true-false') {
    return Array.isArray((candidate as Partial<TrueFalseQuestion>).statements);
  }
  if (candidate.kind === 'essay') {
    return typeof (candidate as Partial<EssayQuestion>).sampleAnswer === 'string';
  }
  return false;
}

function isCompactQuestionRef(entry: unknown): entry is CompactQuestionRef {
  if (!entry || typeof entry !== 'object') return false;
  const candidate = entry as Partial<CompactQuestionRef>;
  return (
    typeof candidate.id === 'string' &&
    (candidate.kind === 'mcq' || candidate.kind === 'true-false' || candidate.kind === 'essay')
  );
}

function isValidOptionOrder(order: unknown, length: number): order is number[] {
  if (!Array.isArray(order) || order.length !== length) return false;
  const seen = new Set<number>();
  for (const idx of order) {
    if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx >= length || seen.has(idx)) {
      return false;
    }
    seen.add(idx);
  }
  return true;
}

function computeOptionOrder(
  shuffledOptions: readonly string[],
  sourceOptions: readonly string[],
  shuffledAnswerIndex: number,
  sourceAnswerIndex: number,
): number[] | null {
  if (shuffledOptions.length !== sourceOptions.length) return null;
  const used = new Array<boolean>(sourceOptions.length).fill(false);
  const order: number[] = [];

  for (let i = 0; i < shuffledOptions.length; i += 1) {
    const opt = shuffledOptions[i];
    let matchIdx = -1;

    if (
      i === shuffledAnswerIndex &&
      !used[sourceAnswerIndex] &&
      sourceOptions[sourceAnswerIndex] === opt
    ) {
      matchIdx = sourceAnswerIndex;
    } else {
      for (let j = 0; j < sourceOptions.length; j += 1) {
        if (used[j]) continue;
        if (
          i !== shuffledAnswerIndex &&
          j === sourceAnswerIndex &&
          shuffledOptions[shuffledAnswerIndex] === opt
        ) {
          continue;
        }
        if (sourceOptions[j] === opt) {
          matchIdx = j;
          break;
        }
      }
      if (matchIdx === -1) {
        for (let j = 0; j < sourceOptions.length; j += 1) {
          if (!used[j] && sourceOptions[j] === opt) {
            matchIdx = j;
            break;
          }
        }
      }
    }

    if (matchIdx === -1) return null;
    used[matchIdx] = true;
    order.push(matchIdx);
  }

  if (order[shuffledAnswerIndex] !== sourceAnswerIndex) {
    return null;
  }

  return order;
}

function isIdentityOrder(order: readonly number[]): boolean {
  for (let i = 0; i < order.length; i += 1) {
    if (order[i] !== i) return false;
  }
  return true;
}

function compactQuestion(
  subjectId: string,
  examId: string,
  question: ExamQuestion,
): CompactExamQuestionEntry {
  const source = findSourceQuestion(subjectId, examId, question.kind, question.id);
  if (!source || source.kind !== question.kind) {
    return question;
  }

  if (question.kind === 'mcq' && source.kind === 'mcq') {
    if (
      source.prompt !== question.prompt ||
      source.explanation !== question.explanation ||
      (source.passage?.content ?? '') !== (question.passage?.content ?? '') ||
      (source.passage?.title ?? '') !== (question.passage?.title ?? '') ||
      (source.image?.src ?? '') !== (question.image?.src ?? '')
    ) {
      return question;
    }

    const order = computeOptionOrder(
      question.options,
      source.options,
      question.answerIndex,
      source.answerIndex,
    );
    if (!order) {
      return question;
    }

    const ref: CompactQuestionRef = {
      id: question.id,
      kind: 'mcq',
      ...(question.points !== source.points ? { points: question.points } : {}),
      ...(!isIdentityOrder(order) ? { optionOrder: order } : {}),
    };
    return ref;
  }

  if (question.kind === 'true-false' && source.kind === 'true-false') {
    if (
      source.prompt !== question.prompt ||
      (source.passage?.content ?? '') !== (question.passage?.content ?? '') ||
      (source.passage?.title ?? '') !== (question.passage?.title ?? '') ||
      source.statements.length !== question.statements.length
    ) {
      return question;
    }

    for (let i = 0; i < source.statements.length; i += 1) {
      const a = source.statements[i];
      const b = question.statements[i];
      if (a.id !== b.id || a.text !== b.text || a.answer !== b.answer || a.explanation !== b.explanation) {
        return question;
      }
    }

    const ref: CompactQuestionRef = {
      id: question.id,
      kind: 'true-false',
      ...(question.pointsPerStatement !== source.pointsPerStatement
        ? { pointsPerStatement: question.pointsPerStatement }
        : {}),
    };
    return ref;
  }

  if (question.kind === 'essay' && source.kind === 'essay') {
    if (
      source.prompt !== question.prompt ||
      source.sampleAnswer !== question.sampleAnswer ||
      (source.passage?.content ?? '') !== (question.passage?.content ?? '') ||
      (source.passage?.title ?? '') !== (question.passage?.title ?? '') ||
      (source.image?.src ?? '') !== (question.image?.src ?? '')
    ) {
      return question;
    }

    const ref: CompactQuestionRef = {
      id: question.id,
      kind: 'essay',
      ...(question.points !== source.points ? { points: question.points } : {}),
    };
    return ref;
  }

  return question;
}

function hydrateQuestion(
  subjectId: string,
  examId: string,
  entry: CompactExamQuestionEntry,
): ExamQuestion | null {
  if (isFullExamQuestion(entry)) {
    return entry;
  }

  if (!isCompactQuestionRef(entry)) {
    return null;
  }

  const source = findSourceQuestion(subjectId, examId, entry.kind, entry.id);
  if (!source || source.kind !== entry.kind) {
    return null;
  }

  if (entry.kind === 'mcq' && source.kind === 'mcq') {
    const order = entry.optionOrder;
    if (order && isValidOptionOrder(order, source.options.length)) {
      const options = order.map((idx) => source.options[idx]) as [string, string, string, string];
      const mappedAnswerIndex = order.indexOf(source.answerIndex);
      const answerIndex = (
        mappedAnswerIndex >= 0 && mappedAnswerIndex < 4 ? mappedAnswerIndex : source.answerIndex
      ) as 0 | 1 | 2 | 3;

      return {
        ...source,
        options,
        answerIndex,
        points: typeof entry.points === 'number' ? entry.points : source.points,
      };
    }

    return {
      ...source,
      options: [...source.options] as [string, string, string, string],
      points: typeof entry.points === 'number' ? entry.points : source.points,
    };
  }

  if (entry.kind === 'true-false' && source.kind === 'true-false') {
    return {
      ...source,
      statements: source.statements.map((stmt) => ({ ...stmt })),
      pointsPerStatement:
        typeof entry.pointsPerStatement === 'number'
          ? entry.pointsPerStatement
          : source.pointsPerStatement,
    };
  }

  if (entry.kind === 'essay' && source.kind === 'essay') {
    return {
      ...source,
      points: typeof entry.points === 'number' ? entry.points : source.points,
    };
  }

  return null;
}

export function compactExamSnapshot(subjectId: string, exam: StudyExam): CompactExamSnapshot {
  return {
    id: exam.id,
    title: exam.title,
    subtitle: exam.subtitle,
    durationMinutes: exam.durationMinutes,
    sourceLabel: exam.sourceLabel,
    questions: exam.questions.map((question) => compactQuestion(subjectId, exam.id, question)),
  };
}

export function hydrateExamSnapshot(subjectId: string, compact: CompactExamSnapshot): StudyExam {
  const questions: ExamQuestion[] = [];
  for (const entry of compact.questions) {
    const hydrated = hydrateQuestion(subjectId, compact.id, entry);
    if (hydrated) {
      questions.push(hydrated);
    }
  }

  return {
    id: compact.id,
    title: compact.title,
    subtitle: typeof compact.subtitle === 'string' ? compact.subtitle : '',
    durationMinutes: typeof compact.durationMinutes === 'number' ? compact.durationMinutes : 45,
    sourceLabel: typeof compact.sourceLabel === 'string' ? compact.sourceLabel : '',
    questions,
  };
}

export function compactAttempt(attempt: ExamAttemptRecord): StoredExamAttemptRecord {
  const { examSnapshot, ...rest } = attempt;
  return {
    ...rest,
    compactExam: compactExamSnapshot(attempt.subjectId, examSnapshot),
  };
}

export function emptyStudyProgress(): StudyProgress {
  return { mastered: [], bestExams: {}, attempts: [] };
}

function hasValidStudyExam(value: unknown): value is StudyExam {
  if (!value || typeof value !== 'object') return false;
  const exam = value as Partial<StudyExam>;
  return typeof exam.id === 'string' && Array.isArray(exam.questions);
}

function hasValidCompactExam(value: unknown): value is CompactExamSnapshot {
  if (!value || typeof value !== 'object') return false;
  const compact = value as Partial<CompactExamSnapshot>;
  return typeof compact.id === 'string' && Array.isArray(compact.questions);
}

function isValidStoredAttemptRecord(value: unknown): value is StoredExamAttemptRecord {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<StoredExamAttemptRecord>;
  return (
    typeof item.id === 'string' &&
    typeof item.subjectId === 'string' &&
    typeof item.examId === 'string' &&
    typeof item.examTitle === 'string' &&
    (item.mode === 'sample' || item.mode === 'practice') &&
    typeof item.submittedAt === 'number' &&
    typeof item.score === 'number' &&
    typeof item.maxScore === 'number' &&
    (hasValidStudyExam(item.examSnapshot) || hasValidCompactExam(item.compactExam))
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

export function hydrateAttempt(attempt: ExamAttemptRecord | StoredExamAttemptRecord): ExamAttemptRecord {
  const raw = attempt as StoredExamAttemptRecord;
  let examSnapshot: StudyExam;

  if (hasValidStudyExam(raw.examSnapshot)) {
    examSnapshot = raw.examSnapshot;
  } else if (hasValidCompactExam(raw.compactExam)) {
    examSnapshot = hydrateExamSnapshot(raw.subjectId, raw.compactExam);
  } else {
    examSnapshot = {
      id: raw.examId,
      title: raw.examTitle,
      subtitle: '',
      durationMinutes: 45,
      sourceLabel: '',
      questions: [],
    };
  }

  const { compactExam: _compact, ...withoutCompact } = raw;
  void _compact;

  return normalizeAttemptRecord({
    ...withoutCompact,
    examSnapshot,
  });
}

export function loadStudyProgress(): StudyProgress {
  if (typeof window === 'undefined') return emptyStudyProgress();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStudyProgress();
    const parsed = JSON.parse(raw) as Partial<StoredStudyProgress>;
    return {
      mastered: Array.isArray(parsed.mastered)
        ? parsed.mastered.filter((item): item is string => typeof item === 'string')
        : [],
      bestExams:
        parsed.bestExams && typeof parsed.bestExams === 'object'
          ? (parsed.bestExams as Record<string, ExamRecord>)
          : {},
      attempts: Array.isArray(parsed.attempts)
        ? parsed.attempts.filter(isValidStoredAttemptRecord).map(hydrateAttempt)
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

function isSecurityError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string };
  return e.name === 'SecurityError';
}

function hasEssayImages(attempt: { essayImages?: Record<string, string> }): boolean {
  return Boolean(attempt.essayImages && Object.keys(attempt.essayImages).length > 0);
}

function stripImagesFromAttempt<T extends { essayImages?: Record<string, string> }>(attempt: T): T {
  if (!attempt.essayImages) return attempt;
  const { essayImages: _dropped, ...rest } = attempt;
  void _dropped;
  return rest as T;
}

function persistStudyProgress(progress: StudyProgress): StudyProgress {
  if (typeof window === 'undefined') return progress;

  let hydratedAttempts = progress.attempts.slice(0, MAX_ATTEMPTS).map(hydrateAttempt);
  let storedAttempts = hydratedAttempts.map(compactAttempt);

  while (true) {
    const storedCandidate: StoredStudyProgress = {
      mastered: progress.mastered,
      bestExams: progress.bestExams,
      attempts: storedAttempts,
    };

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(storedCandidate));
      return {
        ...progress,
        attempts: hydratedAttempts,
      };
    } catch (err) {
      if (!isQuotaError(err) && isSecurityError(err)) {
        return progress;
      }

      // Phase 1: First strip essayImages from the oldest attempts (preserving text/scores/grades)
      const imageIndices: number[] = [];
      for (let i = storedAttempts.length - 1; i >= 0; i -= 1) {
        if (hasEssayImages(storedAttempts[i])) {
          imageIndices.push(i);
        }
      }

      if (imageIndices.length > 0) {
        const stripCount = Math.max(1, Math.min(10, Math.ceil(imageIndices.length * 0.15)));
        const toStrip = new Set(imageIndices.slice(0, stripCount));
        hydratedAttempts = hydratedAttempts.map((item, idx) =>
          toStrip.has(idx) ? stripImagesFromAttempt(item) : item,
        );
        storedAttempts = storedAttempts.map((item, idx) =>
          toStrip.has(idx) ? stripImagesFromAttempt(item) : item,
        );
        continue;
      }

      // Phase 2: Only if still full after stripping images, drop oldest attempts in small chunks (5% / min 10)
      if (storedAttempts.length > 1) {
        const dropCount =
          storedAttempts.length <= 10
            ? 1
            : Math.min(storedAttempts.length - 1, Math.max(10, Math.ceil(storedAttempts.length * 0.05)));
        hydratedAttempts = hydratedAttempts.slice(0, storedAttempts.length - dropCount);
        storedAttempts = storedAttempts.slice(0, storedAttempts.length - dropCount);
        continue;
      }

      // Final fallback if even 1 attempt exceeds quota (or generic DOMException)
      if (storedAttempts.length === 1) {
        hydratedAttempts = [];
        storedAttempts = [];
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
  const hydrated = hydrateAttempt(attempt);
  const prevBest = current.bestExams[hydrated.examId];
  const nextAttempts = [hydrated, ...current.attempts.filter((item) => item.id !== hydrated.id)].slice(
    0,
    MAX_ATTEMPTS,
  );

  const next: StudyProgress = {
    ...current,
    bestExams: {
      ...current.bestExams,
      [hydrated.examId]:
        prevBest && prevBest.score > hydrated.score
          ? prevBest
          : {
              score: hydrated.score,
              maxScore: hydrated.maxScore,
              updatedAt: hydrated.submittedAt,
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
