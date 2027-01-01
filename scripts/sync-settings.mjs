// Keeps public/catalog/settings.json in step with the live storeSettings/main
// document, so a lock the owner flips in the dashboard reaches the static
// snapshot without anyone running the full catalog export by hand.
//
// The storefront paints its first frame from this file, then the live settings
// listener corrects it. A stale file only shows when Firestore itself is
// unreachable, which is exactly when the snapshot has to be right.
//
// Runs on a schedule from .github/workflows/sync-settings.yml.
// Reads one public document through the Firestore REST API, so it needs no
// credentials and costs a single read per run.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SETTINGS_FIELDS } from './catalog-fields.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(readFileSync(join(root, 'firebase-applet-config.json'), 'utf8'));
const target = join(root, 'public', 'catalog', 'settings.json');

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

// Covers and the app icon live in Firestore as base64 data URLs; shipping them
// here would make every visit download megabytes. The app falls back to
// /api/app-icon, which is CDN-cached.
const dropDataUrl = (value) =>
  typeof value === 'string' && value.startsWith('data:') ? undefined : value;

const url =
  `https://firestore.googleapis.com/v1/projects/${config.projectId}` +
  `/databases/${config.firestoreDatabaseId}/documents/storeSettings/main?key=${config.apiKey}`;

const res = await fetch(url);
if (!res.ok) {
  // A project over its free daily reads answers 429. Leave the published
  // snapshot untouched and let the next run try again.
  console.log(`settings sync skipped: HTTP ${res.status}`);
  process.exit(0);
}

const doc = await res.json();
if (!doc.fields) {
  console.log('settings sync skipped: storeSettings/main has no fields');
  process.exit(0);
}

const raw = decodeFields(doc.fields);
const settings = {};
for (const field of SETTINGS_FIELDS) {
  if (raw[field] !== undefined && raw[field] !== null) settings[field] = raw[field];
}
if (settings.appIconUrl !== undefined && dropDataUrl(settings.appIconUrl) === undefined) {
  delete settings.appIconUrl;
}

const next = JSON.stringify(settings, null, 1) + '\n';
// The snapshot may be missing (a deleted file, a fresh clone, a failed upload).
// Treat that as "nothing published yet" so the run recreates it instead of crashing.
let previous = '';
try {
  previous = readFileSync(target, 'utf8');
} catch {
  previous = '';
}
if (previous === next) {
  console.log('settings snapshot already current');
  process.exit(0);
}

writeFileSync(target, next, 'utf8');
console.log('settings snapshot updated');
