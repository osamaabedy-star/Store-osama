import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import {
  extractDriveSource,
  fetchLimitedBuffer,
  incrementNoteDownloadCountInFirestore,
  MAX_PDF_BYTES,
  requireAdminBearerToken,
  verifyFreeNoteFromFirestore,
} from './api/_shared.js';
import { renderProtectedPreviewPages } from './api/_previewRender.js';
import redeemDownloadHandler from './api/redeem-download.js';
import adminDownloadCodesHandler from './api/admin/download-codes.js';
import adminMigrateStorageHandler from './api/admin/migrate-storage.js';
import appIconHandler from './api/app-icon.js';
import manifestHandler from './api/manifest.js';
import previewImageHandler from './api/preview-image.js';
import sitemapHandler from './api/sitemap.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use((_req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PDF_BYTES },
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/sitemap', async (req: Request, res: Response) => {
    await sitemapHandler(req, res);
  });

  app.get('/sitemap.xml', async (req: Request, res: Response) => {
    await sitemapHandler(req, res);
  });

  app.get('/manifest.webmanifest', async (req: Request, res: Response) => {
    await manifestHandler(req, res);
  });

  app.get('/api/manifest', async (req: Request, res: Response) => {
    await manifestHandler(req, res);
  });

  app.get('/api/app-icon', async (req: Request, res: Response) => {
    await appIconHandler(req, res);
  });

  app.get('/api/preview-image', async (req: Request, res: Response) => {
    await previewImageHandler(req, res);
  });

  // Use the exact same hardened handlers as Vercel serverless functions
  app.post('/api/redeem-download', async (req: Request, res: Response) => {
    await redeemDownloadHandler(req, res);
  });

  app.all('/api/admin/download-codes', async (req: Request, res: Response) => {
    await adminDownloadCodesHandler(req, res);
  });

  app.post('/api/admin/migrate-storage', async (req: Request, res: Response) => {
    await adminMigrateStorageHandler(req, res);
  });

  app.post('/api/free-download', async (req: Request, res: Response) => {
    const body = req.body as { noteId?: unknown };
    const noteId = typeof body?.noteId === 'string' ? body.noteId : '';

    const check = await verifyFreeNoteFromFirestore(noteId, req.headers.authorization);
    if (!check.ok) {
      res.status(check.status).json({ error: check.error });
      return;
    }

    let pdfBuffer: Buffer | null = null;
    try {
      pdfBuffer = await fetchLimitedBuffer(check.downloadUrl);
    } catch {
      pdfBuffer = null;
    }

    await incrementNoteDownloadCountInFirestore(check.noteId);

    if (!pdfBuffer) {
      res.json({
        mode: 'redirect',
        noteId: check.noteId,
        noteTitle: check.noteTitle,
        downloadUrl: check.downloadUrl,
      });
      return;
    }

    const encodedTitle = encodeURIComponent(check.noteTitle);
    res.status(200);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="study-note.pdf"; filename*=UTF-8''${encodedTitle}.pdf`
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Note-Id', check.noteId);
    res.setHeader('X-Note-Title', encodedTitle);
    res.send(pdfBuffer);
  });

  app.post('/api/extract-drive-preview', async (req: Request, res: Response) => {
    const authResult = await requireAdminBearerToken(req.headers.authorization);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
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
      res.json({
        driveFileId: source.fileId,
        totalPages: result.totalPages,
        previewCount: result.previewCount,
        pages: result.pages,
        coverDataUrl: result.coverDataUrl,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'حدث خطأ أثناء استخراج صفحات المعاينة.';
      res.status(400).json({ error: message });
    }
  });

  app.post(
    '/api/extract-upload-preview',
    async (req: Request, res: Response, next) => {
      const authResult = await requireAdminBearerToken(req.headers.authorization);
      if (!authResult.ok) {
        res.status(authResult.status).json({ error: authResult.error });
        return;
      }
      next();
    },
    upload.single('pdf'),
    async (req: Request, res: Response) => {
    const file = req.file;
    if (!file || !file.buffer || file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      res.status(400).json({ error: 'يرجى اختيار ملف PDF صالح.' });
      return;
    }

    const watermarkText =
      typeof req.body?.watermarkText === 'string'
        ? req.body.watermarkText
        : 'متجر أستاذ أسامة إبراهيم';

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
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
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
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
