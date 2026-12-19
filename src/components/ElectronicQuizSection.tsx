import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Gauge,
  Layers,
  Link2,
  Lock,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_SUBJECTS,
  EDUCATION_STAGES,
  normalizeGradeLabel,
  SEMESTERS,
  type QuizLesson,
  type QuizQuestion,
  type SpeedReadingLesson,
  type StageId,
  type StudyNote,
} from '../types';
import {
  formatDurationArabic,
  loadAllQuizProgress,
  loadAllSpeedReadingProgress,
  saveQuizAttempt,
  type QuizProgressRecord,
  type SpeedReadingProgressRecord,
} from '../lib/studentProgress';
import { ElegantSelect } from './ElegantSelect';
import { MasteryCertificateCard } from './MasteryCertificateCard';
import { RelatedNoteCard } from './RelatedNoteCard';
import { ShareReportBox } from './ShareReportBox';
import { SpeedReadingPanel } from './SpeedReadingPanel';

const DEMO_FALLBACK_LESSONS: QuizLesson[] = [
  {
    id: 'demo-unit1-lesson1',
    semester: 'first',
    stage: 'primary',
    grade: 'الصف الخامس الابتدائي',
    subject: 'لغتي',
    unitOrder: 1,
    unitTitle: 'الوحدة الأولى: أخلاق وفضائل (نموذج تجريبي)',
    lessonOrder: 1,
    lessonTitle: 'أخلاق المؤمن',
    questions: [
      {
        prompt: 'ما جمع كلمة «كتاب» جمع تكسير؟',
        options: ['كتّاب', 'كتب', 'كاتبون', 'مكتبات'],
        correctIndex: 1,
        skill: 'جمع التكسير',
        difficulty: 'easy',
        isNafis: true,
        explanation: 'جمع التكسير تتغير فيه صورة المفرد مثل كتاب ← كتب.',
      },
      {
        prompt: 'أي الكلمات التالية فعل ماضٍ؟',
        options: ['يكتب', 'اكتبْ', 'كتبَ', 'كاتب'],
        correctIndex: 2,
        skill: 'أقسام الكلام',
      },
      {
        prompt: 'نوع الهمزة في كلمة «استغفار»:',
        options: ['همزة قطع', 'همزة وصل', 'همزة متوسطة', 'همزة متطرفة'],
        correctIndex: 1,
        skill: 'الإملاء والهمزات',
      },
    ],
    questionCount: 3,
    isPublished: true,
    ownerUid: 'demo',
  },
];

interface ActiveQuizSession {
  id: string;
  title: string;
  unitTitle: string;
  subject: string;
  grade: string;
  questions: QuizQuestion[];
  isRetryWrong?: boolean;
  isUnitExam?: boolean;
  sourceLesson?: QuizLesson;
}

interface ElectronicQuizSectionProps {
  lessons: QuizLesson[];
  speedReadingLessons?: SpeedReadingLesson[];
  notes?: StudyNote[];
  currency?: string;
  loading?: boolean;
  speedReadingLoading?: boolean;
  isSpeedReadingClosed?: boolean;
  closedSpeedReadingMessage?: string;
  storeName?: string;
  initialQuizLessonId?: string;
  initialReadingLessonId?: string;
  onOpenNotePreview?: (note: StudyNote) => void;
  onBrowseSubjectNotes?: (grade: string, subject: string) => void;
  onBackToNotes: () => void;
}

export function ElectronicQuizSection({
  lessons,
  speedReadingLessons = [],
  notes = [],
  currency = 'ر.س',
  loading = false,
  speedReadingLoading = false,
  isSpeedReadingClosed = false,
  closedSpeedReadingMessage,
  storeName = 'مكتبة أسامة إبراهيم',
  initialQuizLessonId = '',
  initialReadingLessonId = '',
  onOpenNotePreview,
  onBrowseSubjectNotes,
  onBackToNotes,
}: ElectronicQuizSectionProps) {
  const isUsingDemo = !loading && lessons.length === 0;
  const activeCatalog = isUsingDemo ? DEMO_FALLBACK_LESSONS : lessons;

  const studentStages = useMemo(
    () => EDUCATION_STAGES.filter((s) => s.id !== 'staff'),
    []
  );

  const initialLesson = activeCatalog[0] || speedReadingLessons[0];
  const [subTab, setSubTab] = useState<'quiz' | 'speed'>(
    initialReadingLessonId ? 'speed' : 'quiz'
  );
  const [semester, setSemester] = useState<'first' | 'second'>(
    initialLesson?.semester || 'first'
  );
  const [stage, setStage] = useState<StageId>(initialLesson?.stage || 'primary');
  const [grade, setGrade] = useState<string>(
    initialLesson ? normalizeGradeLabel(initialLesson.grade) : EDUCATION_STAGES[0].grades[4]
  );
  const [subject, setSubject] = useState<string>(
    initialLesson?.subject || DEFAULT_SUBJECTS[0]
  );

  const [didInitFromLive, setDidInitFromLive] = useState(false);
  useEffect(() => {
    if (!didInitFromLive && lessons.length > 0) {
      const first = lessons[0];
      setSemester(first.semester);
      setStage(first.stage);
      setGrade(normalizeGradeLabel(first.grade));
      setSubject(first.subject);
      setDidInitFromLive(true);
    }
  }, [didInitFromLive, lessons]);

  const [quizMode, setQuizMode] = useState<'practice' | 'exam'>('practice');
  const [progressMap, setProgressMap] = useState<Record<string, QuizProgressRecord>>(() =>
    loadAllQuizProgress()
  );
  const [readingProgressMap, setReadingProgressMap] = useState<
    Record<string, SpeedReadingProgressRecord>
  >(() => loadAllSpeedReadingProgress());
  const [copiedQuizId, setCopiedQuizId] = useState('');
  const deepLinkQuizHandledRef = useRef(false);

  const [activeSession, setActiveSession] = useState<ActiveQuizSession | null>(null);
  const [step, setStep] = useState<'index' | 'quiz' | 'report'>('index');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [finalSeconds, setFinalSeconds] = useState(0);
  const lastSavedKeyRef = useRef<string>('');

  const handleCopyQuizLink = async (lessonId: string) => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}/?quiz=${encodeURIComponent(lessonId)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedQuizId(lessonId);
      window.setTimeout(() => setCopiedQuizId((prev) => (prev === lessonId ? '' : prev)), 2200);
    } catch {
      // Ignore clipboard failures
    }
  };

  const stageGrades = useMemo(() => {
    return studentStages.find((s) => s.id === stage)?.grades || studentStages[0].grades;
  }, [stage, studentStages]);

  const availableSubjects = useMemo(() => {
    const fromQuiz = activeCatalog
      .filter((l) => l.semester === semester && normalizeGradeLabel(l.grade) === grade)
      .map((l) => l.subject);
    const fromSpeed = speedReadingLessons
      .filter((l) => l.semester === semester && normalizeGradeLabel(l.grade) === grade)
      .map((l) => l.subject);
    return Array.from(new Set([...DEFAULT_SUBJECTS, ...fromQuiz, ...fromSpeed]));
  }, [activeCatalog, grade, semester, speedReadingLessons]);

  const matchingLessons = useMemo(() => {
    return activeCatalog
      .filter(
        (l) =>
          l.semester === semester &&
          normalizeGradeLabel(l.grade) === grade &&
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
      { unitOrder: number; unitTitle: string; lessons: QuizLesson[] }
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

  const nextLessonInUnit = useMemo(() => {
    if (!activeSession?.sourceLesson) return null;
    const idx = matchingLessons.findIndex((l) => l.id === activeSession.sourceLesson!.id);
    if (idx >= 0 && idx + 1 < matchingLessons.length) {
      return matchingLessons[idx + 1];
    }
    return null;
  }, [activeSession, matchingLessons]);

  const nafisQuestionsForCurrent = useMemo(() => {
    return matchingLessons
      .flatMap((l) => l.questions.filter((q) => Boolean(q.isNafis)))
      .slice(0, 40);
  }, [matchingLessons]);

  const nafisOtherShortcut = useMemo(() => {
    if (nafisQuestionsForCurrent.length > 0) return null;
    for (const l of activeCatalog) {
      if (l.questions.some((q) => Boolean(q.isNafis))) {
        return {
          semester: l.semester,
          stage: l.stage,
          grade: normalizeGradeLabel(l.grade),
          subject: l.subject,
        };
      }
    }
    return null;
  }, [activeCatalog, nafisQuestionsForCurrent.length]);

  const studentSummary = useMemo(() => {
    const scopeLessons = matchingLessons.length > 0 ? matchingLessons : activeCatalog;
    const completedInScope = scopeLessons.filter((l) => Boolean(progressMap[l.id]));
    const allCompletedQuiz = Object.values(progressMap);
    const avgPct =
      allCompletedQuiz.length > 0
        ? Math.round(
            allCompletedQuiz.reduce((sum, r) => sum + r.bestPct, 0) / allCompletedQuiz.length
          )
        : null;
    const readingRecords = Object.values(readingProgressMap);
    const bestWpm =
      readingRecords.length > 0
        ? Math.max(...readingRecords.map((r) => r.bestWpm || 0))
        : null;
    return {
      completedCount: completedInScope.length,
      totalCount: scopeLessons.length,
      avgPct,
      bestWpm: bestWpm && bestWpm > 0 ? bestWpm : null,
    };
  }, [activeCatalog, matchingLessons, progressMap, readingProgressMap]);

  // Quiz elapsed timer
  useEffect(() => {
    if (step !== 'quiz' || !activeSession) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeSession, step]);

  const handleStageChange = (nextStage: StageId) => {
    setStage(nextStage);
    const nextGrades = studentStages.find((s) => s.id === nextStage)?.grades || [];
    if (nextGrades.length > 0 && !nextGrades.includes(grade)) {
      setGrade(nextGrades[0]);
    }
  };

  const startSession = (session: ActiveQuizSession) => {
    setActiveSession(session);
    setAnswers({});
    setCurrentIdx(0);
    setElapsedSeconds(0);
    setFinalSeconds(0);
    lastSavedKeyRef.current = '';
    setStep('quiz');
  };

  const startLessonQuiz = (lesson: QuizLesson) => {
    startSession({
      id: lesson.id,
      title: lesson.lessonTitle,
      unitTitle: lesson.unitTitle,
      subject: lesson.subject,
      grade: lesson.grade,
      questions: lesson.questions,
      sourceLesson: lesson,
    });
  };

  const startUnitExam = (unit: { unitOrder: number; unitTitle: string; lessons: QuizLesson[] }) => {
    const combinedQuestions = unit.lessons.flatMap((l) => l.questions).slice(0, 40);
    if (combinedQuestions.length === 0) return;
    startSession({
      id: `unit_${semester}_${grade}_${subject}_${unit.unitOrder}`,
      title: `اختبار شامل — ${unit.unitTitle}`,
      unitTitle: unit.unitTitle,
      subject,
      grade,
      questions: combinedQuestions,
      isUnitExam: true,
    });
  };

  const startNafisChallenge = () => {
    if (nafisQuestionsForCurrent.length === 0) return;
    startSession({
      id: `nafis_${semester}_${grade}_${subject}`,
      title: `تحدّي نافس والمركزي — ${subject}`,
      unitTitle: `أسئلة نافس المجمّعة (${grade})`,
      subject,
      grade,
      questions: nafisQuestionsForCurrent,
      isUnitExam: true,
    });
  };

  useEffect(() => {
    if (deepLinkQuizHandledRef.current || !initialQuizLessonId || loading) return;
    const match = activeCatalog.find((l) => l.id === initialQuizLessonId);
    if (match) {
      deepLinkQuizHandledRef.current = true;
      setSubTab('quiz');
      setSemester(match.semester);
      setStage(match.stage);
      setGrade(normalizeGradeLabel(match.grade));
      setSubject(match.subject);
      startLessonQuiz(match);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCatalog, initialQuizLessonId, loading]);

  const questions = activeSession?.questions || [];
  const currentQuestion = questions[currentIdx];
  const selectedAnswer = currentQuestion ? answers[currentIdx] : undefined;

  const scoreSummary = useMemo(() => {
    let correct = 0;
    const wrongQuestions: QuizQuestion[] = [];
    const weakSkillsMap = new Map<string, number>();

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (answers[i] === q.correctIndex) {
        correct += 1;
      } else {
        wrongQuestions.push(q);
        if (q.skill) {
          weakSkillsMap.set(q.skill, (weakSkillsMap.get(q.skill) || 0) + 1);
        }
      }
    }

    const total = questions.length;
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
    const levelLabel = pct >= 85 ? 'ممتاز' : pct >= 60 ? 'جيد جداً' : 'يحتاج مراجعة';
    const advice =
      pct >= 85
        ? 'أداء متميز في هذا الاختبار، يمكنك الانتقال مباشرة إلى الدرس التالي.'
        : pct >= 60
        ? 'مستوى جيد، راجع الأخطاء وأعد المحاولة لتثبيت الفهم.'
        : 'يُنصح بمراجعة شرح الدرس من المذكرة ثم إعادة الأسئلة الخاطئة لقياس تحسنك.';

    const weakSkills = Array.from(weakSkillsMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([skill, count]) => ({ skill, count }));

    return { correct, total, pct, levelLabel, advice, wrongQuestions, weakSkills };
  }, [answers, questions]);

  const finishQuiz = () => {
    setFinalSeconds(Math.max(1, elapsedSeconds));
    setStep('report');
  };

  useEffect(() => {
    if (step !== 'report' || !activeSession || activeSession.isRetryWrong) return;
    const key = `${activeSession.id}-${scoreSummary.pct}-${finalSeconds}`;
    if (lastSavedKeyRef.current === key) return;
    lastSavedKeyRef.current = key;
    setProgressMap(saveQuizAttempt(activeSession.id, scoreSummary.pct));
  }, [activeSession, finalSeconds, scoreSummary.pct, step]);

  return (
    <section className="max-w-4xl mx-auto px-3 sm:px-6 pb-10">
      <div className="bg-white border border-[#E5E3DC] rounded-2xl p-4 sm:p-6 space-y-5">
        {/* Section Header */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E5E3DC]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center shrink-0">
              {subTab === 'speed' ? (
                <Gauge className="w-4.5 h-4.5" />
              ) : (
                <ClipboardCheck className="w-4.5 h-4.5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-[#141413] truncate">
                {subTab === 'speed' ? 'القراءة السريعة والفهم' : 'الأسئلة الإلكترونية'}
              </h2>
              <p className="text-[11px] sm:text-xs text-[#5C5A54] truncate">
                {subTab === 'speed'
                  ? 'قِس سرعتك (كلمة/دقيقة) ودقة فهمك وأرسل تقريرك الجاهز'
                  : 'اختبر مستواك وأرسل تقريرك الجاهز عبر واتساب'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToNotes}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-[11px] sm:text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>المذكرات</span>
          </button>
        </div>

        {/* Sub-section Tabs: Quizzes vs Speed Reading */}
        <div className="grid grid-cols-2 gap-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-1">
          <button
            type="button"
            onClick={() => {
              setSubTab('quiz');
              setStep('index');
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors ${
              subTab === 'quiz'
                ? 'bg-[#0F5C4D] text-white'
                : 'text-[#5C5A54] hover:text-[#141413] hover:bg-white/70'
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>الأسئلة الإلكترونية</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab('speed');
              setStep('index');
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors ${
              subTab === 'speed'
                ? 'bg-[#0F5C4D] text-white'
                : 'text-[#5C5A54] hover:text-[#141413] hover:bg-white/70'
            }`}
          >
            {isSpeedReadingClosed ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <Gauge className="w-4 h-4" />
            )}
            <span>القراءة السريعة</span>
          </button>
        </div>

        {/* Shared Curriculum Filters (visible on index views) */}
        {(subTab === 'speed' || step === 'index') && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-[#5C5A54]">
                الفصل الدراسي
              </label>
              <ElegantSelect
                ariaLabel="اختيار الفصل الدراسي"
                align="right"
                value={semester}
                onChange={(val) => setSemester(val as 'first' | 'second')}
                options={SEMESTERS.map((s) => ({
                  value: s.id,
                  label: s.id === 'first' ? 'الفصل الأول' : 'الفصل الثاني',
                }))}
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-[#5C5A54]">
                المرحلة
              </label>
              <ElegantSelect
                ariaLabel="اختيار المرحلة"
                align="left"
                value={stage}
                onChange={(val) => handleStageChange(val as StageId)}
                options={studentStages.map((st) => ({
                  value: st.id,
                  label: st.label.replace('المرحلة ', ''),
                }))}
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-[#5C5A54]">
                الصف الدراسي
              </label>
              <ElegantSelect
                ariaLabel="اختيار الصف"
                align="right"
                value={grade}
                onChange={(val) => setGrade(val)}
                options={stageGrades.map((g) => ({
                  value: g,
                  label: g,
                }))}
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-[#5C5A54]">
                المادة
              </label>
              <ElegantSelect
                ariaLabel="اختيار المادة"
                align="left"
                value={subject}
                onChange={(val) => setSubject(val)}
                options={availableSubjects.map((subj) => ({
                  value: subj,
                  label: subj,
                }))}
              />
            </div>
          </div>
        )}

        {/* Student Achievement Summary Strip */}
        {(subTab === 'speed' || step === 'index') && (
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl px-3 py-2 text-center">
              <div className="text-[10px] sm:text-[11px] font-bold text-[#5C5A54]">الدروس المنجزة</div>
              <div className="text-sm sm:text-base font-extrabold font-mono-num text-[#141413] mt-0.5">
                {studentSummary.completedCount} / {studentSummary.totalCount}
              </div>
            </div>
            <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl px-3 py-2 text-center">
              <div className="text-[10px] sm:text-[11px] font-bold text-[#5C5A54]">متوسط درجاتك</div>
              <div className="text-sm sm:text-base font-extrabold font-mono-num text-[#0F5C4D] mt-0.5">
                {studentSummary.avgPct !== null ? `${studentSummary.avgPct}%` : '—'}
              </div>
            </div>
            <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl px-3 py-2 text-center">
              <div className="text-[10px] sm:text-[11px] font-bold text-[#5C5A54]">أفضل سرعة قراءة</div>
              <div className="text-sm sm:text-base font-extrabold font-mono-num text-[#0F5C4D] mt-0.5">
                {studentSummary.bestWpm !== null ? `${studentSummary.bestWpm} ك/د` : '—'}
              </div>
            </div>
          </div>
        )}

        {/* Speed Reading Sub-section */}
        {subTab === 'speed' ? (
          <SpeedReadingPanel
            lessons={speedReadingLessons}
            loading={speedReadingLoading}
            isClosed={isSpeedReadingClosed}
            closedMessage={closedSpeedReadingMessage}
            storeName={storeName}
            semester={semester}
            grade={grade}
            subject={subject}
            notes={notes}
            currency={currency}
            initialReadingLessonId={initialReadingLessonId}
            onOpenNotePreview={onOpenNotePreview}
            onBrowseSubjectNotes={onBrowseSubjectNotes}
            onProgressUpdated={() => setReadingProgressMap(loadAllSpeedReadingProgress())}
            onJumpToShortcut={(item) => {
              setSemester(item.semester);
              setStage(item.stage);
              setGrade(item.grade);
              setSubject(item.subject);
            }}
          />
        ) : (
          <>
            {/* Step 1: Indexed Units & Lessons Browser */}
            {step === 'index' && (
              <div className="space-y-4">
                {/* Quiz Mode Selector */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl px-3 py-2">
                  <span className="text-[11px] font-bold text-[#5C5A54]">نمط الاختبار:</span>
                  <div className="inline-flex bg-white border border-[#E5E3DC] rounded-lg p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setQuizMode('practice')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors ${
                        quizMode === 'practice'
                          ? 'bg-[#0F5C4D] text-white'
                          : 'text-[#5C5A54] hover:text-[#141413]'
                      }`}
                    >
                      <Zap className="w-3 h-3" />
                      <span>تدريب فوري</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuizMode('exam')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors ${
                        quizMode === 'exam'
                          ? 'bg-[#0F5C4D] text-white'
                          : 'text-[#5C5A54] hover:text-[#141413]'
                      }`}
                    >
                      <Timer className="w-3 h-3" />
                      <span>اختبار بمؤقت</span>
                    </button>
                  </div>
                </div>

                {isUsingDemo && (
                  <div className="text-[11px] text-[#5C5A54] bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg px-3 py-2">
                    يظهر حالياً درس تجريبي للمعاينة حتى ترفع أسئلة الوحدات والدروس من لوحة الإدارة.
                  </div>
                )}

                {/* Ready-made Nafis & Central Exams Challenge Card */}
                {nafisQuestionsForCurrent.length > 0 ? (
                  <div className="bg-[#0F5C4D] text-white rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-extrabold">
                        <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
                        <span>تحدّي نافس والاختبارات المركزية</span>
                      </div>
                      <p className="text-[11px] text-white/85">
                        يجمع لك {nafisQuestionsForCurrent.length} سؤال من أسئلة نافس الموزّعة على جميع وحدات {subject}.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={startNafisChallenge}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-[#FAF9F6] text-[#0F5C4D] text-xs font-extrabold rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>ابدأ التحدّي الآن</span>
                    </button>
                  </div>
                ) : (
                  nafisOtherShortcut && (
                    <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-bold text-[#141413]">
                        <Sparkles className="w-3.5 h-3.5 text-[#0F5C4D]" />
                        <span>
                          تتوفر أسئلة تحدّي نافس في {nafisOtherShortcut.subject} ({nafisOtherShortcut.grade.replace('الصف ', '')})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSemester(nafisOtherShortcut.semester);
                          setStage(nafisOtherShortcut.stage);
                          setGrade(nafisOtherShortcut.grade);
                          setSubject(nafisOtherShortcut.subject);
                        }}
                        className="text-[#0F5C4D] font-bold hover:underline whitespace-nowrap"
                      >
                        الانتقال إليها
                      </button>
                    </div>
                  )
                )}

                {loading ? (
                  <div className="space-y-3">
                    {[1, 2].map((i) => (
                      <div
                        key={i}
                        className="h-28 rounded-xl bg-[#FAF9F6] border border-[#E5E3DC] animate-pulse"
                      />
                    ))}
                  </div>
                ) : groupedUnits.length === 0 ? (
                  <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-6 text-center space-y-3">
                    <BookOpen className="w-8 h-8 text-[#8E8B82] mx-auto" />
                    <div className="text-xs sm:text-sm font-bold text-[#141413]">
                      لا توجد وحدات أو دروس مضافة لـ {subject} ({grade}) في{' '}
                      {semester === 'first' ? 'الفصل الأول' : 'الفصل الثاني'} حتى الآن
                    </div>

                    {availableShortcuts.length > 0 && (
                      <div className="pt-1 space-y-2">
                        <div className="text-[11px] text-[#5C5A54]">
                          المواد الجاهزة المتاحة حالياً:
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          {availableShortcuts.map((item) => (
                            <button
                              key={`${item.semester}-${item.grade}-${item.subject}`}
                              type="button"
                              onClick={() => {
                                setSemester(item.semester);
                                setStage(item.stage);
                                setGrade(item.grade);
                                setSubject(item.subject);
                              }}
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
                        key={`${unit.unitOrder}-${unit.unitTitle}`}
                        className="border border-[#E5E3DC] rounded-xl overflow-hidden bg-[#FAF9F6]"
                      >
                        <div className="px-3.5 py-2.5 bg-white border-b border-[#E5E3DC] flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Layers className="w-4 h-4 text-[#0F5C4D] shrink-0" />
                            <h3 className="text-xs sm:text-sm font-extrabold text-[#141413] truncate">
                              {unit.unitTitle}
                            </h3>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {unit.lessons.length > 1 && (
                              <button
                                type="button"
                                onClick={() => startUnitExam(unit)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FAF9F6] border border-[#0F5C4D]/40 hover:bg-[#0F5C4D] hover:text-white text-[#0F5C4D] text-[11px] font-bold rounded-lg transition-colors whitespace-nowrap"
                              >
                                <ClipboardCheck className="w-3 h-3" />
                                <span>اختبار الوحدة الشامل</span>
                              </button>
                            )}
                            <span className="text-[11px] font-semibold text-[#5C5A54] font-mono-num whitespace-nowrap">
                              {unit.lessons.length}{' '}
                              {unit.lessons.length === 1
                                ? 'درس'
                                : unit.lessons.length <= 10
                                ? 'دروس'
                                : 'درس'}
                            </span>
                          </div>
                        </div>

                        <div className="divide-y divide-[#E5E3DC]/70">
                          {unit.lessons.map((lesson) => {
                            const record = progressMap[lesson.id];
                            return (
                              <div
                                key={lesson.id}
                                className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-[#FAF9F6] hover:bg-white transition-colors"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-xs sm:text-sm font-bold text-[#141413] truncate">
                                      <span className="text-[#0F5C4D] font-mono-num ml-1.5">
                                        {lesson.lessonOrder}.
                                      </span>
                                      {lesson.lessonTitle}
                                    </span>
                                    {record && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#0F5C4D]/10 text-[#0F5C4D] text-[10px] font-bold font-mono-num">
                                        <CheckCircle2 className="w-3 h-3" />
                                        أفضل درجة: {record.bestPct}%
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-[#5C5A54] mt-0.5 font-mono-num">
                                    {lesson.questionCount}{' '}
                                    {lesson.questionCount === 1
                                      ? 'سؤال'
                                      : lesson.questionCount <= 10
                                      ? 'أسئلة'
                                      : 'سؤال'}
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {!isUsingDemo && (
                                    <button
                                      type="button"
                                      onClick={() => handleCopyQuizLink(lesson.id)}
                                      title="نسخ رابط هذا الاختبار"
                                      aria-label="نسخ رابط هذا الاختبار"
                                      className={`p-1.5 rounded-lg border transition-colors ${
                                        copiedQuizId === lesson.id
                                          ? 'bg-[#0F5C4D]/10 border-[#0F5C4D]/30 text-[#0F5C4D]'
                                          : 'bg-white border-[#E5E3DC] text-[#5C5A54] hover:text-[#141413]'
                                      }`}
                                    >
                                      {copiedQuizId === lesson.id ? (
                                        <Check className="w-3.5 h-3.5" />
                                      ) : (
                                        <Link2 className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => startLessonQuiz(lesson)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] sm:text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0"
                                  >
                                    <Play className="w-3 h-3 fill-current" />
                                    <span>ابدأ الاختبار</span>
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
              </div>
            )}

            {/* Step 2: Interactive Quiz */}
            {step === 'quiz' && activeSession && currentQuestion && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-bold text-[#0F5C4D]">{activeSession.unitTitle}</span>
                    <span className="text-[#8E8B82] mx-1.5">·</span>
                    <span className="font-bold text-[#141413]">{activeSession.title}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-md text-[#5C5A54] font-mono-num font-bold">
                      <Clock className="w-3 h-3" />
                      {formatDurationArabic(elapsedSeconds)}
                    </span>
                    <span className="text-[#5C5A54] font-mono-num font-semibold">
                      {currentIdx + 1} / {questions.length}
                    </span>
                  </div>
                </div>

                <div className="w-full h-1.5 bg-[#F2EFE9] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0F5C4D] rounded-full transition-all duration-200"
                    style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
                  />
                </div>

                <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-4 space-y-3">
                  {(currentQuestion.skill || currentQuestion.isNafis) && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                      {currentQuestion.skill && (
                        <span className="px-2 py-0.5 rounded bg-white border border-[#E5E3DC] text-[#5C5A54]">
                          المهارة: {currentQuestion.skill}
                        </span>
                      )}
                      {currentQuestion.isNafis && (
                        <span className="px-2 py-0.5 rounded bg-[#0F5C4D]/10 text-[#0F5C4D]">
                          نافس
                        </span>
                      )}
                    </div>
                  )}

                  <h3 className="text-sm sm:text-base font-bold text-[#141413] leading-relaxed">
                    {currentQuestion.prompt}
                  </h3>

                  <div className="space-y-2">
                    {currentQuestion.options.map((opt, idx) => {
                      const isChosen = selectedAnswer === idx;
                      const showInstant = quizMode === 'practice' && selectedAnswer !== undefined;
                      const isCorrectOpt = idx === currentQuestion.correctIndex;

                      let btnStyle =
                        'bg-white border-[#E5E3DC] hover:border-[#0F5C4D]/40 text-[#141413]';
                      if (showInstant) {
                        if (isCorrectOpt) {
                          btnStyle = 'bg-emerald-50 border-emerald-600 text-emerald-900';
                        } else if (isChosen) {
                          btnStyle = 'bg-red-50 border-red-500 text-red-900';
                        } else {
                          btnStyle = 'bg-white border-[#E5E3DC] text-[#5C5A54] opacity-75';
                        }
                      } else if (isChosen) {
                        btnStyle = 'bg-[#0F5C4D]/10 border-[#0F5C4D] text-[#0F5C4D]';
                      }

                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            if (quizMode === 'practice' && selectedAnswer !== undefined) return;
                            setAnswers((prev) => ({ ...prev, [currentIdx]: idx }));
                          }}
                          className={`w-full text-right px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors flex items-center justify-between gap-2 ${btnStyle}`}
                        >
                          <span>{opt}</span>
                          {showInstant && isCorrectOpt ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                          ) : showInstant && isChosen && !isCorrectOpt ? (
                            <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                          ) : (
                            <span
                              className={`w-4 h-4 rounded-full border shrink-0 flex items-center justify-center ${
                                isChosen ? 'border-[#0F5C4D] bg-[#0F5C4D]' : 'border-[#D5D2C8]'
                              }`}
                            >
                              {isChosen && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {quizMode === 'practice' &&
                    selectedAnswer !== undefined &&
                    currentQuestion.explanation && (
                      <div className="bg-white border border-[#E5E3DC] rounded-lg px-3 py-2 text-xs text-[#5C5A54] leading-relaxed">
                        <span className="font-bold text-[#141413]">الشرح: </span>
                        {currentQuestion.explanation}
                      </div>
                    )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setStep('index')}
                    className="px-3 py-2 text-xs font-semibold text-[#5C5A54] hover:text-[#141413] rounded-lg transition-colors"
                  >
                    فهرس الدروس
                  </button>

                  <div className="flex items-center gap-2">
                    {currentIdx > 0 && quizMode === 'exam' && (
                      <button
                        type="button"
                        onClick={() => setCurrentIdx((i) => i - 1)}
                        className="px-3.5 py-2 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-xl transition-colors"
                      >
                        السابق
                      </button>
                    )}

                    {currentIdx < questions.length - 1 ? (
                      <button
                        type="button"
                        disabled={selectedAnswer === undefined}
                        onClick={() => setCurrentIdx((i) => i + 1)}
                        className="px-5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-45 text-white text-xs font-bold rounded-xl transition-colors"
                      >
                        السؤال التالي
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={selectedAnswer === undefined}
                        onClick={finishQuiz}
                        className="px-5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-45 text-white text-xs font-bold rounded-xl transition-colors"
                      >
                        عرض تقرير المستوى
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Level Report + WhatsApp Sender */}
            {step === 'report' && activeSession && (
              <div className="space-y-4">
                <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-4 sm:p-5 text-center space-y-2">
                  <div className="w-11 h-11 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto">
                    <Award className="w-5 h-5" />
                  </div>
                  <div className="text-xs font-bold text-[#5C5A54]">
                    تقرير المستوى · {activeSession.title} ({activeSession.subject})
                  </div>
                  <div className="text-2xl sm:text-3xl font-extrabold text-[#0F5C4D] font-mono-num">
                    {scoreSummary.pct}%
                  </div>
                  <div className="text-sm font-extrabold text-[#141413]">
                    التقدير: {scoreSummary.levelLabel} ({scoreSummary.correct} من{' '}
                    {scoreSummary.total})
                  </div>
                  <div className="text-[11px] text-[#5C5A54] font-mono-num">
                    الزمن المستغرق: {formatDurationArabic(finalSeconds)}
                  </div>
                  <p className="text-xs text-[#5C5A54] max-w-md mx-auto leading-relaxed pt-1">
                    {scoreSummary.advice}
                  </p>

                  {scoreSummary.weakSkills.length > 0 && (
                    <div className="pt-2 flex flex-wrap items-center justify-center gap-1.5">
                      <span className="text-[11px] font-bold text-[#141413]">
                        مهارات تحتاج مراجعة:
                      </span>
                      {scoreSummary.weakSkills.map((item) => (
                        <span
                          key={item.skill}
                          className="px-2 py-0.5 rounded bg-red-50 border border-red-200 text-red-800 text-[11px] font-bold"
                        >
                          {item.skill} ({item.count})
                        </span>
                      ))}
                    </div>
                  )}

                  {!isUsingDemo && activeSession.sourceLesson && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => handleCopyQuizLink(activeSession.sourceLesson!.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413] text-[11px] font-bold rounded-lg transition-colors"
                      >
                        {copiedQuizId === activeSession.sourceLesson.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#0F5C4D]" />
                            <span>تم نسخ رابط الاختبار</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="w-3.5 h-3.5 text-[#0F5C4D]" />
                            <span>نسخ رابط هذا الاختبار للمشاركة</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {scoreSummary.pct >= 85 && (
                  <MasteryCertificateCard
                    storeName={storeName}
                    lessonTitle={activeSession.title}
                    grade={activeSession.grade}
                    subject={activeSession.subject}
                    scorePct={scoreSummary.pct}
                    kindLabel={activeSession.isUnitExam ? 'اختبار شامل' : 'اختبار إلكتروني'}
                  />
                )}

                {/* Ready-made WhatsApp Report Sender to any phone number */}
                <ShareReportBox
                  buildReportText={(studentName) => {
                    const lines = [
                      `تقرير اختبار إلكتروني — ${storeName}`,
                      ...(studentName ? [`الطالب: ${studentName}`] : []),
                      `الصف: ${activeSession.grade} | المادة: ${activeSession.subject}`,
                      `الاختبار: ${activeSession.title}`,
                      `النتيجة: ${scoreSummary.correct} من ${scoreSummary.total} (${scoreSummary.pct}%)`,
                      `التقدير: ${scoreSummary.levelLabel}`,
                      `الزمن المستغرق: ${formatDurationArabic(finalSeconds)}`,
                      ...(scoreSummary.weakSkills.length > 0
                        ? [
                            `مهارات تحتاج مراجعة: ${scoreSummary.weakSkills
                              .map((s) => s.skill)
                              .join('، ')}`,
                          ]
                        : []),
                    ];
                    return lines.join('\n');
                  }}
                />

                <RelatedNoteCard
                  notes={notes}
                  grade={activeSession.grade}
                  subject={activeSession.subject}
                  currency={currency}
                  onOpenNotePreview={onOpenNotePreview}
                  onBrowseSubjectNotes={onBrowseSubjectNotes}
                />

                <div className="space-y-2">
                  {questions.map((q, i) => {
                    const chosenIdx = answers[i];
                    const isCorrect = chosenIdx === q.correctIndex;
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
                          <p className="text-[11px] text-[#5C5A54] leading-relaxed">
                            {q.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {scoreSummary.wrongQuestions.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        startSession({
                          id: `${activeSession.id}_retry`,
                          title: `مراجعة الأخطاء — ${activeSession.title}`,
                          unitTitle: activeSession.unitTitle,
                          subject: activeSession.subject,
                          grade: activeSession.grade,
                          questions: scoreSummary.wrongQuestions,
                          isRetryWrong: true,
                          sourceLesson: activeSession.sourceLesson,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>أعد الأسئلة الخاطئة فقط ({scoreSummary.wrongQuestions.length})</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => startSession(activeSession)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-xl transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إعادة الاختبار</span>
                  </button>

                  {nextLessonInUnit && (
                    <button
                      type="button"
                      onClick={() => startLessonQuiz(nextLessonInUnit)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#141413] hover:bg-[#2A2926] text-white text-xs font-bold rounded-xl transition-colors"
                    >
                      <span>الدرس التالي: {nextLessonInUnit.lessonTitle}</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setStep('index')}
                    className="px-4 py-2 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-xl transition-colors"
                  >
                    العودة لفهرس الدروس
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
