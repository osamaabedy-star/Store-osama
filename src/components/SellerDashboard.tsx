import { useEffect, useState } from 'react';
import {
  Ban,
  BarChart3,
  BookOpen,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileUp,
  ImagePlus,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Lock,
  LockOpen,
  LogIn,
  LogOut,
  MonitorCheck,
  MonitorOff,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  isDeviceExcludedFromAnalytics,
  setDeviceExcludedFromAnalytics,
} from '../lib/analytics';
import {
  formatDownloadCodeDisplay,
  generateSimpleDownloadCode,
} from '../lib/downloadCode';
import {
  renderBase64PdfPreviewInBrowser,
  renderLocalPdfPreviewInBrowser,
} from '../lib/localPdfPreview';
import { calculateCartPricing } from '../lib/whatsapp';
import { SAMPLE_NOTES } from '../data/sampleNotes';
import {
  ALL_GRADES,
  COVER_PRESETS,
  DEFAULT_SUBJECTS,
  EDUCATION_STAGES,
  FIELD_LIMITS,
  isGradeOpen,
  isSemesterOpen,
  isStageOpen,
  isSubjectOpen,
  normalizeGradeLabel,
  SEMESTERS,
  SUBJECT_SUGGESTIONS,
  WHATSAPP_PATTERN,
  type BundlePromoMode,
  type DownloadCodeItem,
  type SemesterId,
  type StageId,
  type StoreSettings,
  type StudyNote,
} from '../types';

interface SellerDashboardProps {
  user: User | null;
  authReady: boolean;
  settings: StoreSettings;
  onSettingsUpdated: (next: StoreSettings) => void;
  onNotesChanged: () => void;
  onPreviewNote: (note: StudyNote) => void;
  onOpenStorefront: () => void;
}

async function compressImageSourceToCover(src: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxWidth = 520;
      const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
      const w = Math.max(1, Math.round(img.width * ratio));
      const h = Math.max(1, Math.round(img.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      let out = canvas.toDataURL('image/jpeg', 0.78);
      if (out.length > 105_000) {
        out = canvas.toDataURL('image/jpeg', 0.62);
      }
      if (out.length > 115_000) {
        const smallCanvas = document.createElement('canvas');
        const sw = Math.max(1, Math.round(w * 0.75));
        const sh = Math.max(1, Math.round(h * 0.75));
        smallCanvas.width = sw;
        smallCanvas.height = sh;
        const sctx = smallCanvas.getContext('2d');
        if (sctx) {
          sctx.fillStyle = '#FFFFFF';
          sctx.fillRect(0, 0, sw, sh);
          sctx.drawImage(canvas, 0, 0, sw, sh);
          out = smallCanvas.toDataURL('image/jpeg', 0.58);
        }
      }
      resolve(out.slice(0, FIELD_LIMITS.coverUrlMax));
    };
    img.onerror = () => reject(new Error('تعذر قراءة صورة الغلاف.'));
    img.src = src;
  });
}

export function SellerDashboard({
  user,
  authReady,
  settings,
  onSettingsUpdated,
  onNotesChanged,
  onPreviewNote,
  onOpenStorefront,
}: SellerDashboardProps) {
  const [activeTab, setActiveTab] = useState<'notes' | 'codes' | 'stages' | 'analytics' | 'settings'>('notes');
  const [adminNotes, setAdminNotes] = useState<StudyNote[]>([]);
  const [noteDownloadCounts, setNoteDownloadCounts] = useState<Record<string, number>>({});
  const [noteViewCounts, setNoteViewCounts] = useState<Record<string, number>>({});
  const [storeAnalytics, setStoreAnalytics] = useState<{
    visitCount: number;
    uniqueVisitorCount: number;
    updatedAtMs: number;
  }>({
    visitCount: 0,
    uniqueVisitorCount: 0,
    updatedAtMs: 0,
  });
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [deviceExcluded, setDeviceExcluded] = useState(() => isDeviceExcludedFromAnalytics());
  const [copiedNotrackLink, setCopiedNotrackLink] = useState(false);
  const [confirmResetAnalytics, setConfirmResetAnalytics] = useState(false);
  const [resettingAnalytics, setResettingAnalytics] = useState(false);
  const [analyticsStatusMsg, setAnalyticsStatusMsg] = useState('');
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [authError, setAuthError] = useState('');

  // Download Codes State
  const [downloadCodes, setDownloadCodes] = useState<DownloadCodeItem[]>([]);
  const [loadingCodes, setLoadingCodes] = useState(false);
  const [selectedCodeNoteIds, setSelectedCodeNoteIds] = useState<string[]>([]);
  const [codeSearchTerm, setCodeSearchTerm] = useState('');
  const [codeBuyerLabel, setCodeBuyerLabel] = useState('');
  const [codeExpiryHours, setCodeExpiryHours] = useState('24');
  const [creatingCode, setCreatingCode] = useState(false);
  const [codeFormError, setCodeFormError] = useState('');
  const [latestCreatedCode, setLatestCreatedCode] = useState<DownloadCodeItem | null>(null);
  const [copiedCodeTag, setCopiedCodeTag] = useState('');

  // Note Form State
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [grade, setGrade] = useState<string>(ALL_GRADES[0]);
  const [semester, setSemester] = useState<SemesterId>('first');
  const [subject, setSubject] = useState<string>(DEFAULT_SUBJECTS[0]);
  const [isCustomSubject, setIsCustomSubject] = useState(false);
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('65');
  const [originalPrice, setOriginalPrice] = useState('');
  const [pageCount, setPageCount] = useState('40');
  const [coverUrl, setCoverUrl] = useState<string>('');
  const [isPublished, setIsPublished] = useState(true);
  const [driveUrl, setDriveUrl] = useState('');
  const [driveFileId, setDriveFileId] = useState('');
  const [extractedPages, setExtractedPages] = useState<string[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [formError, setFormError] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteStatusMsg, setNoteStatusMsg] = useState('');
  const [lastSavedNote, setLastSavedNote] = useState<StudyNote | null>(null);
  const [seedingSamples, setSeedingSamples] = useState(false);

  // Settings & Stages Form State
  const [settingsForm, setSettingsForm] = useState<StoreSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsStatusMsg, setSettingsStatusMsg] = useState('');
  const [stagesStatusMsg, setStagesStatusMsg] = useState('');
  const [newClosedSubject, setNewClosedSubject] = useState('');

  useEffect(() => {
    setSettingsForm(settings);
  }, [settings]);

  const isVerifiedAdmin =
    Boolean(user?.email) &&
    user!.email!.toLowerCase() === ADMIN_EMAIL &&
    user!.emailVerified;

  const loadAdminNotes = async () => {
    if (!isVerifiedAdmin) return;
    setLoadingNotes(true);
    try {
      const q = query(collection(db, 'notes'), orderBy('updatedAt', 'desc'), limit(50));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StudyNote, 'id'>),
      }));
      setAdminNotes(list);

      try {
        const statsSnap = await getDocs(query(collection(db, 'noteStats'), limit(150)));
        const downloads: Record<string, number> = {};
        const views: Record<string, number> = {};
        statsSnap.docs.forEach((d) => {
          const data = d.data() as { downloadCount?: unknown; viewCount?: unknown };
          if (typeof data.downloadCount === 'number' && Number.isFinite(data.downloadCount)) {
            downloads[d.id] = data.downloadCount;
          }
          if (typeof data.viewCount === 'number' && Number.isFinite(data.viewCount)) {
            views[d.id] = data.viewCount;
          }
        });
        setNoteDownloadCounts(downloads);
        setNoteViewCounts(views);
      } catch {
        // Admin stats optional until first view or download
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'notes');
    } finally {
      setLoadingNotes(false);
    }
  };

  const loadAnalytics = async () => {
    if (!isVerifiedAdmin) return;
    setLoadingAnalytics(true);
    try {
      const [statsSnap, storeSnap] = await Promise.all([
        getDocs(query(collection(db, 'noteStats'), limit(150))),
        getDoc(doc(db, 'storeAnalytics', 'main')),
      ]);

      const downloads: Record<string, number> = {};
      const views: Record<string, number> = {};
      statsSnap.docs.forEach((d) => {
        const data = d.data() as { downloadCount?: unknown; viewCount?: unknown };
        if (typeof data.downloadCount === 'number' && Number.isFinite(data.downloadCount)) {
          downloads[d.id] = data.downloadCount;
        }
        if (typeof data.viewCount === 'number' && Number.isFinite(data.viewCount)) {
          views[d.id] = data.viewCount;
        }
      });
      setNoteDownloadCounts(downloads);
      setNoteViewCounts(views);

      if (storeSnap.exists()) {
        const sData = storeSnap.data() as {
          visitCount?: unknown;
          uniqueVisitorCount?: unknown;
          updatedAt?: Timestamp;
        };
        setStoreAnalytics({
          visitCount: typeof sData.visitCount === 'number' ? sData.visitCount : 0,
          uniqueVisitorCount:
            typeof sData.uniqueVisitorCount === 'number' ? sData.uniqueVisitorCount : 0,
          updatedAtMs: sData.updatedAt?.toMillis ? sData.updatedAt.toMillis() : 0,
        });
      } else {
        setStoreAnalytics({ visitCount: 0, uniqueVisitorCount: 0, updatedAtMs: 0 });
      }
    } catch {
      // Analytics optional until first visit or open
    } finally {
      setLoadingAnalytics(false);
    }
  };

  const loadDownloadCodes = async () => {
    if (!isVerifiedAdmin) return;
    setLoadingCodes(true);
    try {
      const q = query(collection(db, 'downloadCodes'), orderBy('createdAt', 'desc'), limit(50));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => {
        const data = d.data() as {
          noteId: string;
          noteTitle: string;
          buyerLabel?: string;
          driveUrl: string;
          items?: Array<{ noteId: string; noteTitle: string; driveUrl: string }>;
          redeemedIndices?: number[];
          isRevoked: boolean;
          usedCount?: number;
          expiresAt?: Timestamp;
          ownerUid: string;
        };
        return {
          code: d.id,
          noteId: data.noteId,
          noteTitle: data.noteTitle,
          buyerLabel: data.buyerLabel || '',
          driveUrl: data.driveUrl,
          items: Array.isArray(data.items) ? data.items : undefined,
          redeemedIndices: Array.isArray(data.redeemedIndices) ? data.redeemedIndices : undefined,
          isRevoked: Boolean(data.isRevoked),
          usedCount: typeof data.usedCount === 'number' ? data.usedCount : 0,
          expiresAtMs: data.expiresAt?.toMillis ? data.expiresAt.toMillis() : 0,
          ownerUid: data.ownerUid,
        };
      });
      setDownloadCodes(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'downloadCodes');
    } finally {
      setLoadingCodes(false);
    }
  };

  useEffect(() => {
    if (authReady && isVerifiedAdmin) {
      loadAdminNotes();
      loadDownloadCodes();
      loadAnalytics();
      setDeviceExcluded(isDeviceExcludedFromAnalytics());
    }
  }, [authReady, isVerifiedAdmin]);

  useEffect(() => {
    if (selectedCodeNoteIds.length === 0 && adminNotes.length > 0) {
      const firstLinked = adminNotes.find((n) => n.hasDriveSource) || adminNotes[0];
      if (firstLinked) setSelectedCodeNoteIds([firstLinked.id]);
    }
  }, [adminNotes, selectedCodeNoteIds.length]);

  const resetNoteForm = (keepFeedback = false) => {
    setEditingNoteId(null);
    setTitle('');
    setGrade(ALL_GRADES[0]);
    setSemester('first');
    setSubject(DEFAULT_SUBJECTS[0]);
    setIsCustomSubject(false);
    setDescription('');
    setPrice('65');
    setOriginalPrice('');
    setPageCount('40');
    setCoverUrl('');
    setIsPublished(true);
    setDriveUrl('');
    setDriveFileId('');
    setExtractedPages([]);
    setExtractError('');
    setFormError('');
    if (!keepFeedback) {
      setNoteStatusMsg('');
      setLastSavedNote(null);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setAuthError(
          `هذا النطاق (${host}) غير مضاف بعد في Firebase Authorized domains. أضف النطاق في لوحة Firebase ضمن Authentication → Settings → Authorized domains، أو سجّل الدخول من رابط AI Studio لإدارة المذكرات.`
        );
      } else {
        setAuthError(msg || 'تعذر تسجيل الدخول عبر Google.');
      }
    }
  };

  const extractPagesFromDrive = async (
    rawUrl: string
  ): Promise<{ pages: string[]; totalPages: number; driveFileId: string; coverDataUrl: string } | null> => {
    if (!user) return null;
    setExtractError('');
    setFormError('');

    if (!rawUrl.trim()) {
      setExtractError('يرجى لصق رابط Google Drive أولاً.');
      return null;
    }

    setExtracting(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/extract-drive-preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          driveUrl: rawUrl.trim(),
          watermarkText: settingsForm.storeName || 'متجر أستاذ أسامة إبراهيم',
        }),
      });

      const rawText = await res.text();
      let data: {
        error?: string;
        driveFileId?: string;
        totalPages?: number;
        pages?: string[];
        coverDataUrl?: string;
        fallbackPdfBase64?: string;
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }

      if (res.ok && data.fallbackPdfBase64) {
        const watermark = settingsForm.storeName || 'متجر أستاذ أسامة إبراهيم';
        const localResult = await renderBase64PdfPreviewInBrowser(data.fallbackPdfBase64, watermark);
        const resolvedCover =
          localResult.coverDataUrl || (await compressImageSourceToCover(localResult.pages[0]));
        setExtractedPages(localResult.pages);
        setCoverUrl((prev) =>
          !prev || prev.startsWith('/src/assets/images/cover_') ? resolvedCover : prev
        );
        if (localResult.totalPages) setPageCount(String(localResult.totalPages));
        if (data.driveFileId) setDriveFileId(data.driveFileId);
        return {
          pages: localResult.pages,
          totalPages: localResult.totalPages || localResult.pages.length,
          driveFileId: data.driveFileId || '',
          coverDataUrl: resolvedCover,
        };
      }

      if (!res.ok || !data.pages?.length) {
        const errText =
          data.error ||
          (res.status === 404
            ? 'خدمة استخراج Google Drive غير مفعّلة على الخادم الحالي. تأكد من رفع التحديث الأخير إلى Vercel أو استخدم زر «رفع PDF محلي».'
            : `تعذر استخراج الصفحات من Google Drive (رمز ${res.status}).`);
        setExtractError(errText);
        setFormError(errText);
        return null;
      }

      const resolvedCover = data.coverDataUrl || (await compressImageSourceToCover(data.pages[0]));
      setExtractedPages(data.pages);
      setCoverUrl((prev) =>
        !prev || prev.startsWith('/src/assets/images/cover_') ? resolvedCover : prev
      );
      if (data.totalPages) setPageCount(String(data.totalPages));
      if (data.driveFileId) setDriveFileId(data.driveFileId);
      return {
        pages: data.pages,
        totalPages: data.totalPages || data.pages.length,
        driveFileId: data.driveFileId || '',
        coverDataUrl: resolvedCover,
      };
    } catch {
      const msg = 'حدث خطأ أثناء الاتصال بالخادم لاستخراج الصفحات.';
      setExtractError(msg);
      setFormError(msg);
      return null;
    } finally {
      setExtracting(false);
    }
  };

  const handleExtractDrive = async () => {
    await extractPagesFromDrive(driveUrl);
  };

  const handleUploadPdfFallback = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;

    setExtractError('');
    setFormError('');
    setExtracting(true);
    try {
      const watermark = settingsForm.storeName || 'متجر أستاذ أسامة إبراهيم';
      // Primary: render directly in browser (bypasses Vercel 4.5MB upload limit and works for large PDFs)
      try {
        const localResult = await renderLocalPdfPreviewInBrowser(file, watermark);
        const resolvedCover =
          localResult.coverDataUrl || (await compressImageSourceToCover(localResult.pages[0]));
        setExtractedPages(localResult.pages);
        setCoverUrl((prev) =>
          !prev || prev.startsWith('/src/assets/images/cover_') ? resolvedCover : prev
        );
        if (localResult.totalPages) setPageCount(String(localResult.totalPages));
        return;
      } catch {
        // Fallback to server endpoint if browser PDF rendering encounters an unsupported font/feature
      }

      const idToken = await user.getIdToken();
      const formData = new FormData();
      formData.append('pdf', file);
      formData.append('watermarkText', watermark);

      const res = await fetch('/api/extract-upload-preview', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        body: formData,
      });
      const rawText = await res.text();
      let data: {
        error?: string;
        totalPages?: number;
        pages?: string[];
        coverDataUrl?: string;
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }

      if (!res.ok || !data.pages?.length) {
        const msg = data.error || 'تعذر معالجة ملف PDF المرفوع.';
        setExtractError(msg);
        setFormError(msg);
        return;
      }

      const resolvedCover = data.coverDataUrl || (await compressImageSourceToCover(data.pages[0]));
      setExtractedPages(data.pages);
      setCoverUrl((prev) =>
        !prev || prev.startsWith('/src/assets/images/cover_') ? resolvedCover : prev
      );
      if (data.totalPages) setPageCount(String(data.totalPages));
    } catch {
      const msg = 'تعذر رفع ملف PDF واستخراج صفحاته.';
      setExtractError(msg);
      setFormError(msg);
    } finally {
      setExtracting(false);
    }
  };

  const handleCustomCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError('');
    try {
      const objectUrl = URL.createObjectURL(file);
      try {
        const compressed = await compressImageSourceToCover(objectUrl);
        setCoverUrl(compressed);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      setFormError('تعذر قراءة صورة الغلاف المختارة.');
    }
  };

  const handleUseFirstPageAsCover = async () => {
    setFormError('');
    if (extractedPages.length > 0) {
      try {
        const compressed = await compressImageSourceToCover(extractedPages[0]);
        setCoverUrl(compressed);
      } catch {
        setFormError('تعذر تجهيز الغلاف من الصفحة الأولى.');
      }
      return;
    }
    if (editingNoteId) {
      try {
        const p1Snap = await getDoc(doc(db, 'notes', editingNoteId, 'previewPages', 'page_1'));
        if (p1Snap.exists()) {
          const p1Data = p1Snap.data() as { imageDataUrl?: string };
          if (p1Data.imageDataUrl) {
            const compressed = await compressImageSourceToCover(p1Data.imageDataUrl);
            setCoverUrl(compressed);
            return;
          }
        }
        setFormError('لم يتم العثور على الصفحة الأولى لهذه المذكرة.');
      } catch {
        setFormError('تعذر جلب الصفحة الأولى من المذكرة.');
      }
    }
  };

  const handleEditNote = async (note: StudyNote) => {
    setEditingNoteId(note.id);
    setTitle(note.title);
    setGrade(normalizeGradeLabel(note.grade));
    setSemester(note.semester || 'both');
    setSubject(note.subject);
    setIsCustomSubject(false);
    setDescription(note.description || '');
    setPrice(String(note.price));
    setOriginalPrice(note.originalPrice ? String(note.originalPrice) : '');
    setPageCount(String(note.pageCount));
    setCoverUrl(note.coverUrl || '');
    setIsPublished(note.isPublished);
    setExtractedPages([]);
    setExtractError('');
    setFormError('');
    setNoteStatusMsg('');
    setLastSavedNote(null);

    try {
      const secretSnap = await getDoc(doc(db, 'noteSecrets', note.id));
      if (secretSnap.exists()) {
        const sData = secretSnap.data() as { driveUrl?: string; driveFileId?: string };
        setDriveUrl(sData.driveUrl || '');
        setDriveFileId(sData.driveFileId || '');
      } else {
        setDriveUrl('');
        setDriveFileId('');
      }
    } catch {
      setDriveUrl('');
      setDriveFileId('');
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerifiedAdmin) return;

    const cleanTitle = title.trim().slice(0, FIELD_LIMITS.titleMax);
    const cleanGrade = grade.trim().slice(0, FIELD_LIMITS.gradeMax);
    const cleanSubject = subject.trim().slice(0, FIELD_LIMITS.subjectMax);
    const cleanDesc = description.trim().slice(0, FIELD_LIMITS.descriptionMax);
    const cleanDriveUrl = driveUrl.trim().slice(0, FIELD_LIMITS.driveUrlMax);
    const numPrice = Math.max(0, Number(price) || 0);
    const numOrigPrice = originalPrice ? Math.max(0, Number(originalPrice) || 0) : 0;
    let numPages = Math.max(1, Math.min(5000, Math.round(Number(pageCount) || 1)));

    setFormError('');
    setNoteStatusMsg('');

    if (cleanTitle.length < 2 || cleanGrade.length < 2 || cleanSubject.length < 2) {
      setFormError('يرجى إدخال عنوان المذكرة والصف الدراسي والمادة.');
      return;
    }

    // Auto-extract if the seller pasted a Drive link and clicked Save directly
    let activePages = extractedPages;
    let activeDriveFileId = driveFileId;
    let activeCoverUrl = coverUrl;
    if (!editingNoteId && activePages.length === 0) {
      if (cleanDriveUrl) {
        const result = await extractPagesFromDrive(cleanDriveUrl);
        if (!result) return;
        activePages = result.pages;
        activeDriveFileId = result.driveFileId;
        if (!activeCoverUrl || activeCoverUrl.startsWith('/src/assets/images/cover_')) {
          activeCoverUrl = result.coverDataUrl;
        }
        if (result.totalPages) numPages = Math.max(1, Math.min(5000, result.totalPages));
      } else {
        setFormError('يرجى لصق رابط Google Drive أو رفع ملف PDF أولاً لاستخراج الـ 7 صفحات.');
        return;
      }
    } else if (
      (!activeCoverUrl || activeCoverUrl.startsWith('/src/assets/images/cover_')) &&
      activePages.length > 0
    ) {
      activeCoverUrl = await compressImageSourceToCover(activePages[0]);
    }

    if (numPrice === 0 && !cleanDriveUrl) {
      setFormError('للمذكرات المجانية (السعر 0)، يرجى وضع رابط Google Drive ليتمكن الطلاب من تحميل الملف.');
      return;
    }

    setSavingNote(true);

    const noteId = editingNoteId || `note_${Date.now()}`;
    // If paid and total pages < 14, only expose half the pages in preview so at least half stays protected
    const maxAllowedPreview =
      numPrice === 0
        ? FIELD_LIMITS.maxPreviewPages
        : numPages < 14
        ? Math.max(1, Math.floor(numPages / 2))
        : FIELD_LIMITS.maxPreviewPages;

    const previewCount =
      activePages.length > 0
        ? Math.min(activePages.length, maxAllowedPreview)
        : Math.min(
            adminNotes.find((n) => n.id === noteId)?.previewCount || maxAllowedPreview,
            maxAllowedPreview
          );

    const finalCoverUrl = (activeCoverUrl || COVER_PRESETS[0].url).trim().slice(0, FIELD_LIMITS.coverUrlMax);
    const freeDownloadUrl = numPrice === 0 ? cleanDriveUrl : '';

    try {
      const batch = writeBatch(db);
      const noteRef = doc(db, 'notes', noteId);
      const basePayload = {
        title: cleanTitle,
        grade: cleanGrade,
        semester,
        subject: cleanSubject,
        description: cleanDesc,
        price: numPrice,
        originalPrice: numOrigPrice > numPrice ? numOrigPrice : 0,
        pageCount: numPages,
        previewCount,
        coverUrl: finalCoverUrl,
        isPublished,
        hasDriveSource: Boolean(cleanDriveUrl),
        freeDownloadUrl,
        updatedAt: serverTimestamp(),
      };

      if (editingNoteId) {
        batch.update(noteRef, basePayload);
      } else {
        batch.set(noteRef, {
          ...basePayload,
          ownerUid: user.uid,
          createdAt: serverTimestamp(),
        });
      }

      if (activePages.length > 0) {
        const pagesToSave = activePages.slice(0, previewCount);
        pagesToSave.forEach((imgDataUrl, idx) => {
          const pageRef = doc(db, 'notes', noteId, 'previewPages', `page_${idx + 1}`);
          batch.set(pageRef, {
            pageNumber: idx + 1,
            imageDataUrl: imgDataUrl,
            updatedAt: serverTimestamp(),
          });
        });
      }

      for (let extra = previewCount + 1; extra <= FIELD_LIMITS.maxPreviewPages; extra++) {
        batch.delete(doc(db, 'notes', noteId, 'previewPages', `page_${extra}`));
      }

      const secretRef = doc(db, 'noteSecrets', noteId);
      batch.set(secretRef, {
        driveUrl: cleanDriveUrl,
        driveFileId: activeDriveFileId.slice(0, 150),
        ownerUid: user.uid,
        updatedAt: serverTimestamp(),
      });

      if (!editingNoteId) {
        batch.set(doc(db, 'noteStats', noteId), {
          downloadCount: 0,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();

      const savedNoteObj: StudyNote = {
        id: noteId,
        title: cleanTitle,
        grade: cleanGrade,
        semester,
        subject: cleanSubject,
        description: cleanDesc,
        price: numPrice,
        ...(numOrigPrice > numPrice ? { originalPrice: numOrigPrice } : {}),
        pageCount: numPages,
        previewCount,
        coverUrl: finalCoverUrl,
        isPublished,
        hasDriveSource: Boolean(cleanDriveUrl),
        freeDownloadUrl,
        ownerUid: user.uid,
      };

      resetNoteForm(true);
      setLastSavedNote(savedNoteObj);
      setNoteStatusMsg(
        editingNoteId
          ? 'تم تحديث المذكرة بنجاح مع إبقاء رابط Google Drive مخفياً عن الزوار.'
          : 'تم نشر المذكرة وحفظ صفحات المعاينة السبع بنجاح.'
      );
      await loadAdminNotes();
      onNotesChanged();
    } catch (err) {
      setFormError('تعذر حفظ المذكرة في قاعدة البيانات. تحقق من الصلاحيات وحاول مجدداً.');
      handleFirestoreError(err, OperationType.WRITE, `notes/${noteId}`);
    } finally {
      setSavingNote(false);
    }
  };

  const handleTogglePublish = async (note: StudyNote) => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'notes', note.id), {
        isPublished: !note.isPublished,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await loadAdminNotes();
      onNotesChanged();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notes/${note.id}`);
    }
  };

  const handleDeleteNote = async (note: StudyNote) => {
    try {
      const batch = writeBatch(db);
      for (let i = 1; i <= 7; i++) {
        batch.delete(doc(db, 'notes', note.id, 'previewPages', `page_${i}`));
      }
      batch.delete(doc(db, 'noteSecrets', note.id));
      batch.delete(doc(db, 'noteStats', note.id));
      batch.delete(doc(db, 'notes', note.id));
      await batch.commit();
      if (editingNoteId === note.id) resetNoteForm();
      await loadAdminNotes();
      onNotesChanged();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `notes/${note.id}`);
    }
  };

  const handleSeedSamplesToDb = async () => {
    if (!user || !isVerifiedAdmin) return;
    setSeedingSamples(true);
    try {
      for (const sample of SAMPLE_NOTES) {
        const batch = writeBatch(db);
        const noteRef = doc(db, 'notes', sample.id);
        batch.set(noteRef, {
          title: sample.title,
          grade: sample.grade,
          subject: sample.subject,
          description: sample.description,
          price: sample.price,
          ...(sample.originalPrice ? { originalPrice: sample.originalPrice } : {}),
          pageCount: sample.pageCount,
          previewCount: 7,
          coverUrl: sample.coverUrl,
          isPublished: true,
          hasDriveSource: false,
          ownerUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        (sample.samplePages || []).slice(0, 7).forEach((svgUrl, idx) => {
          batch.set(doc(db, 'notes', sample.id, 'previewPages', `page_${idx + 1}`), {
            pageNumber: idx + 1,
            imageDataUrl: svgUrl,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
      await loadAdminNotes();
      onNotesChanged();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'notes');
    } finally {
      setSeedingSamples(false);
    }
  };

  const persistStoreSettings = async (
    nextSettings: StoreSettings,
    targetFeedback: 'settings' | 'stages'
  ) => {
    if (!isVerifiedAdmin) return;

    const cleanPhone = nextSettings.whatsappNumber.replace(/[^0-9]/g, '');
    if (!WHATSAPP_PATTERN.test(cleanPhone)) {
      const msg =
        'يرجى إدخال رقم واتساب دولي صحيح بالأرقام فقط (8 إلى 20 رقماً، مثال: 966541334071).';
      if (targetFeedback === 'settings') setSettingsStatusMsg(msg);
      else setStagesStatusMsg(msg);
      return;
    }

    const payload: StoreSettings = {
      storeName: nextSettings.storeName.trim().slice(0, FIELD_LIMITS.storeNameMax) || 'مكتبة المذكرات',
      tagline: nextSettings.tagline.trim().slice(0, FIELD_LIMITS.taglineMax),
      tiktokHandle: nextSettings.tiktokHandle.trim().slice(0, FIELD_LIMITS.tiktokHandleMax),
      whatsappNumber: cleanPhone,
      currency: nextSettings.currency.trim().slice(0, FIELD_LIMITS.currencyMax) || 'ر.س',
      transferTitle:
        nextSettings.transferTitle.trim().slice(0, FIELD_LIMITS.transferTitleMax) ||
        'واتساب مباشر',
      transferInstructions: nextSettings.transferInstructions
        .trim()
        .slice(0, FIELD_LIMITS.transferInstructionsMax),
      transferAccountNumber: nextSettings.transferAccountNumber
        .trim()
        .slice(0, FIELD_LIMITS.transferAccountMax),
      transferAccountName: nextSettings.transferAccountName
        .trim()
        .slice(0, FIELD_LIMITS.transferAccountNameMax),
      closedStages: Array.from(new Set(nextSettings.closedStages || [])).slice(0, 10),
      closedGrades: Array.from(new Set(nextSettings.closedGrades || [])).slice(0, 25),
      closedStageMessage: (nextSettings.closedStageMessage || '')
        .trim()
        .slice(0, FIELD_LIMITS.closedStageMessageMax),
      isStoreClosed: Boolean(nextSettings.isStoreClosed),
      closedStoreMessage:
        (nextSettings.closedStoreMessage || '')
          .trim()
          .slice(0, FIELD_LIMITS.closedStoreMessageMax) || 'الموقع مغلق مؤقتاً للتحديث، نعود قريباً.',
      closedSemesters: Array.from(new Set(nextSettings.closedSemesters || [])).slice(0, 5),
      closedSubjects: Array.from(
        new Set((nextSettings.closedSubjects || []).map((s) => s.trim()).filter(Boolean))
      ).slice(0, 50),
      bundlePromoMode: nextSettings.bundlePromoMode || 'tiered',
      tier2Percent: Math.max(0, Math.min(90, Math.round(Number(nextSettings.tier2Percent ?? 15)))),
      tier3Percent: Math.max(0, Math.min(90, Math.round(Number(nextSettings.tier3Percent ?? 30)))),
      tier4Percent: Math.max(0, Math.min(90, Math.round(Number(nextSettings.tier4Percent ?? 40)))),
      flatBundlePercent: Math.max(
        0,
        Math.min(90, Math.round(Number(nextSettings.flatBundlePercent ?? 30)))
      ),
      fullGradeBundlePercent: Math.max(
        0,
        Math.min(90, Math.round(Number(nextSettings.fullGradeBundlePercent ?? 35)))
      ),
    };

    setSavingSettings(true);
    setSettingsStatusMsg('');
    setStagesStatusMsg('');
    try {
      await setDoc(doc(db, 'storeSettings', 'main'), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      setSettingsForm(payload);
      onSettingsUpdated(payload);
      if (targetFeedback === 'settings') {
        setSettingsStatusMsg(
          payload.isStoreClosed
            ? 'تم قفل المتجر مؤقتاً للزوار وحفظ الإعدادات بنجاح.'
            : 'تم حفظ الإعدادات وحالة المتجر بنجاح.'
        );
      } else {
        setStagesStatusMsg('تم تحديث حالة فتح وغلق الفصول والمراحل والأقسام والمواد فوراً.');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'storeSettings/main');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistStoreSettings(settingsForm, 'settings');
  };

  const handleToggleStoreClosed = async () => {
    await persistStoreSettings(
      {
        ...settingsForm,
        isStoreClosed: !settingsForm.isStoreClosed,
      },
      'settings'
    );
  };

  const handleToggleSemester = (semesterId: 'first' | 'second') => {
    const current = settingsForm.closedSemesters || [];
    const nextClosedSemesters = current.includes(semesterId)
      ? current.filter((id) => id !== semesterId)
      : [...current, semesterId];
    setSettingsForm({ ...settingsForm, closedSemesters: nextClosedSemesters });
    setStagesStatusMsg('');
  };

  const handleToggleStage = (stageId: StageId) => {
    const currentlyClosed = settingsForm.closedStages.includes(stageId);
    const nextClosedStages = currentlyClosed
      ? settingsForm.closedStages.filter((id) => id !== stageId)
      : [...settingsForm.closedStages, stageId];
    setSettingsForm({ ...settingsForm, closedStages: nextClosedStages });
    setStagesStatusMsg('');
  };

  const handleToggleGrade = (gradeLabel: string) => {
    const currentlyClosed = settingsForm.closedGrades.includes(gradeLabel);
    const nextClosedGrades = currentlyClosed
      ? settingsForm.closedGrades.filter((g) => g !== gradeLabel)
      : [...settingsForm.closedGrades, gradeLabel];
    setSettingsForm({ ...settingsForm, closedGrades: nextClosedGrades });
    setStagesStatusMsg('');
  };

  const handleToggleSubject = (subjectName: string) => {
    const clean = subjectName.trim();
    if (!clean) return;
    const current = settingsForm.closedSubjects || [];
    const nextClosedSubjects = current.includes(clean)
      ? current.filter((s) => s !== clean)
      : [...current, clean];
    setSettingsForm({ ...settingsForm, closedSubjects: nextClosedSubjects });
    setStagesStatusMsg('');
  };

  const handleAddAndCloseSubject = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newClosedSubject.trim().slice(0, FIELD_LIMITS.subjectMax);
    if (!clean) return;
    const current = settingsForm.closedSubjects || [];
    if (!current.includes(clean)) {
      setSettingsForm({
        ...settingsForm,
        closedSubjects: [...current, clean],
      });
    }
    setNewClosedSubject('');
    setStagesStatusMsg('');
  };

  const handleOpenPrimaryToSecondSec = () => {
    setSettingsForm({
      ...settingsForm,
      closedStages: [],
      closedGrades: ['الصف الثالث الثانوي'],
    });
    setStagesStatusMsg('');
  };

  const handleOpenAllStagesAndGrades = () => {
    setSettingsForm({
      ...settingsForm,
      closedStages: [],
      closedGrades: [],
      closedSemesters: [],
      closedSubjects: [],
    });
    setStagesStatusMsg('');
  };

  const handleOpenCreateCodeForNote = (noteId: string) => {
    setSelectedCodeNoteIds([noteId]);
    setCodeFormError('');
    setLatestCreatedCode(null);
    setActiveTab('codes');
  };

  const handleToggleCodeNoteSelection = (noteId: string) => {
    setCodeFormError('');
    setSelectedCodeNoteIds((prev) =>
      prev.includes(noteId)
        ? prev.filter((id) => id !== noteId)
        : prev.length >= 30
        ? prev
        : [...prev, noteId]
    );
  };

  const handleCreateDownloadCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerifiedAdmin) return;
    setCodeFormError('');

    const targetNotes = adminNotes.filter((n) => selectedCodeNoteIds.includes(n.id));
    if (targetNotes.length === 0) {
      setCodeFormError('يرجى اختيار مذكرة واحدة على الأقل.');
      return;
    }

    setCreatingCode(true);
    try {
      const resolvedItems = await Promise.all(
        targetNotes.map(async (targetNote) => {
          const secretSnap = await getDoc(doc(db, 'noteSecrets', targetNote.id));
          const secretDriveUrl = secretSnap.exists()
            ? String((secretSnap.data() as { driveUrl?: string }).driveUrl || '').trim()
            : '';
          const resolvedDriveUrl = secretDriveUrl || (targetNote.freeDownloadUrl || '').trim();
          return {
            noteId: targetNote.id,
            noteTitle: targetNote.title.trim().slice(0, 120),
            driveUrl: resolvedDriveUrl.slice(0, FIELD_LIMITS.driveUrlMax),
          };
        })
      );

      const missingDrive = resolvedItems.find(
        (it) => !/^https:\/\/(drive|docs)\.google\.com\//i.test(it.driveUrl)
      );
      if (missingDrive) {
        setCodeFormError(
          `المذكرة «${missingDrive.noteTitle}» لا تحتوي على رابط Google Drive محفوظ بعد. افتح تعديلها وأضف الرابط أولاً.`
        );
        return;
      }

      const rawCode = generateSimpleDownloadCode(8);
      const hours = Math.max(1, Number(codeExpiryHours) || 24);
      const expiresAtMs = Date.now() + hours * 60 * 60 * 1000;
      const cleanBuyer = codeBuyerLabel.trim().slice(0, 80);

      const isBundle = resolvedItems.length > 1;
      const summaryTitle = isBundle
        ? `باقة (${resolvedItems.length} مذكرات): ${resolvedItems.map((i) => i.noteTitle).join(' + ')}`.slice(
            0,
            120
          )
        : resolvedItems[0].noteTitle;
      const primaryNoteId = isBundle ? 'bundle' : resolvedItems[0].noteId;
      const primaryDriveUrl = resolvedItems[0].driveUrl;

      await setDoc(doc(db, 'downloadCodes', rawCode), {
        noteId: primaryNoteId,
        noteTitle: summaryTitle,
        ...(cleanBuyer ? { buyerLabel: cleanBuyer } : {}),
        driveUrl: primaryDriveUrl,
        ...(isBundle ? { items: resolvedItems, redeemedIndices: [] } : {}),
        isRevoked: false,
        usedCount: 0,
        expiresAt: Timestamp.fromMillis(expiresAtMs),
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const created: DownloadCodeItem = {
        code: rawCode,
        noteId: primaryNoteId,
        noteTitle: summaryTitle,
        buyerLabel: cleanBuyer,
        driveUrl: primaryDriveUrl,
        ...(isBundle ? { items: resolvedItems, redeemedIndices: [] } : {}),
        isRevoked: false,
        usedCount: 0,
        expiresAtMs,
        ownerUid: user.uid,
      };
      setLatestCreatedCode(created);
      setCodeBuyerLabel('');
      await loadDownloadCodes();
    } catch (err) {
      setCodeFormError('تعذر إنشاء كود التحميل. تأكد من صلاحية الحساب وحاول مجدداً.');
      handleFirestoreError(err, OperationType.WRITE, 'downloadCodes');
    } finally {
      setCreatingCode(false);
    }
  };

  const handleToggleCodeRevoke = async (item: DownloadCodeItem) => {
    try {
      const nextRevoked = !item.isRevoked;
      const updatePayload: Record<string, unknown> = {
        isRevoked: nextRevoked,
        updatedAt: serverTimestamp(),
      };
      if (!nextRevoked && item.items && item.items.length > 1) {
        updatePayload.redeemedIndices = [];
      }
      // If re-enabling an expired or near-expiry code, extend validity by 24 hours automatically
      if (!nextRevoked && item.expiresAtMs <= Date.now() + 60 * 60 * 1000) {
        updatePayload.expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
      }
      await updateDoc(doc(db, 'downloadCodes', item.code), updatePayload);
      await loadDownloadCodes();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `downloadCodes/${item.code}`);
    }
  };

  const handleDeleteDownloadCode = async (code: string) => {
    try {
      await deleteDoc(doc(db, 'downloadCodes', code));
      if (latestCreatedCode?.code === code) setLatestCreatedCode(null);
      await loadDownloadCodes();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `downloadCodes/${code}`);
    }
  };

  const copyCodeText = async (tag: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCodeTag(tag);
      setTimeout(() => setCopiedCodeTag(''), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const handleToggleDeviceExclusion = () => {
    const next = !deviceExcluded;
    setDeviceExcludedFromAnalytics(next);
    setDeviceExcluded(next);
    setAnalyticsStatusMsg(
      next
        ? 'تم تفعيل استثناء هذا الجهاز: لن تُحتسب زياراتك أو فتحاتك للمذكرات.'
        : 'تم إيقاف استثناء هذا الجهاز مؤقتاً للاختبار (ستُحتسب زياراته كزائر عادي).'
    );
  };

  const handleCopyNotrackLink = async () => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/?notrack=1`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedNotrackLink(true);
      setTimeout(() => setCopiedNotrackLink(false), 2500);
    } catch {
      // Clipboard blocked
    }
  };

  const handleResetAnalytics = async () => {
    if (!isVerifiedAdmin) return;
    setResettingAnalytics(true);
    setAnalyticsStatusMsg('');
    try {
      await setDoc(doc(db, 'storeAnalytics', 'main'), {
        visitCount: 0,
        uniqueVisitorCount: 0,
        updatedAt: serverTimestamp(),
      });

      const statsSnap = await getDocs(query(collection(db, 'noteStats'), limit(200)));
      if (!statsSnap.empty) {
        const batch = writeBatch(db);
        statsSnap.docs.forEach((d) => {
          batch.set(d.ref, {
            downloadCount: 0,
            viewCount: 0,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }

      setStoreAnalytics({ visitCount: 0, uniqueVisitorCount: 0, updatedAtMs: Date.now() });
      setNoteDownloadCounts({});
      setNoteViewCounts({});
      setConfirmResetAnalytics(false);
      setAnalyticsStatusMsg('تم تصفير عدادات الدخول والمشاهدات والتحميلات بنجاح.');
    } catch (err) {
      setAnalyticsStatusMsg('تعذر تصفير العدادات. تأكد من صلاحيات الإدارة.');
      handleFirestoreError(err, OperationType.WRITE, 'storeAnalytics/main');
    } finally {
      setResettingAnalytics(false);
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-20 text-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#0F5C4D] mx-auto mb-3" />
        <p className="text-sm text-[#5C5A54]">جارٍ التحقق من الجلسة...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-md mx-auto px-6 py-20">
        <div className="bg-white border border-[#E5E3DC] rounded-xl p-8 text-center">
          <div className="w-12 h-12 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto mb-4">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-[#141413] mb-2">لوحة تحكم البائع</h2>
          <p className="text-sm text-[#5C5A54] leading-relaxed mb-6">
            سجّل دخولك بحساب Google المعتمد لإضافة المذكرات وروابط Google Drive والتحكم في فتح وغلق المراحل والصفوف.
          </p>
          {authError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
              {authError}
            </p>
          )}
          <button
            type="button"
            onClick={handleGoogleLogin}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm font-semibold rounded-lg transition-colors"
          >
            <LogIn className="w-4 h-4" />
            <span>تسجيل الدخول بحساب Google</span>
          </button>
        </div>
      </div>
    );
  }

  if (!isVerifiedAdmin) {
    return (
      <div className="max-w-md mx-auto px-6 py-20">
        <div className="bg-white border border-[#E5E3DC] rounded-xl p-8 text-center">
          <h2 className="text-lg font-bold text-[#141413] mb-2">حساب غير مخول للإدارة</h2>
          <p className="text-sm text-[#5C5A54] mb-6">
            أنت مسجل حالياً بالبريد <span className="font-mono-num">{user.email}</span>. لوحة الإدارة مخصصة لصاحب المتجر فقط.
          </p>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#141413] text-white text-sm font-medium rounded-lg hover:bg-[#2A2926] transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Admin Subheader */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#E5E3DC]">
        <div>
          <h1 className="text-2xl font-bold text-[#141413]">لوحة إدارة المذكرات والأقسام</h1>
          <p className="text-sm text-[#5C5A54] mt-1">
            أضف مذكراتك وتحكم في فتح وغلق الفصول الدراسية والمراحل والصفوف والمواد وقسم الكادر التعليمي أو قفل الموقع مؤقتاً.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#F2EFE9] rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('notes')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'notes'
                  ? 'bg-white text-[#141413] shadow-sm'
                  : 'text-[#5C5A54] hover:text-[#141413]'
              }`}
            >
              إدارة المذكرات
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('codes')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'codes'
                  ? 'bg-white text-[#141413] shadow-sm'
                  : 'text-[#5C5A54] hover:text-[#141413]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>أكواد التحميل</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('stages')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'stages'
                  ? 'bg-white text-[#141413] shadow-sm'
                  : 'text-[#5C5A54] hover:text-[#141413]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>فتح وغلق الأقسام</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('analytics');
                loadAnalytics();
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'analytics'
                  ? 'bg-white text-[#141413] shadow-sm'
                  : 'text-[#5C5A54] hover:text-[#141413]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>الإحصائيات</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'bg-white text-[#141413] shadow-sm'
                  : 'text-[#5C5A54] hover:text-[#141413]'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>الإعدادات وقفل الموقع</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenStorefront}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#141413] hover:bg-[#F2EFE9] border border-[#E5E3DC] bg-white rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Store className="w-3.5 h-3.5" />
            <span>العودة للمتجر</span>
          </button>

          <button
            type="button"
            onClick={() => signOut(auth)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#5C5A54] hover:text-[#141413] border border-[#E5E3DC] bg-white rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>خروج</span>
          </button>
        </div>
      </div>

      {activeTab === 'notes' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Add / Edit Note Form */}
          <form
            onSubmit={handleSaveNote}
            className="lg:col-span-5 bg-white border border-[#E5E3DC] rounded-xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#E5E3DC]">
              <h2 className="text-base font-bold text-[#141413]">
                {editingNoteId ? 'تعديل المذكرة' : 'إضافة مذكرة جديدة'}
              </h2>
              {editingNoteId && (
                <button
                  type="button"
                  onClick={() => resetNoteForm()}
                  className="text-xs font-semibold text-[#0F5C4D] hover:underline"
                >
                  إلغاء التعديل
                </button>
              )}
            </div>

            {/* Google Drive Extractor Box */}
            <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#141413] inline-flex items-center gap-1.5">
                  <Link2 className="w-4 h-4 text-[#0F5C4D]" />
                  <span>رابط ملف PDF من Google Drive (سري)</span>
                </span>
              </div>

              <input
                type="url"
                value={driveUrl}
                onChange={(e) => setDriveUrl(e.target.value)}
                maxLength={FIELD_LIMITS.driveUrlMax}
                placeholder="https://drive.google.com/file/d/..."
                dir="ltr"
                className="w-full px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-xs text-[#141413] font-mono-num focus:outline-none focus:border-[#0F5C4D]"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExtractDrive}
                  disabled={extracting}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {extracting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>استخراج 7 صفحات كصور</span>
                </button>

                <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0">
                  <FileUp className="w-3.5 h-3.5 text-[#5C5A54]" />
                  <span>أو رفع PDF محلي</span>
                  <input
                    type="file"
                    accept="application/pdf"
                    onChange={handleUploadPdfFallback}
                    className="sr-only"
                  />
                </label>
              </div>

              <p className="text-[11px] text-[#5C5A54] leading-relaxed">
                اجعل مشاركة الملف في Drive: «أي شخص لديه الرابط». سيتم استخراج أول 7 صفحات كصور بعلامة مائية تلقائياً.
              </p>

              {extractError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-2.5">
                  {extractError}
                </p>
              )}

              {extractedPages.length > 0 && (
                <div className="pt-2">
                  <div className="text-xs font-semibold text-[#0F5C4D] mb-2">
                    تم تجهيز {extractedPages.length} صفحات معاينة محمية:
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {extractedPages.map((src, i) => (
                      <div
                        key={i}
                        className="aspect-[3/4] rounded border border-[#E5E3DC] overflow-hidden bg-white"
                      >
                        <img
                          src={src}
                          alt={`معاينة ${i + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Metadata Fields */}
            <div className="space-y-3.5">
              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">عنوان المذكرة</span>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.titleMax}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثال: مذكرة اللغة العربية الشاملة"
                  className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">الفصل الدراسي</span>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(e.target.value as SemesterId)}
                    className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm bg-white focus:outline-none focus:border-[#0F5C4D]"
                  >
                    {SEMESTERS.map((sem) => (
                      <option key={sem.id} value={sem.id}>
                        {sem.label}
                      </option>
                    ))}
                    <option value="both">الفصلان الأول والثاني (أو عام)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">المرحلة والصف / القسم</span>
                  <select
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm bg-white focus:outline-none focus:border-[#0F5C4D]"
                  >
                    {EDUCATION_STAGES.map((stage) => (
                      <optgroup key={stage.id} label={stage.label}>
                        {stage.grades.map((g) => (
                          <option key={g} value={g}>
                            {g} {isGradeOpen(g, settings) ? '' : '(مغلق)'}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
              </div>

              {(() => {
                const subjectOptions = Array.from(
                  new Set([
                    ...DEFAULT_SUBJECTS,
                    ...adminNotes.map((n) => n.subject.trim()).filter(Boolean),
                  ])
                );
                const selectedDropdownValue =
                  subjectOptions.includes(subject) && !isCustomSubject ? subject : '__custom__';
                return (
                  <div className="space-y-2">
                    <label className="block">
                      <span className="block text-xs font-semibold text-[#141413] mb-1">المادة</span>
                      <select
                        value={selectedDropdownValue}
                        onChange={(e) => {
                          if (e.target.value === '__custom__') {
                            setIsCustomSubject(true);
                            if (subjectOptions.includes(subject)) setSubject('');
                          } else {
                            setIsCustomSubject(false);
                            setSubject(e.target.value);
                          }
                        }}
                        className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm bg-white focus:outline-none focus:border-[#0F5C4D]"
                      >
                        {subjectOptions.map((subj) => (
                          <option key={subj} value={subj}>
                            {subj}
                          </option>
                        ))}
                        <option value="__custom__">أخرى (كتابة اسم مادة)...</option>
                      </select>
                    </label>
                    {selectedDropdownValue === '__custom__' && (
                      <input
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.subjectMax}
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder="اكتب اسم المادة أو التخصص..."
                        className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                      />
                    )}
                  </div>
                );
              })()}

              <div className="grid grid-cols-3 gap-3">
                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">
                    السعر ({settingsForm.currency})
                  </span>
                  <input
                    type="number"
                    min={0}
                    required
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                  />
                </label>

                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">قبل الخصم</span>
                  <input
                    type="number"
                    min={0}
                    value={originalPrice}
                    onChange={(e) => setOriginalPrice(e.target.value)}
                    placeholder="اختياري"
                    className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                  />
                </label>

                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">عدد الصفحات</span>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    required
                    value={pageCount}
                    onChange={(e) => setPageCount(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                  />
                </label>
              </div>

              {Number(price) === 0 ? (
                <p className="text-[11px] text-[#0F5C4D] bg-[#0F5C4D]/10 rounded-lg px-3 py-2 font-medium">
                  مذكرة مجانية: تُعرض صفحات المعاينة (حتى 7 صفحات) ويُحمَّل ملف PDF مباشرةً للطلاب بدون الدخول إلى Google Drive، مع احتساب التحميلات في عداد الإدارة فقط.
                </p>
              ) : Number(pageCount) > 0 && Number(pageCount) < 14 ? (
                (() => {
                  const halfPreview = Math.max(1, Math.floor(Number(pageCount) / 2));
                  const countLabel =
                    halfPreview === 1
                      ? 'صفحة واحدة'
                      : halfPreview === 2
                      ? 'صفحتان'
                      : `${halfPreview} صفحات`;
                  return (
                    <p className="text-[11px] text-[#5C5A54] bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg px-3 py-2">
                      حماية الملفات الأقل من 14 صفحة: لأن عدد الصفحات {Number(pageCount)}، ستُعرض {countLabel} فقط في المعاينة (نصف العدد) لحماية بقية المذكرة.
                    </p>
                  );
                })()
              ) : null}

              <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-3.5 space-y-2.5">
                <span className="block text-xs font-semibold text-[#141413]">
                  غلاف المذكرة الذي يظهر في المتجر
                </span>
                <div className="flex items-center gap-3.5">
                  <div className="w-16 h-22 rounded-md border border-[#E5E3DC] bg-white overflow-hidden flex items-center justify-center shrink-0">
                    {coverUrl ? (
                      <img
                        src={coverUrl}
                        alt="معاينة الغلاف"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-[10px] text-[#8E8B82] text-center px-1">
                        تلقائياً من صفحة 1
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-md cursor-pointer transition-colors whitespace-nowrap">
                      <ImagePlus className="w-3.5 h-3.5 text-[#0F5C4D]" />
                      <span>اختيار صورة غلاف مخصصة</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleCustomCoverUpload}
                        className="sr-only"
                      />
                    </label>
                    {(extractedPages.length > 0 || editingNoteId) && (
                      <button
                        type="button"
                        onClick={handleUseFirstPageAsCover}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#5C5A54] hover:text-[#141413] text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
                      >
                        <span>استخدام الصفحة 1 من المذكرة كغلاف</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">وصف المذكرة</span>
                <textarea
                  rows={3}
                  maxLength={FIELD_LIMITS.descriptionMax}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="أهم الدروس والتمارين التي تغطيها المذكرة..."
                  className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                />
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                  className="w-4 h-4 accent-[#0F5C4D]"
                />
                <span className="text-xs font-semibold text-[#141413]">
                  نشر المذكرة فوراً في المتجر للزوار
                </span>
              </label>
            </div>

            {formError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                {formError}
              </p>
            )}

            {noteStatusMsg && (
              <div className="bg-[#0F5C4D]/10 border border-[#0F5C4D]/25 rounded-lg p-3.5 space-y-2.5">
                <p className="text-xs text-[#0F5C4D] font-bold">{noteStatusMsg}</p>
                {lastSavedNote && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPreviewNote(lastSavedNote)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-md transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>فتح ومعاينة المذكرة الآن</span>
                    </button>
                    <button
                      type="button"
                      onClick={onOpenStorefront}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E3DC] hover:bg-[#FAF9F6] text-[#141413] text-xs font-semibold rounded-md transition-colors"
                    >
                      <span>عرض في المتجر</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={savingNote || extracting}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#141413] hover:bg-[#2A2926] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {savingNote || extracting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : editingNoteId ? (
                <Save className="w-4 h-4" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>
                {extracting
                  ? 'جارٍ استخراج الصفحات من الرابط...'
                  : savingNote
                  ? 'جارٍ الحفظ والنشر...'
                  : editingNoteId
                  ? 'حفظ التعديلات'
                  : 'حفظ ونشر المذكرة'}
              </span>
            </button>
          </form>

          {/* Existing Notes List */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-base font-bold text-[#141413]">
                  المذكرات المحفوظة ({adminNotes.length})
                </h2>
                {adminNotes.length > 0 && (
                  <>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F2EFE9] text-[#141413] text-xs font-bold font-mono-num">
                      <Eye className="w-3.5 h-3.5 text-[#5C5A54]" />
                      <span>
                        إجمالي الفتح:{' '}
                        {adminNotes.reduce((sum, n) => sum + (noteViewCounts[n.id] || 0), 0)}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0F5C4D]/10 text-[#0F5C4D] text-xs font-bold font-mono-num">
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        إجمالي التحميلات:{' '}
                        {adminNotes.reduce((sum, n) => sum + (noteDownloadCounts[n.id] || 0), 0)}
                      </span>
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                {adminNotes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      loadAdminNotes();
                      loadAnalytics();
                    }}
                    disabled={loadingNotes || loadingAnalytics}
                    title="تحديث عداد المشاهدات والتحميلات"
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#5C5A54] hover:text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <RotateCcw
                      className={`w-3.5 h-3.5 ${
                        loadingNotes || loadingAnalytics ? 'animate-spin' : ''
                      }`}
                    />
                    <span>تحديث العداد</span>
                  </button>
                )}
                {adminNotes.length === 0 && !loadingNotes && (
                  <button
                    type="button"
                    onClick={handleSeedSamplesToDb}
                    disabled={seedingSamples}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F5C4D]/10 text-[#0F5C4D] hover:bg-[#0F5C4D]/15 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {seedingSamples ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>استيراد المذكرات النموذجية</span>
                  </button>
                )}
              </div>
            </div>

            {loadingNotes ? (
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-10 text-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#0F5C4D] mx-auto mb-2" />
                <p className="text-xs text-[#5C5A54]">جارٍ تحميل قائمة المذكرات...</p>
              </div>
            ) : adminNotes.length === 0 ? (
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-10 text-center">
                <p className="text-sm font-medium text-[#141413] mb-1">لا توجد مذكرات مضافة بعد</p>
                <p className="text-xs text-[#5C5A54]">
                  أضف أول مذكرة عبر لصق رابط Google Drive في النموذج المجاور، أو استورد النماذج الجاهزة للتعديل عليها.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {adminNotes.map((note) => {
                  const gradeCurrentlyOpen = isGradeOpen(note.grade, settings);
                  const downloadCount = noteDownloadCounts[note.id] || 0;
                  const viewCount = noteViewCounts[note.id] || 0;
                  return (
                    <div
                      key={note.id}
                      className="bg-white border border-[#E5E3DC] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <img
                          src={note.coverUrl || COVER_PRESETS[0].url}
                          alt={note.title}
                          referrerPolicy="no-referrer"
                          className="w-12 h-16 rounded-md object-contain bg-[#FAF9F6] border border-[#E5E3DC] shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs text-[#5C5A54] flex flex-wrap items-center gap-1.5">
                            <span>
                              {note.semester === 'first'
                                ? 'فصل ١'
                                : note.semester === 'second'
                                ? 'فصل ٢'
                                : 'فصل ١+٢'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{normalizeGradeLabel(note.grade)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{note.subject}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num">
                              {note.originalPrice && note.originalPrice > note.price && (
                                <span className="line-through text-[#8E8B82] ms-1">
                                  {note.originalPrice}
                                </span>
                              )}
                              {note.price === 0 ? (
                                <span className="text-[#0F5C4D] font-bold">مجانية</span>
                              ) : (
                                <span>
                                  {note.price} {settingsForm.currency}
                                </span>
                              )}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {!note.isPublished
                                ? 'مسودة مخفية'
                                : gradeCurrentlyOpen
                                ? 'منشورة ومفتوحة'
                                : 'المرحلة مغلقة'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F2EFE9] text-[#141413] font-bold font-mono-num">
                              <Eye className="w-3 h-3 text-[#5C5A54]" />
                              <span>{viewCount} فتح</span>
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0F5C4D]/10 text-[#0F5C4D] font-bold font-mono-num">
                              <Download className="w-3 h-3" />
                              <span>{downloadCount} تحميل</span>
                            </span>
                          </div>
                          <h3 className="text-sm font-bold text-[#141413] truncate mt-0.5">
                            {note.title}
                          </h3>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenCreateCodeForNote(note.id)}
                          title="إنشاء كود تحميل بعد التحويل"
                          className="p-2 text-[#0F5C4D] hover:bg-[#0F5C4D]/10 rounded-lg transition-colors"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPreviewNote(note)}
                          title="معاينة المذكرة"
                          className="p-2 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTogglePublish(note)}
                          title={note.isPublished ? 'إخفاء عن المتجر' : 'نشر في المتجر'}
                          className="p-2 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg transition-colors"
                        >
                          {note.isPublished ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Check className="w-4 h-4 text-[#0F5C4D]" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEditNote(note)}
                          title="تعديل"
                          className="p-2 text-[#5C5A54] hover:text-[#0F5C4D] hover:bg-[#F2EFE9] rounded-lg transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(note)}
                          title="حذف"
                          className="p-2 text-[#5C5A54] hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'codes' ? (
        /* Simple Post-Transfer Download Codes Generator & Manager */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form
            onSubmit={handleCreateDownloadCode}
            className="lg:col-span-5 bg-white border border-[#E5E3DC] rounded-xl p-6 space-y-4"
          >
            <div className="pb-3 border-b border-[#E5E3DC]">
              <h2 className="text-base font-bold text-[#141413]">توليد كود تحميل بعد التحويل</h2>
              <p className="text-xs text-[#5C5A54] mt-1">
                يمكنك اختيار مذكرة واحدة أو عدة مذكرات (لطلبات السلة) لإصدار رمز تحميل واحد يحمّل به الطالب كل ما طلبه.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#141413]">
                  اختر المذكرة أو المذكرات ({selectedCodeNoteIds.length} محدد)
                </span>
                {selectedCodeNoteIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedCodeNoteIds([])}
                    className="text-[11px] font-semibold text-[#5C5A54] hover:text-[#141413]"
                  >
                    إلغاء التحديد
                  </button>
                )}
              </div>

              {adminNotes.length > 4 && (
                <input
                  type="search"
                  value={codeSearchTerm}
                  onChange={(e) => setCodeSearchTerm(e.target.value)}
                  placeholder="تصفية المذكرات..."
                  className="w-full px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-xs focus:outline-none focus:border-[#0F5C4D]"
                />
              )}

              <div className="max-h-56 overflow-y-auto border border-[#E5E3DC] rounded-lg divide-y divide-[#F2EFE9] bg-[#FAF9F6]">
                {adminNotes.length === 0 ? (
                  <p className="p-3 text-xs text-[#5C5A54] text-center">
                    لا توجد مذكرات محفوظة بعد
                  </p>
                ) : (
                  adminNotes
                    .filter((n) => {
                      const q = codeSearchTerm.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        n.title.toLowerCase().includes(q) ||
                        normalizeGradeLabel(n.grade).toLowerCase().includes(q) ||
                        n.subject.toLowerCase().includes(q)
                      );
                    })
                    .map((n) => {
                      const checked = selectedCodeNoteIds.includes(n.id);
                      return (
                        <label
                          key={n.id}
                          className={`flex items-start gap-2.5 p-2.5 cursor-pointer transition-colors ${
                            checked ? 'bg-[#0F5C4D]/10' : 'hover:bg-white'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleCodeNoteSelection(n.id)}
                            className="mt-0.5 w-4 h-4 accent-[#0F5C4D] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="block text-xs font-semibold text-[#141413] truncate">
                              {n.title}
                            </span>
                            <span className="block text-[11px] text-[#5C5A54]">
                              {normalizeGradeLabel(n.grade)} · {n.subject}
                              {!n.hasDriveSource ? ' · (بدون رابط Drive)' : ''}
                            </span>
                          </div>
                        </label>
                      );
                    })
                )}
              </div>

              {selectedCodeNoteIds.length > 0 && (() => {
                const chosen = adminNotes.filter((n) => selectedCodeNoteIds.includes(n.id));
                const paidPublishedNotes = adminNotes.filter((n) => n.isPublished && n.price > 0);
                const pricing = calculateCartPricing(chosen, settingsForm, paidPublishedNotes);
                return (
                  <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between text-[#5C5A54]">
                      <span>المختارة ({chosen.length})</span>
                      <span className="font-mono-num">
                        {pricing.catalogSum} {settingsForm.currency}
                      </span>
                    </div>
                    {pricing.hasBundleDiscount && (
                      <div className="flex items-center justify-between text-[#0F5C4D] font-semibold">
                        <span>{pricing.bundleDiscountLabel}</span>
                        <span className="font-mono-num">
                          -{pricing.bundleDiscountAmount} {settingsForm.currency}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between font-bold text-[#141413] pt-1 border-t border-[#E5E3DC]">
                      <span>الإجمالي بعد الخصم</span>
                      <span className="text-[#0F5C4D] font-mono-num">
                        {pricing.finalTotal} {settingsForm.currency}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">
                  اسم الطالب (اختياري)
                </span>
                <input
                  type="text"
                  maxLength={80}
                  value={codeBuyerLabel}
                  onChange={(e) => setCodeBuyerLabel(e.target.value)}
                  placeholder="مثال: أحمد - واتساب"
                  className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-xs focus:outline-none focus:border-[#0F5C4D]"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">مدة الصلاحية</span>
                <select
                  value={codeExpiryHours}
                  onChange={(e) => setCodeExpiryHours(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-xs bg-white focus:outline-none focus:border-[#0F5C4D]"
                >
                  <option value="24">24 ساعة</option>
                  <option value="72">3 أيام</option>
                  <option value="168">7 أيام</option>
                  <option value="720">30 يوماً</option>
                </select>
              </label>
            </div>

            {codeFormError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                {codeFormError}
              </p>
            )}

            <button
              type="submit"
              disabled={creatingCode || selectedCodeNoteIds.length === 0}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {creatingCode ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <KeyRound className="w-4 h-4" />
              )}
              <span>
                {creatingCode
                  ? 'جارٍ إنشاء الكود...'
                  : selectedCodeNoteIds.length > 1
                  ? `توليد كود واحد لـ (${selectedCodeNoteIds.length}) مذكرات`
                  : 'توليد كود تحميل'}
              </span>
            </button>

            {latestCreatedCode && (
              <div className="bg-[#0F5C4D]/10 border border-[#0F5C4D]/25 rounded-xl p-4 space-y-3 text-center">
                <span className="block text-xs font-semibold text-[#0F5C4D]">
                  تم إنشاء الكود بنجاح — أرسله للطالب:
                </span>
                <div
                  dir="ltr"
                  className="text-2xl font-extrabold font-mono-num tracking-widest text-[#141413] bg-white border border-[#E5E3DC] rounded-lg py-2.5 select-all"
                >
                  {formatDownloadCodeDisplay(latestCreatedCode.code)}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      copyCodeText('latest-code', formatDownloadCodeDisplay(latestCreatedCode.code))
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E3DC] hover:bg-[#FAF9F6] text-[#141413] text-xs font-semibold rounded-md"
                  >
                    <Copy className="w-3.5 h-3.5 text-[#0F5C4D]" />
                    <span>{copiedCodeTag === 'latest-code' ? 'تم النسخ ✓' : 'نسخ الكود'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const formatted = formatDownloadCodeDisplay(latestCreatedCode.code);
                      const storeUrl = typeof window !== 'undefined' ? window.location.origin : '';
                      const bundleItems = latestCreatedCode.items;
                      const noteLines =
                        bundleItems && bundleItems.length > 1
                          ? [
                              `المذكرات المشمولة (${bundleItems.length}):`,
                              ...bundleItems.map((it, idx) => `${idx + 1}. ${it.noteTitle}`),
                            ]
                          : [`المذكرة: ${latestCreatedCode.noteTitle}`];
                      const msg = [
                        'تم تأكيد التحويل بنجاح ✅',
                        ...noteLines,
                        `كود التحميل الموحد: ${formatted}`,
                        `افتح المتجر واضغط «لدي كود تحميل» ثم أدخل الكود لتحميل الملفات مباشرة: ${storeUrl}`,
                      ].join('\n');
                      copyCodeText('latest-msg', msg);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-md"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>
                      {copiedCodeTag === 'latest-msg' ? 'تم نسخ الرسالة ✓' : 'نسخ رسالة جاهزة للواتساب'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </form>

          <div className="lg:col-span-7 space-y-4">
            <h2 className="text-base font-bold text-[#141413]">
              الأكواد الصادرة ({downloadCodes.length})
            </h2>

            {loadingCodes ? (
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-10 text-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#0F5C4D] mx-auto mb-2" />
                <p className="text-xs text-[#5C5A54]">جارٍ تحميل الأكواد...</p>
              </div>
            ) : downloadCodes.length === 0 ? (
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-10 text-center">
                <p className="text-sm font-medium text-[#141413] mb-1">لا توجد أكواد صادرة بعد</p>
                <p className="text-xs text-[#5C5A54]">
                  أنشئ أول كود تحميل من النموذج المجاور بعد تأكيد تحويل الطالب.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {downloadCodes.map((item) => {
                  const expired = item.expiresAtMs > 0 && item.expiresAtMs <= Date.now();
                  const isStoppedAfterDownload = item.isRevoked && item.usedCount > 0;
                  const statusLabel = isStoppedAfterDownload
                    ? `تم التحميل (${item.usedCount}) · متوقف`
                    : item.isRevoked
                    ? 'موقوف'
                    : expired
                    ? 'منتهي الصلاحية'
                    : 'نشط · متاح للتحميل';
                  const isActiveNow = !item.isRevoked && !expired;
                  const formatted = formatDownloadCodeDisplay(item.code);

                  return (
                    <div
                      key={item.code}
                      className="bg-white border border-[#E5E3DC] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            dir="ltr"
                            className="font-mono-num text-sm font-extrabold text-[#141413] bg-[#FAF9F6] border border-[#E5E3DC] px-2.5 py-0.5 rounded"
                          >
                            {formatted}
                          </span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                              isActiveNow
                                ? 'bg-[#0F5C4D]/10 text-[#0F5C4D]'
                                : isStoppedAfterDownload
                                ? 'bg-amber-50 text-amber-800 border border-amber-200/70'
                                : 'bg-[#F2EFE9] text-[#5C5A54]'
                            }`}
                          >
                            {statusLabel}
                          </span>
                          {item.items && item.items.length > 1 && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#0F5C4D]/10 text-[#0F5C4D]">
                              باقة {item.items.length} مذكرات
                            </span>
                          )}
                          {item.buyerLabel && (
                            <span className="text-xs text-[#5C5A54]">{item.buyerLabel}</span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-[#141413] truncate">
                          {item.noteTitle}
                        </p>
                        {item.items && item.items.length > 1 && (
                          <p className="text-[11px] text-[#5C5A54] line-clamp-2">
                            {item.items.map((it) => it.noteTitle).join(' · ')}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => copyCodeText(item.code, formatted)}
                          title="نسخ الكود"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-xs font-semibold text-[#141413] rounded-md"
                        >
                          <Copy className="w-3.5 h-3.5 text-[#0F5C4D]" />
                          <span>{copiedCodeTag === item.code ? 'نُسخ' : 'نسخ'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleCodeRevoke(item)}
                          title={item.isRevoked ? 'تشغيل الكود مرة أخرى' : 'إيقاف الكود'}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 border text-xs font-semibold rounded-md transition-colors ${
                            item.isRevoked
                              ? 'bg-[#0F5C4D] border-[#0F5C4D] hover:bg-[#0A4237] text-white'
                              : 'bg-[#FAF9F6] border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#5C5A54] hover:text-[#141413]'
                          }`}
                        >
                          {item.isRevoked ? (
                            <>
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>تشغيل مرة أخرى</span>
                            </>
                          ) : (
                            <>
                              <Ban className="w-3.5 h-3.5" />
                              <span>إيقاف</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDownloadCode(item.code)}
                          title="حذف الكود"
                          className="p-1.5 text-[#5C5A54] hover:text-red-700 hover:bg-red-50 rounded-md"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'stages' ? (
        /* Semesters, Stages, Teaching Staff, Grades & Subjects Open / Close Control Panel */
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-[#E5E3DC] rounded-xl p-5">
            <div>
              <h2 className="text-lg font-bold text-[#141413]">
                التحكم في فتح وغلق الفصول والمراحل والصفوف والمواد
              </h2>
              <p className="text-xs text-[#5C5A54] mt-1">
                يمكنك فتح أو غلق الفصل الدراسي الأول أو الثاني، وأي مرحلة أو صف أو مادة أو قسم الكادر التعليمي بالكامل.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleOpenPrimaryToSecondSec}
                className="px-3.5 py-2 bg-[#F2EFE9] hover:bg-[#E5E3DC] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                فتح (1 ابتدائي — 2 ثانوي)
              </button>
              <button
                type="button"
                onClick={handleOpenAllStagesAndGrades}
                className="px-3.5 py-2 bg-[#F2EFE9] hover:bg-[#E5E3DC] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                فتح كل الأقسام والمواد
              </button>
            </div>
          </div>

          {/* Semesters Control */}
          <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#141413]">الفصل الدراسي الأول والثاني</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {SEMESTERS.map((sem) => {
                const open = isSemesterOpen(sem.id, settingsForm);
                return (
                  <div
                    key={sem.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg"
                  >
                    <div>
                      <span className="block text-sm font-bold text-[#141413]">{sem.label}</span>
                      <span className="block text-[11px] text-[#5C5A54]">
                        {open ? 'مفتوح للعرض في الشريط العلوي' : 'مغلق حالياً عن الزوار'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleSemester(sem.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        open
                          ? 'bg-[#0F5C4D] text-white hover:bg-[#0A4237]'
                          : 'bg-[#141413] text-white hover:bg-[#2A2926]'
                      }`}
                    >
                      {open ? <LockOpen className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      <span>{open ? 'مفتوح' : 'مغلق'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Stages, Teaching Staff & Grades Control */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
            {EDUCATION_STAGES.map((stage) => {
              const stageOpen = isStageOpen(stage.id, settingsForm);
              return (
                <div
                  key={stage.id}
                  className="bg-white border border-[#E5E3DC] rounded-xl p-4 flex flex-col gap-3.5"
                >
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E5E3DC]">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#141413] truncate">{stage.label}</h3>
                      <p className="text-[11px] text-[#5C5A54] mt-0.5">
                        {stageOpen ? 'القسم مفتوح للزوار' : 'القسم مغلق بالكامل'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleStage(stage.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        stageOpen
                          ? 'bg-[#0F5C4D] text-white hover:bg-[#0A4237]'
                          : 'bg-[#141413] text-white hover:bg-[#2A2926]'
                      }`}
                    >
                      {stageOpen ? (
                        <LockOpen className="w-3 h-3" />
                      ) : (
                        <Lock className="w-3 h-3" />
                      )}
                      <span>{stageOpen ? 'مفتوح' : 'مغلق'}</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    {stage.grades.map((gradeLabel) => {
                      const gradeOpen =
                        stageOpen && !settingsForm.closedGrades.includes(gradeLabel);
                      const gradeIndividuallyOpen =
                        !settingsForm.closedGrades.includes(gradeLabel);

                      return (
                        <div
                          key={gradeLabel}
                          className="flex items-center justify-between gap-2 px-2.5 py-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg"
                        >
                          <span
                            className={`text-xs font-semibold truncate ${
                              gradeOpen ? 'text-[#141413]' : 'text-[#5C5A54]'
                            }`}
                          >
                            {gradeLabel}
                          </span>
                          <button
                            type="button"
                            disabled={!stageOpen}
                            onClick={() => handleToggleGrade(gradeLabel)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                              gradeIndividuallyOpen
                                ? 'bg-white border border-[#0F5C4D]/30 text-[#0F5C4D] hover:bg-[#0F5C4D]/10'
                                : 'bg-[#E5E3DC] text-[#5C5A54] hover:text-[#141413]'
                            }`}
                          >
                            {gradeIndividuallyOpen ? (
                              <>
                                <LockOpen className="w-3 h-3" />
                                <span>مفتوح</span>
                              </>
                            ) : (
                              <>
                                <Lock className="w-3 h-3" />
                                <span>مغلق</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Subjects Control */}
          <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#141413]">التحكم في المواد الدراسية والتخصصات</h3>
                <p className="text-xs text-[#5C5A54] mt-0.5">
                  اضغط على أي مادة لغلقها أو فتحها في المتجر.
                </p>
              </div>
              <form onSubmit={handleAddAndCloseSubject} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.subjectMax}
                  value={newClosedSubject}
                  onChange={(e) => setNewClosedSubject(e.target.value)}
                  placeholder="إضافة اسم مادة لغلقها..."
                  className="px-3 py-1.5 border border-[#E5E3DC] rounded-lg text-xs focus:outline-none focus:border-[#0F5C4D]"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-[#141413] hover:bg-[#2A2926] text-white text-xs font-semibold rounded-lg whitespace-nowrap"
                >
                  غلق المادة
                </button>
              </form>
            </div>

            <div className="flex flex-wrap gap-2">
              {Array.from(
                new Set([
                  ...adminNotes.map((n) => n.subject.trim()).filter(Boolean),
                  ...(settingsForm.closedSubjects || []),
                  ...SUBJECT_SUGGESTIONS,
                ])
              ).map((subjectName) => {
                const open = isSubjectOpen(subjectName, settingsForm);
                return (
                  <button
                    key={subjectName}
                    type="button"
                    onClick={() => handleToggleSubject(subjectName)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      open
                        ? 'bg-[#FAF9F6] border-[#0F5C4D]/30 text-[#0F5C4D] hover:bg-[#0F5C4D]/10'
                        : 'bg-[#141413] border-[#141413] text-white hover:bg-[#2A2926]'
                    }`}
                  >
                    {open ? <LockOpen className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                    <span>{subjectName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-[#E5E3DC] rounded-xl p-6 space-y-4">
            <label className="block">
              <span className="block text-xs font-semibold text-[#141413] mb-1.5">
                الرسالة التي تظهر للطلاب عند فتح قسم أو مادة مغلقة
              </span>
              <input
                type="text"
                maxLength={FIELD_LIMITS.closedStageMessageMax}
                value={settingsForm.closedStageMessage}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, closedStageMessage: e.target.value })
                }
                placeholder="هذا القسم مغلق حالياً من إدارة المتجر..."
                className="w-full px-3.5 py-2.5 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
              />
            </label>

            {stagesStatusMsg && (
              <p className="text-xs font-medium text-[#0F5C4D] bg-[#0F5C4D]/10 rounded-lg p-3">
                {stagesStatusMsg}
              </p>
            )}

            <button
              type="button"
              disabled={savingSettings}
              onClick={() => persistStoreSettings(settingsForm, 'stages')}
              className="inline-flex items-center gap-2 px-6 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {savingSettings ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>حفظ حالة الفصول والمراحل والمواد</span>
            </button>
          </div>
        </div>
      ) : activeTab === 'analytics' ? (
        /* Admin-Only Analytics Dashboard: Visits, Unique Visitors, Top Viewed Notes/Subjects/Grades & Device Exclusion */
        (() => {
          const totalViews = adminNotes.reduce((sum, n) => sum + (noteViewCounts[n.id] || 0), 0);
          const totalDownloads = adminNotes.reduce(
            (sum, n) => sum + (noteDownloadCounts[n.id] || 0),
            0
          );

          const rankedNotes = [...adminNotes].sort((a, b) => {
            const viewDiff = (noteViewCounts[b.id] || 0) - (noteViewCounts[a.id] || 0);
            if (viewDiff !== 0) return viewDiff;
            return (noteDownloadCounts[b.id] || 0) - (noteDownloadCounts[a.id] || 0);
          });
          const maxNoteViews = Math.max(
            1,
            ...rankedNotes.map((n) => noteViewCounts[n.id] || 0)
          );

          const subjectMap = new Map<
            string,
            { subject: string; views: number; downloads: number; count: number }
          >();
          const gradeMap = new Map<
            string,
            { grade: string; views: number; downloads: number; count: number }
          >();

          adminNotes.forEach((n) => {
            const views = noteViewCounts[n.id] || 0;
            const downloads = noteDownloadCounts[n.id] || 0;

            const subjKey = n.subject.trim() || 'أخرى';
            const prevSubj = subjectMap.get(subjKey) || {
              subject: subjKey,
              views: 0,
              downloads: 0,
              count: 0,
            };
            prevSubj.views += views;
            prevSubj.downloads += downloads;
            prevSubj.count += 1;
            subjectMap.set(subjKey, prevSubj);

            const gradeKey = normalizeGradeLabel(n.grade);
            const prevGrade = gradeMap.get(gradeKey) || {
              grade: gradeKey,
              views: 0,
              downloads: 0,
              count: 0,
            };
            prevGrade.views += views;
            prevGrade.downloads += downloads;
            prevGrade.count += 1;
            gradeMap.set(gradeKey, prevGrade);
          });

          const rankedSubjects = Array.from(subjectMap.values()).sort((a, b) => {
            if (b.views !== a.views) return b.views - a.views;
            return b.downloads - a.downloads;
          });
          const maxSubjectViews = Math.max(1, ...rankedSubjects.map((s) => s.views));

          const rankedGrades = Array.from(gradeMap.values()).sort((a, b) => {
            if (b.views !== a.views) return b.views - a.views;
            return b.downloads - a.downloads;
          });
          const maxGradeViews = Math.max(1, ...rankedGrades.map((g) => g.views));

          return (
            <div className="space-y-6">
              {/* Top Header + Refresh & Reset Actions */}
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#141413]">
                    إحصائيات الدخول وأكثر المواضيع رؤية وفتحاً
                  </h2>
                  <p className="text-xs text-[#5C5A54] mt-1">
                    تظهر هذه الإحصائيات لك وحدك في لوحة الإدارة ولا يراها زوار المتجر.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={loadAnalytics}
                    disabled={loadingAnalytics}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#F2EFE9] hover:bg-[#E5E3DC] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${loadingAnalytics ? 'animate-spin' : ''}`} />
                    <span>تحديث الإحصائيات</span>
                  </button>

                  {!confirmResetAnalytics ? (
                    <button
                      type="button"
                      onClick={() => setConfirmResetAnalytics(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#E5E3DC] bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-[#5C5A54] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>تصفير العدادات</span>
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                      <span className="text-[11px] font-semibold text-red-700">تأكيد التصفير؟</span>
                      <button
                        type="button"
                        disabled={resettingAnalytics}
                        onClick={handleResetAnalytics}
                        className="px-2.5 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-[11px] font-bold rounded transition-colors"
                      >
                        {resettingAnalytics ? 'جارٍ التصفير...' : 'نعم، صفّر'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetAnalytics(false)}
                        className="px-2 py-1 bg-white border border-[#E5E3DC] text-[#5C5A54] hover:text-[#141413] text-[11px] font-semibold rounded"
                      >
                        إلغاء
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {analyticsStatusMsg && (
                <p className="text-xs font-medium text-[#0F5C4D] bg-[#0F5C4D]/10 border border-[#0F5C4D]/20 rounded-xl px-4 py-3">
                  {analyticsStatusMsg}
                </p>
              )}

              {/* Device Exclusion Control Card */}
              <div
                className={`border rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                  deviceExcluded
                    ? 'bg-[#0F5C4D]/5 border-[#0F5C4D]/30'
                    : 'bg-amber-50 border-amber-200'
                }`}
              >
                <div className="flex items-start gap-3">
                  {deviceExcluded ? (
                    <MonitorOff className="w-5 h-5 text-[#0F5C4D] shrink-0 mt-0.5" />
                  ) : (
                    <MonitorCheck className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <h3 className="text-sm font-bold text-[#141413]">
                      {deviceExcluded
                        ? 'جهازك الحالي مستثنى من العداد تلقائياً ✓'
                        : 'تنبيه: جهازك الحالي غير مستثنى حالياً (وضع الاختبار)'}
                    </h3>
                    <p className="text-xs text-[#5C5A54] mt-1 leading-relaxed">
                      {deviceExcluded
                        ? 'دخولك للمتجر أو فتحك لأي مذكرة من هذا المتصفح لا يزيد العدادات. وإذا كنت تستخدم جوالاً أو جهازاً آخر بدون تسجيل دخول الإدارة، انسخ رابط الاستثناء وافتحه مرة واحدة على ذلك الجهاز.'
                        : 'هذا المتصفح سيُحسب حالياً عند دخول المتجر. أعد تفعيل الاستثناء فور انتهاء الاختبار.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleDeviceExclusion}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      deviceExcluded
                        ? 'bg-white border border-[#E5E3DC] text-[#5C5A54] hover:text-[#141413]'
                        : 'bg-[#0F5C4D] hover:bg-[#0A4237] text-white'
                    }`}
                  >
                    {deviceExcluded ? (
                      <span>تضمين جهازي مؤقتاً للاختبار</span>
                    ) : (
                      <span>استثناء جهازي الآن</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyNotrackLink}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#141413] hover:bg-[#2A2926] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    {copiedNotrackLink ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>تم نسخ رابط الاستثناء</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5" />
                        <span>نسخ رابط استثناء جهاز آخر</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* 4 KPI Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5C5A54]">
                    <span>مرات الدخول للمتجر</span>
                    <TrendingUp className="w-4 h-4 text-[#0F5C4D]" />
                  </div>
                  <div className="mt-2.5 text-3xl font-bold text-[#141413] font-mono-num">
                    {storeAnalytics.visitCount.toLocaleString('en-US')}
                  </div>
                  <p className="text-[11px] text-[#5C5A54] mt-1">
                    إجمالي جلسات الدخول (باستثناء جهازك)
                  </p>
                </div>

                <div className="bg-white border border-[#E5E3DC] rounded-xl p-5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5C5A54]">
                    <span>الزوار الفريدون</span>
                    <Users className="w-4 h-4 text-[#0F5C4D]" />
                  </div>
                  <div className="mt-2.5 text-3xl font-bold text-[#141413] font-mono-num">
                    {storeAnalytics.uniqueVisitorCount.toLocaleString('en-US')}
                  </div>
                  <p className="text-[11px] text-[#5C5A54] mt-1">
                    عدد المتصفحات والأجهزة المختلفة
                  </p>
                </div>

                <div className="bg-white border border-[#E5E3DC] rounded-xl p-5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5C5A54]">
                    <span>إجمالي رؤية وفتح المذكرات</span>
                    <Eye className="w-4 h-4 text-[#0F5C4D]" />
                  </div>
                  <div className="mt-2.5 text-3xl font-bold text-[#141413] font-mono-num">
                    {totalViews.toLocaleString('en-US')}
                  </div>
                  <p className="text-[11px] text-[#5C5A54] mt-1">
                    مرات فتح المعاينة والصفحات للطلاب
                  </p>
                </div>

                <div className="bg-white border border-[#E5E3DC] rounded-xl p-5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5C5A54]">
                    <span>إجمالي التحميلات</span>
                    <Download className="w-4 h-4 text-[#0F5C4D]" />
                  </div>
                  <div className="mt-2.5 text-3xl font-bold text-[#0F5C4D] font-mono-num">
                    {totalDownloads.toLocaleString('en-US')}
                  </div>
                  <p className="text-[11px] text-[#5C5A54] mt-1">
                    المجانية والمفعلة بكود التحميل
                  </p>
                </div>
              </div>

              {/* Ranked Most Viewed / Opened Notes */}
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E3DC]">
                  <div>
                    <h3 className="text-sm font-bold text-[#141413]">
                      أكثر المذكرات والمواضيع رؤية وفتحاً
                    </h3>
                    <p className="text-xs text-[#5C5A54] mt-0.5">
                      مرتبة من الأكثر فتحاً ومعاينةً من قبل الطلاب، مع مقارنة التحميلات.
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#5C5A54] font-mono-num">
                    {rankedNotes.length} مذكرة
                  </span>
                </div>

                {rankedNotes.length === 0 ? (
                  <p className="text-xs text-[#5C5A54] py-6 text-center">
                    لا توجد مذكرات محفوظة لعرض إحصائياتها بعد.
                  </p>
                ) : (
                  <div className="divide-y divide-[#F2EFE9]">
                    {rankedNotes.map((note, idx) => {
                      const views = noteViewCounts[note.id] || 0;
                      const downloads = noteDownloadCounts[note.id] || 0;
                      const barPercent = views > 0 ? Math.max(4, Math.round((views / maxNoteViews) * 100)) : 0;

                      return (
                        <div key={note.id} className="py-3.5 first:pt-1 last:pb-1 space-y-2">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-xs font-bold font-mono-num shrink-0 ${
                                  idx === 0 && views > 0
                                    ? 'bg-[#0F5C4D] text-white'
                                    : idx < 3 && views > 0
                                    ? 'bg-[#0F5C4D]/15 text-[#0F5C4D]'
                                    : 'bg-[#F2EFE9] text-[#5C5A54]'
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <img
                                src={note.coverUrl || COVER_PRESETS[0].url}
                                alt={note.title}
                                referrerPolicy="no-referrer"
                                className="w-9 h-12 rounded object-contain bg-[#FAF9F6] border border-[#E5E3DC] shrink-0"
                              />
                              <div className="min-w-0">
                                <h4 className="text-sm font-bold text-[#141413] truncate">
                                  {note.title}
                                </h4>
                                <div className="text-[11px] text-[#5C5A54] flex flex-wrap items-center gap-1.5 mt-0.5">
                                  <span>{normalizeGradeLabel(note.grade)}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{note.subject}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {note.semester === 'first'
                                      ? 'فصل ١'
                                      : note.semester === 'second'
                                      ? 'فصل ٢'
                                      : 'فصل ١+٢'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F2EFE9] text-[#141413] text-xs font-bold font-mono-num">
                                <Eye className="w-3.5 h-3.5 text-[#5C5A54]" />
                                <span>{views} فتح / رؤية</span>
                              </span>
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0F5C4D]/10 text-[#0F5C4D] text-xs font-bold font-mono-num">
                                <Download className="w-3.5 h-3.5" />
                                <span>{downloads} تحميل</span>
                              </span>
                            </div>
                          </div>

                          <svg
                            className="w-full h-1.5 rounded-full bg-[#F2EFE9] block"
                            viewBox="0 0 100 4"
                            preserveAspectRatio="none"
                            aria-hidden="true"
                          >
                            <rect
                              x={100 - barPercent}
                              y="0"
                              width={barPercent}
                              height="4"
                              rx="2"
                              fill="#0F5C4D"
                            />
                          </svg>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Subjects & Grades Breakdown */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-[#E5E3DC]">
                    <div className="flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-[#0F5C4D]" />
                      <h3 className="text-sm font-bold text-[#141413]">أكثر المواد مشاهدةً وفتحاً</h3>
                    </div>
                  </div>
                  {rankedSubjects.length === 0 ? (
                    <p className="text-xs text-[#5C5A54] py-4 text-center">لا توجد بيانات بعد.</p>
                  ) : (
                    <div className="space-y-3">
                      {rankedSubjects.map((item) => {
                        const barPercent =
                          item.views > 0
                            ? Math.max(5, Math.round((item.views / maxSubjectViews) * 100))
                            : 0;
                        return (
                          <div key={item.subject} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-[#141413]">
                                {item.subject}{' '}
                                <span className="font-normal text-[#5C5A54]">
                                  ({item.count} مذكرة)
                                </span>
                              </span>
                              <span className="font-mono-num text-[#5C5A54]">
                                <strong className="text-[#141413]">{item.views}</strong> فتح ·{' '}
                                <strong className="text-[#0F5C4D]">{item.downloads}</strong> تحميل
                              </span>
                            </div>
                            <svg
                              className="w-full h-1.5 rounded-full bg-[#F2EFE9] block"
                              viewBox="0 0 100 4"
                              preserveAspectRatio="none"
                              aria-hidden="true"
                            >
                              <rect
                                x={100 - barPercent}
                                y="0"
                                width={barPercent}
                                height="4"
                                rx="2"
                                fill="#0F5C4D"
                              />
                            </svg>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-[#E5E3DC]">
                    <div className="flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[#0F5C4D]" />
                      <h3 className="text-sm font-bold text-[#141413]">
                        أكثر الصفوف والأقسام مشاهدةً
                      </h3>
                    </div>
                  </div>
                  {rankedGrades.length === 0 ? (
                    <p className="text-xs text-[#5C5A54] py-4 text-center">لا توجد بيانات بعد.</p>
                  ) : (
                    <div className="space-y-3">
                      {rankedGrades.map((item) => {
                        const barPercent =
                          item.views > 0
                            ? Math.max(5, Math.round((item.views / maxGradeViews) * 100))
                            : 0;
                        return (
                          <div key={item.grade} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-[#141413]">
                                {item.grade}{' '}
                                <span className="font-normal text-[#5C5A54]">
                                  ({item.count} مذكرة)
                                </span>
                              </span>
                              <span className="font-mono-num text-[#5C5A54]">
                                <strong className="text-[#141413]">{item.views}</strong> فتح ·{' '}
                                <strong className="text-[#0F5C4D]">{item.downloads}</strong> تحميل
                              </span>
                            </div>
                            <svg
                              className="w-full h-1.5 rounded-full bg-[#F2EFE9] block"
                              viewBox="0 0 100 4"
                              preserveAspectRatio="none"
                              aria-hidden="true"
                            >
                              <rect
                                x={100 - barPercent}
                                y="0"
                                width={barPercent}
                                height="4"
                                rx="2"
                                fill="#0F5C4D"
                              />
                            </svg>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()
      ) : (
        /* Settings: Site Lock Control + Store Identity & WhatsApp */
        <div className="max-w-2xl space-y-6">
          {/* Whole-Site Lock / Unlock Card */}
          <div
            className={`border rounded-xl p-6 space-y-4 ${
              settingsForm.isStoreClosed
                ? 'bg-red-50/70 border-red-200'
                : 'bg-white border-[#E5E3DC]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[#141413]">
                  حالة الموقع (قفل أو فتح المتجر بالكامل)
                </h2>
                <p className="text-xs text-[#5C5A54] mt-1">
                  {settingsForm.isStoreClosed
                    ? 'الموقع مغلق حالياً أمام الزوار وتظهر لهم رسالة الإغلاق، ويمكنك الدخول للوحة الإدارة في أي وقت لإعادة فتحه.'
                    : 'الموقع مفتوح حالياً للزوار. اضغط زر القفل إذا رغبت بإغلاق الموقع مؤقتاً.'}
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold ${
                  settingsForm.isStoreClosed
                    ? 'bg-red-100 text-red-800'
                    : 'bg-[#0F5C4D]/10 text-[#0F5C4D]'
                }`}
              >
                {settingsForm.isStoreClosed ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <LockOpen className="w-3.5 h-3.5" />
                )}
                <span>{settingsForm.isStoreClosed ? 'مغلق مؤقتاً' : 'مفتوح للزوار'}</span>
              </span>
            </div>

            <label className="block">
              <span className="block text-xs font-semibold text-[#141413] mb-1">
                الرسالة التي تظهر للزوار عند قفل الموقع
              </span>
              <input
                type="text"
                maxLength={FIELD_LIMITS.closedStoreMessageMax}
                value={settingsForm.closedStoreMessage || ''}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, closedStoreMessage: e.target.value })
                }
                placeholder="مغلق مؤقتاً"
                className="w-full px-3.5 py-2 bg-white border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
              />
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={savingSettings}
                onClick={handleToggleStoreClosed}
                className={`inline-flex items-center gap-2 px-5 py-2.5 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60 ${
                  settingsForm.isStoreClosed
                    ? 'bg-[#0F5C4D] hover:bg-[#0A4237]'
                    : 'bg-[#141413] hover:bg-[#2A2926]'
                }`}
              >
                {savingSettings ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : settingsForm.isStoreClosed ? (
                  <LockOpen className="w-4 h-4" />
                ) : (
                  <Lock className="w-4 h-4" />
                )}
                <span>
                  {settingsForm.isStoreClosed
                    ? 'إعادة فتح الموقع الآن'
                    : 'قفل الموقع مؤقتاً الآن'}
                </span>
              </button>
            </div>
          </div>

          <form
            onSubmit={handleSaveSettings}
            className="bg-white border border-[#E5E3DC] rounded-xl p-6 sm:p-8 space-y-5"
          >
            <div>
              <h2 className="text-lg font-bold text-[#141413]">
                الهوية وحساب تيك توك ورقم الواتساب
              </h2>
              <p className="text-xs text-[#5C5A54] mt-1">
                تظهر هذه البيانات في أعلى المتجر، ويُحوَّل الطلاب عند الشراء مباشرة إلى رقم الواتساب برسالة تشمل اسم المذكرة والسعر.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">اسمك / اسم المتجر</span>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.storeNameMax}
                  value={settingsForm.storeName}
                  onChange={(e) => setSettingsForm({ ...settingsForm, storeName: e.target.value })}
                  className="w-full px-3.5 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">حساب تيك توك</span>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.tiktokHandleMax}
                  value={settingsForm.tiktokHandle}
                  onChange={(e) => setSettingsForm({ ...settingsForm, tiktokHandle: e.target.value })}
                  placeholder="@username"
                  dir="ltr"
                  className="w-full px-3.5 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                />
              </label>
            </div>

            <label className="block">
              <span className="block text-xs font-semibold text-[#141413] mb-1">الهوية / نبذة مختصرة</span>
              <input
                type="text"
                maxLength={FIELD_LIMITS.taglineMax}
                value={settingsForm.tagline}
                onChange={(e) => setSettingsForm({ ...settingsForm, tagline: e.target.value })}
                className="w-full px-3.5 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">
                  رقم الواتساب (بالمفتاح الدولي بدون +)
                </span>
                <input
                  type="text"
                  required
                  dir="ltr"
                  maxLength={FIELD_LIMITS.whatsappMax}
                  value={settingsForm.whatsappNumber}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, whatsappNumber: e.target.value })
                  }
                  placeholder="966541334071"
                  className="w-full px-3.5 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">العملة</span>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.currencyMax}
                  value={settingsForm.currency}
                  onChange={(e) => setSettingsForm({ ...settingsForm, currency: e.target.value })}
                  placeholder="ر.س / ج.م"
                  className="w-full px-3.5 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                />
              </label>
            </div>

            {/* Multi-Note & Full-Grade Cart Discount Settings */}
            <div className="pt-4 border-t border-[#E5E3DC] space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[#141413]">
                  نظام خصومات السلة وطلب أكثر من مذكرة
                </h3>
                <p className="text-xs text-[#5C5A54] mt-0.5">
                  اختر نوع الخصم الذي يناسب مواسم الدراسة والاختبارات، ويُطبّق تلقائياً داخل سلة الزبون.
                </p>
              </div>

              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">نوع العرض التلقائي في السلة</span>
                <select
                  value={settingsForm.bundlePromoMode || 'tiered'}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      bundlePromoMode: e.target.value as BundlePromoMode,
                    })
                  }
                  className="w-full px-3.5 py-2 border border-[#E5E3DC] rounded-lg text-sm bg-white focus:outline-none focus:border-[#0F5C4D]"
                >
                  <option value="tiered">خصم متدرج حسب العدد (مذكرتان / 3 / 4 فأكثر)</option>
                  <option value="b2g1">اشترِ مذكرتين واحصل على الثالثة مجاناً (الأقل سعراً)</option>
                  <option value="flat">نسبة خصم ثابتة عند طلب أكثر من مذكرة</option>
                  <option value="off">إيقاف خصومات السلة حالياً</option>
                </select>
              </label>

              {(settingsForm.bundlePromoMode || 'tiered') === 'tiered' && (
                <div className="grid grid-cols-3 gap-3">
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-[#141413] mb-1">
                      خصم مذكرتين (%)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={settingsForm.tier2Percent ?? 15}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          tier2Percent: Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-[#141413] mb-1">
                      خصم 3 مذكرات (%)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={settingsForm.tier3Percent ?? 30}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          tier3Percent: Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-[#141413] mb-1">
                      خصم 4+ مذكرات (%)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={settingsForm.tier4Percent ?? 40}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          tier4Percent: Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                    />
                  </label>
                </div>
              )}

              {settingsForm.bundlePromoMode === 'flat' && (
                <label className="block max-w-xs">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">
                    نسبة الخصم الثابتة لأكثر من مذكرة (%)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={settingsForm.flatBundlePercent ?? 30}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        flatBundlePercent: Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                  />
                </label>
              )}

              {settingsForm.bundlePromoMode !== 'off' && (
                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">
                    خصم باقة الصف الكامل (%) — عند شراء كل مواد صف واحد (3 مذكرات فأكثر)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={settingsForm.fullGradeBundlePercent ?? 35}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        fullGradeBundlePercent: Math.max(
                          0,
                          Math.min(90, Number(e.target.value) || 0)
                        ),
                      })
                    }
                    className="w-full max-w-xs px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                  />
                  <span className="block text-[11px] text-[#5C5A54] mt-1">
                    ضع 0 لإلغاء ميزة خصم باقة الصف الكامل، أو 35% لتشجيع أولياء الأمور على شراء كامل الصف.
                  </span>
                </label>
              )}
            </div>

            {settingsStatusMsg && (
              <p className="text-xs font-medium text-[#0F5C4D] bg-[#0F5C4D]/10 rounded-lg p-3">
                {settingsStatusMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-2 px-6 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {savingSettings ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>حفظ البيانات</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
