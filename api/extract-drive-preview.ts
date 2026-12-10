import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  extractDriveSource,
  fetchLimitedBuffer,
  readNodeJsonBody,
  renderProtectedPreviewPages,
  sendNodeJson,
  verifyBearerToken,
} from './_shared';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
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

  try {
    const pdfBuffer = await fetchLimitedBuffer(source.downloadUrl);
    const result = await renderProtectedPreviewPages(pdfBuffer, watermarkText);
    sendNodeJson(res, 200, {
      driveFileId: source.fileId,
      totalPages: result.totalPages,
      previewCount: result.previewCount,
      pages: result.pages,
      coverDataUrl: result.coverDataUrl,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'حدث خطأ أثناء استخراج صفحات المعاينة.';
    sendNodeJson(res, 400, { error: message });
  }
}
