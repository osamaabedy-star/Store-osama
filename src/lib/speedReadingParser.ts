import {
  ALL_GRADES,
  FIELD_LIMITS,
  getStageForGrade,
  normalizeGradeLabel,
  type QuizQuestion,
} from '../types';

export interface ParsedSpeedReadingDraft {
  id: string;
  semester: 'first' | 'second';
  stage: 'primary' | 'prep' | 'secondary';
  grade: string;
  subject: string;
  unitOrder: number;
  unitTitle: string;
  lessonOrder: number;
  lessonTitle: string;
  passage: string;
  wordCount: number;
  targetWpm: number;
  questions: QuizQuestion[];
  questionCount: number;
}

export interface SpeedReadingJsonParseResult {
  lessons: ParsedSpeedReadingDraft[];
  errors: string[];
  unitCount: number;
  totalQuestions: number;
}

export const SPEED_READING_JSON_TEMPLATE_STRING = `{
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
          "lessonTitle": "قيمة الأمانة",
          "targetWpm": 110,
          "passage": "الأمانة خلق عظيم يتحلى به الإنسان الصادق في أقواله وأفعاله. وهي سبب في نشر الثقة والمحبة بين أفراد المجتمع، وبها تُصان الحقوق وتزدهر الأوطان. عندما يلتزم الطالب بالأمانة في أداء واجباته وقول الحقيقة، يكسب احترام معلميه وزملائه ويشعر بالرضا عن نفسه.",
          "questions": [
            {
              "prompt": "ما الفكرة الرئيسة للنص؟",
              "options": ["أهمية الرياضة", "فضل الأمانة وأثرها في المجتمع", "رحلة إلى البحر", "فوائد النوم المبكر"],
              "correctIndex": 1,
              "skill": "الفكرة الرئيسة",
              "explanation": "النص يتحدث عن خلق الأمانة وأثرها في الثقة والمحبة بين أفراد المجتمع."
            },
            {
              "prompt": "ماذا يكسب الطالب عند التزامه بالأمانة؟",
              "options": ["الكسل", "احترام معلميه وزملائه", "ضياع الوقت", "تأخير الواجبات"],
              "correctIndex": 1,
              "skill": "استرجاع المعلومات"
            }
          ]
        }
      ]
    }
  ]
}`;

export function countArabicWords(text: string): number {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 0;
  return clean.split(' ').filter((w) => w.replace(/[،.؟!:؛«»()"'\-—]/g, '').length > 0).length;
}

export function getDefaultTargetWpmForGrade(grade: string): number {
  const g = normalizeGradeLabel(grade);
  if (g.includes('الأول الابتدائي')) return 45;
  if (g.includes('الثاني الابتدائي')) return 60;
  if (g.includes('الثالث الابتدائي')) return 80;
  if (g.includes('الرابع الابتدائي')) return 95;
  if (g.includes('الخامس الابتدائي')) return 110;
  if (g.includes('السادس الابتدائي')) return 125;
  if (g.includes('المتوسط')) return 145;
  if (g.includes('الثانوي')) return 170;
  return 110;
}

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

export function buildDeterministicSpeedReadingId(params: {
  semester: string;
  grade: string;
  subject: string;
  unitOrder: number;
  unitTitle: string;
  lessonOrder: number;
  lessonTitle: string;
}): string {
  const key = [
    'sr',
    params.semester,
    params.grade.trim(),
    params.subject.trim(),
    String(params.unitOrder),
    params.unitTitle.trim(),
    String(params.lessonOrder),
    params.lessonTitle.trim(),
  ].join('|');
  return `sr_${hashStringHex(key)}`;
}

function normalizeSemester(raw: unknown): 'first' | 'second' {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'second' || s === '2' || s.includes('ثاني') || s.includes('ثانية') || s.includes('ف2')) {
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
    return lg === loose || lg.replace(/^الصف /, '') === loose;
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

function sanitizeComprehensionQuestions(
  rawQuestions: unknown,
  lessonLabel: string,
  errors: string[]
): QuizQuestion[] {
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    errors.push(`نص «${lessonLabel}» يحتاج سؤال فهم واحد على الأقل.`);
    return [];
  }

  const clean: QuizQuestion[] = [];
  for (let i = 0; i < Math.min(rawQuestions.length, FIELD_LIMITS.readingMaxQuestionsPerLesson); i++) {
    const item = rawQuestions[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;

    const prompt = String(item.prompt ?? item.question ?? item.text ?? '')
      .trim()
      .slice(0, FIELD_LIMITS.quizPromptMax);
    if (prompt.length < 2) {
      errors.push(`سؤال رقم ${i + 1} في نص «${lessonLabel}» نصه فارغ أو قصير.`);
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
      errors.push(`سؤال رقم ${i + 1} في نص «${lessonLabel}» يحتاج خيارين على الأقل.`);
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
      errors.push(`سؤال رقم ${i + 1} في نص «${lessonLabel}» قيمة correctIndex غير صالحة.`);
      continue;
    }

    const explanationRaw = String(item.explanation ?? '').trim().slice(0, FIELD_LIMITS.quizExplanationMax);
    const skillRaw = String(item.skill ?? '').trim().slice(0, FIELD_LIMITS.quizSkillMax);
    const isNafis = item.isNafis === true || item.isNafis === 'true';

    clean.push({
      prompt,
      options,
      correctIndex,
      ...(explanationRaw ? { explanation: explanationRaw } : {}),
      ...(skillRaw ? { skill: skillRaw } : {}),
      ...(isNafis ? { isNafis: true } : {}),
    });
  }

  return clean;
}

export function parseSpeedReadingJsonInput(rawJsonText: string): SpeedReadingJsonParseResult {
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
      errors: ['صيغة JSON غير مكتملة أو تحتوي على خطأ نحوي.'],
      unitCount: 0,
      totalQuestions: 0,
    };
  }

  const errors: string[] = [];
  const lessonsMap = new Map<string, ParsedSpeedReadingDraft>();

  const pushPassage = (params: {
    semester: 'first' | 'second';
    stage?: unknown;
    grade: string;
    subject: string;
    unitOrder: number;
    unitTitle: string;
    lessonOrder: number;
    lessonTitle: string;
    passage: string;
    targetWpm?: unknown;
    rawQuestions: unknown;
  }) => {
    const grade = normalizeGrade(params.grade);
    const subject = params.subject.trim().slice(0, FIELD_LIMITS.subjectMax);
    const unitTitle = params.unitTitle.trim().slice(0, FIELD_LIMITS.quizUnitTitleMax);
    const lessonTitle = params.lessonTitle.trim().slice(0, FIELD_LIMITS.quizLessonTitleMax);
    const passage = params.passage.trim().slice(0, FIELD_LIMITS.readingPassageMax);

    if (grade.length < 2) {
      errors.push(`اسم الصف مفقود لنص «${lessonTitle || 'بدون اسم'}».`);
      return;
    }
    if (subject.length < 2) {
      errors.push(`اسم المادة مفقود لنص «${lessonTitle || 'بدون اسم'}».`);
      return;
    }
    if (unitTitle.length < 2) {
      errors.push(`عنوان الوحدة مفقود لنص «${lessonTitle || 'بدون اسم'}».`);
      return;
    }
    if (lessonTitle.length < 2) {
      errors.push(`عنوان أحد النصوص في «${unitTitle}» مفقود.`);
      return;
    }
    if (passage.length < 10) {
      errors.push(`نص القراءة «${lessonTitle}» قصير جداً أو فارغ.`);
      return;
    }

    const questions = sanitizeComprehensionQuestions(params.rawQuestions, lessonTitle, errors);
    if (questions.length === 0) return;

    const stage = normalizeStage(params.stage, grade);
    const unitOrder = Math.max(1, Math.min(100, Math.round(params.unitOrder || 1)));
    const lessonOrder = Math.max(1, Math.min(200, Math.round(params.lessonOrder || 1)));
    const wordCount = Math.max(1, countArabicWords(passage));
    const rawWpm = Number(params.targetWpm);
    const targetWpm =
      Number.isFinite(rawWpm) && rawWpm >= 20 && rawWpm <= 600
        ? Math.round(rawWpm)
        : getDefaultTargetWpmForGrade(grade);

    const id = buildDeterministicSpeedReadingId({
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
      passage,
      wordCount,
      targetWpm,
      questions,
      questionCount: questions.length,
    });
  };

  const pickString = (obj: Record<string, unknown>, keys: string[]): string => {
    for (const k of keys) {
      const val = obj[k];
      if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    }
    return '';
  };

  const pickPositiveInt = (obj: Record<string, unknown>, keys: string[], fallback: number): number => {
    for (const k of keys) {
      const raw = obj[k];
      if (raw !== undefined && raw !== null && raw !== '') {
        const n = Number(raw);
        if (Number.isFinite(n) && n >= 1) return Math.round(n);
      }
    }
    return fallback;
  };

  const inferUnitOrderFromTitle = (title: string, fallback: number): number => {
    const t = normalizeArabicLoose(title);
    const digitMatch = t.match(/(\d+)/);
    if (digitMatch) {
      const n = Number(digitMatch[1]);
      if (n >= 1 && n <= 100) return n;
    }
    if (t.includes('الاولي') || t.includes('الاول')) return 1;
    if (t.includes('الثانيه') || t.includes('الثاني')) return 2;
    if (t.includes('الثالثه') || t.includes('الثالث')) return 3;
    if (t.includes('الرابعه') || t.includes('الرابع')) return 4;
    if (t.includes('الخامسه') || t.includes('الخامس')) return 5;
    if (t.includes('السادسه') || t.includes('السادس')) return 6;
    if (t.includes('السابعه') || t.includes('السابع')) return 7;
    if (t.includes('الثامنه') || t.includes('الثامن')) return 8;
    return fallback;
  };

  const processPackage = (pkg: Record<string, unknown>, defaultIndex: number) => {
    const pkgSemester = normalizeSemester(pkg.semester ?? pkg.term ?? pkg['الفصل']);
    const pkgGrade = pickString(pkg, ['grade', 'gradeLevel', 'class', 'الصف']);
    const pkgStage = pkg.stage ?? pkg['المرحلة'];
    const pkgSubject = pickString(pkg, ['subject', 'course', 'material', 'المادة']);

    if (Array.isArray(pkg.units)) {
      pkg.units.forEach((unitRaw, uIdx) => {
        if (!unitRaw || typeof unitRaw !== 'object') return;
        const unit = unitRaw as Record<string, unknown>;
        const unitSemester =
          unit.semester !== undefined ? normalizeSemester(unit.semester) : pkgSemester;
        const unitGrade = pickString(unit, ['grade', 'gradeLevel', 'class', 'الصف']) || pkgGrade;
        const unitStage = unit.stage ?? pkgStage;
        const unitSubject = pickString(unit, ['subject', 'course', 'المادة']) || pkgSubject;
        const rawUnitTitle = pickString(unit, [
          'unitTitle',
          'unit_title',
          'unitName',
          'unit_name',
          'unit',
          'chapterTitle',
          'chapter',
          'section',
          'title',
          'الوحدة',
        ]);
        const unitOrder = pickPositiveInt(
          unit,
          ['unitOrder', 'unit_order', 'unitNumber', 'unit_number', 'order', 'رقم_الوحدة'],
          rawUnitTitle ? inferUnitOrderFromTitle(rawUnitTitle, uIdx + 1) : uIdx + 1
        );
        const unitTitle = rawUnitTitle || `الوحدة ${unitOrder}`;

        if (Array.isArray(unit.lessons)) {
          unit.lessons.forEach((lessonRaw, lIdx) => {
            if (!lessonRaw || typeof lessonRaw !== 'object') return;
            const lesson = lessonRaw as Record<string, unknown>;
            const lessonUnitTitle = pickString(lesson, [
              'unitTitle',
              'unit_title',
              'unitName',
              'unit_name',
              'unit',
              'chapter',
              'الوحدة',
            ]);
            const resolvedUnitTitle = lessonUnitTitle || unitTitle;
            const resolvedUnitOrder = pickPositiveInt(
              lesson,
              ['unitOrder', 'unit_order', 'unitNumber', 'unit_number'],
              lessonUnitTitle ? inferUnitOrderFromTitle(lessonUnitTitle, unitOrder) : unitOrder
            );
            const lessonOrder = pickPositiveInt(
              lesson,
              ['lessonOrder', 'lesson_order', 'lessonNumber', 'lesson_number', 'order', 'رقم_الدرس'],
              lIdx + 1
            );
            const lessonTitle =
              pickString(lesson, ['lessonTitle', 'lesson_title', 'lessonName', 'lesson_name', 'title', 'lesson', 'الدرس']) ||
              `النص ${lessonOrder}`;
            pushPassage({
              semester:
                lesson.semester !== undefined ? normalizeSemester(lesson.semester) : unitSemester,
              stage: lesson.stage ?? unitStage,
              grade: pickString(lesson, ['grade', 'الصف']) || unitGrade,
              subject: pickString(lesson, ['subject', 'المادة']) || unitSubject,
              unitOrder: resolvedUnitOrder,
              unitTitle: resolvedUnitTitle,
              lessonOrder,
              lessonTitle,
              passage: String(lesson.passage ?? lesson.text ?? lesson.content ?? ''),
              targetWpm: lesson.targetWpm ?? unit.targetWpm ?? pkg.targetWpm,
              rawQuestions: lesson.questions,
            });
          });
        }
      });
      return;
    }

    if (Array.isArray(pkg.lessons)) {
      const pkgRawUnitTitle = pickString(pkg, [
        'unitTitle',
        'unit_title',
        'unitName',
        'unit_name',
        'unit',
        'chapterTitle',
        'chapter',
        'title',
        'الوحدة',
      ]);
      const pkgUnitOrder = pickPositiveInt(
        pkg,
        ['unitOrder', 'unit_order', 'unitNumber', 'unit_number', 'order', 'رقم_الوحدة'],
        pkgRawUnitTitle ? inferUnitOrderFromTitle(pkgRawUnitTitle, defaultIndex + 1) : defaultIndex + 1
      );
      const pkgUnitTitle = pkgRawUnitTitle || 'نصوص عامة';

      pkg.lessons.forEach((lessonRaw, lIdx) => {
        if (!lessonRaw || typeof lessonRaw !== 'object') return;
        const lesson = lessonRaw as Record<string, unknown>;
        const lessonUnitTitle = pickString(lesson, [
          'unitTitle',
          'unit_title',
          'unitName',
          'unit_name',
          'unit',
          'chapter',
          'الوحدة',
        ]);
        const resolvedUnitTitle = lessonUnitTitle || pkgUnitTitle;
        const resolvedUnitOrder = pickPositiveInt(
          lesson,
          ['unitOrder', 'unit_order', 'unitNumber', 'unit_number'],
          lessonUnitTitle ? inferUnitOrderFromTitle(lessonUnitTitle, pkgUnitOrder) : pkgUnitOrder
        );
        const lessonOrder = pickPositiveInt(
          lesson,
          ['lessonOrder', 'lesson_order', 'lessonNumber', 'lesson_number', 'order', 'رقم_الدرس'],
          lIdx + 1
        );
        const lessonTitle =
          pickString(lesson, ['lessonTitle', 'lesson_title', 'lessonName', 'lesson_name', 'title', 'lesson', 'الدرس']) ||
          `النص ${lessonOrder}`;
        pushPassage({
          semester:
            lesson.semester !== undefined ? normalizeSemester(lesson.semester) : pkgSemester,
          stage: lesson.stage ?? pkgStage,
          grade: pickString(lesson, ['grade', 'الصف']) || pkgGrade,
          subject: pickString(lesson, ['subject', 'المادة']) || pkgSubject,
          unitOrder: resolvedUnitOrder,
          unitTitle: resolvedUnitTitle,
          lessonOrder,
          lessonTitle,
          passage: String(lesson.passage ?? lesson.text ?? lesson.content ?? ''),
          targetWpm: lesson.targetWpm ?? pkg.targetWpm,
          rawQuestions: lesson.questions,
        });
      });
      return;
    }

    if (typeof (pkg.passage ?? pkg.text) === 'string' && Array.isArray(pkg.questions)) {
      const flatUnitTitle = pickString(pkg, [
        'unitTitle',
        'unit_title',
        'unitName',
        'unit_name',
        'unit',
        'chapterTitle',
        'chapter',
        'الوحدة',
      ]);
      const flatUnitOrder = pickPositiveInt(
        pkg,
        ['unitOrder', 'unit_order', 'unitNumber', 'unit_number', 'رقم_الوحدة'],
        flatUnitTitle ? inferUnitOrderFromTitle(flatUnitTitle, 1) : 1
      );
      pushPassage({
        semester: pkgSemester,
        stage: pkgStage,
        grade: pkgGrade,
        subject: pkgSubject,
        unitOrder: flatUnitOrder,
        unitTitle: flatUnitTitle || 'نصوص عامة',
        lessonOrder: pickPositiveInt(
          pkg,
          ['lessonOrder', 'lesson_order', 'lessonNumber', 'lesson_number', 'order', 'رقم_الدرس'],
          defaultIndex + 1
        ),
        lessonTitle:
          pickString(pkg, ['lessonTitle', 'lesson_title', 'lessonName', 'lesson_name', 'title', 'lesson', 'الدرس']) ||
          `النص ${defaultIndex + 1}`,
        passage: String(pkg.passage ?? pkg.text ?? ''),
        targetWpm: pkg.targetWpm,
        rawQuestions: pkg.questions,
      });
      return;
    }

    errors.push('لم يتم العثور على "units" أو "lessons" أو نص قرائي داخل ملف JSON.');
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

  return { lessons, errors, unitCount: unitKeys.size, totalQuestions };
}
