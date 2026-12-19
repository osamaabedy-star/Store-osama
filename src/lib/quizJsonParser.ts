import {
  ALL_GRADES,
  FIELD_LIMITS,
  getStageForGrade,
  normalizeGradeLabel,
  type QuizQuestion,
} from '../types';

export interface ParsedQuizLessonDraft {
  id: string;
  semester: 'first' | 'second';
  stage: 'primary' | 'prep' | 'secondary';
  grade: string;
  subject: string;
  unitOrder: number;
  unitTitle: string;
  lessonOrder: number;
  lessonTitle: string;
  questions: QuizQuestion[];
  questionCount: number;
}

export interface QuizJsonParseResult {
  lessons: ParsedQuizLessonDraft[];
  errors: string[];
  unitCount: number;
  totalQuestions: number;
}

export const QUIZ_JSON_TEMPLATE_STRING = `{
  "semester": "الفصل الأول",
  "grade": "الصف الخامس الابتدائي",
  "subject": "لغتي",
  "units": [
    {
      "unitOrder": 1,
      "unitTitle": "الوحدة الأولى: أخلاق وفضائل",
      "lessons": [
        {
          "lessonOrder": 1,
          "lessonTitle": "أخلاق المؤمن",
          "questions": [
            {
              "prompt": "ما جمع كلمة «كتاب» جمع تكسير؟",
              "options": ["كتّاب", "كتب", "كاتبون", "مكتبات"],
              "correctIndex": 1,
              "explanation": "جمع التكسير تتغير فيه صورة المفرد مثل كتاب ← كتب.",
              "skill": "جمع التكسير",
              "difficulty": "easy",
              "isNafis": true
            }
          ]
        },
        {
          "lessonOrder": 2,
          "lessonTitle": "الهمزة المتوسطة",
          "questions": [
            {
              "prompt": "تُكتب الهمزة المتوسطة على ألف إذا كانت مفتوحة وما قبلها:",
              "options": ["مكسور", "مضموم", "مفتوح أو ساكن صحيح", "مد بالياء"],
              "correctIndex": 2
            }
          ]
        }
      ]
    }
  ]
}`;

function hashStringHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}`;
}

export function buildDeterministicQuizLessonId(params: {
  semester: string;
  grade: string;
  subject: string;
  unitOrder: number;
  unitTitle: string;
  lessonOrder: number;
  lessonTitle: string;
}): string {
  const key = [
    params.semester,
    params.grade.trim(),
    params.subject.trim(),
    String(params.unitOrder),
    params.unitTitle.trim(),
    String(params.lessonOrder),
    params.lessonTitle.trim(),
  ].join('|');
  return `ql_${hashStringHex(key)}`;
}

function normalizeSemester(raw: unknown): 'first' | 'second' {
  const s = String(raw || '').trim().toLowerCase();
  if (
    s === 'second' ||
    s === '2' ||
    s.includes('ثاني') ||
    s.includes('ثانية') ||
    s.includes('ف2')
  ) {
    return 'second';
  }
  return 'first';
}

function normalizeArabicLoose(value: string): string {
  return value
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeGrade(raw: unknown): string {
  const text = String(raw || '').trim();
  if (!text) return '';
  const exact = normalizeGradeLabel(text);
  if (ALL_GRADES.includes(exact)) return exact;

  const loose = normalizeArabicLoose(text);
  const found = ALL_GRADES.find((g) => {
    const lg = normalizeArabicLoose(g);
    const shortG = lg.replace(/^الصف /, '');
    return lg === loose || shortG === loose;
  });
  return (found || exact).slice(0, FIELD_LIMITS.gradeMax);
}

function normalizeStage(raw: unknown, grade: string): 'primary' | 'prep' | 'secondary' {
  const inferred = getStageForGrade(grade)?.id;
  if (inferred === 'primary' || inferred === 'prep' || inferred === 'secondary') {
    return inferred;
  }
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'prep' || s.includes('متوسط') || s.includes('اعداد')) return 'prep';
  if (s === 'secondary' || s.includes('ثانو')) return 'secondary';
  return 'primary';
}

function sanitizeQuestions(
  rawQuestions: unknown,
  lessonLabel: string,
  errors: string[]
): QuizQuestion[] {
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    errors.push(`الدرس «${lessonLabel}» لا يحتوي على أسئلة صالحة.`);
    return [];
  }

  const clean: QuizQuestion[] = [];
  for (let i = 0; i < Math.min(rawQuestions.length, FIELD_LIMITS.quizMaxQuestionsPerLesson); i++) {
    const item = rawQuestions[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;

    const prompt = String(item.prompt ?? item.question ?? item.text ?? '')
      .trim()
      .slice(0, FIELD_LIMITS.quizPromptMax);
    if (prompt.length < 2) {
      errors.push(`سؤال رقم ${i + 1} في درس «${lessonLabel}» نصه فارغ أو قصير جداً.`);
      continue;
    }

    const rawOpts = Array.isArray(item.options ?? item.choices)
      ? ((item.options ?? item.choices) as unknown[])
      : [];
    const options = rawOpts
      .map((o) => String(o ?? '').trim().slice(0, 240))
      .filter((o) => o.length > 0)
      .slice(0, 6);

    if (options.length < 2) {
      errors.push(`سؤال رقم ${i + 1} في درس «${lessonLabel}» يحتاج على الأقل خيارين.`);
      continue;
    }

    let correctIndex = Number(item.correctIndex);
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) {
      if (item.correctNumber !== undefined) {
        const oneBased = Number(item.correctNumber) - 1;
        if (Number.isInteger(oneBased) && oneBased >= 0 && oneBased < options.length) {
          correctIndex = oneBased;
        }
      }
    }
    if (
      (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) &&
      typeof item.correctAnswer === 'string'
    ) {
      const idx = options.findIndex(
        (o) => normalizeArabicLoose(o) === normalizeArabicLoose(item.correctAnswer as string)
      );
      if (idx >= 0) correctIndex = idx;
    }

    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) {
      errors.push(
        `سؤال رقم ${i + 1} في درس «${lessonLabel}» قيمة correctIndex غير صالحة (يجب أن تكون بين 0 و ${options.length - 1}).`
      );
      continue;
    }

    const explanationRaw = String(item.explanation ?? '').trim().slice(0, FIELD_LIMITS.quizExplanationMax);
    const skillRaw = String(item.skill ?? '').trim().slice(0, FIELD_LIMITS.quizSkillMax);
    const diffRaw = String(item.difficulty ?? '').trim().toLowerCase();
    const difficulty =
      diffRaw === 'easy' || diffRaw === 'سهل'
        ? 'easy'
        : diffRaw === 'hard' || diffRaw === 'صعب'
        ? 'hard'
        : diffRaw === 'medium' || diffRaw === 'متوسط'
        ? 'medium'
        : undefined;
    const isNafis = item.isNafis === true || item.isNafis === 'true';

    const qObj: QuizQuestion = {
      prompt,
      options,
      correctIndex,
      ...(explanationRaw ? { explanation: explanationRaw } : {}),
      ...(skillRaw ? { skill: skillRaw } : {}),
      ...(difficulty ? { difficulty } : {}),
      ...(isNafis ? { isNafis: true } : {}),
    };

    clean.push(qObj);
  }

  return clean;
}

export function parseQuizJsonInput(rawJsonText: string): QuizJsonParseResult {
  const trimmed = rawJsonText.trim();
  if (!trimmed) {
    return { lessons: [], errors: [], unitCount: 0, totalQuestions: 0 };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      lessons: [],
      errors: ['صيغة JSON غير مكتملة أو تحتوي على خطأ نحوي (تأكد من الأقواس والفواصل).'],
      unitCount: 0,
      totalQuestions: 0,
    };
  }

  const errors: string[] = [];
  const lessonsMap = new Map<string, ParsedQuizLessonDraft>();

  const pushLesson = (params: {
    semester: 'first' | 'second';
    stage?: unknown;
    grade: string;
    subject: string;
    unitOrder: number;
    unitTitle: string;
    lessonOrder: number;
    lessonTitle: string;
    rawQuestions: unknown;
  }) => {
    const grade = normalizeGrade(params.grade);
    const subject = params.subject.trim().slice(0, FIELD_LIMITS.subjectMax);
    const unitTitle = params.unitTitle.trim().slice(0, FIELD_LIMITS.quizUnitTitleMax);
    const lessonTitle = params.lessonTitle.trim().slice(0, FIELD_LIMITS.quizLessonTitleMax);

    if (grade.length < 2) {
      errors.push(`اسم الصف مفقود للدرس «${lessonTitle || 'بدون اسم'}».`);
      return;
    }
    if (subject.length < 2) {
      errors.push(`اسم المادة مفقود للدرس «${lessonTitle || 'بدون اسم'}».`);
      return;
    }
    if (unitTitle.length < 2) {
      errors.push(`عنوان الوحدة مفقود للدرس «${lessonTitle || 'بدون اسم'}».`);
      return;
    }
    if (lessonTitle.length < 2) {
      errors.push(`عنوان أحد الدروس في «${unitTitle}» مفقود أو قصير.`);
      return;
    }

    const stage = normalizeStage(params.stage, grade);
    const unitOrder = Math.max(1, Math.min(100, Math.round(params.unitOrder || 1)));
    const lessonOrder = Math.max(1, Math.min(200, Math.round(params.lessonOrder || 1)));

    const questions = sanitizeQuestions(params.rawQuestions, lessonTitle, errors);
    if (questions.length === 0) return;

    const id = buildDeterministicQuizLessonId({
      semester: params.semester,
      grade,
      subject,
      unitOrder,
      unitTitle,
      lessonOrder,
      lessonTitle,
    });

    lessonsMap.set(id, {
      id,
      semester: params.semester,
      stage,
      grade,
      subject,
      unitOrder,
      unitTitle,
      lessonOrder,
      lessonTitle,
      questions,
      questionCount: questions.length,
    });
  };

  const processPackage = (pkg: Record<string, unknown>, defaultIndex: number) => {
    const pkgSemester = normalizeSemester(pkg.semester);
    const pkgGrade = String(pkg.grade ?? '');
    const pkgStage = pkg.stage;
    const pkgSubject = String(pkg.subject ?? '');

    // Case A: Package has `units: [...]`
    if (Array.isArray(pkg.units)) {
      pkg.units.forEach((unitRaw, uIdx) => {
        if (!unitRaw || typeof unitRaw !== 'object') return;
        const unit = unitRaw as Record<string, unknown>;
        const unitSemester = unit.semester !== undefined ? normalizeSemester(unit.semester) : pkgSemester;
        const unitGrade = String(unit.grade ?? pkgGrade);
        const unitStage = unit.stage ?? pkgStage;
        const unitSubject = String(unit.subject ?? pkgSubject);
        const unitOrder = Number(unit.unitOrder ?? unit.unitNumber ?? unit.order ?? uIdx + 1);
        const unitTitle = String(unit.unitTitle ?? unit.title ?? `الوحدة ${unitOrder}`);

        if (Array.isArray(unit.lessons)) {
          unit.lessons.forEach((lessonRaw, lIdx) => {
            if (!lessonRaw || typeof lessonRaw !== 'object') return;
            const lesson = lessonRaw as Record<string, unknown>;
            const lessonOrder = Number(lesson.lessonOrder ?? lesson.lessonNumber ?? lesson.order ?? lIdx + 1);
            const lessonTitle = String(lesson.lessonTitle ?? lesson.title ?? `الدرس ${lessonOrder}`);
            pushLesson({
              semester: lesson.semester !== undefined ? normalizeSemester(lesson.semester) : unitSemester,
              stage: lesson.stage ?? unitStage,
              grade: String(lesson.grade ?? unitGrade),
              subject: String(lesson.subject ?? unitSubject),
              unitOrder,
              unitTitle,
              lessonOrder,
              lessonTitle,
              rawQuestions: lesson.questions,
            });
          });
        }
      });
      return;
    }

    // Case B: Package directly has `lessons: [...]` with `unitTitle`
    if (Array.isArray(pkg.lessons)) {
      const unitOrder = Number(pkg.unitOrder ?? pkg.unitNumber ?? pkg.order ?? defaultIndex + 1);
      const unitTitle = String(pkg.unitTitle ?? pkg.title ?? `الوحدة ${unitOrder}`);
      pkg.lessons.forEach((lessonRaw, lIdx) => {
        if (!lessonRaw || typeof lessonRaw !== 'object') return;
        const lesson = lessonRaw as Record<string, unknown>;
        const lessonOrder = Number(lesson.lessonOrder ?? lesson.lessonNumber ?? lesson.order ?? lIdx + 1);
        const lessonTitle = String(lesson.lessonTitle ?? lesson.title ?? `الدرس ${lessonOrder}`);
        pushLesson({
          semester: lesson.semester !== undefined ? normalizeSemester(lesson.semester) : pkgSemester,
          stage: lesson.stage ?? pkgStage,
          grade: String(lesson.grade ?? pkgGrade),
          subject: String(lesson.subject ?? pkgSubject),
          unitOrder: Number(lesson.unitOrder ?? lesson.unitNumber ?? unitOrder),
          unitTitle: String(lesson.unitTitle ?? unitTitle),
          lessonOrder,
          lessonTitle,
          rawQuestions: lesson.questions,
        });
      });
      return;
    }

    // Case C: Single flat lesson object
    if (Array.isArray(pkg.questions)) {
      pushLesson({
        semester: pkgSemester,
        stage: pkgStage,
        grade: pkgGrade,
        subject: pkgSubject,
        unitOrder: Number(pkg.unitOrder ?? pkg.unitNumber ?? 1),
        unitTitle: String(pkg.unitTitle ?? 'الوحدة الأولى'),
        lessonOrder: Number(pkg.lessonOrder ?? pkg.lessonNumber ?? pkg.order ?? defaultIndex + 1),
        lessonTitle: String(pkg.lessonTitle ?? pkg.title ?? `الدرس ${defaultIndex + 1}`),
        rawQuestions: pkg.questions,
      });
      return;
    }

    errors.push('لم يتم العثور على "units" أو "lessons" داخل ملف JSON.');
  };

  if (Array.isArray(parsed)) {
    parsed.forEach((item, idx) => {
      if (item && typeof item === 'object') {
        processPackage(item as Record<string, unknown>, idx);
      }
    });
  } else if (parsed && typeof parsed === 'object') {
    processPackage(parsed as Record<string, unknown>, 0);
  } else {
    errors.push('يجب أن يكون الملف بصيغة كائن JSON أو مصفوفة.');
  }

  const lessons = Array.from(lessonsMap.values()).sort((a, b) => {
    if (a.unitOrder !== b.unitOrder) return a.unitOrder - b.unitOrder;
    return a.lessonOrder - b.lessonOrder;
  });

  const unitKeys = new Set(
    lessons.map((l) => `${l.semester}|${l.grade}|${l.subject}|${l.unitOrder}|${l.unitTitle}`)
  );
  const totalQuestions = lessons.reduce((sum, l) => sum + l.questionCount, 0);

  return {
    lessons,
    errors,
    unitCount: unitKeys.size,
    totalQuestions,
  };
}
