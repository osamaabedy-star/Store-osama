import { useEffect, useState } from 'react';
import { parseQuizJsonInput, type ParsedQuizLessonDraft } from '../lib/quizJsonParser';

const BANK_PATH = `${import.meta.env.BASE_URL}quiz/lughati-grade3-term1-reading-v1.json`;
const TITLE = 'تدريب القراءة: لغتي، الصف الثالث الابتدائي، الفصل الأول';
const arabicNumber = (n: number) => n.toLocaleString('ar-SA-u-nu-arab');

export function parseGradeThreeReading(raw: string) {
  const result = parseQuizJsonInput(raw);
  if (
    result.errors.length || result.unitCount !== 4 || result.lessons.length !== 8 ||
    result.totalQuestions !== 40 || result.lessons.some((lesson) =>
      lesson.grade !== 'الصف الثالث الابتدائي' || lesson.subject !== 'لغتي' ||
      lesson.semester !== 'first' || lesson.questions.length !== 5)
  ) throw new Error('Unexpected reading practice file');
  return result.lessons;
}

export function GradeThreeReadingPractice() {
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [bank, setBank] = useState<ParsedQuizLessonDraft[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [lessonId, setLessonId] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);

  useEffect(() => {
    if (!open || bank) return;
    const controller = new AbortController();
    setLoadError(false);
    void fetch(BANK_PATH, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Reading practice file unavailable');
        return response.text();
      })
      .then(parseGradeThreeReading)
      .then((lessons) => { if (!controller.signal.aborted) setBank(lessons); })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [open, attempt, bank]);

  const lesson = bank?.find((item) => item.id === lessonId);
  const question = lesson?.questions[step];
  const selected = answers[step];
  const start = (id: string | null) => { setLessonId(id); setStep(0); setAnswers([]); };
  const choose = (option: number) => {
    if (!question) return;
    setAnswers((current) => current.length === step ? [...current, option] : current);
  };
  const correctCount = lesson?.questions.filter((item, index) => item.correctIndex === answers[index]).length ?? 0;
  const neutral = 'rounded-lg border border-[#DAD7CC] bg-white px-3 py-2.5 text-sm font-semibold text-[#141413] focus-visible:outline-2 focus-visible:outline-[#0F5C4D]';
  const primary = 'rounded-lg bg-[#0F5C4D] px-4 py-2.5 text-sm font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D]';

  return (
    <section aria-labelledby="reading-practice-title" dir="rtl" className="mx-auto max-w-xl px-3 sm:px-6 pb-4">
      <div className="rounded-2xl border border-[#C6DFD5] bg-white p-4 sm:p-6 space-y-3.5">
        <h2 id="reading-practice-title" className="text-base font-extrabold text-[#141413]">{TITLE}</h2>
        <p className="text-sm text-[#5C5A54]">٤٠ سؤالًا، خمسة لكل درس</p>
        {!open ? <button type="button" className={primary} onClick={() => setOpen(true)}>ابدأ التدريب</button>
          : loadError ? <div role="alert" className="space-y-2">
            <p className="text-sm text-red-800">تعذّر تحميل تدريب القراءة.</p>
            <button type="button" className={neutral} onClick={() => setAttempt((n) => n + 1)}>إعادة المحاولة</button>
          </div>
          : !bank ? <p role="status" className="text-sm">جارٍ تحميل التدريب...</p>
          : !lesson ? <div className="space-y-2" aria-label="دروس تدريب القراءة">
            <h3 className="text-sm font-bold">اختر درسًا</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {bank.map((item) => <button type="button" className={`${neutral} text-right`} key={item.id} onClick={() => start(item.id)}>{item.lessonTitle}</button>)}
            </div>
          </div> : <div className="space-y-3.5">
            <button type="button" className={neutral} onClick={() => start(null)}>العودة إلى الدروس</button>
            <h3 className="font-bold">{lesson.lessonTitle}</h3>
            {question ? <>
              <p className="text-xs text-[#5C5A54]" aria-live="polite">السؤال {arabicNumber(step + 1)} من {arabicNumber(lesson.questions.length)}</p>
              <fieldset key={step} className="space-y-2">
                <legend className="mb-2 text-sm font-semibold">{question.prompt}</legend>
                {question.options.map((option, i) => <button key={i} type="button" aria-pressed={selected === i} disabled={selected !== undefined} onClick={() => choose(i)} className={`${neutral} block w-full text-right ${selected !== undefined && i === question.correctIndex ? 'border-emerald-700 bg-emerald-50' : selected === i ? 'border-red-700 bg-red-50' : ''}`}>{option}</button>)}
              </fieldset>
              {selected !== undefined && <>
                <div role="status" className="space-y-1 text-sm">
                  <p className="font-bold">{selected === question.correctIndex ? 'إجابة صحيحة' : `الإجابة الصحيحة: ${question.options[question.correctIndex]}`}</p>
                  {question.explanation && <p>{question.explanation}</p>}
                </div>
                <button type="button" className={primary} onClick={() => setStep((n) => n + 1)}>{step + 1 === lesson.questions.length ? 'عرض النتيجة' : 'السؤال التالي'}</button>
              </>}
            </> : <div role="status" className="space-y-2">
              <p className="font-bold">النتيجة: {arabicNumber(correctCount)} من {arabicNumber(lesson.questions.length)}</p>
              <button type="button" className={primary} onClick={() => start(lesson.id)}>أعد التدريب</button>
            </div>}
          </div>}
      </div>
    </section>
  );
}
