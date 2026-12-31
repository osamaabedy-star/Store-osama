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
  canonicalSubject,
  DEFAULT_SUBJECTS,
  EDUCATION_STAGES,
  getStageForGrade,
  normalizeGradeLabel,
  type QuizLesson,
  type QuizQuestion,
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
  initialSubTab?: 'quiz' | 'speed';
  initialQuizLessonId?: string;
  initialReadingLessonId?: string;
  initialSemester?: 'first' | 'second';
  initialGrade?: string;
  initialSubject?: string;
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
  initialSubTab,
  initialQuizLessonId = '',
  initialReadingLessonId = '',
  initialSemester,
  initialGrade,
  initialSubject,
  onOpenNotePreview,
  onBrowseSubjectNotes,
  onBackToNotes,
}: ElectronicQuizSectionProps) {
  // Static question banks: the questions page reads the fixed files in /public/quiz
  // first, so it never depends on Firestore for questions.
  const [staticLessons, setStaticLessons] = useState<QuizLesson[]>([]);
  useEffect(() => {
    let cancelled = false;
    const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
    const stageForGrade = (grade: string): 'primary' | 'prep' | 'secondary' =>
      /ثانوي/.test(grade) ? 'secondary' : /متوسط/.test(grade) ? 'prep' : 'primary';
    (async () => {
      try {
        const manifestRes = await fetch(`${base}/quiz/index.json`, { cache: 'no-cache' });
        if (!manifestRes.ok) return;
        const manifest = (await manifestRes.json()) as { entries?: Array<Record<string, unknown>> };
        const entries = Array.isArray(manifest?.entries)
          ? manifest.entries.filter(
              (e) => e && typeof e.file === 'string' && e.visibleToStudents !== false && e.status !== 'مسودة'
            )
          : [];
        const banks = await Promise.all(
          entries.map(async (entry) => {
            try {
              const res = await fetch(`${base}${String(entry.file)}`, { cache: 'no-cache' });
              const bank = res.ok ? ((await res.json()) as Record<string, unknown>) : null;
              // Written (open-answer) questions live in a sibling file next to each
              // bank, e.g. /quiz/math-grade3-term1-v1-written.json, and are merged
              // into their lesson by id so the bank file itself stays plain MCQ.
              let written: Array<Record<string, unknown>> = [];
              try {
                const writtenUrl = `${base}${String(entry.file).replace(/\.json$/i, '-written.json')}`;
                const writtenRes = await fetch(writtenUrl, { cache: 'no-cache' });
                if (writtenRes.ok) {
                  const parsed = (await writtenRes.json()) as unknown;
                  if (Array.isArray(parsed)) written = parsed as Array<Record<string, unknown>>;
                }
              } catch {
                written = [];
              }
              return { bank, written };
            } catch {
              return { bank: null, written: [] as Array<Record<string, unknown>> };
            }
          })
        );
        const mapped: QuizLesson[] = [];
        banks.forEach(({ bank, written }, index) => {
          const entry = entries[index];
          const writtenBank = Array.isArray(written) ? written : [];
          const units = (bank?.units as Array<Record<string, unknown>>) || [];
          if (!Array.isArray(units)) return;
          const semester: 'first' | 'second' = /الثاني/.test(String(bank?.semester || entry.semester || '')) ? 'second' : 'first';
          const grade = String(bank?.grade || entry.grade || '');
          const subject = String(bank?.subject || entry.subject || '');
          const entryId = String(entry.id || index);
          units.forEach((unit, unitIdx) => {
            const unitOrder = Number(unit.unitOrder ?? unitIdx + 1);
            const lessonsList = (unit.lessons as Array<Record<string, unknown>>) || [];
            lessonsList.forEach((lesson, lessonIdx) => {
              const lessonOrder = Number(lesson.lessonOrder ?? lessonIdx + 1);
              const lessonId = `${entryId}::${unitOrder}-${lessonOrder}`;
              const mcqQuestions = ((lesson.questions as QuizQuestion[]) || []).filter(
                (q) =>
                  q &&
                  typeof q.prompt === 'string' &&
                  Array.isArray(q.options) &&
                  q.options.length >= 2
              );
              const writtenQuestions: QuizQuestion[] = writtenBank
                .filter((w) => w && String(w.lessonId || '') === lessonId)
                .map((w): QuizQuestion => {
                  const prompt = String(w.prompt || '').trim();
                  const opts = Array.isArray(w.options)
                    ? (w.options as unknown[]).map((o) => String(o ?? '').trim()).filter((o) => o.length > 0)
                    : [];
                  const ci = Number(w.correctIndex);
                  // The companion file may carry either open-answer questions or the
                  // same questions rewritten as multiple choice; honour whichever shape
                  // arrives so a converted file needs no code change.
                  if (opts.length >= 2 && Number.isInteger(ci) && ci >= 0 && ci < opts.length) {
                    return {
                      prompt,
                      options: opts,
                      correctIndex: ci,
                      type: 'mcq',
                      ...(w.explanation ? { explanation: String(w.explanation) } : {}),
                      ...(w.skill ? { skill: String(w.skill) } : {}),
                    };
                  }
                  return {
                    prompt,
                    options: [],
                    correctIndex: -1,
                    type: 'written',
                    modelAnswer: String(w.modelAnswer || '').trim(),
                    ...(w.hint ? { hint: String(w.hint) } : {}),
                  };
                })
                .filter((q) => q.prompt.length > 1 && (q.type === 'mcq' || (q.modelAnswer || '').length > 1));
              const questions = [...mcqQuestions, ...writtenQuestions];
              if (questions.length === 0) return;
              mapped.push({
                id: lessonId,
                semester,
                stage: stageForGrade(grade),
                grade,
                subject,
                unitOrder,
                unitTitle: String(unit.unitTitle || ''),
                lessonOrder,
                lessonTitle: String(lesson.lessonTitle || ''),
                questions,
                questionCount: questions.length,
                isPublished: true,
                ownerUid: 'static',
              });
            });
          });
        });
        if (!cancelled && mapped.length > 0) setStaticLessons(mapped);
      } catch {
        // static banks are optional; fall back to whatever was passed in
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const catalogSource = staticLessons.length > 0 ? staticLessons : lessons;
  const isUsingDemo = !loading && catalogSource.length === 0 && staticLessons.length === 0;
  // The same lesson can arrive from more than one source (a static bank, the dedicated
  // grade-three reading bank, or Firestore), so keep one card per lesson.
  const existingCatalog = useMemo(() => {
    const source = isUsingDemo ? DEMO_FALLBACK_LESSONS : catalogSource;
    const seen = new Set<string>();
    const unique: QuizLesson[] = [];
    source.forEach((lesson) => {
      const key = [
        normalizeGradeLabel(lesson.grade),
        lesson.subject,
        lesson.semester,
        lesson.unitOrder,
        lesson.lessonOrder,
        lesson.lessonTitle,
      ].join('|');
      if (seen.has(key)) return;
      seen.add(key);
      unique.push(lesson);
    });
    return unique;
  }, [isUsingDemo, catalogSource]);

  const studentStages = useMemo(
    () => EDUCATION_STAGES.filter((s) => s.id !== 'staff'),
    []
  );

  const initialLesson = existingCatalog[0] || speedReadingLessons[0];
  const [subTab, setSubTab] = useState<'quiz' | 'speed'>(
    initialSubTab === 'speed' || initialReadingLessonId ? 'speed' : 'quiz'
  );

  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);
  // The grade and subject the student was already browsing in the catalog, from the
  // props or from the shared link, outrank the first entry in the question banks.
  const urlSelection = useMemo(() => {
    if (typeof window === 'undefined') return { grade: '', subject: '', semester: '', mode: '' };
    const params = new URLSearchParams(window.location.search);
    const semesterParam = (params.get('semester') || '').trim();
    const modeParam = (params.get('mode') || '').trim();
    return {
      grade: (params.get('grade') || '').trim(),
      subject: (params.get('subject') || '').trim(),
      semester: semesterParam === 'second' ? 'second' : semesterParam === 'first' ? 'first' : '',
      mode: modeParam === 'exam' ? 'exam' : modeParam === 'practice' ? 'practice' : '',
    };
  }, []);
  const startingGrade = initialGrade
    ? normalizeGradeLabel(initialGrade)
    : urlSelection.grade
      ? normalizeGradeLabel(urlSelection.grade)
      : initialLesson
        ? normalizeGradeLabel(initialLesson.grade)
        : EDUCATION_STAGES[0].grades[4];
  const [semester, setSemester] = useState<'first' | 'second'>(
    initialSemester ||
      (urlSelection.semester === 'second' || urlSelection.semester === 'first'
        ? urlSelection.semester
        : undefined) ||
      initialLesson?.semester ||
      'first'
  );
  const [stage, setStage] = useState<StageId>(
    getStageForGrade(startingGrade)?.id || initialLesson?.stage || 'primary'
  );
  const [grade, setGrade] = useState<string>(startingGrade);
  const [subject, setSubject] = useState<string>(
    initialSubject || urlSelection.subject || initialLesson?.subject || DEFAULT_SUBJECTS[0]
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
    const merged = !needsGradeThreeReadingBank || !gradeThreeReadingBank
      ? existingCatalog
      : (() => {
          const existingIds = new Set(existingCatalog.map((lesson) => lesson.id));
          return [...existingCatalog, ...gradeThreeReadingBank.filter((lesson) => !existingIds.has(lesson.id))];
        })();
    // One card per lesson even when the same lesson arrives from two sources.
    const seen = new Set<string>();
    return merged.filter((lesson) => {
      const key = [
        normalizeGradeLabel(lesson.grade),
        lesson.subject,
        lesson.semester,
        lesson.unitOrder,
        lesson.lessonOrder,
        lesson.lessonTitle,
      ].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [existingCatalog, gradeThreeReadingBank, needsGradeThreeReadingBank]);

  const [didInitFromLive, setDidInitFromLive] = useState(false);
  useEffect(() => {
    if (didInitFromLive || catalogSource.length === 0) return;
    setDidInitFromLive(true);
    // Only fall back to the first bank when the student did not arrive with a
    // grade, subject or lesson of their own.
    if (
      initialQuizLessonId ||
      initialReadingLessonId ||
      initialGrade ||
      initialSubject ||
      initialSemester ||
      urlSelection.grade ||
      urlSelection.subject ||
      urlSelection.semester ||
      urlSelection.mode
    ) {
      return;
    }
    const first = catalogSource[0];
    setSemester(first.semester);
    setStage(first.stage);
    setGrade(normalizeGradeLabel(first.grade));
    setSubject(first.subject);
  }, [
    didInitFromLive,
    catalogSource,
    initialQuizLessonId,
    initialSubTab,
    initialReadingLessonId,
    initialGrade,
    initialSubject,
    initialSemester,
    urlSelection,
  ]);

  // If the selected subject came in spelled differently from the banks («رياضيات»
  // from a note or a shared link), settle it on the bank's spelling so the picker and
  // the lesson list agree.
  useEffect(() => {
    const key = canonicalSubject(subject);
    const bankSubject = activeCatalog
      .filter((l) => l.semester === semester && normalizeGradeLabel(l.grade) === grade)
      .map((l) => l.subject)
      .find((candidate) => candidate !== subject && canonicalSubject(candidate) === key);
    if (bankSubject) setSubject(bankSubject);
  }, [activeCatalog, grade, semester, subject]);

  const [quizMode, setQuizMode] = useState<'practice' | 'exam'>(
    urlSelection.mode === 'exam' ? 'exam' : 'practice'
  );
  const [shareLinkCopied, setShareLinkCopied] = useState(false);
  // The how-to video opens on a tap only; it never autoplays.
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
    // One entry per subject however it is spelled, labelled with the bank's spelling
    // when a bank has it, and never dropping the subject the student is looking at.
    const ordered = [...fromQuiz, ...fromSpeed, subject, ...DEFAULT_SUBJECTS];
    const byKey = new Map<string, string>();
    for (const item of ordered) {
      const key = canonicalSubject(item);
      if (!key || byKey.has(key)) continue;
      byKey.set(key, item);
    }
    return Array.from(byKey.values());
  }, [activeCatalog, grade, semester, speedReadingLessons, subject]);

  const subjectKey = canonicalSubject(subject);

  const otherSemesterLessonCount = useMemo(() => {
    const other = semester === 'first' ? 'second' : 'first';
    return activeCatalog.filter(
      (l) =>
        l.semester === other &&
        normalizeGradeLabel(l.grade) === grade &&
        canonicalSubject(l.subject) === subjectKey
    ).length;
  }, [activeCatalog, grade, semester, subjectKey]);

  const matchingLessons = useMemo(() => {
    return activeCatalog
      .filter(
        (l) =>
          l.semester === semester &&
          normalizeGradeLabel(l.grade) === grade &&
          canonicalSubject(l.subject) === subjectKey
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


  const lessonsWord = (n: number) => (n === 1 ? 'درس' : n === 2 ? 'درسان' : n >= 3 && n <= 10 ? 'دروس' : 'درساً');

  const masteredLessonIds = useMemo(
    () => new Set(matchingLessons.filter((l) => (progressMap[l.id]?.bestPct || 0) >= 70).map((l) => l.id)),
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

  // Comprehensive exam: a fixed number of random questions per lesson, fresh on every
  // attempt, so the whole-subject test is not just the first few questions of each lesson.
  const buildRandomPerLessonQuestions = (
    targetLessons: QuizLesson[],
    perLesson: number
  ): TaggedQuizQuestion[] => {
    const shuffleArr = <T,>(arr: T[]): T[] => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };
    const picked: TaggedQuizQuestion[] = [];
    for (const lesson of targetLessons) {
      picked.push(...shuffleArr(tagLessonQuestions(lesson)).slice(0, perLesson));
    }
    return shuffleArr(picked);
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
    customId?: string,
    options?: { perLesson?: number }
  ) => {
    if (targetLessons.length === 0) return;
    const isSingle = targetLessons.length === 1;
    const combinedQuestions = isSingle
      ? tagLessonQuestions(targetLessons[0]).slice(0, 60)
      : options?.perLesson
        ? buildRandomPerLessonQuestions(targetLessons, options.perLesson)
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

  // A link that reopens exactly this view: the grade, subject, semester and
  // practice/exam choice, plus the lesson when a single lesson's quiz is open.
  const buildShareUrl = () => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams();
    params.set('section', 'quiz');
    params.set('grade', grade);
    params.set('subject', subject);
    params.set('semester', semester);
    params.set('mode', quizMode);
    const openLesson =
      modalSession &&
      !modalSession.isQuickChallenge &&
      !modalSession.isRetryWrong &&
      modalSession.lessons.length === 1
        ? modalSession.lessons[0].id
        : '';
    if (openLesson) params.set('quiz', openLesson);
    return `${window.location.origin}${window.location.pathname}?${params.toString()}`;
  };

  const handleCopyShareLink = async () => {
    const url = buildShareUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const area = document.createElement('textarea');
      area.value = url;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
      } catch {
        // The button still shows the state; the link stays available in the page.
      }
      document.body.removeChild(area);
    }
    setShareLinkCopied(true);
    window.setTimeout(() => setShareLinkCopied(false), 2400);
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
    <section className="max-w-5xl mx-auto px-3 sm:px-6 pb-20 space-y-3">
      {/* 1. Header card: slim brand band + subject stats */}
      <div className="rounded-3xl overflow-hidden bg-white border border-[#E5E3DC] shadow-[0_2px_10px_rgba(20,20,19,0.05)]">
        <div className="relative bg-gradient-to-l from-[#07332A] via-[#0B4A3E] to-[#0F5C4D] text-white px-4 pt-3 pb-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -left-12 w-44 h-44 rounded-full bg-[#C59B38]/20 blur-2xl"
          />
          <div className="relative space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold tracking-wide text-[#E8CE82]">
                {storeName} · التعلّم التفاعلي
              </span>
              <button
                type="button"
                onClick={onBackToNotes}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white/90 transition-colors whitespace-nowrap"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>المذكرات</span>
              </button>
            </div>

            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[19px] sm:text-2xl font-extrabold leading-tight tracking-tight">
                  {subTab === 'speed' ? 'القراءة السريعة والفهم' : 'بنك الأسئلة والتحديات'}
                </h2>

                <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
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
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={studentNameDraft}
                        onChange={(e) => setStudentNameDraft(e.target.value)}
                        placeholder="اكتب اسم الطالب"
                        className="w-32 px-2 py-1 bg-white text-[#141413] rounded-md text-[11px] font-bold focus:outline-none"
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="px-2 py-1 bg-[#C59B38] hover:bg-[#b3892d] text-[#07332A] text-[11px] font-extrabold rounded-md"
                      >
                        حفظ
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingStudentName(false)}
                        className="px-1 py-1 text-[11px] text-white/70 hover:text-white"
                      >
                        إلغاء
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setStudentNameDraft(savedStudentName.trim());
                        setEditingStudentName(true);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-white/75 hover:text-white transition-colors"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>
                        {savedStudentName.trim()
                          ? `أهلاً ${savedStudentName.trim()}`
                          : 'سجّل اسمك ليُحفظ تقدمك'}
                      </span>
                    </button>
                  )}

                  {studyStreak.currentStreak > 0 && (
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-[#FDE68A]">
                      <Flame className="w-3 h-3" />
                      <span className="font-mono-num">{studyStreak.currentStreak}</span>
                      <span>يوم متتابع</span>
                    </span>
                  )}

                  {studentSummary.avgPct !== null && (
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-200 font-mono-num">
                      <Award className="w-3 h-3" />
                      متوسطك {studentSummary.avgPct}%
                    </span>
                  )}
                </div>
              </div>

              {subTab === 'quiz' && matchingLessons.length > 0 && (
                <div className="shrink-0 text-center">
                  <div className="relative w-12 h-12 mx-auto">
                    <svg className="w-12 h-12 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
                      <circle
                        cx="28"
                        cy="28"
                        r="24"
                        fill="none"
                        stroke="rgba(255,255,255,0.18)"
                        strokeWidth="4.5"
                      />
                      {masteryPct > 0 && (
                        <circle
                          cx="28"
                          cy="28"
                          r="24"
                          fill="none"
                          stroke="#E8CE82"
                          strokeWidth="4.5"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={ringDashOffset}
                          className="transition-all duration-500"
                        />
                      )}
                    </svg>
                    <span className="absolute inset-0 flex items-center justify-center text-[11px] font-extrabold font-mono-num">
                      {masteryPct}%
                    </span>
                  </div>
                  <div className="mt-1 text-[9px] font-bold text-[#E8CE82]">إتقان المادة</div>
                </div>
              )}
            </div>
          </div>
        </div>

      </div>

      {/* 2. Section tabs */}
      <div className="flex items-stretch gap-5 border-b border-[#E5E3DC] px-1">
        <button
          type="button"
          onClick={() => setSubTab('quiz')}
          className={`relative inline-flex items-center gap-1.5 pb-2 pt-1 text-[12px] font-extrabold transition-colors ${
            subTab === 'quiz' ? 'text-[#0F5C4D]' : 'text-[#8E8B82] hover:text-[#5C5A54]'
          }`}
        >
          <ClipboardCheck className="w-3.5 h-3.5" />
          <span>الاختبارات والتحديات</span>
          {subTab === 'quiz' && (
            <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-[#0F5C4D]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('speed')}
          className={`relative inline-flex items-center gap-1.5 pb-2 pt-1 text-[12px] font-extrabold transition-colors ${
            subTab === 'speed' ? 'text-[#0F5C4D]' : 'text-[#8E8B82] hover:text-[#5C5A54]'
          }`}
        >
          {isSpeedReadingClosed ? (
            <Lock className="w-3.5 h-3.5" />
          ) : (
            <Gauge className="w-3.5 h-3.5" />
          )}
          <span>القراءة السريعة</span>
          {subTab === 'speed' && (
            <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-[#0F5C4D]" />
          )}
        </button>
        <button
          type="button"
          onClick={handleCopyShareLink}
          aria-label="نسخ رابط هذا القسم"
          title="نسخ رابط هذا القسم"
          className={`ms-auto mb-1 inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-extrabold transition-colors ${
            shareLinkCopied
              ? 'border-[#0F5C4D] bg-[#0F5C4D] text-white'
              : 'border-[#E5E3DC] bg-white text-[#0F5C4D] hover:bg-[#F7F5EF]'
          }`}
        >
          {shareLinkCopied ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
          <span>{shareLinkCopied ? 'تم النسخ' : 'نسخ الرابط'}</span>
        </button>
      </div>

      {/* 3. Filters: semester on its own row, then grade and subject */}
      <div className="space-y-2">
        <div
          role="tablist"
          aria-label="اختيار الفصل الدراسي"
          className="flex items-center gap-1 p-1 bg-[#F2EFE9] border border-[#E5E3DC] rounded-xl"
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
                className={`flex-1 px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#0F5C4D] text-white shadow-xs'
                    : 'text-[#5C5A54] hover:text-[#141413]'
                }`}
              >
                {semId === 'first' ? 'الفصل الأول' : 'الفصل الثاني'}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
        <div className="flex-1 min-w-0">
          <ElegantSelect
            ariaLabel="اختيار الصف"
            align="right"
            value={grade}
            isActiveFilter
            onChange={handleGradeChange}
            buttonClassName="min-h-[34px] bg-[#0F5C4D]/[0.07] border-[#0F5C4D]/30 text-[#0A4237] font-extrabold rounded-xl"
            options={allStudentGrades.map((g) => ({
              value: g,
              label: g.replace(/^الصف\s+/, ''),
            }))}
          />
        </div>

        <div className="flex-1 min-w-0">
          <ElegantSelect
            ariaLabel="اختيار المادة"
            align="left"
            value={subject}
            onChange={(val) => setSubject(val)}
            buttonClassName="min-h-[34px] bg-[#B45309]/[0.07] border-[#B45309]/30 text-[#92400E] font-extrabold rounded-xl"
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
        <div className="space-y-3">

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
              {otherSemesterLessonCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSemester(semester === 'first' ? 'second' : 'first')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-extrabold rounded-xl transition-colors"
                >
                  <span>
                    {otherSemesterLessonCount} درساً لـ {subject} في {semester === 'first' ? 'الفصل الثاني' : 'الفصل الأول'} — افتحها
                  </span>
                </button>
              )}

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
            <div className="space-y-3">
              {/* Primary exam action + secondary challenge tiles */}
              {!selectionMode && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-1 text-[11px] font-bold text-[#5C5A54] font-mono-num">
                    <span>
                      {matchingLessons.length} {lessonsWord(matchingLessons.length)} ·{' '}
                      {totalMatchingQuestions} سؤال
                    </span>
                    <span>{masteredInSubject} درس مُتقن</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nextLesson = matchingLessons.find((l) => !masteredLessonIds.has(l.id)) ?? matchingLessons[0];
                      if (nextLesson) startLessonQuiz(nextLesson);
                    }}
                    className="w-full text-right bg-[#0F5C4D] hover:bg-[#0A4237] text-white rounded-xl px-2.5 py-2 shadow-[0_3px_10px_rgba(15,92,77,0.16)] transition-colors flex items-center justify-between gap-1.5"
                  >
                    <span className="min-w-0">
                      <span className="block text-[11.5px] font-extrabold">ابدأ الدرس</span>
                      <span className="mt-0.5 block text-[9.5px] text-white/75 truncate">
                        {(() => {
                          const nextLesson =
                            matchingLessons.find((l) => !masteredLessonIds.has(l.id)) ?? matchingLessons[0];
                          return nextLesson ? nextLesson.lessonTitle : 'اختر درساً من القائمة';
                        })()}
                      </span>
                    </span>
                    <span className="w-6 h-6 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                      <Play className="w-3 h-3 fill-current" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => startLessonsQuiz(matchingLessons, undefined, undefined, { perLesson: 5 })}
                    className="w-full text-right bg-gradient-to-l from-[#0B4A3E] to-[#0F5C4D] hover:brightness-110 text-white rounded-xl px-2.5 py-2 shadow-[0_3px_10px_rgba(15,92,77,0.16)] transition-all flex items-center justify-between gap-1.5"
                  >
                    <span className="min-w-0">
                      <span className="block text-[11.5px] font-extrabold">اختبار شامل</span>
                      <span className="mt-0.5 block text-[9.5px] text-white/75 font-mono-num">
                        كل الدروس · {lessonsWord(matchingLessons.length)} {matchingLessons.length}
                      </span>
                    </span>
                    <span className="w-6 h-6 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                      <Play className="w-3 h-3 fill-current" />
                    </span>
                  </button>
                  </div>

                  <div className="flex items-stretch gap-2 lg:max-w-lg">
                    {quickChallengeAvailableCount > 0 && (
                      <button
                        type="button"
                        onClick={startQuickChallenge}
                        className="flex-1 min-w-0 bg-white border border-[#E5E3DC] hover:border-[#0F5C4D]/50 hover:shadow-[0_2px_8px_rgba(20,20,19,0.06)] rounded-xl px-2 py-2 transition-all flex flex-col items-center gap-0.5"
                      >
                        <span className="w-7 h-7 rounded-lg bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center">
                          <Shuffle className="w-3.5 h-3.5" />
                        </span>
                        <span className="text-[10.5px] font-extrabold text-[#141413] whitespace-nowrap">
                          تحدي سريع
                        </span>
                        <span className="text-[9.5px] font-bold text-[#8E8B82] font-mono-num whitespace-nowrap">
                          {quickChallengeAvailableCount >= QUICK_CHALLENGE_SIZE
                            ? `${QUICK_CHALLENGE_SIZE} أسئلة`
                            : `${quickChallengeAvailableCount} أسئلة`}
                        </span>
                      </button>
                    )}

                    {savedMistakesForSubject.length > 0 && (
                      <button
                        type="button"
                        onClick={startMistakesBankQuiz}
                        className="flex-1 min-w-0 bg-amber-50 border border-amber-300 hover:bg-amber-100/70 rounded-2xl px-2 py-2.5 transition-all flex flex-col items-center gap-1"
                      >
                        <span className="w-8 h-8 rounded-xl bg-amber-200/70 text-amber-900 flex items-center justify-center">
                          <Target className="w-4 h-4" />
                        </span>
                        <span className="text-[11px] font-extrabold text-amber-950 whitespace-nowrap">
                          تحدي أخطائي
                        </span>
                        <span className="text-[10px] font-bold text-amber-800 font-mono-num whitespace-nowrap">
                          {savedMistakesForSubject.length} سؤال
                        </span>
                      </button>
                    )}

                    {matchingLessons.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setSelectionMode(true)}
                        className="flex-1 min-w-0 bg-white border border-[#E5E3DC] hover:border-[#0F5C4D]/50 hover:shadow-[0_2px_8px_rgba(20,20,19,0.06)] rounded-xl px-2 py-2 transition-all flex flex-col items-center gap-0.5"
                      >
                        <span className="w-8 h-8 rounded-xl bg-[#F2EFE9] text-[#5C5A54] flex items-center justify-center">
                          <ListChecks className="w-4 h-4" />
                        </span>
                        <span className="text-[11px] font-extrabold text-[#141413] whitespace-nowrap">
                          اختيار دروس
                        </span>
                        <span className="text-[10px] font-bold text-[#8E8B82] whitespace-nowrap">
                          حدّد الدروس
                        </span>
                      </button>
                    )}
                  </div>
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
                  <div key={`${unit.unitOrder}-${unit.unitTitle}`} className="space-y-2">
                    <div className="flex items-center justify-between gap-2 px-1">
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
                          <span className="w-6 h-6 rounded-lg bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center shrink-0">
                            <Layers className="w-3.5 h-3.5" />
                          </span>
                          <h3 className="text-[12.5px] sm:text-sm font-extrabold text-[#4A4842] truncate">
                            {displayUnitTitle}
                          </h3>
                        </div>
                      )}

                      <div className="flex items-center gap-2 shrink-0">
                        {!selectionMode && unit.lessons.length > 1 && groupedUnits.length > 1 && (
                          <button
                            type="button"
                            onClick={() => startUnitExam(unit)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#0F5C4D]/30 hover:bg-[#0F5C4D] hover:text-white text-[#0F5C4D] text-[11px] font-extrabold rounded-lg transition-colors whitespace-nowrap"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            <span>اختبار الوحدة</span>
                          </button>
                        )}
                        <span className="text-[10px] font-bold text-[#8E8B82] font-mono-num">
                          {unit.lessons.length}{' '}
                          {unit.lessons.length === 1
                            ? 'درس'
                            : unit.lessons.length <= 10
                            ? 'دروس'
                            : 'درس'}
                        </span>
                      </div>
                    </div>

                    <div
                      className={
                        selectionMode
                          ? 'grid grid-cols-2 sm:grid-cols-3 gap-2'
                          : 'grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-1.5 sm:gap-2'
                      }
                    >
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
                              className={`text-right rounded-2xl border-2 p-2.5 transition-all flex flex-col items-start gap-1.5 ${
                                isChecked
                                  ? 'bg-[#0F5C4D]/[0.07] border-[#0F5C4D] shadow-xs'
                                  : 'bg-white border-[#E5E3DC] hover:border-[#0F5C4D]/50'
                              }`}
                            >
                              <span
                                className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                                  isChecked
                                    ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                                    : 'bg-white border-[#D5D2C8]'
                                }`}
                              >
                                {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                              </span>
                              <div className="min-w-0 w-full space-y-0.5">
                                <div className="text-[12px] font-extrabold text-[#141413] leading-snug line-clamp-2">
                                  {lesson.lessonTitle}
                                </div>
                                <div className="text-[10px] font-semibold text-[#8E8B82] font-mono-num">
                                  الدرس {lesson.lessonOrder} · 
                                  {lesson.questionCount} سؤال
                                </div>
                              </div>
                            </button>
                          );
                        }

                        return (
                          <div
                            key={lesson.id}
                            className="relative bg-white border border-[#E5E3DC] rounded-xl overflow-hidden hover:border-[#0F5C4D]/45 hover:shadow-[0_4px_14px_rgba(20,20,19,0.07)] transition-all min-h-[96px] sm:min-h-[104px]"
                          >
                            <button
                              type="button"
                              onClick={() => startLessonQuiz(lesson)}
                              aria-label={`ابدأ ${lesson.lessonTitle}`}
                              className="w-full h-full text-right p-1.5 flex flex-col gap-1"
                            >
                              <span
                                className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 font-mono-num font-extrabold text-[9px] ${
                                  isMastered
                                    ? 'bg-[#0F5C4D] text-white'
                                    : record
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                    : 'bg-[#FAF9F6] text-[#5C5A54] border border-[#E5E3DC]'
                                }`}
                              >
                                {isMastered ? (
                                  <CheckCircle2 className="w-3 h-3" />
                                ) : (
                                  String(lesson.lessonOrder).padStart(2, '0')
                                )}
                              </span>

                              <span className="flex-1 flex items-center">
                                <span className="text-[10px] font-extrabold text-[#141413] leading-tight line-clamp-2">
                                  {lesson.lessonTitle}
                                </span>
                              </span>

                              <span className="mt-auto flex items-center justify-between gap-1">
                                <span className="text-[10px] font-bold text-[#8E8B82] font-mono-num">
                                  {lesson.questionCount} سؤال
                                  {record && (
                                    <span
                                      className={
                                        isMastered ? ' text-[#0F5C4D]' : ' text-amber-700'
                                      }
                                    >
                                      {' · '}
                                      {record.bestPct}%
                                    </span>
                                  )}
                                </span>
                                <span className="w-6 h-6 rounded-full bg-[#0F5C4D] text-white flex items-center justify-center shrink-0">
                                  <Play className="w-2.5 h-2.5 fill-current" />
                                </span>
                              </span>
                            </button>

                            {!isUsingDemo && (
                              <button
                                type="button"
                                onClick={() => handleCopyQuizLink(lesson.id)}
                                title="نسخ رابط الدرس"
                                aria-label="نسخ رابط الدرس"
                                className={`absolute top-1.5 left-1.5 z-10 w-5 h-5 rounded border inline-flex items-center justify-center transition-colors ${
                                  copiedQuizId === lesson.id
                                    ? 'bg-[#0F5C4D]/10 border-[#0F5C4D]/35 text-[#0F5C4D]'
                                    : 'bg-white/95 border-[#E5E3DC] text-[#8E8B82] hover:text-[#141413]'
                                }`}
                              >
                                {copiedQuizId === lesson.id ? (
                                  <Check className="w-2.5 h-2.5" />
                                ) : (
                                  <Link2 className="w-2.5 h-2.5" />
                                )}
                              </button>
                            )}

                            {record && (
                              <div className="absolute bottom-0 inset-x-0 h-[2px] bg-[#F2EFE9]">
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
          onCopyShareLink={handleCopyShareLink}
          shareLinkCopied={shareLinkCopied}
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
