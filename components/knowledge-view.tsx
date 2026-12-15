'use client';

import { useState } from 'react';
import { RichText } from '@/components/rich-text';
import { SpeakButton, stripSpeechMarkers, type SpeechLang } from '@/components/voice-controls';
import type { KnowledgeSection, SubjectId } from '@/lib/study-types';

const VIETNAMESE_DIACRITIC_RE =
  /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;

function resolvePointLang(text: string, subjectId?: SubjectId): SpeechLang {
  if (subjectId !== 'tieng-anh') return 'vi';
  return VIETNAMESE_DIACRITIC_RE.test(text) ? 'vi' : 'en';
}

export function KnowledgeView({
  subjectId,
  sections,
  masteredIds,
  onToggleMastered,
}: {
  subjectId?: SubjectId;
  sections: KnowledgeSection[];
  masteredIds: Set<string>;
  onToggleMastered: (pointId: string) => void;
}) {
  const [hideKeywords, setHideKeywords] = useState(false);
  const [onlyUnmastered, setOnlyUnmastered] = useState(false);
  const [quizKey, setQuizKey] = useState(0);

  const totalPoints = sections.reduce((sum, sec) => sum + sec.points.length, 0);
  const masteredCount = sections.reduce(
    (sum, sec) => sum + sec.points.filter((p) => masteredIds.has(p.id)).length,
    0,
  );
  const progressPct = totalPoints > 0 ? Math.round((masteredCount / totalPoints) * 100) : 0;

  return (
    <div className="study-knowledge">
      <div className="study-toolbar">
        <div className="study-progress-wrap">
          <div className="study-progress-label">
            <strong>
              Đã thuộc {masteredCount}/{totalPoints} ý trọng tâm ({progressPct}%)
            </strong>
          </div>
          <div className="study-progress-bar" aria-hidden="true">
            <span style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        <div className="study-toolbar-actions">
          <button
            type="button"
            className={hideKeywords ? 'btn btn-primary' : 'btn'}
            onClick={() => {
              setHideKeywords((prev) => !prev);
              setQuizKey((k) => k + 1);
            }}
          >
            {hideKeywords ? 'Đang che từ khóa (Bấm để hiện)' : 'Che từ khóa để tự ôn'}
          </button>
          <button
            type="button"
            className={onlyUnmastered ? 'btn btn-primary' : 'btn'}
            onClick={() => setOnlyUnmastered((prev) => !prev)}
          >
            {onlyUnmastered ? 'Đang lọc: Chưa thuộc' : 'Chỉ xem ý chưa thuộc'}
          </button>
        </div>
      </div>

      {hideKeywords ? (
        <p className="study-tip-banner">
          Mẹo tự ôn: Nhẩm lại các từ khóa bị che màu xanh rồi <strong>bấm vào ô • • •</strong> để kiểm tra xem mình đã nhớ đúng chưa!
        </p>
      ) : null}

      <div className="study-sections" key={quizKey}>
        {sections.map((section) => {
          const visiblePoints = onlyUnmastered
            ? section.points.filter((p) => !masteredIds.has(p.id))
            : section.points;

          if (onlyUnmastered && visiblePoints.length === 0) {
            return null;
          }

          const sectionSpeechText = stripSpeechMarkers(
            [
              section.title,
              section.summary ?? '',
              ...visiblePoints.map((p) => (p.note ? `${p.text}. ${p.note}` : p.text)),
            ]
              .filter(Boolean)
              .join('. '),
          );
          const sectionLang = resolvePointLang(sectionSpeechText, subjectId);

          return (
            <article key={section.id} className="study-card">
              <header className="study-card-head">
                <div className="study-card-head-main">
                  <h3>{section.title}</h3>
                  {section.summary ? <p>{section.summary}</p> : null}
                </div>
                <SpeakButton
                  text={sectionSpeechText}
                  lang={sectionLang}
                  label="Nghe cả mục"
                  className="section-speak-btn"
                />
              </header>

              <ul className="study-point-list">
                {visiblePoints.map((point) => {
                  const isDone = masteredIds.has(point.id);
                  const pointSpeechText = stripSpeechMarkers(
                    point.note ? `${point.text}. ${point.note}` : point.text,
                  );
                  const pointLang = resolvePointLang(pointSpeechText, subjectId);

                  return (
                    <li key={point.id} className={isDone ? 'study-point done' : 'study-point'}>
                      <label className="study-point-check" title="Đánh dấu đã nhớ">
                        <input
                          type="checkbox"
                          checked={isDone}
                          onChange={() => onToggleMastered(point.id)}
                          aria-label="Đã nhớ ý này"
                        />
                        <span className="study-point-body">
                          <span className="study-point-text">
                            <RichText text={point.text} hideKeywords={hideKeywords} />
                          </span>
                          {point.note ? (
                            <span className="study-point-note">
                              <RichText text={point.note} hideKeywords={hideKeywords} />
                            </span>
                          ) : null}
                        </span>
                      </label>
                      <SpeakButton
                        compact
                        text={pointSpeechText}
                        lang={pointLang}
                        className="point-speak-btn"
                        ariaLabel="Nghe ý kiến thức này"
                      />
                    </li>
                  );
                })}
              </ul>

              {section.table ? (
                <div className="study-table-wrap">
                  {section.table.caption ? <p className="study-table-caption">{section.table.caption}</p> : null}
                  <table className="study-table">
                    <thead>
                      <tr>
                        {section.table.headers.map((header, idx) => (
                          <th key={idx}>{header}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {section.table.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx}>
                              <RichText text={cell} hideKeywords={hideKeywords} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {section.image ? (
                <figure className="study-figure">
                  <img src={section.image.src} alt={section.image.alt} loading="lazy" />
                  {section.image.caption ? <figcaption>{section.image.caption}</figcaption> : null}
                </figure>
              ) : null}
            </article>
          );
        })}

        {onlyUnmastered && masteredCount === totalPoints ? (
          <div className="study-empty-state">
            <strong>Xuất sắc!</strong> Em đã đánh dấu thuộc hết toàn bộ kiến thức trọng tâm của môn này. Hãy chuyển sang làm Đề minh họa hoặc Luyện đề mới nhé!
          </div>
        ) : null}
      </div>
    </div>
  );
}
