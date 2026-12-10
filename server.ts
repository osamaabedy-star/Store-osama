import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import * as mupdf from 'mupdf';
import sharp from 'sharp';
import { initializeApp as initializeAdminApp, getApps as getAdminApps, getApp as getAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ADMIN_EMAIL = 'osamaabedy@gmail.com';
const MAX_PREVIEW_PAGES = 7;
const MAX_PDF_BYTES = 28 * 1024 * 1024; // 28MB

interface FirebaseAppletConfig {
  projectId?: string;
}

function loadFirebaseProjectId(): string | null {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
    if (!raw.projectId || raw.projectId === 'remixed-project-id') return null;
    return raw.projectId;
  } catch {
    return null;
  }
}

const firebaseProjectId = loadFirebaseProjectId();
const adminApp = firebaseProjectId
  ? (getAdminApps().length ? getAdminApp() : initializeAdminApp({ projectId: firebaseProjectId }))
  : null;

async function verifyAdminRequest(req: Request): Promise<{ uid: string; email: string } | null> {
  if (!adminApp) return null;
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) return null;

  try {
    const decoded = await getAdminAuth(adminApp).verifyIdToken(idToken);
    if (!decoded.email || !decoded.email_verified) return null;
    if (decoded.email.toLowerCase() !== ADMIN_EMAIL) return null;
    return { uid: decoded.uid, email: decoded.email };
  } catch {
    return null;
  }
}

function extractDriveSource(rawUrl: string): { fileId: string; downloadUrl: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== 'drive.google.com' && host !== 'docs.google.com') {
    return null;
  }

  const docsMatch = parsed.pathname.match(/\/document\/d\/([a-zA-Z0-9_-]{10,})/);
  if (docsMatch) {
    return {
      fileId: docsMatch[1],
      downloadUrl: `https://docs.google.com/document/d/${encodeURIComponent(docsMatch[1])}/export?format=pdf`,
    };
  }

  const slidesMatch = parsed.pathname.match(/\/presentation\/d\/([a-zA-Z0-9_-]{10,})/);
  if (slidesMatch) {
    return {
      fileId: slidesMatch[1],
      downloadUrl: `https://docs.google.com/presentation/d/${encodeURIComponent(slidesMatch[1])}/export/pdf`,
    };
  }

  const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
  if (fileMatch) {
    return {
      fileId: fileMatch[1],
      downloadUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileMatch[1])}`,
    };
  }

  const genericMatch = parsed.pathname.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (genericMatch) {
    return {
      fileId: genericMatch[1],
      downloadUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(genericMatch[1])}`,
    };
  }

  const idParam = parsed.searchParams.get('id');
  if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) {
    return {
      fileId: idParam,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(idParam)}`,
    };
  }

  return null;
}

function isAllowedDriveDownloadHost(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'drive.google.com' ||
      host === 'docs.google.com' ||
      host === 'drive.usercontent.google.com' ||
      host.endsWith('.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

function extractConfirmUrlFromHtml(html: string): string | null {
  const actionMatch = html.match(/action="(https:\/\/[^"]+)"/i);
  if (!actionMatch) return null;
  const actionUrl = actionMatch[1].replace(/&amp;/g, '&');
  if (!isAllowedDriveDownloadHost(actionUrl)) return null;

  const target = new URL(actionUrl);
  const inputRegex = /<input[^>]+type="hidden"[^>]+name="([^"]+)"[^>]+value="([^"]*)"/gi;
  let match: RegExpExecArray | null;
  while ((match = inputRegex.exec(html)) !== null) {
    target.searchParams.set(match[1], match[2]);
  }
  return target.toString();
}

async function fetchLimitedBuffer(urlStr: string, depth = 0): Promise<Buffer> {
  if (depth > 4) {
    throw new Error('تجاوزت إعادة التوجيه الحد المسموح.');
  }
  if (!isAllowedDriveDownloadHost(urlStr)) {
    throw new Error('الرابط غير مسموح به. يجب أن يكون من Google Drive فقط.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(urlStr, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; StudyNotesPreviewer/1.0)',
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new Error('رابط إعادة توجيه غير مكتمل من Google Drive.');
      const nextUrl = new URL(location, urlStr).toString();
      return fetchLimitedBuffer(nextUrl, depth + 1);
    }

    if (!response.ok) {
      throw new Error(`تعذر جلب الملف من Google Drive (رمز الحالة ${response.status}).`);
    }

    const contentLength = Number(response.headers.get('content-length') || '0');
    if (contentLength > MAX_PDF_BYTES) {
      throw new Error('حجم ملف PDF يتجاوز الحد الأقصى المسموح (28 ميجابايت).');
    }

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_PDF_BYTES) {
      throw new Error('حجم ملف PDF يتجاوز الحد الأقصى المسموح (28 ميجابايت).');
    }

    const buffer = Buffer.from(arrayBuffer);
    const isPdf = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    if (!isPdf) {
      const textSample = buffer.subarray(0, 8192).toString('utf8');
      if (textSample.includes('confirm=') || textSample.includes('download-form')) {
        const confirmUrl = extractConfirmUrlFromHtml(textSample);
        if (confirmUrl) {
          return fetchLimitedBuffer(confirmUrl, depth + 1);
        }
      }
      throw new Error(
        'لم يتمكن الخادم من قراءة ملف PDF. تأكد من أن صلاحية المشاركة في Google Drive مضبوطة على: "أي شخص لديه الرابط" (Anyone with the link) وأن الملف بصيغة PDF.'
      );
    }

    return buffer;
  } finally {
    clearTimeout(timeout);
  }
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function renderProtectedPreviewPages(
  pdfBuffer: Buffer,
  watermarkText: string
): Promise<{ totalPages: number; previewCount: number; pages: string[]; coverDataUrl: string }> {
  const doc = mupdf.Document.openDocument(pdfBuffer, 'application/pdf');
  const pages: string[] = [];
  let coverDataUrl = '';
  let totalPages = 0;

  try {
    totalPages = doc.countPages();
    if (totalPages < 1) {
      throw new Error('ملف PDF فارغ ولا يحتوي على صفحات.');
    }

    const previewCount = Math.min(totalPages, MAX_PREVIEW_PAGES);
    const safeWatermark = escapeXml(watermarkText.trim().slice(0, 48) || 'مكتبة المذكرات · للمعاينة فقط');

    for (let i = 0; i < previewCount; i++) {
      const page = doc.loadPage(i);
      try {
        const bounds = page.getBounds();
        const pageWidth = Math.max(bounds[2] - bounds[0], 1);
        const scale = Math.min(2.0, Math.max(1.0, 960 / pageWidth));
        const pixmap = page.toPixmap(
          mupdf.Matrix.scale(scale, scale),
          mupdf.ColorSpace.DeviceRGB,
          false,
          true
        );

        let pngBuffer: Buffer;
        try {
          pngBuffer = Buffer.from(pixmap.asPNG());
        } finally {
          pixmap.destroy();
        }

        if (i === 0) {
          let coverBuf = await sharp(pngBuffer)
            .resize({
              width: 520,
              withoutEnlargement: true,
            })
            .jpeg({ quality: 74, mozjpeg: true })
            .toBuffer();

          if (coverBuf.length > 95_000) {
            coverBuf = await sharp(pngBuffer)
              .resize({
                width: 420,
                withoutEnlargement: true,
              })
              .jpeg({ quality: 60, mozjpeg: true })
              .toBuffer();
          }
          coverDataUrl = `data:image/jpeg;base64,${coverBuf.toString('base64')}`;
        }

        const { data: resizedPng, info } = await sharp(pngBuffer)
          .resize({
            width: 820,
            withoutEnlargement: true,
          })
          .png()
          .toBuffer({ resolveWithObject: true });

        const w = info.width;
        const h = info.height;
        const footerH = Math.min(32, Math.max(16, Math.round(h * 0.05)));

        const watermarkSvg = Buffer.from(`
          <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
            <g transform="rotate(-32 ${w / 2} ${h / 2})" opacity="0.16">
              <text x="50%" y="25%" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(w * 0.042)}" font-weight="700" fill="#141413">${safeWatermark}</text>
              <text x="50%" y="52%" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(w * 0.048)}" font-weight="700" fill="#0F5C4D">${safeWatermark} · صفحة ${i + 1}</text>
              <text x="50%" y="78%" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(w * 0.042)}" font-weight="700" fill="#141413">${safeWatermark}</text>
            </g>
            <rect x="0" y="${h - footerH}" width="${w}" height="${footerH}" fill="rgba(250, 249, 246, 0.85)" />
            <text x="${w / 2}" y="${h - Math.round(footerH * 0.34)}" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="600" fill="#5C5A54">معاينة محمية (${i + 1} من ${previewCount}) — ${safeWatermark}</text>
          </svg>
        `);

        let jpegBuffer = await sharp(resizedPng)
          .composite([{ input: watermarkSvg, top: 0, left: 0 }])
          .jpeg({ quality: 72, mozjpeg: true })
          .toBuffer();

        if (jpegBuffer.length > 420_000) {
          jpegBuffer = await sharp(jpegBuffer)
            .resize({ width: 680, withoutEnlargement: true })
            .jpeg({ quality: 58, mozjpeg: true })
            .toBuffer();
        }

        pages.push(`data:image/jpeg;base64,${jpegBuffer.toString('base64')}`);
      } finally {
        page.destroy();
      }
    }

    return { totalPages, previewCount, pages, coverDataUrl };
  } finally {
    doc.destroy();
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PDF_BYTES },
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/extract-drive-preview', async (req: Request, res: Response) => {
    const adminUser = await verifyAdminRequest(req);
    if (!adminUser) {
      res.status(401).json({ error: 'غير مصرح. يرجى تسجيل الدخول بحساب البائع المعتمد.' });
      return;
    }

    const body = req.body as { driveUrl?: unknown; watermarkText?: unknown };
    if (typeof body?.driveUrl !== 'string' || !body.driveUrl.trim()) {
      res.status(400).json({ error: 'يرجى إدخال رابط Google Drive صحيح.' });
      return;
    }

    const source = extractDriveSource(body.driveUrl);
    if (!source) {
      res.status(400).json({
        error: 'صيغة رابط Google Drive غير صحيحة. تأكد من نسخ رابط المشاركة مثل: https://drive.google.com/file/d/.../view',
      });
      return;
    }

    const watermarkText = typeof body.watermarkText === 'string' ? body.watermarkText : 'مكتبة المذكرات';

    try {
      const pdfBuffer = await fetchLimitedBuffer(source.downloadUrl);
      const result = await renderProtectedPreviewPages(pdfBuffer, watermarkText);
      res.json({
        driveFileId: source.fileId,
        totalPages: result.totalPages,
        previewCount: result.previewCount,
        pages: result.pages,
        coverDataUrl: result.coverDataUrl,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'حدث خطأ أثناء استخراج صفحات المعاينة.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/extract-upload-preview', upload.single('pdf'), async (req: Request, res: Response) => {
    const adminUser = await verifyAdminRequest(req);
    if (!adminUser) {
      res.status(401).json({ error: 'غير مصرح. يرجى تسجيل الدخول بحساب البائع المعتمد.' });
      return;
    }

    const file = req.file;
    if (!file || !file.buffer || file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      res.status(400).json({ error: 'يرجى اختيار ملف PDF صالح.' });
      return;
    }

    const watermarkText = typeof req.body?.watermarkText === 'string' ? req.body.watermarkText : 'مكتبة المذكرات';

    try {
      const result = await renderProtectedPreviewPages(file.buffer, watermarkText);
      res.json({
        totalPages: result.totalPages,
        previewCount: result.previewCount,
        pages: result.pages,
        coverDataUrl: result.coverDataUrl,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'تعذر معالجة ملف PDF.';
      res.status(400).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
