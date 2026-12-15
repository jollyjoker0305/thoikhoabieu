'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { RichText } from '@/components/rich-text';
import { SpeakButton, VoiceInputButton, stopAllSpeech, stripSpeechMarkers } from '@/components/voice-controls';
import { gradeEssayByKeywords, roundQuarter } from '@/lib/essay-grader';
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

export function ExamRunner({
  subjectId,
  exam,
  aiStatus,
  onExamGraded,
  onGenerateNewExam,
}: {
  subjectId: SubjectId;
  exam: StudyExam;
  aiStatus: { aiEnabled: boolean; provider: string | null };
  onExamGraded: (examId: string, score: number, maxScore: number) => void;
  onGenerateNewExam?: () => void;
}) {
  const promptLang = subjectId === 'tieng-anh' ? 'en' : 'vi';
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({});
  const [tfAnswers, setTfAnswers] = useState<Record<string, boolean>>({});
  const [essayAnswers, setEssayAnswers] = useState<Record<string, string>>({});
  const [openHints, setOpenHints] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [grading, setGrading] = useState(false);
  const [essayGrades, setEssayGrades] = useState<Record<string, EssayGradeResult>>({});
  const [retryIds, setRetryIds] = useState<Set<string> | null>(null);
  const [timerRunning, setTimerRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(exam.durationMinutes * 60);
  const [navOpen, setNavOpen] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    stopAllSpeech();
    setMcqAnswers({});
    setTfAnswers({});
    setEssayAnswers({});
    setOpenHints({});
    setSubmitted(false);
    setGrading(false);
    setEssayGrades({});
    setRetryIds(null);
    setTimerRunning(false);
    setSecondsLeft(exam.durationMinutes * 60);
    setNavOpen(false);
    setHighlightedId(null);
  }, [exam.id, exam.durationMinutes]);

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
    if (!timerRunning || submitted) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, submitted]);

  const visibleQuestions = useMemo(() => {
    if (!retryIds) return exam.questions;
    return exam.questions.filter((q) => retryIds.has(q.id));
  }, [exam.questions, retryIds]);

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
      if ((essayAnswers[q.id] ?? '').trim().length > 0) count += 1;
    }
    return count;
  }, [mcqQuestions, tfQuestions, essayQuestions, mcqAnswers, tfAnswers, essayAnswers]);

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
          status = (essayAnswers[question.id] ?? '').trim().length > 0 ? 'answered' : 'unanswered';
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
          const max = grade?.maxScore ?? question.points;
          if (max > 0 && score >= max * 0.8) status = 'correct';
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
              ? 'Đúng'
              : status === 'wrong'
                ? 'Chưa đúng'
                : submitted
                  ? 'Đúng một phần'
                  : 'Đang làm dở';

      return { question, number, status, statusLabel };
    });
  }, [visibleQuestions, submitted, mcqAnswers, tfAnswers, essayAnswers, essayGrades]);

  const correctQuestionCount = useMemo(
    () => questionStatuses.filter((item) => item.status === 'correct').length,
    [questionStatuses],
  );

  function jumpToQuestion(questionId: string) {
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
    setNavOpen(false);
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
    setNavOpen(false);
    setGrading(true);
    setTimerRunning(false);

    const nextGrades: Record<string, EssayGradeResult> = {};
    await Promise.all(
      essayQuestions.map(async (q) => {
        const studentAnswer = essayAnswers[q.id] ?? '';
        if (!studentAnswer.trim()) {
          nextGrades[q.id] = gradeEssayByKeywords('', q);
          return;
        }
        try {
          const res = await fetch('/api/grade-essay', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              subjectId,
              examId: exam.id,
              questionId: q.id,
              studentAnswer,
            }),
          });
          if (res.ok) {
            nextGrades[q.id] = (await res.json()) as EssayGradeResult;
            return;
          }
        } catch {
          // Fallback cleanly to local keyword grader
        }
        nextGrades[q.id] = gradeEssayByKeywords(studentAnswer, q);
      }),
    );

    setEssayGrades(nextGrades);
    setSubmitted(true);
    setGrading(false);

    if (!retryIds) {
      const essaySum = essayQuestions.reduce((s, q) => s + (nextGrades[q.id]?.score ?? 0), 0);
      const finalScore = roundQuarter(objectiveBreakdown.earned + essaySum);
      onExamGraded(exam.id, finalScore, maxScore);
    }
  }

  function resetAll() {
    setMcqAnswers({});
    setTfAnswers({});
    setEssayAnswers({});
    setEssayGrades({});
    setSubmitted(false);
    setRetryIds(null);
    setTimerRunning(false);
    setSecondsLeft(exam.durationMinutes * 60);
    setNavOpen(false);
    setHighlightedId(null);
  }

  function retryWrongQuestions() {
    const wrongEssayIds = essayQuestions
      .filter((q) => (essayGrades[q.id]?.score ?? 0) < q.points * 0.8)
      .map((q) => q.id);
    const ids = new Set([...objectiveBreakdown.wrongQuestionIds, ...wrongEssayIds]);
    if (ids.size === 0) return;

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
    setNavOpen(false);
    setHighlightedId(null);
  }

  const scorePct = maxScore > 0 ? Math.round((totalEarned / maxScore) * 100) : 0;

  return (
    <div className="exam-runner">
      <header className="exam-header-card">
        <div className="exam-header-meta">
          <span className="study-pill">{exam.sourceLabel}</span>
          <span className="study-pill study-pill-soft">
            {exam.durationMinutes} phút • Thang {formatScore(maxScore)} điểm
          </span>
          {essayQuestions.length > 0 ? (
            <span className={aiStatus.aiEnabled ? 'study-pill study-pill-ai' : 'study-pill study-pill-soft'}>
              {aiStatus.aiEnabled
                ? `Tự luận: AI miễn phí (${aiStatus.provider}) + Từ khóa`
                : 'Tự luận: Chấm so sánh từ khóa'}
            </span>
          ) : null}
        </div>
        <h2>{exam.title}</h2>
        <p className="exam-subtitle">{exam.subtitle}</p>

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
            {secondsLeft !== exam.durationMinutes * 60 ? (
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => {
                  setTimerRunning(false);
                  setSecondsLeft(exam.durationMinutes * 60);
                }}
              >
                Đặt lại giờ
              </button>
            ) : null}
          </div>

          <div className="exam-count-status">
            Đã làm <strong>{answeredCount}/{visibleQuestions.length}</strong> câu
            {retryIds ? (
              <button type="button" className="btn btn-quiet" onClick={resetAll}>
                Xem lại cả đề
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {submitted ? (
        <section id="exam-result-banner" className="exam-result-banner" aria-live="polite">
          <div className="exam-score-circle">
            <strong>{formatScore(totalEarned)}</strong>
            <span>/ {formatScore(maxScore)} đ</span>
          </div>
          <div className="exam-result-info">
            <h3>
              {scorePct >= 85
                ? 'Tuyệt vời! Em đã làm bài rất vững!'
                : scorePct >= 65
                  ? 'Khá tốt! Xem giải thích các câu sai để đạt điểm tối đa nhé.'
                  : 'Cố gắng lên! Hãy đọc kỹ giải thích và đáp án mẫu bên dưới rồi làm lại.'}
            </h3>
            <p className="exam-result-breakdown">
              {objectiveBreakdown.total > 0 ? (
                <span>
                  Trắc nghiệm: <strong>{formatScore(objectiveBreakdown.earned)}/{formatScore(objectiveBreakdown.total)} đ</strong>
                </span>
              ) : null}
              {essayBreakdown.total > 0 ? (
                <span>
                  Tự luận: <strong>{formatScore(essayBreakdown.earned)}/{formatScore(essayBreakdown.total)} đ</strong>
                </span>
              ) : null}
            </p>
            <div className="exam-result-actions">
              {onGenerateNewExam ? (
                <button type="button" className="btn btn-primary" onClick={onGenerateNewExam}>
                  🎲 Tạo đề ngẫu nhiên mới
                </button>
              ) : null}
              <button type="button" className={onGenerateNewExam ? 'btn' : 'btn btn-primary'} onClick={resetAll}>
                Làm lại từ đầu
              </button>
              {objectiveBreakdown.wrongQuestionIds.length > 0 ||
              essayQuestions.some((q) => (essayGrades[q.id]?.score ?? 0) < q.points * 0.8) ? (
                <button type="button" className="btn" onClick={retryWrongQuestions}>
                  Làm lại các câu chưa đúng
                </button>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      <div className="exam-question-list">
        {visibleQuestions.map((question, idx) => {
          const number = idx + 1;
          if (question.kind === 'mcq') {
            const chosen = mcqAnswers[question.id];
            const isCorrect = submitted && chosen === question.answerIndex;
            const isWrong = submitted && chosen !== question.answerIndex;

            return (
              <article
                key={question.id}
                id={`q-${question.id}`}
                className={`question-card ${isCorrect ? 'is-correct' : ''} ${isWrong ? 'is-wrong' : ''} ${
                  highlightedId === question.id ? 'is-jump-highlight' : ''
                }`}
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
                className={`question-card ${highlightedId === question.id ? 'is-jump-highlight' : ''}`}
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
              className={`question-card essay-card ${highlightedId === question.id ? 'is-jump-highlight' : ''}`}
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

              <textarea
                className="essay-textarea"
                rows={5}
                disabled={submitted}
                placeholder="Nhập hoặc bấm 🎙️ Nói câu trả lời của em vào đây (nêu đủ các ý chính và từ khóa quan trọng)..."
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

                  {grade.matchedKeywords.length > 0 ? (
                    <p className="essay-matched-kw">
                      Từ khóa khớp đáp án: <strong>{grade.matchedKeywords.join(', ')}</strong>
                    </p>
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
                      ? `${correctQuestionCount}/${visibleQuestions.length} đúng`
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
                          <i className="exam-qnav-dot status-correct" aria-hidden="true" /> Đúng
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
                  const label = `Câu ${number}${isEssay ? ' (Tự luận)' : ''} — ${statusLabel}`;
                  return (
                    <button
                      key={question.id}
                      type="button"
                      className={`exam-qnav-item status-${status} ${isEssay ? 'is-essay' : ''}`}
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
                  ? `Danh sách câu hỏi, ${correctQuestionCount} trên ${visibleQuestions.length} câu đúng`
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
