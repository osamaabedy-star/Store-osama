import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Gauge,
  Layers,
  Link2,
  Lock,
  Play,
  Sparkles,
  Timer,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_SUBJECTS,
  EDUCATION_STAGES,
  normalizeGradeLabel,
  SEMESTERS,
  type QuizLesson,
  type SpeedReadingLesson,
  type StageId,
  type StudyNote,
} from '../types';
import {
  loadAllQuizProgress,
  loadAllSpeedReadingProgress,
  saveStudentReportPrefs,
  loadStudentReportPrefs,
  type QuizProgressRecord,
  type SpeedReadingProgressRecord,
} from '../lib/studentProgress';
import { ElegantSelect } from './ElegantSelect';
import {
  QuizExamModal,
  type QuizModalSession,
  type TaggedQuizQuestion,
} from './QuizExamModal';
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

// Session types are exported from ./QuizExamModal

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

  const [modalSession, setModalSession] = useState<QuizModalSession | null>(null);
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>([]);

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

  // Default to selecting all matching lessons whenever the user switches curriculum
  useEffect(() => {
    setSelectedLessonIds(matchingLessons.map((l) => l.id));
  }, [matchingLessons]);

  const selectedLessonsList = useMemo(() => {
    const idSet = new Set(selectedLessonIds);
    return matchingLessons.filter((l) => idSet.has(l.id));
  }, [matchingLessons, selectedLessonIds]);

  const selectedQuestionCount = useMemo(
    () => selectedLessonsList.reduce((sum, l) => sum + l.questionCount, 0),
    [selectedLessonsList]
  );

  const allMatchingSelected =
    matchingLessons.length > 0 && selectedLessonsList.length === matchingLessons.length;

  const toggleLessonSelected = (lessonId: string) => {
    setSelectedLessonIds((prev) =>
      prev.includes(lessonId) ? prev.filter((id) => id !== lessonId) : [...prev, lessonId]
    );
  };

  const toggleUnitSelected = (unitLessons: QuizLesson[]) => {
    const unitIds = unitLessons.map((l) => l.id);
    const allInUnitSelected = unitIds.every((id) => selectedLessonIds.includes(id));
    setSelectedLessonIds((prev) => {
      if (allInUnitSelected) {
        return prev.filter((id) => !unitIds.includes(id));
      }
      return Array.from(new Set([...prev, ...unitIds]));
    });
  };

  const nextLessonInUnit = useMemo(() => {
    if (!modalSession || modalSession.lessons.length !== 1) return null;
    const singleId = modalSession.lessons[0].id;
    const idx = matchingLessons.findIndex((l) => l.id === singleId);
    if (idx >= 0 && idx + 1 < matchingLessons.length) {
      return matchingLessons[idx + 1];
    }
    return null;
  }, [matchingLessons, modalSession]);

  const nafisQuestionsForCurrent = useMemo(() => {
    return matchingLessons
      .flatMap((l) =>
        l.questions
          .filter((q) => Boolean(q.isNafis))
          .map((q) => ({
            ...q,
            lessonId: l.id,
            lessonTitle: l.lessonTitle,
            unitTitle: l.unitTitle,
          }))
      )
      .slice(0, 50);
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

  const semesterLabel = semester === 'first' ? 'الفصل الأول' : 'الفصل الثاني';

  const handleStageChange = (nextStage: StageId) => {
    setStage(nextStage);
    const nextGrades = studentStages.find((s) => s.id === nextStage)?.grades || [];
    if (nextGrades.length > 0 && !nextGrades.includes(grade)) {
      setGrade(nextGrades[0]);
    }
  };

  const tagLessonQuestions = (lesson: QuizLesson): TaggedQuizQuestion[] =>
    lesson.questions.map((q) => ({
      ...q,
      lessonId: lesson.id,
      lessonTitle: lesson.lessonTitle,
      unitTitle: lesson.unitTitle,
    }));

  const startLessonsQuiz = (
    targetLessons: QuizLesson[],
    customTitle?: string,
    customId?: string
  ) => {
    if (targetLessons.length === 0) return;
    const combinedQuestions = targetLessons.flatMap(tagLessonQuestions).slice(0, 60);
    if (combinedQuestions.length === 0) return;
    const first = targetLessons[0];
    const isSingle = targetLessons.length === 1;
    setModalSession({
      id:
        customId ||
        (isSingle
          ? first.id
          : `multi_${first.semester}_${normalizeGradeLabel(first.grade)}_${first.subject}_${targetLessons
              .map((l) => l.id)
              .join('_')
              .slice(0, 60)}`),
      title:
        customTitle ||
        (isSingle
          ? first.lessonTitle
          : `اختبار شامل (${targetLessons.length} دروس)`),
      semesterLabel: first.semester === 'first' ? 'الفصل الأول' : 'الفصل الثاني',
      grade: normalizeGradeLabel(first.grade),
      subject: first.subject,
      lessons: targetLessons.map((l) => ({
        id: l.id,
        lessonTitle: l.lessonTitle,
        unitTitle: l.unitTitle,
        questionCount: l.questionCount,
      })),
      questions: combinedQuestions,
      isMultiLesson: !isSingle,
      sourceLessons: targetLessons,
    });
  };

  const startLessonQuiz = (lesson: QuizLesson) => {
    startLessonsQuiz([lesson]);
  };

  const startUnitExam = (unit: { unitOrder: number; unitTitle: string; lessons: QuizLesson[] }) => {
    startLessonsQuiz(
      unit.lessons,
      `اختبار الوحدة — ${unit.unitTitle}`,
      `unit_${semester}_${grade}_${subject}_${unit.unitOrder}`
    );
  };

  const startNafisChallenge = () => {
    if (nafisQuestionsForCurrent.length === 0) return;
    const lessonMetaMap = new Map<
      string,
      { id: string; lessonTitle: string; unitTitle: string; questionCount: number }
    >();
    for (const q of nafisQuestionsForCurrent) {
      const existing = lessonMetaMap.get(q.lessonId);
      if (existing) {
        existing.questionCount += 1;
      } else {
        lessonMetaMap.set(q.lessonId, {
          id: q.lessonId,
          lessonTitle: q.lessonTitle,
          unitTitle: q.unitTitle,
          questionCount: 1,
        });
      }
    }
    const involvedIds = new Set(lessonMetaMap.keys());
    setModalSession({
      id: `nafis_${semester}_${grade}_${subject}`,
      title: `تحدّي نافس والمركزي — ${subject}`,
      semesterLabel,
      grade,
      subject,
      lessons: Array.from(lessonMetaMap.values()),
      questions: nafisQuestionsForCurrent,
      isMultiLesson: lessonMetaMap.size > 1,
      sourceLessons: matchingLessons.filter((l) => involvedIds.has(l.id)),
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
            onClick={() => setSubTab('quiz')}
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
            onClick={() => setSubTab('speed')}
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

        {/* Shared Curriculum Filters */}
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
            <label className="block text-[11px] font-bold text-[#0A4237]">
              الصف الدراسي
            </label>
            <ElegantSelect
              ariaLabel="اختيار الصف"
              align="right"
              value={grade}
              isActiveFilter
              onChange={(val) => setGrade(val)}
              options={stageGrades.map((g) => ({
                value: g,
                label: g,
              }))}
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-[#92400E]">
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

        {/* Student Achievement Summary Strip */}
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
          <div className="space-y-4">
            {/* Quiz Mode Selector */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl px-3 py-2">
              <span className="text-[11px] font-bold text-[#5C5A54]">نمط الاختبار الافتراضي:</span>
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
                  <span>اختبار هادئ</span>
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
                      تتوفر أسئلة تحدّي نافس في {nafisOtherShortcut.subject} (
                      {nafisOtherShortcut.grade.replace('الصف ', '')})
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
                  لا توجد وحدات أو دروس مضافة لـ {subject} ({grade}) في {semesterLabel} حتى الآن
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
                {/* Multi-lesson selection launch bar */}
                <div className="bg-[#0F5C4D]/[0.06] border border-[#0F5C4D]/25 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-extrabold text-[#0A4237] select-none">
                      <input
                        type="checkbox"
                        checked={allMatchingSelected}
                        onChange={() => {
                          if (allMatchingSelected) {
                            setSelectedLessonIds([]);
                          } else {
                            setSelectedLessonIds(matchingLessons.map((l) => l.id));
                          }
                        }}
                        className="w-4 h-4 accent-[#0F5C4D] rounded"
                      />
                      <span>{allMatchingSelected ? 'إلغاء تحديد الكل' : 'اختيار جميع الدروس'}</span>
                    </label>
                    <span className="text-[11px] font-bold text-[#5C5A54] font-mono-num">
                      ({selectedLessonsList.length} من {matchingLessons.length} دروس ·{' '}
                      {selectedQuestionCount} سؤال)
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={selectedLessonsList.length === 0}
                    onClick={() => startLessonsQuiz(selectedLessonsList)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-45 text-white text-xs font-extrabold rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>
                      {selectedLessonsList.length === 1
                        ? 'ابدأ اختبار الدرس المختار'
                        : `ابدأ اختبار الدروس المختارة (${selectedQuestionCount} س)`}
                    </span>
                  </button>
                </div>

                {groupedUnits.map((unit) => {
                  const allUnitChecked = unit.lessons.every((l) =>
                    selectedLessonIds.includes(l.id)
                  );
                  return (
                    <div
                      key={`${unit.unitOrder}-${unit.unitTitle}`}
                      className="border border-[#E5E3DC] rounded-xl overflow-hidden bg-[#FAF9F6]"
                    >
                      <div className="px-3.5 py-2.5 bg-white border-b border-[#E5E3DC] flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 min-w-0 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={allUnitChecked}
                            onChange={() => toggleUnitSelected(unit.lessons)}
                            className="w-4 h-4 accent-[#0F5C4D] rounded shrink-0"
                          />
                          <Layers className="w-4 h-4 text-[#0F5C4D] shrink-0" />
                          <h3 className="text-xs sm:text-sm font-extrabold text-[#141413] truncate">
                            {unit.unitTitle}
                          </h3>
                        </label>

                        <div className="flex items-center gap-2 shrink-0">
                          {unit.lessons.length > 1 && (
                            <button
                              type="button"
                              onClick={() => startUnitExam(unit)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FAF9F6] border border-[#0F5C4D]/40 hover:bg-[#0F5C4D] hover:text-white text-[#0F5C4D] text-[11px] font-bold rounded-lg transition-colors whitespace-nowrap"
                            >
                              <ClipboardCheck className="w-3 h-3" />
                              <span>اختبار الوحدة</span>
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
                          const isChecked = selectedLessonIds.includes(lesson.id);
                          return (
                            <div
                              key={lesson.id}
                              className={`px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                                isChecked
                                  ? 'bg-[#0F5C4D]/[0.04] hover:bg-[#0F5C4D]/[0.07]'
                                  : 'bg-[#FAF9F6] hover:bg-white'
                              }`}
                            >
                              <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleLessonSelected(lesson.id)}
                                  className="w-4 h-4 mt-0.5 accent-[#0F5C4D] rounded shrink-0"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-xs sm:text-sm font-bold text-[#141413] truncate">
                                      <span className="text-[#0F5C4D] font-mono-num ml-1.5">
                                        {lesson.lessonOrder}.
                                      </span>
                                      {lesson.lessonTitle}
                                    </span>
                                    {record && (
                                      <span
                                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold font-mono-num ${
                                          record.bestPct >= 70
                                            ? 'bg-[#0F5C4D]/10 text-[#0F5C4D]'
                                            : 'bg-amber-100 text-amber-800'
                                        }`}
                                      >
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
                              </label>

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
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#0F5C4D]/40 hover:bg-[#0F5C4D] hover:text-white text-[#0F5C4D] text-[11px] font-bold rounded-lg transition-colors whitespace-nowrap shrink-0"
                                >
                                  <Play className="w-3 h-3 fill-current" />
                                  <span>ابدأ</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Distraction-Free Full-Screen Quiz & Report Modal */}
      {modalSession && (
        <QuizExamModal
          session={modalSession}
          initialMode={quizMode}
          storeName={storeName}
          isUsingDemo={isUsingDemo}
          notes={notes}
          currency={currency}
          nextLesson={nextLessonInUnit}
          onChangeMode={setQuizMode}
          onClose={() => setModalSession(null)}
          onProgressUpdated={(updated) => setProgressMap(updated)}
          onStartRetryWrong={(wrongQs, name) => {
            if (name) {
              const prefs = loadStudentReportPrefs();
              saveStudentReportPrefs({
                studentName: name,
                recipientPhone: prefs.recipientPhone || '',
              });
            }
            setModalSession({
              ...modalSession,
              id: `${modalSession.id}_retry_${Date.now()}`,
              title: `مراجعة الأخطاء — ${modalSession.title}`,
              questions: wrongQs,
              isRetryWrong: true,
            });
          }}
          onStartReviewLessons={(failedLessons, name) => {
            if (name) {
              const prefs = loadStudentReportPrefs();
              saveStudentReportPrefs({
                studentName: name,
                recipientPhone: prefs.recipientPhone || '',
              });
            }
            startLessonsQuiz(
              failedLessons,
              `مراجعة الدروس غير المجتازة (${failedLessons.length})`,
              `review_${Date.now()}`
            );
          }}
          onStartNextLesson={(lesson) => startLessonQuiz(lesson)}
          onOpenNotePreview={onOpenNotePreview}
          onBrowseSubjectNotes={onBrowseSubjectNotes}
        />
      )}
    </section>
  );
}
