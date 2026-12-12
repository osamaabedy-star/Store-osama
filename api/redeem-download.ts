import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  consumeDownloadCodeInFirestore,
  fetchLimitedBuffer,
  incrementNoteDownloadCountInFirestore,
  readNodeJsonBody,
  sendNodeJson,
  verifyDownloadCodeFromFirestore,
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

    const body = await readNodeJsonBody(req);
    const rawCode = typeof body.code === 'string' ? body.code : '';
    const expectedNoteId = typeof body.noteId === 'string' ? body.noteId : '';
    const hasItemIndex =
      typeof body.itemIndex === 'number' ||
      (typeof body.itemIndex === 'string' && body.itemIndex.trim() !== '');
    const requestedItemIndex = hasItemIndex ? Number(body.itemIndex) : undefined;

    const check = await verifyDownloadCodeFromFirestore(rawCode, expectedNoteId);
    if (!check.ok) {
      sendNodeJson(res, check.status, { error: check.error });
      return;
    }

    // For multi-note bundle codes without a specific itemIndex, return the manifest first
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
    let pdfBuffer: Buffer | null = null;
    try {
      pdfBuffer = await fetchLimitedBuffer(targetItem.downloadUrl);
    } catch {
      pdfBuffer = null;
    }

    const consumed = await consumeDownloadCodeInFirestore(
      check,
      isBundleItem ? targetIdx : undefined
    );
    if (!consumed) {
      sendNodeJson(res, 409, {
        error: 'تم استخدام هذا الكود بالفعل. تواصل مع أستاذ أسامة لإعادة تفعيله عند الحاجة.',
      });
      return;
    }

    await incrementNoteDownloadCountInFirestore(targetItem.noteId);

    // Keep below Vercel's 4.5MB serverless HTTP response limit; fall back cleanly to direct link if larger
    if (!pdfBuffer || (process.env.VERCEL === '1' && pdfBuffer.length > 4_000_000)) {
      sendNodeJson(res, 200, {
        mode: 'redirect',
        noteId: targetItem.noteId,
        noteTitle: targetItem.noteTitle,
        downloadUrl: targetItem.downloadUrl,
      });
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
