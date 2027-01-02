/**
 * Short, shareable links that stay on the store's own domain.
 *
 * A long identifier (`note_1797150960771`, `lughati-grade3-term1-reading-v1`) is
 * turned into a stable eight-character code, so a shared link reads
 * `…/?n=k3j9x2ab` instead of carrying the whole identifier. The code is a pure
 * function of the identifier: nothing is stored, so a link keeps working as long
 * as the note or lesson is still in the catalog, and the old long links
 * (`?note=…`, `?quiz=…`) keep working exactly as before.
 */

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const CODE_LENGTH = 8;

/** Stable eight-character code for an identifier. */
export function shortCode(input: string): string {
  const text = String(input || '');
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619) >>> 0;
    b = Math.imul(b ^ (c + i * 31), 2246822519) >>> 0;
  }
  let n = (BigInt(a) << 32n) | BigInt(b);
  let out = '';
  for (let i = 0; i < CODE_LENGTH && n > 0n; i += 1) {
    out = ALPHABET[Number(n % 36n)] + out;
    n /= 36n;
  }
  return out.padStart(CODE_LENGTH, '0');
}

/** True when a query value looks like one of our codes, not a full identifier. */
export function isShortCode(value: string): boolean {
  return /^[0-9a-z]{6,10}$/.test(String(value || '').trim());
}

/** The first item whose identifier maps to this code. */
export function findByCode<T>(items: T[], code: string, getId: (item: T) => string): T | null {
  const wanted = String(code || '').trim();
  if (!wanted || !items || items.length === 0) return null;
  for (const item of items) {
    if (shortCode(getId(item)) === wanted) return item;
  }
  return null;
}

/** `…/?n=<code>` — one study note. */
export function noteShortLink(origin: string, noteId: string): string {
  return `${origin}/?n=${shortCode(noteId)}`;
}

/** `…/?q=<code>` — one quiz lesson. */
export function quizShortLink(origin: string, lessonId: string): string {
  return `${origin}/?q=${shortCode(lessonId)}`;
}

/** `…/?r=<code>` — one speed-reading lesson. */
export function readingShortLink(origin: string, lessonId: string): string {
  return `${origin}/?r=${shortCode(lessonId)}`;
}

/**
 * The quiz share link: grade, subject, semester and practice/exam, plus the open
 * lesson when there is one. `?s=3fl1-rhr7tti2` instead of a 270-character URL.
 */
const SEMESTER_TOKEN: Record<string, string> = { first: '1', second: '2' };
const MODE_TOKEN: Record<string, string> = { practice: 'p', exam: 'e' };

export interface FilterShareParts {
  grade: string;
  subject: string;
  semester: string;
  mode: string;
  lessonId?: string;
}

export function filterShareCode(parts: FilterShareParts): string {
  const g = shortCode(parts.grade).slice(0, 4);
  const s = shortCode(parts.subject).slice(0, 4);
  const t = SEMESTER_TOKEN[parts.semester] || '0';
  const m = MODE_TOKEN[parts.mode] || '0';
  const lesson = parts.lessonId ? `-${shortCode(parts.lessonId)}` : '';
  return `${g}${s}${t}${m}${lesson}`;
}

export interface ParsedFilterShare {
  gradeCode: string;
  subjectCode: string;
  semester: string;
  mode: string;
  lessonCode: string;
}

export function parseFilterShareCode(code: string): ParsedFilterShare | null {
  const match = /^([0-9a-z]{4})([0-9a-z]{4})([0-2])([0pe])(?:-([0-9a-z]{8}))?$/.exec(
    String(code || '').trim()
  );
  if (!match) return null;
  return {
    gradeCode: match[1],
    subjectCode: match[2],
    semester: match[3] === '1' ? 'first' : match[3] === '2' ? 'second' : '',
    mode: match[4] === 'e' ? 'exam' : match[4] === 'p' ? 'practice' : '',
    lessonCode: match[5] || '',
  };
}

/** The label whose four-character code matches, or an empty string. */
export function resolveFilterLabel(labels: string[], code: string): string {
  const wanted = String(code || '').trim();
  if (!wanted) return '';
  for (const label of labels) {
    if (shortCode(label).slice(0, 4) === wanted) return label;
  }
  return '';
}
