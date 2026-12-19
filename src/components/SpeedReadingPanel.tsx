import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Gauge,
  Layers,
  Link2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Type,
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
        explanation: 'ذكر النص أن القراءة السريعة تساعد الطالب على فهم الدروس في وقت أقل مع التركيز والاستيعاب.',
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
type FontScale = 'sm' | 'md' | 'lg';
type GuidedPace = 'slow' | 'medium' | 'fast';

const PACE_WPM_MAP: Record<GuidedPace, { label: string; wpm: number }> = {
  slow: { label: 'بطيء (70 ك/د)', wpm: 70 },
  medium: { label: 'متوسط (115 ك/د)', wpm: 115 },
  fast: { label: 'سريع (165 ك/د)', wpm: 165 },
};

const FONT_CLASS_MAP: Record<FontScale, string> = {
  sm: 'text-sm sm:text-base leading-8',
  md: 'text-base sm:text-lg leading-9',
  lg: 'text-lg sm:text-xl leading-10',
};

export function SpeedReadingPanel({
  lessons,
  loading = false,
  isClosed = false,
  closedMessage,
  storeName,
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
  const [previousBestSnapshot, setPreviousBestSnapshot] = useState<SpeedReadingProgressRecord | null>(
    null
  );
  const lastSavedKeyRef = useRef<string>('');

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
        list.push({ semester: l.semester, stage: l.stage, grade: normGrade, subject: l.subject, count });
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

  const startReading = (lesson: SpeedReadingLesson, nextMode: ReadingMode) => {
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
    lastSavedKeyRef.current = '';
    setStep('read');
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
    setCurrentQIdx(0);
    setAnswers({});
    setStep('quiz');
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
      wpm >= targetWpm ? 'سريع ومتقن' : wpm >= Math.round(targetWpm * 0.75) ? 'جيد وقريب من الهدف' : 'يحتاج تدريب إضافي';

    let correct = 0;
    for (let i = 0; i < questions.length; i++) {
      if (answers[i] === questions[i].correctIndex) correct += 1;
    }
    const total = questions.length;
    const comprehensionPct = total > 0 ? Math.round((correct / total) * 100) : 0;

    const overallLabel =
      comprehensionPct >= 80 && wpm >= targetWpm
        ? 'ممتاز (سرعة وفهم)'
        : comprehensionPct >= 65
        ? 'جيد جداً'
        : 'يحتاج مراجعة وتكرار';

    const advice =
      comprehensionPct >= 80 && wpm >= targetWpm
        ? 'أداء رائع! حققت سرعة مناسبة لصفك مع استيعاب ممتاز للنص.'
        : comprehensionPct < 65
        ? 'ركز على فهم الفكرة الرئيسة والتفاصيل أولاً، ثم ارفع سرعتك تدريجياً.'
        : 'فهمك للنص ممتاز! جرّب إعادة القراءة لتقترب أكثر من السرعة المستهدفة.';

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
  }, [activeLesson, measuredSeconds, onProgressUpdated, step, summary.comprehensionPct, summary.wpm]);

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
    <div className="space-y-4">
      {step === 'index' && (
        <>
          {isUsingDemo && (
            <div className="text-[11px] text-[#5C5A54] bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg px-3 py-2">
              يظهر حالياً نص قرائي تجريبي لتجربة قياس السرعة والفهم والتقرير الجاهز حتى ترفع نصوصك من لوحة الإدارة.
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-xl bg-[#FAF9F6] border border-[#E5E3DC] animate-pulse"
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
                        className="px-2.5 py-1.5 bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413] text-[11px] font-semibold rounded-lg transition-colors"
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
                  className="border border-[#E5E3DC] rounded-xl overflow-hidden bg-[#FAF9F6]"
                >
                  <div className="px-3.5 py-2.5 bg-white border-b border-[#E5E3DC] flex items-center justify-between gap-2">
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

                  <div className="divide-y divide-[#E5E3DC]/70">
                    {unit.lessons.map((lesson) => {
                      const record = progressMap[lesson.id];
                      return (
                        <div
                          key={lesson.id}
                          className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[#FAF9F6] hover:bg-white transition-colors"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs sm:text-sm font-bold text-[#141413]">
                                <span className="text-[#0F5C4D] font-mono-num ml-1">
                                  {lesson.lessonOrder}.
                                </span>
                                {lesson.lessonTitle}
                              </span>
                              {record && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0F5C4D]/10 text-[#0F5C4D] text-[10px] font-bold font-mono-num">
                                  <CheckCircle2 className="w-3 h-3" />
                                  {record.bestWpm} ك/د · {record.bestComprehensionPct}%
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#5C5A54] font-mono-num">
                              {lesson.wordCount} كلمة · الهدف {lesson.targetWpm} كلمة/دقيقة ·{' '}
                              {lesson.questionCount} أسئلة فهم
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isUsingDemo && (
                              <button
                                type="button"
                                onClick={() => handleCopyReadingLink(lesson.id)}
                                title="نسخ رابط نص القراءة"
                                aria-label="نسخ رابط نص القراءة"
                                className={`p-1.5 rounded-lg border transition-colors ${
                                  copiedId === lesson.id
                                    ? 'bg-[#0F5C4D]/10 border-[#0F5C4D]/30 text-[#0F5C4D]'
                                    : 'bg-white border-[#E5E3DC] text-[#5C5A54] hover:text-[#141413]'
                                }`}
                              >
                                {copiedId === lesson.id ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Link2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => startReading(lesson, 'timed')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] sm:text-xs font-bold rounded-lg transition-colors whitespace-nowrap"
                            >
                              <Gauge className="w-3.5 h-3.5" />
                              <span>قياس السرعة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => startReading(lesson, 'guided')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413] text-[11px] sm:text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                            >
                              <Sparkles className="w-3.5 h-3.5 text-[#0F5C4D]" />
                              <span>تدريب متدرج</span>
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
        </>
      )}

      {step === 'read' && activeLesson && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E5E3DC]">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold text-[#141413] truncate">
                {activeLesson.lessonTitle}
              </div>
              <div className="text-[11px] text-[#5C5A54] font-mono-num">
                {activeLesson.wordCount} كلمة · الهدف: {activeLesson.targetWpm} كلمة/دقيقة
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Font size toggle */}
              <div className="inline-flex items-center bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-0.5">
                <Type className="w-3.5 h-3.5 text-[#5C5A54] mx-1" />
                {(['sm', 'md', 'lg'] as FontScale[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setFontScale(sz)}
                    className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-colors ${
                      fontScale === sz
                        ? 'bg-white text-[#0F5C4D] shadow-sm'
                        : 'text-[#5C5A54] hover:text-[#141413]'
                    }`}
                  >
                    {sz === 'sm' ? 'عادي' : sz === 'md' ? 'كبير' : 'أكبر'}
                  </button>
                ))}
              </div>

              {mode === 'timed' && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#0F5C4D]/10 text-[#0F5C4D] rounded-lg text-xs font-extrabold font-mono-num">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{formatDurationArabic(elapsedSeconds)}</span>
                </div>
              )}
            </div>
          </div>

          {/* Mode bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => startReading(activeLesson, 'timed')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  mode === 'timed'
                    ? 'bg-white text-[#0F5C4D] shadow-sm'
                    : 'text-[#5C5A54] hover:text-[#141413]'
                }`}
              >
                قياس السرعة
              </button>
              <button
                type="button"
                onClick={() => startReading(activeLesson, 'guided')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  mode === 'guided'
                    ? 'bg-white text-[#0F5C4D] shadow-sm'
                    : 'text-[#5C5A54] hover:text-[#141413]'
                }`}
              >
                تدريب متدرج
              </button>
            </div>

            {mode === 'guided' && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {(['slow', 'medium', 'fast'] as GuidedPace[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setGuidedPace(p)}
                    className={`px-2 py-1 text-[10px] font-bold rounded-md border transition-colors ${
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
                  onClick={() => setGuidedRunning((r) => !r)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#141413] text-white text-[10px] font-bold rounded-md"
                >
                  {guidedRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{guidedRunning ? 'إيقاف' : 'تشغيل'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGuidedWordIdx(0);
                    setGuidedRunning(true);
                  }}
                  className="p-1 bg-[#FAF9F6] border border-[#E5E3DC] rounded-md text-[#141413]"
                  title="إعادة من البداية"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Reading Surface */}
          <div
            className={`bg-[#FAF9F6] border border-[#E5E3DC] rounded-2xl p-5 sm:p-6 text-[#141413] ${FONT_CLASS_MAP[fontScale]}`}
          >
            {mode === 'timed' ? (
              <p className="whitespace-pre-line">{activeLesson.passage}</p>
            ) : (
              <p className="flex flex-wrap gap-x-1.5 gap-y-2">
                {passageWords.map((word, idx) => {
                  const isCurrent = idx === guidedWordIdx;
                  const isPast = idx < guidedWordIdx;
                  return (
                    <span
                      key={idx}
                      className={`px-1 rounded transition-colors ${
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
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setGuidedRunning(false);
                setStep('index');
              }}
              className="px-3 py-2 text-xs font-semibold text-[#5C5A54] hover:text-[#141413] rounded-lg transition-colors"
            >
              العودة للنصوص
            </button>

            <button
              type="button"
              onClick={finishReadingAndStartQuiz}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs sm:text-sm font-bold rounded-xl transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>أنهيت القراءة ← أسئلة الفهم</span>
            </button>
          </div>
        </div>
      )}

      {step === 'quiz' && activeLesson && currentQuestion && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-bold text-[#141413]">
              أسئلة الفهم · <span className="text-[#0F5C4D]">{activeLesson.lessonTitle}</span>
            </div>
            <div className="flex items-center gap-2 font-mono-num">
              <span className="px-2 py-0.5 bg-[#0F5C4D]/10 text-[#0F5C4D] rounded-md font-bold">
                سرعتك: {summary.wpm} ك/د
              </span>
              <span className="text-[#5C5A54] font-semibold">
                {currentQIdx + 1} / {questions.length}
              </span>
            </div>
          </div>

          <div className="w-full h-1.5 bg-[#F2EFE9] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0F5C4D] rounded-full transition-all duration-200"
              style={{ width: `${((currentQIdx + 1) / questions.length) * 100}%` }}
            />
          </div>

          <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-4 space-y-3">
            <h3 className="text-sm sm:text-base font-bold text-[#141413] leading-relaxed">
              {currentQuestion.prompt}
            </h3>

            <div className="space-y-2">
              {currentQuestion.options.map((opt, idx) => {
                const isChosen = selectedAnswer === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setAnswers((prev) => ({ ...prev, [currentQIdx]: idx }))}
                    className={`w-full text-right px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors flex items-center justify-between gap-2 ${
                      isChosen
                        ? 'bg-[#0F5C4D]/10 border-[#0F5C4D] text-[#0F5C4D]'
                        : 'bg-white border-[#E5E3DC] hover:border-[#0F5C4D]/40 text-[#141413]'
                    }`}
                  >
                    <span>{opt}</span>
                    <span
                      className={`w-4 h-4 rounded-full border shrink-0 flex items-center justify-center ${
                        isChosen ? 'border-[#0F5C4D] bg-[#0F5C4D]' : 'border-[#D5D2C8]'
                      }`}
                    >
                      {isChosen && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep('read')}
              className="px-3 py-2 text-xs font-semibold text-[#5C5A54] hover:text-[#141413]"
            >
              إعادة قراءة النص
            </button>

            <div className="flex items-center gap-2">
              {currentQIdx > 0 && (
                <button
                  type="button"
                  onClick={() => setCurrentQIdx((i) => i - 1)}
                  className="px-3.5 py-2 bg-[#FAF9F6] border border-[#E5E3DC] text-[#141413] text-xs font-semibold rounded-xl"
                >
                  السابق
                </button>
              )}
              {currentQIdx < questions.length - 1 ? (
                <button
                  type="button"
                  disabled={selectedAnswer === undefined}
                  onClick={() => setCurrentQIdx((i) => i + 1)}
                  className="px-5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-45 text-white text-xs font-bold rounded-xl"
                >
                  السؤال التالي
                </button>
              ) : (
                <button
                  type="button"
                  disabled={selectedAnswer === undefined}
                  onClick={() => setStep('report')}
                  className="px-5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-45 text-white text-xs font-bold rounded-xl"
                >
                  عرض تقرير القراءة السريعة
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {step === 'report' && activeLesson && (
        <div className="space-y-4">
          <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-4 sm:p-5 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto">
              <Award className="w-5 h-5" />
            </div>
            <div className="text-xs font-bold text-[#5C5A54]">
              تقرير القراءة السريعة والفهم · {activeLesson.lessonTitle}
            </div>

            <div className="grid grid-cols-2 gap-2.5 max-w-md mx-auto">
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-3">
                <div className="text-[11px] font-bold text-[#5C5A54]">سرعة القراءة</div>
                <div className="text-2xl font-extrabold text-[#0F5C4D] font-mono-num mt-0.5">
                  {summary.wpm}
                </div>
                <div className="text-[10px] text-[#5C5A54] font-mono-num">
                  كلمة/دقيقة (الهدف {summary.targetWpm})
                </div>
              </div>

              <div className="bg-white border border-[#E5E3DC] rounded-xl p-3">
                <div className="text-[11px] font-bold text-[#5C5A54]">دقة الفهم</div>
                <div className="text-2xl font-extrabold text-[#0F5C4D] font-mono-num mt-0.5">
                  {summary.comprehensionPct}%
                </div>
                <div className="text-[10px] text-[#5C5A54] font-mono-num">
                  {summary.correct} من {summary.total} صحيحة
                </div>
              </div>
            </div>

            <div className="text-xs sm:text-sm font-extrabold text-[#141413]">
              التقييم العام: {summary.overallLabel} · الزمن: {formatDurationArabic(measuredSeconds)}
            </div>

            {previousBestSnapshot && (
              <div className="text-[11px] text-[#0F5C4D] font-semibold bg-[#0F5C4D]/10 rounded-lg px-3 py-1.5 inline-block">
                أفضل محاولة سابقة: {previousBestSnapshot.bestWpm} ك/د ·{' '}
                {previousBestSnapshot.bestComprehensionPct}% فهم
                {summary.wpm > previousBestSnapshot.bestWpm ? ' — تحسّن رائع في السرعة!' : ''}
              </div>
            )}

            <p className="text-xs text-[#5C5A54] max-w-md mx-auto leading-relaxed">
              {summary.advice}
            </p>

            {!isUsingDemo && (
              <button
                type="button"
                onClick={() => handleCopyReadingLink(activeLesson.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413] text-[11px] font-bold rounded-lg transition-colors"
              >
                {copiedId === activeLesson.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#0F5C4D]" />
                    <span>تم نسخ رابط النص</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5 text-[#0F5C4D]" />
                    <span>نسخ رابط هذا النص للمشاركة</span>
                  </>
                )}
              </button>
            )}
          </div>

          {summary.comprehensionPct >= 85 && (
            <MasteryCertificateCard
              storeName={storeName}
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
                `السرعة: ${summary.wpm} كلمة/دقيقة (الهدف: ${summary.targetWpm} — ${summary.speedLabel})`,
                `دقة الفهم: ${summary.comprehensionPct}% (${summary.correct} من ${summary.total})`,
                `الزمن المستغرق: ${formatDurationArabic(measuredSeconds)}`,
                `التقييم العام: ${summary.overallLabel}`,
              ];
              return lines.join('\n');
            }}
          />

          <RelatedNoteCard
            notes={notes}
            grade={activeLesson.grade}
            subject={activeLesson.subject}
            currency={currency}
            onOpenNotePreview={onOpenNotePreview}
            onBrowseSubjectNotes={onBrowseSubjectNotes}
          />

          <div className="space-y-2">
            {questions.map((q, i) => {
              const isCorrect = answers[i] === q.correctIndex;
              return (
                <div
                  key={i}
                  className="px-3.5 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl text-xs space-y-1"
                >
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
                          <span>الصحيح: {q.options[q.correctIndex]}</span>
                        </>
                      )}
                    </span>
                  </div>
                  {q.explanation && (
                    <p className="text-[11px] text-[#5C5A54] leading-relaxed">{q.explanation}</p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => startReading(activeLesson, mode)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-xl"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>إعادة قراءة النص</span>
            </button>
            <button
              type="button"
              onClick={() => setStep('index')}
              className="px-4 py-2 bg-[#FAF9F6] border border-[#E5E3DC] text-[#141413] text-xs font-semibold rounded-xl"
            >
              العودة لفهرس النصوص
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
