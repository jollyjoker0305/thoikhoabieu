'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ExamRunner } from '@/components/exam-runner';
import { KnowledgeView } from '@/components/knowledge-view';
import { SiteNav } from '@/components/site-nav';
import { stopAllSpeech } from '@/components/voice-controls';
import { generateRandomExam, getPoolStats } from '@/lib/exam-generator';
import { studySubjects } from '@/lib/study-data';
import {
  emptyStudyProgress,
  loadStudyProgress,
  recordExamScore,
  saveStudyProgress,
  type StudyProgress,
} from '@/lib/study-progress';
import type { StudyExam, SubjectStudy } from '@/lib/study-types';

type StudyMode = 'knowledge' | 'sample' | 'practice';

export function StudySubjectClient({ subject }: { subject: SubjectStudy }) {
  const [mode, setMode] = useState<StudyMode>('knowledge');
  const [randomExam, setRandomExam] = useState<StudyExam | null>(null);
  const [rollCount, setRollCount] = useState(0);
  const [progress, setProgress] = useState<StudyProgress>(emptyStudyProgress);
  const [aiStatus, setAiStatus] = useState<{ aiEnabled: boolean; provider: string | null }>({
    aiEnabled: false,
    provider: null,
  });
  const practiceTopRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    setProgress(loadStudyProgress());
  }, []);

  useEffect(() => {
    setRandomExam(null);
    setRollCount(0);
    stopAllSpeech();
  }, [subject.id]);

  useEffect(() => {
    if (mode === 'practice' && !randomExam) {
      setRandomExam(generateRandomExam(subject));
      setRollCount(1);
    }
  }, [mode, randomExam, subject]);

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
    if (nextMode === 'practice' && !randomExam) {
      setRandomExam(generateRandomExam(subject));
      setRollCount(1);
    }
    setMode(nextMode);
  }

  function handleRollNewExam() {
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

  function handleExamGraded(examId: string, score: number, maxScore: number) {
    const next = recordExamScore(examId, score, maxScore);
    setProgress(next);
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
            onExamGraded={handleExamGraded}
          />
        ) : null}

        {mode === 'practice' && randomExam ? (
          <div className="practice-wrapper" ref={practiceTopRef}>
            <div className="random-exam-bar">
              <div className="random-exam-info">
                <strong>🎲 Kho đề ngẫu nhiên (lần rút #{rollCount})</strong>
                <p>Ngẫu nhiên từ kho {poolSummaryText}</p>
              </div>
              <button type="button" className="btn btn-primary random-roll-btn" onClick={handleRollNewExam}>
                🎲 Tạo đề ngẫu nhiên mới
              </button>
            </div>

            <ExamRunner
              subjectId={subject.id}
              exam={randomExam}
              aiStatus={aiStatus}
              onExamGraded={handleExamGraded}
              onGenerateNewExam={handleRollNewExam}
            />
          </div>
        ) : null}
      </main>
    </div>
  );
}
