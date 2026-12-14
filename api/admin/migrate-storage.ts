import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  FirebaseAdminConfigError,
  getAdminDb,
  isFirebaseAdminConfigured,
} from '../_firebaseAdmin.js';
import {
  buildPrivateStoragePath,
  extractDriveSource,
  fetchLimitedBuffer,
  readNodeJsonBody,
  requireAdminBearerToken,
  sanitizeStoragePath,
  sendNodeJson,
  storageFileExists,
  uploadPrivatePdfToStorage,
} from '../_shared.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  try {
    if (req.method !== 'POST') {
      sendNodeJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    const authResult = await requireAdminBearerToken(req.headers.authorization);
    if (!authResult.ok) {
      sendNodeJson(res, authResult.status, { error: authResult.error });
      return;
    }

    if (!isFirebaseAdminConfigured()) {
      sendNodeJson(res, 503, {
        error: 'حماية الروابط وتوصيل الملفات تعمل تلقائياً من الخادم ولا تحتاج إلى هذه الخطوة.',
      });
      return;
    }

    let db;
    let FieldValue: typeof import('firebase-admin/firestore').FieldValue;
    try {
      const [adminDb, fsMod] = await Promise.all([
        getAdminDb(),
        import('firebase-admin/firestore'),
      ]);
      db = adminDb;
      FieldValue = fsMod.FieldValue;
    } catch (err) {
      if (err instanceof FirebaseAdminConfigError) {
        sendNodeJson(res, 503, { error: err.message });
        return;
      }
      throw err;
    }

    const body = await readNodeJsonBody(req);
    const noteId = typeof body.noteId === 'string' ? body.noteId.trim() : '';
    const force = Boolean(body.force);
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(noteId)) {
      sendNodeJson(res, 400, { error: 'معرّف المذكرة غير صالح.' });
      return;
    }

    const secretRef = db.collection('noteSecrets').doc(noteId);
    const secretSnap = await secretRef.get();
    if (!secretSnap.exists) {
      sendNodeJson(res, 404, { error: 'لا توجد بيانات سرية لهذه المذكرة.' });
      return;
    }

    const secretData = secretSnap.data() as {
      driveUrl?: unknown;
      driveFileId?: unknown;
      storagePath?: unknown;
    };

    const existingStoragePath = sanitizeStoragePath(secretData.storagePath);
    if (existingStoragePath && !force && (await storageFileExists(existingStoragePath))) {
      sendNodeJson(res, 200, {
        ok: true,
        noteId,
        storagePath: existingStoragePath,
        alreadyMigrated: true,
      });
      return;
    }

    const rawDriveUrl = typeof secretData.driveUrl === 'string' ? secretData.driveUrl.trim() : '';
    const source = rawDriveUrl ? extractDriveSource(rawDriveUrl) : null;
    if (!source) {
      sendNodeJson(res, 400, { error: 'رابط Google Drive غير صالح أو غير موجود لهذه المذكرة.' });
      return;
    }

    const pdfBuffer = await fetchLimitedBuffer(source.downloadUrl);
    const targetStoragePath = buildPrivateStoragePath(noteId, source.fileId);
    await uploadPrivatePdfToStorage(targetStoragePath, pdfBuffer);

    await secretRef.set(
      {
        storagePath: targetStoragePath,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    sendNodeJson(res, 200, {
      ok: true,
      noteId,
      storagePath: targetStoragePath,
      bytes: pdfBuffer.length,
      alreadyMigrated: false,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'تعذر نقل الملف إلى التخزين الخاص المحمي.';
    sendNodeJson(res, 500, { error: message });
  }
}
