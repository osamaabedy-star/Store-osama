import type {
  QuizLesson,
  SpeedReadingLesson,
  StoreBundle,
  StoreSettings,
  StudyNote,
} from '../types';

/**
 * The storefront catalog is served from static files in public/catalog, captured from
 * Firestore by scripts/capture-catalog.mjs. Shoppers therefore never spend the daily
 * Firestore read quota to browse: the store keeps working after the quota runs out.
 * The admin panel still writes to Firestore, so a note or price edit needs a fresh
 * capture to show up in the storefront.
 */
export interface StaticCatalog {
  notes: StudyNote[];
  bundles: StoreBundle[];
  quizLessons: QuizLesson[];
  speedReadingLessons: SpeedReadingLesson[];
  settings: Partial<StoreSettings> | null;
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    const res = await fetch(`/catalog/${file}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function loadStaticCatalog(): Promise<StaticCatalog> {
  const [notes, bundles, quizLessons, speedReadingLessons, settings] = await Promise.all([
    readJson<StudyNote[]>('notes.json'),
    readJson<StoreBundle[]>('bundles.json'),
    readJson<QuizLesson[]>('quizLessons.json'),
    readJson<SpeedReadingLesson[]>('speedReadingLessons.json'),
    readJson<Partial<StoreSettings>>('settings.json'),
  ]);
  return {
    notes: Array.isArray(notes) ? notes : [],
    bundles: Array.isArray(bundles) ? bundles : [],
    quizLessons: Array.isArray(quizLessons) ? quizLessons : [],
    speedReadingLessons: Array.isArray(speedReadingLessons) ? speedReadingLessons : [],
    settings: settings && typeof settings === 'object' ? settings : null,
  };
}
