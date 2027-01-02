import { quizShortLink } from '../lib/shortLinks';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  Link2,
  MessageCircle,
  RotateCcw,
  Target,
  Timer,
  User,
  Volume2,
  VolumeX,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { type QuizLesson, type QuizQuestion, type StudyNote } from '../types';
import {
  formatDurationArabic,
  loadQuizSoundEnabled,
  loadStudentReportPrefs,
  playQuizTone,
  recordStudyDay,
  saveQuizAttempt,
  saveQuizSoundEnabled,
  saveStudentReportPrefs,
  syncWrongQuestionsFromQuiz,
  type QuizProgressRecord,
} from '../lib/studentProgress';
import { MasteryCertificateCard } from './MasteryCertificateCard';
import { RelatedNoteCard } from './RelatedNoteCard';
import { MathText } from './MathText';
import { ShareReportBox } from './ShareReportBox';

export interface TaggedQuizQuestion extends QuizQuestion {
  lessonId: string;
  lessonTitle: string;
  unitTitle: string;
}

export interface QuizModalSession {
  id: string;
  title: string;
  semesterLabel: string;
  grade: string;
  subject: string;
  lessons: Array<{ id: string; lessonTitle: string; unitTitle: string; questionCount: number }>;
  questions: TaggedQuizQuestion[];
  isRetryWrong?: boolean;
  isQuickChallenge?: boolean;
  isMultiLesson?: boolean;
  sourceLessons?: QuizLesson[];
}

interface LessonBreakdownRow {
  lessonId: string;
  lessonTitle: string;
  unitTitle: string;
  correct: number;
  total: number;
  pct: number;
  passed: boolean;
}

interface QuizExamModalProps {
  session: QuizModalSession;
  initialMode: 'practice' | 'exam';
  storeName: string;
  tiktokHandle?: string;
  whatsappNumber?: string;
  logoUrl?: string;
  isUsingDemo: boolean;
  notes: StudyNote[];
  currency: string;
  nextLesson?: QuizLesson | null;
  onChangeMode: (mode: 'practice' | 'exam') => void;
  onClose: () => void;
  onProgressUpdated: (updated: Record<string, QuizProgressRecord>) => void;
  onStartRetryWrong: (questions: TaggedQuizQuestion[], studentName: string) => void;
  onStartReviewLessons: (lessons: QuizLesson[], studentName: string) => void;
  onStartNextLesson: (lesson: QuizLesson) => void;
  onRestartQuickChallenge?: () => void;
  onCopyShareLink?: () => void;
  shareLinkCopied?: boolean;
  onOpenNotePreview?: (note: StudyNote) => void;
  onBrowseSubjectNotes?: (grade: string, subject: string) => void;
}

const PASS_THRESHOLD_PCT = 70;
const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

export function QuizExamModal({
  session,
  initialMode,
  storeName,
  tiktokHandle,
  whatsappNumber,
  logoUrl,
  isUsingDemo,
  notes,
  currency,
  nextLesson,
  onChangeMode,
  onClose,
  onProgressUpdated,
  onStartRetryWrong,
  onStartReviewLessons,
  onStartNextLesson,
  onRestartQuickChallenge,
  onCopyShareLink,
  shareLinkCopied = false,
  onOpenNotePreview,
  onBrowseSubjectNotes,
}: QuizExamModalProps) {
  const initialPrefs = useMemo(() => loadStudentReportPrefs(), []);
  const hasSavedInitialName = Boolean((initialPrefs.studentName || '').trim());
  const [phase, setPhase] = useState<'name' | 'quiz' | 'report'>(
    hasSavedInitialName ? 'quiz' : 'name'
  );
  const [studentName, setStudentName] = useState(initialPrefs.studentName || '');
  const [nameError, setNameError] = useState('');
  const [quizMode, setQuizMode] = useState<'practice' | 'exam'>(initialMode);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [writtenAnswers, setWrittenAnswers] = useState<Record<number, string>>({});
  const [writtenRevealed, setWrittenRevealed] = useState<Record<number, boolean>>({});
  const [writtenGrades, setWrittenGrades] = useState<Record<number, 'right' | 'wrong'>>({});
  const [hintOpen, setHintOpen] = useState<Record<number, boolean>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [finalSeconds, setFinalSeconds] = useState(0);
  const [reportTab, setReportTab] = useState<'summary' | 'certificate' | 'review'>('summary');
  const [reviewFilter, setReviewFilter] = useState<'all' | 'wrong' | 'correct'>('all');
  const [copiedLink, setCopiedLink] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => loadQuizSoundEnabled());
  const [answerStreak, setAnswerStreak] = useState(0);
  const savedKeyRef = useRef('');

  // Reset cleanly whenever a new session is loaded inside the modal
  useEffect(() => {
    const savedName = studentName.trim() || (loadStudentReportPrefs().studentName || '').trim();
    if (savedName && !studentName.trim()) {
      setStudentName(savedName);
    }
    setPhase(savedName ? 'quiz' : 'name');
    setCurrentIdx(0);
    setAnswers({});
    setWrittenAnswers({});
    setWrittenRevealed({});
    setWrittenGrades({});
    setHintOpen({});
    setElapsedSeconds(0);
    setFinalSeconds(0);
    setReportTab('summary');
    setReviewFilter('all');
    setAnswerStreak(0);
    setNameError('');
    savedKeyRef.current = '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, session.questions]);

  // Lock page scroll while full-screen modal is open
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Safe Escape key handling — exit immediately anytime
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Elapsed timer during active quiz
  useEffect(() => {
    if (phase !== 'quiz') return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  const questions = session.questions;
  const currentQuestion = questions[currentIdx];
  const selectedAnswer = currentQuestion ? answers[currentIdx] : undefined;
  const answeredCount = useMemo(
    () =>
      questions.reduce((acc, q, idx) => {
        if (q.type === 'written') {
          return (writtenAnswers[idx] || '').trim().length > 0 ? acc + 1 : acc;
        }
        return answers[idx] !== undefined ? acc + 1 : acc;
      }, 0),
    [answers, questions, writtenAnswers]
  );

  const selectOption = (optIdx: number) => {
    if (!currentQuestion) return;
    if (optIdx < 0 || optIdx >= currentQuestion.options.length) return;
    if (quizMode === 'practice' && selectedAnswer !== undefined) return;
    setAnswers((prev) => ({ ...prev, [currentIdx]: optIdx }));
    if (quizMode === 'practice') {
      const isRight = optIdx === currentQuestion.correctIndex;
      playQuizTone(isRight ? 'correct' : 'wrong');
      setAnswerStreak((prev) => (isRight ? prev + 1 : 0));
    }
  };

  // Safe keyboard navigation during active quiz (digits 1–6, Enter, Arrows)
  useEffect(() => {
    if (phase !== 'quiz' || !currentQuestion) return;
    const onQuizKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if (e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        if (idx < currentQuestion.options.length) {
          e.preventDefault();
          selectOption(idx);
        }
        return;
      }

      if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        if (selectedAnswer === undefined) return;
        e.preventDefault();
        if (currentIdx < questions.length - 1) {
          setCurrentIdx((i) => i + 1);
        } else {
          setFinalSeconds(Math.max(1, elapsedSeconds));
          setPhase('report');
        }
        return;
      }

      // RTL navigation: ArrowLeft advances, ArrowRight goes back (exam mode only)
      if (e.key === 'ArrowLeft' && selectedAnswer !== undefined && currentIdx < questions.length - 1) {
        e.preventDefault();
        setCurrentIdx((i) => i + 1);
      } else if (e.key === 'ArrowRight' && quizMode === 'exam' && currentIdx > 0) {
        e.preventDefault();
        setCurrentIdx((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onQuizKey);
    return () => window.removeEventListener('keydown', onQuizKey);
  });

  const useTwoColOptions = Boolean(
    currentQuestion &&
      currentQuestion.options.length >= 2 &&
      currentQuestion.options.length <= 4 &&
      currentQuestion.options.every((opt) => opt.trim().length <= 32)
  );

  const summary = useMemo(() => {
    let correct = 0;
    const wrongQuestions: TaggedQuizQuestion[] = [];
    const weakSkillsMap = new Map<string, number>();
    const perLessonMap = new Map<
      string,
      { lessonId: string; lessonTitle: string; unitTitle: string; correct: number; total: number }
    >();

    for (const l of session.lessons) {
      perLessonMap.set(l.id, {
        lessonId: l.id,
        lessonTitle: l.lessonTitle,
        unitTitle: l.unitTitle,
        correct: 0,
        total: 0,
      });
    }

    let writtenTotal = 0;
    let writtenAnswered = 0;
    let writtenRight = 0;
    let writtenWrong = 0;

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (q.type === 'written') {
        writtenTotal += 1;
        if ((writtenAnswers[i] || '').trim().length > 0) writtenAnswered += 1;
        if (writtenGrades[i] === 'right') writtenRight += 1;
        if (writtenGrades[i] === 'wrong') writtenWrong += 1;
        continue;
      }
      const isRight = answers[i] === q.correctIndex;
      if (isRight) {
        correct += 1;
      } else {
        wrongQuestions.push(q);
        if (q.skill) {
          weakSkillsMap.set(q.skill, (weakSkillsMap.get(q.skill) || 0) + 1);
        }
      }

      const entry = perLessonMap.get(q.lessonId) || {
        lessonId: q.lessonId,
        lessonTitle: q.lessonTitle,
        unitTitle: q.unitTitle,
        correct: 0,
        total: 0,
      };
      entry.total += 1;
      if (isRight) entry.correct += 1;
      perLessonMap.set(q.lessonId, entry);
    }

    const total = questions.length - writtenTotal;
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
    const levelLabel = pct >= 85 ? 'ممتاز' : pct >= PASS_THRESHOLD_PCT ? 'جيد جداً' : 'يحتاج مراجعة';

    const lessonRows: LessonBreakdownRow[] = Array.from(perLessonMap.values())
      .filter((r) => r.total > 0)
      .map((r) => {
        const lPct = Math.round((r.correct / r.total) * 100);
        return {
          ...r,
          pct: lPct,
          passed: lPct >= PASS_THRESHOLD_PCT,
        };
      });

    const failedLessons = lessonRows.filter((r) => !r.passed);
    const weakSkills = Array.from(weakSkillsMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([skill, count]) => ({ skill, count }));

    return {
      correct,
      total,
      writtenTotal,
      writtenAnswered,
      writtenRight,
      writtenWrong,
      pct,
      levelLabel,
      wrongQuestions,
      weakSkills,
      lessonRows,
      failedLessons,
    };
  }, [answers, questions, session.lessons, writtenAnswers, writtenGrades]);

  // Save per-lesson progress, mistakes bank, and daily streak once when report is displayed
  useEffect(() => {
    if (phase !== 'report') return;
    const key = `${session.id}-${summary.pct}-${finalSeconds}`;
    if (savedKeyRef.current === key) return;
    savedKeyRef.current = key;

    // Always sync mistakes bank & daily streak (even in retry/quick challenge so mastered questions are cleared)
    syncWrongQuestionsFromQuiz({
      semester: session.semesterLabel.includes('ثاني') ? 'second' : 'first',
      grade: session.grade,
      subject: session.subject,
      results: questions
        .map((q, idx) => ({ q, idx }))
        .filter(({ q }) => q.type !== 'written')
        .map(({ q, idx }) => ({
        isCorrect: answers[idx] === q.correctIndex,
        lessonId: q.lessonId,
        lessonTitle: q.lessonTitle,
        unitTitle: q.unitTitle,
        prompt: q.prompt,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        skill: q.skill,
        difficulty: q.difficulty,
        })),
    });
    recordStudyDay();

    if (summary.pct >= PASS_THRESHOLD_PCT) {
      playQuizTone('finish');
    }

    if (session.isRetryWrong || session.isQuickChallenge) return;

    let latestMap: Record<string, QuizProgressRecord> | null = null;
    for (const row of summary.lessonRows) {
      if (row.lessonId && !row.lessonId.startsWith('nafis_')) {
        latestMap = saveQuizAttempt(row.lessonId, row.pct);
      }
    }
    if (latestMap) {
      onProgressUpdated(latestMap);
    }
  }, [answers, finalSeconds, onProgressUpdated, phase, questions, session.grade, session.id, session.isQuickChallenge, session.isRetryWrong, session.semesterLabel, session.subject, summary.lessonRows, summary.pct]);

  const handleStartAfterName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = studentName.trim();
    if (cleaned.length < 2) {
      setNameError('يرجى كتابة اسم الطالب قبل بدء الاختبار ليظهر في التقرير النهائي.');
      return;
    }
    setNameError('');
    const currentPrefs = loadStudentReportPrefs();
    saveStudentReportPrefs({
      studentName: cleaned,
      recipientPhone: currentPrefs.recipientPhone || '',
    });
    onChangeMode(quizMode);
    setElapsedSeconds(0);
    setPhase('quiz');
  };

  const handleFinishQuiz = () => {
    setFinalSeconds(Math.max(1, elapsedSeconds));
    setPhase('report');
  };

  const handleRestartSame = () => {
    if (session.isQuickChallenge && onRestartQuickChallenge) {
      onRestartQuickChallenge();
      return;
    }
    setAnswers({});
    setWrittenAnswers({});
    setWrittenRevealed({});
    setWrittenGrades({});
    setHintOpen({});
    setCurrentIdx(0);
    setElapsedSeconds(0);
    setFinalSeconds(0);
    setReportTab('summary');
    setAnswerStreak(0);
    savedKeyRef.current = '';
    setPhase('quiz');
  };

  const handleCopySingleLink = async () => {
    if (typeof window === 'undefined' || session.lessons.length !== 1) return;
    const lessonId = session.lessons[0].id;
    const shareUrl = quizShortLink(window.location.origin, lessonId);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Ignore clipboard failures
    }
  };

  const failedSourceLessons = useMemo(() => {
    if (!session.sourceLessons || summary.failedLessons.length === 0) return [];
    const failedIds = new Set(summary.failedLessons.map((r) => r.lessonId));
    return session.sourceLessons.filter((l) => failedIds.has(l.id));
  }, [session.sourceLessons, summary.failedLessons]);

  // Arabic-Indic digits keep the entry screen's numbers in step with its Arabic wording.
  const toArabicDigits = (value: number) =>
    String(value).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

  // The entry screen shows the grade as a number inside the seal.
  const gradeNumber = useMemo(() => {
    const digits: Array<[string, string]> = [
      ['الأول', '١'], ['الثاني', '٢'], ['الثالث', '٣'],
      ['الرابع', '٤'], ['الخامس', '٥'], ['السادس', '٦'],
    ];
    const hit = digits.find(([word]) => session.grade.includes(word));
    return hit ? hit[1] : '';
  }, [session.grade]);

  const singleLessonId = session.lessons.length === 1 ? session.lessons[0].id : '';
  const cleanedStudentName = studentName.trim();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={session.title}
      className="fixed inset-0 z-50 bg-[#F7F6F1] flex flex-col overflow-hidden"
    >
      {/* PHASE 1: One-screen exam entry — name, mode, start */}
      {phase === 'name' && (
        <div className="flex-1 overflow-y-auto">
          <div className="w-full max-w-md mx-auto px-4 pt-3 pb-5 flex flex-col min-h-full">
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <span className="inline-flex items-center px-3 py-1.5 rounded-full bg-white border border-[#E5E3DC] text-[11.5px] font-extrabold text-[#5C5A54]">
                خطوة واحدة وتبدأ
              </span>
              <div className="flex items-center gap-2">
                {onCopyShareLink && (
                  <button
                    type="button"
                    onClick={onCopyShareLink}
                    aria-label="نسخ رابط هذا الاختبار"
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#0F5C4D] text-[11px] font-extrabold transition-colors"
                  >
                    {shareLinkCopied ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                    <span>{shareLinkCopied ? 'تم النسخ' : 'رابط'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="إغلاق"
                  className="w-9 h-9 inline-flex items-center justify-center rounded-full bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#0F5C4D] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="bg-white border border-[#E5E3DC] rounded-3xl px-5 py-5 text-center mb-3.5">
              <div className="w-16 h-16 rounded-full mx-auto mb-3 flex items-center justify-center bg-gradient-to-bl from-[#0F5C4D] via-[#0B4A3E] to-[#07332A] shadow-[0_8px_20px_rgba(15,92,77,0.25)]">
                {gradeNumber ? (
                  <span className="text-[#F6DF9A] text-xl font-extrabold font-mono-num">{gradeNumber}</span>
                ) : (
                  <Award className="w-7 h-7 text-[#F6DF9A]" />
                )}
              </div>
              <h2 className="text-xl font-extrabold leading-snug text-[#141413]">
                {session.subject} — {session.title}
              </h2>
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
                <span className="text-[11px] font-extrabold text-[#0F5C4D] bg-[#F1F7F4] border border-[#D7E6DF] rounded-lg px-2.5 py-1 font-mono-num">
                  {toArabicDigits(questions.length)} سؤال
                </span>
                <span className="text-[11px] font-extrabold text-[#0F5C4D] bg-[#F1F7F4] border border-[#D7E6DF] rounded-lg px-2.5 py-1">
                  {session.grade}
                </span>
                <span className="text-[11px] font-extrabold text-[#0F5C4D] bg-[#F1F7F4] border border-[#D7E6DF] rounded-lg px-2.5 py-1">
                  {session.semesterLabel}
                </span>
                {session.lessons.length > 1 && (
                  <span className="text-[11px] font-extrabold text-[#0F5C4D] bg-[#F1F7F4] border border-[#D7E6DF] rounded-lg px-2.5 py-1 font-mono-num">
                    {toArabicDigits(session.lessons.length)} دروس مختارة
                  </span>
                )}
              </div>
            </div>

            <form onSubmit={handleStartAfterName} className="flex flex-col flex-1">
              <div className="bg-white border border-[#E5E3DC] rounded-3xl p-4 mb-3.5">
                <label
                  htmlFor="quiz-student-name-input"
                  className="block text-xs font-extrabold text-[#141413] mb-2"
                >
                  اسم الطالب
                </label>
                <input
                  id="quiz-student-name-input"
                  type="text"
                  autoFocus
                  maxLength={60}
                  value={studentName}
                  onChange={(e) => {
                    setStudentName(e.target.value);
                    if (nameError) setNameError('');
                  }}
                  placeholder="مثال: عبدالله محمد العتيبي"
                  className="w-full px-4 py-3.5 bg-[#FAF9F6] border-2 border-[#E5E3DC] focus:border-[#0F5C4D] focus:bg-white rounded-2xl text-base font-extrabold text-[#141413] text-center placeholder:font-bold placeholder:text-[#9B978D] focus:outline-none transition-colors"
                />
                <p className="mt-2 text-[11px] font-bold text-[#5C5A54] text-center">
                  يظهر في التقرير والشهادة
                </p>
                {nameError && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 text-center">{nameError}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 mb-3.5">
                <button
                  type="button"
                  onClick={() => setQuizMode('practice')}
                  aria-pressed={quizMode === 'practice'}
                  className={`rounded-3xl border-2 px-2 py-3.5 text-center transition-colors ${
                    quizMode === 'practice'
                      ? 'border-[#0F5C4D] bg-[#F1F7F4]'
                      : 'border-[#E5E3DC] bg-white hover:border-[#0F5C4D]/40'
                  }`}
                >
                  <span
                    className={`w-10 h-10 rounded-2xl mx-auto mb-2 flex items-center justify-center ${
                      quizMode === 'practice' ? 'bg-[#0F5C4D] text-white' : 'bg-[#F2EFE9] text-[#5C5A54]'
                    }`}
                  >
                    <Zap className="w-5 h-5" />
                  </span>
                  <span className={`block text-sm font-extrabold ${quizMode === 'practice' ? 'text-[#0F5C4D]' : 'text-[#141413]'}`}>
                    تدريب
                  </span>
                  <span className="block mt-1 text-[10.5px] font-bold text-[#5C5A54] leading-snug">
                    تصحيح بعد كل سؤال
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setQuizMode('exam')}
                  aria-pressed={quizMode === 'exam'}
                  className={`rounded-3xl border-2 px-2 py-3.5 text-center transition-colors ${
                    quizMode === 'exam'
                      ? 'border-[#0F5C4D] bg-[#F1F7F4]'
                      : 'border-[#E5E3DC] bg-white hover:border-[#0F5C4D]/40'
                  }`}
                >
                  <span
                    className={`w-10 h-10 rounded-2xl mx-auto mb-2 flex items-center justify-center ${
                      quizMode === 'exam' ? 'bg-[#0F5C4D] text-white' : 'bg-[#F2EFE9] text-[#5C5A54]'
                    }`}
                  >
                    <Timer className="w-5 h-5" />
                  </span>
                  <span className={`block text-sm font-extrabold ${quizMode === 'exam' ? 'text-[#0F5C4D]' : 'text-[#141413]'}`}>
                    اختبار
                  </span>
                  <span className="block mt-1 text-[10.5px] font-bold text-[#5C5A54] leading-snug">
                    النتيجة في النهاية
                  </span>
                </button>
              </div>

              <div className="bg-white border border-[#E5E3DC] rounded-3xl px-3 py-3 mb-3">
                <div className="text-[11px] font-extrabold text-[#5C5A54] text-center mb-2">بعد الاختبار</div>
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="flex flex-col items-center gap-1.5 text-center">
                    <Target className="w-4 h-4 text-[#0F5C4D]" />
                    <span className="text-[10.5px] font-extrabold text-[#141413] leading-snug">تقرير بالدرجة</span>
                  </div>
                  <div className="flex flex-col items-center gap-1.5 text-center">
                    <Award className="w-4 h-4 text-[#0F5C4D]" />
                    <span className="text-[10.5px] font-extrabold text-[#141413] leading-snug">شهادة</span>
                  </div>
                  <div className="flex flex-col items-center gap-1.5 text-center">
                    <MessageCircle className="w-4 h-4 text-[#0F5C4D]" />
                    <span className="text-[10.5px] font-extrabold text-[#141413] leading-snug">رابط لولي الأمر</span>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                className="mt-auto w-full min-h-[60px] inline-flex items-center justify-center px-5 rounded-3xl bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-base font-extrabold shadow-[0_10px_22px_rgba(15,92,77,0.24)] transition-colors"
              >
                ابدأ الآن
              </button>
            </form>
          </div>
        </div>
      )}

      {/* PHASE 2: Distraction-Free Editorial Question Sheet */}
      {phase === 'quiz' && currentQuestion && (
        <>
          <header className="bg-white/95 backdrop-blur-sm border-b border-[#E5E3DC] shrink-0">
            <div className="max-w-3xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={onClose}
                aria-label="خروج من الاختبار"
                title="خروج"
                className="w-10 h-10 inline-flex items-center justify-center bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] hover:bg-[#0F5C4D]/[0.05] text-[#141413] rounded-full transition-colors duration-150 shrink-0"
              >
                <X className="w-4 h-4 text-[#0F5C4D]" />
              </button>
              {onCopyShareLink && (
                <button
                  type="button"
                  onClick={onCopyShareLink}
                  aria-label="نسخ رابط هذا الاختبار"
                  title="نسخ رابط هذا الاختبار"
                  className={`inline-flex items-center gap-1.5 h-10 px-3 rounded-full border text-[11px] font-extrabold transition-colors shrink-0 ${
                    shareLinkCopied
                      ? 'border-[#0F5C4D] bg-[#0F5C4D] text-white'
                      : 'border-[#E5E3DC] bg-white text-[#0F5C4D] hover:bg-[#F7F5EF]'
                  }`}
                >
                  {shareLinkCopied ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                  <span>{shareLinkCopied ? 'تم النسخ' : 'رابط'}</span>
                </button>
              )}

              <div className="min-w-0 text-center flex flex-col items-center">
                <div className="text-xs sm:text-[13px] font-bold text-[#141413] truncate max-w-[175px] sm:max-w-md">
                  {currentQuestion.lessonTitle}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const next = !soundEnabled;
                    setSoundEnabled(next);
                    saveQuizSoundEnabled(next);
                  }}
                  title={soundEnabled ? 'كتم الصوت' : 'تشغيل الصوت'}
                  aria-label={soundEnabled ? 'كتم الصوت' : 'تشغيل الصوت'}
                  className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-transparent hover:border-[#E5E3DC] hover:bg-[#FAF9F6] text-[#5C5A54] hover:text-[#0F5C4D] transition-colors duration-150"
                >
                  {soundEnabled ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                </button>
                <div
                  className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-[#3C3A36] px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-full"
                  aria-label="الوقت المنقضي"
                >
                  <Clock className="w-3.5 h-3.5 text-[#0F5C4D]" />
                  <span>{formatDurationArabic(elapsedSeconds)}</span>
                </div>
              </div>
            </div>

            {/* Minimal linear progress strip (clickable in exam mode) */}
            <div className="max-w-3xl mx-auto px-3.5 sm:px-6 pb-2.5">
              {questions.length <= 20 ? (
                <div
                  className="flex items-center gap-1"
                  role="progressbar"
                  aria-valuenow={currentIdx + 1}
                  aria-valuemin={1}
                  aria-valuemax={questions.length}
                >
                  {questions.map((q, idx) => {
                    const ans = answers[idx];
                    const isCurrent = idx === currentIdx;
                    let segCls = 'bg-[#E9E6DE]';
                    if (isCurrent && ans === undefined) {
                      segCls = 'bg-[#B78628]';
                    } else if (ans !== undefined) {
                      if (quizMode === 'practice') {
                        segCls = ans === q.correctIndex ? 'bg-[#0F5C4D]' : 'bg-rose-500';
                      } else {
                        segCls = 'bg-[#0F5C4D]';
                      }
                    }
                    const canJump = quizMode === 'exam' && idx !== currentIdx;
                    if (canJump) {
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setCurrentIdx(idx)}
                          aria-label={`الانتقال إلى السؤال ${idx + 1}`}
                          className={`h-2 flex-1 rounded-full transition-all duration-150 hover:opacity-80 cursor-pointer ${segCls} ${
                            isCurrent ? 'ring-2 ring-[#07332A]/25 ring-offset-1 ring-offset-white' : ''
                          }`}
                        />
                      );
                    }
                    return (
                      <span
                        key={idx}
                        className={`h-2 flex-1 rounded-full transition-all duration-150 ${segCls} ${
                          isCurrent ? 'ring-2 ring-[#B78628]/35 ring-offset-1 ring-offset-white' : ''
                        }`}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="w-full h-2 bg-[#E9E6DE] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0F5C4D] rounded-full transition-all duration-200"
                    style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
                  />
                </div>
              )}
            </div>
          </header>

          <main className="flex-1 overflow-y-auto px-3.5 sm:px-6 py-5 sm:py-10">
            <div className="max-w-[740px] mx-auto">
              {/* Single-elevation editorial exam sheet card */}
              <article className="relative overflow-hidden bg-white border border-[#E5E3DC] border-t-[3px] border-t-[#0F5C4D] rounded-2xl sm:rounded-[22px] shadow-[0_10px_34px_rgba(7,51,42,0.06)] p-5 sm:p-9 space-y-6 sm:space-y-7">
                {/* Quiet unboxed metadata header row */}
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pb-4 border-b border-[#ECE9E2]">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                    <span className="font-extrabold text-[#0F5C4D] tabular-nums tracking-wide">
                      السؤال {String(currentIdx + 1).padStart(2, '0')}
                      <span className="font-medium text-[#86837C]">
                        {' '}
                        / {String(questions.length).padStart(2, '0')}
                      </span>
                    </span>

                    {currentQuestion.skill && (
                      <>
                        <span className="text-[#D2CEC4]" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-semibold text-[#4E4C47]">
                          {currentQuestion.skill}
                        </span>
                      </>
                    )}

                    {quizMode === 'practice' && answerStreak >= 2 && (
                      <>
                        <span className="text-[#D2CEC4]" aria-hidden="true">
                          ·
                        </span>
                        <span className="inline-flex items-center gap-1 font-bold text-amber-700 tabular-nums">
                          <Flame className="w-3.5 h-3.5 text-amber-600" />
                          <span>{answerStreak} متتالية</span>
                        </span>
                      </>
                    )}
                  </div>

                </div>

                {/* Question Prompt — inside its own card */}
                <div className="rounded-2xl border border-[#E5E3DC] bg-white px-4 py-4 sm:px-5 sm:py-5 shadow-[0_1px_2px_rgba(20,20,19,0.04)]">
                  <h2 className="text-[19px] sm:text-[24px] font-extrabold text-[#141413] leading-[1.85] tracking-[-0.01em] [text-wrap:balance]">
                    <MathText text={currentQuestion.prompt} />
                  </h2>
                </div>

                {currentQuestion.type === 'written' ? (
                  <div className="space-y-3">
                    {currentQuestion.hint && (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() =>
                            setHintOpen((p) => ({ ...p, [currentIdx]: !p[currentIdx] }))
                          }
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#0F5C4D] text-xs font-bold rounded-xl transition-colors"
                        >
                          <span>{hintOpen[currentIdx] ? 'إخفاء التلميح' : 'تلميح يساعدك'}</span>
                        </button>
                        {hintOpen[currentIdx] && (
                          <p className="text-xs sm:text-sm text-[#4E4C47] leading-relaxed bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-3">
                            <MathText text={currentQuestion.hint} />
                          </p>
                        )}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label
                        htmlFor={`written-${currentIdx}`}
                        className="block text-xs font-extrabold text-[#5C5A54]"
                      >
                        اكتب إجابتك هنا
                      </label>
                      <textarea
                        id={`written-${currentIdx}`}
                        value={writtenAnswers[currentIdx] || ''}
                        onChange={(e) =>
                          setWrittenAnswers((p) => ({ ...p, [currentIdx]: e.target.value }))
                        }
                        rows={4}
                        placeholder="اكتب خطوات الحل أو الإجابة بالتفصيل..."
                        className="w-full rounded-xl border border-[#E5E3DC] bg-white p-3 text-sm leading-relaxed text-[#141413] outline-none focus:border-[#0F5C4D] focus:ring-2 focus:ring-[#0F5C4D]/15"
                      />
                    </div>

                    {!writtenRevealed[currentIdx] ? (
                      <button
                        type="button"
                        disabled={(writtenAnswers[currentIdx] || '').trim().length === 0}
                        onClick={() => setWrittenRevealed((p) => ({ ...p, [currentIdx]: true }))}
                        className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-40 text-white text-xs sm:text-sm font-bold rounded-xl transition-colors"
                      >
                        <span>أظهر الإجابة النموذجية</span>
                      </button>
                    ) : (
                      <div className="rounded-xl bg-[#FAF9F6] border border-[#E5E3DC] p-3.5 space-y-2.5">
                        <p className="text-xs font-extrabold text-[#0F5C4D]">الإجابة النموذجية</p>
                        <p className="text-sm text-[#141413] leading-[1.8]">
                          <MathText text={currentQuestion.modelAnswer || ''} />
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <span className="text-xs font-bold text-[#5C5A54]">قيّم إجابتك:</span>
                          <button
                            type="button"
                            onClick={() => setWrittenGrades((p) => ({ ...p, [currentIdx]: 'right' }))}
                            className={`min-h-[40px] px-3.5 py-2 text-xs font-bold rounded-xl border transition-colors ${
                              writtenGrades[currentIdx] === 'right'
                                ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                                : 'bg-white text-[#0F5C4D] border-[#0F5C4D]/40 hover:border-[#0F5C4D]'
                            }`}
                          >
                            أصبت
                          </button>
                          <button
                            type="button"
                            onClick={() => setWrittenGrades((p) => ({ ...p, [currentIdx]: 'wrong' }))}
                            className={`min-h-[40px] px-3.5 py-2 text-xs font-bold rounded-xl border transition-colors ${
                              writtenGrades[currentIdx] === 'wrong'
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-white text-rose-700 border-rose-300 hover:border-rose-500'
                            }`}
                          >
                            أخطأت
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                {/* Smart Responsive Answer Options */}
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
                    const showInstant = quizMode === 'practice' && selectedAnswer !== undefined;
                    const isCorrectOpt = idx === currentQuestion.correctIndex;

                    let cardCls =
                      'bg-white border-[#EAE7DF] shadow-[0_1px_2px_rgba(20,20,19,0.04)] hover:border-[#0F5C4D]/60 hover:bg-white text-[#141413]';
                    let tileCls =
                      'bg-white border border-[#DDD9CE] text-[#4C4A45]';
                    let stateText: string | null = null;

                    if (showInstant) {
                      if (isCorrectOpt) {
                        cardCls =
                          'bg-emerald-50/85 border-emerald-600 ring-1 ring-emerald-600/20 text-emerald-950';
                        tileCls = 'bg-emerald-600 border border-emerald-600 text-white';
                        stateText = 'صحيحة';
                      } else if (isChosen) {
                        cardCls =
                          'bg-rose-50/85 border-rose-500 ring-1 ring-rose-500/20 text-rose-950';
                        tileCls = 'bg-rose-600 border border-rose-600 text-white';
                        stateText = 'اختيارك';
                      } else {
                        cardCls =
                          'bg-[#FAF9F6]/50 border-[#ECE9E2] text-[#83807A] opacity-70';
                        tileCls = 'bg-white border border-[#E5E3DC] text-[#9A968E]';
                      }
                    } else if (isChosen) {
                      cardCls =
                        'bg-[#0F5C4D]/[0.06] border-[#0F5C4D] ring-1 ring-[#0F5C4D]/25 text-[#07332A]';
                      tileCls = 'bg-[#0F5C4D] border border-[#0F5C4D] text-white';
                    }

                    return (
                      <button
                        key={idx}
                        type="button"
                        role="radio"
                        aria-checked={isChosen}
                        disabled={showInstant}
                        onClick={() => selectOption(idx)}
                        className={`w-full min-h-[64px] text-right px-4 py-3.5 rounded-2xl border text-[15px] sm:text-base font-semibold transition-all duration-150 flex items-center justify-between gap-3 ${
                          showInstant ? 'cursor-default' : 'cursor-pointer hover:-translate-y-px hover:shadow-[0_6px_18px_rgba(7,51,42,0.08)]'
                        } ${cardCls}`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-9 h-9 rounded-full text-[13px] font-extrabold flex items-center justify-center shrink-0 transition-colors duration-150 ${tileCls}`}
                          >
                            {OPTION_LETTERS[idx] || idx + 1}
                          </span>
                          <span className="leading-[1.55] break-words"><MathText text={opt} /></span>
                        </div>

                        {showInstant && isCorrectOpt ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 shrink-0">
                            <CheckCircle2 className="w-4 h-4" />
                            <span className={useTwoColOptions ? 'sr-only sm:not-sr-only' : ''}>
                              {stateText}
                            </span>
                          </span>
                        ) : showInstant && isChosen && !isCorrectOpt ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 shrink-0">
                            <XCircle className="w-4 h-4" />
                            <span className={useTwoColOptions ? 'sr-only sm:not-sr-only' : ''}>
                              {stateText}
                            </span>
                          </span>
                        ) : !showInstant && isChosen ? (
                          <Check className="w-4 h-4 text-[#0F5C4D] shrink-0" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {/* Practice Mode Instant Feedback & Explanation (dual-coded, calm surface) */}
                {quizMode === 'practice' && selectedAnswer !== undefined && (
                  <div
                    role="status"
                    className={`rounded-xl border px-4 py-4 sm:px-5 space-y-2 text-[13px] sm:text-sm leading-[1.75] ${
                      selectedAnswer === currentQuestion.correctIndex
                        ? 'bg-emerald-50/60 border-emerald-200/90 text-emerald-950'
                        : 'bg-rose-50/60 border-rose-200/90 text-rose-950'
                    }`}
                  >
                    <div className="flex items-start gap-2 font-bold">
                      {selectedAnswer === currentQuestion.correctIndex ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-1" />
                          <span>إجابة صحيحة — أحسنت!</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-rose-700 shrink-0 mt-1" />
                          <span>
                            إجابة غير صحيحة. الإجابة الصحيحة:{' '}
                            <strong className="text-[#141413]">
                              {currentQuestion.options[currentQuestion.correctIndex]}
                            </strong>
                          </span>
                        </>
                      )}
                    </div>
                    {currentQuestion.explanation && (
                      <p className="text-[#2C2B28] pr-6 pt-1 border-t border-black/[0.06]">
                        <span className="font-bold text-[#0F5C4D]">الشرح: </span>
                        <MathText text={currentQuestion.explanation} />
                      </p>
                    )}
                  </div>
                )}

                  </>
                )}

                {/* Subtle desktop keyboard shortcut hint */}
                <p className="hidden sm:block text-[11px] text-[#9A968E] pt-1 text-center">
                  اختصار لوحة المفاتيح: الأرقام 1–{currentQuestion.options.length} للاختيار · Enter
                  للمتابعة
                </p>
              </article>
            </div>
          </main>

          <footer className="bg-white/95 backdrop-blur-sm border-t border-[#E5E3DC] shrink-0">
            <div className="max-w-[740px] mx-auto px-3.5 sm:px-6 py-3 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                {currentIdx > 0 && quizMode === 'exam' ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => i - 1)}
                    className="min-h-[46px] inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs sm:text-sm font-bold rounded-xl transition-colors duration-150"
                  >
                    <ArrowRight className="w-4 h-4" />
                    <span>السابق</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[46px] inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#5C5A54] hover:text-[#141413] text-xs sm:text-sm font-bold rounded-xl transition-colors duration-150"
                  >
                    <X className="w-4 h-4" />
                    <span>العودة للدروس</span>
                  </button>
                )}
              </div>

              {quizMode === 'exam' && (
                <span className="hidden sm:inline text-xs font-medium text-[#6B6861] tabular-nums">
                  أجبت على {answeredCount} من {questions.length}
                </span>
              )}

              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  disabled={
                    currentQuestion.type === 'written'
                      ? (writtenAnswers[currentIdx] || '').trim().length === 0
                      : selectedAnswer === undefined
                  }
                  onClick={() => setCurrentIdx((i) => i + 1)}
                  className="min-h-[46px] inline-flex items-center gap-2 px-6 sm:px-7 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-40 text-white text-xs sm:text-sm font-bold rounded-xl shadow-xs transition-colors duration-150"
                >
                  <span>السؤال التالي</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={
                    currentQuestion.type === 'written'
                      ? (writtenAnswers[currentIdx] || '').trim().length === 0
                      : selectedAnswer === undefined
                  }
                  onClick={handleFinishQuiz}
                  className="min-h-[46px] inline-flex items-center gap-2 px-6 sm:px-7 py-2.5 bg-[#07332A] hover:bg-[#0F5C4D] disabled:opacity-40 text-white text-xs sm:text-sm font-bold rounded-xl shadow-xs transition-colors duration-150"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#F6DF9A]" />
                  <span>إنهاء وعرض التقرير</span>
                </button>
              )}
            </div>
          </footer>
        </>
      )}

      {/* PHASE 3: Detailed Full-Screen Report */}
      {phase === 'report' && (
        <>
          <header className="bg-white/95 backdrop-blur-sm border-b border-[#E5E3DC] shrink-0">
            <div className="max-w-3xl mx-auto px-4 sm:px-6 h-15 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center shrink-0">
                  <Award className="w-4 h-4" />
                </div>
                <span className="text-sm font-extrabold text-[#141413] truncate">
                  {session.isQuickChallenge
                    ? 'نتيجة التحدي التدريبي'
                    : 'التقرير النهائي للاختبار'}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413] text-xs font-extrabold rounded-xl transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5 text-[#0F5C4D]" />
                <span>العودة للفهرس</span>
              </button>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto px-3 sm:px-6 py-5 sm:py-7">
            <div className="max-w-3xl mx-auto space-y-4 pb-8">
              {/* Cohesive Emerald Score Hero Card with 1-Tap Actions */}
              <div
                className={`rounded-3xl p-5 sm:p-6 text-center space-y-3.5 shadow-[0_12px_32px_rgba(7,51,42,0.12)] ${
                  summary.pct >= PASS_THRESHOLD_PCT
                    ? 'bg-gradient-to-bl from-[#07332A] via-[#0B4A3E] to-[#0F5C4D] text-white'
                    : 'bg-white border border-[#E5E3DC] text-[#141413]'
                }`}
              >
                {cleanedStudentName && (
                  <div
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold ${
                      summary.pct >= PASS_THRESHOLD_PCT
                        ? 'bg-[#D4AF37]/20 border border-[#D4AF37]/35 text-[#F6DF9A]'
                        : 'bg-[#0F5C4D]/10 text-[#0F5C4D]'
                    }`}
                  >
                    <User className="w-3.5 h-3.5" />
                    <span>الطالب: {cleanedStudentName}</span>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="relative w-[124px] h-[124px] mx-auto">
                    <svg viewBox="0 0 120 120" className="w-[124px] h-[124px] -rotate-90" aria-hidden="true">
                      <circle
                        cx="60"
                        cy="60"
                        r="52"
                        fill="none"
                        strokeWidth="9"
                        stroke="currentColor"
                        className={summary.pct >= PASS_THRESHOLD_PCT ? 'text-white/15' : 'text-[#EDEAE3]'}
                      />
                      <circle
                        cx="60"
                        cy="60"
                        r="52"
                        fill="none"
                        strokeWidth="9"
                        strokeLinecap="round"
                        stroke="currentColor"
                        strokeDasharray={`${(summary.pct / 100) * 326.73} 326.73`}
                        className={summary.pct >= PASS_THRESHOLD_PCT ? 'text-[#F6DF9A]' : 'text-amber-600'}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
                      <span
                        className={`text-[34px] font-extrabold font-mono-num ${
                          summary.pct >= PASS_THRESHOLD_PCT ? 'text-[#F6DF9A]' : 'text-amber-700'
                        }`}
                      >
                        {summary.pct}%
                      </span>
                      <span
                        className={`mt-1 text-[10px] font-bold tracking-wide ${
                          summary.pct >= PASS_THRESHOLD_PCT ? 'text-white/70' : 'text-[#86837C]'
                        }`}
                      >
                        النتيجة
                      </span>
                    </div>
                  </div>

                  <div
                    className={`text-sm sm:text-base font-extrabold ${
                      summary.pct >= PASS_THRESHOLD_PCT ? 'text-white' : 'text-[#141413]'
                    }`}
                  >
                    {session.isQuickChallenge ? 'تحدٍّ تدريبي' : summary.levelLabel} ·{' '}
                    {summary.correct} من {summary.total}
                  </div>
                  <div
                    className={`text-xs ${
                      summary.pct >= PASS_THRESHOLD_PCT ? 'text-white/75' : 'text-[#5C5A54]'
                    }`}
                  >
                    {session.subject} · {session.grade} · {formatDurationArabic(finalSeconds)}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  {[
                    { label: 'صحيحة', value: summary.correct },
                    { label: 'خاطئة', value: summary.wrongQuestions.length },
                    { label: 'بدون إجابة', value: Math.max(0, questions.length - answeredCount) },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className={`rounded-xl border px-2 py-2 ${
                        summary.pct >= PASS_THRESHOLD_PCT
                          ? 'bg-white/10 border-white/15'
                          : 'bg-[#FAF9F6] border-[#E5E3DC]'
                      }`}
                    >
                      <div
                        className={`text-lg font-extrabold font-mono-num leading-none ${
                          summary.pct >= PASS_THRESHOLD_PCT ? 'text-white' : 'text-[#141413]'
                        }`}
                      >
                        {stat.value}
                      </div>
                      <div
                        className={`mt-1 text-[10px] font-bold ${
                          summary.pct >= PASS_THRESHOLD_PCT ? 'text-white/65' : 'text-[#6B6861]'
                        }`}
                      >
                        {stat.label}
                      </div>
                    </div>
                  ))}
                </div>

                {session.isQuickChallenge && (
                  <div
                    className={`text-[11px] font-bold ${
                      summary.pct >= PASS_THRESHOLD_PCT
                        ? 'text-[#F6DF9A]'
                        : 'text-[#0F5C4D]'
                    }`}
                  >
                    تحدٍّ تدريبي — عيّنة لا تؤثر على إتقان الدروس أو الشهادات
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(
                      [
                        `${session.isQuickChallenge ? 'تقرير تحدٍّ تدريبي' : 'تقرير اختبار'} — ${storeName}`,
                        ...(cleanedStudentName ? [`الطالب: ${cleanedStudentName}`] : []),
                        `${session.subject} | ${session.grade}`,
                        `النتيجة: ${summary.correct} من ${summary.total} (${summary.pct}%) — ${
                          session.isQuickChallenge ? 'تحدٍّ تدريبي' : summary.levelLabel
                        }`,
                        ...summary.lessonRows.map((r) =>
                          session.isQuickChallenge
                            ? `• ${r.lessonTitle}: ${r.correct}/${r.total} صحيح`
                            : `• ${r.lessonTitle}: ${r.pct}% (${r.passed ? 'متقَن' : 'مراجعة'})`
                        ),
                      ].join('\n')
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 text-xs font-extrabold rounded-xl transition-colors ${
                      summary.pct >= PASS_THRESHOLD_PCT
                        ? 'bg-white text-[#07332A] hover:bg-[#F7F6F1]'
                        : 'bg-[#0F5C4D] hover:bg-[#0A4237] text-white'
                    }`}
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>إرسال التقرير واتساب</span>
                  </a>

                  {!session.isQuickChallenge && summary.pct >= PASS_THRESHOLD_PCT && (
                    <button
                      type="button"
                      onClick={() => setReportTab('certificate')}
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-[#D4AF37] hover:bg-[#C39E2B] text-[#07332A] text-xs font-extrabold rounded-xl transition-colors"
                    >
                      <Award className="w-4 h-4" />
                      <span>عرض الشهادة</span>
                    </button>
                  )}

                  {!isUsingDemo && singleLessonId && (
                    <button
                      type="button"
                      onClick={handleCopySingleLink}
                      className={`inline-flex items-center gap-1.5 min-h-[42px] px-3 py-2 text-xs font-bold rounded-xl transition-colors ${
                        summary.pct >= PASS_THRESHOLD_PCT
                          ? 'bg-white/10 border border-white/20 hover:bg-white/20 text-white'
                          : 'bg-[#FAF9F6] border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#5C5A54]'
                      }`}
                      title="نسخ رابط الاختبار"
                    >
                      {copiedLink ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Link2 className="w-4 h-4" />
                      )}
                      <span>{copiedLink ? 'تم النسخ' : 'الرابط'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Clean Tab Switcher: Hide Certificate Tab for Quick Training Challenge */}
              <div
                className={`grid gap-1.5 bg-[#EAE7DF] rounded-xl p-1 ${
                  session.isQuickChallenge ? 'grid-cols-2' : 'grid-cols-3'
                }`}
              >
                {(
                  session.isQuickChallenge
                    ? ([
                        { id: 'summary', label: 'التقرير' },
                        { id: 'review', label: `الأسئلة (${questions.length})` },
                      ] as const)
                    : ([
                        { id: 'summary', label: 'التقرير' },
                        { id: 'certificate', label: 'الشهادة' },
                        { id: 'review', label: `الأسئلة (${questions.length})` },
                      ] as const)
                ).map((t) => {
                  const active = reportTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setReportTab(t.id)}
                      className={`min-h-[40px] px-2 py-2 rounded-lg text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white text-[#0F5C4D] shadow-xs'
                          : 'text-[#5C5A54] hover:text-[#141413]'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {/* Tab 1: Report Summary */}
              {reportTab === 'summary' && (
                <div className="space-y-4">
                  {summary.weakSkills.length > 0 && (
                    <details className="bg-white border border-[#E5E3DC] rounded-2xl overflow-hidden">
                      <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-extrabold text-[#141413] flex items-center gap-2">
                          <Target className="w-4 h-4 text-[#0F5C4D]" />
                          <span>مهارات تحتاج تركيزًا أكبر</span>
                        </span>
                        <span className="text-[11px] font-bold text-[#5C5A54] font-mono-num">
                          {summary.weakSkills.length}
                        </span>
                      </summary>
                      <div className="px-4 pb-4 space-y-2.5">
                      <div className="flex flex-wrap gap-2">
                        {summary.weakSkills.slice(0, 6).map((s) => (
                          <span
                            key={s.skill}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0F5C4D]/[0.06] border border-[#0F5C4D]/15 text-[11px] sm:text-xs font-bold text-[#0A4237]"
                          >
                            <span>{s.skill}</span>
                            <span className="text-[#0F5C4D]/70 font-mono-num">{s.count}</span>
                          </span>
                        ))}
                      </div>
                      </div>
                    </details>
                  )}
                  {/* Unpassed Lessons Review Alert (skip for Quick Challenge sample) */}
                  {!session.isQuickChallenge && summary.failedLessons.length > 0 && (
                    <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <h4 className="text-xs sm:text-sm font-extrabold text-amber-950">
                            راجع الدروس التالية لرفع درجتك:
                          </h4>
                          <p className="text-xs text-amber-900 leading-relaxed">
                            {summary.failedLessons.map((l) => `«${l.lessonTitle}»`).join('، ')}
                          </p>
                        </div>
                      </div>
                      {failedSourceLessons.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onStartReviewLessons(failedSourceLessons, cleanedStudentName)
                          }
                          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold rounded-xl transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>
                            إعادة اختبار الدروس غير المجتازة ({failedSourceLessons.length})
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {summary.writtenTotal > 0 && (
                    <div className="bg-white border border-[#E5E3DC] rounded-2xl p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs sm:text-sm font-extrabold text-[#141413]">
                          الأسئلة المقالية
                        </h3>
                        <span className="text-[11px] font-bold text-[#5C5A54]">
                          {summary.writtenAnswered} من {summary.writtenTotal} مكتوبة
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                        <span className="px-2.5 py-1 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D]">
                          أصبت: {summary.writtenRight}
                        </span>
                        <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                          تحتاج مراجعة: {summary.writtenWrong}
                        </span>
                        <span className="px-2.5 py-1 rounded-full bg-[#FAF9F6] text-[#5C5A54] border border-[#E5E3DC]">
                          بلا تقييم:{' '}
                          {summary.writtenTotal - summary.writtenRight - summary.writtenWrong}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#86837C]">
                        الدرجة الآلية أعلاه للأسئلة الاختيارية فقط.
                      </p>
                    </div>
                  )}

                  {/* Per-Lesson Breakdown — collapsed so the score stays the focus */}
                  <details className="bg-white border border-[#E5E3DC] rounded-2xl overflow-hidden">
                    <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between gap-2 text-xs sm:text-sm font-extrabold text-[#141413]">
                      <span>
                        {session.isQuickChallenge ? 'إجابات التحدي حسب الدرس' : 'الدرجات حسب الدرس'}
                      </span>
                      <span className="text-[11px] font-bold text-[#5C5A54]">
                        {summary.lessonRows.length === 1
                          ? 'درس واحد'
                          : summary.lessonRows.length === 2
                          ? 'درسان'
                          : `${summary.lessonRows.length} دروس`}
                      </span>
                    </summary>
                  <div className="px-4 pb-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#F0EDE6]">
                      <h3 className="text-xs sm:text-sm font-extrabold text-[#141413]">
                        {session.isQuickChallenge
                          ? 'إجابات التحدي حسب الدرس'
                          : 'الدرجات حسب الدرس'}
                      </h3>
                      <span className="text-[11px] font-bold text-[#5C5A54]">
                        {session.isQuickChallenge
                          ? 'تحدٍّ تدريبي'
                          : `الاجتياز: ${PASS_THRESHOLD_PCT}%`}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {summary.lessonRows.map((row) => (
                        <div
                          key={row.lessonId}
                          className={`rounded-xl border px-3.5 py-2.5 space-y-1.5 ${
                            row.passed
                              ? 'bg-[#0F5C4D]/[0.04] border-[#0F5C4D]/20'
                              : 'bg-red-50/70 border-red-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs sm:text-sm font-bold text-[#141413] truncate">
                                {row.lessonTitle}
                              </div>
                              {new Set(summary.lessonRows.map((r) => r.unitTitle)).size > 1 && (
                                <div className="text-[11px] text-[#5C5A54] truncate">
                                  {row.unitTitle}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs font-extrabold font-mono-num text-[#141413]">
                                {session.isQuickChallenge
                                  ? `${row.correct}/${row.total}`
                                  : `${row.pct}%`}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                                  row.passed
                                    ? 'bg-[#0F5C4D] text-white'
                                    : 'bg-red-600 text-white'
                                }`}
                              >
                                {session.isQuickChallenge
                                  ? row.correct === row.total
                                    ? 'صحيح'
                                    : 'للمراجعة'
                                  : row.passed
                                  ? 'متقَن'
                                  : 'راجع'}
                              </span>
                            </div>
                          </div>

                          <div className="w-full h-1.5 bg-white rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                row.passed ? 'bg-[#0F5C4D]' : 'bg-red-500'
                              }`}
                              style={{ width: `${Math.max(4, row.pct)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  </details>

                  {/* Simplified WhatsApp Share Box (supports custom phone/copy) */}
                  <ShareReportBox
                    initialStudentName={cleanedStudentName}
                    buildReportText={(nameFromBox) => {
                      const displayName = nameFromBox || cleanedStudentName;
                      const lines = [
                        `${
                          session.isQuickChallenge
                            ? 'تقرير تحدٍّ تدريبي'
                            : 'تقرير اختبار إلكتروني'
                        } — ${storeName}`,
                        ...(displayName ? [`اسم الطالب: ${displayName}`] : []),
                        `المادة: ${session.subject} | الصف: ${session.grade} | ${session.semesterLabel}`,
                        `النتيجة: ${summary.correct} من ${summary.total} (${summary.pct}%) — ${
                          session.isQuickChallenge ? 'تحدٍّ تدريبي' : summary.levelLabel
                        }`,
                        `الزمن المستغرق: ${formatDurationArabic(finalSeconds)}`,
                        '',
                        session.isQuickChallenge
                          ? 'توزيع الأسئلة التي ظهرت:'
                          : 'الدرجات في الدروس:',
                        ...summary.lessonRows.map((r) =>
                          session.isQuickChallenge
                            ? `• ${r.lessonTitle}: ${r.correct}/${r.total} صحيح`
                            : `• ${r.lessonTitle}: ${r.correct}/${r.total} (${r.pct}%) — ${
                                r.passed ? 'متقَن' : 'يحتاج مراجعة'
                              }`
                        ),
                        ...(!session.isQuickChallenge && summary.failedLessons.length > 0
                          ? [
                              '',
                              `توصية: يرجى مراجعة ${summary.failedLessons
                                .map((r) => `«${r.lessonTitle}»`)
                                .join('، ')}.`,
                            ]
                          : []),
                      ];
                      return lines.join('\n');
                    }}
                  />

                  <RelatedNoteCard
                    notes={notes}
                    grade={session.grade}
                    subject={session.subject}
                    currency={currency}
                    onOpenNotePreview={(note) => {
                      onClose();
                      onOpenNotePreview?.(note);
                    }}
                    onBrowseSubjectNotes={(g, s) => {
                      onClose();
                      onBrowseSubjectNotes?.(g, s);
                    }}
                  />
                </div>
              )}

              {/* Tab 2: Mastery Certificate (never shown for Quick Training Challenge) */}
              {!session.isQuickChallenge &&
                reportTab === 'certificate' &&
                (summary.pct >= PASS_THRESHOLD_PCT ? (
                  <MasteryCertificateCard
                    storeName={storeName}
                    tiktokHandle={tiktokHandle}
                    whatsappNumber={whatsappNumber}
                    logoUrl={logoUrl}
                    lessonTitle={session.title}
                    grade={session.grade}
                    subject={session.subject}
                    scorePct={summary.pct}
                    kindLabel={session.isMultiLesson ? 'اختبار شامل' : 'اختبار إلكتروني'}
                    initialStudentName={cleanedStudentName}
                    onStudentNameChange={(nextName) => setStudentName(nextName)}
                  />
                ) : (
                  <div className="bg-white border border-[#E5E3DC] rounded-2xl p-6 text-center space-y-3">
                    <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
                      <Award className="w-6 h-6" />
                    </div>
                    <h3 className="text-sm sm:text-base font-extrabold text-[#141413]">
                      تُفتح الشهادة عند تحقيق {PASS_THRESHOLD_PCT}% فأكثر
                    </h3>
                    <p className="text-xs text-[#5C5A54] max-w-sm mx-auto leading-relaxed">
                      نتيجتك الحالية {summary.pct}% — راجع الدروس ثم أعد المحاولة للحصول على شهادة
                      الإتقان الخاصة بك.
                    </p>
                    <button
                      type="button"
                      onClick={handleRestartSame}
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-extrabold rounded-xl"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>إعادة المحاولة الآن</span>
                    </button>
                  </div>
                ))}

              {/* Tab 3: Questions & Answers Review — Editorial Cards */}
              {reportTab === 'review' && (
                <div className="space-y-3.5">
                  {summary.wrongQuestions.length > 0 && summary.correct > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 bg-[#EFECE5] rounded-xl p-1 w-fit">
                      {(
                        [
                          { id: 'all', label: `الكل (${questions.length})` },
                          { id: 'wrong', label: `الأخطاء (${summary.wrongQuestions.length})` },
                          { id: 'correct', label: `الصحيحة (${summary.correct})` },
                        ] as const
                      ).map((opt) => {
                        const active = reviewFilter === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setReviewFilter(opt.id)}
                            className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors duration-150 tabular-nums ${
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

                  <div className="space-y-3">
                    {questions.map((q, i) => {
                      const chosenIdx = answers[i];
                      const isWritten = q.type === 'written';
                      const isCorrect = isWritten
                        ? writtenGrades[i] === 'right'
                        : chosenIdx === q.correctIndex;
                      if (reviewFilter === 'wrong' && isCorrect) return null;
                      if (reviewFilter === 'correct' && !isCorrect) return null;

                      return (
                        <article
                          key={i}
                          className="bg-white border border-[#E5E3DC] rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-[0_2px_10px_rgba(7,51,42,0.03)]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#F0EDE6]">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6B6861]">
                              <span className="font-extrabold text-[#141413] tabular-nums">
                                السؤال {String(i + 1).padStart(2, '0')}
                              </span>
                              {session.isMultiLesson && (
                                <>
                                  <span className="text-[#D2CEC4]" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="font-medium">{q.lessonTitle}</span>
                                </>
                              )}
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
                                  <span>{chosenIdx === undefined ? 'لم تُجب' : 'إجابة خاطئة'}</span>
                                </>
                              )}
                            </span>
                          </div>

                          <p className="text-[15px] sm:text-base font-bold text-[#141413] leading-[1.7]">
                            <MathText text={q.prompt} />
                          </p>

                          {isWritten ? (
                            <div className="space-y-2.5">
                              <div className="rounded-xl bg-[#FAF9F6] border border-[#E5E3DC] px-3.5 py-2.5 text-xs sm:text-[13px]">
                                <span className="font-bold text-[#0F5C4D]">إجابتك: </span>
                                <span className="font-semibold text-[#141413]">
                                  {(writtenAnswers[i] || '').trim() || 'لم تُجب'}
                                </span>
                              </div>
                              <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/80 px-3.5 py-2.5 text-xs sm:text-[13px] text-emerald-950">
                                <span className="font-bold text-emerald-800">الإجابة النموذجية: </span>
                                <span className="font-semibold">{q.modelAnswer || ''}</span>
                              </div>
                              {q.hint && (
                                <p className="text-[11px] text-[#86837C]">
                                  <span className="font-bold">التلميح: </span>
                                  {q.hint}
                                </p>
                              )}
                            </div>
                          ) : isCorrect ? (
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
                            <p className="text-xs sm:text-[13px] text-[#4E4C47] leading-[1.75] pt-2.5 border-t border-[#F2EFE9]">
                              <span className="font-bold text-[#0F5C4D]">الشرح: </span>
                              <MathText text={q.explanation} />
                            </p>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Footer Actions: one primary action, even secondary grid, quiet exit */}
              <div className="pt-2 space-y-2.5">
                {nextLesson && !session.isMultiLesson && (
                  <button
                    type="button"
                    onClick={() => onStartNextLesson(nextLesson)}
                    className="w-full min-h-[52px] inline-flex items-center justify-center gap-2 px-5 rounded-2xl bg-gradient-to-l from-[#0F5C4D] to-[#07332A] hover:from-[#0A4237] hover:to-[#07332A] text-white text-sm font-extrabold shadow-[0_6px_18px_rgba(7,51,42,0.22)] transition-colors"
                  >
                    <span>الدرس التالي</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}

                <div
                  className={`grid gap-2.5 ${
                    summary.wrongQuestions.length > 0 ? 'grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  <button
                    type="button"
                    onClick={handleRestartSame}
                    className="min-h-[48px] inline-flex items-center justify-center gap-1.5 px-3 rounded-xl bg-white border border-[#0F5C4D]/30 hover:border-[#0F5C4D] hover:bg-[#0F5C4D]/[0.04] text-[#0F5C4D] text-[11px] sm:text-sm font-bold leading-tight transition-colors"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>{session.isQuickChallenge ? 'تحدٍّ جديد' : 'إعادة الاختبار'}</span>
                  </button>

                  {summary.wrongQuestions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onStartRetryWrong(summary.wrongQuestions, cleanedStudentName)}
                      className="min-h-[48px] inline-flex items-center justify-center gap-1.5 px-3 rounded-xl bg-white border border-[#D4AF37]/60 hover:border-[#B78628] hover:bg-[#D4AF37]/[0.07] text-[#8A6414] text-[11px] sm:text-sm font-bold leading-tight transition-colors"
                    >
                      <RotateCcw className="w-4 h-4 shrink-0" />
                      <span>أعد الأخطاء فقط ({summary.wrongQuestions.length})</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] text-xs sm:text-sm font-bold transition-colors"
                >
                  <span>العودة للدروس</span>
                </button>
              </div>

            </div>
          </main>
        </>
      )}
    </div>
  );
}
