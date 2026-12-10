import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  extractDriveSource,
  fetchLimitedBuffer,
  readNodeJsonBody,
  sendNodeJson,
  verifyBearerToken,
} from './_shared.js';
import { renderProtectedPreviewPages } from './_previewRender.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  try {
    if (req.method !== 'POST') {
      sendNodeJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    const adminUser = await verifyBearerToken(req.headers.authorization);
    if (!adminUser) {
      sendNodeJson(res, 401, { error: 'غير مصرح. يرجى تسجيل الدخول بحساب البائع المعتمد.' });
      return;
    }

    const body = await readNodeJsonBody(req);
    if (typeof body.driveUrl !== 'string' || !body.driveUrl.trim()) {
      sendNodeJson(res, 400, { error: 'يرجى إدخال رابط Google Drive صحيح.' });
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

    try {
      const result = await renderProtectedPreviewPages(pdfBuffer, watermarkText);
      sendNodeJson(res, 200, {
        driveFileId: source.fileId,
        totalPages: result.totalPages,
        previewCount: result.previewCount,
        pages: result.pages,
        coverDataUrl: result.coverDataUrl,
      });
    } catch (renderErr) {
      // Fallback: if serverless PDF engine is unavailable in this environment and file <= 3.1MB,
      // send the PDF bytes so the browser pdf.js renderer completes the 7-page extraction seamlessly.
      if (pdfBuffer.length <= 3_100_000) {
        sendNodeJson(res, 200, {
          driveFileId: source.fileId,
          fallbackPdfBase64: pdfBuffer.toString('base64'),
        });
        return;
      }
      const msg =
        renderErr instanceof Error ? renderErr.message : 'تعذر تحويل صفحات ملف PDF على الخادم.';
      sendNodeJson(res, 400, { error: msg });
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'حدث خطأ أثناء استخراج صفحات المعاينة.';
    sendNodeJson(res, 400, { error: message });
  }
}
