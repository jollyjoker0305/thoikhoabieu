"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPoolStats = getPoolStats;
exports.generateRandomExam = generateRandomExam;
const POSITIONAL_OPTION_RE = /\b(cả\s+[a-d]|tất\s+cả|cả\s+(hai|ba|bốn|2|3|4)\s+(ý|đáp\s+án|phương\s+án|câu)|[a-d]\s+và\s+[a-d]|[a-d],\s*[a-d]\s+(và|đều)|all\s+of\s+the\s+above|both\s+[a-d]\s+and\s+[a-d]|none\s+of\s+the\s+above)\b/i;
function shuffleArray(items) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}
function shuffleMcqOptions(question, points) {
    const hasPositionalOption = question.options.some((opt) => POSITIONAL_OPTION_RE.test(opt));
    if (hasPositionalOption) {
        return {
            ...question,
            options: [...question.options],
            points,
        };
    }
    const indices = shuffleArray([0, 1, 2, 3]);
    const newOptions = indices.map((idx) => question.options[idx]);
    const newAnswerIndex = indices.indexOf(question.answerIndex);
    return {
        ...question,
        options: newOptions,
        answerIndex: newAnswerIndex,
        points,
    };
}
function formatPoints(value) {
    const rounded = Math.round(value * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
}
function buildSubtitle(mcqs, trueFalses, essays) {
    const parts = [];
    if (mcqs.length > 0) {
        const mcqTotal = mcqs.reduce((sum, q) => sum + q.points, 0);
        parts.push(`${mcqs.length} câu trắc nghiệm (${formatPoints(mcqTotal)}đ)`);
    }
    if (trueFalses.length > 0) {
        const tfTotal = trueFalses.reduce((sum, q) => sum + q.statements.length * q.pointsPerStatement, 0);
        parts.push(`${trueFalses.length} câu Đúng/Sai (${formatPoints(tfTotal)}đ)`);
    }
    if (essays.length > 0) {
        const essayTotal = essays.reduce((sum, q) => sum + q.points, 0);
        parts.push(`${essays.length} câu tự luận (${formatPoints(essayTotal)}đ)`);
    }
    return parts.join(' • ');
}
function getPoolStats(subject) {
    const blueprint = subject.examBlueprint;
    const pool = subject.questionPool;
    const mcqPool = pool.mcqs.length;
    const mcqDraw = blueprint.mcqCount;
    const trueFalsePool = pool.trueFalses?.length ?? 0;
    const trueFalseDraw = blueprint.trueFalseCount ?? 0;
    const essayPool = pool.essays.length;
    const essayDraw = blueprint.essaySlotPoints.length;
    return {
        mcqPool,
        mcqDraw,
        trueFalsePool,
        trueFalseDraw,
        essayPool,
        essayDraw,
        totalPool: mcqPool + trueFalsePool + essayPool,
        totalDraw: mcqDraw + trueFalseDraw + essayDraw,
    };
}
function generateRandomExam(subject) {
    const blueprint = subject.examBlueprint;
    const pool = subject.questionPool;
    // 1. Sample distinct MCQs and shuffle option order
    const sampledMcqs = blueprint.mcqCount > 0
        ? shuffleArray(pool.mcqs)
            .slice(0, blueprint.mcqCount)
            .map((q) => shuffleMcqOptions(q, blueprint.mcqPoints))
        : [];
    // 2. Sample distinct True/False questions
    const tfCount = blueprint.trueFalseCount ?? 0;
    const sampledTrueFalses = tfCount > 0 && pool.trueFalses && pool.trueFalses.length > 0
        ? shuffleArray(pool.trueFalses)
            .slice(0, tfCount)
            .map((q) => ({
            ...q,
            statements: q.statements.map((s) => ({ ...s })),
            pointsPerStatement: blueprint.trueFalsePointsPerStatement ?? q.pointsPerStatement,
        }))
        : [];
    // 3. Sample distinct Essays respecting optional essaySlotTags per slot
    const shuffledEssays = shuffleArray(pool.essays);
    const usedEssayIds = new Set();
    const sampledEssays = [];
    for (let i = 0; i < blueprint.essaySlotPoints.length; i += 1) {
        const slotPoints = blueprint.essaySlotPoints[i];
        const desiredTag = blueprint.essaySlotTags?.[i];
        let picked;
        if (desiredTag) {
            picked = shuffledEssays.find((essay) => !usedEssayIds.has(essay.id) && essay.tag === desiredTag);
        }
        if (!picked) {
            picked = shuffledEssays.find((essay) => !usedEssayIds.has(essay.id));
        }
        if (!picked)
            break;
        usedEssayIds.add(picked.id);
        sampledEssays.push({
            ...picked,
            points: slotPoints,
        });
    }
    const questions = [...sampledMcqs, ...sampledTrueFalses, ...sampledEssays];
    const now = Date.now();
    const suffix = Math.random().toString(36).slice(2, 6);
    const code = String(now % 10000).padStart(4, '0');
    return {
        id: `${subject.id}-random-${now}-${suffix}`,
        title: `${blueprint.titlePrefix} #${code}`,
        subtitle: buildSubtitle(sampledMcqs, sampledTrueFalses, sampledEssays),
        durationMinutes: blueprint.durationMinutes,
        sourceLabel: 'Đề ngẫu nhiên chuẩn cấu trúc đề mẫu',
        questions,
    };
}
