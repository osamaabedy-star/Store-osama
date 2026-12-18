import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { getAdminDb, isFirebaseAdminConfigured } from './_firebaseAdmin.js';
import { fsRestGetDoc } from './_shared.js';

export async function readStoreAppSettingsFromDb(): Promise<{
  appIconUrl: string;
  tagline: string;
}> {
  if (isFirebaseAdminConfigured()) {
    try {
      const db = await getAdminDb();
      const snap = await db.collection('storeSettings').doc('main').get();
      if (snap.exists) {
        const data = snap.data() as { appIconUrl?: unknown; tagline?: unknown };
        return {
          appIconUrl: typeof data?.appIconUrl === 'string' ? data.appIconUrl.trim() : '',
          tagline: typeof data?.tagline === 'string' ? data.tagline.trim() : '',
        };
      }
    } catch {
      // Fall through to REST read
    }
  }

  const rest = await fsRestGetDoc('storeSettings', 'main');
  if (rest.ok && rest.doc) {
    const data = rest.doc.data as { appIconUrl?: unknown; tagline?: unknown };
    return {
      appIconUrl: typeof data?.appIconUrl === 'string' ? data.appIconUrl.trim() : '',
      tagline: typeof data?.tagline === 'string' ? data.tagline.trim() : '',
    };
  }

  return { appIconUrl: '', tagline: '' };
}

function parseImageDataUrl(dataUrl: string): Buffer | null {
  const match = dataUrl.match(/^data:image\/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  try {
    const buf = Buffer.from(match[1], 'base64');
    return buf.length > 0 && buf.length <= 120000 ? buf : null;
  } catch {
    return null;
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Method Not Allowed');
    return;
  }

  const parsedUrl = new URL(req.url || '/api/app-icon', 'http://localhost');
  const rawSize = Number(parsedUrl.searchParams.get('size') || '192');
  const size = rawSize === 512 ? 512 : rawSize === 180 ? 180 : 192;
  const maskable = parsedUrl.searchParams.get('maskable') === '1';

  const { appIconUrl } = await readStoreAppSettingsFromDb();
  const rawBuffer = appIconUrl ? parseImageDataUrl(appIconUrl) : null;

  if (rawBuffer) {
    try {
      let outBuffer: Buffer;
      if (maskable) {
        const innerSize = Math.round(size * 0.72);
        const innerPng = await sharp(rawBuffer)
          .resize(innerSize, innerSize, { fit: 'cover' })
          .png()
          .toBuffer();
        outBuffer = await sharp({
          create: {
            width: size,
            height: size,
            channels: 4,
            background: '#0F5C4D',
          },
        })
          .composite([{ input: innerPng, gravity: 'center' }])
          .png()
          .toBuffer();
      } else {
        outBuffer = await sharp(rawBuffer)
          .resize(size, size, { fit: 'cover' })
          .png()
          .toBuffer();
      }

      const hasVersion = Boolean(parsedUrl.searchParams.get('v'));
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/png');
      res.setHeader(
        'Cache-Control',
        hasVersion ? 'public, max-age=31536000, immutable' : 'no-cache, must-revalidate'
      );
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(outBuffer);
      return;
    } catch {
      // Fall back gracefully to static icon
    }
  }

  const fallbackFilename =
    size === 180
      ? 'apple-touch-icon.png'
      : maskable
      ? 'pwa-maskable-512x512.png'
      : size === 512
      ? 'pwa-512x512.png'
      : 'pwa-192x192.png';

  const diskCandidates = [
    path.resolve(process.cwd(), 'public', fallbackFilename),
    path.resolve(process.cwd(), 'dist', fallbackFilename),
  ];

  for (const candidate of diskCandidates) {
    try {
      if (fs.existsSync(candidate)) {
        const fileBuf = fs.readFileSync(candidate);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=300');
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        res.end(fileBuf);
        return;
      }
    } catch {
      // Try next candidate
    }
  }

  res.statusCode = 302;
  res.setHeader('Location', `/${fallbackFilename}`);
  res.end();
}
