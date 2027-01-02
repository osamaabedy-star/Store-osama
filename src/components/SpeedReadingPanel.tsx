import { readingShortLink } from '../lib/shortLinks';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Layers,
  Link2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  X,
  XCircle,
} from 'lucide-react';
import {
  normalizeGradeLabel,
  type SpeedReadingLesson,
  type StudyNote,
} from '../types';
import {
  formatDurationArabic,
  loadAllSpeedReadingProgress,
  loadSpeedReadingPrefs,
  loadStudyStreak,
  recordStudyDay,
  saveSpeedReadingAttempt,
  saveSpeedReadingPrefs,
  type SpeedReadingFontScale,
  type SpeedReadingMode,
  type SpeedReadingPace,
  type SpeedReadingPrefs,
  type SpeedReadingProgressRecord,
  type SpeedReadingTheme,
} from '../lib/studentProgress';
import { countArabicWords } from '../lib/speedReadingParser';
import { MasteryCertificateCard } from './MasteryCertificateCard';
import { RelatedNoteCard } from './RelatedNoteCard';
import { ShareReportBox } from './ShareReportBox';
import { SpeedReadingSettingsSheet } from './SpeedReadingSettingsSheet';

const SAMPLE_PASSAGE_TEXT =
  'تُعد القراءة السريعة مهارة مهمة تساعد الطالب على فهم الدروس في وقت أقل مع الحفاظ على التركيز والاستيعاب. ولكي يتقن الطالب هذه المهارة، عليه أن يمرن عينيه على التقاط مجموعات من الكلمات معاً بدلاً من التوقف عند كل حرف، وأن يتجنب إعادة قراءة السطر نفسه أكثر من مرة دون حاجة. ومع التدريب اليومي المنتظم على نصوص مناسبة لصفه، سيشعر الطالب بتطور واضح في سرعته وثقته أثناء الاختبارات الوطنية والدراسية.';

const DEMO_SPEED_READING_LESSONS: SpeedReadingLesson[] = [
  {
    id: 'demo-sr-1',
    semester: 'first',
    stage: 'primary',
    grade: 'الصف الخامس الابتدائي',
    subject: 'لغتي',
    unitOrder: 1,
    unitTitle: 'الوحدة الأولى: أخلاق وفضائل (نموذج تجريبي)',
    lessonOrder: 1,
    lessonTitle: 'مهارة القراءة السريعة والفهم',
    passage: SAMPLE_PASSAGE_TEXT,
    wordCount: countArabicWords(SAMPLE_PASSAGE_TEXT),
    targetWpm: 110,
    questions: [
      {
        prompt: 'ما الفائدة الرئيسة لمهارة القراءة السريعة كما ورد في النص؟',
        options: [
          'إضاعة الوقت',
          'فهم الدروس في وقت أقل مع الحفاظ على التركيز',
          'حفظ الحروف الهجائية فقط',
          'تجنب حل الاختبارات',
        ],
        correctIndex: 1,
        skill: 'الفكرة الرئيسة',
        explanation:
          'ذكر النص أن القراءة السريعة تساعد الطالب على فهم الدروس في وقت أقل مع التركيز والاستيعاب.',
      },
      {
        prompt: 'بماذا نصح النص الطالب لتطوير سرعة قراءته؟',
        options: [
          'التوقف عند كل حرف',
          'إعادة قراءة السطر مراراً',
          'التقاط مجموعات من الكلمات معاً',
          'القراءة دون فهم',
        ],
        correctIndex: 2,
        skill: 'استرجاع المعلومات',
        explanation: 'تمرين العين على التقاط مجموعات من الكلمات يقلل البطء ويزيد الفهم.',
      },
      {
        prompt: 'ما أثر التدريب اليومي المنتظم على القراءة؟',
        options: [
          'انخفاض التركيز',
          'تطور واضح في السرعة والثقة',
          'نسيان المعلومات',
          'التعب السريع',
        ],
        correctIndex: 1,
        skill: 'الاستنتاج',
      },
    ],
    questionCount: 3,
    isPublished: true,
    ownerUid: 'demo',
  },
];

interface SpeedReadingPanelProps {
  lessons: SpeedReadingLesson[];
  loading?: boolean;
  isClosed?: boolean;
  closedMessage?: string;
  storeName: string;
  tiktokHandle?: string;
  whatsappNumber?: string;
  logoUrl?: string;
  semester: 'first' | 'second';
  grade: string;
  subject: string;
  notes?: StudyNote[];
  currency?: string;
  initialReadingLessonId?: string;
  onOpenNotePreview?: (note: StudyNote) => void;
  onBrowseSubjectNotes?: (grade: string, subject: string) => void;
  onProgressUpdated?: () => void;
  onJumpToShortcut: (item: {
    semester: 'first' | 'second';
    stage: 'primary' | 'prep' | 'secondary';
    grade: string;
    subject: string;
  }) => void;
}

type ReadingStep = 'index' | 'read' | 'quiz' | 'report';
type LengthFilter = 'all' | 'short' | 'medium' | 'long';
type ReviewFilter = 'all' | 'wrong' | 'correct';

const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

const PACE_WPM_MAP: Record<SpeedReadingPace, { label: string; wpm: number }> = {
  slow: { label: 'بطيء', wpm: 75 },
  medium: { label: 'متوسط', wpm: 120 },
  fast: { label: 'سريع', wpm: 175 },
};

const MODE_LABEL_MAP: Record<SpeedReadingMode, string> = {
  timed: 'قراءة عادية',
  guided: 'تتبع بالكلمات',
  rsvp: 'في المنتصف',
};

const FONT_SIZE_MAP: Record<SpeedReadingFontScale, string> = {
  md: 'text-lg sm:text-[21px]',
  lg: 'text-xl sm:text-[25px]',
  xl: 'text-2xl sm:text-[29px]',
};

const RSVP_SIZE_MAP: Record<SpeedReadingFontScale, string> = {
  md: 'text-2xl sm:text-4xl',
  lg: 'text-3xl sm:text-[42px]',
  xl: 'text-4xl sm:text-[50px]',
};

const THEME_STYLES: Record<
  SpeedReadingTheme,
  {
    shell: string;
    header: string;
    card: string;
    text: string;
    muted: string;
    dimmed: string;
    divider: string;
    control: string;
    controlHover: string;
    track: string;
    optionBase: string;
    optionTile: string;
    rsvpTick: string;
  }
> = {
  light: {
    shell: 'bg-[#FAF9F6]',
    header: 'bg-white/95 border-[#E5E3DC]',
    card: 'bg-white border-[#E5E3DC] shadow-[0_8px_30px_rgba(7,51,42,0.045)]',
    text: 'text-[#141413]',
    muted: 'text-[#6B6861]',
    dimmed: 'text-[#C8C5BC]',
    divider: 'border-[#ECE9E2]',
    control: 'bg-[#FAF9F6] border-[#E5E3DC] text-[#141413]',
    controlHover: 'hover:border-[#0F5C4D]',
    track: 'bg-[#E8E4DC]',
    optionBase:
      'bg-[#FAF9F6]/85 border-[#E2DFD7] hover:border-[#0F5C4D]/70 hover:bg-white text-[#141413]',
    optionTile: 'bg-white border-[#DDD9CE] text-[#4C4A45]',
    rsvpTick: 'bg-[#0F5C4D]/30',
  },
  sepia: {
    shell: 'bg-[#F3EBD8]',
    header: 'bg-[#FAF3E3]/95 border-[#DFD2B6]',
    card: 'bg-[#FCF8EE] border-[#E0D4BA] shadow-[0_8px_30px_rgba(59,47,30,0.06)]',
    text: 'text-[#332717]',
    muted: 'text-[#6F5E46]',
    dimmed: 'text-[#CBBBA0]',
    divider: 'border-[#E6DAC0]',
    control: 'bg-[#F5ECD8] border-[#DCCEAD] text-[#332717]',
    controlHover: 'hover:border-[#0F5C4D]',
    track: 'bg-[#E2D6BC]',
    optionBase:
      'bg-[#F7EFE0] border-[#DFD2B6] hover:border-[#0F5C4D]/70 hover:bg-[#FCF8EE] text-[#332717]',
    optionTile: 'bg-[#FCF8EE] border-[#D7C8AA] text-[#5B4B35]',
    rsvpTick: 'bg-[#0F5C4D]/40',
  },
  dark: {
    shell: 'bg-[#111816]',
    header: 'bg-[#16201D]/95 border-[#25342F]',
    card: 'bg-[#18221F] border-[#293934] shadow-[0_10px_32px_rgba(0,0,0,0.28)]',
    text: 'text-[#ECEAE3]',
    muted: 'text-[#9FB0AA]',
    dimmed: 'text-[#44544F]',
    divider: 'border-[#263631]',
    control: 'bg-[#1D2A26] border-[#2D403A] text-[#ECEAE3]',
    controlHover: 'hover:border-[#4BA38E]',
    track: 'bg-[#263631]',
    optionBase:
      'bg-[#1D2A26] border-[#2E413B] hover:border-[#4BA38E] hover:bg-[#22322D] text-[#ECEAE3]',
    optionTile: 'bg-[#151F1C] border-[#344842] text-[#C6D2CE]',
    rsvpTick: 'bg-emerald-400/50',
  },
};

function getLengthCategory(wordCount: number): 'short' | 'medium' | 'long' {
  if (wordCount <= 90) return 'short';
  if (wordCount <= 180) return 'medium';
  return 'long';
}

function getLengthLabel(category: 'short' | 'medium' | 'long'): string {
  if (category === 'short') return 'قصير';
  if (category === 'medium') return 'متوسط';
  return 'طويل';
}

function estimateMinutesLabel(wordCount: number, targetWpm: number): string {
  const wpm = Math.max(60, targetWpm || 110);
  const mins = Math.max(1, Math.ceil(wordCount / wpm));
  if (mins === 1) return 'دقيقة تقريباً';
  if (mins === 2) return 'دقيقتان تقريباً';
  return `${mins} دقائق تقريباً`;
}

function splitPassageIntoSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const rawParts = normalized
    .split(/(?<=[.؟!؛])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawParts.length >= 2) return rawParts;
  // Fallback for passages with no punctuation: group by ~12 words
  const words = normalized.split(' ');
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += 12) {
    chunks.push(words.slice(i, i + 12).join(' '));
  }
  return chunks;
}

export function SpeedReadingPanel({
  lessons,
  loading = false,
  isClosed = false,
  closedMessage,
  storeName,
  tiktokHandle,
  whatsappNumber,
  logoUrl,
  semester,
  grade,
  subject,
  notes = [],
  currency = 'ر.س',
  initialReadingLessonId = '',
  onOpenNotePreview,
  onBrowseSubjectNotes,
  onProgressUpdated,
  onJumpToShortcut,
}: SpeedReadingPanelProps) {
  const isUsingDemo = !loading && lessons.length === 0;
  const activeCatalog = isUsingDemo ? DEMO_SPEED_READING_LESSONS : lessons;

  const [progressMap, setProgressMap] = useState<Record<string, SpeedReadingProgressRecord>>(() =>
    loadAllSpeedReadingProgress()
  );
  const [streak, setStreak] = useState(() => loadStudyStreak());
  const [prefs, setPrefs] = useState<SpeedReadingPrefs>(() => loadSpeedReadingPrefs());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [lengthFilter, setLengthFilter] = useState<LengthFilter>('all');

  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [step, setStep] = useState<ReadingStep>('index');
  const [copiedId, setCopiedId] = useState<string>('');
  const [showReview, setShowReview] = useState(true);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [peekedPassage, setPeekedPassage] = useState(false);
  const deepLinkHandledRef = useRef(false);

  // Timed reading state
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [measuredSeconds, setMeasuredSeconds] = useState(0);
  const [activeSentenceIdx, setActiveSentenceIdx] = useState(0);

  // Guided & RSVP state
  const [guidedWordIdx, setGuidedWordIdx] = useState(0);
  const [guidedRunning, setGuidedRunning] = useState(false);

  // Comprehension quiz state
  const [currentQIdx, setCurrentQIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [previousBestSnapshot, setPreviousBestSnapshot] =
    useState<SpeedReadingProgressRecord | null>(null);
  const lastSavedKeyRef = useRef<string>('');

  const isModalOpen = step !== 'index' && activeLessonId !== null;
  const theme = THEME_STYLES[prefs.theme];

  const handleUpdatePrefs = (next: SpeedReadingPrefs) => {
    setPrefs((prev) => {
      // Keep reading session smoothly synced when user changes mode live
      if (step === 'read' && prev.mode !== next.mode) {
        if (next.mode === 'timed') {
          setGuidedRunning(false);
          setTimerRunning(true);
        } else {
          setTimerRunning(false);
          setGuidedWordIdx(0);
          setGuidedRunning(true);
        }
      }
      return next;
    });
    saveSpeedReadingPrefs(next);
  };

  // Lock page scroll when full-screen reading popup is open
  useEffect(() => {
    if (!isModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isModalOpen]);

  const handleCopyReadingLink = async (lessonId: string) => {
    if (typeof window === 'undefined') return;
    const shareUrl = readingShortLink(window.location.origin, lessonId);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(lessonId);
      window.setTimeout(() => setCopiedId((prev) => (prev === lessonId ? '' : prev)), 2200);
    } catch {
      // Ignore clipboard failures
    }
  };

  const matchingLessons = useMemo(() => {
    return activeCatalog
      .filter(
        (l) =>
          l.semester === semester &&
          normalizeGradeLabel(l.grade) === normalizeGradeLabel(grade) &&
          l.subject === subject
      )
      .sort((a, b) => {
        if (a.unitOrder !== b.unitOrder) return a.unitOrder - b.unitOrder;
        return a.lessonOrder - b.lessonOrder;
      });
  }, [activeCatalog, grade, semester, subject]);

  const lengthBuckets = useMemo(() => {
    const counts = { short: 0, medium: 0, long: 0 };
    for (const l of matchingLessons) {
      counts[getLengthCategory(l.wordCount)] += 1;
    }
    return counts;
  }, [matchingLessons]);

  const showLengthFilter =
    Number(lengthBuckets.short > 0) +
      Number(lengthBuckets.medium > 0) +
      Number(lengthBuckets.long > 0) >
    1;

  const filteredLessons = useMemo(() => {
    if (!showLengthFilter || lengthFilter === 'all') return matchingLessons;
    return matchingLessons.filter((l) => getLengthCategory(l.wordCount) === lengthFilter);
  }, [lengthFilter, matchingLessons, showLengthFilter]);

  const groupedUnits = useMemo(() => {
    const map = new Map<
      string,
      { unitOrder: number; unitTitle: string; lessons: SpeedReadingLesson[] }
    >();
    for (const lesson of filteredLessons) {
      const key = `${lesson.unitOrder}::${lesson.unitTitle}`;
      const existing = map.get(key);
      if (existing) {
        existing.lessons.push(lesson);
      } else {
        map.set(key, {
          unitOrder: lesson.unitOrder,
          unitTitle: lesson.unitTitle,
          lessons: [lesson],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.unitOrder - b.unitOrder);
  }, [filteredLessons]);

  const completedInScope = useMemo(
    () => matchingLessons.filter((l) => Boolean(progressMap[l.id])).length,
    [matchingLessons, progressMap]
  );

  const availableShortcuts = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{
      semester: 'first' | 'second';
      stage: 'primary' | 'prep' | 'secondary';
      grade: string;
      subject: string;
      count: number;
    }> = [];
    for (const l of activeCatalog) {
      const normGrade = normalizeGradeLabel(l.grade);
      const key = `${l.semester}|${normGrade}|${l.subject}`;
      if (!seen.has(key)) {
        seen.add(key);
        const count = activeCatalog.filter(
          (item) =>
            item.semester === l.semester &&
            normalizeGradeLabel(item.grade) === normGrade &&
            item.subject === l.subject
        ).length;
        list.push({
          semester: l.semester,
          stage: l.stage,
          grade: normGrade,
          subject: l.subject,
          count,
        });
      }
    }
    return list.slice(0, 6);
  }, [activeCatalog]);

  const activeLesson = useMemo(
    () => activeCatalog.find((l) => l.id === activeLessonId) || null,
    [activeCatalog, activeLessonId]
  );

  const passageWords = useMemo(() => {
    if (!activeLesson) return [];
    return activeLesson.passage.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  }, [activeLesson]);

  const passageSentences = useMemo(() => {
    if (!activeLesson) return [];
    return splitPassageIntoSentences(activeLesson.passage);
  }, [activeLesson]);

  // Timed reading stopwatch (always ticks accurately even when hidden!)
  useEffect(() => {
    if (step !== 'read' || prefs.mode !== 'timed' || !timerRunning) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [prefs.mode, step, timerRunning]);

  // Guided & RSVP chunk timer
  useEffect(() => {
    if (
      step !== 'read' ||
      prefs.mode === 'timed' ||
      !guidedRunning ||
      passageWords.length === 0
    ) {
      return;
    }
    const msPerWord = 60000 / PACE_WPM_MAP[prefs.guidedPace].wpm;
    const chunkMs = Math.max(260, Math.round(msPerWord * prefs.chunkSize));
    const id = window.setInterval(() => {
      setGuidedWordIdx((prev) => {
        const next = prev + prefs.chunkSize;
        if (next >= passageWords.length) {
          setGuidedRunning(false);
          return Math.max(0, passageWords.length - prefs.chunkSize);
        }
        return next;
      });
    }, chunkMs);
    return () => window.clearInterval(id);
  }, [guidedRunning, passageWords.length, prefs.chunkSize, prefs.guidedPace, prefs.mode, step]);

  const closeModal = () => {
    setTimerRunning(false);
    setGuidedRunning(false);
    setSettingsOpen(false);
    setConfirmExit(false);
    setStep('index');
    setActiveLessonId(null);
  };

  const startReading = (lesson: SpeedReadingLesson) => {
    setActiveLessonId(lesson.id);
    setAnswers({});
    setCurrentQIdx(0);
    setElapsedSeconds(0);
    setMeasuredSeconds(0);
    setActiveSentenceIdx(0);
    setTimerRunning(prefs.mode === 'timed');
    setGuidedWordIdx(0);
    setGuidedRunning(prefs.mode !== 'timed');
    setPreviousBestSnapshot(progressMap[lesson.id] || null);
    setShowReview(true);
    setReviewFilter('all');
    setPeekedPassage(false);
    setConfirmExit(false);
    lastSavedKeyRef.current = '';
    setStep('read');
  };

  const handleStartTodayPick = () => {
    if (matchingLessons.length === 0) return;
    const unpracticed = matchingLessons.filter((l) => !progressMap[l.id]);
    const pool = unpracticed.length > 0 ? unpracticed : matchingLessons;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    startReading(pick);
  };

  useEffect(() => {
    if (deepLinkHandledRef.current || !initialReadingLessonId || loading) return;
    const match = activeCatalog.find((l) => l.id === initialReadingLessonId);
    if (match) {
      deepLinkHandledRef.current = true;
      onJumpToShortcut({
        semester: match.semester,
        stage: match.stage,
        grade: normalizeGradeLabel(match.grade),
        subject: match.subject,
      });
      startReading(match);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCatalog, initialReadingLessonId, loading]);

  const finishReadingAndStartQuiz = () => {
    const finalSecs =
      prefs.mode === 'timed'
        ? Math.max(3, elapsedSeconds)
        : Math.max(3, Math.round((passageWords.length / PACE_WPM_MAP[prefs.guidedPace].wpm) * 60));
    setMeasuredSeconds(finalSecs);
    setTimerRunning(false);
    setGuidedRunning(false);
    if (questions.length === 0) {
      setStep('report');
    } else {
      setCurrentQIdx(0);
      setAnswers({});
      setStep('quiz');
    }
  };

  const questions = activeLesson?.questions || [];
  const currentQuestion = questions[currentQIdx];
  const selectedAnswer = currentQuestion ? answers[currentQIdx] : undefined;
  const useTwoColOptions = Boolean(
    currentQuestion &&
      currentQuestion.options.length >= 2 &&
      currentQuestion.options.length <= 4 &&
      currentQuestion.options.every((opt) => opt.trim().length <= 32)
  );

  // Instant Escape exit + smooth keyboard shortcuts (Space, 1–6, Enter, Arrows)
  useEffect(() => {
    if (!isModalOpen || settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if (e.key === 'Escape') {
        if (confirmExit) {
          setConfirmExit(false);
          return;
        }
        if (step === 'report') {
          closeModal();
          return;
        }
        setConfirmExit(true);
        return;
      }

      if (step === 'read') {
        if (prefs.mode !== 'timed' && e.code === 'Space' && tag !== 'BUTTON') {
          e.preventDefault();
          setGuidedRunning((r) => !r);
          return;
        }
        if (prefs.mode === 'timed' && prefs.focusRuler && passageSentences.length > 1) {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setActiveSentenceIdx((i) => Math.min(passageSentences.length - 1, i + 1));
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            setActiveSentenceIdx((i) => Math.max(0, i - 1));
          }
        }
        return;
      }

      if (step === 'quiz' && currentQuestion) {
        if (e.key >= '1' && e.key <= '6') {
          const idx = Number(e.key) - 1;
          if (idx < currentQuestion.options.length) {
            e.preventDefault();
            setAnswers((prev) => ({ ...prev, [currentQIdx]: idx }));
          }
          return;
        }
        if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
          if (selectedAnswer === undefined) return;
          e.preventDefault();
          if (currentQIdx < questions.length - 1) {
            setCurrentQIdx((i) => i + 1);
          } else {
            setStep('report');
          }
          return;
        }
        if (e.key === 'ArrowLeft' && selectedAnswer !== undefined && currentQIdx < questions.length - 1) {
          e.preventDefault();
          setCurrentQIdx((i) => i + 1);
        } else if (e.key === 'ArrowRight' && currentQIdx > 0) {
          e.preventDefault();
          setCurrentQIdx((i) => i - 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const summary = useMemo(() => {
    if (!activeLesson) {
      return {
        wpm: 0,
        targetWpm: 110,
        speedRatio: 0,
        speedLabel: '',
        correct: 0,
        total: 0,
        comprehensionPct: 0,
        overallLabel: '',
        advice: '',
        skillsBreakdown: [] as Array<{ skill: string; correct: number; total: number; pct: number }>,
        weakestSkill: null as { skill: string; correct: number; total: number; pct: number } | null,
      };
    }
    const wordCount = activeLesson.wordCount || passageWords.length || 1;
    const secs = Math.max(3, measuredSeconds || elapsedSeconds || 1);
    const wpm = Math.round((wordCount / secs) * 60);
    const targetWpm = activeLesson.targetWpm || 110;
    const speedRatio = Math.round((wpm / targetWpm) * 100);
    const speedLabel =
      wpm >= targetWpm
        ? 'سريع وممتاز'
        : wpm >= Math.round(targetWpm * 0.75)
        ? 'قريب من الهدف'
        : 'يحتاج تدريب';

    let correct = 0;
    const skillMap = new Map<string, { correct: number; total: number }>();

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const isRight = answers[i] === q.correctIndex;
      if (isRight) correct += 1;
      const skillName = (q.skill || '').trim();
      if (skillName) {
        const entry = skillMap.get(skillName) || { correct: 0, total: 0 };
        entry.total += 1;
        if (isRight) entry.correct += 1;
        skillMap.set(skillName, entry);
      }
    }

    const skillsBreakdown = Array.from(skillMap.entries())
      .map(([skill, s]) => ({
        skill,
        correct: s.correct,
        total: s.total,
        pct: Math.round((s.correct / s.total) * 100),
      }))
      .sort((a, b) => a.pct - b.pct);

    const weakestSkill =
      skillsBreakdown.length > 0 && skillsBreakdown[0].pct < 100 ? skillsBreakdown[0] : null;

    const total = questions.length;
    const comprehensionPct = total > 0 ? Math.round((correct / total) * 100) : 100;

    const overallLabel =
      comprehensionPct >= 80 && wpm >= targetWpm
        ? 'ممتاز في السرعة والفهم'
        : comprehensionPct >= 65
        ? 'أداء جيد جداً'
        : 'جرّب قراءة النص مرة أخرى';

    const advice =
      comprehensionPct >= 80 && wpm >= targetWpm
        ? 'أداء رائع! قرأت بسرعة مناسبة لصفك وفهمت النص بدقة عالية.'
        : comprehensionPct < 65
        ? 'اقرأ النص بهدوء أو جرّب مسطرة التركيز لفهم الفكرة أولاً، ثم ارفع السرعة تدريجياً.'
        : weakestSkill
        ? `فهمك جيد! ركّز في المرة القادمة على أسئلة «${weakestSkill.skill}» لرفع نتيجتك أكثر.`
        : 'فهمك للنص جيد! جرّب وضع التتبع بمجموعتين من الكلمات لتصل إلى السرعة المستهدفة.';

    return {
      wpm,
      targetWpm,
      speedRatio,
      speedLabel,
      correct,
      total,
      comprehensionPct,
      overallLabel,
      advice,
      skillsBreakdown,
      weakestSkill,
    };
  }, [activeLesson, answers, elapsedSeconds, measuredSeconds, passageWords.length, questions]);

  // Save attempt & daily streak once entering report step
  useEffect(() => {
    if (step !== 'report' || !activeLesson) return;
    const saveKey = `${activeLesson.id}-${summary.wpm}-${summary.comprehensionPct}-${measuredSeconds}`;
    if (lastSavedKeyRef.current === saveKey) return;
    lastSavedKeyRef.current = saveKey;
    const updated = saveSpeedReadingAttempt(
      activeLesson.id,
      summary.wpm,
      summary.comprehensionPct
    );
    setProgressMap(updated);
    setStreak(recordStudyDay());
    onProgressUpdated?.();
  }, [
    activeLesson,
    measuredSeconds,
    onProgressUpdated,
    step,
    summary.comprehensionPct,
    summary.wpm,
  ]);

  const activeLessonHistory = useMemo(() => {
    if (!activeLesson) return [];
    const rec = progressMap[activeLesson.id];
    if (Array.isArray(rec?.history) && rec.history.length > 0) return rec.history;
    if (rec && rec.lastWpm > 0) {
      return [{ wpm: rec.lastWpm, comprehensionPct: rec.lastComprehensionPct, ts: rec.updatedAtMs }];
    }
    return [];
  }, [activeLesson, progressMap]);

  const readingProgressPct = useMemo(() => {
    if (prefs.mode === 'timed') {
      if (prefs.focusRuler && passageSentences.length > 0) {
        return Math.round(((activeSentenceIdx + 1) / passageSentences.length) * 100);
      }
      return 0;
    }
    if (passageWords.length === 0) return 0;
    return Math.min(
      100,
      Math.round(((guidedWordIdx + prefs.chunkSize) / passageWords.length) * 100)
    );
  }, [activeSentenceIdx, guidedWordIdx, passageSentences.length, passageWords.length, prefs.chunkSize, prefs.focusRuler, prefs.mode]);

  if (isClosed) {
    return (
      <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-2xl p-6 text-center space-y-2.5">
        <div className="w-11 h-11 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <h3 className="text-sm sm:text-base font-extrabold text-[#141413]">
          القراءة السريعة مغلقة حالياً للتجهيز
        </h3>
        <p className="text-xs sm:text-sm text-[#5C5A54] max-w-md mx-auto leading-relaxed">
          {closedMessage || 'قسم القراءة السريعة مغلق حالياً للتجهيز، نعود قريباً.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Compact Editorial Top Bar: Stats + Today's Pick + Simple Settings */}
      <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#6B6861]">
            <span className="font-bold text-[#0F5C4D] tabular-nums">
              أكملت {completedInScope} من {matchingLessons.length}
            </span>
            {streak.currentStreak > 0 && (
              <>
                <span className="text-[#D2CEC4]" aria-hidden="true">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-amber-700 tabular-nums">
                  <Flame className="w-3.5 h-3.5 text-amber-600" />
                  <span>{streak.currentStreak} {streak.currentStreak === 1 ? 'يوم' : 'أيام'} متواصلة</span>
                </span>
              </>
            )}
            <span className="text-[#D2CEC4]" aria-hidden="true">
              ·
            </span>
            <span>الوضع الحالي: {MODE_LABEL_MAP[prefs.mode]}</span>
          </div>
          <p className="text-xs text-[#5C5A54] leading-relaxed">
            اقرأ النص بهدوء أو مع التتبع، ثم أجب على أسئلة الفهم لتعرف سرعتك وتطورك.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413] text-xs font-bold rounded-xl transition-colors duration-150 whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#0F5C4D]" />
            <span>إعدادات القراءة</span>
          </button>

          {matchingLessons.length > 0 && (
            <button
              type="button"
              onClick={handleStartTodayPick}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-xl transition-colors duration-150 whitespace-nowrap"
            >
              <Shuffle className="w-3.5 h-3.5 text-[#F6DF9A]" />
              <span>نص اليوم</span>
            </button>
          )}
        </div>
      </div>

      {isUsingDemo && (
        <div className="text-[11px] text-[#5C5A54] bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl px-3.5 py-2">
          يظهر حالياً نص تجريبي للتجربة السريعة حتى تضيف نصوصك من لوحة الإدارة.
        </div>
      )}

      {/* Clean Length Filter Bar (shown only when multiple lengths exist) */}
      {showLengthFilter && (
        <div className="flex flex-wrap items-center gap-1.5 bg-[#EFECE5] rounded-xl p-1 w-fit">
          {(
            [
              { id: 'all', label: `الكل (${matchingLessons.length})` },
              ...(lengthBuckets.short > 0
                ? [{ id: 'short' as const, label: `قصير (${lengthBuckets.short})` }]
                : []),
              ...(lengthBuckets.medium > 0
                ? [{ id: 'medium' as const, label: `متوسط (${lengthBuckets.medium})` }]
                : []),
              ...(lengthBuckets.long > 0
                ? [{ id: 'long' as const, label: `طويل (${lengthBuckets.long})` }]
                : []),
            ] as Array<{ id: LengthFilter; label: string }>
          ).map((tab) => {
            const active = lengthFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLengthFilter(tab.id)}
                className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors duration-150 tabular-nums ${
                  active
                    ? 'bg-white text-[#0F5C4D] shadow-xs'
                    : 'text-[#5C5A54] hover:text-[#141413]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-20 rounded-2xl bg-[#FAF9F6] border border-[#E5E3DC] animate-pulse"
            />
          ))}
        </div>
      ) : groupedUnits.length === 0 ? (
        <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-2xl p-6 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-[#8E8B82] mx-auto" />
          <div className="text-xs sm:text-sm font-bold text-[#141413]">
            لا توجد نصوص قراءة سريعة لـ {subject} ({grade}) في{' '}
            {semester === 'first' ? 'الفصل الأول' : 'الفصل الثاني'} حتى الآن
          </div>
          {availableShortcuts.length > 0 && (
            <div className="pt-1 space-y-2">
              <div className="text-[11px] text-[#5C5A54]">النصوص المتاحة حالياً:</div>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {availableShortcuts.map((item) => (
                  <button
                    key={`sr-${item.semester}-${item.grade}-${item.subject}`}
                    type="button"
                    onClick={() => onJumpToShortcut(item)}
                    className="px-3 py-1.5 bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413] text-xs font-semibold rounded-lg transition-colors"
                  >
                    {item.subject} · {item.grade.replace('الصف ', '')} ·{' '}
                    {item.semester === 'first' ? 'ف١' : 'ف٢'} ({item.count})
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          {groupedUnits.map((unit) => (
            <div
              key={`sr-${unit.unitOrder}-${unit.unitTitle}`}
              className="border border-[#E5E3DC] rounded-2xl overflow-hidden bg-white"
            >
              <div className="px-4 py-3 bg-[#FAF9F6] border-b border-[#ECE9E2] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Layers className="w-4 h-4 text-[#0F5C4D] shrink-0" />
                  <h3 className="text-xs sm:text-sm font-bold text-[#141413] truncate">
                    {unit.unitTitle}
                  </h3>
                </div>
                <span className="text-[11px] font-medium text-[#6B6861] tabular-nums shrink-0">
                  {unit.lessons.length} {unit.lessons.length === 1 ? 'نص' : 'نصوص'}
                </span>
              </div>

              <div className="divide-y divide-[#F0EDE6]">
                {unit.lessons.map((lesson) => {
                  const record = progressMap[lesson.id];
                  const lenCat = getLengthCategory(lesson.wordCount);
                  return (
                    <div
                      key={lesson.id}
                      className="px-4 py-4 flex items-center justify-between gap-3 hover:bg-[#FAF9F6]/70 transition-colors duration-150"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-sm sm:text-[15px] font-bold text-[#141413] leading-snug">
                          <span className="text-[#0F5C4D] tabular-nums ml-1.5">
                            {String(lesson.lessonOrder).padStart(2, '0')}
                          </span>
                          {lesson.lessonTitle}
                        </div>
                        <div className="text-[11px] sm:text-xs text-[#6B6861] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{lesson.wordCount} كلمة</span>
                          <span className="text-[#D2CEC4]" aria-hidden="true">
                            ·
                          </span>
                          <span>{getLengthLabel(lenCat)}</span>
                          <span className="text-[#D2CEC4]" aria-hidden="true">
                            ·
                          </span>
                          <span>{estimateMinutesLabel(lesson.wordCount, lesson.targetWpm)}</span>
                          <span className="text-[#D2CEC4]" aria-hidden="true">
                            ·
                          </span>
                          <span>{lesson.questionCount} أسئلة</span>
                          {record && (
                            <>
                              <span className="text-[#D2CEC4]" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-[#0F5C4D] font-bold">
                                أفضل سرعة: {record.bestWpm} ك/د ({record.bestComprehensionPct}%)
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isUsingDemo && (
                          <button
                            type="button"
                            onClick={() => handleCopyReadingLink(lesson.id)}
                            title="نسخ رابط النص"
                            aria-label="نسخ رابط النص"
                            className={`w-10 h-10 inline-flex items-center justify-center rounded-xl border transition-colors duration-150 ${
                              copiedId === lesson.id
                                ? 'bg-[#0F5C4D]/10 border-[#0F5C4D]/30 text-[#0F5C4D]'
                                : 'bg-[#FAF9F6] border-[#E5E3DC] text-[#5C5A54] hover:text-[#141413]'
                            }`}
                          >
                            {copiedId === lesson.id ? (
                              <Check className="w-4 h-4" />
                            ) : (
                              <Link2 className="w-4 h-4" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startReading(lesson)}
                          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs sm:text-sm font-bold rounded-xl transition-colors duration-150 whitespace-nowrap"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>ابدأ القراءة</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Full-Screen Distraction-Free Speed Reading Modal */}
      {isModalOpen && activeLesson && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`القراءة السريعة: ${activeLesson.lessonTitle}`}
          className={`fixed inset-0 z-50 flex flex-col transition-colors duration-150 ${
            step === 'report' ? 'bg-[#FAF9F6]' : theme.shell
          }`}
        >
          {/* Slim Top Header — Instant 1-tap Exit + Simple Settings Button */}
          <header
            className={`shrink-0 backdrop-blur-sm border-b ${
              step === 'report' ? 'bg-white/95 border-[#E5E3DC]' : theme.header
            }`}
          >
            <div className="max-w-3xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => (step === 'report' ? closeModal() : setConfirmExit(true))}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border text-xs font-bold rounded-lg transition-colors duration-150 shrink-0 ${
                  step === 'report'
                    ? 'bg-[#FAF9F6] border-[#E5E3DC] text-[#141413] hover:border-[#0F5C4D]'
                    : `${theme.control} ${theme.controlHover}`
                }`}
              >
                <X className="w-3.5 h-3.5 text-[#0F5C4D]" />
                <span>{step === 'report' ? 'إغلاق' : 'خروج'}</span>
              </button>

              <div className="min-w-0 text-center flex flex-col items-center">
                <div
                  className={`text-xs sm:text-[13px] font-bold truncate max-w-[165px] sm:max-w-md ${
                    step === 'report' ? 'text-[#141413]' : theme.text
                  }`}
                >
                  {activeLesson.lessonTitle}
                </div>
                <div
                  className={`text-[11px] font-medium tabular-nums ${
                    step === 'report' ? 'text-[#6B6861]' : theme.muted
                  }`}
                >
                  {step === 'read' && (
                    <>
                      <span>{MODE_LABEL_MAP[prefs.mode]}</span>
                      {prefs.mode !== 'timed' && (
                        <>
                          <span className="mx-1.5 opacity-50">·</span>
                          <span>
                            {prefs.chunkSize === 1
                              ? 'كلمة'
                              : prefs.chunkSize === 2
                              ? 'كلمتان'
                              : '3 كلمات'}
                          </span>
                        </>
                      )}
                    </>
                  )}
                  {step === 'quiz' && (
                    <span>
                      السؤال {currentQIdx + 1} من {questions.length}
                    </span>
                  )}
                  {step === 'report' && <span>نتيجة القراءة والفهم</span>}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {step === 'read' && (
                  <>
                    {prefs.mode === 'timed' && !prefs.hideTimer && (
                      <div
                        className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${theme.text}`}
                        aria-label="الوقت المنقضي"
                      >
                        <Clock className="w-3.5 h-3.5 text-[#0F5C4D]" />
                        <span>{formatDurationArabic(elapsedSeconds)}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      aria-label="إعدادات القراءة"
                      title="إعدادات القراءة"
                      className={`min-h-[38px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 border text-xs font-bold rounded-lg transition-colors duration-150 ${theme.control} ${theme.controlHover}`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#0F5C4D]" />
                      <span className="hidden sm:inline">الإعدادات</span>
                    </button>
                  </>
                )}

                {step === 'quiz' && !prefs.hideTimer && (
                  <span className={`text-xs font-bold tabular-nums ${theme.muted}`}>
                    {summary.wpm} ك/د
                  </span>
                )}
              </div>
            </div>

            {/* Thin Linear Progress Track */}
            {step === 'read' && (prefs.mode !== 'timed' || prefs.focusRuler) && (
              <div className={`w-full h-1 ${theme.track}`}>
                <div
                  className="h-full bg-[#0F5C4D] transition-all duration-200"
                  style={{ width: `${readingProgressPct}%` }}
                />
              </div>
            )}

            {step === 'quiz' && (
              <div className={`w-full h-1 ${theme.track}`}>
                <div
                  className="h-full bg-[#0F5C4D] transition-all duration-200"
                  style={{ width: `${((currentQIdx + 1) / Math.max(1, questions.length)) * 100}%` }}
                />
              </div>
            )}
          </header>

          {/* Main Scrollable Content Area */}
          <main className="flex-1 overflow-y-auto px-3.5 sm:px-6 py-5 sm:py-9">
            {/* Step 1: Calm Distraction-Free Reading Surface */}
            {step === 'read' && (
              <div className="max-w-[740px] mx-auto space-y-4">
                {/* Compact Contextual Controls Row (only what matters for current mode) */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {prefs.mode === 'timed' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {prefs.focusRuler && passageSentences.length > 1 && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={activeSentenceIdx === 0}
                            onClick={() => setActiveSentenceIdx((i) => Math.max(0, i - 1))}
                            className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-bold disabled:opacity-35 transition-colors ${theme.control}`}
                          >
                            السطر السابق
                          </button>
                          <button
                            type="button"
                            disabled={activeSentenceIdx >= passageSentences.length - 1}
                            onClick={() =>
                              setActiveSentenceIdx((i) =>
                                Math.min(passageSentences.length - 1, i + 1)
                              )
                            }
                            className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-bold disabled:opacity-35 transition-colors ${theme.control}`}
                          >
                            السطر التالي
                          </button>
                          <span className={`text-[11px] tabular-nums ${theme.muted}`}>
                            {activeSentenceIdx + 1} / {passageSentences.length}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setGuidedRunning((r) => !r)}
                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-lg transition-colors"
                      >
                        {guidedRunning ? (
                          <>
                            <Pause className="w-3.5 h-3.5" />
                            <span>إيقاف</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>تشغيل</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setGuidedWordIdx(0);
                          setGuidedRunning(true);
                        }}
                        className={`min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 border text-xs font-bold rounded-lg transition-colors ${theme.control} ${theme.controlHover}`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>من البداية</span>
                      </button>

                      <span className={`text-[11px] tabular-nums mr-1 ${theme.muted}`}>
                        {Math.min(passageWords.length, guidedWordIdx + prefs.chunkSize)} /{' '}
                        {passageWords.length} كلمة
                      </span>
                    </div>
                  )}

                  {prefs.mode === 'timed' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setElapsedSeconds(0);
                        setActiveSentenceIdx(0);
                        setTimerRunning(true);
                      }}
                      className={`inline-flex items-center gap-1 text-xs font-semibold transition-colors ${theme.muted} hover:text-[#0F5C4D]`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>إعادة العد</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1">
                      {(['slow', 'medium', 'fast'] as SpeedReadingPace[]).map((p) => {
                        const active = prefs.guidedPace === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => handleUpdatePrefs({ ...prefs, guidedPace: p })}
                            className={`min-h-[32px] px-2.5 text-[11px] font-bold rounded-lg border transition-colors ${
                              active
                                ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                                : `${theme.control} ${theme.controlHover}`
                            }`}
                          >
                            {PACE_WPM_MAP[p].label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Passage Card */}
                <article
                  className={`border rounded-2xl sm:rounded-[22px] p-6 sm:p-10 transition-colors duration-150 ${theme.card}`}
                >
                  {prefs.mode === 'timed' && !prefs.focusRuler && (
                    <p
                      className={`whitespace-pre-line font-medium ${FONT_SIZE_MAP[prefs.fontScale]} ${
                        prefs.lineHeight === 'relaxed' ? 'leading-[2.15]' : 'leading-[1.75]'
                      } ${theme.text}`}
                    >
                      {activeLesson.passage}
                    </p>
                  )}

                  {prefs.mode === 'timed' && prefs.focusRuler && (
                    <div className="space-y-2.5">
                      {passageSentences.map((sentence, idx) => {
                        const isActive = idx === activeSentenceIdx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setActiveSentenceIdx(idx)}
                            className={`w-full text-right rounded-xl px-3.5 py-2 transition-all duration-150 font-medium ${
                              FONT_SIZE_MAP[prefs.fontScale]
                            } ${
                              prefs.lineHeight === 'relaxed' ? 'leading-[2.05]' : 'leading-[1.7]'
                            } ${
                              isActive
                                ? `${theme.text} bg-[#0F5C4D]/[0.08] ring-1 ring-[#0F5C4D]/25`
                                : `${theme.muted} opacity-35 hover:opacity-70`
                            }`}
                          >
                            {sentence}
                          </button>
                        );
                      })}
                      <p className={`text-[11px] text-center pt-2 ${theme.muted}`}>
                        اضغط على أي جملة للتركيز عليها، أو استخدم الأسهم للتنقل.
                      </p>
                    </div>
                  )}

                  {prefs.mode === 'guided' && (
                    <p
                      className={`flex flex-wrap gap-x-2 gap-y-2.5 font-medium ${
                        FONT_SIZE_MAP[prefs.fontScale]
                      } ${prefs.lineHeight === 'relaxed' ? 'leading-[2.1]' : 'leading-[1.7]'}`}
                    >
                      {passageWords.map((word, idx) => {
                        const inWindow =
                          idx >= guidedWordIdx && idx < guidedWordIdx + prefs.chunkSize;
                        const isPast = idx < guidedWordIdx;
                        const farFromFocus =
                          prefs.focusRuler && Math.abs(idx - guidedWordIdx) > 10;
                        return (
                          <span
                            key={idx}
                            className={`px-1 rounded-md transition-colors duration-150 ${
                              inWindow
                                ? 'bg-[#0F5C4D] text-white font-bold'
                                : farFromFocus
                                ? `${theme.dimmed} opacity-35`
                                : isPast
                                ? theme.text
                                : theme.dimmed
                            }`}
                          >
                            {word}
                          </span>
                        );
                      })}
                    </p>
                  )}

                  {prefs.mode === 'rsvp' && (
                    <div className="min-h-[230px] sm:min-h-[270px] flex flex-col items-center justify-center gap-6 py-4">
                      <span className={`w-10 h-0.5 rounded-full ${theme.rsvpTick}`} aria-hidden="true" />
                      <div
                        className={`text-center font-extrabold tracking-tight leading-relaxed px-4 ${RSVP_SIZE_MAP[prefs.fontScale]} ${theme.text}`}
                      >
                        {passageWords
                          .slice(guidedWordIdx, guidedWordIdx + prefs.chunkSize)
                          .join(' ')}
                      </div>
                      <span className={`w-10 h-0.5 rounded-full ${theme.rsvpTick}`} aria-hidden="true" />
                      <p className={`text-[11px] hidden sm:block ${theme.muted}`}>
                        اضغط المسافة (Space) للإيقاف أو المتابعة
                      </p>
                    </div>
                  )}
                </article>
              </div>
            )}

            {/* Step 2: Editorial Comprehension Quiz (Unified with QuizExamModal) */}
            {step === 'quiz' && currentQuestion && (
              <div className="max-w-[740px] mx-auto">
                <article className={`border rounded-2xl sm:rounded-[22px] p-5 sm:p-9 space-y-6 sm:space-y-7 ${theme.card}`}>
                  <div className={`flex flex-wrap items-center justify-between gap-2 pb-4 border-b text-xs ${theme.divider}`}>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="font-extrabold text-[#0F5C4D] tabular-nums">
                        السؤال {String(currentQIdx + 1).padStart(2, '0')}
                        <span className={`font-medium ${theme.muted}`}>
                          {' '}
                          / {String(questions.length).padStart(2, '0')}
                        </span>
                      </span>
                      {currentQuestion.skill && (
                        <>
                          <span className={theme.muted} aria-hidden="true">
                            ·
                          </span>
                          <span className={`font-semibold ${theme.muted}`}>
                            {currentQuestion.skill}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <h2
                    className={`text-[19px] sm:text-[23px] font-bold leading-[1.75] [text-wrap:balance] ${theme.text}`}
                  >
                    {currentQuestion.prompt}
                  </h2>

                  <div
                    role="radiogroup"
                    aria-label="خيارات الإجابة"
                    className={
                      useTwoColOptions
                        ? 'grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-3.5'
                        : 'grid grid-cols-1 gap-2.5 sm:gap-3'
                    }
                  >
                    {currentQuestion.options.map((opt, idx) => {
                      const isChosen = selectedAnswer === idx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          role="radio"
                          aria-checked={isChosen}
                          onClick={() => setAnswers((prev) => ({ ...prev, [currentQIdx]: idx }))}
                          className={`w-full min-h-[58px] text-right px-3.5 sm:px-4 py-3 rounded-xl border text-[15px] sm:text-base font-semibold transition-colors duration-150 flex items-center justify-between gap-3 ${
                            isChosen
                              ? prefs.theme === 'dark'
                                ? 'bg-[#0F5C4D]/35 border-emerald-400 text-white'
                                : 'bg-[#0F5C4D]/[0.06] border-[#0F5C4D] ring-1 ring-[#0F5C4D]/25 text-[#07332A]'
                              : theme.optionBase
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg border text-[13px] font-extrabold flex items-center justify-center shrink-0 transition-colors duration-150 ${
                                isChosen
                                  ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                                  : theme.optionTile
                              }`}
                            >
                              {OPTION_LETTERS[idx] || idx + 1}
                            </span>
                            <span className="leading-[1.55] break-words">{opt}</span>
                          </div>
                          {isChosen && <Check className="w-4 h-4 text-[#0F5C4D] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>

                  <p className={`hidden sm:block text-[11px] text-center pt-1 ${theme.muted}`}>
                    اختصار لوحة المفاتيح: الأرقام 1–{currentQuestion.options.length} للاختيار · Enter
                    للمتابعة
                  </p>
                </article>
              </div>
            )}

            {/* Step 3: Rich Editorial Report (Skills + Speed Chart + Review Cards) */}
            {step === 'report' && (
              <div className="max-w-[700px] mx-auto space-y-4">
                <div className="bg-white border border-[#E5E3DC] rounded-2xl p-5 sm:p-7 text-center space-y-4 shadow-[0_6px_24px_rgba(7,51,42,0.05)]">
                  <div className="w-12 h-12 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto">
                    <Award className="w-6 h-6" />
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-lg sm:text-xl font-extrabold text-[#141413]">
                      {summary.overallLabel}
                    </h2>
                    <div className="text-xs text-[#6B6861] tabular-nums">
                      الزمن المستغرق: {formatDurationArabic(measuredSeconds)}
                      <span className="mx-1.5 text-[#D2CEC4]">·</span>
                      السرعة المستهدفة: {summary.targetWpm} ك/د
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-[#0F5C4D]/[0.05] border border-[#0F5C4D]/15 rounded-2xl p-4 space-y-0.5">
                      <div className="text-xs font-bold text-[#0A4237]">سرعة القراءة</div>
                      <div className="text-3xl font-extrabold text-[#0F5C4D] tabular-nums">
                        {summary.wpm}
                      </div>
                      <div className="text-[11px] text-[#5C5A54]">
                        كلمة/دقيقة · {summary.speedLabel}
                      </div>
                    </div>

                    <div className="bg-amber-50/80 border border-amber-200/80 rounded-2xl p-4 space-y-0.5">
                      <div className="text-xs font-bold text-amber-900">دقة الفهم</div>
                      <div className="text-3xl font-extrabold text-amber-700 tabular-nums">
                        {summary.comprehensionPct}%
                      </div>
                      <div className="text-[11px] text-[#5C5A54] tabular-nums">
                        {summary.correct} من {summary.total} صحيحة
                      </div>
                    </div>
                  </div>

                  {previousBestSnapshot && summary.wpm > previousBestSnapshot.bestWpm && (
                    <div className="text-xs text-[#0F5C4D] font-bold">
                      تحسّنت سرعتك عن أفضل محاولة سابقة ({previousBestSnapshot.bestWpm} ك/د)
                    </div>
                  )}

                  {peekedPassage && (
                    <p className="text-[11px] text-[#6B6861]">
                      ملاحظة: عدتَ إلى النص مرةً أثناء الأسئلة للتأكد.
                    </p>
                  )}

                  <p className="text-xs sm:text-sm text-[#4E4C47] leading-relaxed">
                    {summary.advice}
                  </p>
                </div>

                {/* Skills Breakdown (Nafis Comprehension Skills) */}
                {summary.skillsBreakdown.length > 0 && (
                  <div className="bg-white border border-[#E5E3DC] rounded-2xl p-5 space-y-3.5">
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#F0EDE6]">
                      <h3 className="text-sm font-bold text-[#141413]">تحليل مهارات الفهم</h3>
                      <span className="text-[11px] text-[#6B6861]">
                        {summary.skillsBreakdown.length}{' '}
                        {summary.skillsBreakdown.length === 1 ? 'مهارة' : 'مهارات'}
                      </span>
                    </div>

                    <div className="space-y-3">
                      {summary.skillsBreakdown.map((item) => {
                        const barColor =
                          item.pct >= 80
                            ? 'bg-[#0F5C4D]'
                            : item.pct >= 50
                            ? 'bg-amber-500'
                            : 'bg-rose-500';
                        const labelColor =
                          item.pct >= 80
                            ? 'text-[#0F5C4D]'
                            : item.pct >= 50
                            ? 'text-amber-800'
                            : 'text-rose-700';
                        return (
                          <div key={item.skill} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-[#141413]">{item.skill}</span>
                              <span className={`font-bold tabular-nums ${labelColor}`}>
                                {item.correct}/{item.total} ({item.pct}%)
                              </span>
                            </div>
                            <div className="w-full h-2 bg-[#F0EDE6] rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                                style={{ width: `${Math.max(4, item.pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Speed Progress History Chart */}
                {activeLessonHistory.length >= 1 && (
                  <div className="bg-white border border-[#E5E3DC] rounded-2xl p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#F0EDE6]">
                      <h3 className="text-sm font-bold text-[#141413]">تطور سرعتك في هذا النص</h3>
                      <span className="text-[11px] font-medium text-[#6B6861] tabular-nums">
                        الهدف: {summary.targetWpm} ك/د · المحاولات: {activeLessonHistory.length}
                      </span>
                    </div>

                    {(() => {
                      const maxVal = Math.max(
                        summary.targetWpm * 1.15,
                        ...activeLessonHistory.map((h) => h.wpm),
                        60
                      );
                      const targetY = 100 - Math.min(92, Math.round((summary.targetWpm / maxVal) * 84));
                      return (
                        <div className="relative pt-2 pb-1">
                          <svg
                            viewBox="0 0 320 120"
                            className="w-full h-32 overflow-visible"
                            role="img"
                            aria-label="رسم تطور سرعة القراءة عبر المحاولات"
                          >
                            {/* Target reference dashed line */}
                            <line
                              x1="0"
                              x2="320"
                              y1={targetY}
                              y2={targetY}
                              stroke="#B78628"
                              strokeDasharray="4 4"
                              strokeWidth="1.2"
                            />
                            <text
                              x="4"
                              y={Math.max(10, targetY - 4)}
                              fill="#8E681E"
                              fontSize="9"
                              fontWeight="700"
                            >
                              الهدف ({summary.targetWpm})
                            </text>

                            {activeLessonHistory.map((point, idx) => {
                              const count = activeLessonHistory.length;
                              const slotW = 300 / Math.max(count, 1);
                              const barW = Math.min(34, Math.max(16, slotW * 0.56));
                              const x = 10 + idx * slotW + (slotW - barW) / 2;
                              const barH = Math.max(8, Math.round((point.wpm / maxVal) * 84));
                              const y = 100 - barH;
                              const isLatest = idx === count - 1;
                              const hitTarget = point.wpm >= summary.targetWpm;
                              return (
                                <g key={`${point.ts}-${idx}`}>
                                  <rect
                                    x={x}
                                    y={y}
                                    width={barW}
                                    height={barH}
                                    rx="4"
                                    fill={
                                      isLatest
                                        ? hitTarget
                                          ? '#0F5C4D'
                                          : '#147460'
                                        : hitTarget
                                        ? '#7AB8A8'
                                        : '#D5D1C7'
                                    }
                                  />
                                  <text
                                    x={x + barW / 2}
                                    y={Math.max(12, y - 4)}
                                    textAnchor="middle"
                                    fill="#141413"
                                    fontSize="9.5"
                                    fontWeight="700"
                                  >
                                    {point.wpm}
                                  </text>
                                  <text
                                    x={x + barW / 2}
                                    y="114"
                                    textAnchor="middle"
                                    fill="#6B6861"
                                    fontSize="9"
                                  >
                                    #{idx + 1}
                                  </text>
                                </g>
                              );
                            })}
                          </svg>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {summary.comprehensionPct >= 85 && (
                  <MasteryCertificateCard
                    storeName={storeName}
                    tiktokHandle={tiktokHandle}
                    whatsappNumber={whatsappNumber}
                    logoUrl={logoUrl}
                    lessonTitle={activeLesson.lessonTitle}
                    grade={activeLesson.grade}
                    subject={activeLesson.subject}
                    scorePct={summary.comprehensionPct}
                    kindLabel="تدريب القراءة السريعة"
                    extraMetricLabel={`${summary.wpm} كلمة/دقيقة`}
                  />
                )}

                <ShareReportBox
                  buildReportText={(studentName) => {
                    const lines = [
                      `تقرير قراءة سريعة وفهم — ${storeName}`,
                      ...(studentName ? [`الطالب: ${studentName}`] : []),
                      `الصف: ${activeLesson.grade} | المادة: ${activeLesson.subject}`,
                      `النص: ${activeLesson.lessonTitle}`,
                      `السرعة: ${summary.wpm} كلمة/دقيقة (${summary.speedLabel})`,
                      `دقة الفهم: ${summary.comprehensionPct}% (${summary.correct} من ${summary.total})`,
                      `الزمن المستغرق: ${formatDurationArabic(measuredSeconds)}`,
                      `التقييم العام: ${summary.overallLabel}`,
                      ...(summary.skillsBreakdown.length > 0
                        ? [
                            '',
                            'مهارات الفهم:',
                            ...summary.skillsBreakdown.map(
                              (s) => `• ${s.skill}: ${s.correct}/${s.total} (${s.pct}%)`
                            ),
                          ]
                        : []),
                    ];
                    return lines.join('\n');
                  }}
                />

                {/* Editorial Questions Review Cards */}
                {questions.length > 0 && (
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() => setShowReview((prev) => !prev)}
                      className="w-full bg-white border border-[#E5E3DC] rounded-2xl px-4 py-3.5 flex items-center justify-between text-xs sm:text-sm font-bold text-[#141413]"
                    >
                      <span>مراجعة الأسئلة والإجابات ({questions.length})</span>
                      {showReview ? (
                        <ChevronUp className="w-4 h-4 text-[#5C5A54]" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#5C5A54]" />
                      )}
                    </button>

                    {showReview && (
                      <div className="space-y-3">
                        {summary.correct > 0 && summary.correct < summary.total && (
                          <div className="flex flex-wrap items-center gap-1.5 bg-[#EFECE5] rounded-xl p-1 w-fit">
                            {(
                              [
                                { id: 'all', label: `الكل (${questions.length})` },
                                {
                                  id: 'wrong',
                                  label: `الأخطاء (${summary.total - summary.correct})`,
                                },
                                { id: 'correct', label: `الصحيحة (${summary.correct})` },
                              ] as const
                            ).map((opt) => {
                              const active = reviewFilter === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setReviewFilter(opt.id)}
                                  className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors tabular-nums ${
                                    active
                                      ? 'bg-white text-[#0F5C4D] shadow-xs'
                                      : 'text-[#5C5A54] hover:text-[#141413]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {questions.map((q, i) => {
                          const chosenIdx = answers[i];
                          const isCorrect = chosenIdx === q.correctIndex;
                          if (reviewFilter === 'wrong' && isCorrect) return null;
                          if (reviewFilter === 'correct' && !isCorrect) return null;

                          return (
                            <article
                              key={i}
                              className="bg-white border border-[#E5E3DC] rounded-2xl p-4 sm:p-5 space-y-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#F0EDE6]">
                                <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#6B6861]">
                                  <span className="font-extrabold text-[#141413] tabular-nums">
                                    السؤال {String(i + 1).padStart(2, '0')}
                                  </span>
                                  {q.skill && (
                                    <>
                                      <span className="text-[#D2CEC4]" aria-hidden="true">
                                        ·
                                      </span>
                                      <span>{q.skill}</span>
                                    </>
                                  )}
                                </div>
                                <span
                                  className={`inline-flex items-center gap-1 text-xs font-bold shrink-0 ${
                                    isCorrect ? 'text-[#0F5C4D]' : 'text-rose-700'
                                  }`}
                                >
                                  {isCorrect ? (
                                    <>
                                      <CheckCircle2 className="w-4 h-4" />
                                      <span>إجابة صحيحة</span>
                                    </>
                                  ) : (
                                    <>
                                      <XCircle className="w-4 h-4" />
                                      <span>
                                        {chosenIdx === undefined ? 'لم تُجب' : 'إجابة خاطئة'}
                                      </span>
                                    </>
                                  )}
                                </span>
                              </div>

                              <p className="text-[15px] font-bold text-[#141413] leading-[1.7]">
                                {q.prompt}
                              </p>

                              {isCorrect ? (
                                <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/80 px-3.5 py-2.5 text-xs sm:text-[13px] text-emerald-950 flex items-start gap-2">
                                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                                  <div>
                                    <span className="font-bold text-emerald-800">إجابتك: </span>
                                    <span className="font-semibold">
                                      {q.options[q.correctIndex]}
                                    </span>
                                  </div>
                                </div>
                              ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  <div className="rounded-xl bg-rose-50/60 border border-rose-200/80 px-3.5 py-2.5 text-xs sm:text-[13px] text-rose-950 flex items-start gap-2">
                                    <XCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                                    <div>
                                      <span className="font-bold text-rose-800">إجابتك: </span>
                                      <span className="font-semibold">
                                        {chosenIdx !== undefined
                                          ? q.options[chosenIdx]
                                          : 'لم يتم الاختيار'}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/80 px-3.5 py-2.5 text-xs sm:text-[13px] text-emerald-950 flex items-start gap-2">
                                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                                    <div>
                                      <span className="font-bold text-emerald-800">
                                        الإجابة الصحيحة:{' '}
                                      </span>
                                      <span className="font-semibold">
                                        {q.options[q.correctIndex]}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {q.explanation && (
                                <p className="text-xs sm:text-[13px] text-[#4E4C47] leading-[1.75] pt-2 border-t border-[#F2EFE9]">
                                  <span className="font-bold text-[#0F5C4D]">الشرح: </span>
                                  {q.explanation}
                                </p>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <RelatedNoteCard
                  notes={notes}
                  grade={activeLesson.grade}
                  subject={activeLesson.subject}
                  currency={currency}
                  onOpenNotePreview={(note) => {
                    closeModal();
                    onOpenNotePreview?.(note);
                  }}
                  onBrowseSubjectNotes={(g, s) => {
                    closeModal();
                    onBrowseSubjectNotes?.(g, s);
                  }}
                />
              </div>
            )}
          </main>

          {/* Sticky Bottom Action Bar */}
          <footer
            className={`shrink-0 backdrop-blur-sm border-t px-3.5 sm:px-6 py-3 ${
              step === 'report' ? 'bg-white/95 border-[#E5E3DC]' : theme.header
            }`}
          >
            <div className="max-w-[740px] mx-auto flex items-center justify-between gap-2.5">
              {step === 'read' && (
                <button
                  type="button"
                  onClick={finishReadingAndStartQuiz}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm sm:text-base font-bold rounded-xl transition-colors duration-150"
                >
                  <CheckCircle2 className="w-5 h-5 text-[#F6DF9A]" />
                  <span>
                    {questions.length > 0
                      ? 'أنهيت القراءة — ابدأ الأسئلة'
                      : 'أنهيت القراءة — عرض نتيجتي'}
                  </span>
                </button>
              )}

              {step === 'quiz' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentQIdx > 0) {
                        setCurrentQIdx((i) => i - 1);
                      } else {
                        setPeekedPassage(true);
                        setTimerRunning(false);
                        setGuidedRunning(false);
                        setStep('read');
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 min-h-[46px] px-4 py-2.5 border text-xs sm:text-sm font-bold rounded-xl shrink-0 transition-colors ${theme.control} ${theme.controlHover}`}
                  >
                    <ArrowRight className="w-4 h-4" />
                    <span>{currentQIdx > 0 ? 'السابق' : 'النص'}</span>
                  </button>

                  {currentQIdx < questions.length - 1 ? (
                    <button
                      type="button"
                      disabled={selectedAnswer === undefined}
                      onClick={() => setCurrentQIdx((i) => i + 1)}
                      className="flex-1 sm:flex-none sm:min-w-[180px] inline-flex items-center justify-center gap-1.5 min-h-[46px] px-6 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-40 text-white text-sm font-bold rounded-xl transition-colors duration-150"
                    >
                      <span>السؤال التالي</span>
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={selectedAnswer === undefined}
                      onClick={() => setStep('report')}
                      className="flex-1 sm:flex-none sm:min-w-[180px] inline-flex items-center justify-center gap-1.5 min-h-[46px] px-6 py-2.5 bg-[#07332A] hover:bg-[#0F5C4D] disabled:opacity-40 text-white text-sm font-bold rounded-xl transition-colors duration-150"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#F6DF9A]" />
                      <span>عرض نتيجتي</span>
                    </button>
                  )}
                </>
              )}

              {step === 'report' && (
                <div className="w-full flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => startReading(activeLesson)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[46px] px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm font-bold rounded-xl transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>إعادة القراءة</span>
                  </button>
                  <button
                    type="button"
                    onClick={closeModal}
                    className="flex-1 min-h-[46px] px-4 py-2.5 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-sm font-bold rounded-xl transition-colors"
                  >
                    العودة للدروس
                  </button>
                </div>
              )}
            </div>
          </footer>
        </div>
      )}

      {/* Confirm before leaving a reading attempt */}
      {confirmExit && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#141413]/40 px-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="speed-reading-exit-title"
            className="w-full max-w-sm bg-white border border-[#E5E3DC] rounded-2xl p-5 text-center space-y-3"
          >
            <h3 id="speed-reading-exit-title" className="text-base font-extrabold text-[#141413]">
              الخروج من القراءة؟
            </h3>
            <p className="text-sm text-[#5C5A54] leading-relaxed">
              إذا خرجت الآن تُلغى المحاولة الحالية ولن تُحفظ نتيجتها.
            </p>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="flex-1 min-h-[44px] px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm font-bold rounded-xl transition-colors"
              >
                متابعة القراءة
              </button>
              <button
                type="button"
                onClick={closeModal}
                className="flex-1 min-h-[44px] px-4 py-2.5 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-sm font-bold rounded-xl transition-colors"
              >
                خروج
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Simple Shared Reading Settings Sheet */}
      <SpeedReadingSettingsSheet
        open={settingsOpen}
        prefs={prefs}
        onChange={handleUpdatePrefs}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
