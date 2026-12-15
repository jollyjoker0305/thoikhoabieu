import { NextRequest, NextResponse } from 'next/server';
import { gradeEssayByKeywords, normalizeVietnamese, roundQuarter } from '@/lib/essay-grader';
import {
  callGeminiGenerateContent,
  formatGeminiProviderLabel,
  getDefaultGeminiDisplayLabel,
  isGeminiSuccess,
} from '@/lib/gemini-client';
import { findEssayQuestion } from '@/lib/study-data';
import type { EssayGradeResult, EssayQuestion } from '@/lib/study-types';

export const maxDuration = 60;

type AiRawCriterion = {
  index?: unknown;
  awarded?: unknown;
  status?: unknown;
  evidence?: unknown;
  note?: unknown;
};

type AiRawGrade = {
  questionId?: unknown;
  recognizedText?: unknown;
  criteria?: unknown;
  score?: unknown;
  feedback?: unknown;
  improvedAnswer?: unknown;
  strengths?: unknown;
  missingIdeas?: unknown;
};

type AiRawBatchResponse = AiRawGrade & {
  grades?: unknown;
};

type ParsedImage = {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string;
};

type GeminiContentPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

type ResolvedEssayItem = {
  questionId: string;
  question: EssayQuestion;
  studentAnswer: string;
  image?: ParsedImage;
  criterionMaxPoints: number[];
};

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT = 40;
const MAX_BATCH_ITEMS = 20;
const MAX_BATCH_IMAGES = 6;
const MAX_IMAGE_BASE64_LENGTH = 1_572_864; // ~1.5 MB base64 cap per photo
const ipHits = new Map<string, number[]>();

const AI_FALLBACK_ERROR_NOTE = '(AI tạm lỗi, hệ thống đã chấm dự phòng bằng từ khóa.)';
const AI_FALLBACK_RATE_LIMIT_NOTE =
  '(AI đang tạm nghỉ do giới hạn lượt chấm, hệ thống đã chấm dự phòng bằng từ khóa.)';
const PHOTO_ONLY_AI_UNAVAILABLE_FEEDBACK =
  'AI tạm không khả dụng nên chưa đọc được ảnh bài làm viết tay. Em hãy thử nộp lại sau ít phút hoặc gõ kết quả vào ô chữ nhé.';

const DATA_URL_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i;

const PLACEHOLDER_EVIDENCE_RE =
  /^(khong\s*(co|neu|de cap|viet|thay|tim thay)|chua\s*(co|neu|de cap|viet)|none|n\/a|null|empty|-+|\.+)$/i;

function parseImageDataUrl(
  raw: unknown,
): { ok: true; image?: ParsedImage } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, image: undefined };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Định dạng ảnh bài làm không hợp lệ.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, image: undefined };
  }
  const match = trimmed.match(DATA_URL_IMAGE_RE);
  if (!match) {
    return { ok: false, error: 'Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP dạng base64.' };
  }
  const subtype = match[1].toLowerCase();
  const mimeType: ParsedImage['mimeType'] =
    subtype === 'png' ? 'image/png' : subtype === 'webp' ? 'image/webp' : 'image/jpeg';
  const data = match[2].replace(/\s+/g, '');
  if (!data) {
    return { ok: false, error: 'Dữ liệu ảnh bài làm bị trống.' };
  }
  if (data.length > MAX_IMAGE_BASE64_LENGTH) {
    return { ok: false, error: 'Ảnh bài làm vượt quá dung lượng cho phép (tối đa 1,5 MB).' };
  }
  return { ok: true, image: { mimeType, data } };
}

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
  if (process.env.GEMINI_API_KEY?.trim()) {
    return { id: 'gemini', label: getDefaultGeminiDisplayLabel(true) };
  }
  if (process.env.GROQ_API_KEY?.trim()) return { id: 'groq', label: 'Groq Llama' };
  if (process.env.OPENROUTER_API_KEY?.trim()) return { id: 'openrouter', label: 'OpenRouter' };
  return null;
}

function formatPoints(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

function computeCriterionMaxPoints(question: EssayQuestion): number[] {
  const rubric = question.rubric;
  if (rubric.length === 0) return [];

  const totalWeight = rubric.reduce((sum, item) => sum + (item.weight > 0 ? item.weight : 0), 0);
  if (totalWeight <= 0) {
    const even = Math.round((question.points / rubric.length) * 100) / 100;
    const result = rubric.map(() => even);
    const sum = result.reduce((a, b) => a + b, 0);
    const diff = Math.round((question.points - sum) * 100) / 100;
    if (diff !== 0) {
      result[result.length - 1] = Math.max(0, Math.round((result[result.length - 1] + diff) * 100) / 100);
    }
    return result;
  }

  const rounded = rubric.map(
    (item) => Math.round((((item.weight > 0 ? item.weight : 0) / totalWeight) * question.points) * 100) / 100,
  );
  const sumRounded = rounded.reduce((a, b) => a + b, 0);
  const diff = Math.round((question.points - sumRounded) * 100) / 100;

  if (diff !== 0 && rounded.length > 0) {
    let targetIdx = rounded.length - 1;
    let maxVal = -1;
    for (let i = 0; i < rounded.length; i += 1) {
      if (rounded[i] > maxVal) {
        maxVal = rounded[i];
        targetIdx = i;
      }
    }
    rounded[targetIdx] = Math.max(0, Math.round((rounded[targetIdx] + diff) * 100) / 100);
  }

  return rounded;
}

function buildBatchGradingPrompt(subjectName: string, items: ResolvedEssayItem[]): string {
  const hasRubriclessItem = items.some((item) => item.question.rubric.length === 0);
  const hasAnyPhoto = items.some((item) => Boolean(item.image));

  const questionBlocks = items.map((item, idx) => {
    const { questionId, question, studentAnswer, image, criterionMaxPoints } = item;
    const cleanSample = question.sampleAnswer.replace(/\[\[|\]\]/g, '');
    const lines: string[] = [
      `=== CÂU ${idx + 1} | questionId: "${questionId}" | Thang điểm tối đa: ${formatPoints(question.points)} điểm ===`,
      `Đề bài: ${question.prompt}`,
    ];

    if (question.passage) {
      lines.push(`Tư liệu/Đoạn trích:\n${question.passage.content}`);
    }

    lines.push(`Đáp án mẫu:\n${cleanSample}`);

    if (question.rubric.length > 0) {
      const rubricText = question.rubric
        .map((r, i) => `  - Tiêu chí ${i + 1} (tối đa ${formatPoints(criterionMaxPoints[i])} điểm): ${r.label}`)
        .join('\n');
      lines.push(
        `Barem chấm điểm (${question.rubric.length} tiêu chí, tổng ${formatPoints(question.points)} điểm):\n${rubricText}`,
      );
    } else {
      lines.push(
        `Câu này không chia tiêu chí phụ: chấm trực tiếp "score" từ 0 đến ${formatPoints(question.points)} (bội số của 0.25), kèm "strengths" và "missingIdeas".`,
      );
    }

    if (image) {
      if (studentAnswer.trim()) {
        lines.push(`Bài làm của học sinh (gõ văn bản):\n"""\n${studentAnswer.slice(0, 2500)}\n"""`);
        lines.push(
          `[Có ảnh bài làm viết tay đính kèm bên dưới — xem mục "=== ẢNH BÀI LÀM CỦA CÂU ${questionId} ==="]`,
        );
      } else {
        lines.push(
          `Bài làm của học sinh: (không gõ chữ) [Có ảnh bài làm viết tay đính kèm bên dưới — xem mục "=== ẢNH BÀI LÀM CỦA CÂU ${questionId} ==="]`,
        );
      }
    } else {
      lines.push(`Bài làm của học sinh:\n"""\n${studentAnswer.slice(0, 2500)}\n"""`);
    }
    return lines.join('\n');
  });

  const schemaLines = [
    '{',
    '  "grades": [',
    '    {',
    '      "questionId": "<đúng questionId của từng câu hỏi>",',
    ...(hasAnyPhoto
      ? [
          '      "recognizedText": "<chỉ dùng cho câu có ảnh đính kèm: chép lại ngắn gọn, chính xác các bước giải đọc được từ ảnh viết tay; để chuỗi rỗng \\"\\" nếu câu không có ảnh hoặc ảnh không có bài làm>",',
        ]
      : []),
    '      "criteria": [',
    '        {',
    '          "index": 1,',
    '          "awarded": 0,',
    '          "status": "full" | "partial" | "missing",',
    '          "evidence": "<trích ngắn nguyên văn từ bài làm của học sinh (hoặc từ các bước viết tay đã chép trong recognizedText) chứng minh trực tiếp cho tiêu chí; để chuỗi rỗng \\"\\" nếu học sinh KHÔNG viết>",',
    '          "note": "<1 câu ngắn giải thích đạt hoặc thiếu gì>"',
    '        }',
    '      ],',
    ...(hasRubriclessItem
      ? [
          '      "score": 0,',
          '      "strengths": ["<chỉ dùng cho câu không có barem tiêu chí>"],',
          '      "missingIdeas": ["<chỉ dùng cho câu không có barem tiêu chí>"],',
        ]
      : []),
    '      "feedback": "<1-2 câu nhận xét trung thực, nêu đúng phần đạt và phần thiếu lớn nhất>",',
    '      "improvedAnswer": "<bài làm đã sửa chỗ sai và bổ sung đầy đủ ý còn thiếu dựa trực tiếp trên chính bài làm của học sinh để đạt điểm tối đa; ngắn gọn, rõ ràng theo đúng trình độ lớp 6; dùng \\n để xuống dòng giữa các ý>"',
    '    }',
    '  ]',
    '}',
  ];

  const photoRules = hasAnyPhoto
    ? [
        '8. ĐỐI VỚI CÂU CÓ ẢNH BÀI LÀM VIẾT TAY ĐÍNH KÈM:',
        '   - Đọc thật kỹ từng dòng chữ viết tay trong ảnh của đúng questionId đó (chú ý từng dấu trừ/cộng, số mũ, ngoặc, phương trình, bước tính và đáp số cuối cùng).',
        '   - Ghi chính xác và ngắn gọn những gì học sinh THỰC SỰ VIẾT trong ảnh vào trường "recognizedText" (TUYỆT ĐỐI không chép từ đáp án mẫu, không tự bịa thêm ý c), d)... nếu học sinh bỏ trống trong ảnh).',
        '   - Chấm nghiêm túc từng tiêu chí theo barem: ý nào học sinh KHÔNG viết trong ảnh (và không gõ chữ) thì BẮT BUỘC cho "awarded": 0, "status": "missing", "evidence": "".',
        '   - Với trường "evidence" của câu có ảnh, trích trực tiếp biểu thức/bước giải đúng nguyên văn từ bài viết tay trong "recognizedText" (hoặc từ phần văn bản học sinh gõ) chứng minh cho tiêu chí đó.',
      ]
    : [];

  return [
    `Bạn là giáo viên THCS chấm ${items.length} câu tự luận môn ${subjectName} lớp 6 một cách NGHIÊM TÚC, CHÍNH XÁC và KHÁCH QUAN theo đúng barem điểm.`,
    '',
    'NGUYÊN TẮC CHẤM BẮT BUỘC (TUÂN THỦ TUYỆT ĐỐI CHO TỪNG CÂU):',
    '1. Chấm độc lập từng câu hỏi và từng tiêu chí theo đúng barem. KHÔNG tặng điểm, KHÔNG châm chước, KHÔNG tự suy diễn ý học sinh không viết ra.',
    '2. TUYỆT ĐỐI KHÔNG TỰ SUY DIỄN Ý NGẦM HIỂU:',
    '   - Nếu học sinh chỉ liệt kê tên món ăn/thực phẩm (ví dụ: "cơm trắng, thịt kho, canh bí đao, bưởi") mà KHÔNG viết rõ vai trò đối với sức khỏe hay nhóm chất dinh dưỡng thì các tiêu chí về vai trò/nhóm chất dinh dưỡng BẮT BUỘC 0 điểm ("status": "missing", "evidence": "").',
    '   - Nếu học sinh chỉ viết tên món ăn (ví dụ: "canh miso, cơm rang thịt bò") mà KHÔNG viết rõ các nhóm chất dinh dưỡng và KHÔNG nêu rõ phương pháp chế biến thì các tiêu chí về nhóm chất dinh dưỡng và phương pháp chế biến BẮT BUỘC 0 điểm ("status": "missing", "evidence": ""). Các từ nằm trong tên món ăn (như "rang" trong "cơm rang", "kho" trong "thịt kho", "luộc" trong "trứng luộc", "xào" trong "rau muống xào", "canh" trong "canh miso") CHỈ là tên món ăn, KHÔNG được tính là đã nêu phương pháp chế biến nếu học sinh không chỉ rõ phương pháp chế biến.',
    '   - Chỉ cho điểm một tiêu chí khi trong bài làm của CHÍNH câu đó có nội dung TRỰC TIẾP trả lời đúng yêu cầu của tiêu chí đó. Không lấy ý từ câu này chấm cho câu khác.',
    '3. Trường "evidence" PHẢI trích ngắn nguyên văn từ bài làm của học sinh ở chính câu đó chứng minh trực tiếp cho tiêu chí (KHÔNG chép từ đáp án mẫu, KHÔNG tự diễn giải thêm). Nếu học sinh KHÔNG viết ý của tiêu chí này thì BẮT BUỘC để "evidence": "", "status": "missing", "awarded": 0.',
    '4. Nếu học sinh chỉ đáp ứng đúng một phần của tiêu chí thì chấm "status": "partial" và cho điểm tỷ lệ phù hợp (nhỏ hơn điểm tối đa của tiêu chí). Chỉ chấm "status": "full" khi đáp ứng đầy đủ yêu cầu của tiêu chí.',
    '5. Chấp nhận cách diễn đạt khác đáp án mẫu hoặc lỗi chính tả nhỏ NẾU học sinh thực sự đã viết rõ đúng ý của tiêu chí.',
    '6. Giữ "note" và "feedback" ngắn gọn, súc tích (1 câu/mục).',
    '7. BẮT BUỘC VIẾT "improvedAnswer" CHO MỖI CÂU (BÀI SỬA GỢI Ý TỪ CHÍNH BÀI LÀM CỦA HỌC SINH):',
    '   - Dựa trực tiếp trên bài làm của học sinh: GIỮ NGUYÊN các ví dụ, tên món ăn, ý đúng hoặc hướng làm học sinh đã viết (ví dụ nếu học sinh chọn "canh miso, cơm rang thịt bò" thì viết tiếp và hoàn thiện chính 2 món đó, KHÔNG thay bằng đáp án mẫu khác!), sửa các chỗ sai và bổ sung đầy đủ các ý còn thiếu để trở thành câu trả lời hoàn chỉnh đạt điểm tối đa, trình bày ngắn gọn, rõ ràng theo đúng trình độ học sinh lớp 6.',
    '   - Nếu học sinh đã làm đúng hoàn toàn, vẫn viết lại bản hoàn chỉnh ngắn gọn, mạch lạc dựa trên chính bài làm của học sinh.',
    '   - Với môn Tiếng Anh (nếu câu hỏi yêu cầu viết bằng tiếng Anh), viết "improvedAnswer" bằng tiếng Anh đã sửa lỗi ngữ pháp/từ vựng và bổ sung ý còn thiếu từ chính bài làm của học sinh.',
    '   - Với môn Toán (kể cả bài chụp ảnh viết tay), sửa rõ bước bị sai và bổ sung tiếp đầy đủ các câu/bước còn thiếu theo hướng giải của học sinh.',
    '   - Lưu ý: "improvedAnswer" chỉ là phần bài sửa gợi ý sau khi chấm, TUYỆT ĐỐI KHÔNG làm thay đổi việc chấm điểm nghiêm túc các tiêu chí ở trên.',
    ...photoRules,
    '',
    questionBlocks.join('\n\n'),
    '',
    `Chỉ trả về DUY NHẤT một JSON object hợp lệ (không markdown, không giải thích ngoài JSON) gồm đủ ${items.length} phần tử trong mảng "grades" (đúng questionId và đủ số tiêu chí của từng câu) theo cấu trúc:`,
    ...schemaLines,
  ].join('\n');
}

function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  return trimmed;
}

function extractJsonObject(raw: string): AiRawBatchResponse | null {
  const cleaned = stripMarkdownCodeFences(raw);
  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as AiRawBatchResponse;
    }
  } catch {
    // Try extracting the outermost JSON object below
  }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const sliced = JSON.parse(cleaned.slice(start, end + 1));
      if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
        return sliced as AiRawBatchResponse;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function extractTokens(text: string): string[] {
  const norm = normalizeVietnamese(text);
  return norm.match(/[a-z0-9]+/g) ?? [];
}

function isValidGroundedEvidence(evidence: string, studentAnswer: string): boolean {
  const trimmed = evidence.trim();
  if (!trimmed) return false;

  const normEvidence = normalizeVietnamese(trimmed);
  if (!normEvidence || PLACEHOLDER_EVIDENCE_RE.test(normEvidence)) {
    return false;
  }

  const evTokens = extractTokens(trimmed);
  if (evTokens.length === 0) return false;

  const ansTokenSet = new Set(extractTokens(studentAnswer));
  let matched = 0;
  for (const token of evTokens) {
    if (ansTokenSet.has(token)) {
      matched += 1;
    }
  }

  return matched > 0 && matched / evTokens.length >= 0.5;
}

function normalizeStatus(value: unknown): 'full' | 'partial' | 'missing' | null {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'full' || lower === 'partial' || lower === 'missing') {
    return lower;
  }
  return null;
}

function buildDefaultAiFeedback(score: number, maxScore: number): string {
  const ratio = maxScore > 0 ? score / maxScore : 0;
  if (ratio >= 0.85) {
    return 'Bài làm đáp ứng tốt các yêu cầu trọng tâm theo barem.';
  }
  if (ratio >= 0.5) {
    return 'Bài làm đạt được một phần ý chính, em cần bổ sung thêm các tiêu chí còn thiếu bên dưới.';
  }
  if (score > 0) {
    return 'Bài làm mới đáp ứng được một phần nhỏ yêu cầu, còn thiếu nhiều ý quan trọng theo barem.';
  }
  return 'Bài làm chưa đáp ứng các tiêu chí chấm điểm của câu hỏi. Em hãy đối chiếu với đáp án mẫu và bổ sung đầy đủ nhé.';
}

function toStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 6);
}

function parseRubricAiGrade(
  parsed: AiRawGrade,
  question: EssayQuestion,
  studentAnswer: string,
  hasImage: boolean,
  criterionMaxPoints: number[],
  providerLabel: string,
): EssayGradeResult | null {
  const rawRecognizedText =
    typeof parsed.recognizedText === 'string' ? parsed.recognizedText.trim() : '';
  const normRecognizedText = normalizeVietnamese(rawRecognizedText);
  const validRecognizedText =
    hasImage &&
    rawRecognizedText.length > 0 &&
    Boolean(normRecognizedText) &&
    !PLACEHOLDER_EVIDENCE_RE.test(normRecognizedText)
      ? rawRecognizedText.slice(0, 3000)
      : '';
  const improvedAnswer =
    typeof parsed.improvedAnswer === 'string' ? parsed.improvedAnswer.trim().slice(0, 4000) : '';

  // Grounding source:
  // - Text-only items: exact check against studentAnswer.
  // - Photo items: validate against (recognizedText + ' ' + studentAnswer), and require non-empty
  //   recognizedText whenever studentAnswer is blank so photo-only submissions cannot hallucinate credit.
  const groundingSource = hasImage
    ? !studentAnswer.trim() && !validRecognizedText
      ? ''
      : `${validRecognizedText} ${studentAnswer}`.trim()
    : studentAnswer;

  if (question.rubric.length === 0) {
    const numericScore = typeof parsed.score === 'number' ? parsed.score : Number(parsed.score);
    if (!Number.isFinite(numericScore)) {
      return null;
    }
    const score =
      hasImage && !studentAnswer.trim() && !validRecognizedText
        ? 0
        : Math.max(0, Math.min(question.points, roundQuarter(numericScore)));
    const feedback =
      typeof parsed.feedback === 'string' && parsed.feedback.trim()
        ? parsed.feedback.trim()
        : buildDefaultAiFeedback(score, question.points);

    return {
      score,
      maxScore: question.points,
      method: 'ai',
      provider: providerLabel,
      ...(validRecognizedText ? { recognizedText: validRecognizedText } : {}),
      ...(improvedAnswer ? { improvedAnswer } : {}),
      feedback,
      strengths: toStringList(parsed.strengths),
      missingIdeas: toStringList(parsed.missingIdeas),
      matchedKeywords: [],
    };
  }

  if (!Array.isArray(parsed.criteria) || parsed.criteria.length === 0) {
    return null;
  }

  const criteriaByIndex = new Map<number, AiRawCriterion>();
  parsed.criteria.forEach((entry, arrIdx) => {
    if (!entry || typeof entry !== 'object') return;
    const item = entry as AiRawCriterion;
    const rawIdx = typeof item.index === 'number' ? item.index : Number(item.index);
    const resolvedIdx =
      Number.isInteger(rawIdx) && rawIdx >= 1 && rawIdx <= question.rubric.length
        ? rawIdx
        : arrIdx + 1;
    if (resolvedIdx >= 1 && resolvedIdx <= question.rubric.length && !criteriaByIndex.has(resolvedIdx)) {
      criteriaByIndex.set(resolvedIdx, item);
    }
  });

  if (criteriaByIndex.size === 0) {
    return null;
  }

  const strengths: string[] = [];
  const missingIdeas: string[] = [];
  let totalAwarded = 0;

  for (let i = 0; i < question.rubric.length; i += 1) {
    const criterion = question.rubric[i];
    const maxPts = criterionMaxPoints[i] ?? 0;
    const raw = criteriaByIndex.get(i + 1);

    const rawAwarded = typeof raw?.awarded === 'number' ? raw.awarded : Number(raw?.awarded);
    let awarded = Number.isFinite(rawAwarded) ? Math.max(0, Math.min(maxPts, rawAwarded)) : 0;

    const evidence = typeof raw?.evidence === 'string' ? raw.evidence.trim() : '';
    const note = typeof raw?.note === 'string' ? raw.note.trim() : '';
    let status = normalizeStatus(raw?.status);
    if (!status) {
      if (awarded <= 0) status = 'missing';
      else if (awarded >= maxPts - 0.001) status = 'full';
      else status = 'partial';
    }

    let forcedZero = false;
    if (status === 'missing' || !isValidGroundedEvidence(evidence, groundingSource)) {
      if (awarded > 0) forcedZero = true;
      awarded = 0;
      status = 'missing';
    } else if (status === 'partial' && awarded >= maxPts - 0.001 && maxPts > 0) {
      awarded = Math.max(0, Math.round(maxPts * 0.5 * 100) / 100);
    } else if (awarded <= 0) {
      awarded = 0;
      status = 'missing';
    }

    awarded = Math.max(0, Math.min(maxPts, Math.round(awarded * 100) / 100));
    totalAwarded += awarded;

    if (awarded > 0) {
      strengths.push(`${criterion.label} (${formatPoints(awarded)}/${formatPoints(maxPts)}đ)`);
    }

    if (awarded < maxPts - 0.001) {
      if (forcedZero || !note) {
        missingIdeas.push(criterion.label);
      } else {
        missingIdeas.push(`${criterion.label} — ${note}`);
      }
    }
  }

  const score = Math.max(0, Math.min(question.points, roundQuarter(totalAwarded)));
  const feedback =
    typeof parsed.feedback === 'string' && parsed.feedback.trim()
      ? parsed.feedback.trim()
      : buildDefaultAiFeedback(score, question.points);

  return {
    score,
    maxScore: question.points,
    method: 'ai',
    provider: providerLabel,
    ...(validRecognizedText ? { recognizedText: validRecognizedText } : {}),
    ...(improvedAnswer ? { improvedAnswer } : {}),
    feedback,
    strengths,
    missingIdeas,
    matchedKeywords: [],
  };
}

function mapBatchGradesByQuestionId(
  parsed: AiRawBatchResponse,
  expectedItems: ResolvedEssayItem[],
): Map<string, AiRawGrade> {
  const byExactId = new Map<string, AiRawGrade>();
  const byLowerId = new Map<string, AiRawGrade>();
  const rawList: AiRawGrade[] = [];

  if (Array.isArray(parsed.grades)) {
    for (const entry of parsed.grades) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as AiRawGrade;
      rawList.push(item);
      if (typeof item.questionId === 'string' && item.questionId.trim()) {
        const key = item.questionId.trim();
        if (!byExactId.has(key)) byExactId.set(key, item);
        const lower = key.toLowerCase();
        if (!byLowerId.has(lower)) byLowerId.set(lower, item);
      }
    }
  } else if (
    expectedItems.length === 1 &&
    (Array.isArray(parsed.criteria) || parsed.score !== undefined)
  ) {
    // Graceful fallback if the model returned a single flat grade object for a 1-item batch
    byExactId.set(expectedItems[0].questionId, parsed);
  }

  const resolved = new Map<string, AiRawGrade>();
  for (const item of expectedItems) {
    const exact = byExactId.get(item.questionId);
    if (exact) {
      resolved.set(item.questionId, exact);
      continue;
    }
    const lower = byLowerId.get(item.questionId.toLowerCase());
    if (lower) {
      resolved.set(item.questionId, lower);
    }
  }

  // If single item and model omitted questionId inside grades[0]
  if (expectedItems.length === 1 && resolved.size === 0 && rawList.length === 1) {
    resolved.set(expectedItems[0].questionId, rawList[0]);
  }

  return resolved;
}

type AiCallResult =
  | { ok: true; text: string; model: string }
  | { ok: false; reason: string };

async function callGemini(
  parts: GeminiContentPart[],
  maxOutputTokens: number,
  timeoutMs: number,
): Promise<AiCallResult> {
  const result = await callGeminiGenerateContent(
    {
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens,
        responseMimeType: 'application/json',
      },
    },
    {
      preferGemma: true,
      timeoutMs,
    },
  );

  if (isGeminiSuccess(result)) {
    return { ok: true, text: result.text, model: result.model };
  }

  const tried = result.triedModels?.length ? result.triedModels.join(', ') : 'none';
  const reason = `status=${result.errorStatus} tried=[${tried}] ${result.errorMessage}`;
  return { ok: false, reason };
}

async function callOpenAiCompatible(
  url: string,
  apiKey: string,
  model: string,
  prompt: string,
  maxTokens: number,
  timeoutMs: number,
  extraHeaders?: Record<string, string>,
): Promise<AiCallResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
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
        temperature: 0.1,
        max_tokens: maxTokens,
        messages: [
          {
            role: 'system',
            content:
              'Bạn là giáo viên chấm bài tự luận lớp 6 nghiêm túc, đúng barem, không tặng điểm, không suy diễn ý học sinh không viết. Chỉ trả về JSON hợp lệ theo đúng cấu trúc yêu cầu.',
          },
          { role: 'user', content: prompt },
        ],
      }),
      signal: controller.signal,
    });
    const elapsedMs = Date.now() - startedAt;
    if (!res.ok) {
      return { ok: false, reason: `model=${model} HTTP ${res.status} in ${elapsedMs}ms` };
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content;
    if (text) return { ok: true, text, model };
    return { ok: false, reason: `model=${model} empty response in ${elapsedMs}ms` };
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      reason: isAbort
        ? `model=${model} TIMEOUT after ${elapsedMs}ms`
        : `model=${model} network error in ${elapsedMs}ms`,
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildKeywordFallback(
  studentAnswer: string,
  question: EssayQuestion,
  note?: string,
): EssayGradeResult {
  const fallback = gradeEssayByKeywords(studentAnswer, question);
  if (!note) return fallback;
  return {
    ...fallback,
    feedback: `${fallback.feedback} ${note}`.trim(),
  };
}

function buildItemFallback(item: ResolvedEssayItem, note?: string): EssayGradeResult {
  if (!item.studentAnswer.trim() && Boolean(item.image)) {
    return {
      score: 0,
      maxScore: item.question.points,
      method: 'keyword',
      feedback: PHOTO_ONLY_AI_UNAVAILABLE_FEEDBACK,
      strengths: [],
      missingIdeas: item.question.rubric.map((r) => r.label),
      matchedKeywords: [],
    };
  }
  return buildKeywordFallback(item.studentAnswer, item.question, note);
}

async function gradeEssayBatch(
  request: NextRequest,
  subjectId: string,
  examId: string,
  subjectName: string,
  resolvedItems: ResolvedEssayItem[],
): Promise<Record<string, EssayGradeResult>> {
  const startedAt = Date.now();
  const results: Record<string, EssayGradeResult> = {};
  const nonEmptyItems: ResolvedEssayItem[] = [];

  for (const item of resolvedItems) {
    if (!item.studentAnswer.trim() && !item.image) {
      // Empty answer -> instant 0-point result without spending AI tokens
      results[item.questionId] = gradeEssayByKeywords(item.studentAnswer, item.question);
    } else {
      nonEmptyItems.push(item);
    }
  }

  const photoCount = nonEmptyItems.filter((item) => Boolean(item.image)).length;
  const provider = activeProvider();
  console.info(
    `[grade-essay] subject=${subjectId} exam=${examId} total=${resolvedItems.length} nonEmpty=${nonEmptyItems.length} photos=${photoCount} provider=${provider?.id ?? 'none'}`,
  );

  if (nonEmptyItems.length === 0) {
    console.info(
      `[grade-essay] subject=${subjectId} exam=${examId} skipped AI (all ${resolvedItems.length} answer(s) blank)`,
    );
    return results;
  }

  // No AI provider configured -> use fallback directly
  if (!provider) {
    console.warn(
      `[grade-essay] subject=${subjectId} exam=${examId} photos=${photoCount} fallback=keyword reason="no AI API key configured"`,
    );
    for (const item of nonEmptyItems) {
      results[item.questionId] = buildItemFallback(item);
    }
    return results;
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  if (isRateLimited(ip)) {
    console.warn(
      `[grade-essay] subject=${subjectId} exam=${examId} photos=${photoCount} fallback=keyword reason="rate limit exceeded (${RATE_LIMIT} req/${RATE_WINDOW_MS / 60000}m)"`,
    );
    for (const item of nonEmptyItems) {
      results[item.questionId] = buildItemFallback(item, AI_FALLBACK_RATE_LIMIT_NOTE);
    }
    return results;
  }

  const prompt = buildBatchGradingPrompt(subjectName, nonEmptyItems);
  // Provide generous output token headroom for batched JSON criteria, improvedAnswer, and handwritten photo transcriptions.
  const geminiMaxOutputTokens = Math.min(8192, 2200 * nonEmptyItems.length + photoCount * 400 + 1400);
  const openAiMaxTokens = Math.min(4096, 1200 * nonEmptyItems.length + 768);
  // With Gemma 4 thinkingLevel=MINIMAL, 2-item batches typically complete in ~15-22s;
  // cap per-attempt timeout at 38s so fallback to Gemini Flash still finishes well under maxDuration=60s.
  const timeoutMs = Math.min(38000, 26000 + nonEmptyItems.length * 3000 + photoCount * 2000);

  let aiResult: AiCallResult;

  if (provider.id === 'gemini') {
    const parts: GeminiContentPart[] = [{ text: prompt }];
    for (const item of nonEmptyItems) {
      if (item.image) {
        parts.push({ text: `=== ẢNH BÀI LÀM CỦA CÂU ${item.questionId} ===` });
        parts.push({
          inlineData: {
            mimeType: item.image.mimeType,
            data: item.image.data,
          },
        });
      }
    }
    aiResult = await callGemini(parts, geminiMaxOutputTokens, timeoutMs);
  } else if (provider.id === 'groq') {
    aiResult = await callOpenAiCompatible(
      'https://api.groq.com/openai/v1/chat/completions',
      process.env.GROQ_API_KEY!.trim(),
      process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile',
      prompt,
      openAiMaxTokens,
      timeoutMs,
    );
  } else {
    aiResult = await callOpenAiCompatible(
      'https://openrouter.ai/api/v1/chat/completions',
      process.env.OPENROUTER_API_KEY!.trim(),
      process.env.OPENROUTER_MODEL?.trim() || 'openrouter/free',
      prompt,
      openAiMaxTokens,
      timeoutMs,
      { 'X-Title': 'On tap lop 6A01' },
    );
  }

  if (!aiResult.ok) {
    console.warn(
      `[grade-essay] subject=${subjectId} exam=${examId} photos=${photoCount} fallback=keyword reason="AI provider failed: ${aiResult.reason}"`,
    );
    for (const item of nonEmptyItems) {
      results[item.questionId] = buildItemFallback(item, AI_FALLBACK_ERROR_NOTE);
    }
    return results;
  }

  const parsed = extractJsonObject(aiResult.text);
  if (!parsed) {
    console.warn(
      `[grade-essay] subject=${subjectId} exam=${examId} photos=${photoCount} model=${aiResult.model} fallback=keyword reason="failed to parse AI batch JSON response"`,
    );
    for (const item of nonEmptyItems) {
      results[item.questionId] = buildItemFallback(item, AI_FALLBACK_ERROR_NOTE);
    }
    return results;
  }

  const providerLabel =
    provider.id === 'gemini'
      ? formatGeminiProviderLabel(aiResult.model)
      : aiResult.model
        ? `${provider.label} (${aiResult.model})`
        : provider.label;

  const rawGradesById = mapBatchGradesByQuestionId(parsed, nonEmptyItems);
  let aiGradedCount = 0;
  const scoreSummary: string[] = [];

  for (const item of nonEmptyItems) {
    const rawGrade = rawGradesById.get(item.questionId);
    const parsedGrade = rawGrade
      ? parseRubricAiGrade(
          rawGrade,
          item.question,
          item.studentAnswer,
          Boolean(item.image),
          item.criterionMaxPoints,
          providerLabel,
        )
      : null;

    if (parsedGrade) {
      results[item.questionId] = parsedGrade;
      aiGradedCount += 1;
      scoreSummary.push(`${item.questionId}=${parsedGrade.score}/${parsedGrade.maxScore}`);
    } else {
      console.warn(
        `[grade-essay] subject=${subjectId} exam=${examId} questionId=${item.questionId} photos=${photoCount} model=${aiResult.model} fallback=keyword reason="${rawGrade ? 'invalid rubric payload in AI JSON' : 'questionId missing in AI batch JSON'}"`,
      );
      const fallbackGrade = buildItemFallback(item, AI_FALLBACK_ERROR_NOTE);
      results[item.questionId] = fallbackGrade;
      scoreSummary.push(`${item.questionId}=${fallbackGrade.score}/${fallbackGrade.maxScore}(kw)`);
    }
  }

  console.info(
    `[grade-essay] subject=${subjectId} exam=${examId} DONE in ${Date.now() - startedAt}ms ai=${aiGradedCount}/${nonEmptyItems.length} photos=${photoCount} provider="${providerLabel}" scores=[${scoreSummary.join(', ')}]`,
  );

  return results;
}

export async function GET() {
  const provider = activeProvider();
  return NextResponse.json({
    aiEnabled: Boolean(provider),
    provider: provider?.label ?? null,
  });
}

type PostBody = {
  subjectId?: unknown;
  examId?: unknown;
  questionId?: unknown;
  studentAnswer?: unknown;
  imageDataUrl?: unknown;
  items?: unknown;
};

export async function POST(request: NextRequest) {
  let body: PostBody;
  try {
    body = (await request.json()) as PostBody;
  } catch {
    return NextResponse.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 });
  }

  const subjectId = typeof body.subjectId === 'string' ? body.subjectId.trim() : '';
  const examId = typeof body.examId === 'string' ? body.examId.trim() : '';

  if (!subjectId || !examId) {
    return NextResponse.json({ error: 'Thiếu thông tin môn học hoặc đề thi.' }, { status: 400 });
  }

  // Batched mode (primary): { subjectId, examId, items: [{ questionId, studentAnswer, imageDataUrl? }] }
  if (Array.isArray(body.items)) {
    if (body.items.length === 0) {
      return NextResponse.json({ results: {} });
    }
    if (body.items.length > MAX_BATCH_ITEMS) {
      return NextResponse.json(
        { error: `Số lượng câu tự luận vượt quá giới hạn (${MAX_BATCH_ITEMS} câu/lần).` },
        { status: 400 },
      );
    }

    const deduped = new Map<string, { studentAnswer: string; image?: ParsedImage }>();
    for (const rawItem of body.items) {
      if (!rawItem || typeof rawItem !== 'object') {
        return NextResponse.json({ error: 'Danh sách câu hỏi không hợp lệ.' }, { status: 400 });
      }
      const entry = rawItem as {
        questionId?: unknown;
        studentAnswer?: unknown;
        imageDataUrl?: unknown;
      };
      const qid = typeof entry.questionId === 'string' ? entry.questionId.trim() : '';
      const ans = entry.studentAnswer === undefined ? '' : entry.studentAnswer;
      if (!qid || typeof ans !== 'string') {
        return NextResponse.json({ error: 'Thiếu thông tin câu hỏi trong danh sách.' }, { status: 400 });
      }
      const parsedImage = parseImageDataUrl(entry.imageDataUrl);
      if (!parsedImage.ok) {
        return NextResponse.json({ error: parsedImage.error }, { status: 400 });
      }
      deduped.set(qid, { studentAnswer: ans, image: parsedImage.image });
    }

    let totalImages = 0;
    for (const value of deduped.values()) {
      if (value.image) totalImages += 1;
    }
    if (totalImages > MAX_BATCH_IMAGES) {
      return NextResponse.json(
        { error: `Số lượng ảnh bài làm vượt quá giới hạn (tối đa ${MAX_BATCH_IMAGES} ảnh/lần).` },
        { status: 400 },
      );
    }

    const resolvedItems: ResolvedEssayItem[] = [];
    let resolvedSubjectName = '';

    for (const [qid, payload] of deduped.entries()) {
      const found = findEssayQuestion(subjectId, examId, qid);
      if (!found) {
        return NextResponse.json(
          { error: `Không tìm thấy câu hỏi tự luận (${qid}).` },
          { status: 404 },
        );
      }
      resolvedSubjectName = found.subjectName;
      resolvedItems.push({
        questionId: qid,
        question: found.question,
        studentAnswer: payload.studentAnswer,
        image: payload.image,
        criterionMaxPoints: computeCriterionMaxPoints(found.question),
      });
    }

    const results = await gradeEssayBatch(
      request,
      subjectId,
      examId,
      resolvedSubjectName,
      resolvedItems,
    );
    return NextResponse.json({ results });
  }

  // Single-question mode (backward-compatible): { subjectId, examId, questionId, studentAnswer, imageDataUrl? }
  const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : '';
  const studentAnswer = body.studentAnswer === undefined ? '' : body.studentAnswer;
  if (!questionId || typeof studentAnswer !== 'string') {
    return NextResponse.json({ error: 'Thiếu thông tin câu hỏi.' }, { status: 400 });
  }

  const parsedImage = parseImageDataUrl(body.imageDataUrl);
  if (!parsedImage.ok) {
    return NextResponse.json({ error: parsedImage.error }, { status: 400 });
  }

  const found = findEssayQuestion(subjectId, examId, questionId);
  if (!found) {
    return NextResponse.json({ error: 'Không tìm thấy câu hỏi tự luận.' }, { status: 404 });
  }

  const results = await gradeEssayBatch(request, subjectId, examId, found.subjectName, [
    {
      questionId,
      question: found.question,
      studentAnswer,
      image: parsedImage.image,
      criterionMaxPoints: computeCriterionMaxPoints(found.question),
    },
  ]);

  return NextResponse.json(results[questionId]);
}
