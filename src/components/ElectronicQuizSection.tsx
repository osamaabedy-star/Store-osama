import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_SUBJECTS,
  EDUCATION_STAGES,
  SEMESTERS,
  type StageId,
} from '../types';
import { ElegantSelect } from './ElegantSelect';

interface QuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
}

const PREVIEW_QUESTIONS_BY_SUBJECT: Record<string, QuizQuestion[]> = {
  لغتي: [
    {
      id: 'ar-1',
      prompt: 'ما جمع كلمة «كتاب» جمع تكسير؟',
      options: ['كتّاب', 'كتب', 'كاتبون', 'مكتبات'],
      correctIndex: 1,
    },
    {
      id: 'ar-2',
      prompt: 'أي الكلمات التالية فعل ماضٍ؟',
      options: ['يكتب', 'اكتبْ', 'كتبَ', 'كاتب'],
      correctIndex: 2,
    },
    {
      id: 'ar-3',
      prompt: 'نوع الهمزة في كلمة «استغفار»:',
      options: ['همزة قطع', 'همزة وصل', 'همزة متوسطة', 'همزة متطرفة'],
      correctIndex: 1,
    },
  ],
  رياضيات: [
    {
      id: 'math-1',
      prompt: 'ما ناتج: ٧ × ٨ ؟',
      options: ['٥٤', '٥٦', '٦٤', '٤٨'],
      correctIndex: 1,
    },
    {
      id: 'math-2',
      prompt: 'محيط مربع طول ضلعه ٥ سم يساوي:',
      options: ['١٠ سم', '١٥ سم', '٢٠ سم', '٢٥ سم'],
      correctIndex: 2,
    },
    {
      id: 'math-3',
      prompt: 'الكسر المكافئ للكسر ١/٢ هو:',
      options: ['٢/٤', '٢/٣', '٣/٥', '١/٤'],
      correctIndex: 0,
    },
  ],
  علوم: [
    {
      id: 'sci-1',
      prompt: 'ما العضو المسؤول عن ضخ الدم في جسم الإنسان؟',
      options: ['الرئتان', 'المعدة', 'القلب', 'الكبد'],
      correctIndex: 2,
    },
    {
      id: 'sci-2',
      prompt: 'العملية التي يصنع بها النبات غذاءه تُسمى:',
      options: ['التنفس', 'البناء الضوئي', 'التبخر', 'التكثف'],
      correctIndex: 1,
    },
    {
      id: 'sci-3',
      prompt: 'أي الحالات التالية لها شكل ثابت وحجم ثابت؟',
      options: ['الصلبة', 'السائلة', 'الغازية', 'البلازما'],
      correctIndex: 0,
    },
  ],
  انجليزي: [
    {
      id: 'en-1',
      prompt: 'Choose the correct verb: "She ____ to school every day."',
      options: ['go', 'goes', 'going', 'gone'],
      correctIndex: 1,
    },
    {
      id: 'en-2',
      prompt: 'What is the opposite of "big"?',
      options: ['tall', 'fast', 'small', 'happy'],
      correctIndex: 2,
    },
    {
      id: 'en-3',
      prompt: 'Complete: "There ____ three books on the desk."',
      options: ['is', 'are', 'am', 'be'],
      correctIndex: 1,
    },
  ],
};

interface ElectronicQuizSectionProps {
  onBackToNotes: () => void;
}

export function ElectronicQuizSection({ onBackToNotes }: ElectronicQuizSectionProps) {
  const [semester, setSemester] = useState<'first' | 'second'>('first');
  const [stage, setStage] = useState<StageId>('primary');
  const [grade, setGrade] = useState<string>(EDUCATION_STAGES[0].grades[3]);
  const [subject, setSubject] = useState<string>(DEFAULT_SUBJECTS[0]);

  const [step, setStep] = useState<'select' | 'quiz' | 'report'>('select');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});

  const studentStages = useMemo(
    () => EDUCATION_STAGES.filter((s) => s.id !== 'staff'),
    []
  );

  const stageGrades = useMemo(() => {
    return studentStages.find((s) => s.id === stage)?.grades || studentStages[0].grades;
  }, [stage, studentStages]);

  const questions = useMemo(() => {
    return PREVIEW_QUESTIONS_BY_SUBJECT[subject] || PREVIEW_QUESTIONS_BY_SUBJECT['لغتي'];
  }, [subject]);

  const handleStageChange = (nextStage: StageId) => {
    setStage(nextStage);
    const nextGrades = studentStages.find((s) => s.id === nextStage)?.grades || [];
    if (nextGrades.length > 0 && !nextGrades.includes(grade)) {
      setGrade(nextGrades[0]);
    }
  };

  const handleStartQuiz = () => {
    setAnswers({});
    setCurrentIdx(0);
    setStep('quiz');
  };

  const currentQuestion = questions[currentIdx];
  const selectedAnswer = currentQuestion ? answers[currentQuestion.id] : undefined;

  const scoreSummary = useMemo(() => {
    let correct = 0;
    for (const q of questions) {
      if (answers[q.id] === q.correctIndex) {
        correct += 1;
      }
    }
    const total = questions.length;
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
    const levelLabel =
      pct >= 85 ? 'ممتاز' : pct >= 60 ? 'جيد جداً' : 'يحتاج مراجعة';
    const advice =
      pct >= 85
        ? 'أداء متميز في هذه المادة، استمر في حل النماذج للحفاظ على هذا المستوى.'
        : pct >= 60
        ? 'مستوى جيد، يُنصح بمراجعة النقاط التي أخطأت فيها من المذكرة لتثبيت المعلومة.'
        : 'تحتاج إلى مراجعة الدروس الأساسية في هذه المادة ثم إعادة الاختبار لقياس تحسنك.';

    return { correct, total, pct, levelLabel, advice };
  }, [answers, questions]);

  return (
    <section className="max-w-3xl mx-auto px-3 sm:px-6 pb-10">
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
                اختبر مستواك واحصل على تقرير فوري للنتيجة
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

        {/* Step 1: Select Semester / Stage / Grade / Subject */}
        {step === 'select' && (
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
                  options={DEFAULT_SUBJECTS.map((subj) => ({
                    value: subj,
                    label: subj,
                  }))}
                />
              </div>
            </div>

            <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-[#141413]">
                  اختبار مادة {subject} · {grade}
                </div>
                <div className="text-[11px] text-[#5C5A54]">
                  {semester === 'first' ? 'الفصل الأول' : 'الفصل الثاني'} ·{' '}
                  <span className="font-mono-num">{questions.length}</span> أسئلة سريعة مع تقرير مستوى
                </div>
              </div>

              <button
                type="button"
                onClick={handleStartQuiz}
                className="px-5 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                ابدأ الأسئلة
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Interactive Question View */}
        {step === 'quiz' && currentQuestion && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[#0F5C4D]">
                {subject} · {grade}
              </span>
              <span className="text-[#5C5A54] font-mono-num font-semibold">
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
                        setAnswers((prev) => ({ ...prev, [currentQuestion.id]: idx }))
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
                onClick={() => setStep('select')}
                className="px-3 py-2 text-xs font-semibold text-[#5C5A54] hover:text-[#141413] rounded-lg transition-colors"
              >
                تغيير الاختيار
              </button>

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
        )}

        {/* Step 3: Level Report */}
        {step === 'report' && (
          <div className="space-y-4">
            <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-4 sm:p-5 text-center space-y-2">
              <div className="w-11 h-11 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto">
                <Award className="w-5 h-5" />
              </div>
              <div className="text-xs font-bold text-[#5C5A54]">
                تقرير المستوى · {subject} ({grade})
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-[#0F5C4D] font-mono-num">
                {scoreSummary.pct}%
              </div>
              <div className="text-sm font-extrabold text-[#141413]">
                التقدير: {scoreSummary.levelLabel} ({scoreSummary.correct} من {scoreSummary.total})
              </div>
              <p className="text-xs text-[#5C5A54] max-w-md mx-auto leading-relaxed pt-1">
                {scoreSummary.advice}
              </p>
            </div>

            <div className="space-y-1.5">
              {questions.map((q, i) => {
                const isCorrect = answers[q.id] === q.correctIndex;
                return (
                  <div
                    key={q.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-xs"
                  >
                    <span className="truncate text-[#141413] font-medium">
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
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleStartQuiz}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-xl transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>إعادة الاختبار</span>
              </button>
              <button
                type="button"
                onClick={() => setStep('select')}
                className="px-4 py-2 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-xl transition-colors"
              >
                اختيار مادة أخرى
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
