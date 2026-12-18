import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Layers,
  Play,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_SUBJECTS,
  EDUCATION_STAGES,
  normalizeGradeLabel,
  SEMESTERS,
  type QuizLesson,
  type StageId,
} from '../types';
import { ElegantSelect } from './ElegantSelect';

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
        explanation: 'جمع التكسير تتغير فيه صورة المفرد مثل كتاب ← كتب.',
      },
      {
        prompt: 'أي الكلمات التالية فعل ماضٍ؟',
        options: ['يكتب', 'اكتبْ', 'كتبَ', 'كاتب'],
        correctIndex: 2,
      },
      {
        prompt: 'نوع الهمزة في كلمة «استغفار»:',
        options: ['همزة قطع', 'همزة وصل', 'همزة متوسطة', 'همزة متطرفة'],
        correctIndex: 1,
      },
    ],
    questionCount: 3,
    isPublished: true,
    ownerUid: 'demo',
  },
];

interface ElectronicQuizSectionProps {
  lessons: QuizLesson[];
  loading?: boolean;
  onBackToNotes: () => void;
}

export function ElectronicQuizSection({
  lessons,
  loading = false,
  onBackToNotes,
}: ElectronicQuizSectionProps) {
  const isUsingDemo = !loading && lessons.length === 0;
  const activeCatalog = isUsingDemo ? DEMO_FALLBACK_LESSONS : lessons;

  const studentStages = useMemo(
    () => EDUCATION_STAGES.filter((s) => s.id !== 'staff'),
    []
  );

  // Default to the first available uploaded lesson's semester/grade/subject so visitors land on real content immediately
  const initialLesson = activeCatalog[0];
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

  // Sync defaults once live lessons finish loading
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

  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [step, setStep] = useState<'index' | 'quiz' | 'report'>('index');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});

  const stageGrades = useMemo(() => {
    return studentStages.find((s) => s.id === stage)?.grades || studentStages[0].grades;
  }, [stage, studentStages]);

  const availableSubjects = useMemo(() => {
    const dynamicSubjects = activeCatalog
      .filter(
        (l) => l.semester === semester && normalizeGradeLabel(l.grade) === grade
      )
      .map((l) => l.subject);
    return Array.from(new Set([...DEFAULT_SUBJECTS, ...dynamicSubjects]));
  }, [activeCatalog, grade, semester]);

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

  const activeLesson = useMemo(
    () => activeCatalog.find((l) => l.id === activeLessonId) || null,
    [activeCatalog, activeLessonId]
  );

  const nextLessonInUnit = useMemo(() => {
    if (!activeLesson) return null;
    const idx = matchingLessons.findIndex((l) => l.id === activeLesson.id);
    if (idx >= 0 && idx + 1 < matchingLessons.length) {
      return matchingLessons[idx + 1];
    }
    return null;
  }, [activeLesson, matchingLessons]);

  const handleStageChange = (nextStage: StageId) => {
    setStage(nextStage);
    const nextGrades = studentStages.find((s) => s.id === nextStage)?.grades || [];
    if (nextGrades.length > 0 && !nextGrades.includes(grade)) {
      setGrade(nextGrades[0]);
    }
  };

  const startLessonQuiz = (lesson: QuizLesson) => {
    setActiveLessonId(lesson.id);
    setAnswers({});
    setCurrentIdx(0);
    setStep('quiz');
  };

  const questions = activeLesson?.questions || [];
  const currentQuestion = questions[currentIdx];
  const selectedAnswer = currentQuestion ? answers[currentIdx] : undefined;

  const scoreSummary = useMemo(() => {
    let correct = 0;
    for (let i = 0; i < questions.length; i++) {
      if (answers[i] === questions[i].correctIndex) {
        correct += 1;
      }
    }
    const total = questions.length;
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
    const levelLabel =
      pct >= 85 ? 'ممتاز' : pct >= 60 ? 'جيد جداً' : 'يحتاج مراجعة';
    const advice =
      pct >= 85
        ? 'أداء متميز في هذا الدرس، يمكنك الانتقال مباشرة إلى الدرس التالي.'
        : pct >= 60
        ? 'مستوى جيد، راجع النقاط التي أخطأت فيها أدناه ثم أعد المحاولة لتثبيت الفهم.'
        : 'يُنصح بمراجعة شرح هذا الدرس من المذكرة ثم إعادة الاختبار لقياس تحسنك.';

    return { correct, total, pct, levelLabel, advice };
  }, [answers, questions]);

  return (
    <section className="max-w-4xl mx-auto px-3 sm:px-6 pb-10">
      <div className="bg-white border border-[#E5E3DC] rounded-2xl p-4 sm:p-6 space-y-5">
        {/* Section Header */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E5E3DC]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-[#141413] truncate">
                الأسئلة الإلكترونية
              </h2>
              <p className="text-[11px] sm:text-xs text-[#5C5A54] truncate">
                اختر الوحدة والدرس ثم اختبر مستواك واحصل على تقرير فوري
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

        {/* Step 1: Indexed Units & Lessons Browser */}
        {step === 'index' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-[#5C5A54]">
                  الفصل الدراسي
                </label>
                <ElegantSelect
                  ariaLabel="اختيار الفصل الدراسي للاختبار"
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
                  ariaLabel="اختيار المرحلة للاختبار"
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
                  ariaLabel="اختيار الصف للاختبار"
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
                  ariaLabel="اختيار المادة للاختبار"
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

            {isUsingDemo && (
              <div className="text-[11px] text-[#5C5A54] bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg px-3 py-2">
                يظهر حالياً درس تجريبي للمعاينة حتى ترفع أسئلة الوحدات والدروس من لوحة الإدارة.
              </div>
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
                    <div className="px-3.5 py-2.5 bg-white border-b border-[#E5E3DC] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Layers className="w-4 h-4 text-[#0F5C4D] shrink-0" />
                        <h3 className="text-xs sm:text-sm font-extrabold text-[#141413] truncate">
                          {unit.unitTitle}
                        </h3>
                      </div>
                      <span className="text-[11px] font-semibold text-[#5C5A54] font-mono-num whitespace-nowrap shrink-0">
                        {unit.lessons.length}{' '}
                        {unit.lessons.length === 1
                          ? 'درس'
                          : unit.lessons.length <= 10
                          ? 'دروس'
                          : 'درس'}
                      </span>
                    </div>

                    <div className="divide-y divide-[#E5E3DC]/70">
                      {unit.lessons.map((lesson) => (
                        <div
                          key={lesson.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-[#FAF9F6] hover:bg-white transition-colors"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs sm:text-sm font-bold text-[#141413] truncate">
                              <span className="text-[#0F5C4D] font-mono-num ml-1.5">
                                {lesson.lessonOrder}.
                              </span>
                              {lesson.lessonTitle}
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

                          <button
                            type="button"
                            onClick={() => startLessonQuiz(lesson)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] sm:text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            <span>ابدأ الاختبار</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Step 2: Interactive Lesson Quiz */}
        {step === 'quiz' && activeLesson && currentQuestion && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <span className="font-bold text-[#0F5C4D]">{activeLesson.unitTitle}</span>
                <span className="text-[#8E8B82] mx-1.5">·</span>
                <span className="font-bold text-[#141413]">{activeLesson.lessonTitle}</span>
              </div>
              <span className="text-[#5C5A54] font-mono-num font-semibold shrink-0">
                سؤال {currentIdx + 1} من {questions.length}
              </span>
            </div>

            <div className="w-full h-1.5 bg-[#F2EFE9] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0F5C4D] rounded-full transition-all duration-200"
                style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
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
                      onClick={() =>
                        setAnswers((prev) => ({ ...prev, [currentIdx]: idx }))
                      }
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
                onClick={() => setStep('index')}
                className="px-3 py-2 text-xs font-semibold text-[#5C5A54] hover:text-[#141413] rounded-lg transition-colors"
              >
                فهرس الدروس
              </button>

              <div className="flex items-center gap-2">
                {currentIdx > 0 && (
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
                    onClick={() => setStep('report')}
                    className="px-5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-45 text-white text-xs font-bold rounded-xl transition-colors"
                  >
                    عرض تقرير المستوى
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Level Report */}
        {step === 'report' && activeLesson && (
          <div className="space-y-4">
            <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-4 sm:p-5 text-center space-y-2">
              <div className="w-11 h-11 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto">
                <Award className="w-5 h-5" />
              </div>
              <div className="text-xs font-bold text-[#5C5A54]">
                تقرير المستوى · {activeLesson.lessonTitle} ({activeLesson.subject})
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-[#0F5C4D] font-mono-num">
                {scoreSummary.pct}%
              </div>
              <div className="text-sm font-extrabold text-[#141413]">
                التقدير: {scoreSummary.levelLabel} ({scoreSummary.correct} من{' '}
                {scoreSummary.total})
              </div>
              <p className="text-xs text-[#5C5A54] max-w-md mx-auto leading-relaxed pt-1">
                {scoreSummary.advice}
              </p>
            </div>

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
              <button
                type="button"
                onClick={() => startLessonQuiz(activeLesson)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-xl transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>إعادة اختبار الدرس</span>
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
      </div>
    </section>
  );
}
