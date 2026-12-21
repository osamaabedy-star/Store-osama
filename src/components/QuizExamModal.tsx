import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Link2,
  MessageCircle,
  Play,
  RotateCcw,
  Timer,
  User,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { type QuizLesson, type QuizQuestion, type StudyNote } from '../types';
import {
  formatDurationArabic,
  loadStudentReportPrefs,
  saveQuizAttempt,
  saveStudentReportPrefs,
  type QuizProgressRecord,
} from '../lib/studentProgress';
import { MasteryCertificateCard } from './MasteryCertificateCard';
import { RelatedNoteCard } from './RelatedNoteCard';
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
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [finalSeconds, setFinalSeconds] = useState(0);
  const [confirmExit, setConfirmExit] = useState(false);
  const [reportTab, setReportTab] = useState<'summary' | 'certificate' | 'review'>('summary');
  const [copiedLink, setCopiedLink] = useState(false);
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
    setElapsedSeconds(0);
    setFinalSeconds(0);
    setConfirmExit(false);
    setReportTab('summary');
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

  // Safe Escape key handling
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (phase === 'quiz') {
        setConfirmExit((prev) => !prev);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, phase]);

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

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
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

    const total = questions.length;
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
      pct,
      levelLabel,
      wrongQuestions,
      weakSkills,
      lessonRows,
      failedLessons,
    };
  }, [answers, questions, session.lessons]);

  // Save per-lesson progress once when report is displayed
  useEffect(() => {
    if (phase !== 'report' || session.isRetryWrong) return;
    const key = `${session.id}-${summary.pct}-${finalSeconds}`;
    if (savedKeyRef.current === key) return;
    savedKeyRef.current = key;

    let latestMap: Record<string, QuizProgressRecord> | null = null;
    for (const row of summary.lessonRows) {
      if (row.lessonId && !row.lessonId.startsWith('nafis_')) {
        latestMap = saveQuizAttempt(row.lessonId, row.pct);
      }
    }
    if (latestMap) {
      onProgressUpdated(latestMap);
    }
  }, [finalSeconds, onProgressUpdated, phase, session.id, session.isRetryWrong, summary.lessonRows, summary.pct]);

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
    setAnswers({});
    setCurrentIdx(0);
    setElapsedSeconds(0);
    setFinalSeconds(0);
    setConfirmExit(false);
    setReportTab('summary');
    savedKeyRef.current = '';
    setPhase('quiz');
  };

  const handleCopySingleLink = async () => {
    if (typeof window === 'undefined' || session.lessons.length !== 1) return;
    const lessonId = session.lessons[0].id;
    const shareUrl = `${window.location.origin}/?quiz=${encodeURIComponent(lessonId)}`;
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

  const singleLessonId = session.lessons.length === 1 ? session.lessons[0].id : '';
  const cleanedStudentName = studentName.trim();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={session.title}
      className="fixed inset-0 z-50 bg-[#FAF9F6] flex flex-col overflow-hidden"
    >
      {/* PHASE 1: Student Name Entry Popup */}
      {phase === 'name' && (
        <div className="flex-1 flex flex-col items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-white border border-[#E5E3DC] rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0F5C4D]/10 text-[#0F5C4D] text-[11px] font-bold">
                  {session.semesterLabel} · {session.grade}
                </span>
                <h2 className="text-base sm:text-lg font-extrabold text-[#141413]">
                  {session.subject} — {session.title}
                </h2>
                <p className="text-xs text-[#5C5A54] font-mono-num">
                  {session.lessons.length}{' '}
                  {session.lessons.length === 1 ? 'درس مختار' : 'دروس مختارة'} ·{' '}
                  {questions.length} سؤال
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق"
                className="p-1.5 rounded-lg bg-[#FAF9F6] border border-[#E5E3DC] text-[#5C5A54] hover:text-[#141413] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {session.lessons.length > 0 && (
              <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-3 space-y-1.5 max-h-36 overflow-y-auto">
                <div className="text-[11px] font-bold text-[#5C5A54]">الدروس المشمولة في الاختبار:</div>
                <ul className="space-y-1 text-xs font-bold text-[#141413]">
                  {session.lessons.map((l, idx) => (
                    <li key={l.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        {idx + 1}. {l.lessonTitle}
                      </span>
                      <span className="text-[11px] text-[#5C5A54] font-mono-num shrink-0">
                        {l.questionCount} س
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <form onSubmit={handleStartAfterName} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="quiz-student-name-input"
                  className="flex items-center gap-1.5 text-xs font-extrabold text-[#141413]"
                >
                  <User className="w-3.5 h-3.5 text-[#0F5C4D]" />
                  <span>اكتب اسم الطالب ليظهر في التقرير والشهادة</span>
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
                  className="w-full px-3.5 py-2.5 bg-[#FAF9F6] border border-[#D8D4CA] focus:border-[#0F5C4D] focus:bg-white rounded-xl text-sm font-semibold text-[#141413] focus:outline-none"
                />
                {nameError && (
                  <p className="text-[11px] font-bold text-red-600">{nameError}</p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl px-3 py-2">
                <span className="text-[11px] font-bold text-[#5C5A54]">طريقة العرض:</span>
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

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm font-extrabold rounded-xl transition-colors"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>ابدأ الاختبار الآن</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-3 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#5C5A54] text-xs font-bold rounded-xl transition-colors"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PHASE 2: Distraction-Free Full-Screen Quiz */}
      {phase === 'quiz' && currentQuestion && (
        <>
          <header className="bg-white border-b border-[#E5E3DC] shrink-0">
            <div className="max-w-3xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setConfirmExit(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:border-red-300 hover:text-red-700 text-[#5C5A54] text-xs font-bold rounded-lg transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>خروج</span>
              </button>

              <div className="min-w-0 text-center">
                <div className="text-[11px] font-bold text-[#0F5C4D] truncate">
                  {currentQuestion.lessonTitle}
                </div>
                <div className="text-[11px] font-mono-num font-bold text-[#5C5A54]">
                  سؤال {currentIdx + 1} من {questions.length}
                </div>
              </div>

              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-xs font-mono-num font-bold text-[#141413] shrink-0">
                <Clock className="w-3.5 h-3.5 text-[#0F5C4D]" />
                <span>{formatDurationArabic(elapsedSeconds)}</span>
              </div>
            </div>

            <div className="w-full h-1.5 bg-[#F2EFE9]">
              <div
                className="h-full bg-[#0F5C4D] transition-all duration-300"
                style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
              />
            </div>
          </header>

          {confirmExit && (
            <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 shrink-0">
              <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-amber-900">
                  هل تريد الخروج من الاختبار؟ ستفقد إجاباتك الحالية.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-1 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg"
                  >
                    نعم، خروج
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmExit(false)}
                    className="px-3 py-1 bg-white border border-amber-300 text-amber-900 font-bold rounded-lg"
                  >
                    مواصلة الاختبار
                  </button>
                </div>
              </div>
            </div>
          )}

          <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 sm:py-10">
            <div className="max-w-2xl mx-auto space-y-5">
              {(currentQuestion.skill || cleanedStudentName) && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                    {currentQuestion.skill && (
                      <span className="px-2.5 py-0.5 rounded-md bg-white border border-[#E5E3DC] text-[#5C5A54]">
                        {currentQuestion.skill}
                      </span>
                    )}
                  </div>
                  {cleanedStudentName && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#5C5A54]">
                      <span>الطالب: {cleanedStudentName}</span>
                      <button
                        type="button"
                        onClick={() => setPhase('name')}
                        className="text-[#0F5C4D] hover:underline font-extrabold"
                      >
                        تغيير
                      </button>
                    </span>
                  )}
                </div>
              )}

              <div className="bg-white border border-[#E5E3DC] rounded-2xl p-5 sm:p-7 shadow-xs space-y-5">
                <h2 className="text-base sm:text-xl font-extrabold text-[#141413] leading-relaxed">
                  {currentQuestion.prompt}
                </h2>

                <div className="space-y-2.5">
                  {currentQuestion.options.map((opt, idx) => {
                    const isChosen = selectedAnswer === idx;
                    const showInstant = quizMode === 'practice' && selectedAnswer !== undefined;
                    const isCorrectOpt = idx === currentQuestion.correctIndex;

                    let cardCls =
                      'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#0F5C4D] hover:bg-white text-[#141413]';
                    if (showInstant) {
                      if (isCorrectOpt) {
                        cardCls = 'bg-emerald-50 border-emerald-600 text-emerald-950';
                      } else if (isChosen) {
                        cardCls = 'bg-red-50 border-red-500 text-red-950';
                      } else {
                        cardCls = 'bg-[#FAF9F6] border-[#E5E3DC] text-[#5C5A54] opacity-70';
                      }
                    } else if (isChosen) {
                      cardCls = 'bg-[#0F5C4D]/10 border-[#0F5C4D] text-[#0A4237]';
                    }

                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          if (quizMode === 'practice' && selectedAnswer !== undefined) return;
                          setAnswers((prev) => ({ ...prev, [currentIdx]: idx }));
                        }}
                        className={`w-full text-right px-4 py-3.5 rounded-xl border-2 text-sm sm:text-base font-bold transition-colors flex items-center justify-between gap-3 ${cardCls}`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-lg text-xs font-extrabold flex items-center justify-center shrink-0 ${
                              showInstant && isCorrectOpt
                                ? 'bg-emerald-600 text-white'
                                : showInstant && isChosen && !isCorrectOpt
                                ? 'bg-red-600 text-white'
                                : isChosen
                                ? 'bg-[#0F5C4D] text-white'
                                : 'bg-white border border-[#D8D4CA] text-[#5C5A54]'
                            }`}
                          >
                            {OPTION_LETTERS[idx] || idx + 1}
                          </span>
                          <span className="leading-snug">{opt}</span>
                        </div>

                        {showInstant && isCorrectOpt ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                        ) : showInstant && isChosen && !isCorrectOpt ? (
                          <XCircle className="w-5 h-5 text-red-600 shrink-0" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {quizMode === 'practice' &&
                  selectedAnswer !== undefined &&
                  currentQuestion.explanation && (
                    <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl px-4 py-3 text-xs sm:text-sm text-[#141413] leading-relaxed">
                      <span className="font-extrabold text-[#0F5C4D]">الشرح: </span>
                      {currentQuestion.explanation}
                    </div>
                  )}
              </div>
            </div>
          </main>

          <footer className="bg-white border-t border-[#E5E3DC] shrink-0">
            <div className="max-w-2xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
              <div>
                {currentIdx > 0 && quizMode === 'exam' && (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => i - 1)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs sm:text-sm font-bold rounded-xl transition-colors"
                  >
                    <ArrowRight className="w-4 h-4" />
                    <span>السابق</span>
                  </button>
                )}
              </div>

              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  disabled={selectedAnswer === undefined}
                  onClick={() => setCurrentIdx((i) => i + 1)}
                  className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-40 text-white text-xs sm:text-sm font-extrabold rounded-xl transition-colors"
                >
                  <span>السؤال التالي</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={selectedAnswer === undefined}
                  onClick={handleFinishQuiz}
                  className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-40 text-white text-xs sm:text-sm font-extrabold rounded-xl transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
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
          <header className="bg-white border-b border-[#E5E3DC] shrink-0">
            <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Award className="w-5 h-5 text-[#0F5C4D] shrink-0" />
                <span className="text-sm font-extrabold text-[#141413] truncate">
                  التقرير النهائي للاختبار
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-bold rounded-lg transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>العودة للفهرس</span>
              </button>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto px-3 sm:px-6 py-5 sm:py-7">
            <div className="max-w-3xl mx-auto space-y-4 pb-8">
              {/* Compact Score Hero Card with 1-Tap Actions */}
              <div className="bg-white border border-[#E5E3DC] rounded-2xl p-5 text-center space-y-3">
                {cleanedStudentName && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] text-xs font-extrabold">
                    <User className="w-3.5 h-3.5" />
                    <span>الطالب: {cleanedStudentName}</span>
                  </div>
                )}

                <div className="space-y-1">
                  <div
                    className={`text-4xl font-extrabold font-mono-num ${
                      summary.pct >= PASS_THRESHOLD_PCT ? 'text-[#0F5C4D]' : 'text-amber-700'
                    }`}
                  >
                    {summary.pct}%
                  </div>
                  <div className="text-sm font-extrabold text-[#141413]">
                    {summary.levelLabel} · {summary.correct} من {summary.total}
                  </div>
                  <div className="text-xs text-[#5C5A54]">
                    {session.subject} · {session.grade} · {formatDurationArabic(finalSeconds)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(
                      [
                        `تقرير اختبار — ${storeName}`,
                        ...(cleanedStudentName ? [`الطالب: ${cleanedStudentName}`] : []),
                        `${session.subject} | ${session.grade}`,
                        `النتيجة: ${summary.correct} من ${summary.total} (${summary.pct}%) — ${summary.levelLabel}`,
                        ...summary.lessonRows.map(
                          (r) =>
                            `• ${r.lessonTitle}: ${r.pct}% (${r.passed ? 'متقَن' : 'مراجعة'})`
                        ),
                      ].join('\n')
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-extrabold rounded-xl transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>إرسال التقرير واتساب</span>
                  </a>

                  {summary.pct >= PASS_THRESHOLD_PCT && (
                    <button
                      type="button"
                      onClick={() => setReportTab('certificate')}
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-[#FCFBF7] border border-[#B78628]/70 hover:bg-amber-50 text-[#7A5900] text-xs font-extrabold rounded-xl transition-colors"
                    >
                      <Award className="w-4 h-4 text-[#B78628]" />
                      <span>عرض الشهادة</span>
                    </button>
                  )}

                  {!isUsingDemo && singleLessonId && (
                    <button
                      type="button"
                      onClick={handleCopySingleLink}
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-3 py-2 bg-[#FAF9F6] border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#5C5A54] text-xs font-bold rounded-xl transition-colors"
                      title="نسخ رابط الاختبار"
                    >
                      {copiedLink ? (
                        <Check className="w-4 h-4 text-[#0F5C4D]" />
                      ) : (
                        <Link2 className="w-4 h-4" />
                      )}
                      <span>{copiedLink ? 'تم النسخ' : 'الرابط'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Clean 3-Tab Switcher: Report / Certificate / Review */}
              <div className="grid grid-cols-3 gap-1.5 bg-[#EAE7DF] rounded-xl p-1">
                {(
                  [
                    { id: 'summary', label: 'التقرير' },
                    { id: 'certificate', label: 'الشهادة' },
                    { id: 'review', label: `الأسئلة (${questions.length})` },
                  ] as const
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
                  {/* Unpassed Lessons Review Alert */}
                  {summary.failedLessons.length > 0 && (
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

                  {/* Per-Lesson Breakdown */}
                  <div className="bg-white border border-[#E5E3DC] rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#F0EDE6]">
                      <h3 className="text-xs sm:text-sm font-extrabold text-[#141413]">
                        الدرجات حسب الدرس
                      </h3>
                      <span className="text-[11px] font-bold text-[#5C5A54]">
                        الاجتياز: {PASS_THRESHOLD_PCT}%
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
                                {row.pct}%
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                                  row.passed
                                    ? 'bg-[#0F5C4D] text-white'
                                    : 'bg-red-600 text-white'
                                }`}
                              >
                                {row.passed ? 'متقَن' : 'راجع'}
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

                  {/* Simplified WhatsApp Share Box (supports custom phone/copy) */}
                  <ShareReportBox
                    initialStudentName={cleanedStudentName}
                    buildReportText={(nameFromBox) => {
                      const displayName = nameFromBox || cleanedStudentName;
                      const lines = [
                        `تقرير اختبار إلكتروني — ${storeName}`,
                        ...(displayName ? [`اسم الطالب: ${displayName}`] : []),
                        `المادة: ${session.subject} | الصف: ${session.grade} | ${session.semesterLabel}`,
                        `النتيجة الكلية: ${summary.correct} من ${summary.total} (${summary.pct}%) — ${summary.levelLabel}`,
                        `الزمن المستغرق: ${formatDurationArabic(finalSeconds)}`,
                        '',
                        'الدرجات في الدروس:',
                        ...summary.lessonRows.map(
                          (r) =>
                            `• ${r.lessonTitle}: ${r.correct}/${r.total} (${r.pct}%) — ${
                              r.passed ? 'متقَن' : 'يحتاج مراجعة'
                            }`
                        ),
                        ...(summary.failedLessons.length > 0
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

              {/* Tab 2: Mastery Certificate */}
              {reportTab === 'certificate' &&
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

              {/* Tab 3: Questions & Answers Review */}
              {reportTab === 'review' && (
                <div className="bg-white border border-[#E5E3DC] rounded-2xl overflow-hidden divide-y divide-[#F0EDE6]">
                  {questions.map((q, i) => {
                    const isCorrect = answers[i] === q.correctIndex;
                    return (
                      <div key={i} className="px-4 py-3 text-xs space-y-1">
                        {session.isMultiLesson && (
                          <div className="text-[10px] font-bold text-[#5C5A54]">
                            {q.lessonTitle}
                          </div>
                        )}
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

              {/* Footer Actions */}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                {summary.wrongQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onStartRetryWrong(summary.wrongQuestions, cleanedStudentName)
                    }
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>أعد الأخطاء فقط ({summary.wrongQuestions.length})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleRestartSame}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-xl transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة الاختبار</span>
                </button>

                {nextLesson && !session.isMultiLesson && (
                  <button
                    type="button"
                    onClick={() => onStartNextLesson(nextLesson)}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 bg-[#141413] hover:bg-[#2A2926] text-white text-xs font-bold rounded-xl transition-colors"
                  >
                    <span>الدرس التالي</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 py-2.5 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-bold rounded-xl transition-colors"
                >
                  العودة للدروس
                </button>
              </div>
            </div>
          </main>
        </>
      )}
    </div>
  );
}
