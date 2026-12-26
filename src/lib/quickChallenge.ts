import { normalizeGradeLabel, type QuizLesson, type QuizQuestion } from '../types';

export const QUICK_CHALLENGE_SIZE = 5;
export const QUICK_CHALLENGE_LUGHATI_READING_TARGET = 3;
export const QUICK_CHALLENGE_LUGHATI_GRAMMAR_TARGET = 2;

const QUICK_CHALLENGE_PREV_STORAGE_KEY = 'osama_quick_challenge_prev_v1';

export type LughatiQuestionCategory = 'reading' | 'grammar' | 'other';

export interface QuickChallengeTaggedQuestion extends QuizQuestion {
  lessonId: string;
  lessonTitle: string;
  unitTitle: string;
}

export interface QuickChallengeSelectionResult {
  questions: QuickChallengeTaggedQuestion[];
  availableUniqueCount: number;
  isLughati: boolean;
  categoryCounts: {
    reading: number;
    grammar: number;
    other: number;
  };
  promptKeys: string[];
  /** Number of selected questions that were NOT in previousPromptKeys */
  freshCount: number;
}

interface CandidateItem {
  question: QuickChallengeTaggedQuestion;
  promptKey: string;
  skillKey: string;
  lughatiCategory: LughatiQuestionCategory;
  isSeen: boolean;
}

/**
 * Normalizes Arabic text for deduplication and explicit tag comparisons only.
 * Strips diacritics/tatweel, unifies hamza/taa-marbuta/alif-maqsura, removes
 * punctuation, and collapses whitespace.
 */
export function normalizeQuickChallengeText(raw: string): string {
  return String(raw || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizePromptKey(prompt: string): string {
  return normalizeQuickChallengeText(prompt);
}

export function isLughatiSubject(subject: string): boolean {
  return normalizeQuickChallengeText(subject) === 'لغتي';
}

export function getQuickChallengeScopeKey(
  semester: 'first' | 'second',
  grade: string,
  subject: string
): string {
  return `${semester}|${normalizeGradeLabel(grade)}|${normalizeQuickChallengeText(subject)}`;
}

// Explicit skill tag keywords ONLY (never applied to question prompt text).
const READING_TAG_KEYWORDS = [
  'فهم مقروء',
  'الفهم المقروء',
  'فهم قرائي',
  'الفهم القرائي',
  'استيعاب قرائي',
  'الاستيعاب القرائي',
  'استيعاب مقروء',
  'استيعاب المقروء',
  'الفهم والاستيعاب',
  'قراءه',
  'استراتيجيه القراءه',
  'بنيه النص',
  'عناصر القصه',
  'فهم النص',
  'تحليل النص',
].map(normalizeQuickChallengeText);

const GRAMMAR_TAG_KEYWORDS = [
  'قواعد',
  'تطبيق علي القواعد',
  'نحو',
  'صرف',
  'صرفي',
  'املاء',
  'همز',
  'تاء',
  'فاعل',
  'مفعول',
  'مبتدا',
  'خبر',
  'ناسخ',
  'نواسخ',
  'افعال',
  'فعل',
  'جمع',
  'جموع',
  'مثني',
  'مفرد',
  'جمله',
  'ميزان صرفي',
  'الميزان الصرفي',
  'اسم اله',
  'اسم الاله',
  'علامات فرعيه',
  'علامات اصليه',
  'اقسام الكلام',
  'الاسم والفعل',
  'اعراب',
  'حال',
  'نعت',
  'مضاف',
  'حرف جر',
  'مضارع',
  'ماضي',
  'امر',
  'توكيد',
  'بدل',
  'عطف',
  'استثناء',
  'مشتقات',
  'تثنيه',
  'مصدر',
  'تنوين',
  'الف لينه',
  'علامات الترقيم',
].map(normalizeQuickChallengeText);

/**
 * Classifies a question strictly by its existing `skill` tag in the bank.
 * Never inspects prompt text, options, explanations, or lesson titles.
 */
export function classifyLughatiSkillTag(skill?: string): LughatiQuestionCategory {
  const norm = normalizeQuickChallengeText(skill || '');
  if (!norm) return 'other';

  for (const kw of READING_TAG_KEYWORDS) {
    if (norm.includes(kw)) return 'reading';
  }
  for (const kw of GRAMMAR_TAG_KEYWORDS) {
    if (norm.includes(kw)) return 'grammar';
  }
  return 'other';
}

function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function filterScopedPublishedLessons(
  lessons: QuizLesson[],
  semester: 'first' | 'second',
  grade: string,
  subject: string
): QuizLesson[] {
  const normGrade = normalizeGradeLabel(grade);
  const normSubject = normalizeQuickChallengeText(subject);
  return lessons.filter(
    (l) =>
      l.isPublished === true &&
      l.semester === semester &&
      normalizeGradeLabel(l.grade) === normGrade &&
      normalizeQuickChallengeText(l.subject) === normSubject
  );
}

function buildUniqueScopedPool(
  scopedLessons: QuizLesson[],
  prevPromptSet: Set<string>,
  rng: () => number
): CandidateItem[] {
  const rawEntries: Array<{ lesson: QuizLesson; q: QuizQuestion }> = [];
  for (const lesson of scopedLessons) {
    for (const q of lesson.questions || []) {
      const promptKey = normalizePromptKey(q.prompt);
      if (!promptKey) continue;
      rawEntries.push({ lesson, q });
    }
  }

  // Shuffle raw entries before deduplicating so duplicate prompts across lessons
  // do not systematically favor a fixed lesson order.
  shuffleInPlace(rawEntries, rng);

  const seenPrompts = new Set<string>();
  const uniquePool: CandidateItem[] = [];

  for (const { lesson, q } of rawEntries) {
    const promptKey = normalizePromptKey(q.prompt);
    if (seenPrompts.has(promptKey)) continue;
    seenPrompts.add(promptKey);

    const skillKey = normalizeQuickChallengeText(q.skill || '') || '__untagged__';
    uniquePool.push({
      question: {
        ...q,
        lessonId: lesson.id,
        lessonTitle: lesson.lessonTitle,
        unitTitle: lesson.unitTitle,
      },
      promptKey,
      skillKey,
      lughatiCategory: classifyLughatiSkillTag(q.skill),
      isSeen: prevPromptSet.has(promptKey),
    });
  }

  return uniquePool;
}

/**
 * Picks up to `count` items from `pool` avoiding already-picked prompts,
 * preferring unseen prompts from previous attempts first, and greedily
 * balancing across lessons first and skills second.
 */
function pickDiversified(
  pool: CandidateItem[],
  count: number,
  pickedPromptKeys: Set<string>,
  lessonCounts: Map<string, number>,
  skillCounts: Map<string, number>,
  rng: () => number
): CandidateItem[] {
  if (count <= 0 || pool.length === 0) return [];

  const remaining = pool.filter((item) => !pickedPromptKeys.has(item.promptKey));
  const chosen: CandidateItem[] = [];

  while (chosen.length < count && remaining.length > 0) {
    // Prefer unseen questions whenever alternatives exist.
    const unseen = remaining.filter((item) => !item.isSeen);
    const tier = unseen.length > 0 ? unseen : remaining;

    // 1. Diversify across lessons (minimum picked count from that lesson).
    let minLessonCount = Infinity;
    for (const item of tier) {
      const c = lessonCounts.get(item.question.lessonId) || 0;
      if (c < minLessonCount) minLessonCount = c;
    }
    const lessonTied = tier.filter(
      (item) => (lessonCounts.get(item.question.lessonId) || 0) === minLessonCount
    );

    // 2. Diversify across skills (minimum picked count for that skill).
    let minSkillCount = Infinity;
    for (const item of lessonTied) {
      const c = skillCounts.get(item.skillKey) || 0;
      if (c < minSkillCount) minSkillCount = c;
    }
    const bestTied = lessonTied.filter(
      (item) => (skillCounts.get(item.skillKey) || 0) === minSkillCount
    );

    const pickIdx = Math.floor(rng() * bestTied.length);
    const picked = bestTied[pickIdx];

    chosen.push(picked);
    pickedPromptKeys.add(picked.promptKey);
    lessonCounts.set(
      picked.question.lessonId,
      (lessonCounts.get(picked.question.lessonId) || 0) + 1
    );
    skillCounts.set(picked.skillKey, (skillCounts.get(picked.skillKey) || 0) + 1);

    const remIdx = remaining.indexOf(picked);
    if (remIdx >= 0) remaining.splice(remIdx, 1);
  }

  return chosen;
}

export function countUniqueQuickChallengeQuestions(
  lessons: QuizLesson[],
  semester: 'first' | 'second',
  grade: string,
  subject: string
): number {
  const scoped = filterScopedPublishedLessons(lessons, semester, grade, subject);
  const seen = new Set<string>();
  for (const lesson of scoped) {
    for (const q of lesson.questions || []) {
      const key = normalizePromptKey(q.prompt);
      if (key) seen.add(key);
    }
  }
  return seen.size;
}

export function selectQuickChallengeQuestions(params: {
  lessons: QuizLesson[];
  semester: 'first' | 'second';
  grade: string;
  subject: string;
  targetCount?: number;
  previousPromptKeys?: Iterable<string>;
  rng?: () => number;
}): QuickChallengeSelectionResult {
  const {
    lessons,
    semester,
    grade,
    subject,
    targetCount = QUICK_CHALLENGE_SIZE,
    previousPromptKeys,
    rng = Math.random,
  } = params;

  const scopedLessons = filterScopedPublishedLessons(lessons, semester, grade, subject);
  const prevPromptSet = new Set<string>();
  if (previousPromptKeys) {
    for (const raw of previousPromptKeys) {
      const norm = normalizePromptKey(raw);
      if (norm) prevPromptSet.add(norm);
    }
  }

  const uniquePool = buildUniqueScopedPool(scopedLessons, prevPromptSet, rng);
  const lughati = isLughatiSubject(subject);

  if (uniquePool.length === 0) {
    return {
      questions: [],
      availableUniqueCount: 0,
      isLughati: lughati,
      categoryCounts: { reading: 0, grammar: 0, other: 0 },
      promptKeys: [],
      freshCount: 0,
    };
  }

  const maxToPick = Math.min(targetCount, uniquePool.length);
  const pickedPromptKeys = new Set<string>();
  const lessonCounts = new Map<string, number>();
  const skillCounts = new Map<string, number>();
  const selected: CandidateItem[] = [];

  if (lughati) {
    const unseenPool = uniquePool.filter((i) => !i.isSeen);
    const seenPool = uniquePool.filter((i) => i.isSeen);

    let readingPicked = 0;
    let grammarPicked = 0;

    // Pass 1: Prefer unseen questions from previous attempts while respecting
    // the 3 reading + 2 grammar target when existing bank tags allow.
    const unseenReading = pickDiversified(
      unseenPool.filter((i) => i.lughatiCategory === 'reading'),
      Math.min(QUICK_CHALLENGE_LUGHATI_READING_TARGET, maxToPick),
      pickedPromptKeys,
      lessonCounts,
      skillCounts,
      rng
    );
    selected.push(...unseenReading);
    readingPicked += unseenReading.length;

    const unseenGrammar = pickDiversified(
      unseenPool.filter((i) => i.lughatiCategory === 'grammar'),
      Math.min(
        QUICK_CHALLENGE_LUGHATI_GRAMMAR_TARGET,
        Math.max(0, maxToPick - selected.length)
      ),
      pickedPromptKeys,
      lessonCounts,
      skillCounts,
      rng
    );
    selected.push(...unseenGrammar);
    grammarPicked += unseenGrammar.length;

    // If unseen pool still has remaining alternatives, fill from unseen same-scope
    // questions before repeating any question from the previous attempt.
    if (selected.length < maxToPick && unseenPool.length > selected.length) {
      const unseenFill = pickDiversified(
        unseenPool,
        maxToPick - selected.length,
        pickedPromptKeys,
        lessonCounts,
        skillCounts,
        rng
      );
      selected.push(...unseenFill);
      for (const item of unseenFill) {
        if (item.lughatiCategory === 'reading') readingPicked += 1;
        else if (item.lughatiCategory === 'grammar') grammarPicked += 1;
      }
    }

    // Pass 2: Only if unseen questions were fewer than maxToPick, top up from
    // previously seen questions in the exact same scope (respecting 3R+2G targets).
    if (selected.length < maxToPick && seenPool.length > 0) {
      const seenReadingNeed = Math.min(
        Math.max(0, QUICK_CHALLENGE_LUGHATI_READING_TARGET - readingPicked),
        maxToPick - selected.length
      );
      if (seenReadingNeed > 0) {
        selected.push(
          ...pickDiversified(
            seenPool.filter((i) => i.lughatiCategory === 'reading'),
            seenReadingNeed,
            pickedPromptKeys,
            lessonCounts,
            skillCounts,
            rng
          )
        );
      }

      const seenGrammarNeed = Math.min(
        Math.max(0, QUICK_CHALLENGE_LUGHATI_GRAMMAR_TARGET - grammarPicked),
        maxToPick - selected.length
      );
      if (seenGrammarNeed > 0) {
        selected.push(
          ...pickDiversified(
            seenPool.filter((i) => i.lughatiCategory === 'grammar'),
            seenGrammarNeed,
            pickedPromptKeys,
            lessonCounts,
            skillCounts,
            rng
          )
        );
      }

      const finalShortage = maxToPick - selected.length;
      if (finalShortage > 0) {
        selected.push(
          ...pickDiversified(
            seenPool,
            finalShortage,
            pickedPromptKeys,
            lessonCounts,
            skillCounts,
            rng
          )
        );
      }
    }
  } else {
    selected.push(
      ...pickDiversified(
        uniquePool,
        maxToPick,
        pickedPromptKeys,
        lessonCounts,
        skillCounts,
        rng
      )
    );
  }

  // Shuffle final display order so categories/lessons are mixed naturally.
  shuffleInPlace(selected, rng);

  const categoryCounts = { reading: 0, grammar: 0, other: 0 };
  let freshCount = 0;
  for (const item of selected) {
    categoryCounts[item.lughatiCategory] += 1;
    if (!item.isSeen) freshCount += 1;
  }

  return {
    questions: selected.map((i) => i.question),
    availableUniqueCount: uniquePool.length,
    isLughati: lughati,
    categoryCounts,
    promptKeys: selected.map((i) => i.promptKey),
    freshCount,
  };
}

function readAllPrevMap(): Record<string, string[]> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(QUICK_CHALLENGE_PREV_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, string[]>;
  } catch {
    return {};
  }
}

export function loadPreviousQuickChallengeKeys(scopeKey: string): string[] {
  const map = readAllPrevMap();
  const list = map[scopeKey];
  return Array.isArray(list) ? list.filter((s) => typeof s === 'string') : [];
}

export function savePreviousQuickChallengeKeys(scopeKey: string, keys: string[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const map = readAllPrevMap();
    map[scopeKey] = Array.from(new Set(keys)).slice(0, 50);
    window.localStorage.setItem(QUICK_CHALLENGE_PREV_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}
