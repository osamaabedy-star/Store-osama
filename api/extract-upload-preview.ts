import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  MAX_PDF_BYTES,
  requireAdminBearerToken,
  sendNodeJson,
} from './_shared.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

async function readRequestBuffer(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('حجم ملف PDF يتجاوز الحد الأقصى المسموح.');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function parseMultipartForm(
  rawBody: Buffer,
  contentType: string
): { pdfBuffer: Buffer | null; watermarkText: string } {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) {
    return {
      pdfBuffer: rawBody.subarray(0, 5).toString('ascii') === '%PDF-' ? rawBody : null,
      watermarkText: 'متجر أستاذ أسامة إبراهيم',
    };
  }

  const boundaryStr = `--${boundaryMatch[1] || boundaryMatch[2]}`;
  const boundaryBuf = Buffer.from(boundaryStr, 'latin1');
  const headerSep = Buffer.from('\r\n\r\n', 'latin1');

  let pdfBuffer: Buffer | null = null;
  let watermarkText = 'متجر أستاذ أسامة إبراهيم';

  let pos = rawBody.indexOf(boundaryBuf);
  while (pos !== -1) {
    const partStart = pos + boundaryBuf.length;
    if (rawBody.subarray(partStart, partStart + 2).toString('latin1') === '--') {
      break;
    }
    const afterCrlf =
      rawBody[partStart] === 13 && rawBody[partStart + 1] === 10 ? partStart + 2 : partStart;
    const headerEnd = rawBody.indexOf(headerSep, afterCrlf);
    if (headerEnd === -1) break;

    const nextBoundary = rawBody.indexOf(boundaryBuf, headerEnd + 4);
    if (nextBoundary === -1) break;

    const headerText = rawBody.subarray(afterCrlf, headerEnd).toString('utf8');
    let contentEnd = nextBoundary;
    if (rawBody[contentEnd - 2] === 13 && rawBody[contentEnd - 1] === 10) {
      contentEnd -= 2;
    }
    const contentBuf = rawBody.subarray(headerEnd + 4, contentEnd);
    const nameMatch = headerText.match(/name="([^"]+)"/i);
    const fieldName = nameMatch ? nameMatch[1] : '';

    if (fieldName === 'pdf') {
      pdfBuffer = contentBuf;
    } else if (fieldName === 'watermarkText') {
      const text = contentBuf.toString('utf8').trim();
      if (text) watermarkText = text;
    }

    pos = nextBoundary;
  }

  return { pdfBuffer, watermarkText };
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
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

    const rawBody = await readRequestBuffer(req, MAX_PDF_BYTES + 512 * 1024);
    const contentType = String(req.headers['content-type'] || '');
    const { pdfBuffer, watermarkText } = parseMultipartForm(rawBody, contentType);

    if (!pdfBuffer || pdfBuffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      sendNodeJson(res, 400, { error: 'يرجى اختيار ملف PDF صالح.' });
      return;
    }

    if (process.env.VERCEL === '1') {
      if (pdfBuffer.length <= 3_000_000) {
        sendNodeJson(res, 200, { fallbackPdfBase64: pdfBuffer.toString('base64') });
        return;
      }
      sendNodeJson(res, 400, {
        error: 'يتم معالجة الملفات المحلية الكبيرة مباشرة داخل المتصفح.',
      });
      return;
    }

    const { renderProtectedPreviewPages } = await import('./_previewRender.js');
    const result = await renderProtectedPreviewPages(pdfBuffer, watermarkText);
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
