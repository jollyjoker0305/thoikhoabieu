import type { EssayGradeResult, EssayQuestion, RubricCriterion } from './study-types';

export function normalizeVietnamese(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[“”"'`’‘]/g, ' ')
    .replace(/[,;:!?()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function roundQuarter(value: number): number {
  return Math.round(value * 4) / 4;
}

function matchKeywordSlot(normalizedAnswer: string, rawAnswerLower: string, slot: string): string | null {
  const variants = slot
    .split('|')
    .map((v) => v.trim())
    .filter(Boolean);

  for (const variant of variants) {
    const lowerVariant = variant.toLowerCase();
    if (rawAnswerLower.includes(lowerVariant)) {
      return variant;
    }
    const normVariant = normalizeVietnamese(variant);
    if (!normVariant) continue;
    if (normVariant.length <= 2) {
      // Avoid matching tiny numbers/letters inside unrelated words
      const escaped = normVariant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
      if (regex.test(normalizedAnswer)) {
        return variant;
      }
    } else if (normalizedAnswer.includes(normVariant)) {
      return variant;
    }
  }
  return null;
}

function evaluateCriterion(
  normalizedAnswer: string,
  rawAnswerLower: string,
  criterion: RubricCriterion,
): { ratio: number; matchedTerms: string[] } {
  if (criterion.keywords.length === 0) {
    return { ratio: normalizedAnswer.length >= 12 ? 1 : 0, matchedTerms: [] };
  }
  const matchedTerms: string[] = [];
  for (const slot of criterion.keywords) {
    const hit = matchKeywordSlot(normalizedAnswer, rawAnswerLower, slot);
    if (hit) matchedTerms.push(hit);
  }
  const ratio = matchedTerms.length / criterion.keywords.length;
  return { ratio, matchedTerms };
}

export function gradeEssayByKeywords(studentAnswer: string, question: EssayQuestion): EssayGradeResult {
  const trimmed = studentAnswer.trim();
  if (!trimmed) {
    return {
      score: 0,
      maxScore: question.points,
      method: 'keyword',
      feedback: 'Em chưa nhập câu trả lời. Hãy viết các ý chính rồi nộp lại nhé!',
      strengths: [],
      missingIdeas: question.rubric.map((item) => item.label),
      matchedKeywords: [],
    };
  }

  const normalized = normalizeVietnamese(trimmed);
  const rawLower = trimmed.toLowerCase();
  const totalWeight = question.rubric.reduce((sum, item) => sum + item.weight, 0) || 1;

  let weightedHit = 0;
  const strengths: string[] = [];
  const missingIdeas: string[] = [];
  const matchedKeywords = new Set<string>();

  for (const criterion of question.rubric) {
    const { ratio, matchedTerms } = evaluateCriterion(normalized, rawLower, criterion);
    matchedTerms.forEach((term) => matchedKeywords.add(term));

    if (ratio >= 0.5) {
      weightedHit += criterion.weight * Math.min(1, ratio >= 0.66 ? 1 : ratio + 0.25);
      strengths.push(criterion.label);
    } else if (ratio > 0) {
      weightedHit += criterion.weight * ratio;
      missingIdeas.push(`${criterion.label} (mới nêu một phần)`);
    } else {
      missingIdeas.push(criterion.label);
    }
  }

  const rawScore = (weightedHit / totalWeight) * question.points;
  const clamped = Math.max(0, Math.min(question.points, roundQuarter(rawScore)));
  const percent = question.points > 0 ? clamped / question.points : 0;

  let feedback = '';
  if (percent >= 0.85) {
    feedback = 'Rất tốt! Em đã nêu đầy đủ các từ khóa và ý trọng tâm của câu hỏi.';
  } else if (percent >= 0.6) {
    feedback = 'Khá tốt! Em đã nắm được phần lớn ý chính, bổ sung thêm các ý còn thiếu bên dưới để đạt điểm tối đa.';
  } else if (percent >= 0.3) {
    feedback = 'Em đã nêu được một số ý đúng, nhưng còn thiếu vài từ khóa quan trọng. Xem đáp án mẫu để nhớ kỹ hơn nhé.';
  } else {
    feedback = 'Câu trả lời chưa khớp với các từ khóa trọng tâm. Em hãy đối chiếu với đáp án mẫu và thử viết lại bằng lời của mình nhé.';
  }

  return {
    score: clamped,
    maxScore: question.points,
    method: 'keyword',
    feedback,
    strengths,
    missingIdeas,
    matchedKeywords: [...matchedKeywords],
  };
}
