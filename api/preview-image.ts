import type { IncomingMessage, ServerResponse } from 'node:http';
import { getAdminDb, isFirebaseAdminConfigured } from './_firebaseAdmin.js';
import { loadFirebaseClientConfig } from './_shared.js';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_VERSION_RE = /^[a-zA-Z0-9_.-]{1,32}$/;
const MAX_CACHE_ENTRIES = 60;
const MEMORY_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours in-process warm cache

interface CachedPreviewImage {
  buffer: Buffer;
  contentType: string;
  cachedAt: number;
}

const memoryCache = new Map<string, CachedPreviewImage>();

function getMemoryCached(key: string): CachedPreviewImage | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > MEMORY_CACHE_TTL_MS) {
    memoryCache.delete(key);
    return null;
  }
  // Refresh insertion order for lightweight LRU behavior
  memoryCache.delete(key);
  memoryCache.set(key, entry);
  return entry;
}

function setMemoryCached(key: string, value: CachedPreviewImage): void {
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  } else if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, value);
}

function parsePreviewDataUrl(dataUrl: string): { buffer: Buffer; contentType: string } | null {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  try {
    const rawMime = match[1].toLowerCase();
    const contentType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 900000) return null;
    return { buffer, contentType };
  } catch {
    return null;
  }
}

type FetchPreviewResult =
  | { ok: true; imageDataUrl: string }
  | { ok: false; status: 404 | 503; error: string };

async function fetchPreviewPageFromFirestore(
  noteId: string,
  pageNumber: number
): Promise<FetchPreviewResult> {
  const pageDocId = `page_${pageNumber}`;

  if (isFirebaseAdminConfigured()) {
    try {
      const db = await getAdminDb();
      const noteRef = db.collection('notes').doc(noteId);
      const [noteSnap, pageSnap] = await Promise.all([
        noteRef.get(),
        noteRef.collection('previewPages').doc(pageDocId).get(),
      ]);

      if (!noteSnap.exists || noteSnap.data()?.isPublished !== true) {
        return { ok: false, status: 404, error: 'Not found' };
      }
      if (!pageSnap.exists) {
        return { ok: false, status: 404, error: 'Preview page not found' };
      }
      const dataUrl = pageSnap.data()?.imageDataUrl;
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
        return { ok: false, status: 404, error: 'Invalid preview image' };
      }
      return { ok: true, imageDataUrl: dataUrl };
    } catch (err) {
      const code = (err as { code?: string | number } | null)?.code;
      const msg = err instanceof Error ? err.message : String(err || '');
      if (code === 8 || code === 'resource-exhausted' || /quota|429|resource-exhausted/i.test(msg)) {
        return { ok: false, status: 503, error: 'Service temporarily unavailable' };
      }
      // Fall through to REST attempt
    }
  }

  const cfg = loadFirebaseClientConfig();
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents`;

  const noteUrl = `${baseUrl}/notes/${encodeURIComponent(noteId)}`;
  const pageUrl = `${noteUrl}/previewPages/${encodeURIComponent(pageDocId)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const [noteRes, pageRes] = await Promise.all([
      fetch(noteUrl, { method: 'GET', signal: controller.signal }),
      fetch(pageUrl, { method: 'GET', signal: controller.signal }),
    ]);

    if (noteRes.status === 429 || pageRes.status === 429) {
      return { ok: false, status: 503, error: 'Service temporarily unavailable' };
    }
    if (noteRes.status === 404 || pageRes.status === 404) {
      return { ok: false, status: 404, error: 'Not found' };
    }
    if (!noteRes.ok || !pageRes.ok) {
      return { ok: false, status: 503, error: 'Service temporarily unavailable' };
    }

    const noteJson = (await noteRes.json()) as {
      fields?: { isPublished?: { booleanValue?: boolean } };
    };
    if (noteJson.fields?.isPublished?.booleanValue !== true) {
      return { ok: false, status: 404, error: 'Not found' };
    }

    const pageJson = (await pageRes.json()) as {
      fields?: { imageDataUrl?: { stringValue?: string } };
    };
    const dataUrl = pageJson.fields?.imageDataUrl?.stringValue;
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return { ok: false, status: 404, error: 'Invalid preview image' };
    }

    return { ok: true, imageDataUrl: dataUrl };
  } catch {
    return { ok: false, status: 503, error: 'Service temporarily unavailable' };
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Method Not Allowed');
    return;
  }

  const parsedUrl = new URL(req.url || '/api/preview-image', 'http://localhost');
  const noteId = (parsedUrl.searchParams.get('noteId') || '').trim();
  const pageNum = Number(parsedUrl.searchParams.get('page') || '');
  const rawVersion = (parsedUrl.searchParams.get('v') || '').trim();
  const version = VALID_VERSION_RE.test(rawVersion) ? rawVersion : '';

  if (
    !VALID_ID_RE.test(noteId) ||
    !Number.isInteger(pageNum) ||
    pageNum < 1 ||
    pageNum > 7
  ) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end('Invalid parameters');
    return;
  }

  const cacheKey = `${noteId}:${pageNum}:${version || '0'}`;
  const isImmutable = Boolean(version && version !== '0');
  const successCacheHeader = isImmutable
    ? 'public, max-age=2592000, s-maxage=2592000, immutable'
    : 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800';
  const cdnCacheHeader = isImmutable
    ? 'public, s-maxage=2592000, immutable'
    : 'public, s-maxage=86400, stale-while-revalidate=604800';

  const memHit = getMemoryCached(cacheKey);
  if (memHit) {
    res.statusCode = 200;
    res.setHeader('Content-Type', memHit.contentType);
    res.setHeader('Cache-Control', successCacheHeader);
    res.setHeader('CDN-Cache-Control', cdnCacheHeader);
    res.setHeader('X-Preview-Cache', 'HIT');
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(memHit.buffer);
    return;
  }

  const result = await fetchPreviewPageFromFirestore(noteId, pageNum);
  if (!result.ok) {
    res.statusCode = result.status;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Cache-Control',
      result.status === 404 ? 'public, max-age=60, s-maxage=60' : 'no-store'
    );
    res.end(result.error);
    return;
  }

  const parsedImage = parsePreviewDataUrl(result.imageDataUrl);
  if (!parsedImage) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60');
    res.end('Preview image unavailable');
    return;
  }

  setMemoryCached(cacheKey, {
    buffer: parsedImage.buffer,
    contentType: parsedImage.contentType,
    cachedAt: Date.now(),
  });

  res.statusCode = 200;
  res.setHeader('Content-Type', parsedImage.contentType);
  res.setHeader('Cache-Control', successCacheHeader);
  res.setHeader('CDN-Cache-Control', cdnCacheHeader);
  res.setHeader('X-Preview-Cache', 'MISS');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(parsedImage.buffer);
}
