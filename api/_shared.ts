import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  getApp as getAdminApp,
  getApps as getAdminApps,
  initializeApp as initializeAdminApp,
} from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

export const ADMIN_EMAIL = 'osamaabedy@gmail.com';
export const MAX_PREVIEW_PAGES = 7;
export const MAX_PDF_BYTES = 28 * 1024 * 1024; // 28MB
const FALLBACK_FIREBASE_PROJECT_ID = 'project-2bfbe41f-0137-4512-aef';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  apiKey?: string;
}

export function loadFirebaseClientConfig(): {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey: string;
} {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(currentDir, '..', 'firebase-applet-config.json'),
  ];

  for (const cfgPath of candidates) {
    try {
      if (fs.existsSync(cfgPath)) {
        const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
        if (raw.projectId && raw.projectId !== 'remixed-project-id') {
          return {
            projectId: process.env.FIREBASE_PROJECT_ID || raw.projectId,
            firestoreDatabaseId: raw.firestoreDatabaseId || '(default)',
            apiKey: raw.apiKey || '',
          };
        }
      }
    } catch {
      // Try next candidate
    }
  }

  return {
    projectId: process.env.FIREBASE_PROJECT_ID || FALLBACK_FIREBASE_PROJECT_ID,
    firestoreDatabaseId: '(default)',
    apiKey: '',
  };
}

export function loadFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID) {
    return process.env.FIREBASE_PROJECT_ID;
  }
  return loadFirebaseClientConfig().projectId;
}

function getOrInitAdminApp() {
  if (getAdminApps().length > 0) {
    return getAdminApp();
  }
  return initializeAdminApp({ projectId: loadFirebaseProjectId() });
}

export async function verifyBearerToken(
  authHeader: string | string[] | undefined
): Promise<{ uid: string; email: string } | null> {
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!raw || !raw.startsWith('Bearer ')) return null;
  const idToken = raw.slice('Bearer '.length).trim();
  if (!idToken) return null;

  try {
    const adminApp = getOrInitAdminApp();
    const decoded = await getAdminAuth(adminApp).verifyIdToken(idToken);
    if (!decoded.email || !decoded.email_verified) return null;
    if (decoded.email.toLowerCase() !== ADMIN_EMAIL) return null;
    return { uid: decoded.uid, email: decoded.email };
  } catch {
    return null;
  }
}

export function extractDriveSource(
  rawUrl: string
): { fileId: string; downloadUrl: string } | null {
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

export function isAllowedDriveDownloadHost(urlStr: string): boolean {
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

export async function fetchLimitedBuffer(urlStr: string, depth = 0): Promise<Buffer> {
  if (depth > 4) {
    throw new Error('تجاوزت إعادة التوجيه الحد المسموح.');
  }
  if (!isAllowedDriveDownloadHost(urlStr)) {
    throw new Error('الرابط غير مسموح به. يجب أن يكون من Google Drive فقط.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 24000);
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

export async function renderProtectedPreviewPages(
  pdfBuffer: Buffer,
  watermarkText: string
): Promise<{ totalPages: number; previewCount: number; pages: string[]; coverDataUrl: string }> {
  const mupdf = await import('mupdf');
  const sharpMod = await import('sharp');
  const sharp = sharpMod.default;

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
    const safeWatermark = escapeXml(
      watermarkText.trim().slice(0, 48) || 'متجر أستاذ أسامة إبراهيم'
    );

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
              width: 500,
              withoutEnlargement: true,
            })
            .jpeg({ quality: 72, mozjpeg: true })
            .toBuffer();

          if (coverBuf.length > 90_000) {
            coverBuf = await sharp(pngBuffer)
              .resize({
                width: 400,
                withoutEnlargement: true,
              })
              .jpeg({ quality: 58, mozjpeg: true })
              .toBuffer();
          }
          coverDataUrl = `data:image/jpeg;base64,${coverBuf.toString('base64')}`;
        }

        const { data: resizedPng, info } = await sharp(pngBuffer)
          .resize({
            width: 800,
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
          .jpeg({ quality: 70, mozjpeg: true })
          .toBuffer();

        if (jpegBuffer.length > 260_000) {
          jpegBuffer = await sharp(jpegBuffer)
            .resize({ width: 660, withoutEnlargement: true })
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

export function sendNodeJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

export async function readNodeJsonBody(
  req: IncomingMessage & { body?: unknown }
): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

interface FirestoreRestDoc {
  name?: string;
  updateTime?: string;
  fields?: {
    noteId?: { stringValue?: string };
    noteTitle?: { stringValue?: string };
    driveUrl?: { stringValue?: string };
    isRevoked?: { booleanValue?: boolean };
    usedCount?: { integerValue?: string; doubleValue?: number };
    expiresAt?: { timestampValue?: string };
  };
}

export interface VerifiedDownloadCodeRecord {
  ok: true;
  code: string;
  docName: string;
  updateTime: string;
  usedCount: number;
  noteId: string;
  noteTitle: string;
  downloadUrl: string;
}

export async function verifyDownloadCodeFromFirestore(
  rawCode: string,
  expectedNoteId?: string
): Promise<VerifiedDownloadCodeRecord | { ok: false; status: number; error: string }> {
  const code = rawCode.replace(/[\s-]+/g, '').toUpperCase();
  if (!/^[A-Z0-9]{8,32}$/.test(code)) {
    return { ok: false, status: 400, error: 'كود التحميل غير صالح.' };
  }

  const cfg = loadFirebaseClientConfig();
  if (!cfg.projectId || !cfg.apiKey) {
    return { ok: false, status: 500, error: 'إعدادات قاعدة البيانات غير مكتملة.' };
  }

  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}` +
    `/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}` +
    `/documents/downloadCodes/${encodeURIComponent(code)}` +
    `?key=${encodeURIComponent(cfg.apiKey)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        status: 404,
        error: 'كود التحميل غير صحيح أو منتهي الصلاحية أو تم إيقافه.',
      };
    }

    const docData = (await response.json()) as FirestoreRestDoc;
    const fields = docData.fields;
    if (!fields || !docData.name || !docData.updateTime) {
      return { ok: false, status: 404, error: 'كود التحميل غير صحيح.' };
    }

    const noteId = fields.noteId?.stringValue || '';
    const noteTitle = fields.noteTitle?.stringValue || 'المذكرة';
    const driveUrl = fields.driveUrl?.stringValue || '';
    const isRevoked = Boolean(fields.isRevoked?.booleanValue);
    const rawUsed =
      fields.usedCount?.integerValue !== undefined
        ? Number(fields.usedCount.integerValue)
        : fields.usedCount?.doubleValue !== undefined
        ? Number(fields.usedCount.doubleValue)
        : 0;
    const usedCount = Number.isFinite(rawUsed) && rawUsed >= 0 ? Math.floor(rawUsed) : 0;
    const expiresAtMs = fields.expiresAt?.timestampValue
      ? Date.parse(fields.expiresAt.timestampValue)
      : 0;

    if (isRevoked) {
      return { ok: false, status: 403, error: 'تم إيقاف هذا الكود أو استخدامه مسبقاً.' };
    }
    if (!expiresAtMs || expiresAtMs <= Date.now()) {
      return { ok: false, status: 403, error: 'انتهت صلاحية هذا الكود.' };
    }
    if (expectedNoteId && expectedNoteId.trim() && noteId !== expectedNoteId.trim()) {
      return {
        ok: false,
        status: 403,
        error: `هذا الكود مخصص لمذكرة أخرى (${noteTitle}).`,
      };
    }

    const source = extractDriveSource(driveUrl);
    if (!source) {
      return { ok: false, status: 400, error: 'رابط الملف المرتبط بالكود غير صالح.' };
    }

    return {
      ok: true,
      code,
      docName: docData.name,
      updateTime: docData.updateTime,
      usedCount,
      noteId,
      noteTitle,
      downloadUrl: source.downloadUrl,
    };
  } catch {
    return { ok: false, status: 500, error: 'تعذر التحقق من الكود حالياً.' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function consumeDownloadCodeInFirestore(
  record: VerifiedDownloadCodeRecord
): Promise<boolean> {
  const cfg = loadFirebaseClientConfig();
  if (!cfg.projectId || !cfg.apiKey) return false;

  const commitUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}` +
    `/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}` +
    `/documents:commit?key=${encodeURIComponent(cfg.apiKey)}`;

  const nextUsedCount = record.usedCount + 1;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(commitUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: record.docName,
              fields: {
                isRevoked: { booleanValue: true },
                usedCount: { integerValue: String(nextUsedCount) },
              },
            },
            updateMask: {
              fieldPaths: ['isRevoked', 'usedCount', 'updatedAt'],
            },
            updateTransforms: [
              {
                fieldPath: 'updatedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
            currentDocument: {
              updateTime: record.updateTime,
            },
          },
        ],
      }),
    });

    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

export interface VerifiedFreeNoteRecord {
  ok: true;
  noteId: string;
  noteTitle: string;
  downloadUrl: string;
}

export async function verifyFreeNoteFromFirestore(
  rawNoteId: string,
  authHeader?: string | string[]
): Promise<VerifiedFreeNoteRecord | { ok: false; status: number; error: string }> {
  const noteId = rawNoteId.trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(noteId)) {
    return { ok: false, status: 400, error: 'معرّف المذكرة غير صالح.' };
  }

  const cfg = loadFirebaseClientConfig();
  if (!cfg.projectId || !cfg.apiKey) {
    return { ok: false, status: 500, error: 'إعدادات قاعدة البيانات غير مكتملة.' };
  }

  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}` +
    `/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}` +
    `/documents/notes/${encodeURIComponent(noteId)}` +
    `?key=${encodeURIComponent(cfg.apiKey)}`;

  const rawAuth = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  const headers: Record<string, string> = {};
  if (rawAuth && rawAuth.startsWith('Bearer ')) {
    headers.Authorization = rawAuth;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        status: response.status === 403 ? 403 : 404,
        error: 'المذكرة غير متاحة للتحميل حالياً.',
      };
    }

    const docData = (await response.json()) as {
      fields?: {
        title?: { stringValue?: string };
        price?: { integerValue?: string; doubleValue?: number };
        freeDownloadUrl?: { stringValue?: string };
      };
    };

    const fields = docData.fields;
    if (!fields) {
      return { ok: false, status: 404, error: 'تعذر العثور على المذكرة.' };
    }

    const price =
      fields.price?.integerValue !== undefined
        ? Number(fields.price.integerValue)
        : fields.price?.doubleValue !== undefined
        ? Number(fields.price.doubleValue)
        : -1;

    if (price !== 0) {
      return { ok: false, status: 403, error: 'هذه المذكرة مدفوعة وتتطلب كود تحميل.' };
    }

    const freeUrl = fields.freeDownloadUrl?.stringValue || '';
    const source = extractDriveSource(freeUrl);
    if (!source) {
      return { ok: false, status: 400, error: 'رابط تحميل هذه المذكرة غير متاح حالياً.' };
    }

    return {
      ok: true,
      noteId,
      noteTitle: fields.title?.stringValue || 'المذكرة',
      downloadUrl: source.downloadUrl,
    };
  } catch {
    return { ok: false, status: 500, error: 'تعذر تجهيز تحميل المذكرة حالياً.' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function incrementNoteDownloadCountInFirestore(noteId: string): Promise<boolean> {
  const cleanId = noteId.trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) return false;

  const cfg = loadFirebaseClientConfig();
  if (!cfg.projectId || !cfg.apiKey) return false;

  const commitUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}` +
    `/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}` +
    `/documents:commit?key=${encodeURIComponent(cfg.apiKey)}`;

  const docPath =
    `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/noteStats/${cleanId}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(commitUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        writes: [
          {
            transform: {
              document: docPath,
              fieldTransforms: [
                {
                  fieldPath: 'downloadCount',
                  increment: { integerValue: '1' },
                },
                {
                  fieldPath: 'updatedAt',
                  setToServerValue: 'REQUEST_TIME',
                },
              ],
            },
          },
        ],
      }),
    });

    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
