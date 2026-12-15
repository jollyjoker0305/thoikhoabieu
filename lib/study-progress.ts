const STORAGE_KEY = 'lop-6a01-on-tap-v1';

export type ExamRecord = {
  score: number;
  maxScore: number;
  updatedAt: number;
};

export type StudyProgress = {
  /** IDs of KnowledgePoints the student marked as memorized */
  mastered: string[];
  /** Best score per exam ID */
  bestExams: Record<string, ExamRecord>;
};

export function emptyStudyProgress(): StudyProgress {
  return { mastered: [], bestExams: {} };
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
    };
  } catch {
    return emptyStudyProgress();
  }
}

export function saveStudyProgress(progress: StudyProgress): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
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
  saveStudyProgress(next);
  return next;
}
