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
    return buf.length > 0 && buf.length <= 250000 ? buf : null;
  } catch {
    return null;
  }
}

async function detectCornerBackground(rawBuffer: Buffer): Promise<{ r: number; g: number; b: number; alpha: number }> {
  try {
    const { data, info } = await sharp(rawBuffer)
      .ensureAlpha()
      .resize(16, 16, { fit: 'cover' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const coords: Array<[number, number]> = [
      [0, 0],
      [info.width - 1, 0],
      [0, info.height - 1],
      [info.width - 1, info.height - 1],
    ];

    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    for (const [x, y] of coords) {
      const idx = (y * info.width + x) * info.channels;
      if (data[idx + 3] >= 128) {
        r += data[idx];
        g += data[idx + 1];
        b += data[idx + 2];
        count += 1;
      }
    }

    if (count > 0) {
      return {
        r: Math.round(r / count),
        g: Math.round(g / count),
        b: Math.round(b / count),
        alpha: 1,
      };
    }
  } catch {
    // Fall back to app background color
  }
  return { r: 250, g: 249, b: 246, alpha: 1 };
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
        const background = await detectCornerBackground(rawBuffer);
        const innerSize = Math.round(size * 0.8);
        const innerPng = await sharp(rawBuffer)
          .resize(innerSize, innerSize, { fit: 'contain', background })
          .png()
          .toBuffer();
        outBuffer = await sharp({
          create: {
            width: size,
            height: size,
            channels: 4,
            background,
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
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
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
