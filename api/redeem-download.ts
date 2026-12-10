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

    const check = await verifyDownloadCodeFromFirestore(rawCode, expectedNoteId);
    if (!check.ok) {
      sendNodeJson(res, check.status, { error: check.error });
      return;
    }

    let pdfBuffer: Buffer | null = null;
    try {
      pdfBuffer = await fetchLimitedBuffer(check.downloadUrl);
    } catch {
      pdfBuffer = null;
    }

    const consumed = await consumeDownloadCodeInFirestore(check);
    if (!consumed) {
      sendNodeJson(res, 409, {
        error: 'تم استخدام هذا الكود بالفعل. تواصل مع أستاذ أسامة لإعادة تفعيله عند الحاجة.',
      });
      return;
    }

    await incrementNoteDownloadCountInFirestore(check.noteId);

    // Keep below Vercel's 4.5MB serverless HTTP response limit; fall back cleanly to direct link if larger
    if (!pdfBuffer || (process.env.VERCEL === '1' && pdfBuffer.length > 4_000_000)) {
      sendNodeJson(res, 200, {
        mode: 'redirect',
        noteId: check.noteId,
        noteTitle: check.noteTitle,
        downloadUrl: check.downloadUrl,
      });
      return;
    }

    const encodedTitle = encodeURIComponent(check.noteTitle);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="study-note.pdf"; filename*=UTF-8''${encodedTitle}.pdf`
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Note-Id', check.noteId);
    res.setHeader('X-Note-Title', encodedTitle);
    res.end(pdfBuffer);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'تعذر التحقق من الكود حالياً.';
    sendNodeJson(res, 500, { error: message });
  }
}
