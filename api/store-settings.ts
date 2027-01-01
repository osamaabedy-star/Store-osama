import type { IncomingMessage, ServerResponse } from 'node:http';
import { fsRestGetDoc } from './_shared.js';

/**
 * The live storeSettings/main document as the storefront needs it on first paint.
 *
 * The storefront draws its first frame before the Firestore listener answers, so it
 * used to read public/catalog/settings.json, which only changes when someone runs the
 * catalog export. This endpoint closes that gap: the owner flips a lock in the
 * dashboard and every visitor sees it within the cache window below, with one
 * Firestore read per window instead of one per visitor.
 */

// Same list the catalog export publishes (scripts/catalog-fields.mjs).
const SETTINGS_FIELDS = [
  'storeName', 'tagline', 'tiktokHandle', 'whatsappNumber',
  'currency', 'transferTitle', 'transferInstructions', 'transferAccountNumber',
  'transferAccountName', 'closedStages', 'closedGrades', 'closedStageMessage',
  'isStoreClosed', 'closedStoreMessage', 'closedSemesters', 'closedSubjects',
  'bundlePromoMode', 'tier2Percent', 'tier3Percent', 'tier4Percent',
  'flatBundlePercent', 'fullGradeBundlePercent', 'promoBannerEnabled', 'promoBannerText',
  'promoBannerStyle', 'hiddenAutoBundleGrades', 'appIconUrl', 'isQuizClosed',
  'closedQuizMessage', 'isSpeedReadingClosed', 'closedSpeedReadingMessage',
];

export default async function handler(_req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const rest = await fsRestGetDoc('storeSettings', 'main');
  if (!rest.ok || !rest.doc) {
    // The storefront keeps its published snapshot when this endpoint cannot answer.
    res.statusCode = 503;
    res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=60');
    res.end(JSON.stringify({ ok: false }));
    return;
  }

  const data = (rest.doc.data || {}) as Record<string, unknown>;
  const settings: Record<string, unknown> = {};
  for (const field of SETTINGS_FIELDS) {
    const value = data[field];
    if (value !== undefined && value !== null) settings[field] = value;
  }
  // Covers and the app icon are stored as base64 data URLs; the static file and this
  // response stay small, and the app falls back to /api/app-icon.
  if (typeof settings.appIconUrl === 'string' && settings.appIconUrl.startsWith('data:')) {
    delete settings.appIconUrl;
  }

  res.statusCode = 200;
  res.setHeader('Cache-Control', 'public, s-maxage=45, stale-while-revalidate=120');
  res.end(JSON.stringify({ ok: true, settings }));
}
