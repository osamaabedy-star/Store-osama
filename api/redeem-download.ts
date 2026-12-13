import type { IncomingMessage, ServerResponse } from 'node:http';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from './_firebaseAdmin.js';
import {
  buildPrivateStoragePath,
  checkRedeemRateLimit,
  consumeDownloadCodeAtomically,
  createShortLivedPdfSignedUrl,
  extractDriveSource,
  fetchLimitedBuffer,
  getClientIpHash,
  isForbiddenExternalDriveUrl,
  readNodeJsonBody,
  recordRedeemFailure,
  sendNodeJson,
  SIGNED_URL_TTL_SECONDS,
  storageFileExists,
  uploadPrivatePdfToStorage,
  verifyDownloadCodeWithAdmin,
} from './_shared.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  try {
    if (req.method !== 'POST') {
      sendNodeJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    const ipHash = getClientIpHash(req);
    const rateCheck = await checkRedeemRateLimit(ipHash);
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSec));
      sendNodeJson(res, 429, {
        error: 'تم تجاوز الحد المسموح من المحاولات. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.',
      });
      return;
    }

    const body = await readNodeJsonBody(req);
    const rawCode = typeof body.code === 'string' ? body.code : '';
    const expectedNoteId = typeof body.noteId === 'string' ? body.noteId : '';
    const hasItemIndex =
      typeof body.itemIndex === 'number' ||
      (typeof body.itemIndex === 'string' && body.itemIndex.trim() !== '');
    const requestedItemIndex = hasItemIndex ? Number(body.itemIndex) : undefined;

    const check = await verifyDownloadCodeWithAdmin(rawCode, expectedNoteId);
    if (!check.ok) {
      if (check.status === 400 || check.status === 403 || check.status === 404) {
        await recordRedeemFailure(ipHash);
      }
      sendNodeJson(res, check.status, { error: check.error });
      return;
    }

    // For multi-note bundle codes without a specific itemIndex, return the manifest first (no source URLs)
    if (check.items.length > 1 && requestedItemIndex === undefined) {
      sendNodeJson(res, 200, {
        mode: 'bundle-manifest',
        noteId: check.noteId,
        noteTitle: check.noteTitle,
        items: check.items.map((it, idx) => ({
          index: idx,
          noteId: it.noteId,
          noteTitle: it.noteTitle,
          alreadyDownloaded: check.redeemedIndices.includes(idx),
        })),
      });
      return;
    }

    const isBundleItem = check.items.length > 1;
    const targetIdx = isBundleItem ? (requestedItemIndex as number) : 0;
    if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx >= check.items.length) {
      sendNodeJson(res, 400, { error: 'المذكرة المطلوبة غير موجودة ضمن هذا الكود.' });
      return;
    }

    if (isBundleItem && check.redeemedIndices.includes(targetIdx)) {
      sendNodeJson(res, 409, { error: 'تم تحميل هذه المذكرة مسبقاً بهذا الكود.' });
      return;
    }

    const targetItem = check.items[targetIdx];

    // Prepare protected delivery without ever returning raw Google Drive links to the client
    let deliveryMode: 'signed-url' | 'buffer' | null = null;
    let resolvedStoragePath = targetItem.storagePath || '';
    let pdfBuffer: Buffer | null = null;

    if (resolvedStoragePath) {
      try {
        if (await storageFileExists(resolvedStoragePath)) {
          deliveryMode = 'signed-url';
        } else {
          resolvedStoragePath = '';
        }
      } catch {
        resolvedStoragePath = '';
      }
    }

    if (!deliveryMode) {
      if (!targetItem.downloadUrl) {
        sendNodeJson(res, 503, {
          error: 'تعذر الوصول إلى الملف المحمي حالياً. يرجى التواصل مع أستاذ أسامة.',
        });
        return;
      }

      try {
        pdfBuffer = await fetchLimitedBuffer(targetItem.downloadUrl);
      } catch {
        // Fail closed: never expose the permanent Google Drive link on fetch failure
        sendNodeJson(res, 502, {
          error: 'تعذر تجهيز ملف PDF من المصدر حالياً. يرجى المحاولة لاحقاً دون خسارة الكود.',
        });
        return;
      }

      // On Vercel serverless responses (>4MB payload cap), mirror to private Firebase Storage
      // and deliver strictly through a short-lived signed URL (never a Drive redirect)
      if (process.env.VERCEL === '1' && pdfBuffer.length > 4_000_000) {
        const driveFileId = extractDriveSource(targetItem.driveUrl)?.fileId;
        const candidatePath = buildPrivateStoragePath(targetItem.noteId, driveFileId);
        try {
          await uploadPrivatePdfToStorage(candidatePath, pdfBuffer);
          resolvedStoragePath = candidatePath;
          deliveryMode = 'signed-url';

          if (targetItem.noteId && targetItem.noteId !== 'bundle') {
            await getAdminDb()
              .collection('noteSecrets')
              .doc(targetItem.noteId)
              .set(
                {
                  storagePath: candidatePath,
                  updatedAt: FieldValue.serverTimestamp(),
                },
                { merge: true }
              )
              .catch(() => {});
          }
        } catch {
          sendNodeJson(res, 503, {
            error:
              'حجم الملف يتجاوز حد الاستجابة المباشرة ويتطلب تفعيل خدمة التخزين المحمي (Firebase Storage) لتسليمه عبر رابط مؤقت.',
          });
          return;
        }
      } else {
        deliveryMode = 'buffer';
      }
    }

    // Prepare & verify delivery payload BEFORE consuming the code so transient Storage signing errors never waste a code
    let preSignedUrl = '';
    if (deliveryMode === 'signed-url') {
      try {
        preSignedUrl = await createShortLivedPdfSignedUrl(
          resolvedStoragePath,
          targetItem.noteTitle,
          SIGNED_URL_TTL_SECONDS
        );
      } catch {
        sendNodeJson(res, 503, {
          error: 'تعذر تجهيز رابط التحميل المؤقت حالياً. يرجى المحاولة مرة أخرى دون خسارة الكود.',
        });
        return;
      }
      if (isForbiddenExternalDriveUrl(preSignedUrl)) {
        sendNodeJson(res, 500, { error: 'تم حظر رابط غير آمن.' });
        return;
      }
    } else if (!pdfBuffer) {
      sendNodeJson(res, 500, { error: 'تعذر قراءة بيانات الملف.' });
      return;
    }

    // Atomically consume the code (or bundle item index) inside a Firestore transaction
    const consumed = await consumeDownloadCodeAtomically({
      code: check.code,
      targetItemIndex: isBundleItem ? targetIdx : undefined,
      isBundle: isBundleItem,
      itemsCount: check.items.length,
      targetNoteId: targetItem.noteId,
    });

    if (!consumed.ok) {
      if (consumed.status === 403 || consumed.status === 404) {
        await recordRedeemFailure(ipHash);
      }
      sendNodeJson(res, consumed.status, { error: consumed.error });
      return;
    }

    if (deliveryMode === 'signed-url') {
      sendNodeJson(res, 200, {
        mode: 'signed-url',
        noteId: targetItem.noteId,
        noteTitle: targetItem.noteTitle,
        downloadUrl: preSignedUrl,
        expiresInSeconds: SIGNED_URL_TTL_SECONDS,
      });
      return;
    }

    if (!pdfBuffer) {
      sendNodeJson(res, 500, { error: 'تعذر قراءة بيانات الملف.' });
      return;
    }

    const encodedTitle = encodeURIComponent(targetItem.noteTitle);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="study-note.pdf"; filename*=UTF-8''${encodedTitle}.pdf`
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Note-Id', targetItem.noteId);
    res.setHeader('X-Note-Title', encodedTitle);
    res.end(pdfBuffer);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'تعذر التحقق من الكود حالياً.';
    sendNodeJson(res, 500, { error: message });
  }
}
