import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import {
  consumeDownloadCodeInFirestore,
  extractDriveSource,
  fetchLimitedBuffer,
  incrementNoteDownloadCountInFirestore,
  MAX_PDF_BYTES,
  verifyBearerToken,
  verifyDownloadCodeFromFirestore,
  verifyFreeNoteFromFirestore,
} from './api/_shared.js';
import { renderProtectedPreviewPages } from './api/_previewRender.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

  app.post('/api/redeem-download', async (req: Request, res: Response) => {
    const body = req.body as { code?: unknown; noteId?: unknown };
    const rawCode = typeof body?.code === 'string' ? body.code : '';
    const expectedNoteId = typeof body?.noteId === 'string' ? body.noteId : '';

    const check = await verifyDownloadCodeFromFirestore(rawCode, expectedNoteId);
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

    const consumed = await consumeDownloadCodeInFirestore(check);
    if (!consumed) {
      res.status(409).json({
        error: 'تم استخدام هذا الكود بالفعل. تواصل مع أستاذ أسامة لإعادة تفعيله عند الحاجة.',
      });
      return;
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
    const adminUser = await verifyBearerToken(req.headers.authorization);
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

  app.post('/api/extract-upload-preview', upload.single('pdf'), async (req: Request, res: Response) => {
    const adminUser = await verifyBearerToken(req.headers.authorization);
    if (!adminUser) {
      res.status(401).json({ error: 'غير مصرح. يرجى تسجيل الدخول بحساب البائع المعتمد.' });
      return;
    }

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
