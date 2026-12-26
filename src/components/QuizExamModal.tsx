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
  Play,
  RotateCcw,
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
  const [reportTab, setReportTab] = useState<'summary' | 'certificate' | 'review'>('summary');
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
    setElapsedSeconds(0);
    setFinalSeconds(0);
    setReportTab('summary');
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
      results: questions.map((q, idx) => ({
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
      className="fixed inset-0 z-50 bg-[#F7F6F1] flex flex-col overflow-hidden"
    >
      {/* PHASE 1: Student Name Entry Popup */}
      {phase === 'name' && (
        <div className="flex-1 flex flex-col items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-white border border-[#E5E3DC] rounded-3xl overflow-hidden shadow-[0_14px_40px_rgba(7,51,42,0.10)]">
            <div className="bg-gradient-to-bl from-[#07332A] via-[#0B4A3E] to-[#0F5C4D] p-5 sm:p-6 text-white relative">
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق"
                className="absolute top-4 left-4 w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="space-y-2 pl-11">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37]/35 text-[#F6DF9A] text-[11px] font-bold">
                  {session.semesterLabel} · {session.grade}
                </span>
                <h2 className="text-lg sm:text-xl font-extrabold leading-snug">
                  {session.subject} — {session.title}
                </h2>
                <p className="text-xs text-white/80 font-mono-num">
                  {session.lessons.length}{' '}
                  {session.lessons.length === 1 ? 'درس مختار' : 'دروس مختارة'} ·{' '}
                  {questions.length} سؤال
                </p>
              </div>
            </div>

            <div className="p-5 sm:p-6 space-y-4">
              {session.lessons.length > 0 && (
                <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-2xl p-3 space-y-1.5 max-h-36 overflow-y-auto">
                  <div className="text-[11px] font-bold text-[#5C5A54]">الدروس المشمولة:</div>
                  <ul className="space-y-1 text-xs font-bold text-[#141413]">
                    {session.lessons.map((l, idx) => (
                      <li key={l.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          {idx + 1}. {l.lessonTitle}
                        </span>
                        <span className="text-[11px] text-[#0F5C4D] bg-[#0F5C4D]/10 px-2 py-0.5 rounded-md font-mono-num shrink-0">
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
                    className="w-full px-4 py-3 bg-[#FAF9F6] border-2 border-[#E5E3DC] focus:border-[#0F5C4D] focus:bg-white rounded-2xl text-sm font-semibold text-[#141413] focus:outline-none transition-colors"
                  />
                  {nameError && (
                    <p className="text-[11px] font-bold text-red-600">{nameError}</p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-2xl p-2 pr-3">
                  <span className="text-xs font-bold text-[#5C5A54]">الوضع:</span>
                  <div className="inline-flex bg-white border border-[#E5E3DC] rounded-xl p-1 text-xs font-bold gap-1">
                    <button
                      type="button"
                      onClick={() => setQuizMode('practice')}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg transition-colors ${
                        quizMode === 'practice'
                          ? 'bg-[#0F5C4D] text-white shadow-xs'
                          : 'text-[#5C5A54] hover:text-[#141413]'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>تدريب فوري</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuizMode('exam')}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg transition-colors ${
                        quizMode === 'exam'
                          ? 'bg-[#0F5C4D] text-white shadow-xs'
                          : 'text-[#5C5A54] hover:text-[#141413]'
                      }`}
                    >
                      <Timer className="w-3.5 h-3.5" />
                      <span>اختبار هادئ</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    className="flex-1 min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm font-extrabold rounded-2xl shadow-sm transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>ابدأ الاختبار الآن</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[48px] px-4 py-3 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#5C5A54] text-xs font-bold rounded-2xl transition-colors"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* PHASE 2: Distraction-Free Full-Screen Quiz */}
      {phase === 'quiz' && currentQuestion && (
        <>
          <header className="bg-white/95 backdrop-blur-sm border-b border-[#E5E3DC] shrink-0">
            <div className="max-w-3xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:border-[#0F5C4D] hover:bg-[#0F5C4D]/[0.06] text-[#141413] text-xs font-extrabold rounded-xl transition-colors shrink-0"
              >
                <X className="w-4 h-4 text-[#0F5C4D]" />
                <span>خروج</span>
              </button>

              <div className="min-w-0 text-center flex flex-col items-center gap-0.5">
                <div className="text-[11px] sm:text-xs font-extrabold text-[#141413] truncate max-w-[180px] sm:max-w-sm">
                  {currentQuestion.lessonTitle}
                </div>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] text-[11px] font-mono-num font-extrabold">
                  سؤال {currentIdx + 1} / {questions.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const next = !soundEnabled;
                    setSoundEnabled(next);
                    saveQuizSoundEnabled(next);
                  }}
                  title={soundEnabled ? 'كتم الصوت' : 'تشغيل الصوت'}
                  aria-label={soundEnabled ? 'كتم الصوت' : 'تشغيل الصوت'}
                  className="w-9 h-9 inline-flex items-center justify-center bg-[#FAF9F6] border border-[#E5E3DC] hover:border-[#0F5C4D] rounded-xl text-[#5C5A54] hover:text-[#0F5C4D] transition-colors"
                >
                  {soundEnabled ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                </button>
                <div className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl text-xs font-mono-num font-bold text-[#141413]">
                  <Clock className="w-3.5 h-3.5 text-[#0F5C4D]" />
                  <span>{formatDurationArabic(elapsedSeconds)}</span>
                </div>
              </div>
            </div>

            {/* Segmented progress strip (pills up to 20q, smooth gradient bar above 20q) */}
            <div className="max-w-3xl mx-auto px-3 sm:px-6 pb-2.5">
              {questions.length <= 20 ? (
                <div className="flex items-center gap-1" role="progressbar" aria-valuenow={currentIdx + 1} aria-valuemin={1} aria-valuemax={questions.length}>
                  {questions.map((q, idx) => {
                    const ans = answers[idx];
                    const isCurrent = idx === currentIdx;
                    let segCls = 'bg-[#E9E6DE]';
                    if (ans !== undefined) {
                      if (quizMode === 'practice') {
                        segCls =
                          ans === q.correctIndex ? 'bg-[#0F5C4D]' : 'bg-rose-400';
                      } else {
                        segCls = 'bg-[#0F5C4D]';
                      }
                    } else if (isCurrent) {
                      segCls = 'bg-[#D4AF37]';
                    }
                    return (
                      <span
                        key={idx}
                        className={`h-2 flex-1 rounded-full transition-all duration-300 ${segCls} ${
                          isCurrent ? 'ring-2 ring-[#D4AF37]/35 scale-y-110' : ''
                        }`}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="w-full h-2 bg-[#E9E6DE] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-l from-[#0F5C4D] via-[#147460] to-[#D4AF37] rounded-full transition-all duration-300"
                    style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
                  />
                </div>
              )}
            </div>
          </header>

          <main className="flex-1 overflow-y-auto px-3.5 sm:px-6 py-5 sm:py-9">
            <div className="max-w-2xl mx-auto space-y-4">
              {/* Elevated Modern Question Card */}
              <div className="bg-white border border-[#E5E3DC] rounded-3xl shadow-[0_10px_34px_rgba(7,51,42,0.06)] overflow-hidden">
                <div className="h-1.5 bg-gradient-to-l from-[#0F5C4D] via-[#12725F] to-[#D4AF37]" />

                <div className="p-5 sm:p-7 space-y-6">
                  {/* Subtle metadata strip */}
                  {(currentQuestion.skill ||
                    cleanedStudentName ||
                    (quizMode === 'practice' && answerStreak >= 2)) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F2EFE9]">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                        {currentQuestion.skill && (
                          <span className="px-2.5 py-1 rounded-lg bg-[#FAF9F6] border border-[#E5E3DC] text-[#4C4A45]">
                            {currentQuestion.skill}
                          </span>
                        )}
                        {quizMode === 'practice' && answerStreak >= 2 && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-extrabold">
                            <Flame className="w-3.5 h-3.5 text-amber-600" />
                            <span>{answerStreak} متتالية</span>
                          </span>
                        )}
                      </div>
                      {cleanedStudentName && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#5C5A54]">
                          <User className="w-3 h-3 text-[#0F5C4D]" />
                          <span className="truncate max-w-[140px]">{cleanedStudentName}</span>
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

                  {/* Question Prompt */}
                  <h2 className="text-lg sm:text-[22px] font-extrabold text-[#141413] leading-[1.7]">
                    {currentQuestion.prompt}
                  </h2>

                  {/* Tactile Option Cards */}
                  <div className="space-y-3">
                    {currentQuestion.options.map((opt, idx) => {
                      const isChosen = selectedAnswer === idx;
                      const showInstant = quizMode === 'practice' && selectedAnswer !== undefined;
                      const isCorrectOpt = idx === currentQuestion.correctIndex;

                      let cardCls =
                        'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#0F5C4D] hover:bg-[#0F5C4D]/[0.03] hover:-translate-y-0.5 text-[#141413] shadow-[0_2px_0_rgba(0,0,0,0.02)]';
                      let badgeCls =
                        'bg-white border border-[#D8D4CA] text-[#4A4842] shadow-2xs';
                      if (showInstant) {
                        if (isCorrectOpt) {
                          cardCls =
                            'bg-emerald-50/90 border-emerald-600 text-emerald-950 shadow-xs';
                          badgeCls = 'bg-emerald-600 text-white border border-emerald-600';
                        } else if (isChosen) {
                          cardCls = 'bg-rose-50 border-rose-500 text-rose-950';
                          badgeCls = 'bg-rose-600 text-white border border-rose-600';
                        } else {
                          cardCls =
                            'bg-[#FAF9F6] border-[#ECE9E2] text-[#76746E] opacity-65';
                          badgeCls = 'bg-white border border-[#E5E3DC] text-[#8E8B84]';
                        }
                      } else if (isChosen) {
                        cardCls =
                          'bg-[#0F5C4D]/[0.08] border-[#0F5C4D] text-[#07332A] shadow-xs';
                        badgeCls = 'bg-[#0F5C4D] text-white border border-[#0F5C4D]';
                      }

                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            if (quizMode === 'practice' && selectedAnswer !== undefined) return;
                            setAnswers((prev) => ({ ...prev, [currentIdx]: idx }));
                            if (quizMode === 'practice') {
                              const isRight = idx === currentQuestion.correctIndex;
                              playQuizTone(isRight ? 'correct' : 'wrong');
                              setAnswerStreak((prev) => (isRight ? prev + 1 : 0));
                            }
                          }}
                          className={`w-full min-h-[60px] text-right px-4 py-3.5 rounded-2xl border-2 text-sm sm:text-base font-bold transition-all duration-150 flex items-center justify-between gap-3 ${cardCls}`}
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <span
                              className={`w-9 h-9 rounded-xl text-sm font-extrabold flex items-center justify-center shrink-0 transition-colors ${badgeCls}`}
                            >
                              {OPTION_LETTERS[idx] || idx + 1}
                            </span>
                            <span className="leading-snug">{opt}</span>
                          </div>

                          {showInstant && isCorrectOpt ? (
                            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                          ) : showInstant && isChosen && !isCorrectOpt ? (
                            <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                          ) : !showInstant && isChosen ? (
                            <span className="w-6 h-6 rounded-full bg-[#0F5C4D] text-white flex items-center justify-center shrink-0">
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>

                  {/* Practice Mode Instant Feedback & Explanation */}
                  {quizMode === 'practice' && selectedAnswer !== undefined && (
                    <div
                      className={`rounded-2xl border px-4 py-3.5 space-y-1 text-xs sm:text-sm leading-relaxed ${
                        selectedAnswer === currentQuestion.correctIndex
                          ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                          : 'bg-amber-50/90 border-amber-200 text-amber-950'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-extrabold">
                        {selectedAnswer === currentQuestion.correctIndex ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                            <span>إجابة صحيحة — أحسنت!</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                            <span>
                              الإجابة الصحيحة:{' '}
                              {currentQuestion.options[currentQuestion.correctIndex]}
                            </span>
                          </>
                        )}
                      </div>
                      {currentQuestion.explanation && (
                        <p className="text-[#2C2B28] pr-5">
                          <span className="font-bold text-[#0F5C4D]">الشرح: </span>
                          {currentQuestion.explanation}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </main>

          <footer className="bg-white/95 backdrop-blur-sm border-t border-[#E5E3DC] shrink-0">
            <div className="max-w-2xl mx-auto px-3.5 sm:px-6 py-3 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                {currentIdx > 0 && quizMode === 'exam' ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => i - 1)}
                    className="min-h-[48px] inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs sm:text-sm font-bold rounded-2xl transition-colors"
                  >
                    <ArrowRight className="w-4 h-4" />
                    <span>السابق</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[48px] inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#5C5A54] hover:text-[#141413] text-xs sm:text-sm font-bold rounded-2xl transition-colors"
                  >
                    <X className="w-4 h-4" />
                    <span>العودة للدروس</span>
                  </button>
                )}
              </div>

              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  disabled={selectedAnswer === undefined}
                  onClick={() => setCurrentIdx((i) => i + 1)}
                  className="min-h-[48px] inline-flex items-center gap-2 px-6 sm:px-8 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-40 text-white text-xs sm:text-sm font-extrabold rounded-2xl shadow-sm transition-colors"
                >
                  <span>السؤال التالي</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={selectedAnswer === undefined}
                  onClick={handleFinishQuiz}
                  className="min-h-[48px] inline-flex items-center gap-2 px-6 sm:px-8 py-2.5 bg-gradient-to-l from-[#07332A] to-[#0F5C4D] hover:from-[#062922] hover:to-[#0A4237] disabled:opacity-40 text-white text-xs sm:text-sm font-extrabold rounded-2xl shadow-sm transition-colors"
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

                <div className="space-y-1">
                  <div
                    className={`text-4xl sm:text-5xl font-extrabold font-mono-num ${
                      summary.pct >= PASS_THRESHOLD_PCT
                        ? 'text-[#F6DF9A]'
                        : 'text-amber-700'
                    }`}
                  >
                    {summary.pct}%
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

                  {/* Per-Lesson Breakdown */}
                  <div className="bg-white border border-[#E5E3DC] rounded-2xl p-4 space-y-2.5">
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
                  <span>{session.isQuickChallenge ? 'تحدٍّ جديد' : 'إعادة الاختبار'}</span>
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
