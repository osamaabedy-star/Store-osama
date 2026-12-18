import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readStoreAppSettingsFromDb } from './app-icon.js';

export const APP_DISPLAY_NAME = 'مكتبة أسامة إبراهيم';
export const APP_SHORT_NAME = 'مكتبة أسامة إبراهيم';
const DEFAULT_APP_DESCRIPTION =
  'مذكرات وملخصات تعليمية شاملة PDF لجميع المراحل الدراسية وملفات نافس مع معاينة تفاعلية وتحميل مباشر.';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Method Not Allowed');
    return;
  }

  const { appIconUrl } = await readStoreAppSettingsFromDb();
  const hasCustomIcon = appIconUrl.startsWith('data:image/');
  const iconVersion = hasCustomIcon
    ? crypto.createHash('sha1').update(appIconUrl).digest('hex').slice(0, 8)
    : '';

  const icons = hasCustomIcon
    ? [
        {
          src: `/api/app-icon?size=192&v=${iconVersion}`,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `/api/app-icon?size=512&v=${iconVersion}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `/api/app-icon?size=512&maskable=1&v=${iconVersion}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ]
    : [
        {
          src: '/pwa-192x192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/pwa-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/pwa-maskable-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ];

  const manifest = {
    id: '/',
    name: APP_DISPLAY_NAME,
    short_name: APP_SHORT_NAME,
    description: DEFAULT_APP_DESCRIPTION,
    theme_color: '#0F5C4D',
    background_color: '#FAF9F6',
    display: 'standalone',
    dir: 'rtl',
    lang: 'ar',
    start_url: '/',
    scope: '/',
    icons,
  };

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(JSON.stringify(manifest));
}
