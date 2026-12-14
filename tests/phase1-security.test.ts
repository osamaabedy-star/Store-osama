import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test, { after, before, beforeEach } from 'node:test';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  isFirebaseAdminConfigured,
  setAdminServicesForTesting,
  setVerifyOnlyAuthForTesting,
} from '../api/_firebaseAdmin.js';
import {
  clearRedeemRateLimitForTests,
  computeRedeemTicketId,
  decryptTicketPayload,
  fromFsValue,
  getSaudiDateKey,
  toFsFields,
} from '../api/_shared.js';
import adminDownloadCodesHandler from '../api/admin/download-codes.js';
import adminMigrateStorageHandler from '../api/admin/migrate-storage.js';
import extractDrivePreviewHandler from '../api/extract-drive-preview.js';
import redeemDownloadHandler from '../api/redeem-download.js';

type DocData = Record<string, unknown>;

interface StoredDoc {
  data: DocData;
  version: number;
}

class InMemoryFirestore {
  private collections = new Map<string, Map<string, StoredDoc>>();
  private txMutex: Promise<void> = Promise.resolve();

  private getCol(name: string): Map<string, StoredDoc> {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  clear(): void {
    this.collections.clear();
  }

  private cloneVal<T>(v: T): T {
    if (v instanceof Timestamp) {
      return Timestamp.fromMillis(v.toMillis()) as unknown as T;
    }
    if (v instanceof Date) {
      return new Date(v.getTime()) as unknown as T;
    }
    if (Array.isArray(v)) {
      return v.map((item) => this.cloneVal(item)) as unknown as T;
    }
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        out[k] = this.cloneVal(val);
      }
      return out as T;
    }
    return v;
  }

  seed(colName: string, id: string, data: DocData): void {
    this.getCol(colName).set(id, { data: this.cloneVal(data), version: 1 });
  }

  readRaw(colName: string, id: string): DocData | undefined {
    const entry = this.getCol(colName).get(id);
    return entry ? this.cloneVal(entry.data) : undefined;
  }

  private applyWrites(
    existing: DocData | undefined,
    patch: DocData,
    merge: boolean
  ): DocData {
    const base: DocData = merge && existing ? this.cloneVal(existing) : {};
    for (const [k, v] of Object.entries(patch)) {
      if (v instanceof FieldValue) {
        // Distinguish serverTimestamp vs increment using internal method/prototype inspection or tag
        const repr = JSON.stringify(v);
        if (repr.includes('increment') || (v as unknown as { operand?: number }).operand !== undefined) {
          const delta = Number((v as unknown as { operand?: number }).operand ?? 1);
          const prev = typeof base[k] === 'number' ? (base[k] as number) : 0;
          base[k] = prev + delta;
        } else {
          base[k] = Timestamp.fromMillis(Date.now());
        }
      } else {
        base[k] = this.cloneVal(v);
      }
    }
    return base;
  }

  collection(colName: string) {
    const self = this;
    const makeDocRef = (id: string) => ({
      id,
      colName,
      async get() {
        const entry = self.getCol(colName).get(id);
        return {
          id,
          exists: Boolean(entry),
          data: () => (entry ? self.cloneVal(entry.data) : undefined),
        };
      },
      async create(payload: DocData) {
        const col = self.getCol(colName);
        if (col.has(id)) {
          throw new Error('ALREADY_EXISTS');
        }
        col.set(id, { data: self.applyWrites(undefined, payload, false), version: 1 });
      },
      async set(payload: DocData, options?: { merge?: boolean }) {
        const col = self.getCol(colName);
        const existing = col.get(id);
        const nextData = self.applyWrites(existing?.data, payload, Boolean(options?.merge));
        col.set(id, { data: nextData, version: (existing?.version || 0) + 1 });
      },
      async update(payload: DocData) {
        const col = self.getCol(colName);
        const existing = col.get(id);
        if (!existing) throw new Error('NOT_FOUND');
        col.set(id, {
          data: self.applyWrites(existing.data, payload, true),
          version: existing.version + 1,
        });
      },
      async delete() {
        self.getCol(colName).delete(id);
      },
    });

    return {
      doc: (id: string) => makeDocRef(id),
      orderBy(field: string, dir: 'asc' | 'desc' = 'asc') {
        return {
          limit(max: number) {
            return {
              async get() {
                const entries = Array.from(self.getCol(colName).entries()).sort((a, b) => {
                  const av = a[1].data[field];
                  const bv = b[1].data[field];
                  const ams = av instanceof Timestamp ? av.toMillis() : Number(av || 0);
                  const bms = bv instanceof Timestamp ? bv.toMillis() : Number(bv || 0);
                  return dir === 'desc' ? bms - ams : ams - bms;
                });
                return {
                  docs: entries.slice(0, max).map(([id, entry]) => ({
                    id,
                    data: () => self.cloneVal(entry.data),
                  })),
                };
              },
            };
          },
        };
      },
    };
  }

  async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    const self = this;
    // True optimistic version check serialized cleanly per attempt to simulate atomic Firestore commit
    const runAttempt = async (): Promise<T> => {
      const readVersions = new Map<string, number>();
      const stagedOps: Array<() => void> = [];

      const txObj = {
        async get(docRef: { id: string; colName: string; get: () => Promise<unknown> }) {
          const entry = self.getCol(docRef.colName).get(docRef.id);
          readVersions.set(`${docRef.colName}/${docRef.id}`, entry?.version || 0);
          return {
            id: docRef.id,
            exists: Boolean(entry),
            data: () => (entry ? self.cloneVal(entry.data) : undefined),
          };
        },
        getColEntry: (c: string, id: string) => self.getCol(c).get(id),
        set: (docRef: { id: string; colName: string }, payload: DocData, options?: { merge?: boolean }) => {
          stagedOps.push(() => {
            const col = this.getCol(docRef.colName);
            const existing = col.get(docRef.id);
            col.set(docRef.id, {
              data: this.applyWrites(existing?.data, payload, Boolean(options?.merge)),
              version: (existing?.version || 0) + 1,
            });
          });
        },
        update: (docRef: { id: string; colName: string }, payload: DocData) => {
          stagedOps.push(() => {
            const col = this.getCol(docRef.colName);
            const existing = col.get(docRef.id);
            if (!existing) throw new Error('NOT_FOUND');
            col.set(docRef.id, {
              data: this.applyWrites(existing.data, payload, true),
              version: existing.version + 1,
            });
          });
        },
      };

      const result = await fn(txObj);

      // Atomic commit check inside mutex
      let release!: () => void;
      const prev = this.txMutex;
      this.txMutex = new Promise((r) => {
        release = r;
      });
      await prev;
      try {
        for (const [key, expectedVersion] of readVersions.entries()) {
          const [colName, docId] = key.split('/');
          const currentVersion = this.getCol(colName).get(docId)?.version || 0;
          if (currentVersion !== expectedVersion) {
            throw new Error('TRANSACTION_ABORTED_CONFLICT');
          }
        }
        for (const op of stagedOps) op();
      } finally {
        release();
      }
      return result;
    };

    try {
      return await runAttempt();
    } catch (err) {
      if (err instanceof Error && err.message === 'TRANSACTION_ABORTED_CONFLICT') {
        // Retry once cleanly with fresh read, just like Firestore SDK does
        return await runAttempt();
      }
      throw err;
    }
  }
}

class InMemoryStorage {
  files = new Map<string, Buffer>();
  failUploads = false;
  failSignedUrl = false;
  existsDelayMs = 0;

  clear(): void {
    this.files.clear();
    this.failUploads = false;
    this.failSignedUrl = false;
    this.existsDelayMs = 0;
  }

  bucket(_name?: string) {
    const self = this;
    return {
      file(objectPath: string) {
        return {
          async exists() {
            if (self.existsDelayMs > 0) {
              await new Promise((r) => setTimeout(r, self.existsDelayMs));
            }
            return [self.files.has(objectPath)];
          },
          async save(buf: Buffer) {
            if (self.failUploads) {
              throw new Error('Storage disabled');
            }
            self.files.set(objectPath, Buffer.from(buf));
          },
          async getSignedUrl(opts: { expires: number; responseDisposition?: string }) {
            if (self.failSignedUrl) {
              throw new Error('Signing failed');
            }
            if (!self.files.has(objectPath)) {
              throw new Error('Object not found');
            }
            const expSec = Math.floor(opts.expires / 1000);
            const url =
              `https://storage.googleapis.com/project-2bfbe41f-0137-4512-aef.firebasestorage.app/${objectPath}` +
              `?X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Expires=120&X-Goog-Date=${expSec}&X-Goog-Signature=test_sig_ok`;
            return [url];
          },
        };
      },
    };
  }
}

const memDb = new InMemoryFirestore();
const memStorage = new InMemoryStorage();
const originalFetch = globalThis.fetch;

let server: http.Server;
let baseUrl = '';
let driveFetchMode: 'small-pdf' | 'large-pdf' | 'fail' = 'small-pdf';

const TOKENS: Record<
  string,
  { uid: string; email: string; email_verified: boolean; revoked?: boolean }
> = {
  'admin-valid-token': {
    uid: 'admin_uid_1',
    email: 'osamaabedy@gmail.com',
    email_verified: true,
  },
  'admin-revoked-token': {
    uid: 'admin_uid_1',
    email: 'osamaabedy@gmail.com',
    email_verified: true,
    revoked: true,
  },
  'admin-unverified-token': {
    uid: 'spoof_uid',
    email: 'osamaabedy@gmail.com',
    email_verified: false,
  },
  'buyer-valid-token': {
    uid: 'buyer_uid_99',
    email: 'buyer@example.com',
    email_verified: true,
  },
};

function makeFakePdfBuffer(sizeBytes: number): Buffer {
  const header = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n');
  if (sizeBytes <= header.length) return header;
  const out = Buffer.alloc(sizeBytes, 0x20);
  header.copy(out, 0);
  return out;
}

async function reqJson(
  method: string,
  route: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: Headers; json: Record<string, unknown>; buffer: Buffer }> {
  const res = await originalFetch(`${baseUrl}${route}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const arr = await res.arrayBuffer();
  const buffer = Buffer.from(arr);
  const ct = res.headers.get('content-type') || '';
  let json: Record<string, unknown> = {};
  if (ct.includes('application/json')) {
    json = JSON.parse(buffer.toString('utf8')) as Record<string, unknown>;
  }
  return { status: res.status, headers: res.headers, json, buffer };
}

before(async () => {
  process.env.NODE_ENV = 'test';

  setAdminServicesForTesting({
    auth: {
      async verifyIdToken(token: string, checkRevoked?: boolean) {
        const entry = TOKENS[token];
        if (!entry) throw new Error('Invalid token');
        if (checkRevoked && entry.revoked) {
          throw new Error('auth/id-token-revoked');
        }
        return {
          uid: entry.uid,
          email: entry.email,
          email_verified: entry.email_verified,
        } as never;
      },
    },
    db: memDb as never,
    storage: memStorage as never,
  });

  // Intercept outbound Drive fetches only; pass localhost test calls through
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    if (urlStr.startsWith(baseUrl)) {
      return originalFetch(input, init);
    }
    if (driveFetchMode === 'fail') {
      return new Response('Forbidden', { status: 403 });
    }
    const size = driveFetchMode === 'large-pdf' ? 4_500_000 : 2048;
    const pdfBuf = makeFakePdfBuffer(size);
    return new Response(new Uint8Array(pdfBuf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdfBuf.length),
      },
    });
  }) as typeof fetch;

  server = http.createServer(async (req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    if (pathname === '/api/redeem-download') {
      await redeemDownloadHandler(req, res);
    } else if (pathname === '/api/admin/download-codes') {
      await adminDownloadCodesHandler(req, res);
    } else if (pathname === '/api/admin/migrate-storage') {
      await adminMigrateStorageHandler(req, res);
    } else if (pathname === '/api/extract-drive-preview') {
      await extractDrivePreviewHandler(req, res);
    } else {
      res.statusCode = 404;
      res.end('Not found');
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  globalThis.fetch = originalFetch;
  setAdminServicesForTesting(null);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  memDb.clear();
  memStorage.clear();
  clearRedeemRateLimitForTests();
  driveFetchMode = 'small-pdf';
  delete process.env.VERCEL;

  memDb.seed('notes', 'note_1', { title: 'مذكرة الرياضيات ١', price: 65, isPublished: true });
  memDb.seed('noteSecrets', 'note_1', {
    driveUrl: 'https://drive.google.com/file/d/SecretDriveFileId111/view',
    driveFileId: 'SecretDriveFileId111',
    ownerUid: 'admin_uid_1',
  });

  memDb.seed('notes', 'note_2', { title: 'مذكرة العلوم ٢', price: 55, isPublished: true });
  memDb.seed('noteSecrets', 'note_2', {
    driveUrl: 'https://drive.google.com/file/d/SecretDriveFileId222/view',
    driveFileId: 'SecretDriveFileId222',
    storagePath: 'private-notes/note_2/SecretDriveFileId222.pdf',
    ownerUid: 'admin_uid_1',
  });
  memStorage.files.set('private-notes/note_2/SecretDriveFileId222.pdf', makeFakePdfBuffer(4_600_000));
});

test('1. Reading downloadCodes without auth & checking Firestore/Storage lockdown rules', async () => {
  const unauthGet = await reqJson('GET', '/api/admin/download-codes');
  assert.equal(unauthGet.status, 401);

  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rulesText, /match \/downloadCodes\/\{codeId\}[\s\S]*allow get:\s*if isValidId\(codeId\) && isAdmin\(\);/);
  assert.match(rulesText, /match \/downloadCodes\/\{codeId\}[\s\S]*allow list:\s*if isAdmin\(\);/);
  assert.match(rulesText, /match \/redeemTickets\/\{ticketId\}[\s\S]*allow get:\s*if isValidTicketId\(ticketId\);/);
  assert.match(rulesText, /match \/redeemTickets\/\{ticketId\}[\s\S]*allow list:\s*if isAdmin\(\);/);
  assert.match(rulesText, /match \/rateLimits\/\{ipHash\}\s*\{\s*allow read, write: if false;/);

  const storageRulesText = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
  assert.match(storageRulesText, /allow read, write: if false;/);
});

test('2 & 3. Non-admin / unverified / revoked admin tokens cannot manage or modify codes', async () => {
  // Valid admin creates a code first
  const created = await reqJson(
    'POST',
    '/api/admin/download-codes',
    { noteIds: ['note_1'], buyerLabel: 'طالب ١', expiryHours: 24 },
    { Authorization: 'Bearer admin-valid-token' }
  );
  assert.equal(created.status, 201);
  const code = (created.json.item as { code: string }).code;
  // Server must NEVER return driveUrl to client
  assert.equal((created.json.item as { driveUrl?: unknown }).driveUrl, undefined);

  // Buyer token rejected on POST, PATCH (revoke/modify), DELETE
  const buyerCreate = await reqJson(
    'POST',
    '/api/admin/download-codes',
    { noteIds: ['note_1'] },
    { Authorization: 'Bearer buyer-valid-token' }
  );
  assert.equal(buyerCreate.status, 403);

  const buyerPatch = await reqJson(
    'PATCH',
    '/api/admin/download-codes',
    { code, action: 'revoke' },
    { Authorization: 'Bearer buyer-valid-token' }
  );
  assert.equal(buyerPatch.status, 403);

  const buyerDelete = await reqJson(
    'DELETE',
    '/api/admin/download-codes',
    { code },
    { Authorization: 'Bearer buyer-valid-token' }
  );
  assert.equal(buyerDelete.status, 403);

  // Unverified email spoofing admin email rejected
  const spoofPatch = await reqJson(
    'PATCH',
    '/api/admin/download-codes',
    { code, action: 'revoke' },
    { Authorization: 'Bearer admin-unverified-token' }
  );
  assert.equal(spoofPatch.status, 403);

  // Revoked admin token rejected via verifyIdToken(token, true)
  const revokedAdminGet = await reqJson('GET', '/api/admin/download-codes', undefined, {
    Authorization: 'Bearer admin-revoked-token',
  });
  assert.equal(revokedAdminGet.status, 401);

  // Redeeming code against wrong noteId fails without consuming the code
  const wrongNote = await reqJson('POST', '/api/redeem-download', {
    code,
    noteId: 'note_2',
  });
  assert.equal(wrongNote.status, 403);
  assert.equal(memDb.readRaw('downloadCodes', code)?.isRevoked, false);
});

test('4 & 6. Valid code downloads PDF without exposing Drive URL and cannot be reused', async () => {
  const created = await reqJson(
    'POST',
    '/api/admin/download-codes',
    { noteIds: ['note_1'], expiryHours: 24 },
    { Authorization: 'Bearer admin-valid-token' }
  );
  const code = (created.json.item as { code: string }).code;

  // First redemption succeeds with PDF bytes
  const first = await reqJson('POST', '/api/redeem-download', { code, noteId: 'note_1' });
  assert.equal(first.status, 200);
  assert.match(first.headers.get('content-type') || '', /application\/pdf/);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.equal(first.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.equal(first.buffer.toString('utf8').includes('drive.google.com'), false);

  // Code is now revoked & downloadCount + daily downloadAnalytics incremented
  assert.equal(memDb.readRaw('downloadCodes', code)?.isRevoked, true);
  assert.equal(memDb.readRaw('downloadCodes', code)?.usedCount, 1);
  assert.equal(memDb.readRaw('noteStats', 'note_1')?.downloadCount, 1);
  assert.equal(memDb.readRaw('downloadAnalytics', 'main')?.downloadCount, 1);
  assert.equal(memDb.readRaw('downloadAnalytics', `day_${getSaudiDateKey()}`)?.downloadCount, 1);

  // Second attempt fails (cannot reuse)
  const second = await reqJson('POST', '/api/redeem-download', { code, noteId: 'note_1' });
  assert.equal(second.status, 403);
  assert.equal(JSON.stringify(second.json).includes('drive.google.com'), false);
});

test('5. Expired or manually revoked codes are rejected until admin reactivates', async () => {
  const created = await reqJson(
    'POST',
    '/api/admin/download-codes',
    { noteIds: ['note_1'], expiryHours: 24 },
    { Authorization: 'Bearer admin-valid-token' }
  );
  const code = (created.json.item as { code: string }).code;

  // Revoke manually as admin
  const revoked = await reqJson(
    'PATCH',
    '/api/admin/download-codes',
    { code, action: 'revoke' },
    { Authorization: 'Bearer admin-valid-token' }
  );
  assert.equal(revoked.status, 200);
  assert.equal((revoked.json.item as { isRevoked: boolean }).isRevoked, true);

  const attemptRevoked = await reqJson('POST', '/api/redeem-download', { code });
  assert.equal(attemptRevoked.status, 403);

  // Seed an expired code directly and ensure rejected
  memDb.seed('downloadCodes', 'EXPIRED99', {
    noteId: 'note_1',
    noteTitle: 'مذكرة الرياضيات ١',
    driveUrl: 'https://drive.google.com/file/d/SecretDriveFileId111/view',
    isRevoked: false,
    usedCount: 0,
    expiresAt: Timestamp.fromMillis(Date.now() - 60_000),
    ownerUid: 'admin_uid_1',
    createdAt: Timestamp.fromMillis(Date.now() - 120_000),
    updatedAt: Timestamp.fromMillis(Date.now() - 120_000),
  });
  const attemptExpired = await reqJson('POST', '/api/redeem-download', { code: 'EXPIRED99' });
  assert.equal(attemptExpired.status, 403);

  // Reactivating extends expiry and allows download
  const reactivated = await reqJson(
    'PATCH',
    '/api/admin/download-codes',
    { code: 'EXPIRED99', action: 'activate' },
    { Authorization: 'Bearer admin-valid-token' }
  );
  assert.equal(reactivated.status, 200);
  const okAfter = await reqJson('POST', '/api/redeem-download', { code: 'EXPIRED99' });
  assert.equal(okAfter.status, 200);
});

test('7. Concurrent requests with the same code: exactly 1 succeeds and 1 fails atomically', async () => {
  const created = await reqJson(
    'POST',
    '/api/admin/download-codes',
    { noteIds: ['note_2'], expiryHours: 24 },
    { Authorization: 'Bearer admin-valid-token' }
  );
  const code = (created.json.item as { code: string }).code;

  memStorage.existsDelayMs = 25;
  const [r1, r2] = await Promise.all([
    reqJson('POST', '/api/redeem-download', { code, noteId: 'note_2' }),
    reqJson('POST', '/api/redeem-download', { code, noteId: 'note_2' }),
  ]);
  memStorage.existsDelayMs = 0;

  const statuses = [r1.status, r2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(memDb.readRaw('downloadCodes', code)?.isRevoked, true);
  assert.equal(memDb.readRaw('downloadCodes', code)?.usedCount, 1);
  assert.equal(memDb.readRaw('noteStats', 'note_2')?.downloadCount, 1);
});

test('8. Files > 4 MB never expose Drive links (signed URL on Vercel, direct PDF on Express, fail-closed on error)', async () => {
  // Case A: Vercel > 4MB Drive file mirrors to private Storage and returns short-lived signed URL
  process.env.VERCEL = '1';
  driveFetchMode = 'large-pdf';

  const c1 = await reqJson(
    'POST',
    '/api/admin/download-codes',
    { noteIds: ['note_1'], expiryHours: 24 },
    { Authorization: 'Bearer admin-valid-token' }
  );
  const code1 = (c1.json.item as { code: string }).code;

  const largeVercel = await reqJson('POST', '/api/redeem-download', { code: code1 });
  assert.equal(largeVercel.status, 200);
  assert.equal(largeVercel.json.mode, 'signed-url');
  assert.equal(largeVercel.json.expiresInSeconds, 120);
  const signedUrl = String(largeVercel.json.downloadUrl || '');
  assert.match(signedUrl, /^https:\/\/storage\.googleapis\.com\//);
  assert.equal(signedUrl.includes('drive.google.com'), false);
  assert.equal(signedUrl.includes('docs.google.com'), false);
  // Also verifies storagePath persisted back onto noteSecrets while keeping driveUrl intact
  assert.equal(
    memDb.readRaw('noteSecrets', 'note_1')?.storagePath,
    'private-notes/note_1/SecretDriveFileId111.pdf'
  );
  assert.equal(
    memDb.readRaw('noteSecrets', 'note_1')?.driveUrl,
    'https://drive.google.com/file/d/SecretDriveFileId111/view'
  );

  // Case B: Drive fetch failure fails closed without exposing Drive link or burning code
  memDb.seed('notes', 'note_3', { title: 'مذكرة ٣', price: 70, isPublished: true });
  memDb.seed('noteSecrets', 'note_3', {
    driveUrl: 'https://drive.google.com/file/d/SecretDriveFileId333/view',
    driveFileId: 'SecretDriveFileId333',
    ownerUid: 'admin_uid_1',
  });
  const c2 = await reqJson(
    'POST',
    '/api/admin/download-codes',
    { noteIds: ['note_3'], expiryHours: 24 },
    { Authorization: 'Bearer admin-valid-token' }
  );
  const code2 = (c2.json.item as { code: string }).code;
  driveFetchMode = 'fail';
  const failedDrive = await reqJson('POST', '/api/redeem-download', { code: code2 });
  assert.equal(failedDrive.status, 502);
  assert.equal(JSON.stringify(failedDrive.json).includes('drive.google.com'), false);
  assert.equal(memDb.readRaw('downloadCodes', code2)?.isRevoked, false);

  // Case C: Vercel >4MB when Storage unavailable fails closed (503), no Drive link leaked
  driveFetchMode = 'large-pdf';
  memStorage.failUploads = true;
  const failedStorage = await reqJson('POST', '/api/redeem-download', { code: code2 });
  assert.equal(failedStorage.status, 503);
  assert.equal(JSON.stringify(failedStorage.json).includes('drive.google.com'), false);
  assert.equal(memDb.readRaw('downloadCodes', code2)?.isRevoked, false);

  // Case D: Non-Vercel Node/Express serves >4MB PDF bytes directly without Drive redirect
  delete process.env.VERCEL;
  memStorage.failUploads = false;
  const largeExpress = await reqJson('POST', '/api/redeem-download', { code: code2 });
  assert.equal(largeExpress.status, 200);
  assert.match(largeExpress.headers.get('content-type') || '', /application\/pdf/);
  assert.equal(largeExpress.buffer.length, 4_500_000);
});

test('9. Bundles (manifest + itemIndex + duplicate/concurrent protection) work alongside single notes', async () => {
  const created = await reqJson(
    'POST',
    '/api/admin/download-codes',
    { noteIds: ['note_1', 'note_2'], buyerLabel: 'باقة', expiryHours: 24 },
    { Authorization: 'Bearer admin-valid-token' }
  );
  assert.equal(created.status, 201);
  const code = (created.json.item as { code: string }).code;

  // Step 1: request manifest (no itemIndex) -> no URLs exposed, code remains active
  const manifest = await reqJson('POST', '/api/redeem-download', { code });
  assert.equal(manifest.status, 200);
  assert.equal(manifest.json.mode, 'bundle-manifest');
  assert.equal(JSON.stringify(manifest.json).includes('drive.google.com'), false);
  assert.equal((manifest.json.items as unknown[]).length, 2);
  assert.equal(memDb.readRaw('downloadCodes', code)?.isRevoked, false);

  // Step 2: download item 0 (small Drive-proxied PDF)
  const item0 = await reqJson('POST', '/api/redeem-download', { code, itemIndex: 0 });
  assert.equal(item0.status, 200);
  assert.match(item0.headers.get('content-type') || '', /application\/pdf/);
  assert.equal(memDb.readRaw('downloadCodes', code)?.isRevoked, false);
  assert.deepEqual(memDb.readRaw('downloadCodes', code)?.redeemedIndices, [0]);

  // Step 3: repeating item 0 rejected with 409
  const item0Dup = await reqJson('POST', '/api/redeem-download', { code, itemIndex: 0 });
  assert.equal(item0Dup.status, 409);

  // Step 4: concurrent download of item 1 (>4MB Storage signed-url) -> only 1 succeeds
  memStorage.existsDelayMs = 25;
  const [b1, b2] = await Promise.all([
    reqJson('POST', '/api/redeem-download', { code, itemIndex: 1 }),
    reqJson('POST', '/api/redeem-download', { code, itemIndex: 1 }),
  ]);
  memStorage.existsDelayMs = 0;
  const bStatuses = [b1.status, b2.status].sort((a, b) => a - b);
  assert.deepEqual(bStatuses, [200, 409]);
  const winner = b1.status === 200 ? b1 : b2;
  assert.equal(winner.json.mode, 'signed-url');
  assert.equal(String(winner.json.downloadUrl).includes('drive.google.com'), false);
  assert.equal(memDb.readRaw('downloadCodes', code)?.isRevoked, true);
  assert.equal(memDb.readRaw('downloadCodes', code)?.usedCount, 1);
});

test('10. Rate limiting blocks brute-force guesses, admin migrate endpoint works, and client lib has no Drive/Firestore fallback', async () => {
  // Brute force > 12 invalid code attempts triggers 429
  let blockedStatus = 0;
  for (let i = 0; i < 15; i++) {
    const attempt = await reqJson('POST', '/api/redeem-download', {
      code: `BADCODE${String(i).padStart(2, '0')}`,
    });
    if (attempt.status === 429) {
      blockedStatus = attempt.status;
      assert.ok(attempt.headers.get('retry-after'));
      break;
    }
  }
  assert.equal(blockedStatus, 429);

  // Admin safe migration endpoint copies Drive file to private Storage without altering driveUrl
  const unauthMigrate = await reqJson('POST', '/api/admin/migrate-storage', { noteId: 'note_1' });
  assert.equal(unauthMigrate.status, 401);

  const okMigrate = await reqJson(
    'POST',
    '/api/admin/migrate-storage',
    { noteId: 'note_1' },
    { Authorization: 'Bearer admin-valid-token' }
  );
  assert.equal(okMigrate.status, 200);
  assert.equal(okMigrate.json.storagePath, 'private-notes/note_1/SecretDriveFileId111.pdf');
  assert.equal(
    memDb.readRaw('noteSecrets', 'note_1')?.driveUrl,
    'https://drive.google.com/file/d/SecretDriveFileId111/view'
  );

  // Verify client lib has zero direct downloadCodes Firestore queries and blocks Drive links
  const clientLibText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/downloadCode.ts'),
    'utf8'
  );
  assert.equal(clientLibText.includes("doc(db, 'downloadCodes'"), false);
  assert.equal(clientLibText.includes('toDirectDownloadUrl'), false);
});

test('11. Signed-URL failure never consumes code, download codes pagination supports >50, and extract preserves 403', async () => {
  // Signed-URL generation error happens BEFORE consumeDownloadCodeAtomically
  const created = await reqJson(
    'POST',
    '/api/admin/download-codes',
    { noteIds: ['note_2'], expiryHours: 24 },
    { Authorization: 'Bearer admin-valid-token' }
  );
  const code = (created.json.item as { code: string }).code;

  memStorage.failSignedUrl = true;
  const failedSign = await reqJson('POST', '/api/redeem-download', { code, noteId: 'note_2' });
  assert.equal(failedSign.status, 503);
  assert.equal(JSON.stringify(failedSign.json).includes('drive.google.com'), false);
  // Code must remain active and unconsumed
  assert.equal(memDb.readRaw('downloadCodes', code)?.isRevoked, false);
  assert.equal(memDb.readRaw('downloadCodes', code)?.usedCount, 0);
  assert.equal(memDb.readRaw('downloadAnalytics', 'main')?.downloadCount, undefined);

  // Subsequent retry after Storage recovers succeeds cleanly
  memStorage.failSignedUrl = false;
  const okAfter = await reqJson('POST', '/api/redeem-download', { code, noteId: 'note_2' });
  assert.equal(okAfter.status, 200);
  assert.equal(okAfter.json.mode, 'signed-url');
  assert.equal(memDb.readRaw('downloadCodes', code)?.isRevoked, true);
  assert.equal(memDb.readRaw('downloadCodes', code)?.usedCount, 1);

  // GET /api/admin/download-codes supports > 50 codes
  for (let i = 0; i < 60; i++) {
    memDb.seed('downloadCodes', `BULKCODE${String(i).padStart(3, '0')}`, {
      noteId: 'note_1',
      noteTitle: 'مذكرة',
      isRevoked: false,
      usedCount: 0,
      expiresAt: Timestamp.fromMillis(Date.now() + 3600_000),
      createdAt: Timestamp.fromMillis(Date.now() - i * 1000),
      ownerUid: 'admin_uid_1',
    });
  }
  const listed = await reqJson('GET', '/api/admin/download-codes?limit=150', undefined, {
    Authorization: 'Bearer admin-valid-token',
  });
  assert.equal(listed.status, 200);
  assert.ok(Array.isArray(listed.json.items));
  assert.equal((listed.json.items as unknown[]).length, 61);

  // extract-drive-preview preserves 403 status for non-admin buyer token
  const nonAdminExtract = await reqJson(
    'POST',
    '/api/extract-drive-preview',
    { driveUrl: 'https://drive.google.com/file/d/SecretDriveFileId111/view' },
    { Authorization: 'Bearer buyer-valid-token' }
  );
  assert.equal(nonAdminExtract.status, 403);
});

test('12. Zero-service-account mode works securely via verify-only auth, encrypted tickets, and Vercel chunked PDF proxy', async () => {
  const restStore = new Map<string, { fields: Record<string, unknown>; updateTime: string }>();
  let seq = 1;
  const seedRest = (col: string, id: string, data: Record<string, unknown>) => {
    const resName = `projects/project-2bfbe41f-0137-4512-aef/databases/ai-studio-14083814-f88c-4e8a-af6e-3199687c7ad7/documents/${col}/${id}`;
    restStore.set(resName, {
      fields: toFsFields({ ...data, createdAt: new Date(), updatedAt: new Date() }) as Record<string, unknown>,
      updateTime: `2026-12-14T00:00:${String(seq++).padStart(2, '0')}Z`,
    });
  };
  seedRest('notes', 'note_1', { title: 'مذكرة الرياضيات ١', price: 65, isPublished: true });
  seedRest('noteSecrets', 'note_1', {
    driveUrl: 'https://drive.google.com/file/d/SecretDriveFileId111/view',
    driveFileId: 'SecretDriveFileId111',
    ownerUid: 'admin_uid_1',
  });

  const savedFetch = globalThis.fetch;
  setAdminServicesForTesting(null);
  setVerifyOnlyAuthForTesting({
    async verifyIdToken(token: string) {
      const entry = TOKENS[token];
      if (!entry) throw new Error('Invalid token');
      return {
        uid: entry.uid,
        email: entry.email,
        email_verified: entry.email_verified,
      } as never;
    },
  });
  assert.equal(isFirebaseAdminConfigured(), false);

  try {
    process.env.VERCEL = '1';
    driveFetchMode = 'large-pdf';

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (urlStr.startsWith(baseUrl)) {
        return originalFetch(input, init);
      }
      if (urlStr.startsWith('https://firestore.googleapis.com/v1/')) {
        const u = new URL(urlStr);
        const bodyObj = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        if (u.pathname.endsWith(':batchGet')) {
          const docs = Array.isArray(bodyObj.documents) ? (bodyObj.documents as string[]) : [];
          const out = docs.map((name) => {
            const found = restStore.get(name);
            return found
              ? { found: { name, fields: found.fields, updateTime: found.updateTime } }
              : { missing: name };
          });
          return new Response(JSON.stringify(out), { status: 200 });
        }
        if (u.pathname.endsWith(':runQuery')) {
          const q = (bodyObj.structuredQuery as { from?: Array<{ collectionId?: string }> }) || {};
          const colId = q.from?.[0]?.collectionId || '';
          const rows: unknown[] = [];
          for (const [name, entry] of restStore.entries()) {
            if (name.includes(`/documents/${colId}/`)) {
              rows.push({ document: { name, fields: entry.fields, updateTime: entry.updateTime } });
            }
          }
          return new Response(JSON.stringify(rows), { status: 200 });
        }
        if (u.pathname.endsWith(':commit')) {
          const writes = Array.isArray(bodyObj.writes) ? (bodyObj.writes as Array<Record<string, unknown>>) : [];
          for (const w of writes) {
            if (w.delete) {
              restStore.delete(String(w.delete));
              continue;
            }
            if (w.transform) continue;
            const upd = w.update as { name: string; fields: Record<string, unknown> };
            const pre = w.currentDocument as { exists?: boolean; updateTime?: string } | undefined;
            const existing = restStore.get(upd.name);
            if (pre?.exists === false && existing) {
              return new Response(JSON.stringify({ error: { status: 'ALREADY_EXISTS' } }), { status: 409 });
            }
            if (pre?.updateTime && (!existing || existing.updateTime !== pre.updateTime)) {
              return new Response(JSON.stringify({ error: { status: 'ABORTED' } }), { status: 409 });
            }
            const nextFields = { ...upd.fields };
            const transforms = Array.isArray(w.updateTransforms)
              ? (w.updateTransforms as Array<{ fieldPath: string }>)
              : [];
            for (const tf of transforms) {
              nextFields[tf.fieldPath] = { timestampValue: new Date().toISOString() };
            }
            restStore.set(upd.name, {
              fields: nextFields,
              updateTime: `2026-12-14T00:01:${String(seq++).padStart(2, '0')}Z`,
            });
          }
          return new Response(JSON.stringify({ writeResults: [] }), { status: 200 });
        }
        const docIdx = u.pathname.indexOf('/documents/');
        if (docIdx !== -1 && (!init?.method || init.method === 'GET')) {
          const docName = u.pathname.slice(1); // strip leading /v1/ -> wait: pathname starts with /v1/projects/...
          const fullName = docName.replace(/^v1\//, '');
          const found = restStore.get(fullName);
          if (!found) return new Response('{}', { status: 404 });
          return new Response(
            JSON.stringify({ name: fullName, fields: found.fields, updateTime: found.updateTime }),
            { status: 200 }
          );
        }
      }
      // Outbound Drive fetch
      const pdfBuf = makeFakePdfBuffer(4_500_000);
      return new Response(new Uint8Array(pdfBuf), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf', 'Content-Length': String(pdfBuf.length) },
      });
    }) as typeof fetch;

    // Non-admin rejected on preview extract without service account
    const unauthExtract = await reqJson(
      'POST',
      '/api/extract-drive-preview',
      { driveUrl: 'https://drive.google.com/file/d/SecretDriveFileId111/view' },
      { Authorization: 'Bearer buyer-valid-token' }
    );
    assert.equal(unauthExtract.status, 403);

    // Admin creates a download code without FIREBASE_SERVICE_ACCOUNT
    const created = await reqJson(
      'POST',
      '/api/admin/download-codes',
      { noteIds: ['note_1'], buyerLabel: 'طالب بدون مفتاح', expiryHours: 24 },
      { Authorization: 'Bearer admin-valid-token' }
    );
    assert.equal(created.status, 201);
    const code = (created.json.item as { code: string }).code;
    assert.equal((created.json.item as { driveUrl?: unknown }).driveUrl, undefined);

    // Encrypted ticket exists in redeemTickets & reveals nothing without raw code
    const ticketId = computeRedeemTicketId(code);
    const ticketName = `projects/project-2bfbe41f-0137-4512-aef/databases/ai-studio-14083814-f88c-4e8a-af6e-3199687c7ad7/documents/redeemTickets/${ticketId}`;
    const storedTicket = restStore.get(ticketName);
    assert.ok(storedTicket);
    const encPayload = String(fromFsValue(storedTicket.fields.encPayload as never) || '');
    assert.equal(encPayload.includes('SecretDriveFileId111'), false);
    assert.equal(encPayload.includes('note_1'), false);
    assert.equal(decryptTicketPayload('WRONGCOD', encPayload), null);
    assert.ok(decryptTicketPayload(code, encPayload));

    // Buyer downloads 4.5MB PDF on Vercel via 2 binary chunks without exposing Drive link
    const chunk0 = await reqJson('POST', '/api/redeem-download', { code, noteId: 'note_1', chunkIndex: 0 });
    assert.equal(chunk0.status, 200);
    assert.equal(chunk0.headers.get('x-chunk-index'), '0');
    assert.equal(chunk0.headers.get('x-total-chunks'), '2');
    assert.equal(chunk0.buffer.length, 3_000_000);

    const chunk1 = await reqJson('POST', '/api/redeem-download', { code, noteId: 'note_1', chunkIndex: 1 });
    assert.equal(chunk1.status, 200);
    assert.equal(chunk1.headers.get('x-chunk-index'), '1');
    assert.equal(chunk1.buffer.length, 1_500_000);

    const assembled = Buffer.concat([chunk0.buffer, chunk1.buffer]);
    assert.equal(assembled.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(assembled.length, 4_500_000);
    assert.equal(assembled.toString('utf8').includes('drive.google.com'), false);

    // Chunk grace was cleared on last chunk and code cannot be reused
    const replayChunk1 = await reqJson('POST', '/api/redeem-download', { code, noteId: 'note_1', chunkIndex: 1 });
    assert.equal(replayChunk1.status, 403);
    const reuse = await reqJson('POST', '/api/redeem-download', { code, noteId: 'note_1' });
    assert.equal(reuse.status, 403);

    // Admin GET list reflects usedCount=1 and isRevoked=true from redeemTickets
    const listAfter = await reqJson('GET', '/api/admin/download-codes', undefined, {
      Authorization: 'Bearer admin-valid-token',
    });
    assert.equal(listAfter.status, 200);
    const listedItem = (listAfter.json.items as Array<{ code: string; isRevoked: boolean; usedCount: number }>)[0];
    assert.equal(listedItem.code, code);
    assert.equal(listedItem.isRevoked, true);
    assert.equal(listedItem.usedCount, 1);

    // Admin reactivates and then deletes the code
    const reactivated = await reqJson(
      'PATCH',
      '/api/admin/download-codes',
      { code, action: 'activate' },
      { Authorization: 'Bearer admin-valid-token' }
    );
    assert.equal(reactivated.status, 200);
    assert.equal((reactivated.json.item as { isRevoked: boolean }).isRevoked, false);

    const deleted = await reqJson(
      'DELETE',
      '/api/admin/download-codes',
      { code },
      { Authorization: 'Bearer admin-valid-token' }
    );
    assert.equal(deleted.status, 200);
    assert.equal(restStore.has(ticketName), false);
  } finally {
    delete process.env.VERCEL;
    globalThis.fetch = savedFetch;
    setVerifyOnlyAuthForTesting(null);
    // Restore original test services for clean teardown
    setAdminServicesForTesting({
      auth: {
        async verifyIdToken(token: string, checkRevoked?: boolean) {
          const entry = TOKENS[token];
          if (!entry) throw new Error('Invalid token');
          if (checkRevoked && entry.revoked) throw new Error('auth/id-token-revoked');
          return {
            uid: entry.uid,
            email: entry.email,
            email_verified: entry.email_verified,
          } as never;
        },
      },
      db: memDb as never,
      storage: memStorage as never,
    });
  }
});

test('13. extract-drive-preview handles small base64 and >3MB chunked streaming cleanly on Vercel without mupdf', async () => {
  process.env.VERCEL = '1';
  try {
    // Small Drive PDF (<= 3MB) returns JSON fallbackPdfBase64 cleanly
    driveFetchMode = 'small-pdf';
    const smallExtract = await reqJson(
      'POST',
      '/api/extract-drive-preview',
      { driveUrl: 'https://drive.google.com/file/d/SecretDriveFileId111/view' },
      { Authorization: 'Bearer admin-valid-token' }
    );
    assert.equal(smallExtract.status, 200);
    assert.equal(smallExtract.json.driveFileId, 'SecretDriveFileId111');
    assert.ok(typeof smallExtract.json.fallbackPdfBase64 === 'string');
    const decodedSmall = Buffer.from(String(smallExtract.json.fallbackPdfBase64), 'base64');
    assert.equal(decodedSmall.subarray(0, 5).toString('ascii'), '%PDF-');

    // Large Drive PDF (> 3MB, e.g. 4.5MB) streams cleanly in 3MB binary chunks
    driveFetchMode = 'large-pdf';
    const chunk0 = await reqJson(
      'POST',
      '/api/extract-drive-preview',
      { driveUrl: 'https://drive.google.com/file/d/SecretDriveFileId111/view', chunkIndex: 0 },
      { Authorization: 'Bearer admin-valid-token' }
    );
    assert.equal(chunk0.status, 200);
    assert.match(chunk0.headers.get('content-type') || '', /application\/octet-stream/);
    assert.equal(chunk0.headers.get('x-drive-file-id'), 'SecretDriveFileId111');
    assert.equal(chunk0.headers.get('x-total-chunks'), '2');
    assert.equal(chunk0.buffer.length, 3_000_000);

    const chunk1 = await reqJson(
      'POST',
      '/api/extract-drive-preview',
      { driveUrl: 'https://drive.google.com/file/d/SecretDriveFileId111/view', chunkIndex: 1 },
      { Authorization: 'Bearer admin-valid-token' }
    );
    assert.equal(chunk1.status, 200);
    assert.equal(chunk1.headers.get('x-chunk-index'), '1');
    assert.equal(chunk1.buffer.length, 1_500_000);

    const assembled = Buffer.concat([chunk0.buffer, chunk1.buffer]);
    assert.equal(assembled.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(assembled.length, 4_500_000);
  } finally {
    delete process.env.VERCEL;
  }
});

