import type { IncomingMessage, ServerResponse } from 'node:http';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { FirebaseAdminConfigError, getAdminDb } from '../_firebaseAdmin.js';
import {
  extractDriveSource,
  generateServerDownloadCode,
  readNodeJsonBody,
  requireAdminBearerToken,
  sanitizeStoragePath,
  sendNodeJson,
} from '../_shared.js';

function timestampToMs(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'object') {
    const obj = val as { seconds?: number; _seconds?: number; nanoseconds?: number; _nanoseconds?: number };
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    const nanos = typeof obj.nanoseconds === 'number' ? obj.nanoseconds : (obj._nanoseconds || 0);
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      return secs * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return 0;
}

function toClientSafeCodeItem(
  code: string,
  data: Record<string, unknown>
): {
  code: string;
  noteId: string;
  noteTitle: string;
  buyerLabel: string;
  items?: Array<{ noteId: string; noteTitle: string }>;
  redeemedIndices?: number[];
  isRevoked: boolean;
  usedCount: number;
  expiresAtMs: number;
  ownerUid: string;
} {
  const rawItems = Array.isArray(data.items) ? data.items : undefined;
  const safeItems = rawItems
    ?.map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const m = entry as { noteId?: unknown; noteTitle?: unknown };
      return {
        noteId: typeof m.noteId === 'string' ? m.noteId : '',
        noteTitle: typeof m.noteTitle === 'string' ? m.noteTitle : 'المذكرة',
      };
    })
    .filter((x): x is { noteId: string; noteTitle: string } => Boolean(x && x.noteId));

  const redeemed = Array.isArray(data.redeemedIndices)
    ? data.redeemedIndices.filter((n): n is number => typeof n === 'number')
    : undefined;

  return {
    code,
    noteId: typeof data.noteId === 'string' ? data.noteId : '',
    noteTitle: typeof data.noteTitle === 'string' ? data.noteTitle : 'المذكرة',
    buyerLabel: typeof data.buyerLabel === 'string' ? data.buyerLabel : '',
    ...(safeItems && safeItems.length > 0 ? { items: safeItems } : {}),
    ...(redeemed ? { redeemedIndices: redeemed } : {}),
    isRevoked: Boolean(data.isRevoked),
    usedCount: typeof data.usedCount === 'number' ? data.usedCount : 0,
    expiresAtMs: timestampToMs(data.expiresAt),
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
  };
}

function getQueryParam(req: IncomingMessage, key: string): string {
  try {
    const u = new URL(req.url || '/', 'http://localhost');
    return (u.searchParams.get(key) || '').trim();
  } catch {
    return '';
  }
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  try {
    const authResult = await requireAdminBearerToken(req.headers.authorization);
    if (!authResult.ok) {
      sendNodeJson(res, authResult.status, { error: authResult.error });
      return;
    }

    let db;
    try {
      db = getAdminDb();
    } catch (err) {
      if (err instanceof FirebaseAdminConfigError) {
        sendNodeJson(res, 503, { error: err.message });
        return;
      }
      throw err;
    }

    const method = (req.method || 'GET').toUpperCase();

    if (method === 'GET') {
      const rawLimit = Number(getQueryParam(req, 'limit'));
      const queryLimit = Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.max(1, Math.min(300, Math.round(rawLimit)))
        : 200;

      const snap = await db
        .collection('downloadCodes')
        .orderBy('createdAt', 'desc')
        .limit(queryLimit)
        .get();

      const items = snap.docs.map((d) =>
        toClientSafeCodeItem(d.id, d.data() as Record<string, unknown>)
      );
      sendNodeJson(res, 200, { items });
      return;
    }

    if (method === 'POST') {
      const body = await readNodeJsonBody(req);
      const rawNoteIds = Array.isArray(body.noteIds) ? body.noteIds : [];
      const cleanNoteIds = Array.from(
        new Set(
          rawNoteIds
            .map((id) => (typeof id === 'string' ? id.trim() : ''))
            .filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))
        )
      ).slice(0, 30);

      if (cleanNoteIds.length === 0) {
        sendNodeJson(res, 400, { error: 'يرجى اختيار مذكرة واحدة على الأقل.' });
        return;
      }

      const rawHours = Number(body.expiryHours);
      const hours = Number.isFinite(rawHours)
        ? Math.max(1, Math.min(8760, Math.round(rawHours)))
        : 24;
      const cleanBuyer =
        typeof body.buyerLabel === 'string' ? body.buyerLabel.trim().slice(0, 80) : '';

      const resolvedItems: Array<{
        noteId: string;
        noteTitle: string;
        driveUrl: string;
        storagePath?: string;
      }> = [];

      const snapshots = await Promise.all(
        cleanNoteIds.map(async (noteId) => {
          const [noteSnap, secretSnap] = await Promise.all([
            db.collection('notes').doc(noteId).get(),
            db.collection('noteSecrets').doc(noteId).get(),
          ]);
          return { noteId, noteSnap, secretSnap };
        })
      );

      for (const { noteId, noteSnap, secretSnap } of snapshots) {
        if (!noteSnap.exists) {
          sendNodeJson(res, 404, { error: `تعذر العثور على المذكرة (${noteId}).` });
          return;
        }

        const noteData = noteSnap.data() as {
          title?: unknown;
          freeDownloadUrl?: unknown;
        };
        const secretData = secretSnap.exists
          ? (secretSnap.data() as { driveUrl?: unknown; storagePath?: unknown })
          : undefined;

        const noteTitle =
          typeof noteData.title === 'string' && noteData.title.trim()
            ? noteData.title.trim().slice(0, 120)
            : 'المذكرة';
        const secretDriveUrl =
          typeof secretData?.driveUrl === 'string' ? secretData.driveUrl.trim() : '';
        const freeDriveUrl =
          typeof noteData.freeDownloadUrl === 'string' ? noteData.freeDownloadUrl.trim() : '';
        const resolvedDriveUrl = (secretDriveUrl || freeDriveUrl).slice(0, 1000);
        const resolvedStoragePath = sanitizeStoragePath(secretData?.storagePath);

        const validDrive = resolvedDriveUrl ? extractDriveSource(resolvedDriveUrl) : null;
        if (!validDrive && !resolvedStoragePath) {
          sendNodeJson(res, 400, {
            error: `المذكرة «${noteTitle}» لا تحتوي على رابط Google Drive أو ملف محمي محفوظ بعد. افتح تعديلها وأضف المصدر أولاً.`,
          });
          return;
        }

        resolvedItems.push({
          noteId,
          noteTitle,
          driveUrl: resolvedDriveUrl,
          ...(resolvedStoragePath ? { storagePath: resolvedStoragePath } : {}),
        });
      }

      const isBundle = resolvedItems.length > 1;
      const summaryTitle = isBundle
        ? `باقة (${resolvedItems.length} مذكرات): ${resolvedItems.map((i) => i.noteTitle).join(' + ')}`.slice(
            0,
            120
          )
        : resolvedItems[0].noteTitle;
      const primaryNoteId = isBundle ? 'bundle' : resolvedItems[0].noteId;
      const primaryDriveUrl = resolvedItems[0].driveUrl;
      const primaryStoragePath = resolvedItems[0].storagePath || '';
      const expiresAtMs = Date.now() + hours * 60 * 60 * 1000;

      let createdCode = '';
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = generateServerDownloadCode(8);
        const docRef = db.collection('downloadCodes').doc(candidate);
        const payload: Record<string, unknown> = {
          noteId: primaryNoteId,
          noteTitle: summaryTitle,
          ...(cleanBuyer ? { buyerLabel: cleanBuyer } : {}),
          driveUrl: primaryDriveUrl,
          ...(primaryStoragePath ? { storagePath: primaryStoragePath } : {}),
          ...(isBundle ? { items: resolvedItems, redeemedIndices: [] } : {}),
          isRevoked: false,
          usedCount: 0,
          expiresAt: Timestamp.fromMillis(expiresAtMs),
          ownerUid: authResult.uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };

        try {
          await docRef.create(payload);
          createdCode = candidate;
          break;
        } catch {
          // Collision or transient conflict; retry with fresh random code
        }
      }

      if (!createdCode) {
        sendNodeJson(res, 500, { error: 'تعذر توليد كود فريد حالياً. حاول مرة أخرى.' });
        return;
      }

      const safeItem = toClientSafeCodeItem(createdCode, {
        noteId: primaryNoteId,
        noteTitle: summaryTitle,
        buyerLabel: cleanBuyer,
        ...(isBundle ? { items: resolvedItems, redeemedIndices: [] } : {}),
        isRevoked: false,
        usedCount: 0,
        expiresAt: expiresAtMs,
        ownerUid: authResult.uid,
      });

      sendNodeJson(res, 201, { item: safeItem });
      return;
    }

    if (method === 'PATCH') {
      const body = await readNodeJsonBody(req);
      const rawCode = typeof body.code === 'string' ? body.code : '';
      const code = rawCode.replace(/[\s-]+/g, '').toUpperCase();
      if (!/^[A-Z0-9]{8,32}$/.test(code)) {
        sendNodeJson(res, 400, { error: 'كود التحميل غير صالح.' });
        return;
      }

      const action =
        body.action === 'revoke' || body.action === 'activate' ? body.action : 'toggle';
      const codeRef = db.collection('downloadCodes').doc(code);

      const updated = await db.runTransaction(async (tx) => {
        const snap = await tx.get(codeRef);
        if (!snap.exists) {
          return null;
        }
        const current = snap.data() as Record<string, unknown>;
        const currentlyRevoked = Boolean(current.isRevoked);
        const nextRevoked =
          action === 'revoke' ? true : action === 'activate' ? false : !currentlyRevoked;

        const updatePayload: Record<string, unknown> = {
          isRevoked: nextRevoked,
          updatedAt: FieldValue.serverTimestamp(),
        };

        if (!nextRevoked && Array.isArray(current.items) && current.items.length > 1) {
          updatePayload.redeemedIndices = [];
        }

        const currentExpiresMs = timestampToMs(current.expiresAt);
        let nextExpiresMs = currentExpiresMs;
        if (!nextRevoked && currentExpiresMs <= Date.now() + 60 * 60 * 1000) {
          nextExpiresMs = Date.now() + 24 * 60 * 60 * 1000;
          updatePayload.expiresAt = Timestamp.fromMillis(nextExpiresMs);
        }

        tx.update(codeRef, updatePayload);
        return toClientSafeCodeItem(code, {
          ...current,
          ...updatePayload,
          expiresAt: nextExpiresMs,
        });
      });

      if (!updated) {
        sendNodeJson(res, 404, { error: 'الكود غير موجود.' });
        return;
      }

      sendNodeJson(res, 200, { item: updated });
      return;
    }

    if (method === 'DELETE') {
      const body = await readNodeJsonBody(req);
      const rawCode =
        typeof body.code === 'string' ? body.code : getQueryParam(req, 'code');
      const code = rawCode.replace(/[\s-]+/g, '').toUpperCase();
      if (!/^[A-Z0-9]{8,32}$/.test(code)) {
        sendNodeJson(res, 400, { error: 'كود التحميل غير صالح.' });
        return;
      }

      const codeRef = db.collection('downloadCodes').doc(code);
      const snap = await codeRef.get();
      if (!snap.exists) {
        sendNodeJson(res, 404, { error: 'الكود غير موجود.' });
        return;
      }

      await codeRef.delete();
      sendNodeJson(res, 200, { ok: true, code });
      return;
    }

    sendNodeJson(res, 405, { error: 'Method not allowed' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'حدث خطأ غير متوقع في إدارة الأكواد.';
    sendNodeJson(res, 500, { error: message });
  }
}
