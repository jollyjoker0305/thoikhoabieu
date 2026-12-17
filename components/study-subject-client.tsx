'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ExamRunner, type ExamAttemptPayload } from '@/components/exam-runner';
import { KnowledgeView } from '@/components/knowledge-view';
import { SiteNav } from '@/components/site-nav';
import { stopAllSpeech } from '@/components/voice-controls';
import { generateRandomExam, getPoolStats } from '@/lib/exam-generator';
import { studySubjects } from '@/lib/study-data';
import {
  MAX_ATTEMPTS,
  deleteExamAttempt,
  emptyStudyProgress,
  formatAttemptDateTime,
  loadStudyProgress,
  saveExamAttempt,
  saveStudyProgress,
  type ExamAttemptRecord,
  type StudyProgress,
} from '@/lib/study-progress';
import { setupSilentRetryListeners, syncStudyHistorySilently } from '@/lib/study-sync';
import type { StudyExam, SubjectStudy } from '@/lib/study-types';

type StudyMode = 'knowledge' | 'sample' | 'practice' | 'history';

const HISTORY_PAGE_SIZE = 30;

function getPaginationItems(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const pages = new Set<number>([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  if (currentPage <= 3) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  }
  if (currentPage >= totalPages - 2) {
    pages.add(totalPages - 3);
    pages.add(totalPages - 2);
    pages.add(totalPages - 1);
  }
  const sorted = Array.from(pages)
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);

  const items: Array<number | 'ellipsis'> = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const page = sorted[i];
    if (i > 0 && page - sorted[i - 1] > 1) {
      items.push('ellipsis');
    }
    items.push(page);
  }
  return items;
}

function formatScore(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
}

function clearAttemptQueryParam() {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has('attempt')) return;
  url.searchParams.delete('attempt');
  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(null, '', nextUrl);
}

export function StudySubjectClient({ subject }: { subject: SubjectStudy }) {
  const [mode, setMode] = useState<StudyMode>('knowledge');
  const [randomExam, setRandomExam] = useState<StudyExam | null>(null);
  const [rollCount, setRollCount] = useState(0);
  const [progress, setProgress] = useState<StudyProgress>(emptyStudyProgress);
  const [reviewingAttempt, setReviewingAttempt] = useState<ExamAttemptRecord | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [practiceRetryLocked, setPracticeRetryLocked] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ aiEnabled: boolean; provider: string | null }>({
    aiEnabled: false,
    provider: null,
  });
  const practiceTopRef = useRef<HTMLDivElement | null>(null);
  const historyTopRef = useRef<HTMLElement | null>(null);

  const poolStats = useMemo(() => getPoolStats(subject), [subject]);

  const poolSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (poolStats.mcqDraw > 0 || poolStats.mcqPool > 0) {
      parts.push(`${poolStats.mcqPool} câu trắc nghiệm (rút ${poolStats.mcqDraw})`);
    }
    if (poolStats.trueFalseDraw > 0 || poolStats.trueFalsePool > 0) {
      parts.push(`${poolStats.trueFalsePool} câu Đúng/Sai (rút ${poolStats.trueFalseDraw})`);
    }
    if (poolStats.essayDraw > 0 || poolStats.essayPool > 0) {
      parts.push(`${poolStats.essayPool} câu tự luận (rút ${poolStats.essayDraw})`);
    }
    return parts.join(', ');
  }, [poolStats]);

  const subjectAttempts = useMemo(
    () => progress.attempts.filter((attempt) => attempt.subjectId === subject.id),
    [progress.attempts, subject.id],
  );

  const totalHistoryPages = Math.max(1, Math.ceil(subjectAttempts.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(Math.max(1, historyPage), totalHistoryPages);

  useEffect(() => {
    if (historyPage !== safeHistoryPage) {
      setHistoryPage(safeHistoryPage);
    }
  }, [historyPage, safeHistoryPage]);

  const paginatedSubjectAttempts = useMemo(() => {
    const start = (safeHistoryPage - 1) * HISTORY_PAGE_SIZE;
    return subjectAttempts.slice(start, start + HISTORY_PAGE_SIZE);
  }, [subjectAttempts, safeHistoryPage]);

  const historyRangeStart =
    subjectAttempts.length === 0 ? 0 : (safeHistoryPage - 1) * HISTORY_PAGE_SIZE + 1;
  const historyRangeEnd = Math.min(
    subjectAttempts.length,
    (safeHistoryPage - 1) * HISTORY_PAGE_SIZE + paginatedSubjectAttempts.length,
  );
  const historyPaginationItems = useMemo(
    () => getPaginationItems(safeHistoryPage, totalHistoryPages),
    [safeHistoryPage, totalHistoryPages],
  );

  useEffect(() => {
    stopAllSpeech();
    setRandomExam(null);
    setRollCount(0);
    setPracticeRetryLocked(false);
    setHistoryPage(1);

    const loaded = loadStudyProgress();
    setProgress(loaded);

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const attemptId = params.get('attempt');
      if (attemptId) {
        const matched = loaded.attempts.find(
          (item) => item.id === attemptId && item.subjectId === subject.id,
        );
        if (matched) {
          setMode('history');
          setReviewingAttempt(matched);
          return;
        }
      }
    }

    setReviewingAttempt(null);
  }, [subject.id]);

  useEffect(() => {
    if (mode === 'practice' && !randomExam) {
      setRandomExam(generateRandomExam(subject));
      setRollCount(1);
    }
  }, [mode, randomExam, subject]);

  useEffect(() => {
    void syncStudyHistorySilently();
    return setupSilentRetryListeners();
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/grade-essay')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { aiEnabled?: boolean; provider?: string | null } | null) => {
        if (active && data) {
          setAiStatus({ aiEnabled: Boolean(data.aiEnabled), provider: data.provider ?? null });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const masteredIds = new Set(progress.mastered);

  function switchMode(nextMode: StudyMode) {
    stopAllSpeech();
    if (nextMode !== 'practice') {
      setPracticeRetryLocked(false);
    }
    if (nextMode !== 'history') {
      setReviewingAttempt(null);
      clearAttemptQueryParam();
    }
    if (nextMode === 'practice' && !randomExam) {
      setRandomExam(generateRandomExam(subject));
      setRollCount(1);
    }
    setMode(nextMode);
  }

  function handleRollNewExam() {
    if (practiceRetryLocked) return;
    stopAllSpeech();
    setRandomExam(generateRandomExam(subject));
    setRollCount((n) => n + 1);
    practiceTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function toggleMastered(pointId: string) {
    setProgress((prev) => {
      const exists = prev.mastered.includes(pointId);
      const next: StudyProgress = {
        ...prev,
        mastered: exists ? prev.mastered.filter((id) => id !== pointId) : [...prev.mastered, pointId],
      };
      saveStudyProgress(next);
      return next;
    });
  }

  function handleAttemptSaved(payload: ExamAttemptPayload, examMode: 'sample' | 'practice') {
    const attempt: ExamAttemptRecord = {
      id: `${subject.id}-${examMode}-${payload.submittedAt}-${Math.random().toString(36).slice(2, 7)}`,
      subjectId: subject.id,
      examId: payload.examId,
      examTitle: payload.examTitle,
      mode: examMode,
      submittedAt: payload.submittedAt,
      score: payload.score,
      maxScore: payload.maxScore,
      objectiveScore: payload.objectiveScore,
      objectiveMax: payload.objectiveMax,
      essayScore: payload.essayScore,
      essayMax: payload.essayMax,
      examSnapshot: payload.examSnapshot,
      mcqAnswers: payload.mcqAnswers,
      tfAnswers: payload.tfAnswers,
      essayAnswers: payload.essayAnswers,
      ...(payload.essayImages ? { essayImages: payload.essayImages } : {}),
      essayGrades: payload.essayGrades,
      imperfectIds: payload.imperfectIds,
    };
    const next = saveExamAttempt(attempt);
    setProgress(next);
    setHistoryPage(1);
  }

  function handleHistoryPageChange(nextPage: number) {
    const clamped = Math.min(Math.max(1, nextPage), totalHistoryPages);
    if (clamped === safeHistoryPage) return;
    setHistoryPage(clamped);
    historyTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleOpenAttempt(attempt: ExamAttemptRecord) {
    stopAllSpeech();
    setReviewingAttempt(attempt);
    setMode('history');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleDeleteAttempt(attemptId: string) {
    const next = deleteExamAttempt(attemptId);
    setProgress(next);
    if (reviewingAttempt?.id === attemptId) {
      setReviewingAttempt(null);
      clearAttemptQueryParam();
    }
  }

  function handleExitHistoryReview() {
    stopAllSpeech();
    setReviewingAttempt(null);
    clearAttemptQueryParam();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleStartNewExamFromHistory() {
    stopAllSpeech();
    setReviewingAttempt(null);
    clearAttemptQueryParam();
    setRandomExam(generateRandomExam(subject));
    setRollCount((n) => n + 1);
    setMode('practice');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="page scene-page">
      <header className="app-bar no-print">
        <SiteNav current="study" />
        <Link href="/on-tap" className="btn btn-quiet app-bar-back">
          ← Tất cả môn
        </Link>
      </header>

      <main
        className="study-subject-page"
        style={{ ['--subject-accent' as string]: subject.accent, ['--subject-soft' as string]: subject.accentSoft }}
      >
        <nav className="subject-switcher" aria-label="Chuyển môn học">
          {studySubjects.map((item) => (
            <Link
              key={item.id}
              href={`/on-tap/${item.id}`}
              className={item.id === subject.id ? 'subject-tab active' : 'subject-tab'}
            >
              <span aria-hidden="true">{item.icon}</span> {item.shortName}
            </Link>
          ))}
        </nav>

        <section className="subject-banner">
          <div className="subject-banner-title">
            <span className="subject-icon large" aria-hidden="true">
              {subject.icon}
            </span>
            <div className="subject-banner-text">
              <h1>{subject.name}</h1>
              <p>
                <strong>Lịch thi:</strong> {subject.examSchedule} • <strong>Phạm vi:</strong> {subject.scope}
              </p>
            </div>
          </div>

          <div className="study-mode-tabs" role="tablist" aria-label="Chế độ ôn tập">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'knowledge'}
              className={mode === 'knowledge' ? 'mode-tab active' : 'mode-tab'}
              onClick={() => switchMode('knowledge')}
            >
              <strong>1. Kiến thức trọng tâm</strong>
              <span>Nghe đọc &amp; che từ khóa</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'sample'}
              className={mode === 'sample' ? 'mode-tab active' : 'mode-tab'}
              onClick={() => switchMode('sample')}
            >
              <strong>2. Đề minh họa</strong>
              <span>Đề chuẩn trong đề cương</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'practice'}
              className={mode === 'practice' ? 'mode-tab active' : 'mode-tab'}
              onClick={() => switchMode('practice')}
            >
              <strong>3. Luyện đề mới</strong>
              <span>Ngẫu nhiên từ kho {poolStats.totalPool} câu</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'history'}
              className={mode === 'history' ? 'mode-tab active' : 'mode-tab'}
              onClick={() => {
                setReviewingAttempt(null);
                clearAttemptQueryParam();
                switchMode('history');
              }}
            >
              <strong>4. Lịch sử làm bài ({subjectAttempts.length})</strong>
              <span>{subjectAttempts.length > 0 ? 'Xem lại bài & giải thích' : 'Chưa có bài làm lưu'}</span>
            </button>
          </div>
        </section>

        {mode === 'knowledge' ? (
          <KnowledgeView
            subjectId={subject.id}
            sections={subject.knowledge}
            masteredIds={masteredIds}
            onToggleMastered={toggleMastered}
          />
        ) : null}

        {mode === 'sample' ? (
          <ExamRunner
            subjectId={subject.id}
            exam={subject.sampleExam}
            aiStatus={aiStatus}
            onAttemptSaved={(payload) => handleAttemptSaved(payload, 'sample')}
          />
        ) : null}

        {mode === 'practice' && randomExam ? (
          <div className="practice-wrapper" ref={practiceTopRef}>
            <div className="random-exam-bar">
              <div className="random-exam-info">
                <strong>🎲 Kho đề ngẫu nhiên (lần rút #{rollCount})</strong>
                <p>Ngẫu nhiên từ kho {poolSummaryText}</p>
              </div>
              <button
                type="button"
                className="btn btn-primary random-roll-btn"
                disabled={practiceRetryLocked}
                title={
                  practiceRetryLocked
                    ? 'Xem đủ giải thích các câu chưa trọn điểm để mở khóa tạo đề mới'
                    : undefined
                }
                onClick={handleRollNewExam}
              >
                🎲 Tạo đề ngẫu nhiên mới
              </button>
            </div>

            <ExamRunner
              subjectId={subject.id}
              exam={randomExam}
              aiStatus={aiStatus}
              onAttemptSaved={(payload) => handleAttemptSaved(payload, 'practice')}
              onGenerateNewExam={handleRollNewExam}
              onRetryLockChange={setPracticeRetryLocked}
            />
          </div>
        ) : null}

        {mode === 'history' ? (
          reviewingAttempt ? (
            <ExamRunner
              key={reviewingAttempt.id}
              subjectId={subject.id}
              exam={reviewingAttempt.examSnapshot}
              aiStatus={aiStatus}
              initialAttempt={reviewingAttempt}
              onExitHistoryReview={handleExitHistoryReview}
              onStartNewExamFromHistory={handleStartNewExamFromHistory}
            />
          ) : (
            <section className="history-panel" ref={historyTopRef} aria-label="Lịch sử làm bài môn học">
              <div className="history-panel-head">
                <div>
                  <h2>Lịch sử làm bài ({subjectAttempts.length})</h2>
                  <p>
                    Mỗi lần nộp bài hoàn chỉnh sẽ được lưu tự động trên máy này (tối đa{' '}
                    {MAX_ATTEMPTS.toLocaleString('vi-VN')} bài gần nhất).
                  </p>
                </div>
              </div>

              {subjectAttempts.length === 0 ? (
                <div className="history-empty-state">
                  <p>
                    Chưa có bài làm nào được lưu cho môn <strong>{subject.name}</strong>.
                  </p>
                  <div className="history-empty-actions">
                    <button type="button" className="btn btn-primary" onClick={() => switchMode('sample')}>
                      Làm đề minh họa
                    </button>
                    <button type="button" className="btn" onClick={() => switchMode('practice')}>
                      🎲 Luyện đề ngẫu nhiên
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="history-range-bar">
                    <span className="history-range-text">
                      Hiển thị {historyRangeStart}–{historyRangeEnd} / {subjectAttempts.length} lần làm bài
                    </span>
                    {totalHistoryPages > 1 ? (
                      <span className="history-page-indicator">
                        Trang {safeHistoryPage} / {totalHistoryPages}
                      </span>
                    ) : null}
                  </div>

                  <div className="history-list">
                    {paginatedSubjectAttempts.map((attempt) => {
                      const pct = attempt.maxScore > 0 ? Math.round((attempt.score / attempt.maxScore) * 100) : 0;
                      const scoreTone = pct >= 80 ? 'is-good' : pct >= 50 ? 'is-mid' : 'is-low';
                      return (
                        <article key={attempt.id} className="history-card">
                          <div className="history-card-main">
                            <div className="history-card-top">
                              <span
                                className={
                                  attempt.mode === 'sample' ? 'study-pill' : 'study-pill study-pill-soft'
                                }
                              >
                                {attempt.mode === 'sample' ? 'Đề minh họa' : 'Đề ngẫu nhiên'}
                              </span>
                              <span className="history-time">{formatAttemptDateTime(attempt.submittedAt)}</span>
                            </div>

                            <h3 className="history-card-title">{attempt.examTitle}</h3>

                            <div className="history-card-meta">
                              <span className={`history-score-badge ${scoreTone}`}>
                                {formatScore(attempt.score)}/{formatScore(attempt.maxScore)} đ
                              </span>
                              {attempt.objectiveMax > 0 ? (
                                <span className="history-meta-chip">
                                  TN: {formatScore(attempt.objectiveScore)}/{formatScore(attempt.objectiveMax)} đ
                                </span>
                              ) : null}
                              {attempt.essayMax > 0 ? (
                                <span className="history-meta-chip">
                                  TL: {formatScore(attempt.essayScore)}/{formatScore(attempt.essayMax)} đ
                                </span>
                              ) : null}
                              <span
                                className={
                                  attempt.imperfectIds.length === 0
                                    ? 'history-meta-chip is-perfect'
                                    : 'history-meta-chip is-imperfect'
                                }
                              >
                                {attempt.imperfectIds.length === 0
                                  ? '✓ Trọn điểm'
                                  : `${attempt.imperfectIds.length} câu chưa trọn điểm`}
                              </span>
                            </div>
                          </div>

                          <div className="history-card-actions">
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => handleOpenAttempt(attempt)}
                            >
                              Xem lại bài
                            </button>
                            <button
                              type="button"
                              className="btn btn-quiet history-delete-btn"
                              aria-label={`Xóa bài làm lúc ${formatAttemptDateTime(attempt.submittedAt)}`}
                              onClick={() => handleDeleteAttempt(attempt.id)}
                            >
                              Xóa
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {totalHistoryPages > 1 ? (
                    <nav className="history-pagination" aria-label="Phân trang lịch sử làm bài">
                      <button
                        type="button"
                        className="btn history-page-btn"
                        disabled={safeHistoryPage <= 1}
                        onClick={() => handleHistoryPageChange(safeHistoryPage - 1)}
                      >
                        ← Trang trước
                      </button>

                      <div className="history-page-jumps" aria-label="Chọn trang">
                        {historyPaginationItems.map((item, idx) =>
                          item === 'ellipsis' ? (
                            <span key={`ellipsis-${idx}`} className="history-page-ellipsis" aria-hidden="true">
                              …
                            </span>
                          ) : (
                            <button
                              key={item}
                              type="button"
                              className={
                                item === safeHistoryPage
                                  ? 'btn history-page-num is-active'
                                  : 'btn history-page-num'
                              }
                              aria-current={item === safeHistoryPage ? 'page' : undefined}
                              onClick={() => handleHistoryPageChange(item)}
                            >
                              {item}
                            </button>
                          ),
                        )}
                      </div>

                      <span className="history-page-status" aria-live="polite">
                        Trang {safeHistoryPage} / {totalHistoryPages}
                      </span>

                      <button
                        type="button"
                        className="btn history-page-btn"
                        disabled={safeHistoryPage >= totalHistoryPages}
                        onClick={() => handleHistoryPageChange(safeHistoryPage + 1)}
                      >
                        Trang sau →
                      </button>
                    </nav>
                  ) : null}
                </>
              )}
            </section>
          )
        ) : null}
      </main>
    </div>
  );
}
