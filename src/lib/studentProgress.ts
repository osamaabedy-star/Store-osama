export interface QuizProgressRecord {
  bestPct: number;
  lastPct: number;
  attempts: number;
  updatedAtMs: number;
}

export interface SpeedReadingProgressRecord {
  bestWpm: number;
  lastWpm: number;
  bestComprehensionPct: number;
  lastComprehensionPct: number;
  attempts: number;
  updatedAtMs: number;
}

interface StudentProfilePrefs {
  studentName: string;
  recipientPhone: string;
}

const QUIZ_PROGRESS_KEY = 'osama_quiz_progress_v1';
const READING_PROGRESS_KEY = 'osama_speed_reading_progress_v1';
const STUDENT_PREFS_KEY = 'osama_student_report_prefs_v1';

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAllQuizProgress(): Record<string, QuizProgressRecord> {
  return readJson<Record<string, QuizProgressRecord>>(QUIZ_PROGRESS_KEY, {});
}

export function saveQuizAttempt(lessonId: string, pct: number): Record<string, QuizProgressRecord> {
  const current = loadAllQuizProgress();
  const prev = current[lessonId];
  const nextRecord: QuizProgressRecord = {
    bestPct: prev ? Math.max(prev.bestPct, pct) : pct,
    lastPct: pct,
    attempts: (prev?.attempts || 0) + 1,
    updatedAtMs: Date.now(),
  };
  const updated = { ...current, [lessonId]: nextRecord };
  writeJson(QUIZ_PROGRESS_KEY, updated);
  return updated;
}

export function loadAllSpeedReadingProgress(): Record<string, SpeedReadingProgressRecord> {
  return readJson<Record<string, SpeedReadingProgressRecord>>(READING_PROGRESS_KEY, {});
}

export function saveSpeedReadingAttempt(
  lessonId: string,
  wpm: number,
  comprehensionPct: number
): Record<string, SpeedReadingProgressRecord> {
  const current = loadAllSpeedReadingProgress();
  const prev = current[lessonId];
  const nextRecord: SpeedReadingProgressRecord = {
    bestWpm: prev ? Math.max(prev.bestWpm, wpm) : wpm,
    lastWpm: wpm,
    bestComprehensionPct: prev ? Math.max(prev.bestComprehensionPct, comprehensionPct) : comprehensionPct,
    lastComprehensionPct: comprehensionPct,
    attempts: (prev?.attempts || 0) + 1,
    updatedAtMs: Date.now(),
  };
  const updated = { ...current, [lessonId]: nextRecord };
  writeJson(READING_PROGRESS_KEY, updated);
  return updated;
}

export function loadStudentReportPrefs(): StudentProfilePrefs {
  const raw = readJson<Partial<StudentProfilePrefs>>(STUDENT_PREFS_KEY, {});
  return {
    studentName: typeof raw.studentName === 'string' ? raw.studentName : '',
    recipientPhone: typeof raw.recipientPhone === 'string' ? raw.recipientPhone : '',
  };
}

export function saveStudentReportPrefs(prefs: StudentProfilePrefs): void {
  writeJson(STUDENT_PREFS_KEY, {
    studentName: prefs.studentName.trim().slice(0, 60),
    recipientPhone: prefs.recipientPhone.trim().slice(0, 24),
  });
}

export function normalizeWhatsAppDigits(rawInput: string): string {
  const arabicDigitsConverted = rawInput.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
  let digits = arabicDigitsConverted.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('05') && digits.length === 10) {
    digits = `966${digits.slice(1)}`;
  } else if (digits.startsWith('5') && digits.length === 9) {
    digits = `966${digits}`;
  } else if (digits.startsWith('01') && digits.length === 11) {
    digits = `20${digits.slice(1)}`;
  }
  return digits.length >= 8 && digits.length <= 15 ? digits : '';
}

export function formatDurationArabic(totalSeconds: number): string {
  const secs = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  if (m === 0) return `${s} ثانية`;
  if (s === 0) return `${m} ${m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتان' : m <= 10 ? 'دقائق' : 'دقيقة'}`;
  return `${m} د و ${s} ث`;
}
