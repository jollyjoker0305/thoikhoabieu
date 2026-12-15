'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { MathPhotoInput } from '@/components/math-photo-input';
import { RichText } from '@/components/rich-text';
import { SpeakButton, VoiceInputButton, stopAllSpeech, stripSpeechMarkers } from '@/components/voice-controls';
import { gradeEssayByKeywords, roundQuarter } from '@/lib/essay-grader';
import { formatAttemptDateTime, type ExamAttemptRecord } from '@/lib/study-progress';
import type {
  EssayGradeResult,
  EssayQuestion,
  ExamQuestion,
  McqQuestion,
  StudyExam,
  SubjectId,
  TrueFalseQuestion,
} from '@/lib/study-types';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export type ExamAttemptPayload = {
  examId: string;
  examTitle: string;
  examSnapshot: StudyExam;
  submittedAt: number;
  score: number;
  maxScore: number;
  objectiveScore: number;
  objectiveMax: number;
  essayScore: number;
  essayMax: number;
  mcqAnswers: Record<string, number>;
  tfAnswers: Record<string, boolean>;
  essayAnswers: Record<string, string>;
  essayImages?: Record<string, string>;
  essayGrades: Record<string, EssayGradeResult>;
  imperfectIds: string[];
};

function formatScore(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function questionMaxPoints(q: ExamQuestion): number {
  if (q.kind === 'true-false') return q.statements.length * q.pointsPerStatement;
  return q.points;
}

function computeImperfectIds(
  questions: ExamQuestion[],
  mcqAnswers: Record<string, number>,
  tfAnswers: Record<string, boolean>,
  essayGrades: Record<string, EssayGradeResult>,
): string[] {
  const ids: string[] = [];
  for (const q of questions) {
    if (q.kind === 'mcq') {
      if (mcqAnswers[q.id] !== q.answerIndex) {
        ids.push(q.id);
      }
    } else if (q.kind === 'true-false') {
      const hasWrong = q.statements.some((st) => tfAnswers[`${q.id}:${st.id}`] !== st.answer);
      if (hasWrong) {
        ids.push(q.id);
      }
    } else {
      const score = essayGrades[q.id]?.score ?? 0;
      if (score < q.points) {
        ids.push(q.id);
      }
    }
  }
  return ids;
}

export function ExamRunner({
  subjectId,
  exam,
  aiStatus,
  onExamGraded,
  onAttemptSaved,
  onGenerateNewExam,
  initialAttempt,
  onExitHistoryReview,
  onStartNewExamFromHistory,
  onRetryLockChange,
}: {
  subjectId: SubjectId;
  exam: StudyExam;
  aiStatus: { aiEnabled: boolean; provider: string | null };
  onExamGraded?: (examId: string, score: number, maxScore: number) => void;
  onAttemptSaved?: (attempt: ExamAttemptPayload) => void;
  onGenerateNewExam?: () => void;
  initialAttempt?: ExamAttemptRecord;
  onExitHistoryReview?: () => void;
  onStartNewExamFromHistory?: () => void;
  onRetryLockChange?: (locked: boolean) => void;
}) {
  const isHistoryReview = Boolean(initialAttempt);
  const activeExam = initialAttempt ? initialAttempt.examSnapshot : exam;
  const promptLang = subjectId === 'tieng-anh' ? 'en' : 'vi';
  const isMathSubject = subjectId === 'toan';

  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>(() =>
    initialAttempt ? { ...initialAttempt.mcqAnswers } : {},
  );
  const [tfAnswers, setTfAnswers] = useState<Record<string, boolean>>(() =>
    initialAttempt ? { ...initialAttempt.tfAnswers } : {},
  );
  const [essayAnswers, setEssayAnswers] = useState<Record<string, string>>(() =>
    initialAttempt ? { ...initialAttempt.essayAnswers } : {},
  );
  const [essayImages, setEssayImages] = useState<Record<string, string>>(() =>
    initialAttempt?.essayImages ? { ...initialAttempt.essayImages } : {},
  );
  const [essayThumbs, setEssayThumbs] = useState<Record<string, string>>(() =>
    initialAttempt?.essayImages ? { ...initialAttempt.essayImages } : {},
  );
  const [openHints, setOpenHints] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState<boolean>(() => Boolean(initialAttempt));
  const [grading, setGrading] = useState(false);
  const [essayGrades, setEssayGrades] = useState<Record<string, EssayGradeResult>>(() =>
    initialAttempt ? { ...initialAttempt.essayGrades } : {},
  );
  const [retryIds, setRetryIds] = useState<Set<string> | null>(null);
  const [reviewedImperfectIds, setReviewedImperfectIds] = useState<Set<string>>(() => new Set());
  const [showOnlyImperfect, setShowOnlyImperfect] = useState(false);
  const [timerRunning, setTimerRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(activeExam.durationMinutes * 60);
  const [navOpen, setNavOpen] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const onRetryLockChangeRef = useRef(onRetryLockChange);
  onRetryLockChangeRef.current = onRetryLockChange;

  useEffect(() => {
    stopAllSpeech();
    if (initialAttempt) {
      setMcqAnswers({ ...initialAttempt.mcqAnswers });
      setTfAnswers({ ...initialAttempt.tfAnswers });
      setEssayAnswers({ ...initialAttempt.essayAnswers });
      setEssayImages(initialAttempt.essayImages ? { ...initialAttempt.essayImages } : {});
      setEssayThumbs(initialAttempt.essayImages ? { ...initialAttempt.essayImages } : {});
      setEssayGrades({ ...initialAttempt.essayGrades });
      setOpenHints({});
      setSubmitted(true);
      setGrading(false);
      setRetryIds(null);
      setReviewedImperfectIds(new Set());
      setShowOnlyImperfect(false);
      setTimerRunning(false);
      setSecondsLeft(initialAttempt.examSnapshot.durationMinutes * 60);
      setNavOpen(false);
      setHighlightedId(null);
      return;
    }

    setMcqAnswers({});
    setTfAnswers({});
    setEssayAnswers({});
    setEssayImages({});
    setEssayThumbs({});
    setOpenHints({});
    setSubmitted(false);
    setGrading(false);
    setEssayGrades({});
    setRetryIds(null);
    setReviewedImperfectIds(new Set());
    setShowOnlyImperfect(false);
    setTimerRunning(false);
    setSecondsLeft(exam.durationMinutes * 60);
    setNavOpen(false);
    setHighlightedId(null);
  }, [initialAttempt, exam.id, exam.durationMinutes]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!navOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navOpen]);

  useEffect(() => {
    if (!timerRunning || submitted || isHistoryReview) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, submitted, isHistoryReview]);

  const visibleQuestions = useMemo(() => {
    if (!retryIds) return activeExam.questions;
    return activeExam.questions.filter((q) => retryIds.has(q.id));
  }, [activeExam.questions, retryIds]);

  const mcqQuestions = useMemo(
    () => visibleQuestions.filter((q): q is McqQuestion => q.kind === 'mcq'),
    [visibleQuestions],
  );
  const tfQuestions = useMemo(
    () => visibleQuestions.filter((q): q is TrueFalseQuestion => q.kind === 'true-false'),
    [visibleQuestions],
  );
  const essayQuestions = useMemo(
    () => visibleQuestions.filter((q): q is EssayQuestion => q.kind === 'essay'),
    [visibleQuestions],
  );

  const maxScore = useMemo(
    () => roundQuarter(visibleQuestions.reduce((sum, q) => sum + questionMaxPoints(q), 0)),
    [visibleQuestions],
  );

  const objectiveBreakdown = useMemo(() => {
    let earned = 0;
    let total = 0;
    let wrongCount = 0;
    const wrongQuestionIds: string[] = [];

    for (const q of mcqQuestions) {
      total += q.points;
      if (mcqAnswers[q.id] === q.answerIndex) {
        earned += q.points;
      } else {
        wrongCount += 1;
        wrongQuestionIds.push(q.id);
      }
    }

    for (const q of tfQuestions) {
      let hasWrong = false;
      for (const st of q.statements) {
        total += q.pointsPerStatement;
        const key = `${q.id}:${st.id}`;
        if (tfAnswers[key] === st.answer) {
          earned += q.pointsPerStatement;
        } else {
          wrongCount += 1;
          hasWrong = true;
        }
      }
      if (hasWrong) wrongQuestionIds.push(q.id);
    }

    return {
      earned: roundQuarter(earned),
      total: roundQuarter(total),
      wrongCount,
      wrongQuestionIds,
    };
  }, [mcqQuestions, tfQuestions, mcqAnswers, tfAnswers]);

  const essayBreakdown = useMemo(() => {
    let earned = 0;
    let total = 0;
    for (const q of essayQuestions) {
      total += q.points;
      earned += essayGrades[q.id]?.score ?? 0;
    }
    return {
      earned: roundQuarter(earned),
      total: roundQuarter(total),
    };
  }, [essayQuestions, essayGrades]);

  const totalEarned = roundQuarter(objectiveBreakdown.earned + essayBreakdown.earned);

  const imperfectIds = useMemo(() => {
    if (!submitted) return [];
    return computeImperfectIds(visibleQuestions, mcqAnswers, tfAnswers, essayGrades);
  }, [submitted, visibleQuestions, mcqAnswers, tfAnswers, essayGrades]);

  const imperfectSet = useMemo(() => new Set(imperfectIds), [imperfectIds]);

  const reviewedImperfectCount = useMemo(
    () => imperfectIds.filter((id) => reviewedImperfectIds.has(id)).length,
    [imperfectIds, reviewedImperfectIds],
  );

  const isRetryLocked = submitted && !isHistoryReview && imperfectIds.length > 0 && reviewedImperfectCount < imperfectIds.length;
  const allImperfectReviewed =
    submitted && !isHistoryReview && imperfectIds.length > 0 && reviewedImperfectCount >= imperfectIds.length;

  useEffect(() => {
    onRetryLockChangeRef.current?.(isRetryLocked);
  }, [isRetryLocked]);

  useEffect(() => {
    return () => {
      onRetryLockChangeRef.current?.(false);
    };
  }, []);

  const displayedQuestionEntries = useMemo(() => {
    const entries = visibleQuestions.map((question, idx) => ({ question, number: idx + 1 }));
    if (submitted && showOnlyImperfect && imperfectIds.length > 0) {
      return entries.filter(({ question }) => imperfectSet.has(question.id));
    }
    return entries;
  }, [visibleQuestions, submitted, showOnlyImperfect, imperfectIds.length, imperfectSet]);

  const answeredCount = useMemo(() => {
    let count = 0;
    for (const q of mcqQuestions) {
      if (mcqAnswers[q.id] !== undefined) count += 1;
    }
    for (const q of tfQuestions) {
      const done = q.statements.every((st) => tfAnswers[`${q.id}:${st.id}`] !== undefined);
      if (done) count += 1;
    }
    for (const q of essayQuestions) {
      if (
        (essayAnswers[q.id] ?? '').trim().length > 0 ||
        (isMathSubject && Boolean(essayImages[q.id]))
      ) {
        count += 1;
      }
    }
    return count;
  }, [mcqQuestions, tfQuestions, essayQuestions, mcqAnswers, tfAnswers, essayAnswers, isMathSubject, essayImages]);

  const questionStatuses = useMemo(() => {
    return visibleQuestions.map((question, idx) => {
      const number = idx + 1;
      let status: 'unanswered' | 'partial' | 'answered' | 'correct' | 'wrong';

      if (!submitted) {
        if (question.kind === 'mcq') {
          status = mcqAnswers[question.id] !== undefined ? 'answered' : 'unanswered';
        } else if (question.kind === 'true-false') {
          const doneCount = question.statements.filter((st) => tfAnswers[`${question.id}:${st.id}`] !== undefined).length;
          if (doneCount === 0) status = 'unanswered';
          else if (doneCount === question.statements.length) status = 'answered';
          else status = 'partial';
        } else {
          const hasText = (essayAnswers[question.id] ?? '').trim().length > 0;
          const hasPhoto = isMathSubject && Boolean(essayImages[question.id]);
          status = hasText || hasPhoto ? 'answered' : 'unanswered';
        }
      } else {
        if (question.kind === 'mcq') {
          status = mcqAnswers[question.id] === question.answerIndex ? 'correct' : 'wrong';
        } else if (question.kind === 'true-false') {
          const rightCount = question.statements.filter((st) => tfAnswers[`${question.id}:${st.id}`] === st.answer).length;
          if (rightCount === question.statements.length) status = 'correct';
          else if (rightCount === 0) status = 'wrong';
          else status = 'partial';
        } else {
          const grade = essayGrades[question.id];
          const score = grade?.score ?? 0;
          const max = question.points;
          if (max > 0 && score >= max) status = 'correct';
          else if (score > 0) status = 'partial';
          else status = 'wrong';
        }
      }

      const statusLabel =
        status === 'unanswered'
          ? 'Chưa làm'
          : status === 'answered'
            ? 'Đã làm'
            : status === 'correct'
              ? 'Trọn điểm'
              : status === 'wrong'
                ? 'Chưa đúng'
                : submitted
                  ? 'Chưa trọn điểm'
                  : 'Đang làm dở';

      return { question, number, status, statusLabel };
    });
  }, [visibleQuestions, submitted, mcqAnswers, tfAnswers, essayAnswers, essayGrades, isMathSubject, essayImages]);

  const correctQuestionCount = useMemo(
    () => questionStatuses.filter((item) => item.status === 'correct').length,
    [questionStatuses],
  );

  function scrollAndHighlight(questionId: string) {
    const el = document.getElementById(`q-${questionId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setHighlightedId(questionId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedId((prev) => (prev === questionId ? null : prev));
      highlightTimerRef.current = null;
    }, 1500);
  }

  function jumpToQuestion(questionId: string) {
    setNavOpen(false);
    if (submitted && showOnlyImperfect && !imperfectSet.has(questionId)) {
      setShowOnlyImperfect(false);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          scrollAndHighlight(questionId);
        });
      });
      return;
    }
    scrollAndHighlight(questionId);
  }

  function handleStartReviewImperfect() {
    if (imperfectIds.length === 0) return;
    const targetId = imperfectIds.find((id) => !reviewedImperfectIds.has(id)) ?? imperfectIds[0];
    setShowOnlyImperfect(true);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        scrollAndHighlight(targetId);
      });
    });
  }

  function markImperfectReviewed(questionId: string) {
    setReviewedImperfectIds((prev) => {
      if (prev.has(questionId)) return prev;
      const next = new Set(prev);
      next.add(questionId);
      return next;
    });
  }

  function getNextUnreviewedId(currentId: string): string | null {
    if (imperfectIds.length === 0) return null;
    const currentIdx = imperfectIds.indexOf(currentId);
    const start = currentIdx >= 0 ? currentIdx + 1 : 0;
    for (let offset = 0; offset < imperfectIds.length; offset += 1) {
      const candidate = imperfectIds[(start + offset) % imperfectIds.length];
      if (candidate !== currentId && !reviewedImperfectIds.has(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  function scrollToTop() {
    setNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function jumpToResult() {
    setNavOpen(false);
    const el = document.getElementById('exam-result-banner');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function handleSubmit() {
    if (isHistoryReview) return;
    setNavOpen(false);
    setGrading(true);
    setTimerRunning(false);

    const nextGrades: Record<string, EssayGradeResult> = {};
    const hasAnyEssayContent = essayQuestions.some(
      (q) =>
        (essayAnswers[q.id] ?? '').trim().length > 0 ||
        (isMathSubject && Boolean(essayImages[q.id])),
    );

    if (essayQuestions.length > 0) {
      let batchResults: Record<string, EssayGradeResult> | null = null;

      if (hasAnyEssayContent) {
        try {
          const res = await fetch('/api/grade-essay', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              subjectId,
              examId: activeExam.id,
              items: essayQuestions.map((q) => ({
                questionId: q.id,
                studentAnswer: essayAnswers[q.id] ?? '',
                ...(isMathSubject && essayImages[q.id] ? { imageDataUrl: essayImages[q.id] } : {}),
              })),
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as { results?: Record<string, EssayGradeResult> };
            if (data && data.results && typeof data.results === 'object') {
              batchResults = data.results;
            }
          }
        } catch {
          // Fallback cleanly to local keyword grader per question
        }
      }

      for (const q of essayQuestions) {
        const studentAnswer = essayAnswers[q.id] ?? '';
        const hasPhoto = isMathSubject && Boolean(essayImages[q.id]);
        const graded = batchResults?.[q.id];
        if (graded) {
          nextGrades[q.id] = graded;
        } else if (!studentAnswer.trim() && hasPhoto) {
          nextGrades[q.id] = {
            score: 0,
            maxScore: q.points,
            method: 'keyword',
            feedback:
              'AI tạm không khả dụng nên chưa đọc được ảnh bài làm viết tay. Em hãy thử nộp lại sau ít phút hoặc gõ kết quả vào ô chữ nhé.',
            strengths: [],
            missingIdeas: q.rubric.map((r) => r.label),
            matchedKeywords: [],
          };
        } else {
          nextGrades[q.id] = gradeEssayByKeywords(studentAnswer, q);
        }
      }
    }

    const nextImperfectIds = computeImperfectIds(visibleQuestions, mcqAnswers, tfAnswers, nextGrades);

    setEssayGrades(nextGrades);
    setReviewedImperfectIds(new Set());
    setShowOnlyImperfect(false);
    setSubmitted(true);
    setGrading(false);

    if (!retryIds) {
      const essaySum = roundQuarter(essayQuestions.reduce((s, q) => s + (nextGrades[q.id]?.score ?? 0), 0));
      const finalScore = roundQuarter(objectiveBreakdown.earned + essaySum);
      const submittedAt = Date.now();
      const savedEssayImages = isMathSubject
        ? Object.fromEntries(
            essayQuestions
              .map((q) => [q.id, essayThumbs[q.id]] as const)
              .filter((entry): entry is readonly [string, string] => Boolean(entry[1])),
          )
        : {};
      onExamGraded?.(activeExam.id, finalScore, maxScore);
      onAttemptSaved?.({
        examId: activeExam.id,
        examTitle: activeExam.title,
        examSnapshot: activeExam,
        submittedAt,
        score: finalScore,
        maxScore,
        objectiveScore: objectiveBreakdown.earned,
        objectiveMax: objectiveBreakdown.total,
        essayScore: essaySum,
        essayMax: essayBreakdown.total,
        mcqAnswers: { ...mcqAnswers },
        tfAnswers: { ...tfAnswers },
        essayAnswers: { ...essayAnswers },
        ...(Object.keys(savedEssayImages).length > 0 ? { essayImages: savedEssayImages } : {}),
        essayGrades: nextGrades,
        imperfectIds: nextImperfectIds,
      });
    }

    window.requestAnimationFrame(() => {
      jumpToResult();
    });
  }

  function resetAll() {
    if (isHistoryReview || isRetryLocked) return;
    stopAllSpeech();
    setMcqAnswers({});
    setTfAnswers({});
    setEssayAnswers({});
    setEssayImages({});
    setEssayThumbs({});
    setEssayGrades({});
    setSubmitted(false);
    setRetryIds(null);
    setReviewedImperfectIds(new Set());
    setShowOnlyImperfect(false);
    setTimerRunning(false);
    setSecondsLeft(activeExam.durationMinutes * 60);
    setNavOpen(false);
    setHighlightedId(null);
  }

  function retryImperfectQuestions() {
    if (isHistoryReview || isRetryLocked) return;
    if (imperfectIds.length === 0) return;

    stopAllSpeech();
    const ids = new Set(imperfectIds);

    setMcqAnswers((prev) => {
      const next = { ...prev };
      ids.forEach((id) => delete next[id]);
      return next;
    });
    setTfAnswers((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(next)) {
        const qid = key.split(':')[0];
        if (ids.has(qid)) delete next[key];
      }
      return next;
    });
    setEssayGrades({});
    setSubmitted(false);
    setRetryIds(ids);
    setReviewedImperfectIds(new Set());
    setShowOnlyImperfect(false);
    setNavOpen(false);
    setHighlightedId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderReviewAckBar(questionId: string) {
    if (!submitted || isHistoryReview || !imperfectSet.has(questionId)) return null;
    const isReviewed = reviewedImperfectIds.has(questionId);
    const nextUnreviewedId = getNextUnreviewedId(questionId);

    return (
      <div className={`review-ack-bar ${isReviewed ? 'is-reviewed' : ''}`}>
        {!isReviewed ? (
          <button
            type="button"
            className="btn review-ack-btn"
            onClick={() => markImperfectReviewed(questionId)}
          >
            ✓ Đã xem giải thích
          </button>
        ) : (
          <span className="review-ack-badge" role="status">
            ✓ Đã hiểu giải thích
          </span>
        )}

        {nextUnreviewedId ? (
          <button
            type="button"
            className="btn btn-quiet review-next-btn"
            onClick={() => scrollAndHighlight(nextUnreviewedId)}
          >
            → Câu chưa trọn điểm tiếp theo
          </button>
        ) : isReviewed ? (
          <button
            type="button"
            className="btn btn-primary review-back-result-btn"
            onClick={jumpToResult}
          >
            ↑ Về bảng kết quả (Đã mở khóa làm lại)
          </button>
        ) : null}
      </div>
    );
  }

  const scorePct = maxScore > 0 ? Math.round((totalEarned / maxScore) * 100) : 0;

  return (
    <div className="exam-runner">
      {isHistoryReview && initialAttempt ? (
        <div className="history-review-banner" role="region" aria-label="Đang xem lại bài đã lưu">
          <div className="history-review-banner-text">
            <span className="study-pill">
              {initialAttempt.mode === 'sample' ? 'Đề minh họa' : 'Đề ngẫu nhiên'}
            </span>
            <strong>Đang xem lại bài làm lúc {formatAttemptDateTime(initialAttempt.submittedAt)}</strong>
          </div>
          {onExitHistoryReview ? (
            <button type="button" className="btn history-review-back-btn" onClick={onExitHistoryReview}>
              ← Quay lại
            </button>
          ) : null}
        </div>
      ) : null}

      <header className="exam-header-card">
        <div className="exam-header-meta">
          <span className="study-pill">{activeExam.sourceLabel}</span>
          <span className="study-pill study-pill-soft">
            {activeExam.durationMinutes} phút • Thang {formatScore(maxScore)} điểm
          </span>
          {essayQuestions.length > 0 ? (
            <span className={aiStatus.aiEnabled ? 'study-pill study-pill-ai' : 'study-pill study-pill-soft'}>
              {aiStatus.aiEnabled
                ? `Tự luận: AI chấm (${aiStatus.provider})`
                : 'Tự luận: Chấm so sánh từ khóa'}
            </span>
          ) : null}
        </div>
        <h2>{activeExam.title}</h2>
        <p className="exam-subtitle">{activeExam.subtitle}</p>

        {!isHistoryReview ? (
          <div className="exam-timer-row">
            <div className="exam-timer">
              <span className="exam-timer-clock">{formatTimer(secondsLeft)}</span>
              <button
                type="button"
                className="btn"
                disabled={submitted}
                onClick={() => setTimerRunning((prev) => !prev)}
              >
                {timerRunning ? 'Tạm dừng' : 'Bấm giờ'}
              </button>
              {secondsLeft !== activeExam.durationMinutes * 60 ? (
                <button
                  type="button"
                  className="btn btn-quiet"
                  disabled={submitted}
                  onClick={() => {
                    setTimerRunning(false);
                    setSecondsLeft(activeExam.durationMinutes * 60);
                  }}
                >
                  Đặt lại giờ
                </button>
              ) : null}
            </div>

            <div className="exam-count-status">
              Đã làm <strong>{answeredCount}/{visibleQuestions.length}</strong> câu
              {retryIds ? (
                <button type="button" className="btn btn-quiet" disabled={isRetryLocked} onClick={resetAll}>
                  Xem lại cả đề
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </header>

      {submitted ? (
        <section id="exam-result-banner" className="exam-result-banner" aria-live="polite">
          <div className="exam-score-circle">
            <strong>{formatScore(totalEarned)}</strong>
            <span>/ {formatScore(maxScore)} đ</span>
          </div>
          <div className="exam-result-info">
            <h3>
              {imperfectIds.length === 0
                ? 'Xuất sắc! Em đã đạt trọn điểm toàn bộ bài làm!'
                : scorePct >= 85
                  ? 'Tuyệt vời! Em đã làm bài rất vững!'
                  : scorePct >= 65
                    ? 'Khá tốt! Xem giải thích các câu chưa trọn điểm để đạt điểm tối đa nhé.'
                    : 'Cố gắng lên! Hãy đọc kỹ giải thích và đáp án mẫu bên dưới rồi làm lại.'}
            </h3>
            <p className="exam-result-breakdown">
              {objectiveBreakdown.total > 0 ? (
                <span>
                  Trắc nghiệm:{' '}
                  <strong>
                    {formatScore(objectiveBreakdown.earned)}/{formatScore(objectiveBreakdown.total)} đ
                  </strong>
                </span>
              ) : null}
              {essayBreakdown.total > 0 ? (
                <span>
                  Tự luận:{' '}
                  <strong>
                    {formatScore(essayBreakdown.earned)}/{formatScore(essayBreakdown.total)} đ
                  </strong>
                </span>
              ) : null}
              <span>
                Chưa trọn điểm: <strong>{imperfectIds.length} câu</strong>
              </span>
            </p>

            {imperfectIds.length > 0 ? (
              <div className="exam-filter-row" role="group" aria-label="Lọc câu hỏi sau khi chấm">
                <button
                  type="button"
                  className={`exam-filter-pill ${!showOnlyImperfect ? 'active' : ''}`}
                  aria-pressed={!showOnlyImperfect}
                  onClick={() => setShowOnlyImperfect(false)}
                >
                  Tất cả câu ({visibleQuestions.length})
                </button>
                <button
                  type="button"
                  className={`exam-filter-pill ${showOnlyImperfect ? 'active' : ''}`}
                  aria-pressed={showOnlyImperfect}
                  onClick={() => setShowOnlyImperfect(true)}
                >
                  {isHistoryReview
                    ? `Chỉ xem ${imperfectIds.length} câu chưa trọn điểm`
                    : `Chưa trọn điểm (${imperfectIds.length})`}
                </button>
              </div>
            ) : null}

            {!isHistoryReview ? (
              <>
                <div className="exam-result-actions">
                  {imperfectIds.length > 0 && isRetryLocked ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleStartReviewImperfect}
                    >
                      Xem {imperfectIds.length} câu chưa trọn điểm ({reviewedImperfectCount}/{imperfectIds.length} đã xem)
                    </button>
                  ) : null}

                  {onGenerateNewExam ? (
                    <button
                      type="button"
                      className={isRetryLocked ? 'btn' : 'btn btn-primary'}
                      disabled={isRetryLocked}
                      onClick={onGenerateNewExam}
                    >
                      🎲 Tạo đề ngẫu nhiên mới
                    </button>
                  ) : null}

                  <button
                    type="button"
                    className={isRetryLocked || onGenerateNewExam ? 'btn' : 'btn btn-primary'}
                    disabled={isRetryLocked}
                    onClick={resetAll}
                  >
                    Làm lại từ đầu
                  </button>

                  {imperfectIds.length > 0 ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={isRetryLocked}
                      onClick={retryImperfectQuestions}
                    >
                      Làm lại các câu chưa trọn điểm
                    </button>
                  ) : null}
                </div>

                {isRetryLocked ? (
                  <p className="review-gate-note is-locked">
                    Xem giải thích và bấm &ldquo;Đã xem giải thích&rdquo; ở cả {imperfectIds.length} câu chưa trọn điểm để
                    mở khóa làm lại ({reviewedImperfectCount}/{imperfectIds.length}).
                  </p>
                ) : allImperfectReviewed ? (
                  <p className="review-gate-note is-unlocked">
                    ✓ Đã xem đủ giải thích! Em có thể làm lại để đạt điểm tối đa.
                  </p>
                ) : null}
              </>
            ) : (
              <div className="exam-result-actions">
                {onStartNewExamFromHistory ? (
                  <button type="button" className="btn btn-primary" onClick={onStartNewExamFromHistory}>
                    Quay lại làm đề mới
                  </button>
                ) : null}
                {onExitHistoryReview ? (
                  <button
                    type="button"
                    className={onStartNewExamFromHistory ? 'btn' : 'btn btn-primary'}
                    onClick={onExitHistoryReview}
                  >
                    ← Quay lại lịch sử
                  </button>
                ) : null}
              </div>
            )}
          </div>
        </section>
      ) : null}

      <div className="exam-question-list">
        {displayedQuestionEntries.map(({ question, number }) => {
          const isImperfect = submitted && imperfectSet.has(question.id);
          const isReviewed = reviewedImperfectIds.has(question.id);

          if (question.kind === 'mcq') {
            const chosen = mcqAnswers[question.id];
            const isCorrect = submitted && chosen === question.answerIndex;
            const isWrong = submitted && chosen !== question.answerIndex;

            return (
              <article
                key={question.id}
                id={`q-${question.id}`}
                className={`question-card ${isCorrect ? 'is-correct' : ''} ${isWrong ? 'is-wrong' : ''} ${
                  isImperfect && isReviewed ? 'is-reviewed' : ''
                } ${highlightedId === question.id ? 'is-jump-highlight' : ''}`}
              >
                <div className="question-head">
                  <span className="question-badge">Câu {number}</span>
                  <div className="question-head-right">
                    <span className="question-points">{formatScore(question.points)} điểm</span>
                    <SpeakButton
                      compact
                      text={stripSpeechMarkers(question.prompt)}
                      lang={promptLang}
                      ariaLabel={`Nghe câu ${number}`}
                    />
                  </div>
                </div>

                {question.passage ? (
                  <div className="question-passage">
                    <div className="question-passage-head">
                      {question.passage.title ? <strong>{question.passage.title}</strong> : <span>Đoạn đọc</span>}
                      <SpeakButton
                        text={stripSpeechMarkers(
                          [question.passage.title ?? '', question.passage.content].filter(Boolean).join('. '),
                        )}
                        lang={promptLang}
                        label="Nghe đoạn"
                        className="passage-speak-btn"
                      />
                    </div>
                    <p>
                      <RichText text={question.passage.content} />
                    </p>
                  </div>
                ) : null}

                <p className="question-prompt">
                  <RichText text={question.prompt} />
                </p>

                {question.image ? (
                  <figure className="study-figure question-figure">
                    <img src={question.image.src} alt={question.image.alt} loading="lazy" />
                    {question.image.caption ? <figcaption>{question.image.caption}</figcaption> : null}
                  </figure>
                ) : null}

                <div className="mcq-options">
                  {question.options.map((opt, optIdx) => {
                    const selected = chosen === optIdx;
                    let stateClass = '';
                    if (submitted) {
                      if (optIdx === question.answerIndex) stateClass = 'opt-correct';
                      else if (selected) stateClass = 'opt-wrong';
                    } else if (selected) {
                      stateClass = 'opt-selected';
                    }
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        disabled={submitted}
                        className={`mcq-option ${stateClass}`}
                        onClick={() => setMcqAnswers((prev) => ({ ...prev, [question.id]: optIdx }))}
                      >
                        <span className="mcq-letter">{OPTION_LETTERS[optIdx]}</span>
                        <span className="mcq-text">
                          <RichText text={opt} />
                        </span>
                      </button>
                    );
                  })}
                </div>

                {submitted ? (
                  <div className={isWrong ? 'question-feedback wrong' : 'question-feedback correct'}>
                    <div className="question-feedback-main">
                      <div className="question-feedback-body">
                        <strong>
                          {isWrong
                            ? chosen === undefined
                              ? `Chưa chọn — Đáp án đúng: ${OPTION_LETTERS[question.answerIndex]}.`
                              : `Chưa đúng — Đáp án đúng là ${OPTION_LETTERS[question.answerIndex]}.`
                            : 'Chính xác!'}
                        </strong>{' '}
                        <span>{question.explanation}</span>
                      </div>
                      <SpeakButton
                        compact
                        text={stripSpeechMarkers(question.explanation)}
                        lang="vi"
                        ariaLabel={`Nghe giải thích câu ${number}`}
                      />
                    </div>
                    {renderReviewAckBar(question.id)}
                  </div>
                ) : null}
              </article>
            );
          }

          if (question.kind === 'true-false') {
            const tfSpeechText = stripSpeechMarkers(
              [
                question.prompt,
                ...question.statements.map((st, sIdx) => `${String.fromCharCode(97 + sIdx)}. ${st.text}`),
              ].join('. '),
            );

            return (
              <article
                key={question.id}
                id={`q-${question.id}`}
                className={`question-card ${submitted ? (isImperfect ? 'is-wrong' : 'is-correct') : ''} ${
                  isImperfect && isReviewed ? 'is-reviewed' : ''
                } ${highlightedId === question.id ? 'is-jump-highlight' : ''}`}
              >
                <div className="question-head">
                  <span className="question-badge">Câu {number} • Đúng / Sai</span>
                  <div className="question-head-right">
                    <span className="question-points">
                      {formatScore(question.statements.length * question.pointsPerStatement)} điểm
                    </span>
                    <SpeakButton
                      compact
                      text={tfSpeechText}
                      lang={promptLang}
                      ariaLabel={`Nghe câu ${number}`}
                    />
                  </div>
                </div>

                {question.passage ? (
                  <div className="question-passage">
                    <div className="question-passage-head">
                      {question.passage.title ? <strong>{question.passage.title}</strong> : <span>Đoạn đọc</span>}
                      <SpeakButton
                        text={stripSpeechMarkers(
                          [question.passage.title ?? '', question.passage.content].filter(Boolean).join('. '),
                        )}
                        lang={promptLang}
                        label="Nghe đoạn"
                        className="passage-speak-btn"
                      />
                    </div>
                    <p>
                      <RichText text={question.passage.content} />
                    </p>
                  </div>
                ) : null}

                <p className="question-prompt">
                  <RichText text={question.prompt} />
                </p>

                <div className="tf-list">
                  {question.statements.map((st, sIdx) => {
                    const key = `${question.id}:${st.id}`;
                    const val = tfAnswers[key];
                    const isCorrect = submitted && val === st.answer;
                    const isWrong = submitted && val !== st.answer;
                    return (
                      <div key={st.id} className={`tf-row ${isCorrect ? 'is-correct' : ''} ${isWrong ? 'is-wrong' : ''}`}>
                        <div className="tf-main">
                          <span className="tf-text">
                            <strong>{String.fromCharCode(97 + sIdx)})</strong> <RichText text={st.text} />
                          </span>
                          <div className="tf-buttons">
                            <button
                              type="button"
                              disabled={submitted}
                              className={`tf-btn ${val === true ? 'selected' : ''} ${
                                submitted && st.answer === true ? 'correct' : ''
                              }`}
                              onClick={() => setTfAnswers((prev) => ({ ...prev, [key]: true }))}
                            >
                              Đúng
                            </button>
                            <button
                              type="button"
                              disabled={submitted}
                              className={`tf-btn ${val === false ? 'selected' : ''} ${
                                submitted && st.answer === false ? 'correct' : ''
                              }`}
                              onClick={() => setTfAnswers((prev) => ({ ...prev, [key]: false }))}
                            >
                              Sai
                            </button>
                          </div>
                        </div>
                        {submitted ? (
                          <div className={isWrong ? 'tf-explain wrong' : 'tf-explain correct'}>
                            <p>
                              <strong>{isWrong ? `Đáp án: ${st.answer ? 'Đúng' : 'Sai'} —` : 'Đúng!'}</strong>{' '}
                              {st.explanation}
                            </p>
                            <SpeakButton
                              compact
                              text={stripSpeechMarkers(st.explanation)}
                              lang="vi"
                              ariaLabel={`Nghe giải thích ý ${String.fromCharCode(97 + sIdx)}`}
                            />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {renderReviewAckBar(question.id)}
              </article>
            );
          }

          // Essay question
          const answerText = essayAnswers[question.id] ?? '';
          const grade = essayGrades[question.id];
          const hintOpen = Boolean(openHints[question.id]);

          return (
            <article
              key={question.id}
              id={`q-${question.id}`}
              className={`question-card essay-card ${submitted ? (isImperfect ? 'is-wrong' : 'is-correct') : ''} ${
                isImperfect && isReviewed ? 'is-reviewed' : ''
              } ${highlightedId === question.id ? 'is-jump-highlight' : ''}`}
            >
              <div className="question-head">
                <span className="question-badge essay-badge">Câu {number} • Tự luận</span>
                <div className="question-head-right">
                  <span className="question-points">{formatScore(question.points)} điểm</span>
                  <SpeakButton
                    compact
                    text={stripSpeechMarkers(question.prompt)}
                    lang={promptLang}
                    ariaLabel={`Nghe đề câu ${number}`}
                  />
                </div>
              </div>

              {question.passage ? (
                <div className="question-passage">
                  <div className="question-passage-head">
                    {question.passage.title ? <strong>{question.passage.title}</strong> : <span>Đoạn đọc</span>}
                    <SpeakButton
                      text={stripSpeechMarkers(
                        [question.passage.title ?? '', question.passage.content].filter(Boolean).join('. '),
                      )}
                      lang={promptLang}
                      label="Nghe đoạn"
                      className="passage-speak-btn"
                    />
                  </div>
                  <p>
                    <RichText text={question.passage.content} />
                  </p>
                </div>
              ) : null}

              <p className="question-prompt">
                <RichText text={question.prompt} />
              </p>

              {question.image ? (
                <figure className="study-figure question-figure">
                  <img src={question.image.src} alt={question.image.alt} loading="lazy" />
                  {question.image.caption ? <figcaption>{question.image.caption}</figcaption> : null}
                </figure>
              ) : null}

              {!submitted ? (
                <div className="essay-toolbar">
                  <VoiceInputButton
                    lang={promptLang}
                    disabled={submitted}
                    onTranscript={(spoken) =>
                      setEssayAnswers((prev) => {
                        const existing = (prev[question.id] ?? '').trim();
                        const next = existing ? `${existing} ${spoken}` : spoken;
                        return { ...prev, [question.id]: next };
                      })
                    }
                  />
                  {question.hint ? (
                    <button
                      type="button"
                      className="btn btn-quiet essay-hint-btn"
                      onClick={() => setOpenHints((prev) => ({ ...prev, [question.id]: !prev[question.id] }))}
                    >
                      {hintOpen ? 'Ẩn gợi ý' : '💡 Gợi ý ý chính'}
                    </button>
                  ) : null}
                </div>
              ) : null}

              {question.hint && !submitted && hintOpen ? <p className="essay-hint">{question.hint}</p> : null}

              {isMathSubject ? (
                <MathPhotoInput
                  disabled={submitted}
                  imageDataUrl={essayImages[question.id]}
                  onChange={(uploadDataUrl, thumbDataUrl) => {
                    setEssayImages((prev) => {
                      if (!uploadDataUrl) {
                        const next = { ...prev };
                        delete next[question.id];
                        return next;
                      }
                      return { ...prev, [question.id]: uploadDataUrl };
                    });
                    setEssayThumbs((prev) => {
                      if (!thumbDataUrl) {
                        const next = { ...prev };
                        delete next[question.id];
                        return next;
                      }
                      return { ...prev, [question.id]: thumbDataUrl };
                    });
                  }}
                />
              ) : null}

              <textarea
                className="essay-textarea"
                rows={5}
                disabled={submitted}
                placeholder={
                  isMathSubject
                    ? 'Hoặc gõ lời giải / kết quả vào đây (có thể nộp chỉ bằng ảnh chụp bài làm viết tay ở trên)...'
                    : 'Nhập hoặc bấm 🎙️ Nói câu trả lời của em vào đây (nêu đủ các ý chính và từ khóa quan trọng)...'
                }
                value={answerText}
                onChange={(e) => setEssayAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))}
              />

              {submitted && grade ? (
                <div className="essay-grade-box">
                  <div className="essay-grade-head">
                    <strong className="essay-grade-score">
                      Điểm tự luận: {formatScore(grade.score)} / {formatScore(grade.maxScore)} điểm
                    </strong>
                    <span className={grade.method === 'ai' ? 'study-pill study-pill-ai' : 'study-pill study-pill-soft'}>
                      {grade.method === 'ai' ? `AI chấm (${grade.provider ?? 'Free AI'})` : 'So sánh từ khóa'}
                    </span>
                  </div>
                  {grade.recognizedText?.trim() ? (
                    <div className="essay-recognized-box">
                      <span className="essay-recognized-title">AI đọc từ ảnh bài làm:</span>
                      <p className="essay-recognized-text">{grade.recognizedText.trim()}</p>
                    </div>
                  ) : null}
                  <div className="essay-feedback-row">
                    <p className="essay-grade-feedback">{grade.feedback}</p>
                    <SpeakButton
                      compact
                      text={stripSpeechMarkers(grade.feedback)}
                      lang="vi"
                      ariaLabel="Nghe nhận xét tự luận"
                    />
                  </div>

                  {grade.strengths.length > 0 ? (
                    <div className="essay-criteria-group">
                      <span className="criteria-title ok">Ý chính đã nêu đúng:</span>
                      <div className="criteria-chips">
                        {grade.strengths.map((item, i) => (
                          <span key={i} className="criteria-chip ok">
                            ✓ {item}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {grade.missingIdeas.length > 0 ? (
                    <div className="essay-criteria-group">
                      <span className="criteria-title miss">Ý cần bổ sung:</span>
                      <div className="criteria-chips">
                        {grade.missingIdeas.map((item, i) => (
                          <span key={i} className="criteria-chip miss">
                            + {item}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {grade.method === 'keyword' && grade.matchedKeywords.length > 0 ? (
                    <p className="essay-matched-kw">
                      Từ khóa khớp đáp án: <strong>{grade.matchedKeywords.join(', ')}</strong>
                    </p>
                  ) : null}

                  {grade.improvedAnswer?.trim() ? (
                    <div className="essay-improved-box">
                      <div className="essay-improved-head">
                        <strong className="essay-improved-title">✨ Bài sửa gợi ý (từ bài làm của em)</strong>
                        <SpeakButton
                          text={stripSpeechMarkers(grade.improvedAnswer.trim())}
                          lang={subjectId === 'tieng-anh' ? 'en' : 'vi'}
                          label="Nghe bài sửa"
                          compact
                        />
                      </div>
                      <p className="essay-improved-text">
                        <RichText text={grade.improvedAnswer.trim()} />
                      </p>
                    </div>
                  ) : null}

                  <details className="sample-answer-box" open>
                    <summary>Đáp án mẫu tham khảo</summary>
                    <div className="sample-answer-content">
                      <div className="sample-answer-actions">
                        <SpeakButton
                          text={stripSpeechMarkers(question.sampleAnswer)}
                          lang="vi"
                          label="Nghe đáp án mẫu"
                        />
                      </div>
                      <p>
                        <RichText text={question.sampleAnswer} />
                      </p>
                      {question.sampleTable ? (
                        <div className="study-table-wrap">
                          <table className="study-table">
                            <thead>
                              <tr>
                                {question.sampleTable.headers.map((h, i) => (
                                  <th key={i}>{h}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {question.sampleTable.rows.map((row, rIdx) => (
                                <tr key={rIdx}>
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx}>
                                      <RichText text={cell} />
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                    </div>
                  </details>

                  {renderReviewAckBar(question.id)}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      {navOpen ? (
        <div className="exam-qnav-backdrop no-print" aria-hidden="true" onClick={() => setNavOpen(false)} />
      ) : null}

      <nav className="exam-bottom-nav no-print" aria-label="Điều hướng câu hỏi và nộp bài">
        <div className="exam-bottom-nav-inner">
          {navOpen ? (
            <div id="exam-qnav-panel" className="exam-qnav-panel" role="region" aria-label="Danh sách câu hỏi">
              <div className="exam-qnav-head">
                <div className="exam-qnav-title-wrap">
                  <strong>
                    Danh sách câu (
                    {submitted
                      ? `${correctQuestionCount}/${visibleQuestions.length} trọn điểm`
                      : `${answeredCount}/${visibleQuestions.length}`}
                    )
                  </strong>
                  <div className="exam-qnav-legend" aria-label="Chú thích trạng thái câu hỏi">
                    {!submitted ? (
                      <>
                        <span className="exam-qnav-legend-item">
                          <i className="exam-qnav-dot status-unanswered" aria-hidden="true" /> Chưa làm
                        </span>
                        {tfQuestions.length > 0 ? (
                          <span className="exam-qnav-legend-item">
                            <i className="exam-qnav-dot status-partial" aria-hidden="true" /> Một phần
                          </span>
                        ) : null}
                        <span className="exam-qnav-legend-item">
                          <i className="exam-qnav-dot status-answered" aria-hidden="true" /> Đã làm
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="exam-qnav-legend-item">
                          <i className="exam-qnav-dot status-correct" aria-hidden="true" /> Trọn điểm
                        </span>
                        <span className="exam-qnav-legend-item">
                          <i className="exam-qnav-dot status-partial" aria-hidden="true" /> Một phần
                        </span>
                        <span className="exam-qnav-legend-item">
                          <i className="exam-qnav-dot status-wrong" aria-hidden="true" /> Sai
                        </span>
                      </>
                    )}
                    {essayQuestions.length > 0 ? (
                      <span className="exam-qnav-legend-item">
                        <span className="exam-qnav-legend-tl" aria-hidden="true">
                          TL
                        </span>{' '}
                        Tự luận
                      </span>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  className="exam-qnav-close"
                  aria-label="Đóng danh sách câu hỏi"
                  onClick={() => setNavOpen(false)}
                >
                  ✕
                </button>
              </div>

              <div className="exam-qnav-grid">
                {questionStatuses.map(({ question, number, status, statusLabel }) => {
                  const isEssay = question.kind === 'essay';
                  const isHiddenByFilter = submitted && showOnlyImperfect && !imperfectSet.has(question.id);
                  const isReviewedItem = submitted && !isHistoryReview && reviewedImperfectIds.has(question.id);
                  const label = `Câu ${number}${isEssay ? ' (Tự luận)' : ''} — ${statusLabel}${
                    isReviewedItem ? ' (Đã xem giải thích)' : ''
                  }`;
                  return (
                    <button
                      key={question.id}
                      type="button"
                      className={`exam-qnav-item status-${status} ${isEssay ? 'is-essay' : ''} ${
                        isHiddenByFilter ? 'is-filtered-out' : ''
                      } ${isReviewedItem ? 'is-reviewed-item' : ''}`}
                      aria-label={label}
                      title={label}
                      onClick={() => jumpToQuestion(question.id)}
                    >
                      <span>{number}</span>
                      {isEssay ? (
                        <span className="exam-qnav-essay-badge" aria-hidden="true">
                          TL
                        </span>
                      ) : null}
                      {isReviewedItem ? (
                        <span className="exam-qnav-reviewed-mark" aria-hidden="true">
                          ✓
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="exam-bottom-bar">
            <button
              type="button"
              className={`exam-bottom-toggle ${navOpen ? 'is-open' : ''}`}
              aria-expanded={navOpen}
              aria-controls="exam-qnav-panel"
              aria-label={
                submitted
                  ? `Danh sách câu hỏi, ${correctQuestionCount} trên ${visibleQuestions.length} câu trọn điểm`
                  : `Danh sách câu hỏi, đã làm ${answeredCount} trên ${visibleQuestions.length} câu`
              }
              onClick={() => setNavOpen((prev) => !prev)}
            >
              <span className="exam-bottom-toggle-icon" aria-hidden="true">
                ☰
              </span>
              <span className="exam-bottom-toggle-label">
                <span className="label-full">Danh sách câu</span>
                <span className="label-short">DS câu</span> (
                {submitted ? `${correctQuestionCount}/${visibleQuestions.length}` : `${answeredCount}/${visibleQuestions.length}`}
                )
              </span>
              <span className="exam-bottom-chevron" aria-hidden="true">
                {navOpen ? '▾' : '▴'}
              </span>
            </button>

            <button
              type="button"
              className="exam-bottom-top"
              aria-label="Lên đầu trang"
              title="Lên đầu trang"
              onClick={scrollToTop}
            >
              <span aria-hidden="true">↑</span>
              <span className="exam-bottom-top-text">Lên đầu</span>
            </button>

            {!submitted ? (
              <button
                type="button"
                className="btn btn-primary exam-bottom-submit"
                disabled={grading}
                onClick={handleSubmit}
              >
                {grading ? 'Đang chấm...' : 'Nộp bài'}
              </button>
            ) : (
              <button
                type="button"
                className={`exam-score-pill ${scorePct >= 80 ? 'is-good' : scorePct >= 50 ? 'is-mid' : 'is-low'}`}
                aria-label={`Điểm ${formatScore(totalEarned)} trên ${formatScore(maxScore)}, bấm để xem bảng kết quả`}
                title="Xem bảng kết quả"
                onClick={jumpToResult}
              >
                <strong>
                  {formatScore(totalEarned)}/{formatScore(maxScore)}đ
                </strong>
              </button>
            )}
          </div>
        </div>
      </nav>
    </div>
  );
}
