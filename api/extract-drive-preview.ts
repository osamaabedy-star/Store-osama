import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  extractDriveSource,
  fetchLimitedBuffer,
  readNodeJsonBody,
  requireAdminBearerToken,
  sendNodeJson,
} from './_shared.js';

const VERCEL_PREVIEW_CHUNK_BYTES = 3_000_000;

function sendDriveBytesOrChunks(
  res: ServerResponse,
  driveFileId: string,
  pdfBuffer: Buffer,
  chunkIndex: number
): void {
  if (pdfBuffer.length <= VERCEL_PREVIEW_CHUNK_BYTES && chunkIndex === 0) {
    sendNodeJson(res, 200, {
      driveFileId,
      fallbackPdfBase64: pdfBuffer.toString('base64'),
    });
    return;
  }

  const totalChunks = Math.max(1, Math.ceil(pdfBuffer.length / VERCEL_PREVIEW_CHUNK_BYTES));
  if (chunkIndex >= totalChunks) {
    sendNodeJson(res, 400, { error: 'فهرس الجزء المطلوب يتجاوز حجم الملف.' });
    return;
  }

  const start = chunkIndex * VERCEL_PREVIEW_CHUNK_BYTES;
  const end = Math.min(pdfBuffer.length, start + VERCEL_PREVIEW_CHUNK_BYTES);
  const slice = pdfBuffer.subarray(start, end);

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Drive-File-Id', driveFileId);
  res.setHeader('X-Chunk-Index', String(chunkIndex));
  res.setHeader('X-Total-Chunks', String(totalChunks));
  res.setHeader('X-Total-Bytes', String(pdfBuffer.length));
  res.end(slice);
}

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

    const body = await readNodeJsonBody(req);
    if (typeof body.driveUrl !== 'string' || !body.driveUrl.trim()) {
      sendNodeJson(res, 400, { error: 'يرجى إدخال رابط Google Drive صحيح.' });
      return;
    }

    const hasChunkIndex =
      typeof body.chunkIndex === 'number' ||
      (typeof body.chunkIndex === 'string' && body.chunkIndex.trim() !== '');
    const requestedChunkIndex = hasChunkIndex ? Number(body.chunkIndex) : 0;
    if (!Number.isInteger(requestedChunkIndex) || requestedChunkIndex < 0 || requestedChunkIndex > 50) {
      sendNodeJson(res, 400, { error: 'معامل تجزئة الملف غير صالح.' });
      return;
    }

    const source = extractDriveSource(body.driveUrl);
    if (!source) {
      sendNodeJson(res, 400, {
        error:
          'صيغة رابط Google Drive غير صحيحة. تأكد من نسخ رابط المشاركة مثل: https://drive.google.com/file/d/.../view',
      });
      return;
    }

    const watermarkText =
      typeof body.watermarkText === 'string' ? body.watermarkText : 'متجر أستاذ أسامة إبراهيم';

    const pdfBuffer = await fetchLimitedBuffer(source.downloadUrl);

    if (process.env.VERCEL === '1' || requestedChunkIndex > 0) {
      sendDriveBytesOrChunks(res, source.fileId, pdfBuffer, requestedChunkIndex);
      return;
    }

    try {
      const { renderProtectedPreviewPages } = await import('./_previewRender.js');
      const result = await renderProtectedPreviewPages(pdfBuffer, watermarkText);
      sendNodeJson(res, 200, {
        driveFileId: source.fileId,
        totalPages: result.totalPages,
        previewCount: result.previewCount,
        pages: result.pages,
        coverDataUrl: result.coverDataUrl,
      });
    } catch {
      // Fallback: if server PDF engine is unavailable or file is large, send base64 or binary chunks
      // so the authenticated admin browser renders the 7 watermarked pages via pdf.js seamlessly.
      sendDriveBytesOrChunks(res, source.fileId, pdfBuffer, requestedChunkIndex);
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'حدث خطأ أثناء استخراج صفحات المعاينة.';
    sendNodeJson(res, 400, { error: message });
  }
}
