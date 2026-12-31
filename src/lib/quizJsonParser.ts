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
      "unitTitle": "الوحدة الأولى: (اكتب اسم الوحدة الأولى)",
      "lessons": [
        {
          "lessonOrder": 1,
          "lessonTitle": "(اكتب اسم الدرس الأول)",
          "questions": [
            {
              "prompt": "اكتب نص السؤال هنا؟",
              "options": ["الخيار الأول", "الخيار الثاني", "الخيار الثالث", "الخيار الرابع"],
              "correctIndex": 1,
              "explanation": "شرح مختصر للإجابة الصحيحة (اختياري).",
              "skill": "اسم المهارة (اختياري)",
              "difficulty": "easy"
            }
          ]
        }
      ]
    },
    {
      "unitOrder": 2,
      "unitTitle": "الوحدة الثانية: (اكتب اسم الوحدة الثانية)",
      "lessons": [
        {
          "lessonOrder": 1,
          "lessonTitle": "(اكتب اسم الدرس في الوحدة الثانية)",
          "questions": [
            {
              "prompt": "اكتب نص السؤال الثاني هنا؟",
              "options": ["الخيار الأول", "الخيار الثاني", "الخيار الثالث", "الخيار الرابع"],
              "correctIndex": 0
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
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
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

    const isWritten =
      item.type === 'written' ||
      (item.type === undefined &&
        !Array.isArray(item.options ?? item.choices) &&
        typeof (item.modelAnswer ?? item.answer ?? item.explanation) === 'string');

    if (isWritten) {
      const modelAnswer = String(item.modelAnswer ?? item.answer ?? item.explanation ?? '')
        .trim()
        .slice(0, 600);
      if (modelAnswer.length < 2) {
        errors.push(`سؤال مقالي رقم ${i + 1} في درس «${lessonLabel}» يحتاج إجابة نموذجية.`);
        continue;
      }
      const hintRaw = String(item.hint ?? '').trim().slice(0, 200);
      const wSkill = String(item.skill ?? '').trim().slice(0, FIELD_LIMITS.quizSkillMax);
      const wDiffRaw = String(item.difficulty ?? '').trim().toLowerCase();
      const wDifficulty =
        wDiffRaw === 'easy' || wDiffRaw === 'سهل'
          ? 'easy'
          : wDiffRaw === 'hard' || wDiffRaw === 'صعب'
          ? 'hard'
          : wDiffRaw === 'medium' || wDiffRaw === 'متوسط'
          ? 'medium'
          : undefined;
      clean.push({
        prompt,
        options: [],
        correctIndex: -1,
        type: 'written',
        modelAnswer,
        ...(hintRaw ? { hint: hintRaw } : {}),
        ...(wSkill ? { skill: wSkill } : {}),
        ...(wDifficulty ? { difficulty: wDifficulty } : {}),
        ...(item.isNafis === true || item.isNafis === 'true' ? { isNafis: true } : {}),
      });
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
      type: 'mcq',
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
    if (t.includes('تهيئه') || t.includes('تمهيد') || t.includes('مراجعه المكتسبات')) return 1;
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

  const resolveLessonQuestions = (obj: Record<string, unknown>): unknown => {
    return obj.questions ?? obj.items ?? obj.quiz ?? obj['الأسئلة'] ?? obj['اسئلة'];
  };

  const resolveLessonUnitMeta = (
    lesson: Record<string, unknown>,
    fallbackOrder: number,
    fallbackTitle: string
  ): { unitOrder: number; unitTitle: string } => {
    const rawUnitTitle = pickString(lesson, [
      'unitTitle',
      'unit_title',
      'unitName',
      'unit_name',
      'unit',
      'chapterTitle',
      'chapter_title',
      'chapter',
      'section',
      'الوحدة',
    ]);
    const numericUnit =
      typeof lesson.unit === 'number' && Number.isFinite(lesson.unit) && lesson.unit >= 1
        ? Math.round(lesson.unit)
        : undefined;
    const explicitOrder = pickPositiveInt(
      lesson,
      ['unitOrder', 'unit_order', 'unitNumber', 'unit_number', 'chapterOrder', 'رقم_الوحدة'],
      numericUnit || 0
    );

    if (rawUnitTitle) {
      const inferred = inferUnitOrderFromTitle(rawUnitTitle, explicitOrder || fallbackOrder);
      return {
        unitOrder: explicitOrder || inferred,
        unitTitle: rawUnitTitle,
      };
    }

    if (explicitOrder >= 1) {
      return {
        unitOrder: explicitOrder,
        unitTitle:
          explicitOrder === fallbackOrder && fallbackTitle !== 'دروس عامة'
            ? fallbackTitle
            : `الوحدة ${explicitOrder}`,
      };
    }

    return {
      unitOrder: fallbackOrder,
      unitTitle: fallbackTitle,
    };
  };

  const processPackage = (pkg: Record<string, unknown>, defaultIndex: number) => {
    const pkgSemester = normalizeSemester(pkg.semester ?? pkg.term ?? pkg['الفصل']);
    const pkgGrade = pickString(pkg, ['grade', 'gradeLevel', 'class', 'الصف']);
    const pkgStage = pkg.stage ?? pkg['المرحلة'];
    const pkgSubject = pickString(pkg, ['subject', 'course', 'material', 'المادة']);

    const rawUnitsContainer =
      pkg.units ?? pkg.chapters ?? pkg.sections ?? pkg['الوحدات'];

    // Case A1: Package has `units: [...]` (or chapters/sections/الوحدات) as array
    if (Array.isArray(rawUnitsContainer)) {
      rawUnitsContainer.forEach((unitRaw, uIdx) => {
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
          'chapter_title',
          'chapter',
          'section',
          'title',
          'name',
          'الوحدة',
        ]);
        const unitOrder = pickPositiveInt(
          unit,
          ['unitOrder', 'unit_order', 'unitNumber', 'unit_number', 'chapterOrder', 'order', 'رقم_الوحدة'],
          rawUnitTitle ? inferUnitOrderFromTitle(rawUnitTitle, uIdx + 1) : uIdx + 1
        );
        const unitTitle = rawUnitTitle || `الوحدة ${unitOrder}`;

        const unitLessons =
          unit.lessons ?? unit.topics ?? unit['الدروس'];
        if (Array.isArray(unitLessons)) {
          unitLessons.forEach((lessonRaw, lIdx) => {
            if (!lessonRaw || typeof lessonRaw !== 'object') return;
            const lesson = lessonRaw as Record<string, unknown>;
            const unitMeta = resolveLessonUnitMeta(lesson, unitOrder, unitTitle);
            const lessonOrder = pickPositiveInt(
              lesson,
              ['lessonOrder', 'lesson_order', 'lessonNumber', 'lesson_number', 'order', 'رقم_الدرس'],
              lIdx + 1
            );
            const lessonTitle =
              pickString(lesson, [
                'lessonTitle',
                'lesson_title',
                'lessonName',
                'lesson_name',
                'title',
                'name',
                'lesson',
                'الدرس',
              ]) || `الدرس ${lessonOrder}`;
            pushLesson({
              semester:
                lesson.semester !== undefined ? normalizeSemester(lesson.semester) : unitSemester,
              stage: lesson.stage ?? unitStage,
              grade: pickString(lesson, ['grade', 'الصف']) || unitGrade,
              subject: pickString(lesson, ['subject', 'المادة']) || unitSubject,
              unitOrder: unitMeta.unitOrder,
              unitTitle: unitMeta.unitTitle,
              lessonOrder,
              lessonTitle,
              rawQuestions: resolveLessonQuestions(lesson),
            });
          });
        }
      });
      return;
    }

    // Case A2: Package has `units: { "الوحدة الأولى": [...], "الوحدة الثانية": [...] }` as object map
    if (rawUnitsContainer && typeof rawUnitsContainer === 'object' && !Array.isArray(rawUnitsContainer)) {
      const entries = Object.entries(rawUnitsContainer as Record<string, unknown>);
      entries.forEach(([unitKey, unitLessonsRaw], uIdx) => {
        const unitOrder = inferUnitOrderFromTitle(unitKey, uIdx + 1);
        const unitTitle = unitKey.trim() || `الوحدة ${unitOrder}`;
        const list = Array.isArray(unitLessonsRaw)
          ? unitLessonsRaw
          : unitLessonsRaw &&
            typeof unitLessonsRaw === 'object' &&
            Array.isArray((unitLessonsRaw as Record<string, unknown>).lessons)
          ? ((unitLessonsRaw as Record<string, unknown>).lessons as unknown[])
          : [];
        list.forEach((lessonRaw, lIdx) => {
          if (!lessonRaw || typeof lessonRaw !== 'object') return;
          const lesson = lessonRaw as Record<string, unknown>;
          const lessonOrder = pickPositiveInt(
            lesson,
            ['lessonOrder', 'lesson_order', 'lessonNumber', 'lesson_number', 'order', 'رقم_الدرس'],
            lIdx + 1
          );
          const lessonTitle =
            pickString(lesson, [
              'lessonTitle',
              'lesson_title',
              'lessonName',
              'lesson_name',
              'title',
              'name',
              'lesson',
              'الدرس',
            ]) || `الدرس ${lessonOrder}`;
          pushLesson({
            semester:
              lesson.semester !== undefined ? normalizeSemester(lesson.semester) : pkgSemester,
            stage: lesson.stage ?? pkgStage,
            grade: pickString(lesson, ['grade', 'الصف']) || pkgGrade,
            subject: pickString(lesson, ['subject', 'المادة']) || pkgSubject,
            unitOrder,
            unitTitle,
            lessonOrder,
            lessonTitle,
            rawQuestions: resolveLessonQuestions(lesson),
          });
        });
      });
      return;
    }

    // Case B: Package directly has `lessons: [...]` (supports per-lesson unitTitle / numeric unit)
    const rawPkgLessons = pkg.lessons ?? pkg.topics ?? pkg['الدروس'];
    if (Array.isArray(rawPkgLessons)) {
      const pkgRawUnitTitle = pickString(pkg, [
        'unitTitle',
        'unit_title',
        'unitName',
        'unit_name',
        'unit',
        'chapterTitle',
        'chapter_title',
        'chapter',
        'section',
        'title',
        'الوحدة',
      ]);
      const pkgUnitOrder = pickPositiveInt(
        pkg,
        ['unitOrder', 'unit_order', 'unitNumber', 'unit_number', 'order', 'رقم_الوحدة'],
        pkgRawUnitTitle ? inferUnitOrderFromTitle(pkgRawUnitTitle, defaultIndex + 1) : defaultIndex + 1
      );
      const pkgUnitTitle = pkgRawUnitTitle || 'دروس عامة';

      rawPkgLessons.forEach((lessonRaw, lIdx) => {
        if (!lessonRaw || typeof lessonRaw !== 'object') return;
        const lesson = lessonRaw as Record<string, unknown>;
        const unitMeta = resolveLessonUnitMeta(lesson, pkgUnitOrder, pkgUnitTitle);
        const lessonOrder = pickPositiveInt(
          lesson,
          ['lessonOrder', 'lesson_order', 'lessonNumber', 'lesson_number', 'order', 'رقم_الدرس'],
          lIdx + 1
        );
        const lessonTitle =
          pickString(lesson, [
            'lessonTitle',
            'lesson_title',
            'lessonName',
            'lesson_name',
            'title',
            'name',
            'lesson',
            'الدرس',
          ]) || `الدرس ${lessonOrder}`;
        pushLesson({
          semester:
            lesson.semester !== undefined ? normalizeSemester(lesson.semester) : pkgSemester,
          stage: lesson.stage ?? pkgStage,
          grade: pickString(lesson, ['grade', 'الصف']) || pkgGrade,
          subject: pickString(lesson, ['subject', 'المادة']) || pkgSubject,
          unitOrder: unitMeta.unitOrder,
          unitTitle: unitMeta.unitTitle,
          lessonOrder,
          lessonTitle,
          rawQuestions: resolveLessonQuestions(lesson),
        });
      });
      return;
    }

    // Case C: Single flat lesson object
    const flatQuestions = resolveLessonQuestions(pkg);
    if (Array.isArray(flatQuestions)) {
      const unitMeta = resolveLessonUnitMeta(pkg, 1, 'دروس عامة');
      pushLesson({
        semester: pkgSemester,
        stage: pkgStage,
        grade: pkgGrade,
        subject: pkgSubject,
        unitOrder: unitMeta.unitOrder,
        unitTitle: unitMeta.unitTitle,
        lessonOrder: pickPositiveInt(
          pkg,
          ['lessonOrder', 'lesson_order', 'lessonNumber', 'lesson_number', 'order', 'رقم_الدرس'],
          defaultIndex + 1
        ),
        lessonTitle:
          pickString(pkg, [
            'lessonTitle',
            'lesson_title',
            'lessonName',
            'lesson_name',
            'title',
            'name',
            'lesson',
            'الدرس',
          ]) || `الدرس ${defaultIndex + 1}`,
        rawQuestions: flatQuestions,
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
