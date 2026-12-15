'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { SiteNav } from '@/components/site-nav';
import { getPoolStats } from '@/lib/exam-generator';
import { examSchedule, studySubjects } from '@/lib/study-data';
import { emptyStudyProgress, loadStudyProgress, type StudyProgress } from '@/lib/study-progress';

function formatScore(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
}

export function StudyHub() {
  const [progress, setProgress] = useState<StudyProgress>(emptyStudyProgress);
  const [showSchedule, setShowSchedule] = useState(true);

  useEffect(() => {
    setProgress(loadStudyProgress());
  }, []);

  const masteredSet = new Set(progress.mastered);

  return (
    <div className="page scene-page">
      <header className="app-bar no-print">
        <SiteNav current="study" />
      </header>

      <main className="study-hub">
        <section className="study-hero">
          <div>
            <span className="study-pill">Đề cương cuối học kì I • Khối 6</span>
            <h1>Ôn tập tương tác lớp 6A01</h1>
            <p>
              Chọn môn học để nghe đọc kiến thức trọng tâm (có che từ khóa tự nhớ), làm đề minh họa từ đề cương, và
              luyện đề ngẫu nhiên mới với nhập giọng nói tự luận và giải thích từng câu sai.
            </p>
          </div>
          <div className="study-hero-modes">
            <div className="study-mode-chip">
              <strong>1. Kiến thức + Nghe đọc 🔊</strong>
              <span>Câu ngắn, che từ khóa, bấm nghe trên mọi máy</span>
            </div>
            <div className="study-mode-chip">
              <strong>2. Đề minh họa + Nói tự luận 🎙️</strong>
              <span>Ghi âm trả lời, chấm tự luận bằng từ khóa / AI</span>
            </div>
            <div className="study-mode-chip">
              <strong>3. Luyện đề ngẫu nhiên 🎲</strong>
              <span>Rút đề mới chuẩn cấu trúc, giải thích từng câu</span>
            </div>
          </div>
        </section>

        <section className="study-schedule-card">
          <div className="study-schedule-head">
            <h2>Lịch kiểm tra cuối học kì I (2026 – 2027)</h2>
            <button type="button" className="btn btn-quiet" onClick={() => setShowSchedule((prev) => !prev)}>
              {showSchedule ? 'Thu gọn' : 'Mở rộng'}
            </button>
          </div>
          {showSchedule ? (
            <div className="study-schedule-grid">
              {examSchedule.map((entry) => (
                <div key={`${entry.day}-${entry.date}`} className="schedule-slot">
                  <div className="schedule-slot-date">
                    <strong>{entry.day}</strong>
                    <span>{entry.date}</span>
                  </div>
                  <div className="schedule-slot-info">
                    <p>{entry.subjects}</p>
                    <small>{entry.duration}</small>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        <section className="subject-grid" aria-label="Danh sách môn ôn tập">
          {studySubjects.map((subject) => {
            const totalPoints = subject.knowledge.reduce((sum, sec) => sum + sec.points.length, 0);
            const donePoints = subject.knowledge.reduce(
              (sum, sec) => sum + sec.points.filter((p) => masteredSet.has(p.id)).length,
              0,
            );
            const pct = totalPoints > 0 ? Math.round((donePoints / totalPoints) * 100) : 0;
            const sampleRec = progress.bestExams[subject.sampleExam.id];
            const poolStats = getPoolStats(subject);

            const randomPrefix = `${subject.id}-random-`;
            const randomRecords = Object.entries(progress.bestExams)
              .filter(([id]) => id.startsWith(randomPrefix))
              .map(([, rec]) => rec);
            const legacyPracticeRecords = subject.practiceExams
              .map((ex) => progress.bestExams[ex.id])
              .filter((rec): rec is NonNullable<typeof rec> => Boolean(rec));
            const practiceBest = [...randomRecords, ...legacyPracticeRecords].sort(
              (a, b) => b.score / b.maxScore - a.score / a.maxScore,
            )[0];

            return (
              <Link
                key={subject.id}
                href={`/on-tap/${subject.id}`}
                className="subject-card"
                style={{ ['--subject-accent' as string]: subject.accent, ['--subject-soft' as string]: subject.accentSoft }}
              >
                <div className="subject-card-top">
                  <span className="subject-icon" aria-hidden="true">
                    {subject.icon}
                  </span>
                  <span className="subject-date">{subject.examSchedule}</span>
                </div>
                <h3>{subject.name}</h3>
                <p className="subject-scope">{subject.scope}</p>

                <div className="subject-progress">
                  <div className="subject-progress-row">
                    <span>Kiến thức: {donePoints}/{totalPoints} ý</span>
                    <strong>{pct}%</strong>
                  </div>
                  <div className="study-progress-bar">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                </div>

                <div className="subject-card-foot">
                  <span className="subject-score-chip">
                    Đề mẫu: {sampleRec ? `${formatScore(sampleRec.score)}/${formatScore(sampleRec.maxScore)}` : 'Chưa làm'}
                  </span>
                  <span className="subject-score-chip">
                    Đề mới:{' '}
                    {practiceBest
                      ? `${formatScore(practiceBest.score)}/${formatScore(practiceBest.maxScore)}`
                      : `Kho ${poolStats.totalPool} câu`}
                  </span>
                </div>
              </Link>
            );
          })}
        </section>
      </main>
    </div>
  );
}
