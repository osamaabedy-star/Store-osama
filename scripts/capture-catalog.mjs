// Captures the live Firestore catalog into the static files under public/catalog.
//
// Usage: node scripts/capture-catalog.mjs
//
// Everything written here is public (the storefront fetches it without signing in),
// so each document is rebuilt from an explicit whitelist of shopper-facing fields.
// Paid file links, storage tokens, secrets, unpublished or closed content and
// admin-only data never leave Firestore.
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(readFileSync(join(root, 'firebase-applet-config.json'), 'utf8'));
const BASE = `https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/${config.firestoreDatabaseId}`;

function decodeValue(value) {
  if (!value || typeof value !== 'object') return null;
  if ('nullValue' in value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('timestampValue' in value) return value.timestampValue;
  if ('referenceValue' in value) return value.referenceValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in value) return decodeFields(value.mapValue.fields || {});
  if ('geoPointValue' in value) return value.geoPointValue;
  return null;
}

function decodeFields(fields) {
  const out = {};
  for (const [key, value] of Object.entries(fields || {})) out[key] = decodeValue(value);
  return out;
}

async function runQuery(collectionId, field, value) {
  const body = {
    structuredQuery: {
      from: [{ collectionId }],
      where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { booleanValue: value } } },
      limit: 500,
    },
  };
  const res = await fetch(`${BASE}/documents:runQuery?key=${config.apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${collectionId}: HTTP ${res.status} ${text.slice(0, 200)}`);
  return JSON.parse(text)
    .filter((row) => row.document)
    .map((row) => ({ id: row.document.name.split('/').pop(), ...decodeFields(row.document.fields) }));
}

async function getDoc(path) {
  const res = await fetch(`${BASE}/documents/${path}?key=${config.apiKey}`);
  if (!res.ok) return null;
  const doc = await res.json();
  if (!doc.fields) return null;
  return decodeFields(doc.fields);
}

const toMs = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
};

// What a shopper's browser actually needs to render a card and open the preview.
const NOTE_FIELDS = [
  'title', 'grade', 'subject', 'semester', 'description', 'price', 'originalPrice',
  'pageCount', 'previewCount', 'coverUrl', 'isNafis', 'isFeatured', 'hasDriveSource',
  'isSample', 'samplePages',
];
const BUNDLE_FIELDS = [
  'title', 'subtitle', 'noteIds', 'discountMode', 'discountPercent', 'customPrice',
  'isFeatured',
];
const SETTINGS_FIELDS = [
  'storeName', 'tagline', 'tiktokHandle', 'whatsappNumber', 'currency',
  'transferTitle', 'transferInstructions', 'transferAccountNumber', 'transferAccountName',
  'closedStages', 'closedGrades', 'closedStageMessage', 'isStoreClosed', 'closedStoreMessage',
  'closedSemesters', 'closedSubjects', 'bundlePromoMode', 'tier2Percent', 'tier3Percent',
  'tier4Percent', 'flatBundlePercent', 'fullGradeBundlePercent', 'promoBannerEnabled',
  'promoBannerText', 'promoBannerStyle', 'hiddenAutoBundleGrades', 'appIconUrl',
  'isQuizClosed', 'closedQuizMessage', 'isSpeedReadingClosed', 'closedSpeedReadingMessage',
];

const audit = { dropped: new Set(), flags: [] };

function pick(source, fields, label) {
  const out = {};
  for (const field of fields) {
    if (source[field] !== undefined && source[field] !== null) out[field] = source[field];
  }
  for (const key of Object.keys(source)) {
    if (!(key in out) && key !== 'id') audit.dropped.add(`${label}.${key}`);
  }
  return out;
}

function flagLinks(note) {
  const values = [
    note.coverUrl,
    ...(Array.isArray(note.samplePages) ? note.samplePages : []),
    note.freeDownloadUrl,
  ].filter((value) => typeof value === 'string' && value);
  for (const value of values) {
    if (/drive\.google\.com|docs\.google\.com|noteSecrets|firebasestorage|token=/i.test(value)) {
      audit.flags.push(`${note.id}: ${value.slice(0, 90)}`);
    }
  }
}

// Covers and the app icon are stored in Firestore as base64 data URLs. Shipping them
// in the static file would make every visit download ~2 MB, so the export drops them
// and the app falls back to /api/preview-image and /api/app-icon, which are CDN-cached.
const dropDataUrl = (value) =>
  typeof value === 'string' && value.startsWith('data:') ? undefined : value;

const notes = (await runQuery('notes', 'isPublished', true)).map((raw) => {
  const note = { id: raw.id, ...pick(raw, NOTE_FIELDS, 'note') };
  // A free download link belongs on a free note only; on a paid note it is the paid file.
  if (raw.price === 0 && typeof raw.freeDownloadUrl === 'string' && raw.freeDownloadUrl) {
    note.freeDownloadUrl = raw.freeDownloadUrl;
    flagLinks({ ...note, freeDownloadUrl: raw.freeDownloadUrl });
  }
  if (note.coverUrl === undefined || dropDataUrl(note.coverUrl) === undefined) delete note.coverUrl;
  const updatedAtMs = toMs(raw.updatedAt);
  const createdAtMs = toMs(raw.createdAt);
  if (updatedAtMs) note.updatedAtMs = updatedAtMs;
  if (createdAtMs) note.createdAtMs = createdAtMs;
  flagLinks(note);
  return note;
});

// Corrections to shopper-facing fields that the static catalog carries but Firestore
// still has wrong or empty (a note filed under the wrong subject, a missing description).
// They live in scripts/catalog-overrides.json and are reapplied on every capture, so a
// later export cannot silently undo them.
const overridesPath = join(root, 'scripts', 'catalog-overrides.json');
let overrides = { notes: {} };
try {
  overrides = JSON.parse(readFileSync(overridesPath, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
for (const note of notes) {
  const patch = overrides.notes?.[note.id];
  if (!patch) continue;
  for (const [field, value] of Object.entries(patch)) {
    if (NOTE_FIELDS.includes(field)) note[field] = value;
  }
}

const bundles = (await runQuery('bundles', 'isActive', true)).map((raw) => ({
  id: raw.id,
  ...pick(raw, BUNDLE_FIELDS, 'bundle'),
  isActive: true,
}));

const settingsRaw = (await getDoc('storeSettings/main')) || {};
const settings = pick(settingsRaw, SETTINGS_FIELDS, 'settings');
if (settings.appIconUrl !== undefined && dropDataUrl(settings.appIconUrl) === undefined) {
  delete settings.appIconUrl;
}

// Quiz and speed-reading content is intentionally not exported: the quiz section
// reads its banks from public/quiz, and speed reading is closed to students. Their
// collections stay admin-only in Firestore.
const quizLessons = [];
const speedReadingLessons = [];

const outDir = join(root, 'public', 'catalog');
mkdirSync(outDir, { recursive: true });

const write = (name, data) => {
  writeFileSync(join(outDir, name), JSON.stringify(data, null, 1) + '\n', 'utf8');
  const size = JSON.stringify(data).length;
  console.log(`${name}: ${Array.isArray(data) ? data.length + ' items' : Object.keys(data).length + ' fields'} (${(size / 1024).toFixed(1)} KB)`);
};

write('notes.json', notes);
write('bundles.json', bundles);
write('quizLessons.json', quizLessons);
write('speedReadingLessons.json', speedReadingLessons);
write('settings.json', settings);

console.log(`dropped fields: ${[...audit.dropped].sort().join(', ') || 'none'}`);
if (audit.flags.length > 0) {
  console.log('CHECK THESE LINKS BEFORE PUBLISHING:');
  for (const flag of audit.flags) console.log(`  - ${flag}`);
} else {
  console.log('link audit: no drive, storage-token or secret links in exported notes');
}
console.log(`captured at ${new Date().toISOString()}`);
