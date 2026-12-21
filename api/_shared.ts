import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  FirebaseAdminConfigError,
  getAdminAuth,
  getAdminDb,
  getAdminStorage,
  getResolvedStorageBucketName,
  getVerifyOnlyAuth,
  isFirebaseAdminConfigured,
  loadFirebaseRuntimeConfig,
} from './_firebaseAdmin.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function makeTimestampLike(ms: number): { toMillis: () => number } {
  const safeMs = Number.isFinite(ms) ? ms : 0;
  return {
    toMillis: () => safeMs,
  };
}

export const ADMIN_EMAIL = 'osamaabedy@gmail.com';
export const MAX_PREVIEW_PAGES = 7;
export const MAX_PDF_BYTES = 28 * 1024 * 1024; // 28MB
export const SIGNED_URL_TTL_SECONDS = 120; // 2 minutes short-lived URL
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const FALLBACK_FIREBASE_API_KEY = 'AIzaSyBmcuxJRYuBcTnX6CXKH9vMe5T9MSuVAhA';

export function loadFirebaseClientConfig(): {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey: string;
  storageBucket: string;
} {
  const runtimeCfg = loadFirebaseRuntimeConfig();
  let apiKey = FALLBACK_FIREBASE_API_KEY;

  const candidates = [path.resolve(process.cwd(), 'firebase-applet-config.json')];
  try {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.resolve(currentDir, '..', 'firebase-applet-config.json'));
  } catch {
    // Ignore when import.meta.url is unavailable
  }

  for (const cfgPath of candidates) {
    try {
      if (fs.existsSync(cfgPath)) {
        const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
        if (raw.apiKey) {
          apiKey = raw.apiKey;
          break;
        }
      }
    } catch {
      // Try next candidate
    }
  }

  return {
    projectId: runtimeCfg.projectId,
    firestoreDatabaseId: runtimeCfg.firestoreDatabaseId,
    storageBucket: runtimeCfg.storageBucket,
    apiKey,
  };
}

export function loadFirebaseProjectId(): string {
  return loadFirebaseRuntimeConfig().projectId;
}

export type AdminAuthVerificationResult =
  | { ok: true; uid: string; email: string; idToken: string }
  | { ok: false; status: 401 | 403 | 503; error: string };

export async function requireAdminBearerToken(
  authHeader: string | string[] | undefined
): Promise<AdminAuthVerificationResult> {
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!raw || !raw.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      error: 'غير مصرح. يرجى تسجيل الدخول بحساب البائع المعتمد.',
    };
  }
  const idToken = raw.slice('Bearer '.length).trim();
  if (!idToken) {
    return {
      ok: false,
      status: 401,
      error: 'غير مصرح. رمز الدخول مفقود.',
    };
  }

  try {
    const useFullAdmin = isFirebaseAdminConfigured();
    const auth = useFullAdmin ? await getAdminAuth() : getVerifyOnlyAuth();
    // When full Admin SDK is configured, check token revocation against Firebase Auth backend;
    // otherwise verify Google RS256 signature & claims without requiring IAM/service account keys.
    const decoded = await auth.verifyIdToken(idToken, useFullAdmin);
    if (!decoded.uid || !decoded.email || decoded.email_verified !== true) {
      return {
        ok: false,
        status: 403,
        error: 'الحساب غير مفعّل أو البريد الإلكتروني غير مؤكد.',
      };
    }
    if (decoded.email.toLowerCase() !== ADMIN_EMAIL) {
      return {
        ok: false,
        status: 403,
        error: 'هذه العملية مخصصة لحساب المدير فقط.',
      };
    }
    return { ok: true, uid: decoded.uid, email: decoded.email, idToken };
  } catch (err) {
    if (err instanceof FirebaseAdminConfigError) {
      return {
        ok: false,
        status: 503,
        error: err.message,
      };
    }
    return {
      ok: false,
      status: 401,
      error: 'انتهت صلاحية الجلسة أو تم إبطال رمز الدخول. يرجى إعادة تسجيل الدخول.',
    };
  }
}

export async function verifyBearerToken(
  authHeader: string | string[] | undefined
): Promise<{ uid: string; email: string } | null> {
  const res = await requireAdminBearerToken(authHeader);
  return res.ok ? { uid: res.uid, email: res.email } : null;
}

const TICKET_ID_SALT = 'osama-notes-ticket-v1:';
const TICKET_CIPHER_SALT = 'osama-notes-cipher-v1:';

export interface TicketPayloadItem {
  noteId: string;
  noteTitle: string;
  driveUrl: string;
  storagePath?: string;
}

export interface TicketDecryptedPayload {
  noteId: string;
  noteTitle: string;
  buyerLabel?: string;
  items: TicketPayloadItem[];
}

export function computeRedeemTicketId(code: string): string {
  const clean = code.replace(/[\s-]+/g, '').toUpperCase();
  return crypto.createHash('sha256').update(`${TICKET_ID_SALT}${clean}`).digest('hex');
}

function deriveTicketEncryptionKey(code: string): Buffer {
  const clean = code.replace(/[\s-]+/g, '').toUpperCase();
  return crypto.createHash('sha256').update(`${TICKET_CIPHER_SALT}${clean}`).digest();
}

export function encryptTicketPayload(code: string, payload: TicketDecryptedPayload): string {
  const iv = crypto.randomBytes(12);
  const key = deriveTicketEncryptionKey(code);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptTicketPayload(
  code: string,
  encPayload: string
): TicketDecryptedPayload | null {
  try {
    const parts = encPayload.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const encrypted = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) return null;
    const key = deriveTicketEncryptionKey(code);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as Partial<TicketDecryptedPayload>;
    if (!parsed || !Array.isArray(parsed.items)) return null;
    return {
      noteId: typeof parsed.noteId === 'string' ? parsed.noteId : '',
      noteTitle: typeof parsed.noteTitle === 'string' ? parsed.noteTitle : 'المذكرة',
      ...(typeof parsed.buyerLabel === 'string' && parsed.buyerLabel.trim()
        ? { buyerLabel: parsed.buyerLabel.trim().slice(0, 80) }
        : {}),
      items: parsed.items.filter(
        (it): it is TicketPayloadItem =>
          Boolean(it && typeof it.noteId === 'string' && typeof it.driveUrl === 'string')
      ),
    };
  } catch {
    return null;
  }
}

export interface FsValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  mapValue?: { fields?: Record<string, FsValue> };
  arrayValue?: { values?: FsValue[] };
}

export interface ParsedFsDocument {
  id: string;
  name: string;
  updateTime: string;
  data: Record<string, unknown>;
  rawFields: Record<string, FsValue>;
}

export function fsRestDocResourceName(collection: string, docId: string): string {
  const cfg = loadFirebaseClientConfig();
  return `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/${collection}/${docId}`;
}

function fsRestEndpoint(subPath: string, includeApiKey = true): string {
  const cfg = loadFirebaseClientConfig();
  const base =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}` +
    `/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}${subPath}`;
  if (!includeApiKey || !cfg.apiKey) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}key=${encodeURIComponent(cfg.apiKey)}`;
}

export function toFsValue(val: unknown): FsValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (
    typeof val === 'object' &&
    typeof (val as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return { timestampValue: new Date((val as { toMillis: () => number }).toMillis()).toISOString() };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFsValue(item)) } };
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (
      typeof obj.timestampValue === 'string' &&
      Object.keys(obj).length === 1
    ) {
      return { timestampValue: obj.timestampValue };
    }
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        fields[k] = toFsValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function toFsFields(data: Record<string, unknown>): Record<string, FsValue> {
  const fields: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = toFsValue(v);
    }
  }
  return fields;
}

export function fromFsValue(val: FsValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val && typeof val.timestampValue === 'string') {
    const ms = Date.parse(val.timestampValue);
    return Number.isFinite(ms) ? makeTimestampLike(ms) : makeTimestampLike(0);
  }
  if ('stringValue' in val) return val.stringValue ?? '';
  if ('arrayValue' in val) {
    const arr = val.arrayValue?.values || [];
    return arr.map((item) => fromFsValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFsValue(v);
    }
    return out;
  }
  return undefined;
}

function parseRawFsDoc(raw: {
  name?: string;
  fields?: Record<string, FsValue>;
  updateTime?: string;
}): ParsedFsDocument | null {
  if (!raw || !raw.name || !raw.fields) return null;
  const parts = raw.name.split('/');
  const id = parts[parts.length - 1] || '';
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw.fields)) {
    data[k] = fromFsValue(v);
  }
  return {
    id,
    name: raw.name,
    updateTime: raw.updateTime || '',
    data,
    rawFields: raw.fields,
  };
}

export async function fsRestGetDoc(
  collection: string,
  docId: string,
  bearerToken?: string
): Promise<{ ok: true; doc: ParsedFsDocument | null } | { ok: false; status: number; error: string }> {
  const url = fsRestEndpoint(`/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`);
  const headers: Record<string, string> = {};
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    if (response.status === 404) {
      return { ok: true, doc: null };
    }
    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      return { ok: false, status: response.status, error: errBody || `HTTP ${response.status}` };
    }
    const raw = (await response.json()) as {
      name?: string;
      fields?: Record<string, FsValue>;
      updateTime?: string;
    };
    return { ok: true, doc: parseRawFsDoc(raw) };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error: err instanceof Error ? err.message : 'REST GET failed',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function fsRestBatchGetDocs(
  docResourceNames: string[],
  bearerToken?: string
): Promise<Map<string, ParsedFsDocument>> {
  const result = new Map<string, ParsedFsDocument>();
  if (docResourceNames.length === 0) return result;

  const url = fsRestEndpoint('/documents:batchGet');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({ documents: docResourceNames }),
    });
    if (!response.ok) return result;
    const rows = (await response.json()) as Array<{
      found?: { name?: string; fields?: Record<string, FsValue>; updateTime?: string };
    }>;
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row.found) {
          const parsed = parseRawFsDoc(row.found);
          if (parsed) {
            result.set(parsed.name, parsed);
          }
        }
      }
    }
    return result;
  } catch {
    return result;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fsRestRunQuery(
  collectionId: string,
  orderByField: string,
  direction: 'ASCENDING' | 'DESCENDING',
  queryLimit: number,
  bearerToken?: string
): Promise<{ ok: true; docs: ParsedFsDocument[] } | { ok: false; status: number; error: string }> {
  const url = fsRestEndpoint('/documents:runQuery');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          orderBy: [{ field: { fieldPath: orderByField }, direction }],
          limit: queryLimit,
        },
      }),
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      return { ok: false, status: response.status, error: errBody || `HTTP ${response.status}` };
    }
    const rows = (await response.json()) as Array<{
      document?: { name?: string; fields?: Record<string, FsValue>; updateTime?: string };
    }>;
    const docs: ParsedFsDocument[] = [];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row.document) {
          const parsed = parseRawFsDoc(row.document);
          if (parsed) docs.push(parsed);
        }
      }
    }
    return { ok: true, docs };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error: err instanceof Error ? err.message : 'REST runQuery failed',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function fsRestCommit(
  writes: unknown[],
  bearerToken?: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const url = fsRestEndpoint('/documents:commit');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({ writes }),
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      return { ok: false, status: response.status, error: errBody || `HTTP ${response.status}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error: err instanceof Error ? err.message : 'REST commit failed',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function generateServerDownloadCode(length = 8): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return out;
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

export function isForbiddenExternalDriveUrl(urlStr: string): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return (
      host === 'drive.google.com' ||
      host === 'docs.google.com' ||
      host === 'drive.usercontent.google.com' ||
      host.endsWith('.googleusercontent.com')
    );
  } catch {
    return true;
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
  res.setHeader('Cache-Control', 'no-store');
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

export function sanitizeStoragePath(storagePath: unknown): string {
  if (typeof storagePath !== 'string') return '';
  const clean = storagePath.trim().replace(/^\/+/, '');
  if (!clean || clean.length > 300) return '';
  if (clean.includes('..') || !/^private-notes\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/.test(clean)) {
    return '';
  }
  return clean;
}

export function buildPrivateStoragePath(noteId: string, fileId?: string): string {
  const safeNoteId = noteId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100) || 'note';
  const safeFileId = (fileId || 'source').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'source';
  return `private-notes/${safeNoteId}/${safeFileId}.pdf`;
}

export async function storageFileExists(storagePath: string): Promise<boolean> {
  const clean = sanitizeStoragePath(storagePath);
  if (!clean) return false;
  const bucketName = getResolvedStorageBucketName();
  if (!bucketName) return false;
  const storage = await getAdminStorage();
  const bucket = storage.bucket(bucketName);
  const [exists] = await bucket.file(clean).exists();
  return Boolean(exists);
}

export async function uploadPrivatePdfToStorage(
  storagePath: string,
  pdfBuffer: Buffer
): Promise<void> {
  const clean = sanitizeStoragePath(storagePath);
  if (!clean) {
    throw new Error('مسار التخزين غير صالح.');
  }
  const bucketName = getResolvedStorageBucketName();
  if (!bucketName) {
    throw new Error('اسم حاوية Firebase Storage غير مضبوط.');
  }
  const storage = await getAdminStorage();
  const bucket = storage.bucket(bucketName);
  const file = bucket.file(clean);
  await file.save(pdfBuffer, {
    resumable: false,
    contentType: 'application/pdf',
    metadata: {
      cacheControl: 'private, no-store',
    },
  });
}

export async function createShortLivedPdfSignedUrl(
  storagePath: string,
  noteTitle: string,
  expiresSeconds = SIGNED_URL_TTL_SECONDS
): Promise<string> {
  const clean = sanitizeStoragePath(storagePath);
  if (!clean) {
    throw new Error('مسار الملف المحمي غير صالح.');
  }
  const bucketName = getResolvedStorageBucketName();
  if (!bucketName) {
    throw new Error('اسم حاوية Firebase Storage غير مضبوط.');
  }
  const storage = await getAdminStorage();
  const bucket = storage.bucket(bucketName);
  const file = bucket.file(clean);
  const encodedTitle = encodeURIComponent(
    (noteTitle || 'study-note').replace(/[/\\?%*:|"<>]/g, '-').slice(0, 100)
  );
  const [signedUrl] = await file.getSignedUrl({
    version: 'v4',
    action: 'read',
    expires: Date.now() + expiresSeconds * 1000,
    responseDisposition: `attachment; filename="study-note.pdf"; filename*=UTF-8''${encodedTitle}.pdf`,
    responseType: 'application/pdf',
  });

  if (!signedUrl || !signedUrl.startsWith('https://') || isForbiddenExternalDriveUrl(signedUrl)) {
    throw new Error('تعذر توليد رابط تحميل موقع وآمن.');
  }
  return signedUrl;
}

// Per-IP sliding window rate limiter (memory + Firestore brute-force guard for failed attempts)
const MEMORY_WINDOW_MS = 60_000;
const MEMORY_MAX_REQUESTS_PER_WINDOW = 30;
const FAILED_WINDOW_MS = 5 * 60_000;
const MAX_FAILED_ATTEMPTS = 12;

const memoryHits = new Map<string, number[]>();
const memoryFailures = new Map<string, number[]>();

export function clearRedeemRateLimitForTests(): void {
  if (process.env.NODE_ENV !== 'test') return;
  memoryHits.clear();
  memoryFailures.clear();
}

export function getClientIpHash(req: IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  const rawXff = Array.isArray(xff) ? xff[0] : xff;
  const firstIp = rawXff ? rawXff.split(',')[0].trim() : '';
  const xRealIp = req.headers['x-real-ip'];
  const realIp = Array.isArray(xRealIp) ? xRealIp[0] : xRealIp;
  const ip = firstIp || (realIp ? realIp.trim() : '') || req.socket?.remoteAddress || 'unknown';
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 32);
}

export async function checkRedeemRateLimit(
  ipHash: string
): Promise<{ allowed: true } | { allowed: false; retryAfterSec: number }> {
  const now = Date.now();
  const hits = (memoryHits.get(ipHash) || []).filter((ts) => now - ts < MEMORY_WINDOW_MS);
  if (hits.length >= MEMORY_MAX_REQUESTS_PER_WINDOW) {
    memoryHits.set(ipHash, hits);
    const oldest = hits[0];
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((MEMORY_WINDOW_MS - (now - oldest)) / 1000)),
    };
  }
  hits.push(now);
  memoryHits.set(ipHash, hits);

  const memFails = (memoryFailures.get(ipHash) || []).filter((ts) => now - ts < FAILED_WINDOW_MS);
  memoryFailures.set(ipHash, memFails);
  if (memFails.length >= MAX_FAILED_ATTEMPTS) {
    const oldest = memFails[0];
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((FAILED_WINDOW_MS - (now - oldest)) / 1000)),
    };
  }

  if (isFirebaseAdminConfigured()) {
    try {
      const db = await getAdminDb();
      const snap = await db.collection('rateLimits').doc(ipHash).get();
      if (snap.exists) {
        const data = snap.data() as { count?: number; windowStartMs?: number } | undefined;
        const count = typeof data?.count === 'number' ? data.count : 0;
        const windowStartMs = typeof data?.windowStartMs === 'number' ? data.windowStartMs : 0;
        if (windowStartMs && now - windowStartMs < FAILED_WINDOW_MS && count >= MAX_FAILED_ATTEMPTS) {
          return {
            allowed: false,
            retryAfterSec: Math.max(1, Math.ceil((FAILED_WINDOW_MS - (now - windowStartMs)) / 1000)),
          };
        }
      }
    } catch {
      // Do not fail open to memory bypass; memory limiter still holds
    }
  }

  return { allowed: true };
}

export async function recordRedeemFailure(ipHash: string): Promise<void> {
  const now = Date.now();
  const fails = (memoryFailures.get(ipHash) || []).filter((ts) => now - ts < FAILED_WINDOW_MS);
  fails.push(now);
  memoryFailures.set(ipHash, fails);

  if (isFirebaseAdminConfigured()) {
    try {
      const [db, { FieldValue }] = await Promise.all([
        getAdminDb(),
        import('firebase-admin/firestore'),
      ]);
      const ref = db.collection('rateLimits').doc(ipHash);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
          tx.set(ref, {
            count: 1,
            windowStartMs: now,
            updatedAt: FieldValue.serverTimestamp(),
          });
          return;
        }
        const data = snap.data() as { count?: number; windowStartMs?: number } | undefined;
        const windowStartMs = typeof data?.windowStartMs === 'number' ? data.windowStartMs : 0;
        if (!windowStartMs || now - windowStartMs >= FAILED_WINDOW_MS) {
          tx.set(ref, {
            count: 1,
            windowStartMs: now,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          const nextCount = (typeof data?.count === 'number' ? data.count : 0) + 1;
          tx.update(ref, {
            count: nextCount,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });
    } catch {
      // Best-effort distributed persistence
    }
  }
}

export interface VerifiedBundleDownloadItem {
  noteId: string;
  noteTitle: string;
  driveUrl: string;
  downloadUrl: string;
  storagePath: string;
}

export interface VerifiedDownloadCodeRecord {
  ok: true;
  code: string;
  usedCount: number;
  noteId: string;
  noteTitle: string;
  buyerLabel?: string;
  downloadUrl: string;
  storagePath: string;
  items: VerifiedBundleDownloadItem[];
  redeemedIndices: number[];
  isRevoked?: boolean;
  chunkGraceUntilMs?: number;
}

function timestampToMs(val: unknown): number {
  if (!val) return 0;
  if (typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'object') {
    const obj = val as { seconds?: number; _seconds?: number; nanoseconds?: number; _nanoseconds?: number };
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    const nanos = typeof obj.nanoseconds === 'number' ? obj.nanoseconds : (obj._nanoseconds || 0);
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      return secs * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return 0;
}

async function verifyDownloadCodeViaRestTicket(
  code: string,
  expectedNoteId?: string,
  chunkIndex = 0
): Promise<VerifiedDownloadCodeRecord | { ok: false; status: number; error: string }> {
  const ticketId = computeRedeemTicketId(code);
  const fetched = await fsRestGetDoc('redeemTickets', ticketId);
  if (!fetched.ok) {
    return { ok: false, status: fetched.status >= 500 ? 500 : 404, error: 'تعذر التحقق من الكود حالياً.' };
  }
  if (!fetched.doc) {
    return {
      ok: false,
      status: 404,
      error: 'كود التحميل غير صحيح أو منتهي الصلاحية أو تم إيقافه.',
    };
  }

  const data = fetched.doc.data;
  const encPayload = typeof data.encPayload === 'string' ? data.encPayload : '';
  const decrypted = encPayload ? decryptTicketPayload(code, encPayload) : null;
  if (!decrypted) {
    return {
      ok: false,
      status: 404,
      error: 'كود التحميل غير صحيح أو منتهي الصلاحية أو تم إيقافه.',
    };
  }

  const isRevoked = Boolean(data.isRevoked);
  const chunkGraceUntilMs =
    typeof data.chunkGraceUntilMs === 'number' && Number.isFinite(data.chunkGraceUntilMs)
      ? data.chunkGraceUntilMs
      : 0;
  const expiresAtMs =
    typeof data.expiresAtMs === 'number' && Number.isFinite(data.expiresAtMs)
      ? data.expiresAtMs
      : 0;
  const rawUsed = typeof data.usedCount === 'number' ? data.usedCount : 0;
  const usedCount = Number.isFinite(rawUsed) && rawUsed >= 0 ? Math.floor(rawUsed) : 0;

  if (!expiresAtMs || expiresAtMs <= Date.now()) {
    return { ok: false, status: 403, error: 'انتهت صلاحية هذا الكود.' };
  }
  if (isRevoked && !(chunkIndex > 0 && chunkGraceUntilMs > Date.now())) {
    return { ok: false, status: 403, error: 'تم إيقاف هذا الكود أو استخدامه مسبقاً.' };
  }

  const parsedItems: VerifiedBundleDownloadItem[] = [];
  for (const entry of decrypted.items) {
    const itemNoteId = typeof entry.noteId === 'string' ? entry.noteId.trim() : '';
    const itemTitle =
      typeof entry.noteTitle === 'string' && entry.noteTitle.trim() ? entry.noteTitle.trim() : 'المذكرة';
    const itemDriveUrl = typeof entry.driveUrl === 'string' ? entry.driveUrl.trim() : '';
    const itemStoragePath = sanitizeStoragePath(entry.storagePath);
    const itemSrc = itemDriveUrl ? extractDriveSource(itemDriveUrl) : null;

    if (itemNoteId && (itemSrc || itemStoragePath)) {
      parsedItems.push({
        noteId: itemNoteId,
        noteTitle: itemTitle,
        driveUrl: itemDriveUrl,
        downloadUrl: itemSrc ? itemSrc.downloadUrl : '',
        storagePath: itemStoragePath,
      });
    }
  }

  if (parsedItems.length === 0) {
    return { ok: false, status: 400, error: 'مصدر الملف المرتبط بالكود غير صالح.' };
  }

  const cleanExpected = expectedNoteId ? expectedNoteId.trim() : '';
  if (cleanExpected) {
    const matchesNote = parsedItems.some((it) => it.noteId === cleanExpected);
    if (!matchesNote) {
      return {
        ok: false,
        status: 403,
        error: `هذا الكود مخصص لمذكرة أخرى (${decrypted.noteTitle || parsedItems[0].noteTitle}).`,
      };
    }
  }

  const redeemedRaw = Array.isArray(data.redeemedIndices) ? data.redeemedIndices : [];
  const redeemedIndices = redeemedRaw
    .map((v) => (typeof v === 'number' ? v : -1))
    .filter((n) => Number.isInteger(n) && n >= 0 && n < parsedItems.length);

  return {
    ok: true,
    code,
    usedCount,
    noteId: decrypted.noteId || (parsedItems.length > 1 ? 'bundle' : parsedItems[0].noteId),
    noteTitle: decrypted.noteTitle || parsedItems[0].noteTitle,
    ...(decrypted.buyerLabel ? { buyerLabel: decrypted.buyerLabel } : {}),
    downloadUrl: parsedItems[0].downloadUrl,
    storagePath: parsedItems[0].storagePath,
    items: parsedItems,
    redeemedIndices: Array.from(new Set(redeemedIndices)),
    isRevoked,
    chunkGraceUntilMs,
  };
}

export async function verifyDownloadCodeWithAdmin(
  rawCode: string,
  expectedNoteId?: string,
  options?: { chunkIndex?: number }
): Promise<VerifiedDownloadCodeRecord | { ok: false; status: number; error: string }> {
  const code = rawCode.replace(/[\s-]+/g, '').toUpperCase();
  if (!/^[A-Z0-9]{8,32}$/.test(code)) {
    return { ok: false, status: 400, error: 'كود التحميل غير صالح.' };
  }

  const chunkIndex = options?.chunkIndex ?? 0;

  if (!isFirebaseAdminConfigured()) {
    return verifyDownloadCodeViaRestTicket(code, expectedNoteId, chunkIndex);
  }

  let db;
  try {
    db = await getAdminDb();
  } catch (err) {
    if (err instanceof FirebaseAdminConfigError) {
      return { ok: false, status: 503, error: err.message };
    }
    return { ok: false, status: 500, error: 'تعذر الاتصال بقاعدة البيانات.' };
  }

  try {
    const snap = await db.collection('downloadCodes').doc(code).get();
    if (!snap.exists) {
      return {
        ok: false,
        status: 404,
        error: 'كود التحميل غير صحيح أو منتهي الصلاحية أو تم إيقافه.',
      };
    }

    const data = snap.data() as {
      noteId?: unknown;
      noteTitle?: unknown;
      buyerLabel?: unknown;
      driveUrl?: unknown;
      storagePath?: unknown;
      items?: unknown;
      redeemedIndices?: unknown;
      isRevoked?: unknown;
      usedCount?: unknown;
      expiresAt?: unknown;
    };

    const noteId = typeof data.noteId === 'string' ? data.noteId : '';
    const noteTitle = typeof data.noteTitle === 'string' ? data.noteTitle : 'المذكرة';
    const buyerLabel =
      typeof data.buyerLabel === 'string' ? data.buyerLabel.trim().slice(0, 80) : '';
    const topDriveUrl = typeof data.driveUrl === 'string' ? data.driveUrl : '';
    const topStoragePath = sanitizeStoragePath(data.storagePath);
    const isRevoked = Boolean(data.isRevoked);
    const rawUsed = typeof data.usedCount === 'number' ? data.usedCount : 0;
    const usedCount = Number.isFinite(rawUsed) && rawUsed >= 0 ? Math.floor(rawUsed) : 0;
    const expiresAtMs = timestampToMs(data.expiresAt);

    if (isRevoked) {
      return { ok: false, status: 403, error: 'تم إيقاف هذا الكود أو استخدامه مسبقاً.' };
    }
    if (!expiresAtMs || expiresAtMs <= Date.now()) {
      return { ok: false, status: 403, error: 'انتهت صلاحية هذا الكود.' };
    }

    const rawItems = Array.isArray(data.items) ? data.items : [];
    const parsedItems: VerifiedBundleDownloadItem[] = [];

    for (const entry of rawItems) {
      if (!entry || typeof entry !== 'object') continue;
      const m = entry as {
        noteId?: unknown;
        noteTitle?: unknown;
        driveUrl?: unknown;
        storagePath?: unknown;
      };
      const itemNoteId = typeof m.noteId === 'string' ? m.noteId.trim() : '';
      const itemTitle = typeof m.noteTitle === 'string' && m.noteTitle.trim() ? m.noteTitle.trim() : 'المذكرة';
      const itemDriveUrl = typeof m.driveUrl === 'string' ? m.driveUrl.trim() : '';
      const itemStoragePath = sanitizeStoragePath(m.storagePath);
      const itemSrc = itemDriveUrl ? extractDriveSource(itemDriveUrl) : null;

      if (itemNoteId && (itemSrc || itemStoragePath)) {
        parsedItems.push({
          noteId: itemNoteId,
          noteTitle: itemTitle,
          driveUrl: itemDriveUrl,
          downloadUrl: itemSrc ? itemSrc.downloadUrl : '',
          storagePath: itemStoragePath,
        });
      }
    }

    if (parsedItems.length === 0) {
      const primarySrc = topDriveUrl ? extractDriveSource(topDriveUrl) : null;
      if (!primarySrc && !topStoragePath) {
        return { ok: false, status: 400, error: 'مصدر الملف المرتبط بالكود غير صالح.' };
      }
      parsedItems.push({
        noteId,
        noteTitle,
        driveUrl: topDriveUrl,
        downloadUrl: primarySrc ? primarySrc.downloadUrl : '',
        storagePath: topStoragePath,
      });
    }

    // Dynamically enrich from noteSecrets in case the note was migrated to private Firebase Storage
    await Promise.all(
      parsedItems.map(async (item) => {
        if (!item.noteId || item.noteId === 'bundle') return;
        try {
          const secSnap = await db.collection('noteSecrets').doc(item.noteId).get();
          if (secSnap.exists) {
            const secData = secSnap.data() as { storagePath?: unknown; driveUrl?: unknown } | undefined;
            const secStorage = sanitizeStoragePath(secData?.storagePath);
            if (secStorage) {
              item.storagePath = secStorage;
            }
            if (!item.downloadUrl && typeof secData?.driveUrl === 'string') {
              const src = extractDriveSource(secData.driveUrl);
              if (src) {
                item.driveUrl = secData.driveUrl;
                item.downloadUrl = src.downloadUrl;
              }
            }
          }
        } catch {
          // Keep existing item fields
        }
      })
    );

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

    const redeemedRaw = Array.isArray(data.redeemedIndices) ? data.redeemedIndices : [];
    const redeemedIndices = redeemedRaw
      .map((v) => (typeof v === 'number' ? v : -1))
      .filter((n) => Number.isInteger(n) && n >= 0 && n < parsedItems.length);

    return {
      ok: true,
      code,
      usedCount,
      noteId,
      noteTitle,
      ...(buyerLabel ? { buyerLabel } : {}),
      downloadUrl: parsedItems[0].downloadUrl,
      storagePath: parsedItems[0].storagePath,
      items: parsedItems,
      redeemedIndices: Array.from(new Set(redeemedIndices)),
      isRevoked,
      chunkGraceUntilMs: 0,
    };
  } catch (err) {
    if (err instanceof FirebaseAdminConfigError) {
      return { ok: false, status: 503, error: err.message };
    }
    return { ok: false, status: 500, error: 'تعذر التحقق من الكود حالياً.' };
  }
}

export function getSaudiDateKey(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Riyadh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    const shifted = new Date(date.getTime() + 3 * 60 * 60 * 1000);
    return shifted.toISOString().slice(0, 10);
  }
}

async function recordDownloadStatsViaRest(
  noteId: string,
  kind: 'paid' | 'free'
): Promise<boolean> {
  const dayDocId = `day_${getSaudiDateKey()}`;
  const kindField = kind === 'paid' ? 'paidCount' : 'freeCount';
  const analyticsWrites = [
    {
      transform: {
        document: fsRestDocResourceName('downloadAnalytics', 'main'),
        fieldTransforms: [
          { fieldPath: 'downloadCount', increment: { integerValue: '1' } },
          { fieldPath: kindField, increment: { integerValue: '1' } },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      },
    },
    {
      transform: {
        document: fsRestDocResourceName('downloadAnalytics', dayDocId),
        fieldTransforms: [
          { fieldPath: 'downloadCount', increment: { integerValue: '1' } },
          { fieldPath: kindField, increment: { integerValue: '1' } },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      },
    },
  ];

  const cleanId = noteId.trim();
  const noteStatWrite =
    cleanId && /^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)
      ? [
          {
            transform: {
              document: fsRestDocResourceName('noteStats', cleanId),
              fieldTransforms: [
                { fieldPath: 'downloadCount', increment: { integerValue: '1' } },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          },
        ]
      : [];

  const results = await Promise.allSettled([
    noteStatWrite.length > 0 ? fsRestCommit(noteStatWrite) : Promise.resolve({ ok: true as const }),
    fsRestCommit(analyticsWrites),
  ]);
  return results.some((r) => r.status === 'fulfilled' && r.value.ok);
}

async function consumeRedeemTicketViaRest(params: {
  code: string;
  targetItemIndex?: number;
  isBundle: boolean;
  itemsCount: number;
  targetNoteId: string;
  chunkGraceMs?: number;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { code, targetItemIndex, isBundle, itemsCount, targetNoteId, chunkGraceMs = 0 } = params;
  const ticketId = computeRedeemTicketId(code);
  const ticketPath = fsRestDocResourceName('redeemTickets', ticketId);
  const maxAttempts = isBundle ? 3 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const fetched = await fsRestGetDoc('redeemTickets', ticketId);
    if (!fetched.ok) {
      return { ok: false, status: 500, error: 'تعذر التحقق من حالة الكود حالياً.' };
    }
    const doc = fetched.doc;
    if (!doc) {
      return { ok: false, status: 404, error: 'كود التحميل غير صحيح.' };
    }

    const fresh = doc.data;
    if (Boolean(fresh.isRevoked)) {
      return {
        ok: false,
        status: 409,
        error: 'تم استخدام هذا الكود بالفعل. تواصل مع أستاذ أسامة لإعادة تفعيله عند الحاجة.',
      };
    }

    const expiresAtMs =
      typeof fresh.expiresAtMs === 'number' && Number.isFinite(fresh.expiresAtMs)
        ? fresh.expiresAtMs
        : 0;
    if (!expiresAtMs || expiresAtMs <= Date.now()) {
      return { ok: false, status: 403, error: 'انتهت صلاحية هذا الكود.' };
    }

    const currentUsedCount =
      typeof fresh.usedCount === 'number' && Number.isFinite(fresh.usedCount) && fresh.usedCount >= 0
        ? Math.floor(fresh.usedCount)
        : 0;

    let nextIsRevoked = true;
    let nextUsedCount = currentUsedCount + 1;
    let nextRedeemedIndices = Array.isArray(fresh.redeemedIndices)
      ? fresh.redeemedIndices.filter(
          (n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < itemsCount
        )
      : [];

    if (isBundle) {
      if (
        targetItemIndex === undefined ||
        !Number.isInteger(targetItemIndex) ||
        targetItemIndex < 0 ||
        targetItemIndex >= itemsCount
      ) {
        return { ok: false, status: 400, error: 'المذكرة المطلوبة غير موجودة ضمن هذا الكود.' };
      }
      if (nextRedeemedIndices.includes(targetItemIndex)) {
        return { ok: false, status: 409, error: 'تم تحميل هذه المذكرة مسبقاً بهذا الكود.' };
      }
      nextRedeemedIndices = Array.from(new Set([...nextRedeemedIndices, targetItemIndex])).sort(
        (a, b) => a - b
      );
      const allDownloaded = nextRedeemedIndices.length >= itemsCount;
      nextIsRevoked = allDownloaded;
      nextUsedCount = allDownloaded ? currentUsedCount + 1 : currentUsedCount;
    }

    const nextChunkGraceUntilMs = chunkGraceMs > 0 ? Date.now() + Math.min(240_000, chunkGraceMs) : 0;
    const nextFields: Record<string, FsValue> = {
      ...doc.rawFields,
      isRevoked: toFsValue(nextIsRevoked),
      usedCount: toFsValue(nextUsedCount),
      redeemedIndices: toFsValue(nextRedeemedIndices),
      chunkGraceUntilMs: toFsValue(nextChunkGraceUntilMs),
    };
    delete nextFields.updatedAt;

    const commitRes = await fsRestCommit([
      {
        update: {
          name: ticketPath,
          fields: nextFields,
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { updateTime: doc.updateTime },
      },
    ]);

    if (commitRes.ok) {
      await recordDownloadStatsViaRest(targetNoteId, 'paid').catch(() => false);
      return { ok: true };
    }

    if (commitRes.status === 409 || commitRes.status === 400) {
      if (!isBundle) {
        return {
          ok: false,
          status: 409,
          error: 'تم استخدام هذا الكود بالفعل. تواصل مع أستاذ أسامة لإعادة تفعيله عند الحاجة.',
        };
      }
      continue;
    }

    return {
      ok: false,
      status: 409,
      error: 'تم استخدام هذا الكود بالفعل. تواصل مع أستاذ أسامة لإعادة تفعيله عند الحاجة.',
    };
  }

  return {
    ok: false,
    status: 409,
    error: 'تم استخدام هذا الكود بالفعل. تواصل مع أستاذ أسامة لإعادة تفعيله عند الحاجة.',
  };
}

export async function clearTicketChunkGraceViaRest(code: string): Promise<void> {
  if (isFirebaseAdminConfigured()) return;
  const cleanCode = code.replace(/[\s-]+/g, '').toUpperCase();
  if (!/^[A-Z0-9]{8,32}$/.test(cleanCode)) return;
  try {
    const ticketId = computeRedeemTicketId(cleanCode);
    const fetched = await fsRestGetDoc('redeemTickets', ticketId);
    if (!fetched.ok || !fetched.doc) return;
    const grace =
      typeof fetched.doc.data.chunkGraceUntilMs === 'number'
        ? fetched.doc.data.chunkGraceUntilMs
        : 0;
    if (grace <= 0) return;

    const nextFields: Record<string, FsValue> = {
      ...fetched.doc.rawFields,
      chunkGraceUntilMs: toFsValue(0),
    };
    delete nextFields.updatedAt;

    await fsRestCommit([
      {
        update: {
          name: fsRestDocResourceName('redeemTickets', ticketId),
          fields: nextFields,
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { updateTime: fetched.doc.updateTime },
      },
    ]);
  } catch {
    // Best-effort grace cleanup
  }
}

export async function consumeDownloadCodeAtomically(params: {
  code: string;
  targetItemIndex?: number;
  isBundle: boolean;
  itemsCount: number;
  targetNoteId: string;
  chunkGraceMs?: number;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!isFirebaseAdminConfigured()) {
    return consumeRedeemTicketViaRest(params);
  }

  const { code, targetItemIndex, isBundle, itemsCount, targetNoteId } = params;
  const [db, { FieldValue }] = await Promise.all([
    getAdminDb(),
    import('firebase-admin/firestore'),
  ]);
  const codeRef = db.collection('downloadCodes').doc(code);
  const statsRef =
    targetNoteId && /^[a-zA-Z0-9_-]{1,128}$/.test(targetNoteId)
      ? db.collection('noteStats').doc(targetNoteId)
      : null;
  const dayDocId = `day_${getSaudiDateKey()}`;
  const dlMainRef = db.collection('downloadAnalytics').doc('main');
  const dlDayRef = db.collection('downloadAnalytics').doc(dayDocId);

  try {
    await db.runTransaction(async (tx) => {
      const freshSnap = await tx.get(codeRef);
      if (!freshSnap.exists) {
        throw new Error('NOT_FOUND');
      }
      const fresh = freshSnap.data() as {
        isRevoked?: unknown;
        expiresAt?: unknown;
        usedCount?: unknown;
        redeemedIndices?: unknown;
      };

      if (Boolean(fresh.isRevoked)) {
        throw new Error('ALREADY_USED');
      }
      const expiresAtMs = timestampToMs(fresh.expiresAt);
      if (!expiresAtMs || expiresAtMs <= Date.now()) {
        throw new Error('EXPIRED');
      }

      const currentUsedCount =
        typeof fresh.usedCount === 'number' && Number.isFinite(fresh.usedCount) && fresh.usedCount >= 0
          ? Math.floor(fresh.usedCount)
          : 0;

      if (isBundle) {
        if (
          targetItemIndex === undefined ||
          !Number.isInteger(targetItemIndex) ||
          targetItemIndex < 0 ||
          targetItemIndex >= itemsCount
        ) {
          throw new Error('INVALID_INDEX');
        }
        const existingRedeemed = Array.isArray(fresh.redeemedIndices)
          ? fresh.redeemedIndices.filter(
              (n): n is number =>
                typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < itemsCount
            )
          : [];
        if (existingRedeemed.includes(targetItemIndex)) {
          throw new Error('ALREADY_USED');
        }

        const nextRedeemed = Array.from(new Set([...existingRedeemed, targetItemIndex])).sort(
          (a, b) => a - b
        );
        const allDownloaded = nextRedeemed.length >= itemsCount;

        if (allDownloaded) {
          tx.update(codeRef, {
            isRevoked: true,
            usedCount: currentUsedCount + 1,
            redeemedIndices: nextRedeemed,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          tx.update(codeRef, {
            redeemedIndices: nextRedeemed,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      } else {
        tx.update(codeRef, {
          isRevoked: true,
          usedCount: currentUsedCount + 1,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (statsRef) {
        tx.set(
          statsRef,
          {
            downloadCount: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }

      tx.set(
        dlMainRef,
        {
          downloadCount: FieldValue.increment(1),
          paidCount: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      tx.set(
        dlDayRef,
        {
          downloadCount: FieldValue.increment(1),
          paidCount: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });

    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'EXPIRED') {
      return { ok: false, status: 403, error: 'انتهت صلاحية هذا الكود.' };
    }
    if (msg === 'INVALID_INDEX') {
      return { ok: false, status: 400, error: 'المذكرة المطلوبة غير موجودة ضمن هذا الكود.' };
    }
    if (msg === 'NOT_FOUND') {
      return { ok: false, status: 404, error: 'كود التحميل غير صحيح.' };
    }
    return {
      ok: false,
      status: 409,
      error: 'تم استخدام هذا الكود بالفعل. تواصل مع أستاذ أسامة لإعادة تفعيله عند الحاجة.',
    };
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

  if (isFirebaseAdminConfigured()) {
    try {
      const db = await getAdminDb();
      const snap = await db.collection('notes').doc(noteId).get();
      if (!snap.exists) {
        return { ok: false, status: 404, error: 'تعذر العثور على المذكرة.' };
      }
      const data = snap.data() as {
        title?: unknown;
        price?: unknown;
        isPublished?: unknown;
        freeDownloadUrl?: unknown;
      };
      if (!data.isPublished) {
        const admin = await requireAdminBearerToken(authHeader);
        if (!admin.ok) {
          return { ok: false, status: 403, error: 'المذكرة غير متاحة للتحميل حالياً.' };
        }
      }
      const price = typeof data.price === 'number' ? data.price : -1;
      if (price !== 0) {
        return { ok: false, status: 403, error: 'هذه المذكرة مدفوعة وتتطلب كود تحميل.' };
      }
      const freeUrl = typeof data.freeDownloadUrl === 'string' ? data.freeDownloadUrl : '';
      const source = extractDriveSource(freeUrl);
      if (!source) {
        return { ok: false, status: 400, error: 'رابط تحميل هذه المذكرة غير متاح حالياً.' };
      }
      return {
        ok: true,
        noteId,
        noteTitle: typeof data.title === 'string' && data.title ? data.title : 'المذكرة',
        downloadUrl: source.downloadUrl,
      };
    } catch {
      return { ok: false, status: 500, error: 'تعذر تجهيز تحميل المذكرة حالياً.' };
    }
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

  if (isFirebaseAdminConfigured()) {
    try {
      const [db, { FieldValue }] = await Promise.all([
        getAdminDb(),
        import('firebase-admin/firestore'),
      ]);
      const dayDocId = `day_${getSaudiDateKey()}`;
      await Promise.all([
        db
          .collection('noteStats')
          .doc(cleanId)
          .set(
            {
              downloadCount: FieldValue.increment(1),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          ),
        db
          .collection('downloadAnalytics')
          .doc('main')
          .set(
            {
              downloadCount: FieldValue.increment(1),
              freeCount: FieldValue.increment(1),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          ),
        db
          .collection('downloadAnalytics')
          .doc(dayDocId)
          .set(
            {
              downloadCount: FieldValue.increment(1),
              freeCount: FieldValue.increment(1),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          ),
      ]);
      return true;
    } catch {
      return false;
    }
  }

  return recordDownloadStatsViaRest(cleanId, 'free');
}
