import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  FirebaseAdminConfigError,
  getAdminDb,
  isFirebaseAdminConfigured,
} from '../_firebaseAdmin.js';
import {
  computeRedeemTicketId,
  encryptTicketPayload,
  extractDriveSource,
  fsRestBatchGetDocs,
  fsRestCommit,
  fsRestDocResourceName,
  fsRestGetDoc,
  fsRestRunQuery,
  type FsValue,
  generateServerDownloadCode,
  readNodeJsonBody,
  requireAdminBearerToken,
  sanitizeStoragePath,
  sendNodeJson,
  toFsFields,
  toFsValue,
  type TicketPayloadItem,
} from '../_shared.js';

function timestampToMs(val: unknown): number {
  if (!val) return 0;
  if (typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'object') {
    const obj = val as { seconds?: number; _seconds?: number; nanoseconds?: number; _nanoseconds?: number };
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    const nanos = typeof obj.nanoseconds === 'number' ? obj.nanoseconds : (obj._nanoseconds || 0);
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      return secs * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return 0;
}

function toClientSafeCodeItem(
  code: string,
  data: Record<string, unknown>
): {
  code: string;
  noteId: string;
  noteTitle: string;
  buyerLabel: string;
  items?: Array<{ noteId: string; noteTitle: string }>;
  redeemedIndices?: number[];
  isRevoked: boolean;
  usedCount: number;
  expiresAtMs: number;
  ownerUid: string;
} {
  const rawItems = Array.isArray(data.items) ? data.items : undefined;
  const safeItems = rawItems
    ?.map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const m = entry as { noteId?: unknown; noteTitle?: unknown };
      return {
        noteId: typeof m.noteId === 'string' ? m.noteId : '',
        noteTitle: typeof m.noteTitle === 'string' ? m.noteTitle : 'المذكرة',
      };
    })
    .filter((x): x is { noteId: string; noteTitle: string } => Boolean(x && x.noteId));

  const redeemed = Array.isArray(data.redeemedIndices)
    ? data.redeemedIndices.filter((n): n is number => typeof n === 'number')
    : undefined;

  return {
    code,
    noteId: typeof data.noteId === 'string' ? data.noteId : '',
    noteTitle: typeof data.noteTitle === 'string' ? data.noteTitle : 'المذكرة',
    buyerLabel: typeof data.buyerLabel === 'string' ? data.buyerLabel : '',
    ...(safeItems && safeItems.length > 0 ? { items: safeItems } : {}),
    ...(redeemed ? { redeemedIndices: redeemed } : {}),
    isRevoked: Boolean(data.isRevoked),
    usedCount: typeof data.usedCount === 'number' ? data.usedCount : 0,
    expiresAtMs: timestampToMs(data.expiresAt),
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
  };
}

function getQueryParam(req: IncomingMessage, key: string): string {
  try {
    const u = new URL(req.url || '/', 'http://localhost');
    return (u.searchParams.get(key) || '').trim();
  } catch {
    return '';
  }
}

async function handleWithoutAdminSdk(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
  authResult: { uid: string; email: string; idToken: string }
): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  const idToken = authResult.idToken;

  if (method === 'GET') {
    const rawLimit = Number(getQueryParam(req, 'limit'));
    const queryLimit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.max(1, Math.min(300, Math.round(rawLimit))) : 200;

    const qRes = await fsRestRunQuery('downloadCodes', 'createdAt', 'DESCENDING', queryLimit, idToken);
    if (!qRes.ok) {
      sendNodeJson(res, qRes.status >= 400 && qRes.status < 500 ? qRes.status : 500, {
        error: 'تعذر جلب قائمة الأكواد من قاعدة البيانات.',
      });
      return;
    }

    const ticketNames = qRes.docs.map((d) =>
      fsRestDocResourceName('redeemTickets', computeRedeemTicketId(d.id))
    );
    const ticketMap = new Map<string, Record<string, unknown>>();
    for (let i = 0; i < ticketNames.length; i += 100) {
      const batch = await fsRestBatchGetDocs(ticketNames.slice(i, i + 100), idToken);
      for (const [k, v] of batch.entries()) {
        ticketMap.set(k, v.data);
      }
    }

    const items = qRes.docs.map((d) => {
      const tName = fsRestDocResourceName('redeemTickets', computeRedeemTicketId(d.id));
      const tData = ticketMap.get(tName);
      const merged = tData
        ? {
            ...d.data,
            isRevoked: Boolean(tData.isRevoked),
            usedCount:
              typeof tData.usedCount === 'number' ? tData.usedCount : d.data.usedCount,
            redeemedIndices: Array.isArray(tData.redeemedIndices)
              ? tData.redeemedIndices
              : d.data.redeemedIndices,
          }
        : d.data;
      return toClientSafeCodeItem(d.id, merged);
    });
    sendNodeJson(res, 200, { items });
    return;
  }

  if (method === 'POST') {
    const body = await readNodeJsonBody(req);
    const rawNoteIds = Array.isArray(body.noteIds) ? body.noteIds : [];
    const cleanNoteIds = Array.from(
      new Set(
        rawNoteIds
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))
      )
    ).slice(0, 30);

    if (cleanNoteIds.length === 0) {
      sendNodeJson(res, 400, { error: 'يرجى اختيار مذكرة واحدة على الأقل.' });
      return;
    }

    const rawHours = Number(body.expiryHours);
    const hours = Number.isFinite(rawHours) ? Math.max(1, Math.min(8760, Math.round(rawHours))) : 24;
    const cleanBuyer =
      typeof body.buyerLabel === 'string' ? body.buyerLabel.trim().slice(0, 80) : '';

    const docNames: string[] = [];
    for (const noteId of cleanNoteIds) {
      docNames.push(fsRestDocResourceName('notes', noteId));
      docNames.push(fsRestDocResourceName('noteSecrets', noteId));
    }
    const fetchedDocs = await fsRestBatchGetDocs(docNames, idToken);

    const resolvedItems: TicketPayloadItem[] = [];
    for (const noteId of cleanNoteIds) {
      const noteDoc = fetchedDocs.get(fsRestDocResourceName('notes', noteId));
      if (!noteDoc) {
        sendNodeJson(res, 404, { error: `تعذر العثور على المذكرة (${noteId}).` });
        return;
      }
      const secretDoc = fetchedDocs.get(fsRestDocResourceName('noteSecrets', noteId));
      const noteData = noteDoc.data;
      const secretData = secretDoc?.data;

      const noteTitle =
        typeof noteData.title === 'string' && noteData.title.trim()
          ? noteData.title.trim().slice(0, 120)
          : 'المذكرة';
      const secretDriveUrl =
        typeof secretData?.driveUrl === 'string' ? secretData.driveUrl.trim() : '';
      const freeDriveUrl =
        typeof noteData.freeDownloadUrl === 'string' ? noteData.freeDownloadUrl.trim() : '';
      const resolvedDriveUrl = (secretDriveUrl || freeDriveUrl).slice(0, 1000);
      const resolvedStoragePath = sanitizeStoragePath(secretData?.storagePath);

      const validDrive = resolvedDriveUrl ? extractDriveSource(resolvedDriveUrl) : null;
      if (!validDrive && !resolvedStoragePath) {
        sendNodeJson(res, 400, {
          error: `المذكرة «${noteTitle}» لا تحتوي على رابط Google Drive أو ملف محمي محفوظ بعد. افتح تعديلها وأضف المصدر أولاً.`,
        });
        return;
      }

      resolvedItems.push({
        noteId,
        noteTitle,
        driveUrl: resolvedDriveUrl,
        ...(resolvedStoragePath ? { storagePath: resolvedStoragePath } : {}),
      });
    }

    const isBundle = resolvedItems.length > 1;
    const summaryTitle = isBundle
      ? `باقة (${resolvedItems.length} مذكرات): ${resolvedItems.map((i) => i.noteTitle).join(' + ')}`.slice(
          0,
          120
        )
      : resolvedItems[0].noteTitle;
    const primaryNoteId = isBundle ? 'bundle' : resolvedItems[0].noteId;
    const primaryDriveUrl = resolvedItems[0].driveUrl;
    const primaryStoragePath = resolvedItems[0].storagePath || '';
    const expiresAtMs = Date.now() + hours * 60 * 60 * 1000;

    let createdCode = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = generateServerDownloadCode(8);
      const ticketId = computeRedeemTicketId(candidate);
      const encPayload = encryptTicketPayload(candidate, {
        noteId: primaryNoteId,
        noteTitle: summaryTitle,
        ...(cleanBuyer ? { buyerLabel: cleanBuyer } : {}),
        items: resolvedItems,
      });

      const codeFields = toFsFields({
        noteId: primaryNoteId,
        noteTitle: summaryTitle,
        ...(cleanBuyer ? { buyerLabel: cleanBuyer } : {}),
        driveUrl: primaryDriveUrl,
        ...(primaryStoragePath ? { storagePath: primaryStoragePath } : {}),
        ...(isBundle ? { items: resolvedItems, redeemedIndices: [] } : {}),
        isRevoked: false,
        usedCount: 0,
        expiresAt: new Date(expiresAtMs),
        ownerUid: authResult.uid,
      });

      const ticketFields = toFsFields({
        encPayload,
        itemCount: resolvedItems.length,
        expiresAtMs,
        isRevoked: false,
        usedCount: 0,
        redeemedIndices: [],
        chunkGraceUntilMs: 0,
        ownerUid: authResult.uid,
      });

      const commitRes = await fsRestCommit(
        [
          {
            update: {
              name: fsRestDocResourceName('downloadCodes', candidate),
              fields: codeFields,
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: { exists: false },
          },
          {
            update: {
              name: fsRestDocResourceName('redeemTickets', ticketId),
              fields: ticketFields,
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: { exists: false },
          },
        ],
        idToken
      );

      if (commitRes.ok) {
        createdCode = candidate;
        break;
      }
      if (commitRes.status !== 409 && commitRes.status !== 400) {
        sendNodeJson(res, commitRes.status >= 400 && commitRes.status < 500 ? commitRes.status : 500, {
          error: 'تعذر حفظ كود التحميل على قاعدة البيانات.',
        });
        return;
      }
    }

    if (!createdCode) {
      sendNodeJson(res, 500, { error: 'تعذر توليد كود فريد حالياً. حاول مرة أخرى.' });
      return;
    }

    const safeItem = toClientSafeCodeItem(createdCode, {
      noteId: primaryNoteId,
      noteTitle: summaryTitle,
      buyerLabel: cleanBuyer,
      ...(isBundle ? { items: resolvedItems, redeemedIndices: [] } : {}),
      isRevoked: false,
      usedCount: 0,
      expiresAt: expiresAtMs,
      ownerUid: authResult.uid,
    });

    sendNodeJson(res, 201, { item: safeItem });
    return;
  }

  if (method === 'PATCH') {
    const body = await readNodeJsonBody(req);
    const rawCode = typeof body.code === 'string' ? body.code : '';
    const code = rawCode.replace(/[\s-]+/g, '').toUpperCase();
    if (!/^[A-Z0-9]{8,32}$/.test(code)) {
      sendNodeJson(res, 400, { error: 'كود التحميل غير صالح.' });
      return;
    }

    const action = body.action === 'revoke' || body.action === 'activate' ? body.action : 'toggle';
    const ticketId = computeRedeemTicketId(code);
    const codeName = fsRestDocResourceName('downloadCodes', code);
    const ticketName = fsRestDocResourceName('redeemTickets', ticketId);
    const fetched = await fsRestBatchGetDocs([codeName, ticketName], idToken);
    const codeDoc = fetched.get(codeName);
    if (!codeDoc) {
      sendNodeJson(res, 404, { error: 'الكود غير موجود.' });
      return;
    }
    const ticketDoc = fetched.get(ticketName);

    const current: Record<string, unknown> = {
      ...codeDoc.data,
      ...(ticketDoc
        ? {
            isRevoked: Boolean(ticketDoc.data.isRevoked),
            usedCount:
              typeof ticketDoc.data.usedCount === 'number'
                ? ticketDoc.data.usedCount
                : codeDoc.data.usedCount,
            redeemedIndices: Array.isArray(ticketDoc.data.redeemedIndices)
              ? ticketDoc.data.redeemedIndices
              : codeDoc.data.redeemedIndices,
          }
        : {}),
    };

    const currentlyRevoked = Boolean(current.isRevoked);
    const nextRevoked =
      action === 'revoke' ? true : action === 'activate' ? false : !currentlyRevoked;
    const isBundle = Array.isArray(current.items) && current.items.length > 1;
    const nextRedeemedIndices =
      !nextRevoked && isBundle
        ? []
        : Array.isArray(current.redeemedIndices)
        ? current.redeemedIndices.filter((n): n is number => typeof n === 'number')
        : [];
    const currentUsedCount = typeof current.usedCount === 'number' ? current.usedCount : 0;

    const currentExpiresMs = timestampToMs(current.expiresAt);
    let nextExpiresMs = currentExpiresMs;
    if (!nextRevoked && currentExpiresMs <= Date.now() + 60 * 60 * 1000) {
      nextExpiresMs = Date.now() + 24 * 60 * 60 * 1000;
    }

    const nextCodeFields: Record<string, FsValue> = {
      ...codeDoc.rawFields,
      isRevoked: toFsValue(nextRevoked),
      usedCount: toFsValue(currentUsedCount),
      expiresAt: toFsValue(new Date(nextExpiresMs)),
    };
    if (isBundle) {
      nextCodeFields.redeemedIndices = toFsValue(nextRedeemedIndices);
    }
    delete nextCodeFields.updatedAt;

    const writes: unknown[] = [
      {
        update: {
          name: codeName,
          fields: nextCodeFields,
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      },
    ];

    if (ticketDoc) {
      const nextTicketFields: Record<string, FsValue> = {
        ...ticketDoc.rawFields,
        isRevoked: toFsValue(nextRevoked),
        usedCount: toFsValue(currentUsedCount),
        redeemedIndices: toFsValue(nextRedeemedIndices),
        expiresAtMs: toFsValue(nextExpiresMs),
        chunkGraceUntilMs: toFsValue(0),
      };
      delete nextTicketFields.updatedAt;
      writes.push({
        update: {
          name: ticketName,
          fields: nextTicketFields,
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    } else {
      const itemsList =
        Array.isArray(current.items) && current.items.length > 0
          ? (current.items as TicketPayloadItem[])
          : [
              {
                noteId: typeof current.noteId === 'string' ? current.noteId : '',
                noteTitle: typeof current.noteTitle === 'string' ? current.noteTitle : 'المذكرة',
                driveUrl: typeof current.driveUrl === 'string' ? current.driveUrl : '',
                ...(typeof current.storagePath === 'string' && current.storagePath
                  ? { storagePath: current.storagePath }
                  : {}),
              },
            ];
      const existingBuyerLabel =
        typeof current.buyerLabel === 'string' ? current.buyerLabel.trim().slice(0, 80) : '';
      const encPayload = encryptTicketPayload(code, {
        noteId: typeof current.noteId === 'string' ? current.noteId : '',
        noteTitle: typeof current.noteTitle === 'string' ? current.noteTitle : 'المذكرة',
        ...(existingBuyerLabel ? { buyerLabel: existingBuyerLabel } : {}),
        items: itemsList,
      });
      const newTicketFields = toFsFields({
        encPayload,
        itemCount: itemsList.length,
        expiresAtMs: nextExpiresMs,
        isRevoked: nextRevoked,
        usedCount: currentUsedCount,
        redeemedIndices: nextRedeemedIndices,
        chunkGraceUntilMs: 0,
        ownerUid: typeof current.ownerUid === 'string' ? current.ownerUid : authResult.uid,
      });
      writes.push({
        update: {
          name: ticketName,
          fields: newTicketFields,
        },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      });
    }

    const commitRes = await fsRestCommit(writes, idToken);
    if (!commitRes.ok) {
      sendNodeJson(res, 500, { error: 'تعذر تحديث حالة الكود.' });
      return;
    }

    sendNodeJson(res, 200, {
      item: toClientSafeCodeItem(code, {
        ...current,
        isRevoked: nextRevoked,
        usedCount: currentUsedCount,
        ...(isBundle ? { redeemedIndices: nextRedeemedIndices } : {}),
        expiresAt: nextExpiresMs,
      }),
    });
    return;
  }

  if (method === 'DELETE') {
    const body = await readNodeJsonBody(req);
    const rawCode = typeof body.code === 'string' ? body.code : getQueryParam(req, 'code');
    const code = rawCode.replace(/[\s-]+/g, '').toUpperCase();
    if (!/^[A-Z0-9]{8,32}$/.test(code)) {
      sendNodeJson(res, 400, { error: 'كود التحميل غير صالح.' });
      return;
    }

    const existing = await fsRestGetDoc('downloadCodes', code, idToken);
    if (!existing.ok) {
      sendNodeJson(res, 500, { error: 'تعذر التحقق من الكود.' });
      return;
    }
    if (!existing.doc) {
      sendNodeJson(res, 404, { error: 'الكود غير موجود.' });
      return;
    }

    const delRes = await fsRestCommit(
      [
        { delete: fsRestDocResourceName('downloadCodes', code) },
        { delete: fsRestDocResourceName('redeemTickets', computeRedeemTicketId(code)) },
      ],
      idToken
    );
    if (!delRes.ok) {
      sendNodeJson(res, 500, { error: 'تعذر حذف الكود.' });
      return;
    }

    sendNodeJson(res, 200, { ok: true, code });
    return;
  }

  sendNodeJson(res, 405, { error: 'Method not allowed' });
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  try {
    const authResult = await requireAdminBearerToken(req.headers.authorization);
    if (!authResult.ok) {
      sendNodeJson(res, authResult.status, { error: authResult.error });
      return;
    }

    if (!isFirebaseAdminConfigured()) {
      await handleWithoutAdminSdk(req, res, authResult);
      return;
    }

    let db;
    let FieldValue: typeof import('firebase-admin/firestore').FieldValue;
    let Timestamp: typeof import('firebase-admin/firestore').Timestamp;
    try {
      const [adminDb, fsMod] = await Promise.all([
        getAdminDb(),
        import('firebase-admin/firestore'),
      ]);
      db = adminDb;
      FieldValue = fsMod.FieldValue;
      Timestamp = fsMod.Timestamp;
    } catch (err) {
      if (err instanceof FirebaseAdminConfigError) {
        sendNodeJson(res, 503, { error: err.message });
        return;
      }
      throw err;
    }

    const method = (req.method || 'GET').toUpperCase();

    if (method === 'GET') {
      const rawLimit = Number(getQueryParam(req, 'limit'));
      const queryLimit = Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.max(1, Math.min(300, Math.round(rawLimit)))
        : 200;

      const snap = await db
        .collection('downloadCodes')
        .orderBy('createdAt', 'desc')
        .limit(queryLimit)
        .get();

      const items = snap.docs.map((d) =>
        toClientSafeCodeItem(d.id, d.data() as Record<string, unknown>)
      );
      sendNodeJson(res, 200, { items });
      return;
    }

    if (method === 'POST') {
      const body = await readNodeJsonBody(req);
      const rawNoteIds = Array.isArray(body.noteIds) ? body.noteIds : [];
      const cleanNoteIds = Array.from(
        new Set(
          rawNoteIds
            .map((id) => (typeof id === 'string' ? id.trim() : ''))
            .filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))
        )
      ).slice(0, 30);

      if (cleanNoteIds.length === 0) {
        sendNodeJson(res, 400, { error: 'يرجى اختيار مذكرة واحدة على الأقل.' });
        return;
      }

      const rawHours = Number(body.expiryHours);
      const hours = Number.isFinite(rawHours)
        ? Math.max(1, Math.min(8760, Math.round(rawHours)))
        : 24;
      const cleanBuyer =
        typeof body.buyerLabel === 'string' ? body.buyerLabel.trim().slice(0, 80) : '';

      const resolvedItems: Array<{
        noteId: string;
        noteTitle: string;
        driveUrl: string;
        storagePath?: string;
      }> = [];

      const snapshots = await Promise.all(
        cleanNoteIds.map(async (noteId) => {
          const [noteSnap, secretSnap] = await Promise.all([
            db.collection('notes').doc(noteId).get(),
            db.collection('noteSecrets').doc(noteId).get(),
          ]);
          return { noteId, noteSnap, secretSnap };
        })
      );

      for (const { noteId, noteSnap, secretSnap } of snapshots) {
        if (!noteSnap.exists) {
          sendNodeJson(res, 404, { error: `تعذر العثور على المذكرة (${noteId}).` });
          return;
        }

        const noteData = noteSnap.data() as {
          title?: unknown;
          freeDownloadUrl?: unknown;
        };
        const secretData = secretSnap.exists
          ? (secretSnap.data() as { driveUrl?: unknown; storagePath?: unknown })
          : undefined;

        const noteTitle =
          typeof noteData.title === 'string' && noteData.title.trim()
            ? noteData.title.trim().slice(0, 120)
            : 'المذكرة';
        const secretDriveUrl =
          typeof secretData?.driveUrl === 'string' ? secretData.driveUrl.trim() : '';
        const freeDriveUrl =
          typeof noteData.freeDownloadUrl === 'string' ? noteData.freeDownloadUrl.trim() : '';
        const resolvedDriveUrl = (secretDriveUrl || freeDriveUrl).slice(0, 1000);
        const resolvedStoragePath = sanitizeStoragePath(secretData?.storagePath);

        const validDrive = resolvedDriveUrl ? extractDriveSource(resolvedDriveUrl) : null;
        if (!validDrive && !resolvedStoragePath) {
          sendNodeJson(res, 400, {
            error: `المذكرة «${noteTitle}» لا تحتوي على رابط Google Drive أو ملف محمي محفوظ بعد. افتح تعديلها وأضف المصدر أولاً.`,
          });
          return;
        }

        resolvedItems.push({
          noteId,
          noteTitle,
          driveUrl: resolvedDriveUrl,
          ...(resolvedStoragePath ? { storagePath: resolvedStoragePath } : {}),
        });
      }

      const isBundle = resolvedItems.length > 1;
      const summaryTitle = isBundle
        ? `باقة (${resolvedItems.length} مذكرات): ${resolvedItems.map((i) => i.noteTitle).join(' + ')}`.slice(
            0,
            120
          )
        : resolvedItems[0].noteTitle;
      const primaryNoteId = isBundle ? 'bundle' : resolvedItems[0].noteId;
      const primaryDriveUrl = resolvedItems[0].driveUrl;
      const primaryStoragePath = resolvedItems[0].storagePath || '';
      const expiresAtMs = Date.now() + hours * 60 * 60 * 1000;

      let createdCode = '';
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = generateServerDownloadCode(8);
        const docRef = db.collection('downloadCodes').doc(candidate);
        const payload: Record<string, unknown> = {
          noteId: primaryNoteId,
          noteTitle: summaryTitle,
          ...(cleanBuyer ? { buyerLabel: cleanBuyer } : {}),
          driveUrl: primaryDriveUrl,
          ...(primaryStoragePath ? { storagePath: primaryStoragePath } : {}),
          ...(isBundle ? { items: resolvedItems, redeemedIndices: [] } : {}),
          isRevoked: false,
          usedCount: 0,
          expiresAt: Timestamp.fromMillis(expiresAtMs),
          ownerUid: authResult.uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };

        try {
          await docRef.create(payload);
          createdCode = candidate;
          break;
        } catch {
          // Collision or transient conflict; retry with fresh random code
        }
      }

      if (!createdCode) {
        sendNodeJson(res, 500, { error: 'تعذر توليد كود فريد حالياً. حاول مرة أخرى.' });
        return;
      }

      const safeItem = toClientSafeCodeItem(createdCode, {
        noteId: primaryNoteId,
        noteTitle: summaryTitle,
        buyerLabel: cleanBuyer,
        ...(isBundle ? { items: resolvedItems, redeemedIndices: [] } : {}),
        isRevoked: false,
        usedCount: 0,
        expiresAt: expiresAtMs,
        ownerUid: authResult.uid,
      });

      sendNodeJson(res, 201, { item: safeItem });
      return;
    }

    if (method === 'PATCH') {
      const body = await readNodeJsonBody(req);
      const rawCode = typeof body.code === 'string' ? body.code : '';
      const code = rawCode.replace(/[\s-]+/g, '').toUpperCase();
      if (!/^[A-Z0-9]{8,32}$/.test(code)) {
        sendNodeJson(res, 400, { error: 'كود التحميل غير صالح.' });
        return;
      }

      const action =
        body.action === 'revoke' || body.action === 'activate' ? body.action : 'toggle';
      const codeRef = db.collection('downloadCodes').doc(code);

      const updated = await db.runTransaction(async (tx) => {
        const snap = await tx.get(codeRef);
        if (!snap.exists) {
          return null;
        }
        const current = snap.data() as Record<string, unknown>;
        const currentlyRevoked = Boolean(current.isRevoked);
        const nextRevoked =
          action === 'revoke' ? true : action === 'activate' ? false : !currentlyRevoked;

        const updatePayload: Record<string, unknown> = {
          isRevoked: nextRevoked,
          updatedAt: FieldValue.serverTimestamp(),
        };

        if (!nextRevoked && Array.isArray(current.items) && current.items.length > 1) {
          updatePayload.redeemedIndices = [];
        }

        const currentExpiresMs = timestampToMs(current.expiresAt);
        let nextExpiresMs = currentExpiresMs;
        if (!nextRevoked && currentExpiresMs <= Date.now() + 60 * 60 * 1000) {
          nextExpiresMs = Date.now() + 24 * 60 * 60 * 1000;
          updatePayload.expiresAt = Timestamp.fromMillis(nextExpiresMs);
        }

        tx.update(codeRef, updatePayload);
        return toClientSafeCodeItem(code, {
          ...current,
          ...updatePayload,
          expiresAt: nextExpiresMs,
        });
      });

      if (!updated) {
        sendNodeJson(res, 404, { error: 'الكود غير موجود.' });
        return;
      }

      sendNodeJson(res, 200, { item: updated });
      return;
    }

    if (method === 'DELETE') {
      const body = await readNodeJsonBody(req);
      const rawCode =
        typeof body.code === 'string' ? body.code : getQueryParam(req, 'code');
      const code = rawCode.replace(/[\s-]+/g, '').toUpperCase();
      if (!/^[A-Z0-9]{8,32}$/.test(code)) {
        sendNodeJson(res, 400, { error: 'كود التحميل غير صالح.' });
        return;
      }

      const codeRef = db.collection('downloadCodes').doc(code);
      const snap = await codeRef.get();
      if (!snap.exists) {
        sendNodeJson(res, 404, { error: 'الكود غير موجود.' });
        return;
      }

      await codeRef.delete();
      sendNodeJson(res, 200, { ok: true, code });
      return;
    }

    sendNodeJson(res, 405, { error: 'Method not allowed' });
  } catch {
    sendNodeJson(res, 500, { error: 'حدث خطأ غير متوقع في إدارة الأكواد.' });
  }
}
