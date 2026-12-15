export type KnowledgePoint = {
  id: string;
  /** Short sentence with [[keyword]] markers for highlighted terms */
  text: string;
  /** Optional short example or tip */
  note?: string;
};

export type KnowledgeTable = {
  caption?: string;
  headers: string[];
  rows: string[][];
};

export type StudyImage = {
  src: string;
  alt: string;
  caption?: string;
};

export type KnowledgeSection = {
  id: string;
  title: string;
  summary?: string;
  points: KnowledgePoint[];
  table?: KnowledgeTable;
  image?: StudyImage;
};

export type StudyPassage = {
  title?: string;
  content: string;
};

export type McqQuestion = {
  kind: 'mcq';
  id: string;
  /** Supports [[highlight]] and __underlined__ markers */
  prompt: string;
  passage?: StudyPassage;
  image?: StudyImage;
  options: [string, string, string, string];
  answerIndex: 0 | 1 | 2 | 3;
  points: number;
  /** Short 1-2 sentence Vietnamese explanation for feedback */
  explanation: string;
};

export type TrueFalseStatement = {
  id: string;
  text: string;
  answer: boolean;
  explanation: string;
};

export type TrueFalseQuestion = {
  kind: 'true-false';
  id: string;
  prompt: string;
  passage?: StudyPassage;
  statements: TrueFalseStatement[];
  pointsPerStatement: number;
};

export type RubricCriterion = {
  /** Human-readable key idea shown in feedback */
  label: string;
  /** Relative weight of this idea within the question */
  weight: number;
  /**
   * Required keyword slots. Each slot can separate synonyms with '|',
   * e.g. "tây sang đông|tây -> đông".
   */
  keywords: string[];
};

export type EssayQuestion = {
  kind: 'essay';
  id: string;
  tag?: string;
  prompt: string;
  passage?: StudyPassage;
  image?: StudyImage;
  points: number;
  /** Full model answer supporting [[keyword]] highlights */
  sampleAnswer: string;
  sampleTable?: KnowledgeTable;
  rubric: RubricCriterion[];
  hint?: string;
};

export type ExamBlueprint = {
  mcqCount: number;
  mcqPoints: number;
  trueFalseCount?: number;
  trueFalsePointsPerStatement?: number;
  essaySlotPoints: number[];
  essaySlotTags?: string[];
  durationMinutes: number;
  titlePrefix: string;
};

export type QuestionPool = {
  mcqs: McqQuestion[];
  trueFalses?: TrueFalseQuestion[];
  essays: EssayQuestion[];
};

export type ExamQuestion = McqQuestion | TrueFalseQuestion | EssayQuestion;

export type StudyExam = {
  id: string;
  title: string;
  subtitle: string;
  durationMinutes: number;
  sourceLabel: string;
  questions: ExamQuestion[];
};

export type SubjectId =
  | 'khtn'
  | 'dia-li'
  | 'lich-su'
  | 'cong-nghe'
  | 'gdcd'
  | 'tieng-anh'
  | 'toan'
  | 'ngu-van'
  | 'tin-hoc';

export type SubjectStudy = {
  id: SubjectId;
  name: string;
  shortName: string;
  icon: string;
  accent: string;
  accentSoft: string;
  examSchedule: string;
  scope: string;
  knowledge: KnowledgeSection[];
  sampleExam: StudyExam;
  practiceExams: StudyExam[];
  examBlueprint: ExamBlueprint;
  questionPool: QuestionPool;
};

export type EssayGradeResult = {
  score: number;
  maxScore: number;
  method: 'ai' | 'keyword';
  provider?: string;
  recognizedText?: string;
  improvedAnswer?: string;
  feedback: string;
  strengths: string[];
  missingIdeas: string[];
  matchedKeywords: string[];
};

export type ExamScheduleEntry = {
  day: string;
  date: string;
  subjects: string;
  duration: string;
};
