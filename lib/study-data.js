"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.examSchedule = exports.studySubjects = void 0;
exports.getSubjectById = getSubjectById;
exports.findEssayQuestion = findEssayQuestion;
const cong_nghe_1 = require("@/lib/study/cong-nghe");
const dia_li_1 = require("@/lib/study/dia-li");
const gdcd_1 = require("@/lib/study/gdcd");
const khtn_1 = require("@/lib/study/khtn");
const lich_su_1 = require("@/lib/study/lich-su");
const ngu_van_1 = require("@/lib/study/ngu-van");
const tieng_anh_1 = require("@/lib/study/tieng-anh");
const tin_hoc_1 = require("@/lib/study/tin-hoc");
const toan_1 = require("@/lib/study/toan");
exports.studySubjects = [
    cong_nghe_1.congNgheSubject,
    gdcd_1.gdcdSubject,
    dia_li_1.diaLiSubject,
    lich_su_1.lichSuSubject,
    khtn_1.khtnSubject,
    tieng_anh_1.tiengAnhSubject,
    toan_1.toanSubject,
    ngu_van_1.nguVanSubject,
    tin_hoc_1.tinHocSubject,
];
exports.examSchedule = [
    { day: 'Thứ 3', date: '22/12', subjects: 'Công nghệ 6 • GDCD 6', duration: '45 phút / môn' },
    { day: 'Thứ 4', date: '23/12', subjects: 'Địa lí 6 • Lịch sử 6', duration: '45 phút / môn' },
    { day: 'Thứ 5', date: '24/12', subjects: 'KHTN 6', duration: '90 phút' },
    { day: 'Thứ 6', date: '25/12', subjects: 'Tiếng Anh 6', duration: '60 phút' },
    { day: 'Thứ 2', date: '28/12', subjects: 'Toán 6 (15h30 – 17h00)', duration: '90 phút' },
    { day: 'Thứ 3', date: '29/12', subjects: 'Ngữ văn 6 (15h30 – 17h00)', duration: '90 phút' },
    { day: 'Theo TKB', date: 'Trong tuần', subjects: 'Tin học 6', duration: '45 phút' },
];
function getSubjectById(id) {
    return exports.studySubjects.find((item) => item.id === id);
}
function findEssayQuestion(subjectId, examId, questionId) {
    const subject = getSubjectById(subjectId);
    if (!subject)
        return null;
    const isRandomExam = examId.startsWith(`${subject.id}-random`);
    if (!isRandomExam) {
        const exams = [subject.sampleExam, ...subject.practiceExams];
        const exam = exams.find((item) => item.id === examId);
        if (exam) {
            const question = exam.questions.find((q) => q.kind === 'essay' && q.id === questionId);
            if (question) {
                return { subjectName: subject.name, question };
            }
        }
    }
    // Search questionPool.essays (used by random exams, and safe fallback if not in fixed exams)
    const poolEssay = subject.questionPool?.essays.find((q) => q.id === questionId);
    if (poolEssay) {
        let points = poolEssay.points;
        if (isRandomExam && poolEssay.tag && subject.examBlueprint?.essaySlotTags) {
            const slotIdx = subject.examBlueprint.essaySlotTags.indexOf(poolEssay.tag);
            if (slotIdx >= 0 && subject.examBlueprint.essaySlotPoints[slotIdx] !== undefined) {
                points = subject.examBlueprint.essaySlotPoints[slotIdx];
            }
        }
        return {
            subjectName: subject.name,
            question: points === poolEssay.points ? poolEssay : { ...poolEssay, points },
        };
    }
    // Final fallback: search across sampleExam and practiceExams in case examId differed
    const allFixedExams = [subject.sampleExam, ...subject.practiceExams];
    for (const exam of allFixedExams) {
        const question = exam.questions.find((q) => q.kind === 'essay' && q.id === questionId);
        if (question) {
            return { subjectName: subject.name, question };
        }
    }
    return null;
}
