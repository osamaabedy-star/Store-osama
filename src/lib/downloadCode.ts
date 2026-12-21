import { auth } from './firebase';

export function normalizeDownloadCode(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export function formatDownloadCodeDisplay(code: string): string {
  const clean = normalizeDownloadCode(code);
  if (clean.length <= 4) return clean;
  return clean.match(/.{1,4}/g)?.join('-') || clean;
}

export interface BundleRedeemItemResult {
  index: number;
  noteId: string;
  noteTitle: string;
  status: 'done' | 'redirect' | 'error';
  downloadedDirectly: boolean;
  downloadUrl?: string;
  error?: string;
}

export interface RedeemResult {
  noteId: string;
  noteTitle: string;
  buyerLabel?: string;
  downloadUrl?: string;
  downloadedDirectly: boolean;
  isBundle?: boolean;
  bundleItems?: BundleRedeemItemResult[];
}

function isAllowedClientSignedUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Defense-in-depth: never accept permanent Google Drive links in paid download results
    if (
      host === 'drive.google.com' ||
      host === 'docs.google.com' ||
      host === 'drive.usercontent.google.com' ||
      host.endsWith('.googleusercontent.com')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const blobUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
  }
}

function triggerSignedUrlDownload(signedUrl: string, filename: string) {
  const link = document.createElement('a');
  link.href = signedUrl;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

async function assembleChunkedOrSinglePdfResponse(
  firstRes: Response,
  payloadBase: { code: string; noteId?: string; itemIndex?: number },
  fallbackTitle: string,
  fallbackNoteId: string
): Promise<{ blob: Blob; noteTitle: string; noteId: string; buyerLabel?: string }> {
  const totalChunks = Math.max(1, Number(firstRes.headers.get('x-total-chunks') || '1') || 1);
  const rawTitle = firstRes.headers.get('x-note-title');
  const noteTitle = rawTitle ? decodeURIComponent(rawTitle) : fallbackTitle;
  const noteId = firstRes.headers.get('x-note-id') || fallbackNoteId;
  let buyerLabel: string | undefined;
  const rawBuyer = firstRes.headers.get('x-buyer-label');
  if (rawBuyer) {
    try {
      const decoded = decodeURIComponent(rawBuyer).trim().slice(0, 80);
      if (decoded) buyerLabel = decoded;
    } catch {
      buyerLabel = undefined;
    }
  }

  if (totalChunks === 1) {
    const blob = await firstRes.blob();
    return { blob, noteTitle, noteId, ...(buyerLabel ? { buyerLabel } : {}) };
  }

  const parts: ArrayBuffer[] = [await firstRes.arrayBuffer()];
  for (let chunkIndex = 1; chunkIndex < totalChunks; chunkIndex++) {
    const nextRes = await fetch('/api/redeem-download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: payloadBase.code,
        ...(payloadBase.noteId !== undefined ? { noteId: payloadBase.noteId } : {}),
        ...(payloadBase.itemIndex !== undefined ? { itemIndex: payloadBase.itemIndex } : {}),
        chunkIndex,
      }),
    });

    if (!nextRes.ok) {
      const errData = (await nextRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || 'تعذر استكمال تحميل أجزاء الملف.');
    }
    parts.push(await nextRes.arrayBuffer());
  }

  return {
    blob: new Blob(parts, { type: 'application/pdf' }),
    noteTitle,
    noteId,
    ...(buyerLabel ? { buyerLabel } : {}),
  };
}

export async function redeemBundleSingleItem(
  rawCode: string,
  itemIndex: number,
  fallbackNoteId = '',
  fallbackTitle = 'المذكرة'
): Promise<BundleRedeemItemResult> {
  const code = normalizeDownloadCode(rawCode);
  const res = await fetch('/api/redeem-download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, itemIndex }),
  });

  const contentType = res.headers.get('content-type') || '';
  if (
    res.ok &&
    (contentType.includes('application/pdf') || contentType.includes('application/octet-stream'))
  ) {
    try {
      const assembled = await assembleChunkedOrSinglePdfResponse(
        res,
        { code, itemIndex },
        fallbackTitle,
        fallbackNoteId
      );
      const safeName = `${assembled.noteTitle.replace(/[/\\?%*:|"<>]/g, '-')}.pdf`;
      triggerBlobDownload(assembled.blob, safeName);
      return {
        index: itemIndex,
        noteId: assembled.noteId,
        noteTitle: assembled.noteTitle,
        status: 'done',
        downloadedDirectly: true,
      };
    } catch (err) {
      return {
        index: itemIndex,
        noteId: fallbackNoteId,
        noteTitle: fallbackTitle,
        status: 'error',
        downloadedDirectly: false,
        error: err instanceof Error ? err.message : 'تعذر تحميل هذا الملف.',
      };
    }
  }

  if (res.ok && contentType.includes('application/json')) {
    const data = (await res.json()) as {
      mode?: string;
      downloadUrl?: string;
      noteId?: string;
      noteTitle?: string;
    };
    if (data.mode === 'signed-url' && isAllowedClientSignedUrl(data.downloadUrl)) {
      const resolvedTitle = data.noteTitle || fallbackTitle;
      const safeName = `${resolvedTitle.replace(/[/\\?%*:|"<>]/g, '-')}.pdf`;
      triggerSignedUrlDownload(data.downloadUrl, safeName);
      return {
        index: itemIndex,
        noteId: data.noteId || fallbackNoteId,
        noteTitle: resolvedTitle,
        status: 'redirect',
        downloadedDirectly: false,
        downloadUrl: data.downloadUrl,
      };
    }
  }

  const errData = (await res.json().catch(() => ({}))) as { error?: string };
  return {
    index: itemIndex,
    noteId: fallbackNoteId,
    noteTitle: fallbackTitle,
    status: 'error',
    downloadedDirectly: false,
    error: errData.error || 'تعذر تحميل هذا الملف.',
  };
}

export async function redeemDownloadCode(
  rawCode: string,
  expectedNoteId?: string
): Promise<RedeemResult> {
  const code = normalizeDownloadCode(rawCode);
  if (!/^[A-Z0-9]{8,32}$/.test(code)) {
    throw new Error('يرجى إدخال كود تحميل صحيح مكوّن من 8 أحرف وأرقام.');
  }

  // Strictly validate, consume atomically, and stream or issue short-lived signed URL via server API only
  const res = await fetch('/api/redeem-download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, noteId: expectedNoteId || '' }),
  });

  const contentType = res.headers.get('content-type') || '';
  if (
    res.ok &&
    (contentType.includes('application/pdf') || contentType.includes('application/octet-stream'))
  ) {
    const assembled = await assembleChunkedOrSinglePdfResponse(
      res,
      { code, noteId: expectedNoteId || '' },
      'study-note',
      expectedNoteId || ''
    );
    const safeName = `${assembled.noteTitle.replace(/[/\\?%*:|"<>]/g, '-')}.pdf`;
    triggerBlobDownload(assembled.blob, safeName);
    return {
      noteId: assembled.noteId,
      noteTitle: assembled.noteTitle,
      ...(assembled.buyerLabel ? { buyerLabel: assembled.buyerLabel } : {}),
      downloadedDirectly: true,
    };
  }

  if (res.ok && contentType.includes('application/json')) {
    const data = (await res.json()) as {
      mode?: string;
      downloadUrl?: string;
      noteId?: string;
      noteTitle?: string;
      buyerLabel?: string;
      items?: Array<{
        index: number;
        noteId: string;
        noteTitle: string;
        alreadyDownloaded?: boolean;
      }>;
    };

    if (data.mode === 'bundle-manifest' && Array.isArray(data.items) && data.items.length > 0) {
      const results: BundleRedeemItemResult[] = [];
      for (const item of data.items) {
        if (item.alreadyDownloaded) {
          results.push({
            index: item.index,
            noteId: item.noteId,
            noteTitle: item.noteTitle,
            status: 'done',
            downloadedDirectly: true,
          });
          continue;
        }
        const itemRes = await redeemBundleSingleItem(
          code,
          item.index,
          item.noteId,
          item.noteTitle
        );
        results.push(itemRes);
        await new Promise((r) => setTimeout(r, 350));
      }
      return {
        noteId: data.noteId || 'bundle',
        noteTitle: data.noteTitle || `باقة (${results.length} مذكرات)`,
        ...(typeof data.buyerLabel === 'string' && data.buyerLabel.trim()
          ? { buyerLabel: data.buyerLabel.trim().slice(0, 80) }
          : {}),
        downloadedDirectly: results.every((r) => r.downloadedDirectly),
        isBundle: true,
        bundleItems: results,
      };
    }

    if (data.mode === 'signed-url' && isAllowedClientSignedUrl(data.downloadUrl)) {
      const resolvedTitle = data.noteTitle || 'المذكرة';
      const safeName = `${resolvedTitle.replace(/[/\\?%*:|"<>]/g, '-')}.pdf`;
      triggerSignedUrlDownload(data.downloadUrl, safeName);
      return {
        noteId: data.noteId || expectedNoteId || '',
        noteTitle: resolvedTitle,
        ...(typeof data.buyerLabel === 'string' && data.buyerLabel.trim()
          ? { buyerLabel: data.buyerLabel.trim().slice(0, 80) }
          : {}),
        downloadUrl: data.downloadUrl,
        downloadedDirectly: false,
      };
    }

    throw new Error('استجابة غير متوقعة من الخادم. يرجى المحاولة مرة أخرى.');
  }

  const errData = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(errData.error || 'كود التحميل غير صحيح أو منتهي الصلاحية.');
}

export async function downloadFreeNote(
  noteId: string,
  fallbackTitle?: string
): Promise<RedeemResult> {
  const cleanId = noteId.trim();
  if (!cleanId) {
    throw new Error('معرّف المذكرة غير صالح.');
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const idToken = await auth.currentUser?.getIdToken().catch(() => '');
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  const res = await fetch('/api/free-download', {
    method: 'POST',
    headers,
    body: JSON.stringify({ noteId: cleanId }),
  });

  const contentType = res.headers.get('content-type') || '';
  if (res.ok && contentType.includes('application/pdf')) {
    const blob = await res.blob();
    const rawTitle = res.headers.get('x-note-title');
    const noteTitle = rawTitle ? decodeURIComponent(rawTitle) : fallbackTitle || 'study-note';
    const resolvedId = res.headers.get('x-note-id') || cleanId;
    const safeName = `${noteTitle.replace(/[/\\?%*:|"<>]/g, '-')}.pdf`;
    triggerBlobDownload(blob, safeName);
    return {
      noteId: resolvedId,
      noteTitle,
      downloadedDirectly: true,
    };
  }

  if (res.ok && contentType.includes('application/json')) {
    const data = (await res.json()) as {
      mode?: string;
      downloadUrl?: string;
      noteId?: string;
      noteTitle?: string;
    };
    if (data.downloadUrl) {
      return {
        noteId: data.noteId || cleanId,
        noteTitle: data.noteTitle || fallbackTitle || 'المذكرة',
        downloadUrl: data.downloadUrl,
        downloadedDirectly: false,
      };
    }
  }

  const errData = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(errData.error || 'تعذر تحميل المذكرة حالياً. حاول مرة أخرى.');
}
