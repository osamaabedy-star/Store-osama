import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage, type Storage } from 'firebase-admin/storage';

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

const VERIFY_ONLY_APP_NAME = 'verify-only';

export interface TestAdminServicesOverride {
  auth: Pick<Auth, 'verifyIdToken'>;
  db: Firestore;
  storage?: Storage;
}

let testOverride: TestAdminServicesOverride | null = null;
let testVerifyOnlyAuthOverride: Pick<Auth, 'verifyIdToken'> | null = null;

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
  if (getApps().some((app) => app.name !== VERIFY_ONLY_APP_NAME)) return true;
  if ((process.env.FIREBASE_SERVICE_ACCOUNT || '').trim()) return true;
  if ((process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()) return true;
  return false;
}

export function getFirebaseAdminApp(): App {
  const existingDefault = getApps().find((app) => app.name === '[DEFAULT]');
  if (existingDefault) {
    return existingDefault;
  }

  const cfg = loadFirebaseRuntimeConfig();
  const serviceAccount = parseServiceAccountFromEnv();

  if (serviceAccount) {
    return initializeApp({
      credential: cert(serviceAccount),
      projectId: cfg.projectId || serviceAccount.projectId,
      storageBucket: cfg.storageBucket,
    });
  }

  if ((process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()) {
    return initializeApp({
      credential: applicationDefault(),
      projectId: cfg.projectId,
      storageBucket: cfg.storageBucket,
    });
  }

  throw new FirebaseAdminConfigError(
    'خدمة Firebase Admin الكاملة غير مفعّلة على الخادم.'
  );
}

export function getVerifyOnlyAuth(): Pick<Auth, 'verifyIdToken'> {
  if (process.env.NODE_ENV === 'test') {
    if (testOverride) return testOverride.auth;
    if (testVerifyOnlyAuthOverride) return testVerifyOnlyAuthOverride;
  }
  if (isFirebaseAdminConfigured()) {
    return getAuth(getFirebaseAdminApp());
  }
  const existing = getApps().find((app) => app.name === VERIFY_ONLY_APP_NAME);
  if (existing) {
    return getAuth(existing);
  }
  const cfg = loadFirebaseRuntimeConfig();
  const app = initializeApp({ projectId: cfg.projectId }, VERIFY_ONLY_APP_NAME);
  return getAuth(app);
}

export function getAdminAuth(): Pick<Auth, 'verifyIdToken'> {
  if (process.env.NODE_ENV === 'test' && testOverride) {
    return testOverride.auth;
  }
  return getAuth(getFirebaseAdminApp());
}

export function getAdminDb(): Firestore {
  if (process.env.NODE_ENV === 'test' && testOverride) {
    return testOverride.db;
  }
  const app = getFirebaseAdminApp();
  const cfg = loadFirebaseRuntimeConfig();
  if (cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)') {
    return getFirestore(app, cfg.firestoreDatabaseId);
  }
  return getFirestore(app);
}

export function getAdminStorage(): Storage {
  if (process.env.NODE_ENV === 'test' && testOverride?.storage) {
    return testOverride.storage;
  }
  return getStorage(getFirebaseAdminApp());
}

export function getResolvedStorageBucketName(): string {
  return loadFirebaseRuntimeConfig().storageBucket;
}
