import type { IncomingMessage, ServerResponse } from 'node:http';
import { getAdminDb, isFirebaseAdminConfigured } from './_firebaseAdmin.js';
import { loadFirebaseClientConfig, type FsValue } from './_shared.js';

const CANONICAL_ORIGIN = 'https://store-osama-ibrahem.vercel.app';
const STAGE_IDS = ['primary', 'prep', 'secondary', 'staff'] as const;

interface SitemapNoteEntry {
  id: string;
  updatedAtIso?: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeIsoDate(raw: unknown): string | undefined {
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) {
      return new Date(ms).toISOString().split('T')[0];
    }
  }
  if (
    raw &&
    typeof raw === 'object' &&
    typeof (raw as { toMillis?: unknown }).toMillis === 'function'
  ) {
    const ms = (raw as { toMillis: () => number }).toMillis();
    if (Number.isFinite(ms) && ms > 0) {
      return new Date(ms).toISOString().split('T')[0];
    }
  }
  return undefined;
}

function readFsStringArray(val: FsValue | undefined): string[] {
  const values = val?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values
    .map((item) => (typeof item?.stringValue === 'string' ? item.stringValue : ''))
    .filter(Boolean);
}

async function fetchPublishedNoteEntries(): Promise<{
  notes: SitemapNoteEntry[];
  closedStages: Set<string>;
}> {
  const closedStages = new Set<string>();

  if (isFirebaseAdminConfigured()) {
    try {
      const db = await getAdminDb();
      const [settingsSnap, notesSnap] = await Promise.all([
        db.collection('storeSettings').doc('main').get(),
        db.collection('notes').where('isPublished', '==', true).limit(500).get(),
      ]);

      if (settingsSnap.exists) {
        const sData = settingsSnap.data() as { closedStages?: unknown };
        if (Array.isArray(sData?.closedStages)) {
          for (const st of sData.closedStages) {
            if (typeof st === 'string') closedStages.add(st);
          }
        }
      }

      const notes: SitemapNoteEntry[] = notesSnap.docs.map((docSnap) => {
        const data = docSnap.data() as { updatedAt?: unknown; createdAt?: unknown };
        return {
          id: docSnap.id,
          updatedAtIso: normalizeIsoDate(data.updatedAt) || normalizeIsoDate(data.createdAt),
        };
      });
      return { notes, closedStages };
    } catch {
      // Fall through to REST query
    }
  }

  const cfg = loadFirebaseClientConfig();
  if (!cfg.projectId || !cfg.apiKey) {
    return { notes: [], closedStages };
  }

  const base =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}` +
    `/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const [settingsRes, queryRes] = await Promise.all([
      fetch(`${base}/documents/storeSettings/main?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'GET',
        signal: controller.signal,
      }).catch(() => null),
      fetch(`${base}/documents:runQuery?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'notes' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'isPublished' },
                op: 'EQUAL',
                value: { booleanValue: true },
              },
            },
            limit: 500,
          },
        }),
      }),
    ]);

    if (settingsRes && settingsRes.ok) {
      const settingsJson = (await settingsRes.json()) as {
        fields?: Record<string, FsValue>;
      };
      for (const st of readFsStringArray(settingsJson?.fields?.closedStages)) {
        closedStages.add(st);
      }
    }

    if (!queryRes.ok) {
      return { notes: [], closedStages };
    }

    const rows = (await queryRes.json()) as Array<{
      document?: {
        name?: string;
        updateTime?: string;
        fields?: Record<string, FsValue>;
      };
    }>;

    const notes: SitemapNoteEntry[] = [];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        const doc = row?.document;
        if (!doc?.name) continue;
        const id = doc.name.split('/').pop() || '';
        if (!id) continue;
        const updatedAtIso =
          normalizeIsoDate(doc.fields?.updatedAt?.timestampValue) ||
          normalizeIsoDate(doc.updateTime);
        notes.push({ id, updatedAtIso });
      }
    }

    return { notes, closedStages };
  } catch {
    return { notes: [], closedStages };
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

  const { notes, closedStages } = await fetchPublishedNoteEntries();
  const todayIso = new Date().toISOString().split('T')[0];

  const urls: Array<{
    loc: string;
    changefreq: string;
    priority: string;
    lastmod?: string;
  }> = [
    {
      loc: `${CANONICAL_ORIGIN}/`,
      changefreq: 'daily',
      priority: '1.0',
      lastmod: todayIso,
    },
    {
      loc: `${CANONICAL_ORIGIN}/?nafis=1`,
      changefreq: 'weekly',
      priority: '0.9',
      lastmod: todayIso,
    },
  ];

  for (const stageId of STAGE_IDS) {
    if (!closedStages.has(stageId)) {
      urls.push({
        loc: `${CANONICAL_ORIGIN}/?stage=${encodeURIComponent(stageId)}`,
        changefreq: 'weekly',
        priority: '0.8',
      });
    }
  }

  for (const note of notes) {
    urls.push({
      loc: `${CANONICAL_ORIGIN}/?note=${encodeURIComponent(note.id)}`,
      changefreq: 'weekly',
      priority: '0.8',
      ...(note.updatedAtIso ? { lastmod: note.updatedAtIso } : {}),
    });
  }

  const xmlBody = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((entry) => {
      const lines = [
        '  <url>',
        `    <loc>${escapeXml(entry.loc)}</loc>`,
        ...(entry.lastmod ? [`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`] : []),
        `    <changefreq>${entry.changefreq}</changefreq>`,
        `    <priority>${entry.priority}</priority>`,
        '  </url>',
      ];
      return lines.join('\n');
    }),
    '</urlset>',
    '',
  ].join('\n');

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(xmlBody);
}
