import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Flame,
  Gauge,
  Layers,
  Link2,
  ListChecks,
  Lock,
  Pencil,
  Play,
  Shuffle,
  Target,
} from 'lucide-react';
import {
  DEFAULT_SUBJECTS,
  EDUCATION_STAGES,
  getStageForGrade,
  normalizeGradeLabel,
  type QuizLesson,
  type SpeedReadingLesson,
  type StageId,
  type StudyNote,
} from '../types';
import {
  loadAllQuizProgress,
  loadAllSpeedReadingProgress,
  loadStudyStreak,
  loadWrongQuestions,
  saveStudentReportPrefs,
  loadStudentReportPrefs,
  type QuizProgressRecord,
  type SpeedReadingProgressRecord,
  type StudyStreakRecord,
} from '../lib/studentProgress';
import { ElegantSelect } from './ElegantSelect';
import { isGradeThreeReadingLessonId, loadGradeThreeReadingBank } from '../lib/gradeThreeReadingBank';
import {
  QuizExamModal,
  type QuizModalSession,
  type TaggedQuizQuestion,
} from './QuizExamModal';
import { SpeedReadingPanel } from './SpeedReadingPanel';
import {
  QUICK_CHALLENGE_SIZE,
  countUniqueQuickChallengeQuestions,
  getQuickChallengeScopeKey,
  loadPreviousQuickChallengeKeys,
  savePreviousQuickChallengeKeys,
  selectQuickChallengeQuestions,
} from '../lib/quickChallenge';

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
  tiktokHandle?: string;
  whatsappNumber?: string;
  logoUrl?: string;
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
  tiktokHandle = '',
  whatsappNumber = '',
  logoUrl = '',
  initialQuizLessonId = '',
  initialReadingLessonId = '',
  onOpenNotePreview,
  onBrowseSubjectNotes,
  onBackToNotes,
}: ElectronicQuizSectionProps) {
  const isUsingDemo = !loading && lessons.length === 0;
  const existingCatalog = isUsingDemo ? DEMO_FALLBACK_LESSONS : lessons;

  const studentStages = useMemo(
    () => EDUCATION_STAGES.filter((s) => s.id !== 'staff'),
    []
  );

  const initialLesson = existingCatalog[0] || speedReadingLessons[0];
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

  const gradeThreeReadingScope =
    subTab === 'quiz' && semester === 'first' && grade === 'الصف الثالث الابتدائي' && subject === 'لغتي';
  const needsGradeThreeReadingBank = gradeThreeReadingScope || isGradeThreeReadingLessonId(initialQuizLessonId);
  const [gradeThreeReadingBank, setGradeThreeReadingBank] = useState<QuizLesson[] | null>(null);
  const [gradeThreeReadingError, setGradeThreeReadingError] = useState(false);
  const [gradeThreeReadingAttempt, setGradeThreeReadingAttempt] = useState(0);

  useEffect(() => {
    if (!needsGradeThreeReadingBank || gradeThreeReadingBank) return;
    const controller = new AbortController();
    setGradeThreeReadingError(false);
    void loadGradeThreeReadingBank(controller.signal)
      .then((bank) => { if (!controller.signal.aborted) setGradeThreeReadingBank(bank); })
      .catch(() => { if (!controller.signal.aborted) setGradeThreeReadingError(true); });
    return () => controller.abort();
  }, [needsGradeThreeReadingBank, gradeThreeReadingBank, gradeThreeReadingAttempt]);

  const activeCatalog = useMemo(() => {
    if (!needsGradeThreeReadingBank || !gradeThreeReadingBank) return existingCatalog;
    const existingIds = new Set(existingCatalog.map((lesson) => lesson.id));
    return [...existingCatalog, ...gradeThreeReadingBank.filter((lesson) => !existingIds.has(lesson.id))];
  }, [existingCatalog, gradeThreeReadingBank, needsGradeThreeReadingBank]);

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
  const [wrongBankTick, setWrongBankTick] = useState(0);
  const [studyStreak, setStudyStreak] = useState<StudyStreakRecord>(() => loadStudyStreak());
  const [copiedQuizId, setCopiedQuizId] = useState('');
  const deepLinkQuizHandledRef = useRef(false);

  const [modalSession, setModalSession] = useState<QuizModalSession | null>(null);
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [savedStudentName, setSavedStudentName] = useState<string>(
    () => loadStudentReportPrefs().studentName || ''
  );
  const [editingStudentName, setEditingStudentName] = useState(false);
  const [studentNameDraft, setStudentNameDraft] = useState('');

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

  const allStudentGrades = useMemo(
    () => studentStages.flatMap((s) => s.grades),
    [studentStages]
  );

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

  // Default to selecting all matching lessons and resetting selection mode on curriculum switch
  useEffect(() => {
    setSelectedLessonIds(matchingLessons.map((l) => l.id));
    setSelectionMode(false);
  }, [matchingLessons]);

  const selectedLessonsList = useMemo(() => {
    const idSet = new Set(selectedLessonIds);
    return matchingLessons.filter((l) => idSet.has(l.id));
  }, [matchingLessons, selectedLessonIds]);

  const selectedQuestionCount = useMemo(
    () => selectedLessonsList.reduce((sum, l) => sum + l.questionCount, 0),
    [selectedLessonsList]
  );

  const totalMatchingQuestions = useMemo(
    () => matchingLessons.reduce((sum, l) => sum + l.questionCount, 0),
    [matchingLessons]
  );

  const quickChallengeAvailableCount = useMemo(
    () => countUniqueQuickChallengeQuestions(activeCatalog, semester, grade, subject),
    [activeCatalog, grade, semester, subject]
  );

  const masteredInSubject = useMemo(
    () => matchingLessons.filter((l) => (progressMap[l.id]?.bestPct || 0) >= 70).length,
    [matchingLessons, progressMap]
  );

  const savedMistakesForSubject = useMemo(
    () =>
      loadWrongQuestions({
        semester,
        grade,
        subject,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [grade, semester, subject, wrongBankTick]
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

  const handleGradeChange = (nextGrade: string) => {
    const norm = normalizeGradeLabel(nextGrade);
    setGrade(norm);
    const matchedStage = getStageForGrade(norm)?.id;
    if (matchedStage && matchedStage !== 'staff') {
      setStage(matchedStage);
    }
  };

  const tagLessonQuestions = (lesson: QuizLesson): TaggedQuizQuestion[] =>
    lesson.questions.map((q) => ({
      ...q,
      lessonId: lesson.id,
      lessonTitle: lesson.lessonTitle,
      unitTitle: lesson.unitTitle,
    }));

  // Distribute questions evenly across all selected lessons (round-robin)
  const buildBalancedQuestions = (
    targetLessons: QuizLesson[],
    maxTotal = 60,
    shufflePerBucket = false
  ): TaggedQuizQuestion[] => {
    const shuffleArr = <T,>(arr: T[]): T[] => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    const buckets = targetLessons.map((l) =>
      shufflePerBucket ? shuffleArr(tagLessonQuestions(l)) : tagLessonQuestions(l)
    );
    const orderedBuckets = shufflePerBucket ? shuffleArr(buckets) : buckets;
    const maxLen = orderedBuckets.reduce((m, b) => Math.max(m, b.length), 0);
    const picked: TaggedQuizQuestion[] = [];
    for (let qIdx = 0; qIdx < maxLen && picked.length < maxTotal; qIdx++) {
      for (const bucket of orderedBuckets) {
        if (qIdx < bucket.length && picked.length < maxTotal) {
          picked.push(bucket[qIdx]);
        }
      }
    }
    return shufflePerBucket ? shuffleArr(picked) : picked;
  };

  const startQuickChallenge = () => {
    const scopeKey = getQuickChallengeScopeKey(semester, grade, subject);
    const prevPromptKeys = loadPreviousQuickChallengeKeys(scopeKey);
    const result = selectQuickChallengeQuestions({
      lessons: activeCatalog,
      semester,
      grade,
      subject,
      targetCount: QUICK_CHALLENGE_SIZE,
      previousPromptKeys: prevPromptKeys,
    });
    if (result.questions.length === 0) return;

    savePreviousQuickChallengeKeys(scopeKey, result.promptKeys);

    const lessonsInSample = new Map<
      string,
      { id: string; lessonTitle: string; unitTitle: string; questionCount: number }
    >();
    for (const q of result.questions) {
      const existing = lessonsInSample.get(q.lessonId);
      if (existing) {
        existing.questionCount += 1;
      } else {
        lessonsInSample.set(q.lessonId, {
          id: q.lessonId,
          lessonTitle: q.lessonTitle,
          unitTitle: q.unitTitle,
          questionCount: 1,
        });
      }
    }
    const sampleLessons = Array.from(lessonsInSample.values());

    setModalSession({
      id: `quick_${Date.now()}`,
      title: `تحدي تدريبي سريع (${result.questions.length})`,
      semesterLabel,
      grade: normalizeGradeLabel(grade),
      subject,
      lessons: sampleLessons,
      questions: result.questions,
      isMultiLesson: sampleLessons.length > 1,
      isRetryWrong: true,
      isQuickChallenge: true,
    });
  };

  const startMistakesBankQuiz = () => {
    if (savedMistakesForSubject.length === 0) return;
    const qs: TaggedQuizQuestion[] = savedMistakesForSubject.map((m) => ({
      prompt: m.prompt,
      options: m.options,
      correctIndex: m.correctIndex,
      ...(m.explanation ? { explanation: m.explanation } : {}),
      ...(m.skill ? { skill: m.skill } : {}),
      ...(m.difficulty ? { difficulty: m.difficulty } : {}),
      lessonId: m.lessonId,
      lessonTitle: m.lessonTitle,
      unitTitle: m.unitTitle,
    }));
    const uniqueLessonIds = new Map<
      string,
      { id: string; lessonTitle: string; unitTitle: string; questionCount: number }
    >();
    for (const q of qs) {
      const existing = uniqueLessonIds.get(q.lessonId);
      if (existing) {
        existing.questionCount += 1;
      } else {
        uniqueLessonIds.set(q.lessonId, {
          id: q.lessonId,
          lessonTitle: q.lessonTitle,
          unitTitle: q.unitTitle,
          questionCount: 1,
        });
      }
    }
    setModalSession({
      id: `mistakes_${Date.now()}`,
      title: `تحدي أخطائي (${qs.length} ${qs.length === 1 ? 'سؤال' : 'أسئلة'})`,
      semesterLabel,
      grade,
      subject,
      lessons: Array.from(uniqueLessonIds.values()),
      questions: qs,
      isMultiLesson: uniqueLessonIds.size > 1,
      isRetryWrong: true,
      sourceLessons: matchingLessons.filter((l) => uniqueLessonIds.has(l.id)),
    });
  };

  const startLessonsQuiz = (
    targetLessons: QuizLesson[],
    customTitle?: string,
    customId?: string
  ) => {
    if (targetLessons.length === 0) return;
    const isSingle = targetLessons.length === 1;
    const combinedQuestions = isSingle
      ? tagLessonQuestions(targetLessons[0]).slice(0, 60)
      : buildBalancedQuestions(targetLessons, 60);
    if (combinedQuestions.length === 0) return;
    const first = targetLessons[0];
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

  const masteryPct =
    matchingLessons.length > 0
      ? Math.round((masteredInSubject / matchingLessons.length) * 100)
      : 0;
  const ringCircumference = 2 * Math.PI * 22;
  const ringDashOffset = ringCircumference * (1 - masteryPct / 100);

  return (
    <section className="max-w-5xl mx-auto px-3 sm:px-6 pb-20 space-y-4">
      {/* 1. Modern Deep Emerald Learning Hub Hero */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-l from-[#07332A] via-[#0B4A3E] to-[#0F5C4D] text-white p-4 sm:p-6 shadow-md">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -left-16 w-48 h-48 rounded-full bg-[#C59B38]/15 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 -right-12 w-56 h-56 rounded-full bg-white/5 blur-2xl"
        />

        <div className="relative space-y-4">
          {/* Top Row: Brand Title + Back to Notes */}
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-[11px] font-bold text-[#F3DFA0]">
                {storeName} · التعلّم التفاعلي
              </div>
              <h2 className="text-lg sm:text-2xl font-extrabold tracking-tight leading-snug">
                {subTab === 'speed' ? 'القراءة السريعة والفهم' : 'بنك الأسئلة والتحديات'}
              </h2>
            </div>

            <button
              type="button"
              onClick={onBackToNotes}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold rounded-xl transition-colors whitespace-nowrap shrink-0 backdrop-blur-xs"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>المذكرات</span>
            </button>
          </div>

          {/* Middle Row: Student Greeting + Mastery Ring */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex-1 min-w-[200px] space-y-2">
              {editingStudentName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const next = studentNameDraft.trim();
                    const prefs = loadStudentReportPrefs();
                    saveStudentReportPrefs({
                      studentName: next,
                      recipientPhone: prefs.recipientPhone || '',
                    });
                    setSavedStudentName(next);
                    setEditingStudentName(false);
                  }}
                  className="flex items-center gap-1.5 max-w-sm"
                >
                  <input
                    type="text"
                    value={studentNameDraft}
                    onChange={(e) => setStudentNameDraft(e.target.value)}
                    placeholder="اكتب اسم الطالب"
                    className="flex-1 min-w-0 px-3 py-2 bg-white text-[#141413] rounded-xl text-xs sm:text-sm font-bold focus:outline-none"
                    autoFocus
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 bg-[#C59B38] hover:bg-[#b3892d] text-[#07332A] text-xs font-extrabold rounded-xl shrink-0"
                  >
                    حفظ
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingStudentName(false)}
                    className="px-2 py-2 text-xs text-white/80 hover:text-white shrink-0"
                  >
                    إلغاء
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm sm:text-base font-extrabold text-white">
                    {savedStudentName.trim()
                      ? `أهلاً ${savedStudentName.trim()}`
                      : 'جاهز لتحدي اليوم؟'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setStudentNameDraft(savedStudentName.trim());
                      setEditingStudentName(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-[#F3DFA0] transition-colors"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>{savedStudentName.trim() ? 'تغيير الاسم' : 'سجّل اسمك'}</span>
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:text-xs text-white/85 font-semibold">
                {subTab === 'quiz' && matchingLessons.length > 0 && (
                  <span className="font-mono-num">
                    أتقنت <strong className="text-white">{masteredInSubject}</strong> من{' '}
                    <strong className="text-white">{matchingLessons.length}</strong> درس
                  </span>
                )}
                {studyStreak.currentStreak > 0 && (
                  <span className="inline-flex items-center gap-1 text-[#FDE68A] font-extrabold">
                    <Flame className="w-3.5 h-3.5" />
                    <span>
                      سلسلة {studyStreak.currentStreak}{' '}
                      {studyStreak.currentStreak === 1
                        ? 'يوم'
                        : studyStreak.currentStreak === 2
                        ? 'يومان'
                        : 'أيام'}
                    </span>
                  </span>
                )}
                {studentSummary.avgPct !== null && (
                  <span className="inline-flex items-center gap-1 text-emerald-200 font-bold font-mono-num">
                    <Award className="w-3.5 h-3.5" />
                    متوسطك {studentSummary.avgPct}%
                  </span>
                )}
              </div>
            </div>

            {subTab === 'quiz' && matchingLessons.length > 0 && (
              <div className="flex items-center gap-2.5 bg-white/10 border border-white/15 rounded-2xl px-3.5 py-2 shrink-0">
                <svg className="w-12 h-12 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
                  <circle
                    cx="28"
                    cy="28"
                    r="22"
                    fill="none"
                    stroke="rgba(255,255,255,0.2)"
                    strokeWidth="5"
                  />
                  <circle
                    cx="28"
                    cy="28"
                    r="22"
                    fill="none"
                    stroke="#E8CE82"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringDashOffset}
                    className="transition-all duration-500"
                  />
                </svg>
                <div className="leading-tight">
                  <div className="text-lg font-extrabold font-mono-num text-white">
                    {masteryPct}%
                  </div>
                  <div className="text-[10px] font-bold text-[#F3DFA0]">إتقان المادة</div>
                </div>
              </div>
            )}
          </div>

          {/* Embedded Clean Mode Switcher */}
          <div className="grid grid-cols-2 gap-1.5 bg-black/20 p-1 rounded-2xl">
            <button
              type="button"
              onClick={() => setSubTab('quiz')}
              className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
                subTab === 'quiz'
                  ? 'bg-white text-[#0B4A3E] shadow-sm'
                  : 'text-white/80 hover:text-white hover:bg-white/10'
              }`}
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>الاختبارات والتحديات</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('speed')}
              className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
                subTab === 'speed'
                  ? 'bg-white text-[#0B4A3E] shadow-sm'
                  : 'text-white/80 hover:text-white hover:bg-white/10'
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
        </div>
      </div>

      {/* 2. Distinct Semester + 2-Color Curriculum Selector Card */}
      <div className="bg-white border border-[#E5E3DC] rounded-2xl p-3 sm:p-4 shadow-[0_1px_4px_rgba(20,20,19,0.03)] space-y-3">
        <div className="space-y-1.5">
          <label className="block text-[11px] font-extrabold text-[#4A4842]">
            الفصل الدراسي
          </label>
          <div
            role="tablist"
            aria-label="اختيار الفصل الدراسي"
            className="grid grid-cols-2 gap-1.5 bg-[#F4F2EC] p-1 rounded-xl border border-[#E5E3DC]"
          >
            {(['first', 'second'] as const).map((semId) => {
              const active = semester === semId;
              return (
                <button
                  key={semId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSemester(semId)}
                  className={`min-h-[40px] px-3 py-2 rounded-lg text-xs sm:text-sm font-extrabold transition-all ${
                    active
                      ? 'bg-[#0F5C4D] text-white shadow-xs'
                      : 'text-[#5C5A54] hover:text-[#141413] hover:bg-white/70'
                  }`}
                >
                  {semId === 'first' ? 'الفصل الأول' : 'الفصل الثاني'}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
          <div className="space-y-1">
            <label className="block text-[11px] font-extrabold text-[#0A4237]">
              الصف الدراسي
            </label>
            <ElegantSelect
              ariaLabel="اختيار الصف"
              align="right"
              value={grade}
              isActiveFilter
              onChange={handleGradeChange}
              buttonClassName="min-h-[46px] bg-[#0F5C4D]/[0.07] border-[#0F5C4D]/35 text-[#0A4237] font-extrabold rounded-xl"
              options={allStudentGrades.map((g) => ({
                value: g,
                label: g.replace(/^الصف\s+/, ''),
              }))}
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-extrabold text-[#92400E]">المادة</label>
            <ElegantSelect
              ariaLabel="اختيار المادة"
              align="left"
              value={subject}
              onChange={(val) => setSubject(val)}
              buttonClassName="min-h-[46px] bg-[#B45309]/[0.07] border-[#B45309]/35 text-[#92400E] font-extrabold rounded-xl"
              options={availableSubjects.map((subj) => ({
                value: subj,
                label: subj,
              }))}
            />
          </div>
        </div>
      </div>

      {/* 3. Main Content Area */}
      {subTab === 'speed' ? (
        <div className="bg-white border border-[#E5E3DC] rounded-2xl p-4 sm:p-5">
          <SpeedReadingPanel
            lessons={speedReadingLessons}
            loading={speedReadingLoading}
            isClosed={isSpeedReadingClosed}
            closedMessage={closedSpeedReadingMessage}
            storeName={storeName}
            tiktokHandle={tiktokHandle}
            whatsappNumber={whatsappNumber}
            logoUrl={logoUrl}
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
        </div>
      ) : (
        <div className="space-y-4">

          {isUsingDemo && !gradeThreeReadingScope && (
            <div className="text-xs text-[#5C5A54] bg-white border border-[#E5E3DC] rounded-xl px-3.5 py-2.5">
              يظهر حالياً درس تجريبي للمعاينة حتى ترفع أسئلة الوحدات والدروس من لوحة الإدارة.
            </div>
          )}

          {gradeThreeReadingScope && gradeThreeReadingError && (
            <div role="alert" className="rounded-xl border border-[#E5E3DC] bg-white p-4 text-sm">
              <p>تعذّر تحميل أسئلة القراءة.</p>
              <button type="button" className="mt-2 rounded-lg border px-3 py-2 font-bold"
                onClick={() => setGradeThreeReadingAttempt((n) => n + 1)}>إعادة المحاولة</button>
            </div>
          )}
          {loading || (gradeThreeReadingScope && !gradeThreeReadingBank && !gradeThreeReadingError) ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-2xl bg-white border border-[#E5E3DC] animate-pulse"
                />
              ))}
            </div>
          ) : groupedUnits.length === 0 ? (
            gradeThreeReadingScope && gradeThreeReadingError ? null : <div className="bg-white border border-[#E5E3DC] rounded-2xl p-8 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-[#FAF9F6] border border-[#E5E3DC] flex items-center justify-center mx-auto">
                <BookOpen className="w-7 h-7 text-[#8E8B82]" />
              </div>
              <div className="text-sm font-extrabold text-[#141413]">
                لا توجد دروس مضافة لـ {subject} ({grade}) في {semesterLabel} حتى الآن
              </div>

              {availableShortcuts.length > 0 && (
                <div className="pt-2 space-y-2">
                  <div className="text-xs text-[#5C5A54] font-semibold">
                    المواد الجاهزة المتاحة الآن:
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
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
                        className="min-h-[40px] px-3.5 py-2 bg-[#FAF9F6] border border-[#E5E3DC] hover:border-[#0F5C4D] hover:bg-[#0F5C4D]/[0.05] text-[#141413] text-xs font-extrabold rounded-xl transition-colors"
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
            <div className="space-y-5">
              {/* Hero Challenge Launch Cards */}
              {!selectionMode && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                  {/* Card 1: Full Subject Exam */}
                  <button
                    type="button"
                    onClick={() => startLessonsQuiz(matchingLessons)}
                    className="col-span-2 lg:col-span-1 text-right bg-gradient-to-l from-[#0B4A3E] to-[#0F5C4D] hover:brightness-105 text-white rounded-2xl p-4 shadow-sm transition-all flex items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="text-sm font-extrabold">اختبار شامل</div>
                      <div className="text-[11px] text-white/80 font-mono-num">
                        {matchingLessons.length}{' '}
                        {matchingLessons.length === 1 ? 'درس' : 'دروس'} ·{' '}
                        {Math.min(60, totalMatchingQuestions)} سؤال
                      </div>
                    </div>
                    <span className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                      <Play className="w-5 h-5 fill-current" />
                    </span>
                  </button>

                  {/* Card 2: Quick Training Challenge (5 unique questions, or available < 5) */}
                  {quickChallengeAvailableCount > 0 && (
                    <button
                      type="button"
                      onClick={startQuickChallenge}
                      className="text-right bg-white border border-[#0F5C4D]/25 hover:border-[#0F5C4D] hover:bg-[#0F5C4D]/[0.03] rounded-2xl p-3.5 sm:p-4 transition-all flex items-center justify-between gap-2.5"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs sm:text-sm font-extrabold text-[#141413]">
                          تحدي سريع
                        </div>
                        <div className="text-[11px] text-[#0F5C4D] font-bold">
                          {quickChallengeAvailableCount >= QUICK_CHALLENGE_SIZE
                            ? `${QUICK_CHALLENGE_SIZE} أسئلة متنوعة`
                            : quickChallengeAvailableCount === 1
                            ? 'سؤال واحد متاح'
                            : quickChallengeAvailableCount === 2
                            ? 'سؤالان متاحان'
                            : `${quickChallengeAvailableCount} أسئلة متاحة`}
                        </div>
                      </div>
                      <span className="w-9 h-9 rounded-xl bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center shrink-0">
                        <Shuffle className="w-4 h-4" />
                      </span>
                    </button>
                  )}

                  {/* Card 3: Personal Mistakes Bank */}
                  {savedMistakesForSubject.length > 0 && (
                    <button
                      type="button"
                      onClick={startMistakesBankQuiz}
                      className="text-right bg-amber-50 border border-amber-300 hover:bg-amber-100/80 rounded-2xl p-3.5 sm:p-4 transition-all flex items-center justify-between gap-2.5"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs sm:text-sm font-extrabold text-amber-950">
                          تحدي أخطائي
                        </div>
                        <div className="text-[11px] text-amber-800 font-bold font-mono-num">
                          {savedMistakesForSubject.length}{' '}
                          {savedMistakesForSubject.length === 1 ? 'سؤال للمراجعة' : 'أسئلة للمراجعة'}
                        </div>
                      </div>
                      <span className="w-9 h-9 rounded-xl bg-amber-200/70 text-amber-900 flex items-center justify-center shrink-0">
                        <Target className="w-4 h-4" />
                      </span>
                    </button>
                  )}

                  {/* Card 4: Custom Multi-Lesson Selection */}
                  {matchingLessons.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSelectionMode(true)}
                      className="text-right bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] hover:bg-[#FAF9F6] rounded-2xl p-3.5 sm:p-4 transition-all flex items-center justify-between gap-2.5"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs sm:text-sm font-extrabold text-[#141413]">
                          اختيار دروس
                        </div>
                        <div className="text-[11px] text-[#5C5A54] font-semibold">
                          حدّد ما تريد
                        </div>
                      </div>
                      <span className="w-9 h-9 rounded-xl bg-[#FAF9F6] border border-[#E5E3DC] text-[#5C5A54] flex items-center justify-center shrink-0">
                        <ListChecks className="w-4 h-4" />
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Selection Mode Top Hint Bar */}
              {selectionMode && (
                <div className="bg-[#0F5C4D]/[0.08] border border-[#0F5C4D]/25 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs sm:text-sm font-extrabold text-[#0A4237]">
                    اضغط على البطاقات التي تريد اختبارها ({selectedLessonsList.length} من{' '}
                    {matchingLessons.length})
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (allMatchingSelected) {
                          setSelectedLessonIds([]);
                        } else {
                          setSelectedLessonIds(matchingLessons.map((l) => l.id));
                        }
                      }}
                      className="px-3 py-1.5 bg-white border border-[#0F5C4D]/30 text-[#0A4237] text-xs font-bold rounded-xl"
                    >
                      {allMatchingSelected ? 'إلغاء الكل' : 'تحديد الكل'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectionMode(false)}
                      className="px-3 py-1.5 bg-white border border-[#E5E3DC] text-[#5C5A54] text-xs font-bold rounded-xl"
                    >
                      إغلاق
                    </button>
                  </div>
                </div>
              )}

              {/* Modern Units & 2-Column Lesson Card Grid */}
              {groupedUnits.map((unit) => {
                const allUnitChecked = unit.lessons.every((l) =>
                  selectedLessonIds.includes(l.id)
                );
                const displayUnitTitle =
                  groupedUnits.length === 1 ? `دروس ${subject}` : unit.unitTitle;
                return (
                  <div key={`${unit.unitOrder}-${unit.unitTitle}`} className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                      {selectionMode ? (
                        <button
                          type="button"
                          onClick={() => toggleUnitSelected(unit.lessons)}
                          className="inline-flex items-center gap-2 min-w-0 text-right"
                        >
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                              allUnitChecked
                                ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                                : 'bg-white border-[#D5D2C8]'
                            }`}
                          >
                            {allUnitChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </span>
                          <Layers className="w-4 h-4 text-[#0F5C4D] shrink-0" />
                          <h3 className="text-sm sm:text-base font-extrabold text-[#141413] truncate">
                            {displayUnitTitle}
                          </h3>
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center shrink-0">
                            <Layers className="w-4 h-4" />
                          </span>
                          <h3 className="text-sm sm:text-base font-extrabold text-[#141413] truncate">
                            {displayUnitTitle}
                          </h3>
                        </div>
                      )}

                      <div className="flex items-center gap-2 shrink-0">
                        {!selectionMode && unit.lessons.length > 1 && groupedUnits.length > 1 && (
                          <button
                            type="button"
                            onClick={() => startUnitExam(unit)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#0F5C4D]/30 hover:bg-[#0F5C4D] hover:text-white text-[#0F5C4D] text-xs font-extrabold rounded-xl transition-colors whitespace-nowrap"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            <span>اختبار الوحدة</span>
                          </button>
                        )}
                        <span className="text-[11px] font-bold text-[#5C5A54] font-mono-num">
                          {unit.lessons.length}{' '}
                          {unit.lessons.length === 1
                            ? 'درس'
                            : unit.lessons.length <= 10
                            ? 'دروس'
                            : 'درس'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                      {unit.lessons.map((lesson) => {
                        const record = progressMap[lesson.id];
                        const isMastered = Boolean(record && record.bestPct >= 70);
                        const isChecked = selectedLessonIds.includes(lesson.id);

                        if (selectionMode) {
                          return (
                            <button
                              key={lesson.id}
                              type="button"
                              aria-pressed={isChecked}
                              onClick={() => toggleLessonSelected(lesson.id)}
                              className={`text-right rounded-2xl border-2 p-4 transition-all flex items-center gap-3 ${
                                isChecked
                                  ? 'bg-[#0F5C4D]/[0.07] border-[#0F5C4D] shadow-xs'
                                  : 'bg-white border-[#E5E3DC] hover:border-[#0F5C4D]/50'
                              }`}
                            >
                              <span
                                className={`w-7 h-7 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                                  isChecked
                                    ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                                    : 'bg-white border-[#D5D2C8]'
                                }`}
                              >
                                {isChecked && <Check className="w-4 h-4 stroke-[3]" />}
                              </span>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="text-sm font-extrabold text-[#141413] leading-snug">
                                  {lesson.lessonTitle}
                                </div>
                                <div className="text-[11px] font-semibold text-[#5C5A54] font-mono-num">
                                  الدرس {lesson.lessonOrder} · {lesson.questionCount} سؤال
                                </div>
                              </div>
                            </button>
                          );
                        }

                        return (
                          <div
                            key={lesson.id}
                            className={`relative overflow-hidden rounded-2xl border bg-white transition-all hover:shadow-sm ${
                              isMastered
                                ? 'border-[#0F5C4D]/35 hover:border-[#0F5C4D]'
                                : 'border-[#E5E3DC] hover:border-[#0F5C4D]/55'
                            }`}
                          >
                            <div className="p-3.5 sm:p-4 flex items-center justify-between gap-2.5">
                              <button
                                type="button"
                                onClick={() => startLessonQuiz(lesson)}
                                className="flex items-center gap-3 min-w-0 flex-1 text-right"
                              >
                                <span
                                  className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 font-mono-num font-extrabold text-sm transition-colors ${
                                    isMastered
                                      ? 'bg-[#0F5C4D] text-white'
                                      : record
                                      ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                      : 'bg-[#FAF9F6] text-[#0F5C4D] border border-[#E5E3DC]'
                                  }`}
                                >
                                  {isMastered ? (
                                    <CheckCircle2 className="w-5 h-5" />
                                  ) : (
                                    String(lesson.lessonOrder).padStart(2, '0')
                                  )}
                                </span>

                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="text-xs sm:text-sm font-extrabold text-[#141413] leading-snug line-clamp-2">
                                    {lesson.lessonTitle}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-[#5C5A54] font-mono-num">
                                    <span>{lesson.questionCount} سؤال</span>
                                    {record && (
                                      <span
                                        className={
                                          isMastered
                                            ? 'text-[#0F5C4D] font-extrabold'
                                            : 'text-amber-700 font-extrabold'
                                        }
                                      >
                                        · أفضل {record.bestPct}%
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {!isUsingDemo && (
                                  <button
                                    type="button"
                                    onClick={() => handleCopyQuizLink(lesson.id)}
                                    title="نسخ رابط الدرس"
                                    aria-label="نسخ رابط الدرس"
                                    className={`w-9 h-9 rounded-xl border inline-flex items-center justify-center transition-colors ${
                                      copiedQuizId === lesson.id
                                        ? 'bg-[#0F5C4D]/10 border-[#0F5C4D]/35 text-[#0F5C4D]'
                                        : 'bg-[#FAF9F6] border-[#E5E3DC] text-[#5C5A54] hover:text-[#141413]'
                                    }`}
                                  >
                                    {copiedQuizId === lesson.id ? (
                                      <Check className="w-4 h-4" />
                                    ) : (
                                      <Link2 className="w-4 h-4" />
                                    )}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => startLessonQuiz(lesson)}
                                  aria-label={`ابدأ ${lesson.lessonTitle}`}
                                  className="w-10 h-10 rounded-xl bg-[#0F5C4D] hover:bg-[#0A4237] text-white inline-flex items-center justify-center transition-colors shadow-xs"
                                >
                                  <Play className="w-4 h-4 fill-current" />
                                </button>
                              </div>
                            </div>

                            {record && (
                              <div className="w-full h-1 bg-[#F2EFE9]">
                                <div
                                  className={`h-full transition-all duration-300 ${
                                    isMastered ? 'bg-[#0F5C4D]' : 'bg-amber-500'
                                  }`}
                                  style={{ width: `${Math.min(100, record.bestPct)}%` }}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Sticky Floating Action Bar in Multi-Select Mode */}
              {selectionMode && (
                <div className="fixed bottom-4 left-3 right-3 z-40 max-w-2xl mx-auto">
                  <div className="bg-[#0B4A3E] text-white rounded-2xl shadow-xl p-3 flex items-center justify-between gap-3 border border-[#C59B38]/40">
                    <div className="min-w-0 pr-1">
                      <div className="text-xs sm:text-sm font-extrabold">
                        {selectedLessonsList.length} درس محدد
                      </div>
                      <div className="text-[11px] text-white/75 font-mono-num">
                        {Math.min(60, selectedQuestionCount)} سؤال جاهز
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={selectedLessonsList.length === 0}
                      onClick={() => startLessonsQuiz(selectedLessonsList)}
                      className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 bg-[#C59B38] hover:bg-[#b58c2c] disabled:opacity-45 text-[#07332A] text-xs sm:text-sm font-extrabold rounded-xl transition-colors whitespace-nowrap"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>ابدأ الآن</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Distraction-Free Full-Screen Quiz & Report Modal */}
      {modalSession && (
        <QuizExamModal
          session={modalSession}
          initialMode={quizMode}
          storeName={storeName}
          tiktokHandle={tiktokHandle}
          whatsappNumber={whatsappNumber}
          logoUrl={logoUrl}
          isUsingDemo={isUsingDemo}
          notes={notes}
          currency={currency}
          nextLesson={modalSession.isQuickChallenge ? null : nextLessonInUnit}
          onChangeMode={setQuizMode}
          onRestartQuickChallenge={modalSession.isQuickChallenge ? startQuickChallenge : undefined}
          onClose={() => {
            setSavedStudentName(loadStudentReportPrefs().studentName || '');
            setWrongBankTick((t) => t + 1);
            setStudyStreak(loadStudyStreak());
            setModalSession(null);
          }}
          onProgressUpdated={(updated) => {
            setProgressMap(updated);
            setWrongBankTick((t) => t + 1);
            setStudyStreak(loadStudyStreak());
          }}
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
