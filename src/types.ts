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
  titleMax: 120,
  gradeMax: 60,
  subjectMax: 60,
  descriptionMax: 800,
  coverUrlMax: 120000,
  driveUrlMax: 1000,
  maxPreviewPages: 7,
} as const;

export const WHATSAPP_PATTERN = /^[0-9]{8,20}$/;

export type StageId = 'primary' | 'prep' | 'secondary';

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
    label: 'المرحلة الإعدادية',
    grades: [
      'الصف الأول الإعدادي',
      'الصف الثاني الإعدادي',
      'الصف الثالث الإعدادي',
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
];

export const ALL_GRADES = EDUCATION_STAGES.flatMap((s) => s.grades);

export function getStageForGrade(grade: string): EducationStage | undefined {
  return EDUCATION_STAGES.find((stage) => stage.grades.includes(grade));
}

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
}

export function isGradeOpen(grade: string, settings: StoreSettings): boolean {
  if (settings.closedGrades?.includes(grade)) return false;
  const stage = getStageForGrade(grade);
  if (stage && settings.closedStages?.includes(stage.id)) return false;
  return true;
}

export function isStageOpen(stageId: StageId, settings: StoreSettings): boolean {
  return !settings.closedStages?.includes(stageId);
}

export interface StudyNote {
  id: string;
  title: string;
  grade: string;
  subject: string;
  description: string;
  price: number;
  originalPrice?: number;
  pageCount: number;
  previewCount: number;
  coverUrl: string;
  isPublished: boolean;
  hasDriveSource: boolean;
  freeDownloadUrl?: string;
  ownerUid: string;
  isSample?: boolean;
  samplePages?: string[];
}

export interface PreviewPageItem {
  pageNumber: number;
  imageDataUrl: string;
}

export interface DownloadCodeItem {
  code: string;
  noteId: string;
  noteTitle: string;
  buyerLabel?: string;
  driveUrl: string;
  isRevoked: boolean;
  usedCount: number;
  expiresAtMs: number;
  ownerUid: string;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'متجر أستاذ أسامة إبراهيم',
  tagline: 'مذكرات وملخصات',
  tiktokHandle: '@notes_academy',
  whatsappNumber: '966541334071',
  currency: 'ر.س',
  transferTitle: 'واتساب مباشر',
  transferInstructions: '',
  transferAccountNumber: '',
  transferAccountName: '',
  closedStages: [],
  closedGrades: ['الصف الثالث الثانوي'],
  closedStageMessage: 'هذه المرحلة مغلقة حالياً من إدارة المتجر.',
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
