import type { IncomingMessage, ServerResponse } from 'node:http';
import multer from 'multer';
import {
  MAX_PDF_BYTES,
  renderProtectedPreviewPages,
  sendNodeJson,
  verifyBearerToken,
} from './_shared';

export const config = {
  api: {
    bodyParser: false,
  },
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_BYTES },
});

function runMulterSingle(
  req: IncomingMessage & { file?: Express.Multer.File; body?: Record<string, unknown> },
  res: ServerResponse
): Promise<void> {
  return new Promise((resolve, reject) => {
    upload.single('pdf')(req as never, res as never, (err: unknown) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

export default async function handler(
  req: IncomingMessage & { file?: Express.Multer.File; body?: Record<string, unknown> },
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

  try {
    await runMulterSingle(req, res);
  } catch {
    sendNodeJson(res, 400, { error: 'تعذر قراءة ملف PDF المرفوع.' });
    return;
  }

  const file = req.file;
  if (!file || !file.buffer || file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    sendNodeJson(res, 400, { error: 'يرجى اختيار ملف PDF صالح.' });
    return;
  }

  const watermarkText =
    typeof req.body?.watermarkText === 'string'
      ? req.body.watermarkText
      : 'متجر أستاذ أسامة إبراهيم';

  try {
    const result = await renderProtectedPreviewPages(file.buffer, watermarkText);
    sendNodeJson(res, 200, {
      totalPages: result.totalPages,
      previewCount: result.previewCount,
      pages: result.pages,
      coverDataUrl: result.coverDataUrl,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'تعذر معالجة ملف PDF.';
    sendNodeJson(res, 400, { error: message });
  }
}
