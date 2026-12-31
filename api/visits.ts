import type { IncomingMessage, ServerResponse } from 'node:http';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from './_firebaseAdmin.js';
import { readNodeJsonBody, sendNodeJson } from './_shared.js';

const AREAS = ['store', 'quiz'] as const;
type Area = (typeof AREAS)[number];

function isArea(value: unknown): value is Area {
  return typeof value === 'string' && (AREAS as readonly string[]).includes(value);
}

// Riyadh-local date key, so "today" matches what the owner sees on his phone.
function todayKey(now = new Date()): string {
  const riyadh = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const y = riyadh.getUTCFullYear();
  const m = String(riyadh.getUTCMonth() + 1).padStart(2, '0');
  const d = String(riyadh.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function docPath(area: Area): string {
  return area === 'quiz' ? 'quizAnalytics/main' : 'storeAnalytics/main';
}

function dayDocPath(area: Area, key: string): string {
  return area === 'quiz' ? `quizAnalytics/day_${key}` : `storeAnalytics/day_${key}`;
}

function toInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  try {
    const db = await getAdminDb();

    if (req.method === 'GET') {
      const key = todayKey();
      const [storeMain, storeDay, quizMain, quizDay] = await Promise.all([
        db.doc(docPath('store')).get(),
        db.doc(dayDocPath('store', key)).get(),
        db.doc(docPath('quiz')).get(),
        db.doc(dayDocPath('quiz', key)).get(),
      ]);
      const storeData = storeMain.data() || {};
      const storeDayData = storeDay.data() || {};
      const quizData = quizMain.data() || {};
      const quizDayData = quizDay.data() || {};
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      sendNodeJson(res, 200, {
        date: key,
        store: {
          visits: toInt(storeData.visitCount),
          unique: toInt(storeData.uniqueVisitorCount),
          today: toInt(storeDayData.visitCount),
          todayUnique: toInt(storeDayData.uniqueVisitorCount),
        },
        quiz: {
          visits: toInt(quizData.visitCount),
          unique: toInt(quizData.uniqueVisitorCount),
          today: toInt(quizDayData.visitCount),
          todayUnique: toInt(quizDayData.uniqueVisitorCount),
        },
      });
      return;
    }

    if (req.method === 'POST') {
      const body = await readNodeJsonBody(req);
      const area: Area = isArea(body.area) ? body.area : 'store';
      const unique = body.unique === true;
      const key = todayKey();
      const mainRef = db.doc(docPath(area));
      const dayRef = db.doc(dayDocPath(area, key));
      await Promise.all([
        mainRef.set(
          {
            visitCount: FieldValue.increment(1),
            uniqueVisitorCount: FieldValue.increment(unique ? 1 : 0),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
        dayRef.set(
          {
            visitCount: FieldValue.increment(1),
            uniqueVisitorCount: FieldValue.increment(unique ? 1 : 0),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
      ]);
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      sendNodeJson(res, 200, { ok: true, area, date: key });
      return;
    }

    sendNodeJson(res, 405, { error: 'Method not allowed' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    sendNodeJson(res, 500, { error: 'visits_failed', detail: message.slice(0, 160) });
  }
}
