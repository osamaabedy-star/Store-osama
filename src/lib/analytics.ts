import { doc, increment, serverTimestamp, setDoc } from 'firebase/firestore';
import { ADMIN_EMAIL, db } from './firebase';

const EXCLUDE_DEVICE_KEY = 'osama_exclude_analytics_v1';
const UNIQUE_VISITOR_KEY = 'osama_unique_visited_v1';
const SESSION_VISIT_KEY = 'osama_visit_counted_v1';
const SESSION_NOTE_VIEWS_KEY = 'osama_viewed_notes_v1';

export function isDeviceExcludedFromAnalytics(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(EXCLUDE_DEVICE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDeviceExcludedFromAnalytics(excluded: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (excluded) {
      window.localStorage.setItem(EXCLUDE_DEVICE_KEY, '1');
    } else {
      window.localStorage.removeItem(EXCLUDE_DEVICE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function checkAndApplyNotrackParam(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('notrack') === '1') {
      setDeviceExcludedFromAnalytics(true);
      if (params.has('notrack')) {
        params.delete('notrack');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState(null, '', nextUrl);
        return true;
      }
    }
  } catch {
    // Ignore URL errors
  }
  return false;
}

const UNIQUE_DAY_KEY = 'osama_unique_day_v1';

export function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayAnalyticsDocId(): string {
  return `day_${getLocalDateKey()}`;
}

export async function recordStoreVisit(currentUserEmail?: string | null): Promise<void> {
  if (typeof window === 'undefined') return;
  if (currentUserEmail && currentUserEmail.toLowerCase() === ADMIN_EMAIL) {
    setDeviceExcludedFromAnalytics(true);
    return;
  }
  if (isDeviceExcludedFromAnalytics()) return;

  try {
    if (window.sessionStorage.getItem(SESSION_VISIT_KEY) === '1') return;
    window.sessionStorage.setItem(SESSION_VISIT_KEY, '1');
  } catch {
    // Continue even if sessionStorage is restricted
  }

  let isNewUnique = true;
  try {
    isNewUnique = window.localStorage.getItem(UNIQUE_VISITOR_KEY) !== '1';
  } catch {
    isNewUnique = false;
  }

  const todayKey = getLocalDateKey();
  const dayDocId = `day_${todayKey}`;
  let isNewDailyUnique = true;
  try {
    isNewDailyUnique = window.localStorage.getItem(UNIQUE_DAY_KEY) !== todayKey;
  } catch {
    isNewDailyUnique = false;
  }

  try {
    await Promise.all([
      setDoc(
        doc(db, 'storeAnalytics', 'main'),
        {
          visitCount: increment(1),
          uniqueVisitorCount: increment(isNewUnique ? 1 : 0),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ),
      setDoc(
        doc(db, 'storeAnalytics', dayDocId),
        {
          visitCount: increment(1),
          uniqueVisitorCount: increment(isNewDailyUnique ? 1 : 0),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ),
    ]);

    if (isNewUnique) {
      try {
        window.localStorage.setItem(UNIQUE_VISITOR_KEY, '1');
      } catch {
        // Ignore storage error
      }
    }
    if (isNewDailyUnique) {
      try {
        window.localStorage.setItem(UNIQUE_DAY_KEY, todayKey);
      } catch {
        // Ignore storage error
      }
    }
  } catch {
    // Analytics errors should never impact visitors
  }
}

const SESSION_QUIZ_VISIT_KEY = 'osama_quiz_visit_counted_v1';
const UNIQUE_QUIZ_KEY = 'osama_unique_quiz_v1';

/**
 * Counts one quiz-section visitor per browser session. The write goes through
 * /api/visits (Admin SDK) so it never depends on Firestore client rules or on
 * the store's read quota, and it costs a single write per session.
 */
export async function recordQuizVisit(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (isDeviceExcludedFromAnalytics()) return;

  try {
    if (window.sessionStorage.getItem(SESSION_QUIZ_VISIT_KEY) === '1') return;
    window.sessionStorage.setItem(SESSION_QUIZ_VISIT_KEY, '1');
  } catch {
    // Continue even if sessionStorage is restricted
  }

  let isNewUnique = false;
  try {
    isNewUnique = window.localStorage.getItem(UNIQUE_QUIZ_KEY) !== '1';
  } catch {
    isNewUnique = false;
  }

  try {
    const res = await fetch('/api/visits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ area: 'quiz', unique: isNewUnique }),
      keepalive: true,
    });
    if (!res.ok) return;
    if (isNewUnique) {
      try {
        window.localStorage.setItem(UNIQUE_QUIZ_KEY, '1');
      } catch {
        // Ignore storage error
      }
    }
  } catch {
    // Analytics errors should never impact visitors
  }
}

export async function recordNoteView(
  noteId: string,
  currentUserEmail?: string | null
): Promise<void> {
  if (typeof window === 'undefined') return;
  const cleanId = noteId.trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) return;

  if (currentUserEmail && currentUserEmail.toLowerCase() === ADMIN_EMAIL) {
    setDeviceExcludedFromAnalytics(true);
    return;
  }
  if (isDeviceExcludedFromAnalytics()) return;

  try {
    const raw = window.sessionStorage.getItem(SESSION_NOTE_VIEWS_KEY);
    const viewedList: string[] = raw ? JSON.parse(raw) : [];
    if (Array.isArray(viewedList) && viewedList.includes(cleanId)) return;
    const nextList = Array.isArray(viewedList) ? [...viewedList, cleanId].slice(-100) : [cleanId];
    window.sessionStorage.setItem(SESSION_NOTE_VIEWS_KEY, JSON.stringify(nextList));
  } catch {
    // Continue gracefully
  }

  try {
    await setDoc(
      doc(db, 'noteStats', cleanId),
      {
        downloadCount: increment(0),
        viewCount: increment(1),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Analytics errors should never impact visitors
  }
}

const APP_INSTALL_COUNTED_KEY = 'osama_app_install_counted_v1';
let appInstallAttemptedInSession = false;

export async function recordAppInstall(currentUserEmail?: string | null): Promise<void> {
  if (typeof window === 'undefined') return;
  if (appInstallAttemptedInSession) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const host = window.location.hostname.toLowerCase();
  const inIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();
  if (
    inIframe ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-') ||
    host === 'localhost' ||
    host === '127.0.0.1'
  ) {
    return;
  }

  if (currentUserEmail && currentUserEmail.toLowerCase() === ADMIN_EMAIL) {
    setDeviceExcludedFromAnalytics(true);
    return;
  }
  if (isDeviceExcludedFromAnalytics()) return;

  try {
    if (window.localStorage.getItem(APP_INSTALL_COUNTED_KEY) === '1') {
      appInstallAttemptedInSession = true;
      return;
    }
  } catch {
    // Continue even if localStorage read fails
  }

  appInstallAttemptedInSession = true;
  const dayDocId = getTodayAnalyticsDocId();

  try {
    await Promise.all([
      setDoc(
        doc(db, 'storeAnalytics', 'main'),
        {
          visitCount: increment(0),
          uniqueVisitorCount: increment(0),
          appInstallCount: increment(1),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ),
      setDoc(
        doc(db, 'storeAnalytics', dayDocId),
        {
          visitCount: increment(0),
          uniqueVisitorCount: increment(0),
          appInstallCount: increment(1),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ),
    ]);

    try {
      window.localStorage.setItem(APP_INSTALL_COUNTED_KEY, '1');
    } catch {
      // Ignore storage write error
    }
  } catch {
    appInstallAttemptedInSession = false;
  }
}
