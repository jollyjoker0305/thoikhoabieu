'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Poster } from '@/components/poster';
import { SiteNav } from '@/components/site-nav';
import { loadChecklistMemory, starterChecklist, visibleChecklist } from '@/lib/checklist';
import { studySubjects } from '@/lib/study-data';
import type { ScheduleDoc } from '@/lib/types';

export function HomeScene({ schedule }: { schedule: ScheduleDoc }) {
  const posterRef = useRef<HTMLDivElement>(null);

  return (
    <div className="page scene-page">
      <header className="app-bar">
        <SiteNav current="home" />
      </header>
      <main className="scene">
        <h1>Lớp 6A01</h1>
        <div className="scene-grid">
          <section className="scene-card scene-card-wide scene-study-hero" aria-label="Ôn tập cuối học kì I">
            <Link href="/on-tap" className="scene-card-foot scene-study-head scene-study-hero-link">
              <h2>Ôn tập cuối học kì I</h2>
              <span className="scene-study-cta">Học ngay →</span>
            </Link>
            <div className="scene-study-preview">
              <p>9 môn khối 6: Kiến thức từ khóa, đề minh họa và luyện đề mới có giải thích chi tiết.</p>
              <div className="scene-study-chips">
                {studySubjects.map((sub) => (
                  <Link
                    key={sub.id}
                    href={`/on-tap/${sub.id}`}
                    className="scene-study-chip"
                    style={{
                      ['--chip-accent' as string]: sub.accent,
                      ['--chip-soft' as string]: sub.accentSoft,
                    }}
                  >
                    <span aria-hidden="true">{sub.icon}</span>
                    <span>{sub.shortName}</span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
          <Link href="/thu-ho" className="scene-card scene-card-wide scene-thu-ho-card">
            <div className="scene-card-foot">
              <h2>Thu hộ Toán TA</h2>
              <span className="scene-study-cta">Quét mã QR →</span>
            </div>
            <p className="scene-thu-ho-meta">46 học sinh • 120.000đ/tháng • Quét mã VietQR</p>
          </Link>
          <Link href="/thoi-khoa-bieu" className="scene-card">
            <div className="scene-card-foot">
              <h2>Thời khóa biểu</h2>
              <span>Mở</span>
            </div>
            <div className="scene-preview" aria-hidden="true">
              <div className="poster-wrap scene-poster-wrap">
                <Poster
                  doc={schedule}
                  admin={false}
                  selection={null}
                  hover={null}
                  canvasRef={posterRef}
                  onCanvasPointerDown={() => {}}
                  onBlockPointerDown={() => {}}
                  onSelect={() => {}}
                  onCellPointerDown={() => {}}
                />
              </div>
            </div>
          </Link>
          <Link href="/bang" className="scene-card">
            <div className="scene-card-foot">
              <h2>Danh sách việc</h2>
              <span>Mở</span>
            </div>
            <ChecklistPreview />
          </Link>
        </div>
      </main>
    </div>
  );
}

function ChecklistPreview() {
  const [lines, setLines] = useState(() =>
    starterChecklist.slice(0, 5).map((item) => ({ id: item.id, text: item.text, done: false })),
  );

  useEffect(() => {
    const memory = loadChecklistMemory();
    const done = new Set(memory.done);
    setLines(
      visibleChecklist(memory)
        .slice(0, 5)
        .map((item) => ({
          id: item.id,
          text: memory.overrides[item.id] ?? item.text,
          done: done.has(item.id),
        })),
    );
  }, []);

  return (
    <div className="scene-list-preview" aria-hidden="true">
      {lines.length === 0 ? <p>Danh sách trống</p> : null}
      {lines.map((line) => (
        <div className={line.done ? 'scene-line done' : 'scene-line'} key={line.id}>
          <span />
          <p>{line.text}</p>
        </div>
      ))}
    </div>
  );
}
