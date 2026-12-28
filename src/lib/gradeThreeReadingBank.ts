import type { QuizLesson } from '../types';
import { parseQuizJsonInput } from './quizJsonParser';

const BANK_PATH = `${import.meta.env.BASE_URL}quiz/lughati-grade3-term1-reading-v1.json`;
const LESSON_PREFIX = 'reading-grade3-term1-';

export const isGradeThreeReadingLessonId = (id: string) => id.startsWith(LESSON_PREFIX);

export function parseGradeThreeReading(raw: string) {
  const result = parseQuizJsonInput(raw);
  // The bank grows over time (it now holds ten questions per lesson), so validate the
  // shape that matters - grade, subject, semester and that every lesson has questions -
  // instead of pinning the old lesson and question counts.
  if (
    result.errors.length || result.lessons.length === 0 ||
    result.lessons.some((lesson) =>
      lesson.grade !== 'الصف الثالث الابتدائي' || lesson.subject !== 'لغتي' ||
      lesson.semester !== 'first' || lesson.questions.length === 0)
  ) throw new Error('Unexpected reading practice file');
  return result.lessons;
}


export async function loadGradeThreeReadingBank(signal: AbortSignal): Promise<QuizLesson[]> {
  const response = await fetch(BANK_PATH, { signal });
  if (!response.ok) throw new Error('Reading question bank unavailable');
  const lessons = parseGradeThreeReading(await response.text());
  return lessons.map((lesson) => ({
    ...lesson,
    id: `${LESSON_PREFIX}${lesson.unitOrder}-${lesson.lessonOrder}`,
    isPublished: true,
    ownerUid: 'bundled-reading',
  }));
}
