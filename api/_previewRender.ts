import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const MAX_PREVIEW_PAGES = 7;

function ensureMupdfWasmAvailable(): void {
  if (process.env.VERCEL === '1') {
    throw new Error('Serverless browser-fallback mode active');
  }
  const currentFile = fileURLToPath(import.meta.url);
  const currentDir = path.dirname(currentFile);
  const wasmNextToBundle = path.resolve(currentDir, 'mupdf-wasm.wasm');
  const wasmInNodeModules = path.resolve(process.cwd(), 'node_modules/mupdf/dist/mupdf-wasm.wasm');
  const isUnbundledTs = currentFile.endsWith('.ts') || currentFile.endsWith('.mts');
  if (!fs.existsSync(wasmNextToBundle) && !(isUnbundledTs && fs.existsSync(wasmInNodeModules))) {
    throw new Error('محرك معالجة PDF على الخادم غير متوفر في هذه البيئة.');
  }
}

export async function renderProtectedPreviewPages(
  pdfBuffer: Buffer,
  watermarkText: string
): Promise<{ totalPages: number; previewCount: number; pages: string[]; coverDataUrl: string }> {
  ensureMupdfWasmAvailable();
  const mupdf = await import('mupdf');
  const sharpMod = await import('sharp');
  const sharp = sharpMod.default;

  const doc = mupdf.Document.openDocument(pdfBuffer, 'application/pdf');
  const pages: string[] = [];
  let coverDataUrl = '';
  let totalPages = 0;

  try {
    totalPages = doc.countPages();
    if (totalPages < 1) {
      throw new Error('ملف PDF فارغ ولا يحتوي على صفحات.');
    }

    const previewCount = Math.min(totalPages, MAX_PREVIEW_PAGES);
    const safeWatermark = escapeXml(
      watermarkText.trim().slice(0, 48) || 'متجر أستاذ أسامة إبراهيم'
    );

    for (let i = 0; i < previewCount; i++) {
      const page = doc.loadPage(i);
      try {
        const bounds = page.getBounds();
        const pageWidth = Math.max(bounds[2] - bounds[0], 1);
        const scale = Math.min(2.0, Math.max(1.0, 960 / pageWidth));
        const pixmap = page.toPixmap(
          mupdf.Matrix.scale(scale, scale),
          mupdf.ColorSpace.DeviceRGB,
          false,
          true
        );

        let pngBuffer: Buffer;
        try {
          pngBuffer = Buffer.from(pixmap.asPNG());
        } finally {
          pixmap.destroy();
        }

        if (i === 0) {
          let coverBuf = await sharp(pngBuffer)
            .resize({
              width: 500,
              withoutEnlargement: true,
            })
            .jpeg({ quality: 72, mozjpeg: true })
            .toBuffer();

          if (coverBuf.length > 90_000) {
            coverBuf = await sharp(pngBuffer)
              .resize({
                width: 400,
                withoutEnlargement: true,
              })
              .jpeg({ quality: 58, mozjpeg: true })
              .toBuffer();
          }
          coverDataUrl = `data:image/jpeg;base64,${coverBuf.toString('base64')}`;
        }

        const { data: resizedPng, info } = await sharp(pngBuffer)
          .resize({
            width: 800,
            withoutEnlargement: true,
          })
          .png()
          .toBuffer({ resolveWithObject: true });

        const w = info.width;
        const h = info.height;
        const footerH = Math.min(32, Math.max(16, Math.round(h * 0.05)));

        const watermarkSvg = Buffer.from(`
          <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
            <g transform="rotate(-32 ${w / 2} ${h / 2})" opacity="0.16">
              <text x="50%" y="25%" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(w * 0.042)}" font-weight="700" fill="#141413">${safeWatermark}</text>
              <text x="50%" y="52%" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(w * 0.048)}" font-weight="700" fill="#0F5C4D">${safeWatermark} · صفحة ${i + 1}</text>
              <text x="50%" y="78%" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(w * 0.042)}" font-weight="700" fill="#141413">${safeWatermark}</text>
            </g>
            <rect x="0" y="${h - footerH}" width="${w}" height="${footerH}" fill="rgba(250, 249, 246, 0.85)" />
            <text x="${w / 2}" y="${h - Math.round(footerH * 0.34)}" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="600" fill="#5C5A54">معاينة محمية (${i + 1} من ${previewCount}) — ${safeWatermark}</text>
          </svg>
        `);

        let jpegBuffer = await sharp(resizedPng)
          .composite([{ input: watermarkSvg, top: 0, left: 0 }])
          .jpeg({ quality: 70, mozjpeg: true })
          .toBuffer();

        if (jpegBuffer.length > 260_000) {
          jpegBuffer = await sharp(jpegBuffer)
            .resize({ width: 660, withoutEnlargement: true })
            .jpeg({ quality: 58, mozjpeg: true })
            .toBuffer();
        }

        pages.push(`data:image/jpeg;base64,${jpegBuffer.toString('base64')}`);
      } finally {
        page.destroy();
      }
    }

    return { totalPages, previewCount, pages, coverDataUrl };
  } finally {
    doc.destroy();
  }
}
