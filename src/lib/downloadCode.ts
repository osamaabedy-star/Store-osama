import { doc, getDoc, increment, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { toDirectDownloadUrl } from './whatsapp';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeDownloadCode(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export function formatDownloadCodeDisplay(code: string): string {
  const clean = normalizeDownloadCode(code);
  if (clean.length <= 4) return clean;
  return clean.match(/.{1,4}/g)?.join('-') || clean;
}

export function generateSimpleDownloadCode(length = 8): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export interface RedeemResult {
  noteId: string;
  noteTitle: string;
  downloadUrl?: string;
  downloadedDirectly: boolean;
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

export async function redeemDownloadCode(
  rawCode: string,
  expectedNoteId?: string
): Promise<RedeemResult> {
  const code = normalizeDownloadCode(rawCode);
  if (!/^[A-Z0-9]{8,32}$/.test(code)) {
    throw new Error('يرجى إدخال كود تحميل صحيح مكوّن من 8 أحرف وأرقام.');
  }

  // Primary: validate, consume, and stream through /api/redeem-download so the raw Drive URL stays hidden when possible
  try {
    const res = await fetch('/api/redeem-download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, noteId: expectedNoteId || '' }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/pdf')) {
      const blob = await res.blob();
      const rawTitle = res.headers.get('x-note-title');
      const noteTitle = rawTitle ? decodeURIComponent(rawTitle) : 'study-note';
      const noteId = res.headers.get('x-note-id') || expectedNoteId || '';
      const safeName = `${noteTitle.replace(/[/\\?%*:|"<>]/g, '-')}.pdf`;
      triggerBlobDownload(blob, safeName);
      return {
        noteId,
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
          noteId: data.noteId || expectedNoteId || '',
          noteTitle: data.noteTitle || 'المذكرة',
          downloadUrl: data.downloadUrl,
          downloadedDirectly: false,
        };
      }
    }

    if (res.status >= 400 && res.status < 500 && res.status !== 404) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || 'كود التحميل غير صحيح أو منتهي الصلاحية.');
    }

    if (res.status === 404 && contentType.includes('application/json')) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      if (errData.error) {
        throw new Error(errData.error);
      }
    }
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Failed to fetch')) {
      throw err;
    }
  }

  // Fallback: direct Firestore document verification + single-use consumption (enforced by Firestore rules)
  try {
    const codeRef = doc(db, 'downloadCodes', code);
    const snap = await getDoc(codeRef);
    if (!snap.exists()) {
      throw new Error('كود التحميل غير صحيح أو منتهي الصلاحية.');
    }
    const data = snap.data() as {
      noteId?: string;
      noteTitle?: string;
      driveUrl?: string;
      isRevoked?: boolean;
      usedCount?: number;
      expiresAt?: Timestamp;
    };
    if (data.isRevoked) {
      throw new Error('تم إيقاف هذا الكود أو استخدامه مسبقاً.');
    }
    const expiresMs = data.expiresAt?.toMillis ? data.expiresAt.toMillis() : 0;
    if (expiresMs && expiresMs <= Date.now()) {
      throw new Error('انتهت صلاحية هذا الكود.');
    }
    if (expectedNoteId && data.noteId !== expectedNoteId) {
      throw new Error(`هذا الكود مخصص لمذكرة أخرى (${data.noteTitle || ''}).`);
    }
    const directUrl = toDirectDownloadUrl(data.driveUrl);
    if (!directUrl) {
      throw new Error('رابط التحميل غير متاح لهذا الكود.');
    }

    const nextUsed = (typeof data.usedCount === 'number' ? data.usedCount : 0) + 1;
    await updateDoc(codeRef, {
      isRevoked: true,
      usedCount: nextUsed,
      updatedAt: serverTimestamp(),
    });

    const targetNoteId = data.noteId || expectedNoteId || '';
    if (targetNoteId) {
      await setDoc(
        doc(db, 'noteStats', targetNoteId),
        { downloadCount: increment(1), updatedAt: serverTimestamp() },
        { merge: true }
      ).catch(() => {});
    }

    return {
      noteId: targetNoteId,
      noteTitle: data.noteTitle || 'المذكرة',
      downloadUrl: directUrl,
      downloadedDirectly: false,
    };
  } catch (err) {
    if (err instanceof Error && err.message && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    throw new Error('كود التحميل غير صحيح أو منتهي الصلاحية.');
  }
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
