import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { App, ServiceAccount } from 'firebase-admin/app';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import type { Storage } from 'firebase-admin/storage';

const FALLBACK_FIREBASE_PROJECT_ID = 'project-2bfbe41f-0137-4512-aef';
const FALLBACK_FIRESTORE_DATABASE_ID = 'ai-studio-14083814-f88c-4e8a-af6e-3199687c7ad7';
const FALLBACK_STORAGE_BUCKET = 'project-2bfbe41f-0137-4512-aef.firebasestorage.app';

export class FirebaseAdminConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FirebaseAdminConfigError';
  }
}

export interface FirebaseRuntimeConfig {
  projectId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
}

interface RawAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
}

export function loadFirebaseRuntimeConfig(): FirebaseRuntimeConfig {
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
        const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as RawAppletConfig;
        if (raw.projectId && raw.projectId !== 'remixed-project-id') {
          return {
            projectId: process.env.FIREBASE_PROJECT_ID || raw.projectId,
            firestoreDatabaseId:
              process.env.FIRESTORE_DATABASE_ID ||
              raw.firestoreDatabaseId ||
              FALLBACK_FIRESTORE_DATABASE_ID,
            storageBucket:
              process.env.FIREBASE_STORAGE_BUCKET ||
              raw.storageBucket ||
              FALLBACK_STORAGE_BUCKET,
          };
        }
      }
    } catch {
      // Try next candidate
    }
  }

  return {
    projectId: process.env.FIREBASE_PROJECT_ID || FALLBACK_FIREBASE_PROJECT_ID,
    firestoreDatabaseId:
      process.env.FIRESTORE_DATABASE_ID || FALLBACK_FIRESTORE_DATABASE_ID,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || FALLBACK_STORAGE_BUCKET,
  };
}

interface ParsedServiceAccountJson {
  project_id?: string;
  projectId?: string;
  client_email?: string;
  clientEmail?: string;
  private_key?: string;
  privateKey?: string;
}

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (!raw) return null;

  let jsonText = raw;
  if (!raw.startsWith('{')) {
    try {
      const decoded = Buffer.from(raw, 'base64').toString('utf8').trim();
      if (decoded.startsWith('{')) {
        jsonText = decoded;
      }
    } catch {
      throw new FirebaseAdminConfigError(
        'متغير FIREBASE_SERVICE_ACCOUNT غير صالح (تعذر فك الترميز).'
      );
    }
  }

  let parsed: ParsedServiceAccountJson;
  try {
    parsed = JSON.parse(jsonText) as ParsedServiceAccountJson;
  } catch {
    throw new FirebaseAdminConfigError(
      'متغير FIREBASE_SERVICE_ACCOUNT لا يحتوي على JSON صالح.'
    );
  }

  const projectId = (parsed.project_id || parsed.projectId || '').trim();
  const clientEmail = (parsed.client_email || parsed.clientEmail || '').trim();
  const rawPrivateKey = parsed.private_key || parsed.privateKey || '';
  const privateKey = rawPrivateKey.replace(/\\n/g, '\n').trim();

  if (!projectId || !clientEmail || !privateKey) {
    throw new FirebaseAdminConfigError(
      'بيانات FIREBASE_SERVICE_ACCOUNT غير مكتملة (project_id / client_email / private_key).'
    );
  }

  return {
    projectId,
    clientEmail,
    privateKey,
  };
}

export interface TestAdminServicesOverride {
  auth: Pick<Auth, 'verifyIdToken'>;
  db: Firestore;
  storage?: Storage;
}

let testOverride: TestAdminServicesOverride | null = null;
let testVerifyOnlyAuthOverride: Pick<Auth, 'verifyIdToken'> | null = null;
let adminAppInitialized = false;

export function setAdminServicesForTesting(override: TestAdminServicesOverride | null): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Test override is strictly restricted to NODE_ENV=test');
  }
  testOverride = override;
}

export function setVerifyOnlyAuthForTesting(
  override: Pick<Auth, 'verifyIdToken'> | null
): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Test override is strictly restricted to NODE_ENV=test');
  }
  testVerifyOnlyAuthOverride = override;
}

export function isFirebaseAdminConfigured(): boolean {
  if (process.env.NODE_ENV === 'test' && testOverride) {
    return true;
  }
  if (adminAppInitialized) return true;
  if ((process.env.FIREBASE_SERVICE_ACCOUNT || '').trim()) return true;
  if ((process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()) return true;
  return false;
}

export async function getFirebaseAdminApp(): Promise<App> {
  const { applicationDefault, cert, getApps, initializeApp } = await import('firebase-admin/app');
  const existingDefault = getApps().find((app) => app.name === '[DEFAULT]');
  if (existingDefault) {
    adminAppInitialized = true;
    return existingDefault;
  }

  const cfg = loadFirebaseRuntimeConfig();
  const serviceAccount = parseServiceAccountFromEnv();

  if (serviceAccount) {
    const app = initializeApp({
      credential: cert(serviceAccount),
      projectId: cfg.projectId || serviceAccount.projectId,
      storageBucket: cfg.storageBucket,
    });
    adminAppInitialized = true;
    return app;
  }

  if ((process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()) {
    const app = initializeApp({
      credential: applicationDefault(),
      projectId: cfg.projectId,
      storageBucket: cfg.storageBucket,
    });
    adminAppInitialized = true;
    return app;
  }

  throw new FirebaseAdminConfigError(
    'خدمة Firebase Admin الكاملة غير مفعّلة على الخادم.'
  );
}

const FIREBASE_PUBLIC_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAtMs = 0;
let cachedCertsFetchedAtMs = 0;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCertsExpiresAtMs) {
    return cachedCerts;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(FIREBASE_PUBLIC_CERTS_URL, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch Firebase public keys (${res.status})`);
    }
    const certs = (await res.json()) as Record<string, string>;
    if (!certs || typeof certs !== 'object') {
      throw new Error('Invalid Firebase public keys response');
    }
    const cc = res.headers.get('cache-control') || '';
    const maxAgeMatch = cc.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 300;
    cachedCerts = certs;
    cachedCertsFetchedAtMs = now;
    cachedCertsExpiresAtMs = now + maxAgeSec * 1000;
    return certs;
  } finally {
    clearTimeout(timeout);
  }
}

function decodeBase64UrlJson<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

async function verifyFirebaseIdTokenWithPublicCerts(
  idToken: string,
  projectId: string
): Promise<{ uid: string; email?: string; email_verified?: boolean }> {
  const parts = idToken.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error('Malformed Firebase ID token');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported Firebase ID token header');
  }

  const payload = decodeBase64UrlJson<{
    aud?: unknown;
    iss?: unknown;
    sub?: unknown;
    exp?: unknown;
    iat?: unknown;
    auth_time?: unknown;
    email?: unknown;
    email_verified?: unknown;
  }>(payloadB64);

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error('Invalid Firebase ID token audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid Firebase ID token issuer');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Invalid Firebase ID token subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) {
    throw new Error('Expired Firebase ID token');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Firebase ID token issued in the future');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new Error('Firebase ID token auth_time in the future');
  }

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem && Date.now() - cachedCertsFetchedAtMs > 30_000) {
    certs = await getFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Unknown Firebase ID token signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(sigB64, 'base64url');
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Invalid Firebase ID token signature');
  }

  return {
    uid: payload.sub,
    ...(typeof payload.email === 'string' ? { email: payload.email } : {}),
    ...(typeof payload.email_verified === 'boolean'
      ? { email_verified: payload.email_verified }
      : {}),
  };
}

export function getVerifyOnlyAuth(): Pick<Auth, 'verifyIdToken'> {
  return {
    verifyIdToken: async (idToken: string, checkRevoked?: boolean) => {
      if (process.env.NODE_ENV === 'test') {
        if (testOverride) {
          return testOverride.auth.verifyIdToken(idToken, checkRevoked);
        }
        if (testVerifyOnlyAuthOverride) {
          return testVerifyOnlyAuthOverride.verifyIdToken(idToken, checkRevoked);
        }
      }
      if (isFirebaseAdminConfigured()) {
        const auth = await getAdminAuth();
        return auth.verifyIdToken(idToken, checkRevoked);
      }
      const cfg = loadFirebaseRuntimeConfig();
      const decoded = await verifyFirebaseIdTokenWithPublicCerts(idToken, cfg.projectId);
      return decoded as never;
    },
  };
}

export async function getAdminAuth(): Promise<Pick<Auth, 'verifyIdToken'>> {
  if (process.env.NODE_ENV === 'test' && testOverride) {
    return testOverride.auth;
  }
  const [app, { getAuth }] = await Promise.all([
    getFirebaseAdminApp(),
    import('firebase-admin/auth'),
  ]);
  return getAuth(app);
}

export async function getAdminDb(): Promise<Firestore> {
  if (process.env.NODE_ENV === 'test' && testOverride) {
    return testOverride.db;
  }
  const [app, { getFirestore }] = await Promise.all([
    getFirebaseAdminApp(),
    import('firebase-admin/firestore'),
  ]);
  const cfg = loadFirebaseRuntimeConfig();
  if (cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)') {
    return getFirestore(app, cfg.firestoreDatabaseId);
  }
  return getFirestore(app);
}

export async function getAdminStorage(): Promise<Storage> {
  if (process.env.NODE_ENV === 'test' && testOverride?.storage) {
    return testOverride.storage;
  }
  const [app, { getStorage }] = await Promise.all([
    getFirebaseAdminApp(),
    import('firebase-admin/storage'),
  ]);
  return getStorage(app);
}

export function getResolvedStorageBucketName(): string {
  return loadFirebaseRuntimeConfig().storageBucket;
}
