'use client';

import { useRef } from 'react';
import Link from 'next/link';
import { Poster } from '@/components/poster';
import { SiteNav } from '@/components/site-nav';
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
          <Link href="/thoi-khoa-bieu" className="scene-card scene-card-wide">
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
          <Link href="/thu-ho" className="scene-card scene-card-wide">
            <div className="scene-card-foot">
              <h2>Thu hộ tiền vệ sinh</h2>
              <span>Mở</span>
            </div>
            <div className="scene-study-preview">
              <p>Lớp 6A01 • 47 học sinh • Đồng mức 53.192đ / học sinh. Chọn tên để lấy mã VietQR tự động.</p>
            </div>
          </Link>
        </div>
      </main>
    </div>
  );
}
