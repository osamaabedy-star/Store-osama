import type { IncomingMessage, ServerResponse } from 'node:http';
import { getAdminDb, isFirebaseAdminConfigured } from './_firebaseAdmin.js';
import {
  buildPrivateStoragePath,
  checkRedeemRateLimit,
  clearTicketChunkGraceViaRest,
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

const VERCEL_DIRECT_MAX_BYTES = 3_800_000;
const VERCEL_CHUNK_BYTES = 3_000_000;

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

    const hasChunkIndex =
      typeof body.chunkIndex === 'number' ||
      (typeof body.chunkIndex === 'string' && body.chunkIndex.trim() !== '');
    const requestedChunkIndex = hasChunkIndex ? Number(body.chunkIndex) : 0;
    if (!Number.isInteger(requestedChunkIndex) || requestedChunkIndex < 0 || requestedChunkIndex > 50) {
      sendNodeJson(res, 400, { error: 'معامل تجزئة الملف غير صالح.' });
      return;
    }

    const check = await verifyDownloadCodeWithAdmin(rawCode, expectedNoteId, {
      chunkIndex: requestedChunkIndex,
    });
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
        ...(check.buyerLabel ? { buyerLabel: check.buyerLabel } : {}),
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

    if (isBundleItem) {
      if (requestedChunkIndex === 0 && check.redeemedIndices.includes(targetIdx)) {
        sendNodeJson(res, 409, { error: 'تم تحميل هذه المذكرة مسبقاً بهذا الكود.' });
        return;
      }
      if (requestedChunkIndex > 0 && !check.redeemedIndices.includes(targetIdx)) {
        sendNodeJson(res, 403, { error: 'يرجى بدء تحميل المذكرة من البداية.' });
        return;
      }
    }

    const targetItem = check.items[targetIdx];
    const hasAdminSdk = isFirebaseAdminConfigured();

    // Prepare protected delivery without ever returning raw Google Drive links to the client
    let deliveryMode: 'signed-url' | 'buffer' | 'chunk' | null = null;
    let resolvedStoragePath = hasAdminSdk ? targetItem.storagePath || '' : '';
    let pdfBuffer: Buffer | null = null;

    if (hasAdminSdk && resolvedStoragePath) {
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

      if (process.env.VERCEL === '1' && pdfBuffer.length > VERCEL_DIRECT_MAX_BYTES) {
        if (hasAdminSdk) {
          // On Vercel serverless responses (>3.8MB payload cap) with Admin SDK, mirror to private Firebase Storage
          // and deliver strictly through a short-lived signed URL (never a Drive redirect)
          const driveFileId = extractDriveSource(targetItem.driveUrl)?.fileId;
          const candidatePath = buildPrivateStoragePath(targetItem.noteId, driveFileId);
          try {
            await uploadPrivatePdfToStorage(candidatePath, pdfBuffer);
            resolvedStoragePath = candidatePath;
            deliveryMode = 'signed-url';

            if (targetItem.noteId && targetItem.noteId !== 'bundle') {
              const [db, { FieldValue }] = await Promise.all([
                getAdminDb(),
                import('firebase-admin/firestore'),
              ]);
              await db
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
          // Zero-key Vercel fallback: stream PDF in <=3MB binary chunks through the server without exposing Drive URL
          deliveryMode = 'chunk';
        }
      } else {
        deliveryMode = 'buffer';
      }
    }

    if (deliveryMode === 'chunk' && pdfBuffer) {
      const totalChunks = Math.ceil(pdfBuffer.length / VERCEL_CHUNK_BYTES);
      if (requestedChunkIndex >= totalChunks) {
        sendNodeJson(res, 400, { error: 'فهرس الجزء المطلوب يتجاوز حجم الملف.' });
        return;
      }

      if (requestedChunkIndex === 0) {
        const consumed = await consumeDownloadCodeAtomically({
          code: check.code,
          targetItemIndex: isBundleItem ? targetIdx : undefined,
          isBundle: isBundleItem,
          itemsCount: check.items.length,
          targetNoteId: targetItem.noteId,
          chunkGraceMs: 180_000,
        });
        if (!consumed.ok) {
          if (consumed.status === 403 || consumed.status === 404) {
            await recordRedeemFailure(ipHash);
          }
          sendNodeJson(res, consumed.status, { error: consumed.error });
          return;
        }
      } else {
        if (!check.chunkGraceUntilMs || check.chunkGraceUntilMs <= Date.now()) {
          sendNodeJson(res, 403, {
            error: 'انتهت مهلة استكمال تحميل هذا الملف. يرجى التواصل مع أستاذ أسامة.',
          });
          return;
        }
        if (requestedChunkIndex === totalChunks - 1) {
          await clearTicketChunkGraceViaRest(check.code);
        }
      }

      const start = requestedChunkIndex * VERCEL_CHUNK_BYTES;
      const end = Math.min(pdfBuffer.length, start + VERCEL_CHUNK_BYTES);
      const slice = pdfBuffer.subarray(start, end);
      const encodedTitle = encodeURIComponent(targetItem.noteTitle);

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Chunk-Index', String(requestedChunkIndex));
      res.setHeader('X-Total-Chunks', String(totalChunks));
      res.setHeader('X-Total-Bytes', String(pdfBuffer.length));
      res.setHeader('X-Note-Id', targetItem.noteId);
      res.setHeader('X-Note-Title', encodedTitle);
      if (check.buyerLabel) {
        res.setHeader('X-Buyer-Label', encodeURIComponent(check.buyerLabel));
      }
      res.end(slice);
      return;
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

    // Atomically consume the code (or bundle item index)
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
        ...(check.buyerLabel ? { buyerLabel: check.buyerLabel } : {}),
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
    res.setHeader('X-Chunk-Index', '0');
    res.setHeader('X-Total-Chunks', '1');
    res.setHeader('X-Note-Id', targetItem.noteId);
    res.setHeader('X-Note-Title', encodedTitle);
    if (check.buyerLabel) {
      res.setHeader('X-Buyer-Label', encodeURIComponent(check.buyerLabel));
    }
    res.end(pdfBuffer);
  } catch {
    sendNodeJson(res, 500, { error: 'تعذر التحقق من الكود حالياً.' });
  }
}
