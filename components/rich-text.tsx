'use client';

import { Fragment, useState } from 'react';

type Token =
  | { type: 'text'; value: string }
  | { type: 'kw'; value: string }
  | { type: 'ul'; value: string }
  | { type: 'bold'; value: string };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const regex = /\[\[([^\]]+)\]\]|__([^_]+)__|\*\*([^*]+)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      tokens.push({ type: 'kw', value: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ type: 'ul', value: match[2] });
    } else if (match[3] !== undefined) {
      tokens.push({ type: 'bold', value: match[3] });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return tokens;
}

export function RichText({
  text,
  hideKeywords = false,
  revealAll = false,
}: {
  text: string;
  hideKeywords?: boolean;
  revealAll?: boolean;
}) {
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const lines = text.split('\n');

  let kwCounter = 0;
  return (
    <>
      {lines.map((line, lineIdx) => {
        const tokens = tokenize(line);
        return (
          <Fragment key={lineIdx}>
            {lineIdx > 0 ? <br /> : null}
            {tokens.map((tok, idx) => {
              if (tok.type === 'text') return <Fragment key={idx}>{tok.value}</Fragment>;
              if (tok.type === 'ul') {
                return (
                  <u key={idx} className="study-ul">
                    {tok.value}
                  </u>
                );
              }
              if (tok.type === 'bold') {
                return <strong key={idx}>{tok.value}</strong>;
              }
              const keyIdx = kwCounter++;
              const isHidden = hideKeywords && !revealAll && !revealed[keyIdx];
              if (hideKeywords) {
                return (
                  <button
                    key={idx}
                    type="button"
                    className={isHidden ? 'study-kw study-kw-hidden' : 'study-kw study-kw-revealed'}
                    onClick={() => setRevealed((prev) => ({ ...prev, [keyIdx]: !prev[keyIdx] }))}
                    title={isHidden ? 'Bấm để xem từ khóa' : 'Bấm để che lại'}
                  >
                    {isHidden ? '• • •' : tok.value}
                  </button>
                );
              }
              return (
                <mark key={idx} className="study-kw">
                  {tok.value}
                </mark>
              );
            })}
          </Fragment>
        );
      })}
    </>
  );
}
