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

/**
 * Settings come from /api/store-settings, which reads the live document with a short
 * cache window, so a lock the owner flips in the dashboard reaches every visitor in
 * under a minute. The published snapshot is only the fallback for when that endpoint
 * cannot answer.
 */
async function readLiveSettings(): Promise<Partial<StoreSettings> | null> {
  try {
    const res = await fetch('/api/store-settings', { cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as { ok?: boolean; settings?: Partial<StoreSettings> };
    if (!body || body.ok !== true || !body.settings || typeof body.settings !== 'object') {
      return null;
    }
    return body.settings;
  } catch {
    return null;
  }
}

export async function loadStaticCatalog(): Promise<StaticCatalog> {
  const [notes, bundles, quizLessons, speedReadingLessons, published, live] = await Promise.all([
    readJson<StudyNote[]>('notes.json'),
    readJson<StoreBundle[]>('bundles.json'),
    readJson<QuizLesson[]>('quizLessons.json'),
    readJson<SpeedReadingLesson[]>('speedReadingLessons.json'),
    readJson<Partial<StoreSettings>>('settings.json'),
    readLiveSettings(),
  ]);
  const settings = live || (published && typeof published === 'object' ? published : null);
  return {
    notes: Array.isArray(notes) ? notes : [],
    bundles: Array.isArray(bundles) ? bundles : [],
    quizLessons: Array.isArray(quizLessons) ? quizLessons : [],
    speedReadingLessons: Array.isArray(speedReadingLessons) ? speedReadingLessons : [],
    settings,
  };
}
