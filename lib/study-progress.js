"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_ATTEMPTS = void 0;
exports.compactExamSnapshot = compactExamSnapshot;
exports.hydrateExamSnapshot = hydrateExamSnapshot;
exports.compactAttempt = compactAttempt;
exports.emptyStudyProgress = emptyStudyProgress;
exports.hydrateAttempt = hydrateAttempt;
exports.loadStudyProgress = loadStudyProgress;
exports.saveStudyProgress = saveStudyProgress;
exports.recordExamScore = recordExamScore;
exports.saveExamAttempt = saveExamAttempt;
exports.deleteExamAttempt = deleteExamAttempt;
exports.formatAttemptDateTime = formatAttemptDateTime;
const study_data_1 = require("@/lib/study-data");
const study_sync_1 = require("@/lib/study-sync");
const STORAGE_KEY = 'lop-6a01-on-tap-v1';
exports.MAX_ATTEMPTS = 1000;
const subjectQuestionIndexCache = new Map();
function questionKey(kind, id) {
    return `${kind}:${id}`;
}
function getSubjectQuestionIndex(subjectId) {
    if (subjectQuestionIndexCache.has(subjectId)) {
        return subjectQuestionIndexCache.get(subjectId) ?? null;
    }
    const subject = (0, study_data_1.getSubjectById)(subjectId);
    if (!subject) {
        subjectQuestionIndexCache.set(subjectId, null);
        return null;
    }
    const byExamId = new Map();
    const poolByKey = new Map();
    const allByKey = new Map();
    const registerExam = (exam) => {
        const examMap = new Map();
        for (const q of exam.questions) {
            const key = questionKey(q.kind, q.id);
            if (!examMap.has(key))
                examMap.set(key, q);
            if (!allByKey.has(key))
                allByKey.set(key, q);
        }
        byExamId.set(exam.id, examMap);
    };
    registerExam(subject.sampleExam);
    for (const exam of subject.practiceExams) {
        registerExam(exam);
    }
    const pool = subject.questionPool;
    for (const q of pool.mcqs) {
        const key = questionKey('mcq', q.id);
        if (!poolByKey.has(key))
            poolByKey.set(key, q);
        if (!allByKey.has(key))
            allByKey.set(key, q);
    }
    for (const q of pool.trueFalses ?? []) {
        const key = questionKey('true-false', q.id);
        if (!poolByKey.has(key))
            poolByKey.set(key, q);
        if (!allByKey.has(key))
            allByKey.set(key, q);
    }
    for (const q of pool.essays) {
        const key = questionKey('essay', q.id);
        if (!poolByKey.has(key))
            poolByKey.set(key, q);
        if (!allByKey.has(key))
            allByKey.set(key, q);
    }
    const index = { byExamId, poolByKey, allByKey };
    subjectQuestionIndexCache.set(subjectId, index);
    return index;
}
function findSourceQuestion(subjectId, examId, kind, questionId) {
    const index = getSubjectQuestionIndex(subjectId);
    if (!index)
        return undefined;
    const key = questionKey(kind, questionId);
    const fromExam = index.byExamId.get(examId)?.get(key);
    if (fromExam)
        return fromExam;
    const fromPool = index.poolByKey.get(key);
    if (fromPool)
        return fromPool;
    return index.allByKey.get(key);
}
function isFullExamQuestion(entry) {
    if (!entry || typeof entry !== 'object')
        return false;
    const candidate = entry;
    if (typeof candidate.id !== 'string' || typeof candidate.prompt !== 'string')
        return false;
    if (candidate.kind === 'mcq') {
        return Array.isArray(candidate.options);
    }
    if (candidate.kind === 'true-false') {
        return Array.isArray(candidate.statements);
    }
    if (candidate.kind === 'essay') {
        return typeof candidate.sampleAnswer === 'string';
    }
    return false;
}
function isCompactQuestionRef(entry) {
    if (!entry || typeof entry !== 'object')
        return false;
    const candidate = entry;
    return (typeof candidate.id === 'string' &&
        (candidate.kind === 'mcq' || candidate.kind === 'true-false' || candidate.kind === 'essay'));
}
function isValidOptionOrder(order, length) {
    if (!Array.isArray(order) || order.length !== length)
        return false;
    const seen = new Set();
    for (const idx of order) {
        if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx >= length || seen.has(idx)) {
            return false;
        }
        seen.add(idx);
    }
    return true;
}
function computeOptionOrder(shuffledOptions, sourceOptions, shuffledAnswerIndex, sourceAnswerIndex) {
    if (shuffledOptions.length !== sourceOptions.length)
        return null;
    const used = new Array(sourceOptions.length).fill(false);
    const order = [];
    for (let i = 0; i < shuffledOptions.length; i += 1) {
        const opt = shuffledOptions[i];
        let matchIdx = -1;
        if (i === shuffledAnswerIndex &&
            !used[sourceAnswerIndex] &&
            sourceOptions[sourceAnswerIndex] === opt) {
            matchIdx = sourceAnswerIndex;
        }
        else {
            for (let j = 0; j < sourceOptions.length; j += 1) {
                if (used[j])
                    continue;
                if (i !== shuffledAnswerIndex &&
                    j === sourceAnswerIndex &&
                    shuffledOptions[shuffledAnswerIndex] === opt) {
                    continue;
                }
                if (sourceOptions[j] === opt) {
                    matchIdx = j;
                    break;
                }
            }
            if (matchIdx === -1) {
                for (let j = 0; j < sourceOptions.length; j += 1) {
                    if (!used[j] && sourceOptions[j] === opt) {
                        matchIdx = j;
                        break;
                    }
                }
            }
        }
        if (matchIdx === -1)
            return null;
        used[matchIdx] = true;
        order.push(matchIdx);
    }
    if (order[shuffledAnswerIndex] !== sourceAnswerIndex) {
        return null;
    }
    return order;
}
function isIdentityOrder(order) {
    for (let i = 0; i < order.length; i += 1) {
        if (order[i] !== i)
            return false;
    }
    return true;
}
function compactQuestion(subjectId, examId, question) {
    const source = findSourceQuestion(subjectId, examId, question.kind, question.id);
    if (!source || source.kind !== question.kind) {
        return question;
    }
    if (question.kind === 'mcq' && source.kind === 'mcq') {
        if (source.prompt !== question.prompt ||
            source.explanation !== question.explanation ||
            (source.passage?.content ?? '') !== (question.passage?.content ?? '') ||
            (source.passage?.title ?? '') !== (question.passage?.title ?? '') ||
            (source.image?.src ?? '') !== (question.image?.src ?? '')) {
            return question;
        }
        const order = computeOptionOrder(question.options, source.options, question.answerIndex, source.answerIndex);
        if (!order) {
            return question;
        }
        const ref = {
            id: question.id,
            kind: 'mcq',
            ...(question.points !== source.points ? { points: question.points } : {}),
            ...(!isIdentityOrder(order) ? { optionOrder: order } : {}),
        };
        return ref;
    }
    if (question.kind === 'true-false' && source.kind === 'true-false') {
        if (source.prompt !== question.prompt ||
            (source.passage?.content ?? '') !== (question.passage?.content ?? '') ||
            (source.passage?.title ?? '') !== (question.passage?.title ?? '') ||
            source.statements.length !== question.statements.length) {
            return question;
        }
        for (let i = 0; i < source.statements.length; i += 1) {
            const a = source.statements[i];
            const b = question.statements[i];
            if (a.id !== b.id || a.text !== b.text || a.answer !== b.answer || a.explanation !== b.explanation) {
                return question;
            }
        }
        const ref = {
            id: question.id,
            kind: 'true-false',
            ...(question.pointsPerStatement !== source.pointsPerStatement
                ? { pointsPerStatement: question.pointsPerStatement }
                : {}),
        };
        return ref;
    }
    if (question.kind === 'essay' && source.kind === 'essay') {
        if (source.prompt !== question.prompt ||
            source.sampleAnswer !== question.sampleAnswer ||
            (source.passage?.content ?? '') !== (question.passage?.content ?? '') ||
            (source.passage?.title ?? '') !== (question.passage?.title ?? '') ||
            (source.image?.src ?? '') !== (question.image?.src ?? '')) {
            return question;
        }
        const ref = {
            id: question.id,
            kind: 'essay',
            ...(question.points !== source.points ? { points: question.points } : {}),
        };
        return ref;
    }
    return question;
}
function hydrateQuestion(subjectId, examId, entry) {
    if (isFullExamQuestion(entry)) {
        return entry;
    }
    if (!isCompactQuestionRef(entry)) {
        return null;
    }
    const source = findSourceQuestion(subjectId, examId, entry.kind, entry.id);
    if (!source || source.kind !== entry.kind) {
        return null;
    }
    if (entry.kind === 'mcq' && source.kind === 'mcq') {
        const order = entry.optionOrder;
        if (order && isValidOptionOrder(order, source.options.length)) {
            const options = order.map((idx) => source.options[idx]);
            const mappedAnswerIndex = order.indexOf(source.answerIndex);
            const answerIndex = (mappedAnswerIndex >= 0 && mappedAnswerIndex < 4 ? mappedAnswerIndex : source.answerIndex);
            return {
                ...source,
                options,
                answerIndex,
                points: typeof entry.points === 'number' ? entry.points : source.points,
            };
        }
        return {
            ...source,
            options: [...source.options],
            points: typeof entry.points === 'number' ? entry.points : source.points,
        };
    }
    if (entry.kind === 'true-false' && source.kind === 'true-false') {
        return {
            ...source,
            statements: source.statements.map((stmt) => ({ ...stmt })),
            pointsPerStatement: typeof entry.pointsPerStatement === 'number'
                ? entry.pointsPerStatement
                : source.pointsPerStatement,
        };
    }
    if (entry.kind === 'essay' && source.kind === 'essay') {
        return {
            ...source,
            points: typeof entry.points === 'number' ? entry.points : source.points,
        };
    }
    return null;
}
function compactExamSnapshot(subjectId, exam) {
    return {
        id: exam.id,
        title: exam.title,
        subtitle: exam.subtitle,
        durationMinutes: exam.durationMinutes,
        sourceLabel: exam.sourceLabel,
        questions: exam.questions.map((question) => compactQuestion(subjectId, exam.id, question)),
    };
}
function hydrateExamSnapshot(subjectId, compact) {
    const questions = [];
    for (const entry of compact.questions) {
        const hydrated = hydrateQuestion(subjectId, compact.id, entry);
        if (hydrated) {
            questions.push(hydrated);
        }
    }
    return {
        id: compact.id,
        title: compact.title,
        subtitle: typeof compact.subtitle === 'string' ? compact.subtitle : '',
        durationMinutes: typeof compact.durationMinutes === 'number' ? compact.durationMinutes : 45,
        sourceLabel: typeof compact.sourceLabel === 'string' ? compact.sourceLabel : '',
        questions,
    };
}
function compactAttempt(attempt) {
    const { examSnapshot, ...rest } = attempt;
    return {
        ...rest,
        compactExam: compactExamSnapshot(attempt.subjectId, examSnapshot),
    };
}
function emptyStudyProgress() {
    return { mastered: [], bestExams: {}, attempts: [] };
}
function hasValidStudyExam(value) {
    if (!value || typeof value !== 'object')
        return false;
    const exam = value;
    return typeof exam.id === 'string' && Array.isArray(exam.questions);
}
function hasValidCompactExam(value) {
    if (!value || typeof value !== 'object')
        return false;
    const compact = value;
    return typeof compact.id === 'string' && Array.isArray(compact.questions);
}
function isValidStoredAttemptRecord(value) {
    if (!value || typeof value !== 'object')
        return false;
    const item = value;
    return (typeof item.id === 'string' &&
        typeof item.subjectId === 'string' &&
        typeof item.examId === 'string' &&
        typeof item.examTitle === 'string' &&
        (item.mode === 'sample' || item.mode === 'practice') &&
        typeof item.submittedAt === 'number' &&
        typeof item.score === 'number' &&
        typeof item.maxScore === 'number' &&
        (hasValidStudyExam(item.examSnapshot) || hasValidCompactExam(item.compactExam)));
}
function normalizeAttemptRecord(item) {
    const rawEssayImages = item.essayImages && typeof item.essayImages === 'object'
        ? Object.fromEntries(Object.entries(item.essayImages).filter((entry) => typeof entry[0] === 'string' &&
            typeof entry[1] === 'string' &&
            entry[1].startsWith('data:image/')))
        : undefined;
    const essayImages = rawEssayImages && Object.keys(rawEssayImages).length > 0 ? rawEssayImages : undefined;
    return {
        ...item,
        objectiveScore: typeof item.objectiveScore === 'number' ? item.objectiveScore : 0,
        objectiveMax: typeof item.objectiveMax === 'number' ? item.objectiveMax : 0,
        essayScore: typeof item.essayScore === 'number' ? item.essayScore : 0,
        essayMax: typeof item.essayMax === 'number' ? item.essayMax : 0,
        mcqAnswers: item.mcqAnswers && typeof item.mcqAnswers === 'object' ? item.mcqAnswers : {},
        tfAnswers: item.tfAnswers && typeof item.tfAnswers === 'object' ? item.tfAnswers : {},
        essayAnswers: item.essayAnswers && typeof item.essayAnswers === 'object' ? item.essayAnswers : {},
        ...(essayImages ? { essayImages } : { essayImages: undefined }),
        essayGrades: item.essayGrades && typeof item.essayGrades === 'object' ? item.essayGrades : {},
        imperfectIds: Array.isArray(item.imperfectIds)
            ? item.imperfectIds.filter((id) => typeof id === 'string')
            : [],
    };
}
function hydrateAttempt(attempt) {
    const raw = attempt;
    let examSnapshot;
    if (hasValidStudyExam(raw.examSnapshot)) {
        examSnapshot = raw.examSnapshot;
    }
    else if (hasValidCompactExam(raw.compactExam)) {
        examSnapshot = hydrateExamSnapshot(raw.subjectId, raw.compactExam);
    }
    else {
        examSnapshot = {
            id: raw.examId,
            title: raw.examTitle,
            subtitle: '',
            durationMinutes: 45,
            sourceLabel: '',
            questions: [],
        };
    }
    const { compactExam: _compact, ...withoutCompact } = raw;
    void _compact;
    return normalizeAttemptRecord({
        ...withoutCompact,
        examSnapshot,
    });
}
function loadStudyProgress() {
    if (typeof window === 'undefined')
        return emptyStudyProgress();
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw)
            return emptyStudyProgress();
        const parsed = JSON.parse(raw);
        return {
            mastered: Array.isArray(parsed.mastered)
                ? parsed.mastered.filter((item) => typeof item === 'string')
                : [],
            bestExams: parsed.bestExams && typeof parsed.bestExams === 'object'
                ? parsed.bestExams
                : {},
            attempts: Array.isArray(parsed.attempts)
                ? parsed.attempts.filter(isValidStoredAttemptRecord).map(hydrateAttempt)
                : [],
        };
    }
    catch {
        return emptyStudyProgress();
    }
}
function isQuotaError(err) {
    if (!err || typeof err !== 'object')
        return false;
    const e = err;
    return (e.name === 'QuotaExceededError' ||
        e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        e.code === 22 ||
        e.code === 1014);
}
function isSecurityError(err) {
    if (!err || typeof err !== 'object')
        return false;
    const e = err;
    return e.name === 'SecurityError';
}
function hasEssayImages(attempt) {
    return Boolean(attempt.essayImages && Object.keys(attempt.essayImages).length > 0);
}
function stripImagesFromAttempt(attempt) {
    if (!attempt.essayImages)
        return attempt;
    const { essayImages: _dropped, ...rest } = attempt;
    void _dropped;
    return rest;
}
function persistStudyProgress(progress) {
    if (typeof window === 'undefined')
        return progress;
    let hydratedAttempts = progress.attempts.slice(0, exports.MAX_ATTEMPTS).map(hydrateAttempt);
    let storedAttempts = hydratedAttempts.map(compactAttempt);
    while (true) {
        const storedCandidate = {
            mastered: progress.mastered,
            bestExams: progress.bestExams,
            attempts: storedAttempts,
        };
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(storedCandidate));
            return {
                ...progress,
                attempts: hydratedAttempts,
            };
        }
        catch (err) {
            if (!isQuotaError(err) && isSecurityError(err)) {
                return progress;
            }
            // Phase 1: First strip essayImages from the oldest attempts (preserving text/scores/grades)
            const imageIndices = [];
            for (let i = storedAttempts.length - 1; i >= 0; i -= 1) {
                if (hasEssayImages(storedAttempts[i])) {
                    imageIndices.push(i);
                }
            }
            if (imageIndices.length > 0) {
                const stripCount = Math.max(1, Math.min(10, Math.ceil(imageIndices.length * 0.15)));
                const toStrip = new Set(imageIndices.slice(0, stripCount));
                hydratedAttempts = hydratedAttempts.map((item, idx) => toStrip.has(idx) ? stripImagesFromAttempt(item) : item);
                storedAttempts = storedAttempts.map((item, idx) => toStrip.has(idx) ? stripImagesFromAttempt(item) : item);
                continue;
            }
            // Phase 2: Only if still full after stripping images, drop oldest attempts in small chunks (5% / min 10)
            if (storedAttempts.length > 1) {
                const dropCount = storedAttempts.length <= 10
                    ? 1
                    : Math.min(storedAttempts.length - 1, Math.max(10, Math.ceil(storedAttempts.length * 0.05)));
                hydratedAttempts = hydratedAttempts.slice(0, storedAttempts.length - dropCount);
                storedAttempts = storedAttempts.slice(0, storedAttempts.length - dropCount);
                continue;
            }
            // Final fallback if even 1 attempt exceeds quota (or generic DOMException)
            if (storedAttempts.length === 1) {
                hydratedAttempts = [];
                storedAttempts = [];
                continue;
            }
            // Privacy mode / storage completely unavailable
            return progress;
        }
    }
}
function saveStudyProgress(progress) {
    persistStudyProgress(progress);
    (0, study_sync_1.markStudySyncDirty)();
}
function recordExamScore(examId, score, maxScore) {
    const current = loadStudyProgress();
    const prev = current.bestExams[examId];
    const next = {
        ...current,
        bestExams: {
            ...current.bestExams,
            [examId]: prev && prev.score > score
                ? prev
                : {
                    score,
                    maxScore,
                    updatedAt: Date.now(),
                },
        },
    };
    const saved = persistStudyProgress(next);
    (0, study_sync_1.markStudySyncDirty)();
    return saved;
}
function saveExamAttempt(attempt) {
    const current = loadStudyProgress();
    const hydrated = hydrateAttempt(attempt);
    const prevBest = current.bestExams[hydrated.examId];
    const nextAttempts = [hydrated, ...current.attempts.filter((item) => item.id !== hydrated.id)].slice(0, exports.MAX_ATTEMPTS);
    const next = {
        ...current,
        bestExams: {
            ...current.bestExams,
            [hydrated.examId]: prevBest && prevBest.score > hydrated.score
                ? prevBest
                : {
                    score: hydrated.score,
                    maxScore: hydrated.maxScore,
                    updatedAt: hydrated.submittedAt,
                },
        },
        attempts: nextAttempts,
    };
    const saved = persistStudyProgress(next);
    (0, study_sync_1.markStudySyncDirty)();
    void (0, study_sync_1.syncStudyHistorySilently)(saved, { force: true });
    return saved;
}
function deleteExamAttempt(attemptId) {
    const current = loadStudyProgress();
    const next = {
        ...current,
        attempts: current.attempts.filter((item) => item.id !== attemptId),
    };
    const saved = persistStudyProgress(next);
    (0, study_sync_1.markStudySyncDirty)();
    return saved;
}
function formatAttemptDateTime(timestamp) {
    const d = new Date(timestamp);
    if (Number.isNaN(d.getTime()))
        return '';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm} ${hh}:${min}`;
}
