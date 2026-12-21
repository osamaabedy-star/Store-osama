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
  Layers,
  Link2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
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
  saveSpeedReadingAttempt,
  type SpeedReadingProgressRecord,
} from '../lib/studentProgress';
import { countArabicWords } from '../lib/speedReadingParser';
import { MasteryCertificateCard } from './MasteryCertificateCard';
import { RelatedNoteCard } from './RelatedNoteCard';
import { ShareReportBox } from './ShareReportBox';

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

type ReadingMode = 'timed' | 'guided';
type ReadingStep = 'index' | 'read' | 'quiz' | 'report';
type FontScale = 'md' | 'lg' | 'xl';
type GuidedPace = 'slow' | 'medium' | 'fast';

const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

const PACE_WPM_MAP: Record<GuidedPace, { label: string; wpm: number }> = {
  slow: { label: 'بطيء', wpm: 70 },
  medium: { label: 'متوسط', wpm: 115 },
  fast: { label: 'سريع', wpm: 165 },
};

const FONT_CLASS_MAP: Record<FontScale, string> = {
  md: 'text-lg sm:text-xl leading-[2.1]',
  lg: 'text-xl sm:text-2xl leading-[2.15]',
  xl: 'text-2xl sm:text-[28px] leading-[2.2]',
};

const FONT_ORDER: FontScale[] = ['md', 'lg', 'xl'];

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

  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [step, setStep] = useState<ReadingStep>('index');
  const [mode, setMode] = useState<ReadingMode>('timed');
  const [fontScale, setFontScale] = useState<FontScale>('md');
  const [guidedPace, setGuidedPace] = useState<GuidedPace>('medium');
  const [copiedId, setCopiedId] = useState<string>('');
  const [confirmExit, setConfirmExit] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const deepLinkHandledRef = useRef(false);

  // Timed reading state
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [measuredSeconds, setMeasuredSeconds] = useState(0);

  // Guided reading state
  const [guidedWordIdx, setGuidedWordIdx] = useState(0);
  const [guidedRunning, setGuidedRunning] = useState(false);

  // Comprehension quiz state
  const [currentQIdx, setCurrentQIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [previousBestSnapshot, setPreviousBestSnapshot] =
    useState<SpeedReadingProgressRecord | null>(null);
  const lastSavedKeyRef = useRef<string>('');

  const isModalOpen = step !== 'index' && activeLessonId !== null;

  // Lock page scroll and allow safe Escape when full-screen reading popup is open
  useEffect(() => {
    if (!isModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (step === 'report') {
          closeModal();
        } else {
          setConfirmExit(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isModalOpen, step]);

  const handleCopyReadingLink = async (lessonId: string) => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}/?reading=${encodeURIComponent(lessonId)}`;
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

  const groupedUnits = useMemo(() => {
    const map = new Map<
      string,
      { unitOrder: number; unitTitle: string; lessons: SpeedReadingLesson[] }
    >();
    for (const lesson of matchingLessons) {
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
  }, [matchingLessons]);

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

  // Timed reading stopwatch
  useEffect(() => {
    if (step !== 'read' || mode !== 'timed' || !timerRunning) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode, step, timerRunning]);

  // Guided reading word reveal timer
  useEffect(() => {
    if (step !== 'read' || mode !== 'guided' || !guidedRunning || passageWords.length === 0) {
      return;
    }
    const msPerWord = Math.max(220, Math.round(60000 / PACE_WPM_MAP[guidedPace].wpm));
    const id = window.setInterval(() => {
      setGuidedWordIdx((prev) => {
        if (prev >= passageWords.length - 1) {
          setGuidedRunning(false);
          return passageWords.length - 1;
        }
        return prev + 1;
      });
    }, msPerWord);
    return () => window.clearInterval(id);
  }, [guidedPace, guidedRunning, mode, passageWords.length, step]);

  const closeModal = () => {
    setTimerRunning(false);
    setGuidedRunning(false);
    setConfirmExit(false);
    setShowReview(false);
    setStep('index');
    setActiveLessonId(null);
  };

  const startReading = (lesson: SpeedReadingLesson, nextMode: ReadingMode = 'timed') => {
    setActiveLessonId(lesson.id);
    setMode(nextMode);
    setAnswers({});
    setCurrentQIdx(0);
    setElapsedSeconds(0);
    setMeasuredSeconds(0);
    setTimerRunning(nextMode === 'timed');
    setGuidedWordIdx(0);
    setGuidedRunning(nextMode === 'guided');
    setPreviousBestSnapshot(progressMap[lesson.id] || null);
    setConfirmExit(false);
    setShowReview(false);
    lastSavedKeyRef.current = '';
    setStep('read');
  };

  const toggleGuidedMode = () => {
    if (mode === 'timed') {
      setTimerRunning(false);
      setMode('guided');
      setGuidedWordIdx(0);
      setGuidedRunning(true);
    } else {
      setGuidedRunning(false);
      setMode('timed');
      setElapsedSeconds(0);
      setTimerRunning(true);
    }
  };

  const cycleFontSize = (dir: 1 | -1) => {
    const idx = FONT_ORDER.indexOf(fontScale);
    const nextIdx = Math.max(0, Math.min(FONT_ORDER.length - 1, idx + dir));
    setFontScale(FONT_ORDER[nextIdx]);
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
      startReading(match, 'timed');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCatalog, initialReadingLessonId, loading]);

  const finishReadingAndStartQuiz = () => {
    const finalSecs =
      mode === 'timed'
        ? Math.max(3, elapsedSeconds)
        : Math.max(3, Math.round((passageWords.length / PACE_WPM_MAP[guidedPace].wpm) * 60));
    setMeasuredSeconds(finalSecs);
    setTimerRunning(false);
    setGuidedRunning(false);
    setConfirmExit(false);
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
    for (let i = 0; i < questions.length; i++) {
      if (answers[i] === questions[i].correctIndex) correct += 1;
    }
    const total = questions.length;
    const comprehensionPct = total > 0 ? Math.round((correct / total) * 100) : 100;

    const overallLabel =
      comprehensionPct >= 80 && wpm >= targetWpm
        ? 'ممتاز في السرعة والفهم'
        : comprehensionPct >= 65
        ? 'جيد جداً'
        : 'جرّب قراءة النص مرة أخرى';

    const advice =
      comprehensionPct >= 80 && wpm >= targetWpm
        ? 'أداء رائع! قرأت بسرعة مناسبة لصفك وفهمت النص بدقة.'
        : comprehensionPct < 65
        ? 'اقرأ النص بهدوء لفهم الفكرة أولاً، ثم حاول زيادة السرعة في المرة القادمة.'
        : 'فهمك للنص جيد! جرّب إعادة القراءة لتصل إلى السرعة المستهدفة.';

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
    };
  }, [activeLesson, answers, elapsedSeconds, measuredSeconds, passageWords.length, questions]);

  // Save attempt to localStorage once entering report step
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
    onProgressUpdated?.();
  }, [
    activeLesson,
    measuredSeconds,
    onProgressUpdated,
    step,
    summary.comprehensionPct,
    summary.wpm,
  ]);

  if (isClosed) {
    return (
      <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-6 text-center space-y-2.5">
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
    <div className="space-y-3.5">
      {/* Simple 3-step guide for parents and students */}
      <div className="text-xs text-[#5C5A54] bg-[#0F5C4D]/[0.05] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-[#0A4237]">
          ١. اضغط ابدأ القراءة · ٢. اقرأ النص واضغط أنهيت · ٣. أجب على الأسئلة وشاهد سرعتك
        </span>
      </div>

      {isUsingDemo && (
        <div className="text-[11px] text-[#5C5A54] bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg px-3 py-2">
          يظهر حالياً نص تجريبي للتجربة السريعة حتى تضيف نصوصك من لوحة الإدارة.
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-20 rounded-xl bg-[#FAF9F6] border border-[#E5E3DC] animate-pulse"
            />
          ))}
        </div>
      ) : groupedUnits.length === 0 ? (
        <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-6 text-center space-y-3">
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
                    {item.subject} · {item.grade.replace('الصف ', '')} ({item.count})
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {groupedUnits.map((unit) => (
            <div
              key={`sr-${unit.unitOrder}-${unit.unitTitle}`}
              className="border border-[#E5E3DC] rounded-xl overflow-hidden bg-white"
            >
              <div className="px-3.5 py-2.5 bg-[#FAF9F6] border-b border-[#E5E3DC] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Layers className="w-4 h-4 text-[#0F5C4D] shrink-0" />
                  <h3 className="text-xs sm:text-sm font-extrabold text-[#141413] truncate">
                    {unit.unitTitle}
                  </h3>
                </div>
                <span className="text-[11px] font-semibold text-[#5C5A54] font-mono-num shrink-0">
                  {unit.lessons.length} {unit.lessons.length === 1 ? 'نص' : 'نصوص'}
                </span>
              </div>

              <div className="divide-y divide-[#F0EDE6]">
                {unit.lessons.map((lesson) => {
                  const record = progressMap[lesson.id];
                  return (
                    <div
                      key={lesson.id}
                      className="px-3.5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#FAF9F6]/70 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-sm font-bold text-[#141413] leading-snug">
                          <span className="text-[#0F5C4D] font-mono-num ml-1.5">
                            {lesson.lessonOrder}.
                          </span>
                          {lesson.lessonTitle}
                        </div>
                        <div className="text-[11px] text-[#5C5A54] font-mono-num flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>{lesson.wordCount} كلمة</span>
                          <span aria-hidden="true">·</span>
                          <span>{lesson.questionCount} أسئلة</span>
                          {record && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#0F5C4D] font-bold">
                                أفضل نتيجة: {record.bestWpm} ك/د ({record.bestComprehensionPct}%)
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
                            className={`p-2 rounded-xl border transition-colors ${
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
                          onClick={() => startReading(lesson, 'timed')}
                          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs sm:text-sm font-bold rounded-xl transition-colors whitespace-nowrap"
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
          className="fixed inset-0 z-50 bg-[#FAF9F6] flex flex-col"
        >
          {/* Slim Top Header */}
          <header className="shrink-0 bg-white border-b border-[#E5E3DC] px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {step === 'report' ? (
                <button
                  type="button"
                  onClick={closeModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#5C5A54] hover:bg-[#FAF9F6] hover:text-[#141413] shrink-0"
                >
                  <X className="w-4 h-4" />
                  <span className="hidden sm:inline">إغلاق</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmExit(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#5C5A54] hover:bg-[#FAF9F6] hover:text-[#141413] shrink-0"
                >
                  <X className="w-4 h-4" />
                  <span>خروج</span>
                </button>
              )}

              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-extrabold text-[#141413] truncate">
                  {activeLesson.lessonTitle}
                </div>
              </div>
            </div>

            {/* Right-side compact controls */}
            {step === 'read' && (
              <div className="flex items-center gap-1.5 shrink-0">
                {/* Simple Font Size +/- */}
                <div className="inline-flex items-center bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg overflow-hidden">
                  <button
                    type="button"
                    aria-label="تصغير الخط"
                    disabled={fontScale === 'md'}
                    onClick={() => cycleFontSize(-1)}
                    className="px-2 py-1.5 text-xs font-bold text-[#141413] disabled:opacity-30 hover:bg-white transition-colors"
                  >
                    أ-
                  </button>
                  <span className="w-px h-4 bg-[#E5E3DC]" aria-hidden="true" />
                  <button
                    type="button"
                    aria-label="تكبير الخط"
                    disabled={fontScale === 'xl'}
                    onClick={() => cycleFontSize(1)}
                    className="px-2 py-1.5 text-xs font-bold text-[#141413] disabled:opacity-30 hover:bg-white transition-colors"
                  >
                    أ+
                  </button>
                </div>

                {/* Timer */}
                {mode === 'timed' && (
                  <div className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0F5C4D]/10 text-[#0F5C4D] rounded-lg text-xs font-extrabold font-mono-num">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{formatDurationArabic(elapsedSeconds)}</span>
                  </div>
                )}
              </div>
            )}

            {step === 'quiz' && (
              <div className="flex items-center gap-2 text-xs font-mono-num font-bold shrink-0">
                <span className="text-[#0F5C4D] bg-[#0F5C4D]/10 px-2.5 py-1 rounded-lg">
                  {summary.wpm} ك/د
                </span>
                <span className="text-[#5C5A54]">
                  {currentQIdx + 1} / {questions.length}
                </span>
              </div>
            )}

            {step === 'report' && (
              <span className="text-xs font-bold text-[#0F5C4D] shrink-0">نتيجة القراءة</span>
            )}
          </header>

          {/* Inline Exit Confirmation Strip */}
          {confirmExit && step !== 'report' && (
            <div className="shrink-0 bg-amber-50 border-b border-amber-200 px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-amber-900">هل تريد الخروج من التدريب؟</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmExit(false)}
                  className="px-3 py-1 bg-white border border-amber-300 text-amber-900 font-bold rounded-lg"
                >
                  متابعة
                </button>
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-3 py-1 bg-amber-800 text-white font-bold rounded-lg"
                >
                  خروج
                </button>
              </div>
            </div>
          )}

          {/* Main Scrollable Content Area */}
          <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
            {/* Step 1: Calm Distraction-Free Reading Surface */}
            {step === 'read' && (
              <div className="max-w-2xl mx-auto space-y-5">
                {/* Tiny Optional Controls Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={toggleGuidedMode}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors ${
                      mode === 'guided'
                        ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                        : 'bg-white border-[#E5E3DC] text-[#5C5A54] hover:text-[#141413]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{mode === 'guided' ? 'إيقاف التتبع التلقائي' : 'تتبع الكلمات تلقائياً'}</span>
                  </button>

                  {mode === 'timed' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setElapsedSeconds(0);
                        setTimerRunning(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#5C5A54] hover:text-[#141413]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>إعادة العد</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      {(['slow', 'medium', 'fast'] as GuidedPace[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setGuidedPace(p)}
                          className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition-colors ${
                            guidedPace === p
                              ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                              : 'bg-white text-[#5C5A54] border-[#E5E3DC]'
                          }`}
                        >
                          {PACE_WPM_MAP[p].label}
                        </button>
                      ))}
                      <button
                        type="button"
                        aria-label={guidedRunning ? 'إيقاف مؤقت' : 'تشغيل'}
                        onClick={() => setGuidedRunning((r) => !r)}
                        className="p-1.5 bg-[#141413] text-white rounded-lg"
                      >
                        {guidedRunning ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {/* Big Comfortable Passage Card */}
                <article
                  className={`bg-white border border-[#E5E3DC] rounded-3xl p-6 sm:p-9 shadow-[0_2px_12px_rgba(20,20,19,0.04)] text-[#141413] font-medium ${FONT_CLASS_MAP[fontScale]}`}
                >
                  {mode === 'timed' ? (
                    <p className="whitespace-pre-line">{activeLesson.passage}</p>
                  ) : (
                    <p className="flex flex-wrap gap-x-2 gap-y-2.5">
                      {passageWords.map((word, idx) => {
                        const isCurrent = idx === guidedWordIdx;
                        const isPast = idx < guidedWordIdx;
                        return (
                          <span
                            key={idx}
                            className={`px-1 rounded-md transition-colors ${
                              isCurrent
                                ? 'bg-[#0F5C4D] text-white font-bold'
                                : isPast
                                ? 'text-[#141413]'
                                : 'text-[#C8C5BC]'
                            }`}
                          >
                            {word}
                          </span>
                        );
                      })}
                    </p>
                  )}
                </article>
              </div>
            )}

            {/* Step 2: Simple One-Question-at-a-Time Quiz */}
            {step === 'quiz' && currentQuestion && (
              <div className="max-w-xl mx-auto space-y-5">
                <div className="w-full h-2 bg-[#E8E4DC] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0F5C4D] rounded-full transition-all duration-200"
                    style={{ width: `${((currentQIdx + 1) / questions.length) * 100}%` }}
                  />
                </div>

                <div className="bg-white border border-[#E5E3DC] rounded-3xl p-5 sm:p-7 space-y-5 shadow-[0_2px_12px_rgba(20,20,19,0.04)]">
                  <h2 className="text-base sm:text-xl font-extrabold text-[#141413] leading-relaxed">
                    {currentQuestion.prompt}
                  </h2>

                  <div className="space-y-2.5">
                    {currentQuestion.options.map((opt, idx) => {
                      const isChosen = selectedAnswer === idx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setAnswers((prev) => ({ ...prev, [currentQIdx]: idx }))}
                          className={`w-full min-h-[52px] text-right px-4 py-3 rounded-2xl border text-sm sm:text-base font-bold transition-colors flex items-center gap-3 ${
                            isChosen
                              ? 'bg-[#0F5C4D]/[0.08] border-[#0F5C4D] text-[#0A4237]'
                              : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#0F5C4D]/50 text-[#141413]'
                          }`}
                        >
                          <span
                            className={`w-8 h-8 rounded-xl text-xs font-extrabold flex items-center justify-center shrink-0 ${
                              isChosen
                                ? 'bg-[#0F5C4D] text-white'
                                : 'bg-white border border-[#E5E3DC] text-[#5C5A54]'
                            }`}
                          >
                            {OPTION_LETTERS[idx] || idx + 1}
                          </span>
                          <span className="flex-1 leading-snug">{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Clear, Friendly Report */}
            {step === 'report' && (
              <div className="max-w-xl mx-auto space-y-4">
                <div className="bg-white border border-[#E5E3DC] rounded-3xl p-5 sm:p-7 text-center space-y-4 shadow-[0_2px_12px_rgba(20,20,19,0.04)]">
                  <div className="w-12 h-12 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto">
                    <Award className="w-6 h-6" />
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-lg sm:text-xl font-extrabold text-[#141413]">
                      {summary.overallLabel}
                    </h2>
                    <div className="text-xs text-[#5C5A54] font-mono-num">
                      الوقت المستغرق: {formatDurationArabic(measuredSeconds)}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-[#0F5C4D]/[0.06] rounded-2xl p-4 space-y-0.5">
                      <div className="text-xs font-bold text-[#0A4237]">سرعة القراءة</div>
                      <div className="text-3xl font-extrabold text-[#0F5C4D] font-mono-num">
                        {summary.wpm}
                      </div>
                      <div className="text-[11px] text-[#5C5A54]">
                        كلمة/دقيقة · {summary.speedLabel}
                      </div>
                    </div>

                    <div className="bg-[#B45309]/[0.06] rounded-2xl p-4 space-y-0.5">
                      <div className="text-xs font-bold text-[#92400E]">درجة الفهم</div>
                      <div className="text-3xl font-extrabold text-[#B45309] font-mono-num">
                        {summary.comprehensionPct}%
                      </div>
                      <div className="text-[11px] text-[#5C5A54] font-mono-num">
                        {summary.correct} من {summary.total} صحيحة
                      </div>
                    </div>
                  </div>

                  {previousBestSnapshot && summary.wpm > previousBestSnapshot.bestWpm && (
                    <div className="text-xs text-[#0F5C4D] font-bold">
                      تحسّنت سرعتك عن أفضل محاولة سابقة ({previousBestSnapshot.bestWpm} ك/د)
                    </div>
                  )}

                  <p className="text-xs sm:text-sm text-[#5C5A54] leading-relaxed">
                    {summary.advice}
                  </p>
                </div>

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
                    ];
                    return lines.join('\n');
                  }}
                />

                {questions.length > 0 && (
                  <div className="bg-white border border-[#E5E3DC] rounded-2xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowReview((prev) => !prev)}
                      className="w-full px-4 py-3 flex items-center justify-between text-xs sm:text-sm font-bold text-[#141413]"
                    >
                      <span>عرض إجاباتك والتصحيح</span>
                      {showReview ? (
                        <ChevronUp className="w-4 h-4 text-[#5C5A54]" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#5C5A54]" />
                      )}
                    </button>

                    {showReview && (
                      <div className="border-t border-[#F0EDE6] divide-y divide-[#F0EDE6]">
                        {questions.map((q, i) => {
                          const isCorrect = answers[i] === q.correctIndex;
                          return (
                            <div key={i} className="px-4 py-3 text-xs space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-[#141413] font-bold leading-relaxed">
                                  {i + 1}. {q.prompt}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 font-bold shrink-0 ${
                                    isCorrect ? 'text-[#0F5C4D]' : 'text-red-700'
                                  }`}
                                >
                                  {isCorrect ? (
                                    <>
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>صحيح</span>
                                    </>
                                  ) : (
                                    <>
                                      <XCircle className="w-3.5 h-3.5" />
                                      <span>{q.options[q.correctIndex]}</span>
                                    </>
                                  )}
                                </span>
                              </div>
                              {q.explanation && (
                                <p className="text-[11px] text-[#5C5A54] leading-relaxed">
                                  {q.explanation}
                                </p>
                              )}
                            </div>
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
          <footer className="shrink-0 bg-white border-t border-[#E5E3DC] px-4 sm:px-6 py-3">
            <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
              {step === 'read' && (
                <button
                  type="button"
                  onClick={finishReadingAndStartQuiz}
                  className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm sm:text-base font-extrabold rounded-2xl transition-colors"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  <span>
                    {questions.length > 0 ? 'أنهيت القراءة — ابدأ الأسئلة' : 'أنهيت القراءة — عرض نتيجتي'}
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
                        setStep('read');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[48px] px-4 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] text-[#141413] text-xs sm:text-sm font-bold rounded-xl shrink-0"
                  >
                    <ArrowRight className="w-4 h-4" />
                    <span>{currentQIdx > 0 ? 'السابق' : 'النص'}</span>
                  </button>

                  {currentQIdx < questions.length - 1 ? (
                    <button
                      type="button"
                      disabled={selectedAnswer === undefined}
                      onClick={() => setCurrentQIdx((i) => i + 1)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[48px] px-5 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-40 text-white text-sm font-extrabold rounded-xl transition-colors"
                    >
                      <span>السؤال التالي</span>
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={selectedAnswer === undefined}
                      onClick={() => setStep('report')}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[48px] px-5 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-40 text-white text-sm font-extrabold rounded-xl transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>عرض نتيجتي</span>
                    </button>
                  )}
                </>
              )}

              {step === 'report' && (
                <div className="w-full flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => startReading(activeLesson, mode)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[48px] px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm font-bold rounded-xl"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>إعادة القراءة</span>
                  </button>
                  <button
                    type="button"
                    onClick={closeModal}
                    className="flex-1 min-h-[48px] px-4 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] text-[#141413] text-sm font-bold rounded-xl"
                  >
                    العودة للدروس
                  </button>
                </div>
              )}
            </div>
          </footer>
        </div>
      )}
    </div>
  );
}
