import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

const MAX_PREVIEW_PAGES = 7;

export interface LocalPdfPreviewResult {
  totalPages: number;
  previewCount: number;
  pages: string[];
  coverDataUrl: string;
}

function canvasToBoundedJpeg(canvas: HTMLCanvasElement, maxBytes: number): string {
  const qualities = [0.78, 0.66, 0.54, 0.42];
  for (const q of qualities) {
    const url = canvas.toDataURL('image/jpeg', q);
    if (url.length <= maxBytes) {
      return url;
    }
  }
  return canvas.toDataURL('image/jpeg', 0.36);
}

export async function renderPdfBytesPreviewInBrowser(
  pdfBytes: Uint8Array,
  watermarkText: string
): Promise<LocalPdfPreviewResult> {
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes });
  const pdf = await loadingTask.promise;

  const totalPages = pdf.numPages;
  if (totalPages < 1) {
    throw new Error('ملف PDF فارغ ولا يحتوي على صفحات.');
  }

  const previewCount = Math.min(totalPages, MAX_PREVIEW_PAGES);
  const cleanWatermark = watermarkText.trim().slice(0, 48) || 'متجر أستاذ أسامة إبراهيم';
  const pages: string[] = [];
  let coverDataUrl = '';

  try {
    for (let i = 1; i <= previewCount; i++) {
      const page = await pdf.getPage(i);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetWidth = 800;
      const scale = Math.min(2.0, Math.max(1.0, targetWidth / Math.max(baseViewport.width, 1)));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('تعذر إنشاء لوحة الرسم لمعالجة PDF.');
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;

      if (i === 1) {
        const coverCanvas = document.createElement('canvas');
        const coverW = Math.min(500, canvas.width);
        const coverH = Math.max(1, Math.round((canvas.height * coverW) / canvas.width));
        coverCanvas.width = coverW;
        coverCanvas.height = coverH;
        const cctx = coverCanvas.getContext('2d');
        if (cctx) {
          cctx.fillStyle = '#FFFFFF';
          cctx.fillRect(0, 0, coverW, coverH);
          cctx.drawImage(canvas, 0, 0, coverW, coverH);
          coverDataUrl = canvasToBoundedJpeg(coverCanvas, 105_000);
        }
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate((-32 * Math.PI) / 180);
      ctx.globalAlpha = 0.16;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const smallFont = Math.max(18, Math.round(w * 0.042));
      const bigFont = Math.max(20, Math.round(w * 0.048));
      ctx.font = `700 ${smallFont}px sans-serif`;
      ctx.fillStyle = '#141413';
      ctx.fillText(cleanWatermark, 0, -h * 0.25);

      ctx.font = `700 ${bigFont}px sans-serif`;
      ctx.fillStyle = '#0F5C4D';
      ctx.fillText(`${cleanWatermark} · صفحة ${i}`, 0, 0);

      ctx.font = `700 ${smallFont}px sans-serif`;
      ctx.fillStyle = '#141413';
      ctx.fillText(cleanWatermark, 0, h * 0.25);
      ctx.restore();

      const footerH = Math.min(34, Math.max(18, Math.round(h * 0.05)));
      ctx.fillStyle = 'rgba(250, 249, 246, 0.88)';
      ctx.fillRect(0, h - footerH, w, footerH);
      ctx.fillStyle = '#5C5A54';
      ctx.font = '600 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `معاينة محمية (${i} من ${previewCount}) — ${cleanWatermark}`,
        w / 2,
        h - footerH / 2
      );

      pages.push(canvasToBoundedJpeg(canvas, 340_000));
    }

    return { totalPages, previewCount, pages, coverDataUrl };
  } finally {
    await loadingTask.destroy();
  }
}

export async function renderLocalPdfPreviewInBrowser(
  file: File,
  watermarkText: string
): Promise<LocalPdfPreviewResult> {
  const arrayBuffer = await file.arrayBuffer();
  return renderPdfBytesPreviewInBrowser(new Uint8Array(arrayBuffer), watermarkText);
}

export async function renderBase64PdfPreviewInBrowser(
  base64: string,
  watermarkText: string
): Promise<LocalPdfPreviewResult> {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return renderPdfBytesPreviewInBrowser(bytes, watermarkText);
}
