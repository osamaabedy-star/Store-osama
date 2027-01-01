export const FIELD_LIMITS = {
  storeNameMax: 80,
  taglineMax: 160,
  tiktokHandleMax: 60,
  whatsappMin: 8,
  whatsappMax: 20,
  currencyMax: 16,
  transferTitleMax: 80,
  transferInstructionsMax: 600,
  transferAccountMax: 120,
  transferAccountNameMax: 100,
  closedStageMessageMax: 300,
  closedStoreMessageMax: 300,
  closedQuizMessageMax: 300,
  closedSpeedReadingMessageMax: 300,
  closedCertificatesMessageMax: 300,
  promoBannerMax: 800,
  titleMax: 120,
  gradeMax: 60,
  subjectMax: 60,
  descriptionMax: 800,
  coverUrlMax: 120000,
  driveUrlMax: 1000,
  maxPreviewPages: 7,
  bundleTitleMax: 120,
  bundleSubtitleMax: 240,
  maxBundleNotes: 20,
  maxHiddenBundleGrades: 30,
  appIconMax: 120000,
  quizUnitTitleMax: 140,
  quizLessonTitleMax: 160,
  quizPromptMax: 600,
  quizExplanationMax: 600,
  quizSkillMax: 80,
  quizMaxQuestionsPerLesson: 50,
  readingPassageMax: 12000,
  readingMaxQuestionsPerLesson: 30,
} as const;

export const WHATSAPP_PATTERN = /^[0-9]{8,20}$/;

export type StageId = 'primary' | 'prep' | 'secondary' | 'staff';

export type SemesterId = 'first' | 'second' | 'both';

export const SEMESTERS: Array<{ id: 'first' | 'second'; label: string }> = [
  { id: 'first', label: 'الفصل الدراسي الأول' },
  { id: 'second', label: 'الفصل الدراسي الثاني' },
];

export const DEFAULT_SUBJECTS: string[] = [
  'لغتي',
  'رياضيات',
  'علوم',
  'انجليزي',
];

export const SUBJECT_SUGGESTIONS: string[] = [...DEFAULT_SUBJECTS];

export interface EducationStage {
  id: StageId;
  label: string;
  grades: string[];
}

export const EDUCATION_STAGES: EducationStage[] = [
  {
    id: 'primary',
    label: 'المرحلة الابتدائية',
    grades: [
      'الصف الأول الابتدائي',
      'الصف الثاني الابتدائي',
      'الصف الثالث الابتدائي',
      'الصف الرابع الابتدائي',
      'الصف الخامس الابتدائي',
      'الصف السادس الابتدائي',
    ],
  },
  {
    id: 'prep',
    label: 'المرحلة المتوسطة',
    grades: [
      'الصف الأول المتوسط',
      'الصف الثاني المتوسط',
      'الصف الثالث المتوسط',
    ],
  },
  {
    id: 'secondary',
    label: 'المرحلة الثانوية',
    grades: [
      'الصف الأول الثانوي',
      'الصف الثاني الثانوي',
      'الصف الثالث الثانوي',
    ],
  },
  {
    id: 'staff',
    label: 'الكادر التعليمي',
    grades: [
      'ملفات الكادر التعليمي',
      'تحضير الدروس',
      'اختبارات ونماذج',
      'استراتيجيات وأوراق عمل',
    ],
  },
];

export const ALL_GRADES = EDUCATION_STAGES.flatMap((s) => s.grades);

const LEGACY_GRADE_MAP: Record<string, string> = {
  'الصف الأول الإعدادي': 'الصف الأول المتوسط',
  'الصف الثاني الإعدادي': 'الصف الثاني المتوسط',
  'الصف الثالث الإعدادي': 'الصف الثالث المتوسط',
};

const REVERSE_LEGACY_GRADE_MAP: Record<string, string> = {
  'الصف الأول المتوسط': 'الصف الأول الإعدادي',
  'الصف الثاني المتوسط': 'الصف الثاني الإعدادي',
  'الصف الثالث المتوسط': 'الصف الثالث الإعدادي',
};

export function normalizeGradeLabel(grade: string): string {
  return LEGACY_GRADE_MAP[grade] || grade;
}

export function getStageForGrade(grade: string): EducationStage | undefined {
  const normalized = normalizeGradeLabel(grade);
  return EDUCATION_STAGES.find((stage) => stage.grades.includes(normalized));
}

export type BundlePromoMode = 'tiered' | 'b2g1' | 'flat' | 'off';
export type PromoBannerStyle = 'emerald' | 'dark' | 'warm';

export interface StoreSettings {
  storeName: string;
  tagline: string;
  tiktokHandle: string;
  whatsappNumber: string;
  currency: string;
  transferTitle: string;
  transferInstructions: string;
  transferAccountNumber: string;
  transferAccountName: string;
  closedStages: string[];
  closedGrades: string[];
  closedStageMessage: string;
  isStoreClosed?: boolean;
  closedStoreMessage?: string;
  closedSemesters?: string[];
  closedSubjects?: string[];
  bundlePromoMode?: BundlePromoMode;
  tier2Percent?: number;
  tier3Percent?: number;
  tier4Percent?: number;
  flatBundlePercent?: number;
  fullGradeBundlePercent?: number;
  promoBannerEnabled?: boolean;
  promoBannerText?: string;
  promoBannerStyle?: PromoBannerStyle;
  hiddenAutoBundleGrades?: string[];
  appIconUrl?: string;
  isQuizClosed?: boolean;
  closedQuizMessage?: string;
  isSpeedReadingClosed?: boolean;
  closedSpeedReadingMessage?: string;
}

/**
 * Gate for the «شهادات تقدير» section. It travels inside closedSubjects because
 * the Firestore rules whitelist the keys of storeSettings/main; the value can
 * never collide with a real subject name.
 */
export const CERTIFICATES_CLOSED_KEY = '__certificates_closed__';
export const CERTIFICATES_CLOSED_MESSAGE = 'قسم شهادات التقدير مغلق حالياً للتجهيز، نعود قريباً.';

export function isCertificatesSectionClosed(settings: StoreSettings): boolean {
  return (settings.closedSubjects || []).includes(CERTIFICATES_CLOSED_KEY);
}

export function withCertificatesClosed(settings: StoreSettings, closed: boolean): string[] {
  const current = (settings.closedSubjects || []).filter((s) => s !== CERTIFICATES_CLOSED_KEY);
  return closed ? [...current, CERTIFICATES_CLOSED_KEY] : current;
}

/**
 * The certificates section is a temporary offer, so it is reached through a floating
 * button instead of a tab. These two flags ride in closedSubjects for the same reason
 * the lock does: the Firestore rules whitelist the keys of storeSettings/main, so a new
 * field would block every settings save until the rules are redeployed.
 */
export const CERT_FLOAT_HIDDEN_KEY = '__certificates_float_hidden__';
export const DEFAULT_SEMESTER_PREFIX = '__default_semester__:';

export type DefaultSemester = 'all' | 'first' | 'second';

export function isCertificatesFloatHidden(settings: StoreSettings): boolean {
  return (settings.closedSubjects || []).includes(CERT_FLOAT_HIDDEN_KEY);
}

export function withCertificatesFloatHidden(
  settings: StoreSettings,
  hidden: boolean
): string[] {
  const current = (settings.closedSubjects || []).filter((s) => s !== CERT_FLOAT_HIDDEN_KEY);
  return hidden ? [...current, CERT_FLOAT_HIDDEN_KEY] : current;
}

/** Hides the floating «شرح مصوّر» video button for good. Same reason as above: it rides
 * inside closedSubjects so the Firestore key whitelist stays untouched. */
export const HOWTO_FLOAT_HIDDEN_KEY = '__howto_float_hidden__';

export function isHowToFloatHidden(settings: StoreSettings): boolean {
  return (settings.closedSubjects || []).includes(HOWTO_FLOAT_HIDDEN_KEY);
}

export function withHowToFloatHidden(settings: StoreSettings, hidden: boolean): string[] {
  const current = (settings.closedSubjects || []).filter((s) => s !== HOWTO_FLOAT_HIDDEN_KEY);
  return hidden ? [...current, HOWTO_FLOAT_HIDDEN_KEY] : current;
}

export function getDefaultSemester(settings: StoreSettings): DefaultSemester {
  const raw = (settings.closedSubjects || []).find((s) => s.startsWith(DEFAULT_SEMESTER_PREFIX));
  if (!raw) return 'all';
  const value = raw.slice(DEFAULT_SEMESTER_PREFIX.length);
  return value === 'first' || value === 'second' ? value : 'all';
}

export function withDefaultSemester(
  settings: StoreSettings,
  semester: DefaultSemester
): string[] {
  const current = (settings.closedSubjects || []).filter(
    (s) => !s.startsWith(DEFAULT_SEMESTER_PREFIX)
  );
  return semester === 'all' ? current : [...current, `${DEFAULT_SEMESTER_PREFIX}${semester}`];
}

export function isGradeOpen(grade: string, settings: StoreSettings): boolean {
  const normalized = normalizeGradeLabel(grade);
  const legacyAlt = REVERSE_LEGACY_GRADE_MAP[normalized];
  if (settings.closedGrades?.includes(normalized)) return false;
  if (legacyAlt && settings.closedGrades?.includes(legacyAlt)) return false;
  const stage = getStageForGrade(normalized);
  if (stage && settings.closedStages?.includes(stage.id)) return false;
  return true;
}

export function isStageOpen(stageId: StageId, settings: StoreSettings): boolean {
  return !settings.closedStages?.includes(stageId);
}

export function isSemesterOpen(semesterId: 'first' | 'second', settings: StoreSettings): boolean {
  return !(settings.closedSemesters || []).includes(semesterId);
}

/**
 * One key for a subject however it is spelled. The banks say «الرياضيات»/«العلوم»,
 * the notes catalog and the default list say «رياضيات»/«علوم», and لغتي shows up as
 * «لغتي الجميلة» / «لغتي الخالدة»; all of those have to resolve to the same subject.
 */
export function canonicalSubject(subject: string): string {
  let value = (subject || '')
    .replace(/[\u064B-\u0652\u0670\u0640\u200e\u200f]/g, '')
    .trim();
  value = value.replace(/^ال/, '');
  value = value.replace(/لغتي\s+(الجميلة|الخالدة)/, 'لغتي');
  value = value.replace(/[()\u060C,]/g, ' ').replace(/\s+/g, ' ').trim();
  return value;
}

export function isSubjectOpen(subject: string, settings: StoreSettings): boolean {
  const key = canonicalSubject(subject);
  if (!key) return true;
  return !(settings.closedSubjects || []).some((closed) => canonicalSubject(closed) === key);
}

export function isNoteSemesterOpen(semester: SemesterId | undefined, settings: StoreSettings): boolean {
  const sem = semester || 'both';
  if (sem === 'first') return isSemesterOpen('first', settings);
  if (sem === 'second') return isSemesterOpen('second', settings);
  return isSemesterOpen('first', settings) || isSemesterOpen('second', settings);
}

export interface StudyNote {
  id: string;
  title: string;
  grade: string;
  subject: string;
  semester?: SemesterId;
  description: string;
  price: number;
  originalPrice?: number;
  pageCount: number;
  previewCount: number;
  coverUrl: string;
  isPublished: boolean;
  isNafis?: boolean;
  isFeatured?: boolean;
  hasDriveSource: boolean;
  freeDownloadUrl?: string;
  ownerUid: string;
  isSample?: boolean;
  samplePages?: string[];
  updatedAtMs?: number;
  createdAtMs?: number;
}

export function isNafisNote(
  note: Pick<StudyNote, 'isNafis' | 'title' | 'subject' | 'description'>
): boolean {
  if (note.isNafis) return true;
  return /نافس|nafis/i.test(`${note.title} ${note.subject} ${note.description || ''}`);
}

const RECENT_UPDATE_WINDOW_MS = 21 * 24 * 60 * 60 * 1000;

export function isRecentlyUpdatedNote(
  note: Pick<StudyNote, 'title' | 'description' | 'updatedAtMs' | 'createdAtMs'>,
  nowMs: number = Date.now()
): boolean {
  const ts = note.updatedAtMs || note.createdAtMs || 0;
  if (ts > 0 && nowMs - ts <= RECENT_UPDATE_WINDOW_MS) {
    return true;
  }
  return /محدث|محدّث|المنهج الجديد|144[789]/.test(`${note.title} ${note.description || ''}`);
}

export interface PreviewPageItem {
  pageNumber: number;
  imageDataUrl: string;
}

export interface DownloadCodeBundleItem {
  noteId: string;
  noteTitle: string;
  driveUrl?: string;
}

export interface DownloadCodeItem {
  code: string;
  noteId: string;
  noteTitle: string;
  buyerLabel?: string;
  driveUrl?: string;
  items?: DownloadCodeBundleItem[];
  redeemedIndices?: number[];
  isRevoked: boolean;
  usedCount: number;
  expiresAtMs: number;
  ownerUid: string;
}

export type BundleDiscountMode = 'auto' | 'percent' | 'fixed';

export interface StoreBundle {
  id: string;
  title: string;
  subtitle?: string;
  noteIds: string[];
  discountMode: BundleDiscountMode;
  discountPercent?: number;
  customPrice?: number;
  isActive: boolean;
  isFeatured?: boolean;
  ownerUid: string;
}

export type QuizDifficulty = 'easy' | 'medium' | 'hard';

export interface QuizQuestion {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation?: string;
  skill?: string;
  difficulty?: QuizDifficulty;
  isNafis?: boolean;
  /** 'mcq' (default) is a multiple-choice question; 'written' is an open answer the student writes and self-grades. */
  type?: 'mcq' | 'written';
  /** Optional guiding hint shown before a written answer is attempted. */
  hint?: string;
  /** The model answer shown after the student writes their answer (written questions only). */
  modelAnswer?: string;
}

export interface QuizLesson {
  id: string;
  semester: 'first' | 'second';
  stage: 'primary' | 'prep' | 'secondary';
  grade: string;
  subject: string;
  unitOrder: number;
  unitTitle: string;
  lessonOrder: number;
  lessonTitle: string;
  questions: QuizQuestion[];
  questionCount: number;
  isPublished: boolean;
  ownerUid: string;
  updatedAtMs?: number;
  createdAtMs?: number;
}

export interface SpeedReadingLesson {
  id: string;
  semester: 'first' | 'second';
  stage: 'primary' | 'prep' | 'secondary';
  grade: string;
  subject: string;
  unitOrder: number;
  unitTitle: string;
  lessonOrder: number;
  lessonTitle: string;
  passage: string;
  wordCount: number;
  targetWpm: number;
  questions: QuizQuestion[];
  questionCount: number;
  isPublished: boolean;
  ownerUid: string;
  updatedAtMs?: number;
  createdAtMs?: number;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'مكتبة أسامة إبراهيم',
  tagline: 'مذكرات وملخصات',
  tiktokHandle: '@osam.ibrahem',
  whatsappNumber: '966541334071',
  currency: 'ر.س',
  transferTitle: 'واتساب مباشر',
  transferInstructions: '',
  transferAccountNumber: '',
  transferAccountName: '',
  closedStages: [],
  closedGrades: ['الصف الثالث الثانوي'],
  closedStageMessage: 'هذا القسم مغلق حالياً من إدارة المتجر.',
  isStoreClosed: false,
  closedStoreMessage: 'الموقع مغلق مؤقتاً للتحديث، نعود قريباً.',
  closedSemesters: [],
  // Fail safe: with no settings source at all (Firestore down and no published
  // snapshot) the certificates section stays closed instead of flashing open.
  closedSubjects: [CERTIFICATES_CLOSED_KEY],
  bundlePromoMode: 'tiered',
  tier2Percent: 0,
  tier3Percent: 0,
  tier4Percent: 0,
  flatBundlePercent: 0,
  fullGradeBundlePercent: 0,
  promoBannerEnabled: false,
  promoBannerText: '',
  promoBannerStyle: 'emerald',
  hiddenAutoBundleGrades: [],
  appIconUrl: '',
  isQuizClosed: false,
  closedQuizMessage: 'قسم الأسئلة الإلكترونية مغلق حالياً للتجهيز، نعود قريباً.',
  isSpeedReadingClosed: true,
  closedSpeedReadingMessage: 'قسم القراءة السريعة مغلق حالياً للتجهيز، نعود قريباً.',
};

export const COVER_PRESETS = [
  {
    id: 'math',
    label: 'غلاف أخضر (رياضيات / عام)',
    url: '/src/assets/images/cover_math_notes_1796828265902.jpg',
  },
  {
    id: 'physics',
    label: 'غلاف كحلي (فيزياء / علوم)',
    url: '/src/assets/images/cover_physics_notes_1796828265975.jpg',
  },
  {
    id: 'arabic',
    label: 'غلاف رملي (عربي / مواد أدبية)',
    url: '/src/assets/images/cover_arabic_notes_1796828264407.jpg',
  },
  {
    id: 'chemistry',
    label: 'غلاف فحمي (كيمياء / مراجعة)',
    url: '/src/assets/images/cover_chemistry_notes_1796828264569.jpg',
  },
] as const;

export const GRADE_SUGGESTIONS = ALL_GRADES;
