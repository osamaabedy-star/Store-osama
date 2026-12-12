import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const ADMIN_EMAIL = 'osamaabedy@gmail.com';
export const MAX_PREVIEW_PAGES = 7;
export const MAX_PDF_BYTES = 28 * 1024 * 1024; // 28MB
const FALLBACK_FIREBASE_PROJECT_ID = 'project-2bfbe41f-0137-4512-aef';
const FALLBACK_FIRESTORE_DATABASE_ID = 'ai-studio-14083814-f88c-4e8a-af6e-3199687c7ad7';
const FALLBACK_FIREBASE_API_KEY = 'AIzaSyBmcuxJRYuBcTnX6CXKH9vMe5T9MSuVAhA';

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
  const candidates = [path.resolve(process.cwd(), 'firebase-applet-config.json')];
  try {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.resolve(currentDir, '..', 'firebase-applet-config.json'));
  } catch {
    // Fallback cleanly if import.meta.url is unavailable in bundled runtimes
  }

  for (const cfgPath of candidates) {
    try {
      if (fs.existsSync(cfgPath)) {
        const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
        if (raw.projectId && raw.projectId !== 'remixed-project-id') {
          return {
            projectId: process.env.FIREBASE_PROJECT_ID || raw.projectId,
            firestoreDatabaseId: raw.firestoreDatabaseId || FALLBACK_FIRESTORE_DATABASE_ID,
            apiKey: raw.apiKey || FALLBACK_FIREBASE_API_KEY,
          };
        }
      }
    } catch {
      // Try next candidate
    }
  }

  return {
    projectId: process.env.FIREBASE_PROJECT_ID || FALLBACK_FIREBASE_PROJECT_ID,
    firestoreDatabaseId: FALLBACK_FIRESTORE_DATABASE_ID,
    apiKey: FALLBACK_FIREBASE_API_KEY,
  };
}

export function loadFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID) {
    return process.env.FIREBASE_PROJECT_ID;
  }
  return loadFirebaseClientConfig().projectId;
}

export async function verifyBearerToken(
  authHeader: string | string[] | undefined
): Promise<{ uid: string; email: string } | null> {
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!raw || !raw.startsWith('Bearer ')) return null;
  const idToken = raw.slice('Bearer '.length).trim();
  if (!idToken) return null;

  const cfg = loadFirebaseClientConfig();
  if (!cfg.apiKey) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ idToken }),
      }
    );
    if (!response.ok) return null;

    const payload = (await response.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        disabled?: boolean;
      }>;
    };

    const user = payload.users?.[0];
    if (!user || user.disabled || !user.email || !user.emailVerified || !user.localId) {
      return null;
    }
    if (user.email.toLowerCase() !== ADMIN_EMAIL) return null;
    return { uid: user.localId, email: user.email };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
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

interface FirestoreMapValue {
  fields?: Record<string, { stringValue?: string }>;
}

interface FirestoreRestDoc {
  name?: string;
  updateTime?: string;
  fields?: {
    noteId?: { stringValue?: string };
    noteTitle?: { stringValue?: string };
    driveUrl?: { stringValue?: string };
    items?: {
      arrayValue?: {
        values?: Array<{ mapValue?: FirestoreMapValue }>;
      };
    };
    redeemedIndices?: {
      arrayValue?: {
        values?: Array<{ integerValue?: string; doubleValue?: number }>;
      };
    };
    isRevoked?: { booleanValue?: boolean };
    usedCount?: { integerValue?: string; doubleValue?: number };
    expiresAt?: { timestampValue?: string };
  };
}

export interface VerifiedBundleDownloadItem {
  noteId: string;
  noteTitle: string;
  downloadUrl: string;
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
  items: VerifiedBundleDownloadItem[];
  redeemedIndices: number[];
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

    const rawItems = fields.items?.arrayValue?.values || [];
    const parsedItems: VerifiedBundleDownloadItem[] = [];
    for (const entry of rawItems) {
      const m = entry.mapValue?.fields;
      if (!m) continue;
      const itemNoteId = m.noteId?.stringValue || '';
      const itemTitle = m.noteTitle?.stringValue || 'المذكرة';
      const itemDriveUrl = m.driveUrl?.stringValue || '';
      const itemSrc = extractDriveSource(itemDriveUrl);
      if (itemNoteId && itemSrc) {
        parsedItems.push({
          noteId: itemNoteId,
          noteTitle: itemTitle,
          downloadUrl: itemSrc.downloadUrl,
        });
      }
    }

    const primarySource = extractDriveSource(driveUrl);
    if (parsedItems.length === 0) {
      if (!primarySource) {
        return { ok: false, status: 400, error: 'رابط الملف المرتبط بالكود غير صالح.' };
      }
      parsedItems.push({
        noteId,
        noteTitle,
        downloadUrl: primarySource.downloadUrl,
      });
    }

    const cleanExpected = expectedNoteId ? expectedNoteId.trim() : '';
    if (cleanExpected) {
      const matchesNote = parsedItems.some((it) => it.noteId === cleanExpected);
      if (!matchesNote) {
        return {
          ok: false,
          status: 403,
          error: `هذا الكود مخصص لمذكرة أخرى (${noteTitle}).`,
        };
      }
    }

    const redeemedRaw = fields.redeemedIndices?.arrayValue?.values || [];
    const redeemedIndices = redeemedRaw
      .map((v) =>
        v.integerValue !== undefined
          ? Number(v.integerValue)
          : v.doubleValue !== undefined
          ? Number(v.doubleValue)
          : -1
      )
      .filter((n) => Number.isInteger(n) && n >= 0 && n < parsedItems.length);

    return {
      ok: true,
      code,
      docName: docData.name,
      updateTime: docData.updateTime,
      usedCount,
      noteId,
      noteTitle,
      downloadUrl: parsedItems[0].downloadUrl,
      items: parsedItems,
      redeemedIndices: Array.from(new Set(redeemedIndices)),
    };
  } catch {
    return { ok: false, status: 500, error: 'تعذر التحقق من الكود حالياً.' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function consumeDownloadCodeInFirestore(
  record: VerifiedDownloadCodeRecord,
  targetItemIndex?: number
): Promise<boolean> {
  const cfg = loadFirebaseClientConfig();
  if (!cfg.projectId || !cfg.apiKey) return false;

  const commitUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}` +
    `/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}` +
    `/documents:commit?key=${encodeURIComponent(cfg.apiKey)}`;

  const isBundle = record.items.length > 1 && targetItemIndex !== undefined;
  let updateFields: Record<string, unknown>;
  let fieldPaths: string[];

  if (isBundle) {
    if (
      !Number.isInteger(targetItemIndex) ||
      targetItemIndex < 0 ||
      targetItemIndex >= record.items.length ||
      record.redeemedIndices.includes(targetItemIndex)
    ) {
      return false;
    }
    const nextRedeemed = Array.from(new Set([...record.redeemedIndices, targetItemIndex])).sort(
      (a, b) => a - b
    );
    const allDownloaded = nextRedeemed.length >= record.items.length;
    const nextUsedCount = allDownloaded ? record.usedCount + 1 : record.usedCount;

    const redeemedValues = nextRedeemed.map((idx) => ({ integerValue: String(idx) }));
    if (allDownloaded) {
      updateFields = {
        isRevoked: { booleanValue: true },
        usedCount: { integerValue: String(nextUsedCount) },
        redeemedIndices: { arrayValue: { values: redeemedValues } },
      };
      fieldPaths = ['isRevoked', 'usedCount', 'redeemedIndices', 'updatedAt'];
    } else {
      updateFields = {
        redeemedIndices: { arrayValue: { values: redeemedValues } },
      };
      fieldPaths = ['redeemedIndices', 'updatedAt'];
    }
  } else {
    const nextUsedCount = record.usedCount + 1;
    updateFields = {
      isRevoked: { booleanValue: true },
      usedCount: { integerValue: String(nextUsedCount) },
    };
    fieldPaths = ['isRevoked', 'usedCount', 'updatedAt'];
  }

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
              fields: updateFields,
            },
            updateMask: {
              fieldPaths,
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
