/**
 * Artwork for the «شهادات تقدير» section.
 *
 * Every design is drawn on a 1600×1131 canvas (A4 landscape), so the same code
 * paints the on-screen preview and the downloaded PNG. Nothing here reads the
 * store's own data: the certificate only carries what the visitor types.
 */

export interface CertLine {
  text: string;
  bold?: boolean;
}

export type CertPart = 'title' | 'name' | 'body' | 'signature';

export interface CertTypeFace {
  family: string;
  size: number;
}

export type CertTypography = Record<CertPart, CertTypeFace>;

export const CERT_FONT_OPTIONS: Array<{ id: string; label: string; stack: string; extra?: boolean }> = [
  { id: 'aref', label: 'رقعة', stack: '"Aref Ruqaa", Cairo, serif' },
  { id: 'amiri', label: 'أميري', stack: 'Amiri, Cairo, serif' },
  { id: 'scheherazade', label: 'شهرزاد', stack: '"Scheherazade New", Amiri, serif', extra: true },
  { id: 'naskh', label: 'نسخ', stack: '"Noto Naskh Arabic", Amiri, serif', extra: true },
  { id: 'cairo', label: 'القاهرة', stack: 'Cairo, sans-serif' },
  { id: 'tajawal', label: 'تجوال', stack: 'Tajawal, Cairo, sans-serif', extra: true },
  { id: 'almarai', label: 'المراعي', stack: 'Almarai, Cairo, sans-serif', extra: true },
  { id: 'messiri', label: 'المسيري', stack: '"El Messiri", Cairo, sans-serif', extra: true },
  { id: 'reem', label: 'ريم كوفي', stack: '"Reem Kufi", Cairo, sans-serif' },
  { id: 'plex', label: 'IBM Plex', stack: '"IBM Plex Sans Arabic", Cairo, sans-serif' },
  { id: 'lalezar', label: 'لالزار', stack: 'Lalezar, "Aref Ruqaa", serif', extra: true },
];

export const DEFAULT_TYPOGRAPHY: CertTypography = {
  title: { family: '"Aref Ruqaa", Cairo, serif', size: 104 },
  name: { family: '"Aref Ruqaa", Cairo, serif', size: 78 },
  body: { family: 'Cairo, sans-serif', size: 30 },
  signature: { family: '"Aref Ruqaa", Cairo, serif', size: 40 },
};

export interface CertData {
  eyebrow: string;
  title: string;
  sub: string;
  lead: string;
  studentName: string;
  lines: CertLine[];
  dateLabel: string;
  dateText: string;
  signatureLabel: string;
  /** Name or body written by the issuer above the signature line. */
  signatureName?: string;
  /** Per-part font family and size, chosen by whoever issues the certificate. */
  typography?: CertTypography;
  /** Colour mood of the design, applied after the design draws itself. */
  theme?: CertTheme;
  /** Picture placed by the issuer (signature or school logo). */
  image?: CertImage;
  /** The student's own photo. */
  photo?: CertImage;
}

/** A picture the issuer adds to the certificate (signature, school logo…). */
export interface CertImage {
  /** Data URL of the picture. */
  src: string;
  /** Left edge, 0–1 of the canvas width. */
  x: number;
  /** Top edge, 0–1 of the canvas height. */
  y: number;
  /** Width, 0–1 of the canvas width. */
  w: number;
  /** Height, 0–1 of the canvas height. */
  h: number;
  /** Round school-photo frame, or the picture as it is. */
  shape?: 'circle' | 'rect';
}

export interface CertTheme {
  id: string;
  label: string;
  /** Hue rotation in degrees, applied to every coloured pixel of the design. */
  hue: number;
  /** Multiplier on saturation (1 keeps the design as drawn). */
  sat: number;
}

export const CERT_THEMES: CertTheme[] = [
  { id: 'original', label: 'كما هو', hue: 0, sat: 1 },
  { id: 'royal', label: 'أزرق ملكي', hue: 45, sat: 1 },
  { id: 'wine', label: 'عنابي', hue: 175, sat: 0.95 },
  { id: 'violet', label: 'بنفسجي', hue: 100, sat: 0.9 },
  { id: 'amber', label: 'عنبري', hue: -115, sat: 1.05 },
  { id: 'slate', label: 'رمادي راقي', hue: 0, sat: 0.12 },
];

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rr) h = ((gg - bb) / d + (gg < bb ? 6 : 0)) / 6;
  else if (max === gg) h = ((bb - rr) / d + 2) / 6;
  else h = ((rr - gg) / d + 4) / 6;
  return [h * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const conv = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    Math.round(conv(hue + 1 / 3) * 255),
    Math.round(conv(hue) * 255),
    Math.round(conv(hue - 1 / 3) * 255),
  ];
}

/**
 * Recolours a finished certificate without touching any of the ten designs: every
 * pixel with real colour gets its hue rotated and its saturation scaled, while paper,
 * ink and greys stay exactly as drawn.
 */
export function applyCertificateTheme(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: CertTheme
) {
  if (!theme || (theme.hue === 0 && theme.sat === 1)) return;
  if (typeof ctx.getImageData !== 'function') return;
  let image: ImageData;
  try {
    image = ctx.getImageData(0, 0, width, height);
  } catch {
    return;
  }
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    if (data[i + 3] === 0) continue;
    const [h, sat, l] = rgbToHsl(r, g, b);
    // Only the design's cool brand colour moves; gold ornaments, paper and ink stay put.
    if (sat < 0.22 || l < 0.04 || l > 0.9) continue;
    if (h < 90 || h > 250) continue;
    const nextSat = Math.min(1, sat * theme.sat);
    const [nr, ng, nb] = hslToRgb(h + theme.hue, nextSat, l);
    data[i] = nr;
    data[i + 1] = ng;
    data[i + 2] = nb;
  }
  ctx.putImageData(image, 0, 0);
}

export interface CertDesign {
  id: string;
  label: string;
  draw: (ctx: CanvasRenderingContext2D, W: number, H: number, d: CertData) => void;
}

export const CERT_W = 1600;
export const CERT_H = 1131;

type Ctx = CanvasRenderingContext2D;

/* ------------------------------------------------------------------ fonts */

/**
 * Extra certificate fonts load only when the studio opens, so the store's first
 * paint stays light. Base faces (Aref Ruqaa / Cairo) ship with the app.
 */
const EXTRA_FONTS_HREF =
  'https://fonts.googleapis.com/css2?' +
  [
    'family=Scheherazade+New:wght@400;700',
    'family=Noto+Naskh+Arabic:wght@400;700',
    'family=Tajawal:wght@400;500;700',
    'family=Almarai:wght@400;700',
    'family=El+Messiri:wght@400;600;700',
    'family=Lalezar',
  ].join('&') +
  '&display=swap';

let extrasRequested = false;
let extrasPromise: Promise<void> | null = null;

function loadExtraFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (!extrasPromise) {
    extrasPromise = (async () => {
      if (!extrasRequested && !document.getElementById('cert-extra-fonts')) {
        extrasRequested = true;
        const link = document.createElement('link');
        link.id = 'cert-extra-fonts';
        link.rel = 'stylesheet';
        link.href = EXTRA_FONTS_HREF;
        document.head.appendChild(link);
      }
      const faces = [
        '400 60px "Scheherazade New"',
        '700 60px "Scheherazade New"',
        '400 60px "Noto Naskh Arabic"',
        '700 60px "Noto Naskh Arabic"',
        '400 24px Tajawal',
        '700 24px Tajawal',
        '400 24px Almarai',
        '700 24px Almarai',
        '600 24px "El Messiri"',
        '400 60px Lalezar',
      ];
      try {
        await Promise.all(faces.map((f) => document.fonts.load(f, 'شهادة تقدير ١٢٣')));
      } catch {
        /* a face that fails to load falls back to Cairo */
      }
    })();
  }
  return extrasPromise;
}

let baseFontsPromise: Promise<void> | null = null;

export async function ensureCertFonts(includeExtras = false): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  if (includeExtras) await loadExtraFonts();
  if (!baseFontsPromise) {
    const jobs = [
      '700 100px "Aref Ruqaa"',
      '400 60px "Aref Ruqaa"',
      '600 24px Cairo',
      '700 24px Cairo',
      '800 24px Cairo',
    ];
    baseFontsPromise = (async () => {
      try {
        await Promise.all(jobs.map((f) => document.fonts.load(f, 'شهادة تقدير ١٢٣')));
        await document.fonts.ready;
      } catch {
        /* the browser falls back to Cairo, the design still renders */
      }
    })();
  }
  await baseFontsPromise;
}

/* ----------------------------------------------------------------- images */

const certImageCache = new Map<string, HTMLImageElement>();

/**
 * Loads a picture once and keeps it for the preview and the download.
 * Returns its pixel size, or null when the file cannot be decoded.
 */
export async function preloadCertImage(
  src: string
): Promise<{ width: number; height: number } | null> {
  if (typeof Image === 'undefined') return null;
  const cached = certImageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return { width: cached.naturalWidth, height: cached.naturalHeight };
  }
  const img = new Image();
  const loaded = new Promise<{ width: number; height: number } | null>((resolve) => {
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve(null);
  });
  img.src = src;
  const size = await loaded;
  if (!size) return null;
  certImageCache.set(src, img);
  return size;
}

/* --------------------------------------------------------------- painting */

function bgLinear(
  ctx: Ctx,
  W: number,
  H: number,
  stops: Array<[number, string]>,
  dir: 'v' | 'h' | 'd' = 'v'
) {
  const g =
    dir === 'h'
      ? ctx.createLinearGradient(0, 0, W, 0)
      : dir === 'd'
        ? ctx.createLinearGradient(0, 0, W, H)
        : ctx.createLinearGradient(0, 0, 0, H);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function bgRadial(
  ctx: Ctx,
  W: number,
  H: number,
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  stops: Array<[number, string]>
) {
  const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, r1);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function frame(ctx: Ctx, W: number, H: number, inset: number, color: string, lw: number) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.strokeRect(inset + lw / 2, inset + lw / 2, W - inset * 2 - lw, H - inset * 2 - lw);
  ctx.restore();
}

/** Gold L-shaped filigree in a corner; sx/sy flip it. */
function ornament(ctx: Ctx, x: number, y: number, sx: number, sy: number, color: string, size = 96) {
  const k = size / 96;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx * k, sy * k);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(6, 6);
  ctx.lineTo(58, 6);
  ctx.moveTo(6, 6);
  ctx.lineTo(6, 58);
  ctx.moveTo(16, 16);
  ctx.lineTo(46, 16);
  ctx.moveTo(16, 16);
  ctx.lineTo(16, 46);
  ctx.moveTo(24, 24);
  ctx.bezierCurveTo(42, 28, 48, 36, 50, 54);
  ctx.moveTo(24, 24);
  ctx.bezierCurveTo(28, 42, 36, 48, 54, 50);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(58, 58, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function ornaments4(ctx: Ctx, W: number, H: number, color: string, inset = 36, size = 96) {
  ornament(ctx, inset, inset, 1, 1, color, size);
  ornament(ctx, W - inset, inset, -1, 1, color, size);
  ornament(ctx, inset, H - inset, 1, -1, color, size);
  ornament(ctx, W - inset, H - inset, -1, -1, color, size);
}

function divider(ctx: Ctx, cx: number, y: number, color: string, half = 150) {
  ctx.save();
  const g1 = ctx.createLinearGradient(cx - half, y, cx, y);
  g1.addColorStop(0, 'rgba(0,0,0,0)');
  g1.addColorStop(1, color);
  ctx.strokeStyle = g1;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx - half, y);
  ctx.lineTo(cx - 26, y);
  ctx.stroke();
  const g2 = ctx.createLinearGradient(cx + half, y, cx, y);
  g2.addColorStop(0, 'rgba(0,0,0,0)');
  g2.addColorStop(1, color);
  ctx.strokeStyle = g2;
  ctx.beginPath();
  ctx.moveTo(cx + half, y);
  ctx.lineTo(cx + 26, y);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx - 16, y);
  ctx.lineTo(cx - 10, y - 6);
  ctx.lineTo(cx - 4, y);
  ctx.lineTo(cx - 10, y + 6);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx + 16, y);
  ctx.lineTo(cx + 10, y - 6);
  ctx.lineTo(cx + 4, y);
  ctx.lineTo(cx + 10, y + 6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, y, 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Gold star inside a dashed ring — the seals used by several designs. */
function starSeal(ctx: Ctx, cx: number, cy: number, r: number, ring: string, fill: string, dashRing = true) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = ring;
  ctx.lineWidth = Math.max(2, r * 0.035);
  ctx.stroke();
  if (dashRing) {
    ctx.beginPath();
    ctx.setLineDash([r * 0.09, r * 0.13]);
    ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1.2, r * 0.022);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const s = r * 0.56;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? s : s * 0.44;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

/** Gold medal with two ribbon tails, like the sample certificates. */
function medal(ctx: Ctx, cx: number, cy: number, r: number, ribA: string, ribB: string) {
  ctx.save();
  const tail = r * 1.05;
  ctx.fillStyle = ribA;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.34, cy + r * 0.62);
  ctx.lineTo(cx - r * 0.62, cy + r + tail);
  ctx.lineTo(cx - r * 0.12, cy + r + tail * 0.72);
  ctx.lineTo(cx + r * 0.02, cy + r * 0.66);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = ribB;
  ctx.beginPath();
  ctx.moveTo(cx + r * 0.34, cy + r * 0.62);
  ctx.lineTo(cx + r * 0.62, cy + r + tail);
  ctx.lineTo(cx + r * 0.12, cy + r + tail * 0.72);
  ctx.lineTo(cx - r * 0.02, cy + r * 0.66);
  ctx.closePath();
  ctx.fill();

  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 1.05);
  g.addColorStop(0, '#F8EBBE');
  g.addColorStop(0.45, '#DCB84E');
  g.addColorStop(1, '#A67F1E');
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#8B6B16';
  ctx.lineWidth = Math.max(1.5, r * 0.028);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,.6)';
  ctx.lineWidth = Math.max(1.2, r * 0.024);
  ctx.stroke();
  ctx.beginPath();
  ctx.setLineDash([r * 0.05, r * 0.08]);
  ctx.arc(cx, cy, r * 0.7, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(139,107,22,.55)';
  ctx.stroke();
  ctx.setLineDash([]);
  const s = r * 0.42;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? s : s * 0.44;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#7A5B12';
  ctx.fill();
  ctx.restore();
}

/** Ribbon banner with a notched tail on both sides — carries «شهادة». */
function ribbonBanner(ctx: Ctx, W: number, top: number, text: string, c1: string, c2: string, c3: string) {
  const w = 560;
  const h = 84;
  const x = (W - w) / 2;
  ctx.save();
  ctx.fillStyle = c3;
  ctx.beginPath();
  ctx.moveTo(x - 96, top + 22);
  ctx.lineTo(x - 24, top + 22);
  ctx.lineTo(x - 24, top + 22 + h);
  ctx.lineTo(x - 96, top + 22 + h);
  ctx.lineTo(x - 60, top + 22 + h / 2);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x + w + 96, top + 22);
  ctx.lineTo(x + w + 24, top + 22);
  ctx.lineTo(x + w + 24, top + 22 + h);
  ctx.lineTo(x + w + 96, top + 22 + h);
  ctx.lineTo(x + w + 60, top + 22 + h / 2);
  ctx.closePath();
  ctx.fill();

  const g = ctx.createLinearGradient(0, top, 0, top + h);
  g.addColorStop(0, c1);
  g.addColorStop(0.45, c2);
  g.addColorStop(1, c3);
  ctx.fillStyle = g;
  ctx.fillRect(x, top, w, h);
  ctx.strokeStyle = 'rgba(139,107,22,.85)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, top, w, h);
  ctx.fillStyle = '#3a2a05';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 34;
  ctx.font = `700 ${size}px Cairo, sans-serif`;
  while (ctx.measureText(text).width > w - 70 && size > 16) {
    size -= 2;
    ctx.font = `700 ${size}px Cairo, sans-serif`;
  }
  ctx.fillText(text, W / 2, top + h / 2 + 1);
  ctx.restore();
}

/** Teal wave header with a gold double line riding its edge. Returns the edge y. */
function waveHeader(ctx: Ctx, W: number, tealA: string, tealB: string, tealC: string, gold: string) {
  const h = 430;
  ctx.save();
  const g = ctx.createLinearGradient(0, 0, W, h);
  g.addColorStop(0, tealA);
  g.addColorStop(0.55, tealB);
  g.addColorStop(1, tealC);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, 250);
  ctx.bezierCurveTo(W * 0.89, 318, W * 0.78, 300, W * 0.65, 258);
  ctx.bezierCurveTo(W * 0.52, 216, W * 0.4, 214, W * 0.28, 258);
  ctx.bezierCurveTo(W * 0.17, 293, W * 0.08, 306, 0, 286);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();

  const shade = ctx.createLinearGradient(0, 0, W, 0);
  shade.addColorStop(0, tealC);
  shade.addColorStop(1, tealA);
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, 168);
  ctx.bezierCurveTo(W * 0.87, 226, W * 0.75, 208, W * 0.62, 176);
  ctx.bezierCurveTo(W * 0.5, 144, W * 0.37, 148, W * 0.25, 186);
  ctx.bezierCurveTo(W * 0.15, 214, W * 0.07, 220, 0, 206);
  ctx.closePath();
  ctx.fillStyle = shade;
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.beginPath();
  ctx.moveTo(0, 294);
  ctx.bezierCurveTo(W * 0.08, 314, W * 0.17, 301, W * 0.28, 266);
  ctx.bezierCurveTo(W * 0.4, 222, W * 0.52, 224, W * 0.65, 266);
  ctx.bezierCurveTo(W * 0.78, 308, W * 0.89, 326, W, 258);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.save();
  ctx.translate(0, 14);
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.75;
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  return 300;
}

/** Dark band with a diamond lattice — the emerald design's top and bottom strips. */
function diamondBand(ctx: Ctx, W: number, y: number, h: number, bg: string, gold: string) {
  ctx.save();
  ctx.fillStyle = bg;
  ctx.fillRect(0, y, W, h);
  ctx.strokeStyle = gold;
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = 2;
  const step = 78;
  const cy = y + h / 2;
  for (let x = 20; x < W + step; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, cy - 22);
    ctx.lineTo(x + 22, cy);
    ctx.lineTo(x, cy + 22);
    ctx.lineTo(x - 22, cy);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = gold;
  ctx.fillRect(0, y + h - 8, W, 8);
  ctx.restore();
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Ribbon folded over the top-left corner, carrying «شهادة». */

/* ------------------------------------------------------------- text block */

interface TextSpec {
  top: number;
  titleSize: number;
  eyebrowColor: string;
  titleColor: string;
  subColor: string;
  accent: string;
  leadColor: string;
  nameColor: string;
  bodyColor: string;
  boldColor: string;
  mutedColor: string;
  dateColor: string;
  sigCount: 1 | 2;
  bottomPad: number;
  sidePad: number;
  nameSize?: number;
  showEyebrow?: boolean;
  showTitle?: boolean;
}

function textStack(ctx: Ctx, W: number, H: number, s: TextSpec, d: CertData) {
  const ty = d.typography || DEFAULT_TYPOGRAPHY;
  const titleSize = ty.title.size || s.titleSize;
  const nameSize = ty.name.size || s.nameSize || 62;
  const bodySize = ty.body.size || 24;
  const sigSize = ty.signature.size || 30;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.direction = 'rtl';
  let y = s.top;

  if (s.showTitle !== false) {
    ctx.fillStyle = s.titleColor;
    // A title that names the subject can run long, so it shrinks to fit the frame.
    const titleMaxW = W - s.sidePad * 2 - 120;
    let titleFit = titleSize;
    ctx.font = `700 ${titleFit}px ${ty.title.family}`;
    while (titleFit > 18 && ctx.measureText(d.title).width > titleMaxW) {
      titleFit -= 2;
      ctx.font = `700 ${titleFit}px ${ty.title.family}`;
    }
    ctx.fillText(d.title, W / 2, y);
    // The title now owns the line the small «شهادة» word used to sit on, and the
    // rest of the stack keeps the breathing room it had before.
    y += titleSize * 1.02 + 34;
  }

  if (d.sub) {
    ctx.fillStyle = s.subColor;
    ctx.font = '600 17px "IBM Plex Mono", Cairo, sans-serif';
    // Wide tracking on the Latin line reads as engraved rather than typed.
    const spaced = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
    const canSpace = 'letterSpacing' in spaced;
    if (canSpace) spaced.letterSpacing = '3.5px';
    ctx.fillText(d.sub, W / 2, y + 8);
    if (canSpace) spaced.letterSpacing = '0px';
    y += 46;
  }

  divider(ctx, W / 2, y + 6, s.accent);
  y += 42;

  ctx.fillStyle = s.leadColor;
  ctx.font = '600 25px Cairo, sans-serif';
  ctx.fillText(d.lead, W / 2, y);
  y += 52;

  ctx.fillStyle = s.nameColor;
  ctx.font = `400 ${nameSize}px ${ty.name.family}`;
  const name = d.studentName.trim() || 'اسم الطالب';
  ctx.fillText(name, W / 2, y);
  const underlineW = Math.max(660, Math.min(1020, ctx.measureText(name).width + 220));
  y += nameSize * 1.5;
  // A fine double rule under the name: the heavier top line plus a hairline
  // underneath is what makes it read as a printed certificate, not a form field.
  ctx.strokeStyle = s.accent;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(W / 2 - underlineW / 2, y);
  ctx.lineTo(W / 2 + underlineW / 2, y);
  ctx.stroke();
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(W / 2 - underlineW / 2 + 26, y + 6);
  ctx.lineTo(W / 2 + underlineW / 2 - 26, y + 6);
  ctx.stroke();
  ctx.globalAlpha = 1;
  y += 38;

  const lineMaxW = W - s.sidePad * 2 - 120;
  d.lines.forEach((line) => {
    if (!line.text) return;
    ctx.fillStyle = line.bold ? s.boldColor : s.bodyColor;
    let lineSize = bodySize;
    ctx.font = `${line.bold ? 700 : 400} ${lineSize}px ${ty.body.family}`;
    while (lineSize > 13 && ctx.measureText(line.text).width > lineMaxW) {
      lineSize -= 2;
      ctx.font = `${line.bold ? 700 : 400} ${lineSize}px ${ty.body.family}`;
    }
    ctx.fillText(line.text, W / 2, y);
    y += bodySize * 1.75;
  });

  /* bottom row: signatures on the sides, date in the middle */
  const baseY = H - s.bottomPad;
  const sigW = 320;
  const sigXs = s.sigCount === 2 ? [s.sidePad + sigW / 2, W - s.sidePad - sigW / 2] : [s.sidePad + sigW / 2];
  const signerName = (d.signatureName || '').trim();

  ctx.strokeStyle = s.mutedColor;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.6;
  ctx.fillStyle = s.mutedColor;
  ctx.font = '500 19px Cairo, sans-serif';
  sigXs.forEach((cx, index) => {
    if (signerName && index === 0) {
      ctx.save();
      ctx.fillStyle = s.nameColor;
      ctx.font = `400 ${sigSize}px ${ty.signature.family}`;
      ctx.fillText(signerName.slice(0, 60), cx, baseY - 78 - (sigSize - 30) * 0.9);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.moveTo(cx - sigW / 2, baseY - 34);
    ctx.lineTo(cx + sigW / 2, baseY - 34);
    ctx.stroke();
    ctx.globalAlpha = 0.9;
    ctx.fillText(d.signatureLabel, cx, baseY - 6);
    ctx.globalAlpha = 0.55;
  });
  ctx.globalAlpha = 1;

  ctx.fillStyle = s.mutedColor;
  ctx.font = '500 19px Cairo, sans-serif';
  ctx.fillText(d.dateLabel, W / 2, baseY - 62);
  ctx.fillStyle = s.dateColor;
  ctx.font = '700 22px Cairo, sans-serif';
  ctx.fillText(d.dateText, W / 2, baseY - 30);
  ctx.strokeStyle = s.mutedColor;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.6;
  const dw = Math.max(190, ctx.measureText(d.dateText).width + 60);
  ctx.beginPath();
  ctx.moveTo(W / 2 - dw / 2, baseY - 2);
  ctx.lineTo(W / 2 + dw / 2, baseY - 2);
  ctx.stroke();
  ctx.restore();
}

/** Scalloped rosette with ribbon tails — the red design's badge. */
function rosette(ctx: Ctx, cx: number, cy: number, r: number, c1: string, c2: string, gold: string) {
  ctx.save();
  ctx.fillStyle = c2;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.34, cy + r * 0.66);
  ctx.lineTo(cx - r * 0.58, cy + r * 1.85);
  ctx.lineTo(cx - r * 0.1, cy + r * 1.6);
  ctx.lineTo(cx + r * 0.04, cy + r * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = c1;
  ctx.beginPath();
  ctx.moveTo(cx + r * 0.34, cy + r * 0.66);
  ctx.lineTo(cx + r * 0.58, cy + r * 1.85);
  ctx.lineTo(cx + r * 0.1, cy + r * 1.6);
  ctx.lineTo(cx - r * 0.04, cy + r * 0.7);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  const petals = 28;
  for (let i = 0; i <= petals; i += 1) {
    const a = (i / petals) * Math.PI * 2;
    const rad = i % 2 === 0 ? r : r * 0.94;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
  g.addColorStop(0, c1);
  g.addColorStop(0.55, c2);
  g.addColorStop(1, '#6F1322');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.setLineDash([4, 6]);
  ctx.arc(cx, cy, r * 0.7, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(201,162,39,.85)';
  ctx.stroke();
  ctx.setLineDash([]);
  const s = r * 0.4;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? s : s * 0.44;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = gold;
  ctx.fill();
  ctx.restore();
}

/** Graduation cap inside a gold ring. */
function capSeal(ctx: Ctx, cx: number, cy: number, r: number, green: string, gold: string) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.setLineDash([3, 6]);
  ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(201,162,39,.6)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.setLineDash([]);

  const s = r * 0.62;
  ctx.fillStyle = green;
  ctx.beginPath();
  ctx.moveTo(cx, cy - s * 0.62);
  ctx.lineTo(cx + s, cy - s * 0.2);
  ctx.lineTo(cx, cy + s * 0.22);
  ctx.lineTo(cx - s, cy - s * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.42, cy + s * 0.02);
  ctx.lineTo(cx - s * 0.42, cy + s * 0.42);
  ctx.quadraticCurveTo(cx, cy + s * 0.72, cx + s * 0.42, cy + s * 0.42);
  ctx.lineTo(cx + s * 0.42, cy + s * 0.02);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.86, cy - s * 0.26);
  ctx.bezierCurveTo(cx + s * 1.02, cy - s * 0.02, cx + s * 1.02, cy + s * 0.24, cx + s * 0.92, cy + s * 0.46);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + s * 0.92, cy + s * 0.52, 5, 0, Math.PI * 2);
  ctx.fillStyle = gold;
  ctx.fill();
  ctx.restore();
}

/** Small graduate figure for the graduation design. */
function graduate(ctx: Ctx, cx: number, baseY: number, s: number, green: string, greenDark: string, gold: string) {
  ctx.save();
  ctx.fillStyle = 'rgba(15,92,77,.12)';
  ctx.beginPath();
  ctx.ellipse(cx, baseY + 6, s * 0.62, s * 0.07, 0, 0, Math.PI * 2);
  ctx.fill();

  // gown
  ctx.fillStyle = green;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.42, baseY);
  ctx.lineTo(cx - s * 0.3, baseY - s * 0.95);
  ctx.quadraticCurveTo(cx, baseY - s * 1.12, cx + s * 0.3, baseY - s * 0.95);
  ctx.lineTo(cx + s * 0.42, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = greenDark;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.12, baseY - s * 1.0);
  ctx.lineTo(cx + s * 0.12, baseY - s * 1.0);
  ctx.lineTo(cx + s * 0.06, baseY);
  ctx.lineTo(cx - s * 0.06, baseY);
  ctx.closePath();
  ctx.fill();

  // head + cap
  ctx.fillStyle = '#E4BE96';
  ctx.beginPath();
  ctx.arc(cx, baseY - s * 1.22, s * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = greenDark;
  ctx.beginPath();
  ctx.moveTo(cx, baseY - s * 1.62);
  ctx.lineTo(cx + s * 0.42, baseY - s * 1.4);
  ctx.lineTo(cx, baseY - s * 1.18);
  ctx.lineTo(cx - s * 0.42, baseY - s * 1.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.36, baseY - s * 1.44);
  ctx.bezierCurveTo(cx + s * 0.5, baseY - s * 1.2, cx + s * 0.48, baseY - s * 1.0, cx + s * 0.42, baseY - s * 0.88);
  ctx.stroke();

  // certificate in hand
  ctx.fillStyle = '#FFFDF6';
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.26, baseY - s * 0.5);
  ctx.lineTo(cx + s * 0.2, baseY - s * 0.56);
  ctx.lineTo(cx + s * 0.24, baseY - s * 0.38);
  ctx.lineTo(cx - s * 0.22, baseY - s * 0.32);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}



/* ------------------------------------------------------------- designs 1-5 */

export const CERT_DESIGNS: CertDesign[] = [
  {
    id: 'arc-green',
    label: 'أخضر مقوّس',
    draw: (ctx, W, H, d) => {
      bgRadial(ctx, W, H, W / 2, H / 2 - 40, 180, 920, [
        [0, '#FFFEFA'],
        [0.65, '#FCF9F0'],
        [1, '#F2ECDC'],
      ]);
      const g = ctx.createLinearGradient(0, 0, W, 200);
      g.addColorStop(0, '#0B4A3E');
      g.addColorStop(0.5, '#0F5C4D');
      g.addColorStop(1, '#0B4A3E');
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(W, 0);
      ctx.lineTo(W, 96);
      ctx.bezierCurveTo(W * 0.72, 172, W * 0.42, 178, W * 0.22, 150);
      ctx.bezierCurveTo(W * 0.12, 136, W * 0.05, 138, 0, 148);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = '#C9A227';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(W, 118);
      ctx.bezierCurveTo(W * 0.72, 194, W * 0.42, 200, W * 0.22, 172);
      ctx.bezierCurveTo(W * 0.12, 158, W * 0.05, 160, 0, 170);
      ctx.stroke();

      frame(ctx, W, H, 26, '#C9A227', 2.4);
      frame(ctx, W, H, 40, 'rgba(201,162,39,.45)', 1.4);
      ornaments4(ctx, W, H, '#C9A227', 36, 96);
      medal(ctx, W - 210, H - 210, 62, '#0F5C4D', '#0B4A3E');

      textStack(
        ctx,
        W,
        H,
        {
          top: 214,
          titleSize: 100,
          eyebrowColor: '#B08D2E',
          titleColor: '#0F5C4D',
          subColor: '#B08D2E',
          accent: '#C9A227',
          leadColor: '#6f6d64',
          nameColor: '#0F5C4D',
          bodyColor: '#3f3d36',
          boldColor: '#0F5C4D',
          mutedColor: '#8d8878',
          dateColor: '#0F5C4D',
          sigCount: 1,
          bottomPad: 96,
          sidePad: 150,
        },
        d
      );
    },
  },
  {
    id: 'navy-gold',
    label: 'كحلي وذهبي',
    draw: (ctx, W, H, d) => {
      bgRadial(ctx, W, H, W / 2, 120, 80, 1400, [
        [0, '#24395F'],
        [0.45, '#182A4B'],
        [1, '#0C1729'],
      ]);
      ctx.save();
      ctx.globalAlpha = 0.07;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 26;
      for (let i = 0; i < 24; i += 1) {
        const a = (i / 24) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(W / 2, -200);
        ctx.lineTo(W / 2 + Math.cos(a) * 2200, -200 + Math.sin(a) * 2200);
        ctx.stroke();
      }
      ctx.restore();

      frame(ctx, W, H, 30, '#C9A227', 3);
      frame(ctx, W, H, 44, 'rgba(201,162,39,.55)', 1.6);
      frame(ctx, W, H, 58, 'rgba(201,162,39,.28)', 1.2);
      ornaments4(ctx, W, H, '#D8B44E', 40, 92);
      ribbonBanner(ctx, W, 62, d.title, '#F0D9A0', '#D3AE45', '#A9851D');
      medal(ctx, W - 205, H - 215, 64, '#C9A227', '#8E6E14');

      textStack(
        ctx,
        W,
        H,
        {
          top: 164,
          titleSize: 104,
          showTitle: false,
          showEyebrow: false,
          eyebrowColor: '#E6C77E',
          titleColor: '#F2E3B8',
          subColor: 'rgba(242,227,184,.75)',
          accent: '#E6C77E',
          leadColor: 'rgba(240,235,246,.75)',
          nameColor: '#FFFFFF',
          bodyColor: 'rgba(240,235,246,.92)',
          boldColor: '#E6C77E',
          mutedColor: 'rgba(240,235,246,.6)',
          dateColor: '#E6C77E',
          sigCount: 1,
          bottomPad: 96,
          sidePad: 150,
        },
        d
      );
    },
  },
  {
    id: 'graduate',
    label: 'شهادة تخرّج',
    draw: (ctx, W, H, d) => {
      bgLinear(ctx, W, H, [
        [0, '#FFFDF6'],
        [1, '#F8F1DF'],
      ]);
      ctx.save();
      ctx.fillStyle = '#C9A227';
      ctx.fillRect(0, 0, 74, H);
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#8B6B16';
      for (let y = 24; y < H; y += 56) {
        for (let x = 14; x < 74; x += 28) ctx.fillRect(x, y, 20, 34);
      }
      ctx.restore();
      frame(ctx, W, H, 26, '#C9A227', 2.2);
      frame(ctx, W, H, 40, 'rgba(201,162,39,.4)', 1.2);
      ornaments4(ctx, W, H, '#C9A227', 36, 92);
      graduate(ctx, W - 235, H - 150, 235, '#0F5C4D', '#0B3B33', '#C9A227');

      textStack(
        ctx,
        W,
        H,
        {
          top: 150,
          titleSize: 100,
          eyebrowColor: '#B08D2E',
          titleColor: '#0F5C4D',
          subColor: '#B08D2E',
          accent: '#C9A227',
          leadColor: '#6f6d64',
          nameColor: '#0F5C4D',
          bodyColor: '#3f3d36',
          boldColor: '#0F5C4D',
          mutedColor: '#8d8878',
          dateColor: '#0F5C4D',
          sigCount: 1,
          bottomPad: 96,
          sidePad: 150,
        },
        d
      );
    },
  },
  {
    id: 'royal-purple',
    label: 'بنفسجي ملكي',
    draw: (ctx, W, H, d) => {
      bgRadial(ctx, W, H, W / 2, 140, 90, 1250, [
        [0, '#4A2C63'],
        [0.45, '#331B47'],
        [1, '#1F1030'],
      ]);
      frame(ctx, W, H, 28, '#D4AF37', 2.6);
      frame(ctx, W, H, 42, 'rgba(212,175,55,.5)', 1.4);
      frame(ctx, W, H, 56, 'rgba(212,175,55,.24)', 1.2);
      ornaments4(ctx, W, H, '#D4AF37', 38, 92);
      ribbonBanner(ctx, W, 60, d.title, '#EFD79A', '#D3AE45', '#A9851D');

      textStack(
        ctx,
        W,
        H,
        {
          top: 164,
          titleSize: 104,
          showTitle: false,
          showEyebrow: false,
          eyebrowColor: '#E6C77E',
          titleColor: '#F2E3B8',
          subColor: 'rgba(242,227,184,.72)',
          accent: '#E6C77E',
          leadColor: 'rgba(240,235,246,.72)',
          nameColor: '#FFFFFF',
          bodyColor: 'rgba(240,235,246,.92)',
          boldColor: '#E6C77E',
          mutedColor: 'rgba(240,235,246,.6)',
          dateColor: '#E6C77E',
          sigCount: 2,
          bottomPad: 96,
          sidePad: 120,
        },
        d
      );
    },
  },
  {
    id: 'burgundy-panel',
    label: 'عنابي بلوحة كريمية',
    draw: (ctx, W, H, d) => {
      bgLinear(
        ctx,
        W,
        H,
        [
          [0, '#7A1626'],
          [0.55, '#61101D'],
          [1, '#430A14'],
        ],
        'd'
      );
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.35)';
      ctx.shadowBlur = 40;
      ctx.shadowOffsetY = 14;
      roundedRect(ctx, 78, 78, W - 156, H - 156, 8);
      const pg = ctx.createRadialGradient(W / 2, 180, 60, W / 2, H / 2, 900);
      pg.addColorStop(0, '#FFFDF6');
      pg.addColorStop(1, '#F6EDD9');
      ctx.fillStyle = pg;
      ctx.fill();
      ctx.restore();
      frame(ctx, W, H, 44, '#C9A227', 2.4);
      frame(ctx, W, H, 62, 'rgba(201,162,39,.35)', 1.2);
      ornaments4(ctx, W, H, '#C9A227', 54, 88);
      starSeal(ctx, W - 230, H - 210, 62, '#C9A227', '#C9A227');

      textStack(
        ctx,
        W,
        H,
        {
          top: 148,
          titleSize: 96,
          eyebrowColor: '#8E1B2E',
          titleColor: '#6B1220',
          subColor: '#B08D2E',
          accent: '#C9A227',
          leadColor: '#6b5a4a',
          nameColor: '#6B1220',
          bodyColor: '#3f3a33',
          boldColor: '#6B1220',
          mutedColor: '#8d8878',
          dateColor: '#6B1220',
          sigCount: 1,
          bottomPad: 130,
          sidePad: 190,
        },
        d
      );
    },
  },
  {
    id: 'emerald-bands',
    label: 'أخضر زمردي بنقش هندسي',
    draw: (ctx, W, H, d) => {
      bgLinear(ctx, W, H, [
        [0, '#0B4A3D'],
        [1, '#073329'],
      ]);
      diamondBand(ctx, W, 0, 88, '#06302A', '#C9A227');
      diamondBand(ctx, W, H - 88, 88, '#06302A', '#C9A227');
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,.045)';
      roundedRect(ctx, 92, 110, W - 184, H - 220, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(201,162,39,.35)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
      ornaments4(ctx, W, H, '#E0C378', 104, 88);
      medal(ctx, W - 210, H - 220, 60, '#C9A227', '#0B4A3D');

      textStack(
        ctx,
        W,
        H,
        {
          top: 156,
          titleSize: 94,
          eyebrowColor: '#E0C378',
          titleColor: '#F3E7C4',
          subColor: 'rgba(243,231,196,.72)',
          accent: '#E0C378',
          leadColor: 'rgba(240,246,242,.75)',
          nameColor: '#FFFFFF',
          bodyColor: 'rgba(240,246,242,.92)',
          boldColor: '#E0C378',
          mutedColor: 'rgba(240,246,242,.62)',
          dateColor: '#E0C378',
          sigCount: 1,
          bottomPad: 150,
          sidePad: 190,
        },
        d
      );
    },
  },
  {
    id: 'teal-panel',
    label: 'تركوازي بلوحة كريمية',
    draw: (ctx, W, H, d) => {
      bgLinear(
        ctx,
        W,
        H,
        [
          [0, '#0E6E6E'],
          [0.6, '#0A5252'],
          [1, '#073B3B'],
        ],
        'd'
      );
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.3)';
      ctx.shadowBlur = 50;
      ctx.shadowOffsetY = 18;
      roundedRect(ctx, 70, 70, W - 140, H - 140, 24);
      const pg = ctx.createRadialGradient(W / 2, 200, 80, W / 2, H / 2, 900);
      pg.addColorStop(0, '#FFFEF9');
      pg.addColorStop(1, '#F8F2E2');
      ctx.fillStyle = pg;
      ctx.fill();
      ctx.restore();
      frame(ctx, W, H, 24, 'rgba(255,255,255,.35)', 2);
      frame(ctx, W, H, 38, 'rgba(255,255,255,.18)', 1.2);
      ornament(ctx, W - 52, 52, -1, 1, '#B08D2E', 88);
      ornament(ctx, 52, H - 52, 1, -1, '#B08D2E', 88);
      ornament(ctx, W - 52, H - 52, -1, -1, '#B08D2E', 88);
      starSeal(ctx, W - 235, H - 205, 58, '#0E6E6E', '#0E6E6E');

      textStack(
        ctx,
        W,
        H,
        {
          top: 186,
          titleSize: 96,
          showEyebrow: false,
          eyebrowColor: '#B08D2E',
          titleColor: '#0A5252',
          subColor: '#8a6a2e',
          accent: '#B08D2E',
          leadColor: '#6d6a60',
          nameColor: '#0A5252',
          bodyColor: '#3f3d36',
          boldColor: '#0A5252',
          mutedColor: '#8d8878',
          dateColor: '#0A5252',
          sigCount: 1,
          bottomPad: 132,
          sidePad: 180,
        },
        d
      );
    },
  },
  {
    id: 'cream-cap',
    label: 'كريمي بختم التخرّج',
    draw: (ctx, W, H, d) => {
      bgLinear(ctx, W, H, [
        [0, '#FFFDF6'],
        [1, '#F8F1DF'],
      ]);
      const g = ctx.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, '#0A3B31');
      g.addColorStop(0.5, '#C9A227');
      g.addColorStop(1, '#0A3B31');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, 8);
      frame(ctx, W, H, 26, '#0F5C4D', 2.2);
      frame(ctx, W, H, 40, 'rgba(15,92,77,.35)', 1.2);
      ornaments4(ctx, W, H, '#B08D2E', 36, 92);
      capSeal(ctx, W / 2, 196, 92, '#0F5C4D', '#C9A227');

      textStack(
        ctx,
        W,
        H,
        {
          top: 340,
          titleSize: 96,
          showEyebrow: false,
          eyebrowColor: '#B08D2E',
          titleColor: '#0A3B31',
          subColor: '#8a6a2e',
          accent: '#C9A227',
          leadColor: '#6f6d64',
          nameColor: '#0F5C4D',
          bodyColor: '#3f3d36',
          boldColor: '#0A3B31',
          mutedColor: '#8d8878',
          dateColor: '#0F5C4D',
          sigCount: 2,
          bottomPad: 96,
          sidePad: 130,
        },
        d
      );
    },
  },
  {
    id: 'teal-wave',
    label: 'موجة تركوازية ووسام جانبي',
    draw: (ctx, W, H, d) => {
      bgLinear(ctx, W, H, [
        [0, '#FFFFFF'],
        [0.55, '#FBF8EF'],
        [1, '#F4EFE0'],
      ]);
      waveHeader(ctx, W, '#0E8B7A', '#14A391', '#0C7A6B', '#C9A227');
      ornaments4(ctx, W, H, '#C9A227', 40, 92);
      medal(ctx, 210, 340, 92, '#0E8B7A', '#0A6E61');

      textStack(
        ctx,
        W,
        H,
        {
          top: 372,
          titleSize: 96,
          showEyebrow: false,
          eyebrowColor: '#B08D2E',
          titleColor: '#0F5C4D',
          subColor: '#B08D2E',
          accent: '#B08D2E',
          leadColor: '#4a5c57',
          nameColor: '#0F5C4D',
          bodyColor: '#3f3d36',
          boldColor: '#0F5C4D',
          mutedColor: '#8d8878',
          dateColor: '#0F5C4D',
          sigCount: 2,
          bottomPad: 96,
          sidePad: 130,
        },
        d
      );
    },
  },
  {
    id: 'red-rosette',
    label: 'أحمر وكريمي مع روزيت',
    draw: (ctx, W, H, d) => {
      bgRadial(ctx, W, H, W / 2, H * 0.4, 120, 980, [
        [0, '#FFFBF1'],
        [0.65, '#FAF2E0'],
        [1, '#F2E7CF'],
      ]);
      frame(ctx, W, H, 22, '#8E1B2E', 14);
      frame(ctx, W, H, 44, '#C9A227', 2.2);
      frame(ctx, W, H, 56, 'rgba(142,27,46,.32)', 1.2);
      ornaments4(ctx, W, H, '#8E1B2E', 34, 96);
      rosette(ctx, 205, 186, 78, '#C0392B', '#8E1B2E', '#F0D48A');

      textStack(
        ctx,
        W,
        H,
        {
          top: 200,
          titleSize: 96,
          showEyebrow: false,
          eyebrowColor: '#8E1B2E',
          titleColor: '#8E1B2E',
          subColor: '#B08D2E',
          accent: '#C9A227',
          leadColor: '#6b5a4a',
          nameColor: '#8E1B2E',
          bodyColor: '#3f3a33',
          boldColor: '#8E1B2E',
          mutedColor: '#8d8878',
          dateColor: '#8E1B2E',
          sigCount: 2,
          bottomPad: 96,
          sidePad: 130,
        },
        d
      );
    },
  },
];

export function drawCertificate(
  ctx: CanvasRenderingContext2D,
  design: CertDesign,
  W: number,
  H: number,
  data: CertData,
  scale = 1
) {
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);
  design.draw(ctx, W, H, data);
  if (data.theme) applyCertificateTheme(ctx, Math.round(W * scale), Math.round(H * scale), data.theme);
  const paintPicture = (picture?: CertImage, rounded = false) => {
    if (!picture) return;
    const img = certImageCache.get(picture.src);
    if (!img || !img.complete || img.naturalWidth === 0) return;
    const boxW = picture.w * W;
    const boxH = picture.h * H;
    const px = picture.x * W;
    const py = picture.y * H;
    if (picture.shape === 'circle') {
      const cx = px + boxW / 2;
      const cy = py + boxH / 2;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy, boxW / 2, boxH / 2, 0, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      // Cover the frame, so the face fills the circle instead of letterboxing.
      const ratio = Math.max(boxW / img.naturalWidth, boxH / img.naturalHeight);
      const drawW = img.naturalWidth * ratio;
      const drawH = img.naturalHeight * ratio;
      ctx.drawImage(img, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy, boxW / 2, boxH / 2, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(201,162,39,0.85)';
      ctx.lineWidth = Math.max(2, W * 0.0032);
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (rounded) {
      // Soft, rounded corners and a light shadow, so a photo sits inside the
      // design instead of looking pasted on top of it.
      const r = Math.min(boxW, boxH) * 0.09;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(px + r, py);
      ctx.lineTo(px + boxW - r, py);
      ctx.quadraticCurveTo(px + boxW, py, px + boxW, py + r);
      ctx.lineTo(px + boxW, py + boxH - r);
      ctx.quadraticCurveTo(px + boxW, py + boxH, px + boxW - r, py + boxH);
      ctx.lineTo(px + r, py + boxH);
      ctx.quadraticCurveTo(px, py + boxH, px, py + boxH - r);
      ctx.lineTo(px, py + r);
      ctx.quadraticCurveTo(px, py, px + r, py);
      ctx.closePath();
      ctx.shadowColor = 'rgba(20,20,19,0.20)';
      ctx.shadowBlur = Math.max(3, W * 0.006);
      ctx.shadowOffsetY = Math.max(1, W * 0.0015);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.clip();
      ctx.drawImage(img, px, py, boxW, boxH);
      ctx.restore();
      return;
    }
    ctx.drawImage(img, px, py, boxW, boxH);
  };
  paintPicture(data.image);
  paintPicture(data.photo, true);
  ctx.restore();
}
