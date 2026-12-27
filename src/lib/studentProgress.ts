export interface QuizProgressRecord {
  bestPct: number;
  lastPct: number;
  attempts: number;
  updatedAtMs: number;
}

export interface SpeedReadingAttemptPoint {
  wpm: number;
  comprehensionPct: number;
  ts: number;
}

export interface SpeedReadingProgressRecord {
  bestWpm: number;
  lastWpm: number;
  bestComprehensionPct: number;
  lastComprehensionPct: number;
  attempts: number;
  updatedAtMs: number;
  history?: SpeedReadingAttemptPoint[];
}

export type SpeedReadingTheme = 'light' | 'sepia' | 'dark';
export type SpeedReadingMode = 'timed' | 'guided' | 'rsvp';
export type SpeedReadingFontScale = 'md' | 'lg' | 'xl';
export type SpeedReadingLineHeight = 'normal' | 'relaxed';
export type SpeedReadingPace = 'slow' | 'medium' | 'fast';
export type SpeedReadingChunkSize = 1 | 2 | 3;

export interface SpeedReadingPrefs {
  theme: SpeedReadingTheme;
  fontScale: SpeedReadingFontScale;
  lineHeight: SpeedReadingLineHeight;
  mode: SpeedReadingMode;
  chunkSize: SpeedReadingChunkSize;
  guidedPace: SpeedReadingPace;
  focusRuler: boolean;
  hideTimer: boolean;
}

export const DEFAULT_SPEED_READING_PREFS: SpeedReadingPrefs = {
  theme: 'light',
  fontScale: 'md',
  lineHeight: 'relaxed',
  mode: 'timed',
  chunkSize: 2,
  guidedPace: 'medium',
  focusRuler: false,
  hideTimer: false,
};

interface StudentProfilePrefs {
  studentName: string;
  recipientPhone: string;
}

const QUIZ_PROGRESS_KEY = 'osama_quiz_progress_v1';
const READING_PROGRESS_KEY = 'osama_speed_reading_progress_v1';
const READING_PREFS_KEY = 'osama_speed_reading_prefs_v1';
const STUDENT_PREFS_KEY = 'osama_student_report_prefs_v1';
const MAX_READING_HISTORY = 8;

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
  const now = Date.now();
  const existingHistory = Array.isArray(prev?.history)
    ? prev.history.filter(
        (h) => h && typeof h.wpm === 'number' && typeof h.comprehensionPct === 'number'
      )
    : prev && typeof prev.lastWpm === 'number'
    ? [{ wpm: prev.lastWpm, comprehensionPct: prev.lastComprehensionPct, ts: prev.updatedAtMs || now }]
    : [];
  const nextHistory = [...existingHistory, { wpm, comprehensionPct, ts: now }].slice(
    -MAX_READING_HISTORY
  );

  const nextRecord: SpeedReadingProgressRecord = {
    bestWpm: prev ? Math.max(prev.bestWpm, wpm) : wpm,
    lastWpm: wpm,
    bestComprehensionPct: prev
      ? Math.max(prev.bestComprehensionPct, comprehensionPct)
      : comprehensionPct,
    lastComprehensionPct: comprehensionPct,
    attempts: (prev?.attempts || 0) + 1,
    updatedAtMs: now,
    history: nextHistory,
  };
  const updated = { ...current, [lessonId]: nextRecord };
  writeJson(READING_PROGRESS_KEY, updated);
  return updated;
}

export function loadSpeedReadingPrefs(): SpeedReadingPrefs {
  const raw = readJson<Partial<SpeedReadingPrefs>>(READING_PREFS_KEY, {});
  const theme: SpeedReadingTheme =
    raw.theme === 'sepia' || raw.theme === 'dark' ? raw.theme : 'light';
  const mode: SpeedReadingMode =
    raw.mode === 'guided' || raw.mode === 'rsvp' ? raw.mode : 'timed';
  const fontScale: SpeedReadingFontScale =
    raw.fontScale === 'lg' || raw.fontScale === 'xl' ? raw.fontScale : 'md';
  const lineHeight: SpeedReadingLineHeight =
    raw.lineHeight === 'normal' ? 'normal' : 'relaxed';
  const guidedPace: SpeedReadingPace =
    raw.guidedPace === 'slow' || raw.guidedPace === 'fast' ? raw.guidedPace : 'medium';
  const chunkSize: SpeedReadingChunkSize =
    raw.chunkSize === 1 || raw.chunkSize === 3 ? raw.chunkSize : 2;
  return {
    theme,
    fontScale,
    lineHeight,
    mode,
    chunkSize,
    guidedPace,
    focusRuler: Boolean(raw.focusRuler),
    hideTimer: Boolean(raw.hideTimer),
  };
}

export function saveSpeedReadingPrefs(prefs: SpeedReadingPrefs): void {
  writeJson(READING_PREFS_KEY, prefs);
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

// ---------- Personal Mistakes Bank ("بنك أخطائي") ----------
export interface SavedWrongQuestion {
  key: string;
  semester: 'first' | 'second';
  grade: string;
  subject: string;
  lessonId: string;
  lessonTitle: string;
  unitTitle: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation?: string;
  skill?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  wrongCount: number;
  updatedAtMs: number;
}

const WRONG_QUESTIONS_KEY = 'osama_wrong_questions_v1';
const MAX_SAVED_WRONG = 120;

export function buildWrongQuestionKey(lessonId: string, prompt: string): string {
  return `${lessonId}::${prompt.trim().slice(0, 80)}`;
}

export function loadWrongQuestions(filter?: {
  semester?: 'first' | 'second';
  grade?: string;
  subject?: string;
}): SavedWrongQuestion[] {
  const all = readJson<SavedWrongQuestion[]>(WRONG_QUESTIONS_KEY, []);
  if (!Array.isArray(all)) return [];
  return all.filter((q) => {
    if (!q || typeof q.prompt !== 'string' || !Array.isArray(q.options)) return false;
    if (filter?.semester && q.semester !== filter.semester) return false;
    if (filter?.grade && q.grade !== filter.grade) return false;
    if (filter?.subject && q.subject !== filter.subject) return false;
    return true;
  });
}

export function syncWrongQuestionsFromQuiz(params: {
  semester: 'first' | 'second';
  grade: string;
  subject: string;
  results: Array<{
    isCorrect: boolean;
    lessonId: string;
    lessonTitle: string;
    unitTitle: string;
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation?: string;
    skill?: string;
    difficulty?: 'easy' | 'medium' | 'hard';
  }>;
}): SavedWrongQuestion[] {
  const current = loadWrongQuestions();
  const byKey = new Map<string, SavedWrongQuestion>();
  for (const item of current) {
    byKey.set(item.key, item);
  }

  const now = Date.now();
  for (const r of params.results) {
    if (!r.lessonId || r.lessonId.startsWith('demo-') || r.lessonId.startsWith('nafis_')) continue;
    const key = buildWrongQuestionKey(r.lessonId, r.prompt);
    if (r.isCorrect) {
      byKey.delete(key);
    } else {
      const prev = byKey.get(key);
      byKey.set(key, {
        key,
        semester: params.semester,
        grade: params.grade,
        subject: params.subject,
        lessonId: r.lessonId,
        lessonTitle: r.lessonTitle,
        unitTitle: r.unitTitle,
        prompt: r.prompt,
        options: r.options,
        correctIndex: r.correctIndex,
        ...(r.explanation ? { explanation: r.explanation } : {}),
        ...(r.skill ? { skill: r.skill } : {}),
        ...(r.difficulty ? { difficulty: r.difficulty } : {}),
        wrongCount: (prev?.wrongCount || 0) + 1,
        updatedAtMs: now,
      });
    }
  }

  const nextList = Array.from(byKey.values())
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .slice(0, MAX_SAVED_WRONG);
  writeJson(WRONG_QUESTIONS_KEY, nextList);
  return nextList;
}

// ---------- Daily Study Streak ----------
export interface StudyStreakRecord {
  currentStreak: number;
  bestStreak: number;
  lastDate: string;
}

const STUDY_STREAK_KEY = 'osama_study_streak_v1';

function getTodayIsoLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getYesterdayIsoLocal(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function loadStudyStreak(): StudyStreakRecord {
  const raw = readJson<Partial<StudyStreakRecord>>(STUDY_STREAK_KEY, {});
  const lastDate = typeof raw.lastDate === 'string' ? raw.lastDate : '';
  const today = getTodayIsoLocal();
  const yesterday = getYesterdayIsoLocal();
  const storedCurrent = typeof raw.currentStreak === 'number' && raw.currentStreak > 0 ? Math.floor(raw.currentStreak) : 0;
  const bestStreak = typeof raw.bestStreak === 'number' && raw.bestStreak > 0 ? Math.floor(raw.bestStreak) : storedCurrent;
  const isActive = lastDate === today || lastDate === yesterday;
  return {
    currentStreak: isActive ? storedCurrent : 0,
    bestStreak,
    lastDate,
  };
}

export function recordStudyDay(): StudyStreakRecord {
  const raw = readJson<Partial<StudyStreakRecord>>(STUDY_STREAK_KEY, {});
  const today = getTodayIsoLocal();
  const yesterday = getYesterdayIsoLocal();
  const lastDate = typeof raw.lastDate === 'string' ? raw.lastDate : '';
  const prevCurrent = typeof raw.currentStreak === 'number' && raw.currentStreak > 0 ? Math.floor(raw.currentStreak) : 0;
  const prevBest = typeof raw.bestStreak === 'number' && raw.bestStreak > 0 ? Math.floor(raw.bestStreak) : 0;

  let nextCurrent = 1;
  if (lastDate === today) {
    nextCurrent = Math.max(1, prevCurrent);
  } else if (lastDate === yesterday) {
    nextCurrent = prevCurrent + 1;
  }

  const next: StudyStreakRecord = {
    currentStreak: nextCurrent,
    bestStreak: Math.max(prevBest, nextCurrent),
    lastDate: today,
  };
  writeJson(STUDY_STREAK_KEY, next);
  return next;
}

// ---------- Soft Optional Quiz Audio Feedback ----------
const QUIZ_SOUND_KEY = 'osama_quiz_sound_v1';

export function loadQuizSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = window.localStorage.getItem(QUIZ_SOUND_KEY);
    return val === null ? true : val === '1';
  } catch {
    return true;
  }
}

export function saveQuizSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUIZ_SOUND_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

let sharedAudioCtx: AudioContext | null = null;

export function playQuizTone(kind: 'correct' | 'wrong' | 'finish'): void {
  if (typeof window === 'undefined' || !loadQuizSoundEnabled()) return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    const ctx = sharedAudioCtx;
    const now = ctx.currentTime;

    const scheduleNote = (freq: number, startOffset: number, duration: number, type: OscillatorType, gainVal: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (kind === 'correct') {
      scheduleNote(523.25, 0, 0.14, 'sine', 0.08);
      scheduleNote(659.25, 0.07, 0.18, 'sine', 0.07);
    } else if (kind === 'wrong') {
      scheduleNote(240, 0, 0.18, 'triangle', 0.055);
    } else {
      scheduleNote(523.25, 0, 0.16, 'sine', 0.08);
      scheduleNote(659.25, 0.1, 0.16, 'sine', 0.08);
      scheduleNote(783.99, 0.2, 0.3, 'sine', 0.09);
    }
  } catch {
    // Audio feedback is strictly optional
  }
}

