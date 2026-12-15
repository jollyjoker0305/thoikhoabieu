import { NextRequest, NextResponse } from 'next/server';
import { gradeEssayByKeywords, roundQuarter } from '@/lib/essay-grader';
import { callGeminiGenerateContent, isGeminiSuccess } from '@/lib/gemini-client';
import { findEssayQuestion } from '@/lib/study-data';
import type { EssayGradeResult, EssayQuestion } from '@/lib/study-types';

type AiRawGrade = {
  score?: unknown;
  feedback?: unknown;
  strengths?: unknown;
  missingIdeas?: unknown;
};

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT = 40;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT) {
    ipHits.set(ip, hits);
    return true;
  }
  hits.push(now);
  ipHits.set(ip, hits);
  return false;
}

function activeProvider(): { id: 'gemini' | 'groq' | 'openrouter'; label: string } | null {
  if (process.env.GEMINI_API_KEY?.trim()) return { id: 'gemini', label: 'Google Gemini' };
  if (process.env.GROQ_API_KEY?.trim()) return { id: 'groq', label: 'Groq Llama' };
  if (process.env.OPENROUTER_API_KEY?.trim()) return { id: 'openrouter', label: 'OpenRouter' };
  return null;
}

function buildGradingPrompt(subjectName: string, question: EssayQuestion, studentAnswer: string): string {
  const rubricText = question.rubric
    .map((r, i) => `${i + 1}. (${r.weight} phần) ${r.label} [từ khóa gợi ý: ${r.keywords.join(', ')}]`)
    .join('\n');

  const cleanSample = question.sampleAnswer.replace(/\[\[|\]\]/g, '');

  return [
    `Bạn là giáo viên THCS chấm bài tự luận môn ${subjectName} lớp 6 một cách công bằng, khuyến khích học sinh.`,
    `Thang điểm tối đa của câu này: ${question.points} điểm (làm tròn đến 0.25 điểm).`,
    '',
    `Đề bài: ${question.prompt}`,
    question.passage ? `Tư liệu/Đoạn trích:\n${question.passage.content}` : '',
    '',
    `Đáp án mẫu:\n${cleanSample}`,
    '',
    `Tiêu chí chấm điểm:\n${rubricText}`,
    '',
    `Bài làm của học sinh:\n"""\n${studentAnswer.slice(0, 2500)}\n"""`,
    '',
    'Hãy chấm theo ý nghĩa (không bắt bẻ chính tả nhỏ hoặc cách diễn đạt khác nếu đúng ý).',
    'Chỉ trả về DUY NHẤT một JSON object hợp lệ (không markdown, không giải thích ngoài JSON) theo cấu trúc:',
    '{',
    `  "score": <số từ 0 đến ${question.points}, bội số của 0.25>,`,
    '  "feedback": "<1-2 câu nhận xét ngắn gọn, thân thiện bằng tiếng Việt>",',
    '  "strengths": ["<ý đúng học sinh đã nêu>", ...],',
    '  "missingIdeas": ["<ý quan trọng còn thiếu hoặc sai>", ...]',
    '}',
  ]
    .filter(Boolean)
    .join('\n');
}

function extractJsonObject(raw: string): AiRawGrade | null {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as AiRawGrade;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as AiRawGrade;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callGemini(prompt: string): Promise<{ text: string; model: string } | null> {
  const result = await callGeminiGenerateContent(
    {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 1024,
        responseMimeType: 'application/json',
      },
    },
    {
      timeoutMs: 14000,
    },
  );

  if (isGeminiSuccess(result)) {
    return result;
  }

  const tried = result.triedModels?.length ? result.triedModels.join(', ') : 'none';
  console.warn(
    `[grade-essay] Gemini failed (status=${result.errorStatus}, tried=[${tried}]): ${result.errorMessage}`,
  );
  return null;
}

async function callOpenAiCompatible(
  url: string,
  apiKey: string,
  model: string,
  prompt: string,
  extraHeaders?: Record<string, string>,
): Promise<{ text: string; model: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...extraHeaders,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 512,
        messages: [
          {
            role: 'system',
            content: 'Bạn là giáo viên chấm bài tự luận lớp 6. Chỉ trả về JSON hợp lệ theo yêu cầu.',
          },
          { role: 'user', content: prompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content;
    if (text) return { text, model };
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function toStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 6);
}

export async function GET() {
  const provider = activeProvider();
  return NextResponse.json({
    aiEnabled: Boolean(provider),
    provider: provider?.label ?? null,
  });
}

export async function POST(request: NextRequest) {
  let body: { subjectId?: string; examId?: string; questionId?: string; studentAnswer?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 });
  }

  const { subjectId, examId, questionId, studentAnswer = '' } = body;
  if (!subjectId || !examId || !questionId || typeof studentAnswer !== 'string') {
    return NextResponse.json({ error: 'Thiếu thông tin câu hỏi.' }, { status: 400 });
  }

  const found = findEssayQuestion(subjectId, examId, questionId);
  if (!found) {
    return NextResponse.json({ error: 'Không tìm thấy câu hỏi tự luận.' }, { status: 404 });
  }

  const { subjectName, question } = found;
  const keywordResult = gradeEssayByKeywords(studentAnswer, question);

  // Empty answer or no AI configured -> return instant keyword rubric grade
  if (!studentAnswer.trim()) {
    return NextResponse.json(keywordResult);
  }

  const provider = activeProvider();
  if (!provider) {
    return NextResponse.json(keywordResult);
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  if (isRateLimited(ip)) {
    return NextResponse.json({
      ...keywordResult,
      feedback: `${keywordResult.feedback} (AI đang tạm nghỉ do giới hạn lượt chấm, đã chấm bằng từ khóa.)`,
    });
  }

  const prompt = buildGradingPrompt(subjectName, question, studentAnswer);
  let aiResponse: { text: string; model: string } | null = null;

  if (provider.id === 'gemini') {
    aiResponse = await callGemini(prompt);
  } else if (provider.id === 'groq') {
    aiResponse = await callOpenAiCompatible(
      'https://api.groq.com/openai/v1/chat/completions',
      process.env.GROQ_API_KEY!.trim(),
      process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile',
      prompt,
    );
  } else if (provider.id === 'openrouter') {
    aiResponse = await callOpenAiCompatible(
      'https://openrouter.ai/api/v1/chat/completions',
      process.env.OPENROUTER_API_KEY!.trim(),
      process.env.OPENROUTER_MODEL?.trim() || 'openrouter/free',
      prompt,
      { 'X-Title': 'On tap lop 6A01' },
    );
  }

  if (!aiResponse) {
    return NextResponse.json(keywordResult);
  }

  const parsed = extractJsonObject(aiResponse.text);
  const numericScore = typeof parsed?.score === 'number' ? parsed.score : Number(parsed?.score);
  if (!parsed || !Number.isFinite(numericScore)) {
    return NextResponse.json(keywordResult);
  }

  const score = Math.max(0, Math.min(question.points, roundQuarter(numericScore)));
  const strengths = toStringList(parsed.strengths);
  const missingIdeas = toStringList(parsed.missingIdeas);
  const feedback =
    typeof parsed.feedback === 'string' && parsed.feedback.trim()
      ? parsed.feedback.trim()
      : keywordResult.feedback;

  const result: EssayGradeResult = {
    score,
    maxScore: question.points,
    method: 'ai',
    provider: aiResponse.model ? `${provider.label} (${aiResponse.model})` : provider.label,
    feedback,
    strengths: strengths.length > 0 ? strengths : keywordResult.strengths,
    missingIdeas,
    matchedKeywords: keywordResult.matchedKeywords,
  };

  return NextResponse.json(result);
}
