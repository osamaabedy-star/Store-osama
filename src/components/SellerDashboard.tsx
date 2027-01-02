import { noteShortLink } from '../lib/shortLinks';
import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Ban,
  BarChart3,
  BookOpen,
  Calendar,
  Check,
  ClipboardCheck,
  Gauge,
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
  Menu,
  LogIn,
  LogOut,
  Megaphone,
  MonitorCheck,
  MonitorOff,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Tag,
  Trash2,
  X,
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
  getLocalDateKey,
  isDeviceExcludedFromAnalytics,
  setDeviceExcludedFromAnalytics,
} from '../lib/analytics';
import {
  formatDownloadCodeDisplay,
} from '../lib/downloadCode';
import {
  renderBase64PdfPreviewInBrowser,
  renderLocalPdfPreviewInBrowser,
  renderPdfBytesPreviewInBrowser,
} from '../lib/localPdfPreview';
import { calculateBundlePricing, calculateCartPricing } from '../lib/whatsapp';
import { SAMPLE_NOTES } from '../data/sampleNotes';
import { PromoMarqueeBanner, parsePromoAnnouncements } from './PromoMarqueeBanner';
import { DatabaseQuotaCard } from './DatabaseQuotaCard';
import { QuizAdminTab } from './QuizAdminTab';
import {
  ALL_GRADES,
  COVER_PRESETS,
  DEFAULT_SUBJECTS,
  EDUCATION_STAGES,
  FIELD_LIMITS,
  isGradeOpen,
  isNafisNote,
  isNoteSemesterOpen,
  isSemesterOpen,
  isStageOpen,
  isSubjectOpen,
  normalizeGradeLabel,
  SEMESTERS,
  SUBJECT_SUGGESTIONS,
  WHATSAPP_PATTERN,
  CERTIFICATES_CLOSED_KEY,
  getDefaultSemester,
  isCertificatesFloatHidden,
  isHowToFloatHidden,
  isCertificatesSectionClosed,
  withCertificatesClosed,
  withCertificatesFloatHidden,
  withHowToFloatHidden,
  withDefaultSemester,
  type DefaultSemester,
  type BundleDiscountMode,
  type BundlePromoMode,
  type DownloadCodeItem,
  type PromoBannerStyle,
  type SemesterId,
  type StageId,
  type StoreBundle,
  type StoreSettings,
  type StudyNote,
} from '../types';

interface SellerDashboardProps {
  user: User | null;
  authReady: boolean;
  settings: StoreSettings;
  onSettingsUpdated: (next: StoreSettings) => void;
  onNotesChanged: () => void;
  onBundlesChanged: () => void;
  onQuizLessonsChanged?: () => void;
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

async function compressImageSourceToAppIcon(src: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const sx = Math.max(0, Math.round((img.width - side) / 2));
      const sy = Math.max(0, Math.round((img.height - side) / 2));

      const tryRender = (size: number, format: 'image/png' | 'image/jpeg', quality?: number) => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return '';
        if (format === 'image/jpeg') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, size, size);
        }
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        return quality !== undefined ? canvas.toDataURL(format, quality) : canvas.toDataURL(format);
      };

      const maxLen = FIELD_LIMITS.appIconMax - 512;
      const candidates = [
        tryRender(256, 'image/png'),
        tryRender(256, 'image/jpeg', 0.9),
        tryRender(256, 'image/jpeg', 0.78),
        tryRender(256, 'image/jpeg', 0.64),
        tryRender(192, 'image/jpeg', 0.78),
        tryRender(192, 'image/jpeg', 0.6),
      ];

      const valid = candidates.find((data) => data.startsWith('data:image/') && data.length <= maxLen);
      if (!valid) {
        reject(new Error('حجم الصورة كبير جداً، اختر صورة أصغر أو أبسط.'));
        return;
      }
      resolve(valid);
    };
    img.onerror = () => reject(new Error('تعذر قراءة صورة التطبيق.'));
    img.src = src;
  });
}

function getNoteStoreVisibilityIssue(
  note: StudyNote,
  storeSettings: StoreSettings
): string | null {
  if (!note.isPublished) return 'مخفية (غير منشورة)';
  if (note.price <= 0) return 'مجانية (السعر 0)';
  if (!isGradeOpen(note.grade, storeSettings)) return 'الصف أو المرحلة مغلقة';
  if (!isNoteSemesterOpen(note.semester, storeSettings)) return 'الفصل الدراسي مغلق';
  if (!isSubjectOpen(note.subject, storeSettings)) return 'المادة مغلقة';
  return null;
}

export function SellerDashboard({
  user,
  authReady,
  settings,
  onSettingsUpdated,
  onNotesChanged,
  onBundlesChanged,
  onQuizLessonsChanged,
  onPreviewNote,
  onOpenStorefront,
}: SellerDashboardProps) {
  // Declared with the other hooks: it must sit above the early returns below,
  // otherwise a signed-out first render calls fewer hooks than the signed-in one.
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<
    'analytics' | 'notes' | 'bundles' | 'quiz' | 'codes' | 'settings'
  >('notes');
  const [settingsSubTab, setSettingsSubTab] = useState<'general' | 'promo' | 'stages'>('general');
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [noteFilterSearch, setNoteFilterSearch] = useState('');
  const [noteFilterStatus, setNoteFilterStatus] = useState<'all' | 'published' | 'draft' | 'free' | 'paid' | 'nafis'>('all');
  const [noteFilterSemester, setNoteFilterSemester] = useState<'all' | 'first' | 'second' | 'both'>('all');
  const [noteFilterGrade, setNoteFilterGrade] = useState<string>('all');
  const [noteFilterSubject, setNoteFilterSubject] = useState<string>('all');
  const [adminNotes, setAdminNotes] = useState<StudyNote[]>([]);
  const [noteDownloadCounts, setNoteDownloadCounts] = useState<Record<string, number>>({});
  const [noteViewCounts, setNoteViewCounts] = useState<Record<string, number>>({});
  const [storeAnalytics, setStoreAnalytics] = useState<{
    visitCount: number;
    uniqueVisitorCount: number;
    appInstallCount: number;
    updatedAtMs: number;
  }>({
    visitCount: 0,
    uniqueVisitorCount: 0,
    appInstallCount: 0,
    updatedAtMs: 0,
  });

  // Visit counters read straight from Firestore: one document each, independent of
  // the heavier catalogue reads below, so the strip shows numbers even when those
  // fail (quota) or when the quiz document is not readable yet.
  const [visitCounters, setVisitCounters] = useState<{
    store: number | null;
    storeToday: number | null;
    quiz: number | null;
    quizToday: number | null;
  }>({ store: null, storeToday: null, quiz: null, quizToday: null });

  useEffect(() => {
    let alive = true;
    const readNumber = (snap: { exists: () => boolean; data: () => Record<string, unknown> | undefined }, key: string) => {
      if (!snap.exists()) return null;
      const value = snap.data()?.[key];
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    };
    const dayKey = (() => {
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const d = String(now.getDate()).padStart(2, '0');
      return `day_${y}-${m}-${d}`;
    })();
    void (async () => {
      const next = { store: null as number | null, storeToday: null as number | null, quiz: null as number | null, quizToday: null as number | null };
      try {
        next.store = readNumber(await getDoc(doc(db, 'storeAnalytics', 'main')), 'visitCount');
      } catch {
        // ignore
      }
      try {
        next.storeToday = readNumber(await getDoc(doc(db, 'storeAnalytics', dayKey)), 'visitCount');
      } catch {
        // ignore
      }
      try {
        next.quiz = readNumber(await getDoc(doc(db, 'storeAnalytics', 'quiz')), 'visitCount');
      } catch {
        // ignore
      }
      // The quiz counter keeps a running total in storeAnalytics/quiz and has no
      // per-day document, so there is no honest "today" figure to show here. The
      // store's day_ document belongs to the storefront counter, not to the quiz.
      next.quizToday = null;
      if (alive) setVisitCounters(next);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const [dailyVisits, setDailyVisits] = useState<
    Array<{
      dateKey: string;
      label: string;
      visitCount: number;
      uniqueVisitorCount: number;
      appInstallCount: number;
    }>
  >([]);
  const [downloadAnalytics, setDownloadAnalytics] = useState<{
    downloadCount: number;
    paidCount: number;
    freeCount: number;
  }>({
    downloadCount: 0,
    paidCount: 0,
    freeCount: 0,
  });
  const [dailyDownloads, setDailyDownloads] = useState<
    Array<{
      dateKey: string;
      label: string;
      downloadCount: number;
      paidCount: number;
      freeCount: number;
    }>
  >([]);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [deviceExcluded, setDeviceExcluded] = useState(() => isDeviceExcludedFromAnalytics());
  const [copiedNotrackLink, setCopiedNotrackLink] = useState(false);
  const [confirmResetAnalytics, setConfirmResetAnalytics] = useState(false);
  const [resettingAnalytics, setResettingAnalytics] = useState(false);
  const [analyticsStatusMsg, setAnalyticsStatusMsg] = useState('');
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [authError, setAuthError] = useState('');
  const [pendingDeleteTarget, setPendingDeleteTarget] = useState<
    | { type: 'note'; note: StudyNote }
    | { type: 'code'; code: string; label: string }
    | { type: 'bundle'; bundle: StoreBundle }
    | null
  >(null);
  const [deletingTarget, setDeletingTarget] = useState(false);

  // Bundles Management State
  const [adminBundles, setAdminBundles] = useState<StoreBundle[]>([]);
  const [loadingBundles, setLoadingBundles] = useState(false);
  const [showBundleForm, setShowBundleForm] = useState(false);
  const [editingBundleId, setEditingBundleId] = useState<string | null>(null);
  const [bundleTitle, setBundleTitle] = useState('');
  const [bundleSubtitle, setBundleSubtitle] = useState('');
  const [bundleNoteIds, setBundleNoteIds] = useState<string[]>([]);
  const [bundleDiscountMode, setBundleDiscountMode] = useState<BundleDiscountMode>('percent');
  const [bundleDiscountPercent, setBundleDiscountPercent] = useState('30');
  const [bundleCustomPrice, setBundleCustomPrice] = useState('');
  const [bundleIsActive, setBundleIsActive] = useState(true);
  const [bundleIsFeatured, setBundleIsFeatured] = useState(false);
  const [bundleNoteSearch, setBundleNoteSearch] = useState('');
  const [bundleFormError, setBundleFormError] = useState('');
  const [bundleStatusMsg, setBundleStatusMsg] = useState('');
  const [savingBundle, setSavingBundle] = useState(false);
  const [togglingFeaturedId, setTogglingFeaturedId] = useState<string | null>(null);

  // Download Codes State
  const [downloadCodes, setDownloadCodes] = useState<DownloadCodeItem[]>([]);
  const [loadingCodes, setLoadingCodes] = useState(false);
  const [selectedCodeNoteIds, setSelectedCodeNoteIds] = useState<string[]>([]);
  const [codeSearchTerm, setCodeSearchTerm] = useState('');
  const [issuedCodeSearch, setIssuedCodeSearch] = useState('');
  const [issuedCodeStatusFilter, setIssuedCodeStatusFilter] = useState<
    'all' | 'active' | 'used' | 'inactive'
  >('all');
  const [showWhatsappParser, setShowWhatsappParser] = useState(false);
  const [whatsappOrderText, setWhatsappOrderText] = useState('');
  const [whatsappParseStatus, setWhatsappParseStatus] = useState('');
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
  const [isNafis, setIsNafis] = useState(false);
  const [isFeatured, setIsFeatured] = useState(false);
  const [copiedShareKey, setCopiedShareKey] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [originalDriveUrl, setOriginalDriveUrl] = useState('');
  const [noteStoragePath, setNoteStoragePath] = useState('');
  const [migratingStorage, setMigratingStorage] = useState(false);
  const [migrateStatus, setMigrateStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [driveFileId, setDriveFileId] = useState('');
  const [extractedPages, setExtractedPages] = useState<string[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [formError, setFormError] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteStatusMsg, setNoteStatusMsg] = useState('');
  const [lastSavedNote, setLastSavedNote] = useState<StudyNote | null>(null);
  const [seedingSamples, setSeedingSamples] = useState(false);

  // Settings, Promo & Stages Form State
  const [settingsForm, setSettingsForm] = useState<StoreSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsStatusMsg, setSettingsStatusMsg] = useState('');
  const [appIconFeedback, setAppIconFeedback] = useState<{
    type: 'idle' | 'saving' | 'ok' | 'error';
    text: string;
  }>({ type: 'idle', text: '' });
  const [stagesStatusMsg, setStagesStatusMsg] = useState('');
  const [promoStatusMsg, setPromoStatusMsg] = useState('');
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
      let snap;
      try {
        const q = query(collection(db, 'notes'), orderBy('updatedAt', 'desc'), limit(500));
        snap = await getDocs(q);
      } catch {
        const fallbackQ = query(collection(db, 'notes'), limit(500));
        snap = await getDocs(fallbackQ);
      }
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
      const [statsSnap, storeAnalyticsSnap, downloadAnalyticsSnap] = await Promise.all([
        getDocs(query(collection(db, 'noteStats'), limit(150))),
        getDocs(query(collection(db, 'storeAnalytics'), limit(45))),
        getDocs(query(collection(db, 'downloadAnalytics'), limit(45))).catch(() => null),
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

      let mainVisits = 0;
      let mainUnique = 0;
      let mainInstalls = 0;
      let mainUpdatedMs = 0;
      const dayMap = new Map<
        string,
        { visitCount: number; uniqueVisitorCount: number; appInstallCount: number }
      >();

      storeAnalyticsSnap.docs.forEach((d) => {
        const sData = d.data() as {
          visitCount?: unknown;
          uniqueVisitorCount?: unknown;
          appInstallCount?: unknown;
          updatedAt?: Timestamp;
        };
        const vCount = typeof sData.visitCount === 'number' ? sData.visitCount : 0;
        const uCount = typeof sData.uniqueVisitorCount === 'number' ? sData.uniqueVisitorCount : 0;
        const iCount = typeof sData.appInstallCount === 'number' ? sData.appInstallCount : 0;
        if (d.id === 'main') {
          mainVisits = vCount;
          mainUnique = uCount;
          mainInstalls = iCount;
          mainUpdatedMs = sData.updatedAt?.toMillis ? sData.updatedAt.toMillis() : 0;
        } else if (d.id.startsWith('day_')) {
          dayMap.set(d.id.slice(4), {
            visitCount: vCount,
            uniqueVisitorCount: uCount,
            appInstallCount: iCount,
          });
        }
      });

      setStoreAnalytics({
        visitCount: mainVisits,
        uniqueVisitorCount: mainUnique,
        appInstallCount: mainInstalls,
        updatedAtMs: mainUpdatedMs,
      });


      let dlMainTotal = 0;
      let dlMainPaid = 0;
      let dlMainFree = 0;
      const dlDayMap = new Map<
        string,
        { downloadCount: number; paidCount: number; freeCount: number }
      >();

      if (downloadAnalyticsSnap) {
        downloadAnalyticsSnap.docs.forEach((d) => {
          const dData = d.data() as {
            downloadCount?: unknown;
            paidCount?: unknown;
            freeCount?: unknown;
          };
          const dCount = typeof dData.downloadCount === 'number' ? dData.downloadCount : 0;
          const pCount = typeof dData.paidCount === 'number' ? dData.paidCount : 0;
          const fCount = typeof dData.freeCount === 'number' ? dData.freeCount : 0;
          if (d.id === 'main') {
            dlMainTotal = dCount;
            dlMainPaid = pCount;
            dlMainFree = fCount;
          } else if (d.id.startsWith('day_')) {
            dlDayMap.set(d.id.slice(4), {
              downloadCount: dCount,
              paidCount: pCount,
              freeCount: fCount,
            });
          }
        });
      }

      setDownloadAnalytics({
        downloadCount: dlMainTotal,
        paidCount: dlMainPaid,
        freeCount: dlMainFree,
      });

      const last7Days: Array<{
        dateKey: string;
        label: string;
        visitCount: number;
        uniqueVisitorCount: number;
        appInstallCount: number;
      }> = [];
      const last7DownloadDays: Array<{
        dateKey: string;
        label: string;
        downloadCount: number;
        paidCount: number;
        freeCount: number;
      }> = [];
      const weekdayFmt = new Intl.DateTimeFormat('ar-SA', { weekday: 'short' });
      for (let offset = 6; offset >= 0; offset--) {
        const dt = new Date();
        dt.setDate(dt.getDate() - offset);
        const key = getLocalDateKey(dt);
        const entry = dayMap.get(key);
        const dlEntry = dlDayMap.get(key);
        const label = offset === 0 ? 'اليوم' : offset === 1 ? 'أمس' : weekdayFmt.format(dt);
        last7Days.push({
          dateKey: key,
          label,
          visitCount: entry?.visitCount || 0,
          uniqueVisitorCount: entry?.uniqueVisitorCount || 0,
          appInstallCount: entry?.appInstallCount || 0,
        });
        last7DownloadDays.push({
          dateKey: key,
          label,
          downloadCount: dlEntry?.downloadCount || 0,
          paidCount: dlEntry?.paidCount || 0,
          freeCount: dlEntry?.freeCount || 0,
        });
      }
      setDailyVisits(last7Days);
      setDailyDownloads(last7DownloadDays);
    } catch {
      // Analytics optional until first visit or open
    } finally {
      setLoadingAnalytics(false);
    }
  };

  const parseAdminApiResponse = async <T extends { error?: string }>(
    res: Response,
    fallbackMsg: string
  ): Promise<{ ok: boolean; data: T; errorMessage: string }> => {
    const rawText = await res.text().catch(() => '');
    let parsed: T = {} as T;
    let isJson = false;
    if (rawText.trim()) {
      try {
        parsed = JSON.parse(rawText) as T;
        isJson = true;
      } catch {
        isJson = false;
      }
    }

    if (res.ok && isJson) {
      return { ok: true, data: parsed, errorMessage: '' };
    }

    if (isJson && parsed.error) {
      return { ok: false, data: parsed, errorMessage: parsed.error };
    }

    if (res.status === 404 || (!isJson && rawText.trim().startsWith('<!'))) {
      return {
        ok: false,
        data: parsed,
        errorMessage: `خدمة الأكواد (/api/admin/download-codes) غير متوفرة أو لم يتم نشرها بعد (HTTP ${res.status}). تأكد من رفع أحدث نسخة من المشروع إلى Vercel.`,
      };
    }

    if (res.status >= 500) {
      return {
        ok: false,
        data: parsed,
        errorMessage: `خطأ مؤقت في الخادم (HTTP ${res.status}): يرجى المحاولة مجدداً بعد لحظات أو التأكد من رفع آخر نسخة إلى Vercel.`,
      };
    }

    return {
      ok: false,
      data: parsed,
      errorMessage: `${fallbackMsg} (HTTP ${res.status})`,
    };
  };

  const loadDownloadCodes = async () => {
    if (!user || !isVerifiedAdmin) return;
    setLoadingCodes(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/admin/download-codes?limit=200', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      const parsed = await parseAdminApiResponse<{ items?: DownloadCodeItem[]; error?: string }>(
        res,
        'تعذر تحميل الأكواد من الخادم.'
      );
      if (!parsed.ok) {
        setCodeFormError(parsed.errorMessage);
        return;
      }
      setDownloadCodes(Array.isArray(parsed.data.items) ? parsed.data.items : []);
    } catch {
      setCodeFormError('تعذر الاتصال بالخادم لتحميل الأكواد.');
    } finally {
      setLoadingCodes(false);
    }
  };

  const loadAdminBundles = async () => {
    if (!isVerifiedAdmin) return;
    setLoadingBundles(true);
    try {
      let snap;
      try {
        const q = query(collection(db, 'bundles'), orderBy('updatedAt', 'desc'), limit(200));
        snap = await getDocs(q);
      } catch {
        const fallbackQ = query(collection(db, 'bundles'), limit(200));
        snap = await getDocs(fallbackQ);
      }
      const list = snap.docs
        .map((d) => {
          const data = d.data() as Omit<StoreBundle, 'id'> & { updatedAt?: Timestamp };
          const updatedMs = data.updatedAt?.toMillis ? data.updatedAt.toMillis() : 0;
          return {
            item: {
              id: d.id,
              title: data.title || '',
              subtitle: data.subtitle || '',
              noteIds: Array.isArray(data.noteIds) ? data.noteIds : [],
              discountMode: data.discountMode || 'auto',
              discountPercent: typeof data.discountPercent === 'number' ? data.discountPercent : 0,
              customPrice: typeof data.customPrice === 'number' ? data.customPrice : 0,
              isActive: data.isActive !== false,
              isFeatured: Boolean(data.isFeatured),
              ownerUid: data.ownerUid || '',
            } as StoreBundle,
            updatedMs,
          };
        })
        .sort((a, b) => b.updatedMs - a.updatedMs)
        .map((entry) => entry.item);
      setAdminBundles(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'bundles');
    } finally {
      setLoadingBundles(false);
    }
  };

  // Firestore bills per document returned, so the panel loads only the tab the owner
  // opened, once per session, instead of reading notes, bundles, codes and analytics
  // together on every open.
  const loadedTabsRef = useRef({ notes: false, bundles: false, codes: false, analytics: false });

  const loadTabData = (tab: 'analytics' | 'notes' | 'bundles' | 'quiz' | 'codes' | 'settings') => {
    if (tab === 'notes') {
      if (loadedTabsRef.current.notes) return;
      loadedTabsRef.current.notes = true;
      void loadAdminNotes();
      return;
    }
    if (tab === 'bundles') {
      if (loadedTabsRef.current.bundles) return;
      loadedTabsRef.current.bundles = true;
      void loadAdminBundles();
      return;
    }
    if (tab === 'codes') {
      if (!loadedTabsRef.current.notes) {
        loadedTabsRef.current.notes = true;
        void loadAdminNotes();
      }
      if (loadedTabsRef.current.codes) return;
      loadedTabsRef.current.codes = true;
      void loadDownloadCodes();
      return;
    }
    if (tab === 'analytics') {
      if (loadedTabsRef.current.analytics) return;
      loadedTabsRef.current.analytics = true;
      void loadAnalytics();
    }
  };

  useEffect(() => {
    if (authReady && isVerifiedAdmin) {
      loadTabData(activeTab);
      setDeviceExcluded(isDeviceExcludedFromAnalytics());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    setIsNafis(false);
    setIsFeatured(false);
    setDriveUrl('');
    setOriginalDriveUrl('');
    setNoteStoragePath('');
    setMigrateStatus(null);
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

      const watermark = settingsForm.storeName || 'متجر أستاذ أسامة إبراهيم';
      const contentType = (res.headers.get('content-type') || '').toLowerCase();

      if (res.ok && contentType.includes('application/octet-stream')) {
        const totalChunks = Math.max(1, Number(res.headers.get('x-total-chunks') || '1'));
        const headerDriveId = res.headers.get('x-drive-file-id') || '';
        const chunkParts: Uint8Array[] = [new Uint8Array(await res.arrayBuffer())];

        for (let idx = 1; idx < totalChunks; idx++) {
          const nextRes = await fetch('/api/extract-drive-preview', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              driveUrl: rawUrl.trim(),
              watermarkText: watermark,
              chunkIndex: idx,
            }),
          });
          if (!nextRes.ok) {
            let chunkErr = `تعذر استخراج صفحات الملف الكبيرة من Google Drive (رمز ${nextRes.status}).`;
            try {
              const parsedErr = (await nextRes.json()) as { error?: string };
              if (parsedErr.error) chunkErr = parsedErr.error;
            } catch {
              // Ignore non-JSON error
            }
            setExtractError(chunkErr);
            setFormError(chunkErr);
            return null;
          }
          chunkParts.push(new Uint8Array(await nextRes.arrayBuffer()));
        }

        const totalLen = chunkParts.reduce((acc, part) => acc + part.length, 0);
        const combined = new Uint8Array(totalLen);
        let offset = 0;
        for (const part of chunkParts) {
          combined.set(part, offset);
          offset += part.length;
        }

        const localResult = await renderPdfBytesPreviewInBrowser(combined, watermark);
        const resolvedCover =
          localResult.coverDataUrl || (await compressImageSourceToCover(localResult.pages[0]));
        setExtractedPages(localResult.pages);
        setCoverUrl((prev) =>
          !prev || prev.startsWith('/src/assets/images/cover_') ? resolvedCover : prev
        );
        if (localResult.totalPages) setPageCount(String(localResult.totalPages));
        if (headerDriveId) setDriveFileId(headerDriveId);
        return {
          pages: localResult.pages,
          totalPages: localResult.totalPages || localResult.pages.length,
          driveFileId: headerDriveId,
          coverDataUrl: resolvedCover,
        };
      }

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
    setActiveTab('notes');
    setShowNoteForm(true);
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
    setIsNafis(isNafisNote(note));
    setIsFeatured(Boolean(note.isFeatured));
    setExtractedPages([]);
    setExtractError('');
    setFormError('');
    setNoteStatusMsg('');
    setMigrateStatus(null);
    setLastSavedNote(null);

    try {
      const secretSnap = await getDoc(doc(db, 'noteSecrets', note.id));
      if (secretSnap.exists()) {
        const sData = secretSnap.data() as {
          driveUrl?: string;
          driveFileId?: string;
          storagePath?: string;
        };
        const savedDriveUrl = sData.driveUrl || '';
        setDriveUrl(savedDriveUrl);
        setOriginalDriveUrl(savedDriveUrl);
        setDriveFileId(sData.driveFileId || '');
        setNoteStoragePath(sData.storagePath || '');
      } else {
        setDriveUrl('');
        setOriginalDriveUrl('');
        setDriveFileId('');
        setNoteStoragePath('');
      }
    } catch {
      setDriveUrl('');
      setOriginalDriveUrl('');
      setDriveFileId('');
      setNoteStoragePath('');
    }
  };

  const handleMigrateNoteToStorage = async () => {
    if (!user || !isVerifiedAdmin || !editingNoteId || migratingStorage) return;
    if (driveUrl.trim() !== originalDriveUrl.trim()) {
      setMigrateStatus({
        ok: false,
        text: 'تم تعديل رابط Drive. اضغط «حفظ التعديلات» أولاً ثم انسخ للتخزين المحمي.',
      });
      return;
    }

    setMigratingStorage(true);
    setMigrateStatus(null);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/admin/migrate-storage', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ noteId: editingNoteId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        storagePath?: string;
        alreadyMigrated?: boolean;
        error?: string;
      };
      if (!res.ok || !data.storagePath) {
        setMigrateStatus({
          ok: false,
          text: data.error || 'تعذر نسخ الملف للتخزين المحمي حالياً.',
        });
        return;
      }
      setNoteStoragePath(data.storagePath);
      setMigrateStatus({
        ok: true,
        text: data.alreadyMigrated
          ? 'الملف محفوظ مسبقاً في التخزين الخاص المحمي ✓'
          : 'تم نسخ الملف إلى التخزين الخاص المحمي بنجاح ✓',
      });
    } catch {
      setMigrateStatus({
        ok: false,
        text: 'تعذر الاتصال بالخادم لنسخ الملف للتخزين المحمي.',
      });
    } finally {
      setMigratingStorage(false);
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
        isNafis,
        isFeatured,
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
      const driveUrlChanged = Boolean(editingNoteId) && cleanDriveUrl !== originalDriveUrl.trim();
      const secretPayload: Record<string, unknown> = {
        driveUrl: cleanDriveUrl,
        driveFileId: activeDriveFileId.slice(0, 150),
        ownerUid: user.uid,
        updatedAt: serverTimestamp(),
      };
      if (driveUrlChanged || !cleanDriveUrl) {
        // Clear cached private Storage path so modified Drive links never serve an outdated PDF
        secretPayload.storagePath = '';
      }
      batch.set(secretRef, secretPayload, { merge: true });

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
        isNafis,
        isFeatured,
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

  const handleToggleNoteFeatured = async (note: StudyNote) => {
    if (!isVerifiedAdmin || togglingFeaturedId === note.id) return;
    const nextFeatured = !note.isFeatured;
    setTogglingFeaturedId(note.id);
    try {
      await updateDoc(doc(db, 'notes', note.id), {
        isFeatured: nextFeatured,
        updatedAt: serverTimestamp(),
      });
      setAdminNotes((prev) =>
        prev.map((item) =>
          item.id === note.id ? { ...item, isFeatured: nextFeatured } : item
        )
      );
      onNotesChanged();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notes/${note.id}`);
    } finally {
      setTogglingFeaturedId(null);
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

  const resetBundleForm = (keepFeedback = false) => {
    setEditingBundleId(null);
    setBundleTitle('');
    setBundleSubtitle('');
    setBundleNoteIds([]);
    setBundleDiscountMode('percent');
    setBundleDiscountPercent('20');
    setBundleCustomPrice('');
    setBundleIsActive(true);
    setBundleIsFeatured(false);
    setBundleNoteSearch('');
    setBundleFormError('');
    if (!keepFeedback) {
      setBundleStatusMsg('');
    }
  };

  const toLatinDigits = (raw: string) =>
    raw
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٫,،]/g, '.')
      .trim();

  const handleEditBundle = (bundle: StoreBundle) => {
    const validPaidIds = new Set(adminNotes.filter((n) => n.price > 0).map((n) => n.id));
    const rawIds = Array.isArray(bundle.noteIds) ? bundle.noteIds : [];
    const cleanedIds = Array.from(new Set(rawIds.filter((id) => validPaidIds.has(id))));
    const removedMissingCount = rawIds.length - cleanedIds.length;
    const resolvedMode: BundleDiscountMode =
      bundle.discountMode === 'fixed' ? 'fixed' : 'percent';

    setActiveTab('bundles');
    setShowBundleForm(true);
    setEditingBundleId(bundle.id);
    setBundleTitle(bundle.title || '');
    setBundleSubtitle(bundle.subtitle || '');
    setBundleNoteIds(cleanedIds);
    setBundleDiscountMode(resolvedMode);
    setBundleDiscountPercent(
      typeof bundle.discountPercent === 'number' && bundle.discountMode !== 'auto'
        ? String(bundle.discountPercent)
        : '20'
    );
    setBundleCustomPrice(
      resolvedMode === 'fixed' && typeof bundle.customPrice === 'number'
        ? String(bundle.customPrice)
        : ''
    );
    setBundleIsActive(bundle.isActive !== false);
    setBundleIsFeatured(Boolean(bundle.isFeatured));
    setBundleFormError(
      removedMissingCount > 0
        ? `تمت إزالة ${removedMissingCount} مذكرة لم تعد متوفرة أو تحولت لمجانية؛ تأكد من اختيار مذكرتين على الأقل قبل الحفظ.`
        : ''
    );
    setBundleStatusMsg('');
  };

  const handleToggleBundleNote = (noteId: string) => {
    setBundleFormError('');
    setBundleNoteIds((prev) =>
      prev.includes(noteId)
        ? prev.filter((id) => id !== noteId)
        : prev.length >= FIELD_LIMITS.maxBundleNotes
        ? prev
        : [...prev, noteId]
    );
  };

  const handleSaveBundle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerifiedAdmin) return;

    const validPaidIds = new Set(adminNotes.filter((n) => n.price > 0).map((n) => n.id));
    const cleanTitle = bundleTitle.trim().slice(0, FIELD_LIMITS.bundleTitleMax);
    const cleanSubtitle = bundleSubtitle.trim().slice(0, FIELD_LIMITS.bundleSubtitleMax);
    const uniqueNoteIds = Array.from(
      new Set(bundleNoteIds.filter((id) => Boolean(id) && validPaidIds.has(id)))
    ).slice(0, FIELD_LIMITS.maxBundleNotes);

    setBundleFormError('');
    setBundleStatusMsg('');

    if (cleanTitle.length < 2) {
      setBundleFormError('يرجى كتابة عنوان واضح للباقة (حرفين على الأقل).');
      return;
    }
    if (uniqueNoteIds.length < 2) {
      setBundleFormError('اختر مذكرتين مدفوعتين على الأقل لتكوين الباقة.');
      return;
    }

    const rawPercent = toLatinDigits(bundleDiscountPercent);
    const rawCustomPrice = toLatinDigits(bundleCustomPrice);
    const numericPercent = Number(rawPercent);
    const numericCustomPrice = Number(rawCustomPrice);

    if (bundleDiscountMode === 'percent') {
      if (!rawPercent || !Number.isFinite(numericPercent) || numericPercent < 0 || numericPercent > 90) {
        setBundleFormError('يرجى إدخال نسبة خصم صحيحة بين 0 و 90%.');
        return;
      }
    }

    if (bundleDiscountMode === 'fixed') {
      if (
        !rawCustomPrice ||
        !Number.isFinite(numericCustomPrice) ||
        numericCustomPrice < 0 ||
        numericCustomPrice > 1000000
      ) {
        setBundleFormError('يرجى إدخال السعر النهائي الثابت للباقة بشكل صحيح.');
        return;
      }
    }

    const parsedPercent = Math.max(0, Math.min(90, Math.round(numericPercent || 0)));
    const parsedCustomPrice = Math.max(
      0,
      Math.min(1000000, Math.round((numericCustomPrice || 0) * 100) / 100)
    );

    setSavingBundle(true);
    const targetEditId = editingBundleId;
    const bundleId = targetEditId || `bundle_${Date.now()}`;
    const effectiveMode: BundleDiscountMode =
      bundleDiscountMode === 'fixed' ? 'fixed' : 'percent';
    try {
      const bundleRef = doc(db, 'bundles', bundleId);
      const basePayload = {
        title: cleanTitle,
        subtitle: cleanSubtitle,
        noteIds: uniqueNoteIds,
        discountMode: effectiveMode,
        discountPercent: effectiveMode === 'percent' ? parsedPercent : 0,
        customPrice: effectiveMode === 'fixed' ? parsedCustomPrice : 0,
        isActive: bundleIsActive,
        isFeatured: bundleIsFeatured,
        updatedAt: serverTimestamp(),
      };

      if (targetEditId) {
        await updateDoc(bundleRef, basePayload);
      } else {
        await setDoc(bundleRef, {
          ...basePayload,
          ownerUid: user.uid,
          createdAt: serverTimestamp(),
        });
      }

      setAdminBundles((prev) => {
        const optimisticItem: StoreBundle = {
          id: bundleId,
          title: cleanTitle,
          subtitle: cleanSubtitle,
          noteIds: uniqueNoteIds,
          discountMode: effectiveMode,
          discountPercent: effectiveMode === 'percent' ? parsedPercent : 0,
          customPrice: effectiveMode === 'fixed' ? parsedCustomPrice : 0,
          isActive: bundleIsActive,
          isFeatured: bundleIsFeatured,
          ownerUid: user.uid,
        };
        const withoutOld = prev.filter((b) => b.id !== bundleId);
        return [optimisticItem, ...withoutOld];
      });

      resetBundleForm(true);
      setShowBundleForm(false);
      setBundleStatusMsg(
        targetEditId
          ? 'تم حفظ تعديلات الباقة بنجاح وتحديثها في المتجر.'
          : 'تم إضافة الباقة الجديدة بنجاح ونشرها.'
      );
      await loadAdminBundles();
      onBundlesChanged();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.toLowerCase().includes('permission') || errMsg.toLowerCase().includes('insufficient')) {
        handleFirestoreError(err, OperationType.WRITE, `bundles/${bundleId}`);
      }
      setBundleFormError(`تعذر حفظ الباقة: ${errMsg}`);
    } finally {
      setSavingBundle(false);
    }
  };

  const handleToggleBundleActive = async (bundle: StoreBundle) => {
    if (!isVerifiedAdmin) return;
    try {
      await updateDoc(doc(db, 'bundles', bundle.id), {
        isActive: !bundle.isActive,
        updatedAt: serverTimestamp(),
      });
      setBundleStatusMsg(
        !bundle.isActive
          ? `تم إظهار «${bundle.title}» في المتجر.`
          : `تم إخفاء «${bundle.title}» عن المتجر.`
      );
      await loadAdminBundles();
      onBundlesChanged();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `bundles/${bundle.id}`);
    }
  };

  const handleToggleBundleFeatured = async (bundle: StoreBundle) => {
    if (!isVerifiedAdmin || togglingFeaturedId === bundle.id) return;
    const nextFeatured = !bundle.isFeatured;
    setTogglingFeaturedId(bundle.id);
    try {
      await updateDoc(doc(db, 'bundles', bundle.id), {
        isFeatured: nextFeatured,
        updatedAt: serverTimestamp(),
      });
      setAdminBundles((prev) =>
        prev.map((item) =>
          item.id === bundle.id ? { ...item, isFeatured: nextFeatured } : item
        )
      );
      setBundleStatusMsg(
        nextFeatured
          ? `تم تمييز «${bundle.title}» ضمن الأكثر طلباً.`
          : `تمت إزالة تمييز «${bundle.title}» من الأكثر طلباً.`
      );
      onBundlesChanged();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `bundles/${bundle.id}`);
    } finally {
      setTogglingFeaturedId(null);
    }
  };

  const handleDeleteBundle = async (bundle: StoreBundle) => {
    if (!isVerifiedAdmin) return;
    try {
      await deleteDoc(doc(db, 'bundles', bundle.id));
      if (editingBundleId === bundle.id) {
        resetBundleForm();
        setShowBundleForm(false);
      }
      setBundleStatusMsg(`تم حذف الباقة «${bundle.title}» بنجاح.`);
      await loadAdminBundles();
      onBundlesChanged();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `bundles/${bundle.id}`);
    }
  };

  const handlePublishBundleNotes = async (noteIdsToPublish: string[]) => {
    if (!isVerifiedAdmin || noteIdsToPublish.length === 0) return;
    const uniqueIds = Array.from(new Set(noteIdsToPublish));
    try {
      const batch = writeBatch(db);
      uniqueIds.forEach((nId) => {
        batch.update(doc(db, 'notes', nId), {
          isPublished: true,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      setBundleStatusMsg(`تم نشر ${uniqueIds.length} مذكرة وإظهارها في المتجر والباقات بنجاح.`);
      await loadAdminNotes();
      onNotesChanged();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'notes');
    }
  };

  const persistStoreSettings = async (
    nextSettings: StoreSettings,
    targetFeedback: 'settings' | 'stages' | 'promo' | 'bundles'
  ) => {
    if (!isVerifiedAdmin) return;

    const cleanPhone = nextSettings.whatsappNumber.replace(/[^0-9]/g, '');
    if (!WHATSAPP_PATTERN.test(cleanPhone)) {
      const msg =
        'يرجى إدخال رقم واتساب دولي صحيح بالأرقام فقط (8 إلى 20 رقماً، مثال: 966541334071).';
      if (targetFeedback === 'settings') setSettingsStatusMsg(msg);
      else if (targetFeedback === 'promo') setPromoStatusMsg(msg);
      else if (targetFeedback === 'bundles') setBundleStatusMsg(msg);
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
      promoBannerEnabled: nextSettings.promoBannerEnabled !== false,
      promoBannerText: (nextSettings.promoBannerText || '')
        .trim()
        .slice(0, FIELD_LIMITS.promoBannerMax),
      promoBannerStyle: nextSettings.promoBannerStyle || 'emerald',
      hiddenAutoBundleGrades: Array.from(
        new Set((nextSettings.hiddenAutoBundleGrades || []).map((g) => g.trim()).filter(Boolean))
      ).slice(0, FIELD_LIMITS.maxHiddenBundleGrades),
      appIconUrl: (nextSettings.appIconUrl || '').trim().slice(0, FIELD_LIMITS.appIconMax),
      isQuizClosed: Boolean(nextSettings.isQuizClosed),
      closedQuizMessage:
        (nextSettings.closedQuizMessage || '')
          .trim()
          .slice(0, FIELD_LIMITS.closedQuizMessageMax) ||
        'قسم الأسئلة الإلكترونية مغلق حالياً للتجهيز، نعود قريباً.',
      isSpeedReadingClosed: Boolean(nextSettings.isSpeedReadingClosed),
      closedSpeedReadingMessage:
        (nextSettings.closedSpeedReadingMessage || '')
          .trim()
          .slice(0, FIELD_LIMITS.closedSpeedReadingMessageMax) ||
        'قسم القراءة السريعة مغلق حالياً للتجهيز، نعود قريباً.',
    };

    setSavingSettings(true);
    setSettingsStatusMsg('');
    setStagesStatusMsg('');
    setPromoStatusMsg('');
    if (targetFeedback === 'bundles') setBundleStatusMsg('');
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
      } else if (targetFeedback === 'promo') {
        setPromoStatusMsg('تم حفظ الشريط الدعائي ونظام الخصومات وتحديثهما في المتجر مباشرة.');
      } else if (targetFeedback === 'bundles') {
        setBundleStatusMsg('تم تحديث حالة الباقات التلقائية في المتجر بنجاح.');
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

  const handleToggleQuizClosed = async () => {
    await persistStoreSettings(
      {
        ...settingsForm,
        isQuizClosed: !settingsForm.isQuizClosed,
      },
      'settings'
    );
  };

  const handleToggleSpeedReadingClosed = async () => {
    await persistStoreSettings(
      {
        ...settingsForm,
        isSpeedReadingClosed: !settingsForm.isSpeedReadingClosed,
      },
      'settings'
    );
  };

  const certificatesClosed = isCertificatesSectionClosed(settingsForm);

  const handleToggleCertificatesClosed = async () => {
    await persistStoreSettings(
      {
        ...settingsForm,
        closedSubjects: withCertificatesClosed(settingsForm, !certificatesClosed),
      },
      'settings'
    );
  };

  const certificatesFloatHidden = isCertificatesFloatHidden(settingsForm);

  const handleToggleCertificatesFloat = async () => {
    await persistStoreSettings(
      {
        ...settingsForm,
        closedSubjects: withCertificatesFloatHidden(settingsForm, !certificatesFloatHidden),
      },
      'settings'
    );
  };

  const howtoFloatHidden = isHowToFloatHidden(settingsForm);

  const handleToggleHowToFloat = async () => {
    await persistStoreSettings(
      {
        ...settingsForm,
        closedSubjects: withHowToFloatHidden(settingsForm, !howtoFloatHidden),
      },
      'settings'
    );
  };

  const certificatesShareLink =
    typeof window === 'undefined' ? '' : `${window.location.origin}/?section=certificates`;
  const [certificatesLinkCopied, setCertificatesLinkCopied] = useState(false);

  const copyCertificatesShareLink = async () => {
    try {
      await navigator.clipboard.writeText(certificatesShareLink);
      setCertificatesLinkCopied(true);
      window.setTimeout(() => setCertificatesLinkCopied(false), 2400);
    } catch {
      setCertificatesLinkCopied(false);
    }
  };

  const defaultSemester = getDefaultSemester(settingsForm);

  const handleChangeDefaultSemester = async (value: DefaultSemester) => {
    await persistStoreSettings(
      {
        ...settingsForm,
        closedSubjects: withDefaultSemester(settingsForm, value),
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

  const handleAutoSelectFromWhatsApp = () => {
    const raw = whatsappOrderText.trim();
    if (!raw) {
      setWhatsappParseStatus('ألصق نص رسالة الواتساب أولاً.');
      return;
    }

    const normalizeMatch = (text: string) =>
      text
        .toLowerCase()
        .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/\s+/g, ' ')
        .trim();

    const normalizedFull = normalizeMatch(raw);
    const cleanedLines = raw
      .split(/\r?\n/)
      .map((line) =>
        line
          .replace(/^\s*(?:\d+[\.)\-]|[\-*•])\s*/, '')
          .replace(/^\s*المذكره?\s*:\s*/i, '')
          .replace(/\s*[—\-–]\s*\d.*$/, '')
          .replace(/\([^)]*\)\s*$/, '')
          .trim()
      )
      .filter((l) => l.length >= 3)
      .map(normalizeMatch);

    const matchedIds: string[] = [];
    const sortedNotes = [...adminNotes].sort(
      (a, b) => normalizeMatch(b.title).length - normalizeMatch(a.title).length
    );

    for (const note of sortedNotes) {
      if (matchedIds.length >= 30) break;
      const nTitle = normalizeMatch(note.title);
      if (nTitle.length < 3) continue;
      const inFull = normalizedFull.includes(nTitle);
      const inLines = cleanedLines.some(
        (ln) => ln === nTitle || ln.includes(nTitle) || (ln.length >= 6 && nTitle.includes(ln))
      );
      if (inFull || inLines) {
        matchedIds.push(note.id);
      }
    }

    if (matchedIds.length === 0) {
      setWhatsappParseStatus('لم يتم العثور على أسماء مذكرات مطابقة داخل الرسالة.');
      return;
    }

    setSelectedCodeNoteIds(matchedIds);
    setCodeFormError('');
    setWhatsappParseStatus(`تم تحديد (${matchedIds.length}) مذكرة تلقائياً من الرسالة ✓`);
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
      const idToken = await user.getIdToken();
      const hours = Math.max(1, Number(codeExpiryHours) || 24);
      const cleanBuyer = codeBuyerLabel.trim().slice(0, 80);

      const res = await fetch('/api/admin/download-codes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          noteIds: targetNotes.map((n) => n.id),
          buyerLabel: cleanBuyer,
          expiryHours: hours,
        }),
      });

      const parsed = await parseAdminApiResponse<{ item?: DownloadCodeItem; error?: string }>(
        res,
        'تعذر إنشاء كود التحميل. تأكد من صلاحية الحساب وحاول مجدداً.'
      );
      if (!parsed.ok || !parsed.data.item) {
        setCodeFormError(
          parsed.errorMessage || 'تعذر إنشاء كود التحميل. تأكد من صلاحية الحساب وحاول مجدداً.'
        );
        return;
      }

      setLatestCreatedCode(parsed.data.item);
      setCodeBuyerLabel('');
      await loadDownloadCodes();
    } catch {
      setCodeFormError('تعذر الاتصال بالخادم لإنشاء كود التحميل.');
    } finally {
      setCreatingCode(false);
    }
  };

  const handleToggleCodeRevoke = async (item: DownloadCodeItem) => {
    if (!user || !isVerifiedAdmin) return;
    setCodeFormError('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/admin/download-codes', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          code: item.code,
          action: item.isRevoked ? 'activate' : 'revoke',
        }),
      });
      const parsed = await parseAdminApiResponse<{ error?: string }>(
        res,
        'تعذر تحديث حالة الكود.'
      );
      if (!parsed.ok) {
        setCodeFormError(parsed.errorMessage);
        return;
      }
      await loadDownloadCodes();
    } catch {
      setCodeFormError('تعذر الاتصال بالخادم لتحديث حالة الكود.');
    }
  };

  const handleDeleteDownloadCode = async (code: string) => {
    if (!user || !isVerifiedAdmin) return;
    setCodeFormError('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/admin/download-codes', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ code }),
      });
      const parsed = await parseAdminApiResponse<{ error?: string }>(res, 'تعذر حذف الكود.');
      if (!parsed.ok) {
        setCodeFormError(parsed.errorMessage);
        return;
      }
      if (latestCreatedCode?.code === code) setLatestCreatedCode(null);
      await loadDownloadCodes();
    } catch {
      setCodeFormError('تعذر الاتصال بالخادم لحذف الكود.');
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
        appInstallCount: 0,
        updatedAt: serverTimestamp(),
      });

      const [statsSnap, dailySnap, dlDailySnap] = await Promise.all([
        getDocs(query(collection(db, 'noteStats'), limit(200))),
        getDocs(query(collection(db, 'storeAnalytics'), limit(60))),
        getDocs(query(collection(db, 'downloadAnalytics'), limit(60))).catch(() => null),
      ]);

      const batch = writeBatch(db);
      let hasBatchOps = false;
      statsSnap.docs.forEach((d) => {
        batch.set(d.ref, {
          downloadCount: 0,
          viewCount: 0,
          updatedAt: serverTimestamp(),
        });
        hasBatchOps = true;
      });
      dailySnap.docs.forEach((d) => {
        if (d.id.startsWith('day_')) {
          batch.delete(d.ref);
          hasBatchOps = true;
        }
      });
      if (hasBatchOps) {
        await batch.commit();
      }

      try {
        const dlBatch = writeBatch(db);
        dlBatch.set(doc(db, 'downloadAnalytics', 'main'), {
          downloadCount: 0,
          paidCount: 0,
          freeCount: 0,
          updatedAt: serverTimestamp(),
        });
        if (dlDailySnap) {
          dlDailySnap.docs.forEach((d) => {
            if (d.id.startsWith('day_')) {
              dlBatch.delete(d.ref);
            }
          });
        }
        await dlBatch.commit();
      } catch {
        // Optional if downloadAnalytics rules not yet deployed
      }

      setStoreAnalytics({
        visitCount: 0,
        uniqueVisitorCount: 0,
        appInstallCount: 0,
        updatedAtMs: Date.now(),
      });
      setDailyVisits((prev) =>
        prev.map((d) => ({ ...d, visitCount: 0, uniqueVisitorCount: 0, appInstallCount: 0 }))
      );
      setDownloadAnalytics({ downloadCount: 0, paidCount: 0, freeCount: 0 });
      setDailyDownloads((prev) =>
        prev.map((d) => ({ ...d, downloadCount: 0, paidCount: 0, freeCount: 0 }))
      );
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

  const totalNoteViews = adminNotes.reduce((sum, n) => sum + (noteViewCounts[n.id] || 0), 0);
  const totalNoteDownloads = adminNotes.reduce(
    (sum, n) => sum + (noteDownloadCounts[n.id] || 0),
    0
  );
  const todayVisits =
    dailyVisits.length > 0 ? dailyVisits[dailyVisits.length - 1] : null;
  const todayDownloads =
    dailyDownloads.length > 0 ? dailyDownloads[dailyDownloads.length - 1] : null;
  const totalDownloadsDisplay = Math.max(downloadAnalytics.downloadCount, totalNoteDownloads);
  const activeCodesCount = downloadCodes.filter(
    (c) => !c.isRevoked && !(c.expiresAtMs > 0 && c.expiresAtMs <= Date.now())
  ).length;
  const publishedNotesCount = adminNotes.filter((n) => n.isPublished).length;
  const conversionRate =
    totalNoteViews > 0 ? Math.min(100, Math.round((totalNoteDownloads / totalNoteViews) * 100)) : 0;

  const navItems: Array<{
    id: 'notes' | 'bundles' | 'quiz' | 'codes' | 'analytics' | 'settings';
    label: string;
    meta?: string;
    icon: typeof BarChart3;
  }> = [
    {
      id: 'notes',
      label: 'المذكرات',
      meta: `${adminNotes.length}`,
      icon: BookOpen,
    },
    {
      id: 'bundles',
      label: 'الباقات',
      meta: `${adminBundles.length}`,
      icon: Package,
    },
    {
      id: 'quiz',
      label: 'الأسئلة',
      meta: settingsForm.isQuizClosed
        ? 'مغلق'
        : settingsForm.isSpeedReadingClosed
          ? 'القراءة مغلقة'
          : undefined,
      icon: ClipboardCheck,
    },
    {
      id: 'codes',
      label: 'الأكواد',
      meta: `${activeCodesCount}`,
      icon: KeyRound,
    },
    {
      id: 'analytics',
      label: 'الإحصائيات',
      icon: BarChart3,
    },
    {
      id: 'settings',
      label: 'إعدادات المتجر',
      meta: settingsForm.isStoreClosed ? 'مغلق' : undefined,
      icon: Settings,
    },
  ];

  const handleSelectNavTab = (tabId: typeof activeTab) => {
    setActiveTab(tabId);
    loadTabData(tabId);
    setSidebarOpen(false);
  };

  // The sections below live inside the settings tab, so the sidebar jumps there
  // and scrolls the matching card into view instead of duplicating the controls.
  const goToSettingsCard = (cardId: string) => {
    setSettingsSubTab('general');
    handleSelectNavTab('settings');
    window.setTimeout(() => {
      const el = document.getElementById(cardId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  };

  const navGroups: Array<{
    title: string;
    items: Array<{ key: string; label: string; meta?: string; icon: typeof Settings; onClick: () => void; active: boolean }>;
  }> = [
    {
      title: 'المحتوى',
      items: [
        {
          key: 'notes',
          label: 'المذكرات',
          meta: `${publishedNotesCount}`,
          icon: BookOpen,
          onClick: () => handleSelectNavTab('notes'),
          active: activeTab === 'notes',
        },
        {
          key: 'bundles',
          label: 'الباقات',
          meta: `${adminBundles.filter((b) => b.isActive).length}`,
          icon: Package,
          onClick: () => handleSelectNavTab('bundles'),
          active: activeTab === 'bundles',
        },
      ],
    },
    {
      title: 'الأقسام',
      items: [
        {
          key: 'quiz-section',
          label: 'الأسئلة',
          meta: settingsForm.isQuizClosed ? 'مغلق' : 'مفتوح',
          icon: ClipboardCheck,
          onClick: () => goToSettingsCard('quiz-lock-card'),
          active: false,
        },
        {
          key: 'speed-section',
          label: 'القراءة السريعة',
          meta: settingsForm.isSpeedReadingClosed ? 'مغلق' : 'مفتوح',
          icon: Gauge,
          onClick: () => goToSettingsCard('speed-lock-card'),
          active: false,
        },
        {
          key: 'certificates-section',
          label: 'الشهادات',
          meta: certificatesClosed ? 'مغلق' : 'مفتوح',
          icon: Award,
          onClick: () => goToSettingsCard('certificates-lock-card'),
          active: false,
        },
      ],
    },
    {
      title: 'البيانات',
      items: [
        {
          key: 'analytics',
          label: 'الإحصائيات',
          icon: BarChart3,
          onClick: () => handleSelectNavTab('analytics'),
          active: activeTab === 'analytics',
        },
        {
          key: 'codes',
          label: 'الأكواد',
          meta: `${activeCodesCount}`,
          icon: KeyRound,
          onClick: () => handleSelectNavTab('codes'),
          active: activeTab === 'codes',
        },
      ],
    },
    {
      title: 'الإعدادات',
      items: [
        {
          key: 'settings',
          label: 'إعدادات المتجر',
          meta: settingsForm.isStoreClosed ? 'مغلق' : undefined,
          icon: Settings,
          onClick: () => handleSelectNavTab('settings'),
          active: activeTab === 'settings',
        },
      ],
    },
  ];

  const storeStatusRows: Array<{
    label: string;
    open: boolean;
    onToggle: () => void;
  }> = [
    { label: 'المتجر', open: !settingsForm.isStoreClosed, onToggle: handleToggleStoreClosed },
    { label: 'الأسئلة', open: !settingsForm.isQuizClosed, onToggle: handleToggleQuizClosed },
    {
      label: 'القراءة السريعة',
      open: !settingsForm.isSpeedReadingClosed,
      onToggle: handleToggleSpeedReadingClosed,
    },
    { label: 'الشهادات', open: !certificatesClosed, onToggle: handleToggleCertificatesClosed },
  ];

  const renderSidebar = (inDrawer: boolean) => (
    <div
      className={`bg-white border border-[#E5E3DC] rounded-xl p-2 space-y-2 ${
        inDrawer ? '' : 'sticky top-4'
      }`}
    >
      <div className="rounded-lg bg-[#FAF9F6] border border-[#E5E3DC] p-2 space-y-1">
        <p className="text-[11px] font-extrabold text-[#141413] px-1 pb-1">حالة المتجر</p>
        {storeStatusRows.map((row) => (
          <button
            key={row.label}
            type="button"
            disabled={savingSettings}
            onClick={row.onToggle}
            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-white transition-colors disabled:opacity-60"
          >
            <span className="text-[11px] font-semibold text-[#141413]">{row.label}</span>
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                row.open
                  ? 'bg-[#0F5C4D]/10 text-[#0F5C4D]'
                  : 'bg-red-50 text-red-600 border border-red-200'
              }`}
            >
              {row.open ? <LockOpen className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
              {row.open ? 'مفتوح' : 'مغلق'}
            </span>
          </button>
        ))}
      </div>

      {navGroups.map((group) => (
        <div key={group.title} className="space-y-0.5">
          <p className="text-[10px] font-bold text-[#8E8B82] px-2 pt-1">{group.title}</p>
          {group.items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  item.active
                    ? 'bg-[#0F5C4D] text-white'
                    : 'text-[#5C5A54] hover:bg-[#F2EFE9] hover:text-[#141413]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
                {item.meta && (
                  <span
                    className={`ms-auto text-[10px] font-mono-num tabular-nums ${
                      item.active ? 'text-white/80' : 'text-[#8E8B82]'
                    }`}
                  >
                    {item.meta}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4">
      {/* Minimal Admin Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E5E3DC]">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-[#141413] truncate">لوحة الإدارة</h1>
          {settingsForm.isStoreClosed && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold whitespace-nowrap">
              <Lock className="w-3 h-3" />
              <span>المتجر مغلق</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenStorefront}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141413] hover:bg-[#F2EFE9] border border-[#E5E3DC] bg-white rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Store className="w-3.5 h-3.5" />
            <span>المتجر</span>
          </button>

          <button
            type="button"
            onClick={() => signOut(auth)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#5C5A54] hover:text-[#141413] border border-[#E5E3DC] bg-white rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>خروج</span>
          </button>
        </div>
      </div>

      {/* Slim Unified Metrics Strip + Refresh */}
      <div className="bg-white border border-[#E5E3DC] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-[#5C5A54]">الزيارات:</span>
            <strong className="font-mono-num tabular-nums text-sm text-[#141413]">
              {(visitCounters.store ?? storeAnalytics.visitCount).toLocaleString('en-US')}
            </strong>
            <span className="text-[11px] text-[#0F5C4D] font-mono-num tabular-nums font-semibold">
              (اليوم {(visitCounters.storeToday ?? (todayVisits ? todayVisits.visitCount : 0)).toLocaleString('en-US')})
            </span>
          </div>

          <div className="w-px h-4 bg-[#E5E3DC] hidden sm:block" aria-hidden="true" />

          <div className="flex items-center gap-1.5">
            <span className="text-[#5C5A54]">زوار الأسئلة:</span>
            <strong className="font-mono-num tabular-nums text-sm text-[#141413]">
              {(visitCounters.quiz ?? 0).toLocaleString('en-US')}
            </strong>
            {visitCounters.quizToday !== null && (
              <span className="text-[11px] text-[#0F5C4D] font-mono-num tabular-nums font-semibold">
                (اليوم {visitCounters.quizToday.toLocaleString('en-US')})
              </span>
            )}
          </div>

          <div className="w-px h-4 bg-[#E5E3DC] hidden sm:block" aria-hidden="true" />

          <div className="flex items-center gap-1.5">
            <span className="text-[#5C5A54]">التحميلات:</span>
            <strong className="font-mono-num tabular-nums text-sm text-[#0F5C4D]">
              {totalDownloadsDisplay.toLocaleString('en-US')}
            </strong>
            <span className="text-[11px] text-[#5C5A54] font-mono-num tabular-nums">
              (اليوم {(todayDownloads ? todayDownloads.downloadCount : 0).toLocaleString('en-US')})
            </span>
          </div>

          <div className="w-px h-4 bg-[#E5E3DC] hidden sm:block" aria-hidden="true" />

          <div className="flex items-center gap-1.5">
            <span className="text-[#5C5A54]">تثبيت التطبيق:</span>
            <strong className="font-mono-num tabular-nums text-sm text-[#0F5C4D]">
              {storeAnalytics.appInstallCount.toLocaleString('en-US')}
            </strong>
            <span className="text-[11px] text-[#5C5A54] font-mono-num tabular-nums">
              (اليوم {(todayVisits ? todayVisits.appInstallCount : 0).toLocaleString('en-US')})
            </span>
          </div>

          <div className="w-px h-4 bg-[#E5E3DC] hidden md:block" aria-hidden="true" />

          <div className="hidden md:flex items-center gap-1.5">
            <span className="text-[#5C5A54]">المنشورة:</span>
            <strong className="font-mono-num tabular-nums text-sm text-[#141413]">
              {publishedNotesCount}
            </strong>
          </div>
        </div>

        <button
          type="button"
          onClick={loadAnalytics}
          disabled={loadingAnalytics}
          title="تحديث العدادات"
          aria-label="تحديث العدادات"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#5C5A54] hover:text-[#141413] hover:bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg transition-colors shrink-0"
        >
          <RotateCcw className={`w-3.5 h-3.5 ${loadingAnalytics ? 'animate-spin' : ''}`} />
          <span>تحديث</span>
        </button>
      </div>

      {/* Sidebar navigation: a fixed column on desktop, a drawer on mobile */}
      <div className="lg:hidden flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-xs font-bold text-[#141413]"
        >
          <Menu className="w-4 h-4" />
          <span>الأقسام</span>
        </button>
        <span className="text-xs font-bold text-[#141413]">
          {navItems.find((item) => item.id === activeTab)?.label || ''}
        </span>
      </div>

      {sidebarOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/50"
          onClick={() => setSidebarOpen(false)}
        >
          <div
            className="absolute inset-y-0 right-0 w-[290px] max-w-[86vw] bg-[#FAF9F6] p-2 overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1 pb-2">
              <span className="text-sm font-extrabold text-[#141413]">أقسام اللوحة</span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="إغلاق القائمة"
                className="w-7 h-7 rounded-lg bg-white border border-[#E5E3DC] text-[#5C5A54] flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {renderSidebar(true)}
          </div>
        </div>
      )}

      <div className="lg:grid lg:grid-cols-[240px_1fr] lg:gap-5 lg:items-start">
        <aside className="hidden lg:block">{renderSidebar(false)}</aside>

      {/* Active Section Content */}
      <div className="min-w-0">


      {activeTab === 'notes' ? (
        showNoteForm || editingNoteId ? (
          <form
            onSubmit={handleSaveNote}
            className="bg-white border border-[#E5E3DC] rounded-xl p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E5E3DC]">
              <h2 className="text-base font-bold text-[#141413]">
                {editingNoteId ? 'تعديل المذكرة' : 'إضافة مذكرة جديدة'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  resetNoteForm();
                  setShowNoteForm(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>العودة للقائمة</span>
              </button>
            </div>

            {/* Section 1: PDF Source & Preview */}
            <div className="space-y-2.5">
              <label className="block">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#141413] mb-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#0F5C4D]" />
                  <span>رابط ملف PDF من Google Drive</span>
                </span>
                <input
                  type="url"
                  value={driveUrl}
                  onChange={(e) => setDriveUrl(e.target.value)}
                  maxLength={FIELD_LIMITS.driveUrlMax}
                  placeholder="https://drive.google.com/file/d/..."
                  dir="ltr"
                  className="w-full px-3 py-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-xs text-[#141413] font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExtractDrive}
                  disabled={extracting}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {extracting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>استخراج 7 صفحات معاينة</span>
                </button>

                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0">
                  <FileUp className="w-3.5 h-3.5 text-[#5C5A54]" />
                  <span>رفع PDF من الجهاز</span>
                  <input
                    type="file"
                    accept="application/pdf"
                    onChange={handleUploadPdfFallback}
                    className="sr-only"
                  />
                </label>

                {editingNoteId && driveUrl.trim() && (
                  <button
                    type="button"
                    onClick={handleMigrateNoteToStorage}
                    disabled={migratingStorage || savingNote || extracting}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#0F5C4D]/35 hover:bg-[#0F5C4D]/10 disabled:opacity-60 text-[#0F5C4D] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {migratingStorage ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {migratingStorage
                        ? 'جارٍ النسخ...'
                        : noteStoragePath && driveUrl.trim() === originalDriveUrl.trim()
                        ? 'محفوظة بالتخزين المحمي ✓'
                        : 'نسخ للتخزين المحمي'}
                    </span>
                  </button>
                )}
              </div>

              <p className="text-[11px] text-[#5C5A54]">
                مشاركة Drive: «أي شخص لديه الرابط» — تُستخرج أول 7 صفحات كصور معاينة تلقائياً.
              </p>

              {migrateStatus && (
                <p
                  className={`text-xs rounded-md p-2.5 border ${
                    migrateStatus.ok
                      ? 'bg-[#0F5C4D]/10 border-[#0F5C4D]/25 text-[#0F5C4D] font-semibold'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {migrateStatus.text}
                </p>
              )}

              {extractError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-2.5">
                  {extractError}
                </p>
              )}

              {extractedPages.length > 0 && (
                <div className="pt-1">
                  <div className="text-[11px] font-semibold text-[#0F5C4D] mb-1.5">
                    تم تجهيز {extractedPages.length} صفحات معاينة:
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {extractedPages.map((src, i) => (
                      <div
                        key={i}
                        className="aspect-[3/4] rounded border border-[#E5E3DC] overflow-hidden bg-[#FAF9F6]"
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

            {/* Section 2: Note Details */}
            <div className="pt-4 border-t border-[#E5E3DC] space-y-3.5">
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">الفصل</span>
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
                    <option value="both">الفصلان (أو عام)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">الصف / القسم</span>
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
                    <div className="space-y-1.5">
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
                          placeholder="اكتب اسم المادة..."
                          className="w-full px-3 py-1.5 border border-[#E5E3DC] rounded-lg text-xs focus:outline-none focus:border-[#0F5C4D]"
                        />
                      )}
                    </div>
                  );
                })()}
              </div>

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
                  <span className="block text-xs font-semibold text-[#141413] mb-1">الصفحات</span>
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

              {Number(price) === 0 && (
                <p className="text-[11px] text-[#0F5C4D] bg-[#0F5C4D]/10 rounded-lg px-3 py-1.5 font-medium">
                  مذكرة مجانية: تُعرض صفحات المعاينة ويُحمَّل ملف PDF للطلاب مباشرة مع احتساب التحميلات.
                </p>
              )}

              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">
                  وصف المذكرة <span className="font-normal text-[#5C5A54]">(يظهر للطلاب في البطاقة والمعاينة — يُفضّل سطران مختصران)</span>
                </span>
                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.descriptionMax}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="مثال مختصر: شرح مبسط للمنهج · تدريبات محلولة · نماذج اختبارات PDF"
                  className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                />
              </label>

              {/* Compact Cover Picker Row */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <div className="w-12 h-16 rounded-md border border-[#E5E3DC] bg-[#FAF9F6] overflow-hidden flex items-center justify-center shrink-0">
                  {coverUrl ? (
                    <img
                      src={coverUrl}
                      alt="معاينة الغلاف"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-[9px] text-[#8E8B82] text-center px-1">ص1</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                    <ImagePlus className="w-3.5 h-3.5 text-[#0F5C4D]" />
                    <span>تغيير صورة الغلاف</span>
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
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#5C5A54] hover:text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                    >
                      <span>استخدام الصفحة 1</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {formError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                {formError}
              </p>
            )}

            {noteStatusMsg && (
              <div className="bg-[#0F5C4D]/10 border border-[#0F5C4D]/25 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[#0F5C4D] font-bold">{noteStatusMsg}</p>
                {lastSavedNote && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPreviewNote(lastSavedNote)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0F5C4D] text-white text-xs font-semibold rounded-md"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>معاينة</span>
                    </button>
                    <button
                      type="button"
                      onClick={onOpenStorefront}
                      className="px-2.5 py-1 bg-white border border-[#E5E3DC] text-[#141413] text-xs font-semibold rounded-md"
                    >
                      عرض في المتجر
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="pt-3 border-t border-[#E5E3DC] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPublished}
                    onChange={(e) => setIsPublished(e.target.checked)}
                    className="w-4 h-4 accent-[#0F5C4D]"
                  />
                  <span className="text-xs font-semibold text-[#141413]">
                    نشر في المتجر مباشرة
                  </span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isNafis}
                    onChange={(e) => setIsNafis(e.target.checked)}
                    className="w-4 h-4 accent-[#0F5C4D]"
                  />
                  <span className="text-xs font-semibold text-[#0F5C4D]">
                    تضمين في أيقونة «نافس» (مع بقائها في الصف والمادة)
                  </span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isFeatured}
                    onChange={(e) => setIsFeatured(e.target.checked)}
                    className="w-4 h-4 accent-[#0F5C4D]"
                  />
                  <span className="text-xs font-semibold text-[#141413]">
                    تمييز بـ «الأكثر طلباً»
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={savingNote || extracting}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#141413] hover:bg-[#2A2926] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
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
                    ? 'جارٍ استخراج الصفحات...'
                    : savingNote
                    ? 'جارٍ الحفظ...'
                    : editingNoteId
                    ? 'حفظ التعديلات'
                    : 'حفظ ونشر المذكرة'}
                </span>
              </button>
            </div>
          </form>
        ) : (
          /* Clean Full-Width Notes Catalog View */
          <div className="space-y-3">
            {/* Compact Single-Card Toolbar: Search, Filter & Add CTA */}
            <div className="bg-white border border-[#E5E3DC] rounded-xl p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="w-3.5 h-3.5 text-[#8E8B82] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={noteFilterSearch}
                    onChange={(e) => setNoteFilterSearch(e.target.value)}
                    placeholder="ابحث بالعنوان أو الوصف أو الصف..."
                    className="w-full pr-9 pl-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-xs focus:outline-none focus:border-[#0F5C4D]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {adminNotes.length === 0 && !loadingNotes && (
                    <button
                      type="button"
                      onClick={handleSeedSamplesToDb}
                      disabled={seedingSamples}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                    >
                      {seedingSamples ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>استيراد النماذج</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      resetNoteForm();
                      setShowNoteForm(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة مذكرة</span>
                  </button>
                </div>
              </div>

              {adminNotes.length > 0 && (() => {
                const gradeOptions = Array.from(
                  new Set(adminNotes.map((n) => normalizeGradeLabel(n.grade)).filter(Boolean))
                ).sort((a, b) => a.localeCompare(b, 'ar'));
                const subjectOptions = Array.from(
                  new Set(adminNotes.map((n) => (n.subject || '').trim()).filter(Boolean))
                ).sort((a, b) => a.localeCompare(b, 'ar'));
                const hasExtraFilters =
                  noteFilterSemester !== 'all' ||
                  noteFilterGrade !== 'all' ||
                  noteFilterSubject !== 'all' ||
                  noteFilterStatus !== 'all' ||
                  Boolean(noteFilterSearch.trim());
                const matchingCount = adminNotes.filter((note) => {
                  if (noteFilterStatus === 'published' && !note.isPublished) return false;
                  if (noteFilterStatus === 'draft' && note.isPublished) return false;
                  if (noteFilterStatus === 'free' && note.price > 0) return false;
                  if (noteFilterStatus === 'paid' && note.price === 0) return false;
                  if (noteFilterStatus === 'nafis' && !isNafisNote(note)) return false;
                  const semVal = note.semester || 'both';
                  if (noteFilterSemester !== 'all' && semVal !== noteFilterSemester) return false;
                  if (
                    noteFilterGrade !== 'all' &&
                    normalizeGradeLabel(note.grade) !== noteFilterGrade
                  ) {
                    return false;
                  }
                  if (
                    noteFilterSubject !== 'all' &&
                    (note.subject || '').trim() !== noteFilterSubject
                  ) {
                    return false;
                  }
                  const q = noteFilterSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    note.title.toLowerCase().includes(q) ||
                    (note.description || '').toLowerCase().includes(q) ||
                    normalizeGradeLabel(note.grade).toLowerCase().includes(q) ||
                    note.subject.toLowerCase().includes(q)
                  );
                }).length;

                return (
                  <div className="space-y-2.5">
                    {/* Semester, Grade & Subject Filters */}
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        aria-label="تصفية حسب الفصل الدراسي"
                        value={noteFilterSemester}
                        onChange={(e) =>
                          setNoteFilterSemester(
                            e.target.value as 'all' | 'first' | 'second' | 'both'
                          )
                        }
                        className={`w-full min-w-0 px-2.5 py-2 rounded-lg border text-[11px] sm:text-xs font-bold focus:outline-none focus:border-[#0F5C4D] transition-colors ${
                          noteFilterSemester !== 'all'
                            ? 'bg-[#0F5C4D]/[0.08] border-[#0F5C4D]/45 text-[#0A4237]'
                            : 'bg-[#FAF9F6] border-[#E5E3DC] text-[#141413]'
                        }`}
                      >
                        <option value="all">كل الفصول</option>
                        <option value="first">الفصل الأول</option>
                        <option value="second">الفصل الثاني</option>
                        <option value="both">الفصلان</option>
                      </select>

                      <select
                        aria-label="تصفية حسب الصف الدراسي"
                        value={noteFilterGrade}
                        onChange={(e) => setNoteFilterGrade(e.target.value)}
                        className={`w-full min-w-0 px-2.5 py-2 rounded-lg border text-[11px] sm:text-xs font-bold focus:outline-none focus:border-[#0F5C4D] transition-colors ${
                          noteFilterGrade !== 'all'
                            ? 'bg-[#0F5C4D]/[0.08] border-[#0F5C4D]/45 text-[#0A4237]'
                            : 'bg-[#FAF9F6] border-[#E5E3DC] text-[#141413]'
                        }`}
                      >
                        <option value="all">كل الصفوف</option>
                        {gradeOptions.map((g) => (
                          <option key={g} value={g}>
                            {g.replace(/^الصف\s+/, '')}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="تصفية حسب المادة"
                        value={noteFilterSubject}
                        onChange={(e) => setNoteFilterSubject(e.target.value)}
                        className={`w-full min-w-0 px-2.5 py-2 rounded-lg border text-[11px] sm:text-xs font-bold focus:outline-none focus:border-[#0F5C4D] transition-colors ${
                          noteFilterSubject !== 'all'
                            ? 'bg-[#B45309]/[0.08] border-[#B45309]/45 text-[#92400E]'
                            : 'bg-[#FAF9F6] border-[#E5E3DC] text-[#141413]'
                        }`}
                      >
                        <option value="all">كل المواد</option>
                        {subjectOptions.map((subj) => (
                          <option key={subj} value={subj}>
                            {subj}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1 p-1 bg-[#F2EFE9] rounded-lg overflow-x-auto w-fit max-w-full">
                        {(
                          [
                            { id: 'all', label: 'الكل' },
                            { id: 'published', label: 'منشورة' },
                            { id: 'draft', label: 'مخفية' },
                            { id: 'free', label: 'مجانية' },
                            { id: 'paid', label: 'مدفوعة' },
                            { id: 'nafis', label: 'نافس' },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setNoteFilterStatus(f.id)}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                              noteFilterStatus === f.id
                                ? 'bg-white text-[#141413] shadow-sm'
                                : 'text-[#5C5A54] hover:text-[#141413]'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {hasExtraFilters && (
                          <button
                            type="button"
                            onClick={() => {
                              setNoteFilterSearch('');
                              setNoteFilterStatus('all');
                              setNoteFilterSemester('all');
                              setNoteFilterGrade('all');
                              setNoteFilterSubject('all');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0F5C4D]/10 hover:bg-[#0F5C4D]/20 text-[#0F5C4D] text-[11px] font-bold rounded-lg transition-colors whitespace-nowrap"
                          >
                            <X className="w-3 h-3 shrink-0" />
                            <span>إعادة تعيين ({matchingCount})</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const url = `${window.location.origin}/?nafis=1`;
                            void navigator.clipboard?.writeText(url).then(() => {
                              setCopiedShareKey('nafis_section');
                              setTimeout(() => setCopiedShareKey(''), 2000);
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#0F5C4D] text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap"
                        >
                          {copiedShareKey === 'nafis_section' ? (
                            <Check className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Link2 className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>
                            {copiedShareKey === 'nafis_section' ? 'تم نسخ رابط نافس' : 'نسخ رابط نافس'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const url = `${window.location.origin}/?free=1`;
                            void navigator.clipboard?.writeText(url).then(() => {
                              setCopiedShareKey('free_section');
                              setTimeout(() => setCopiedShareKey(''), 2000);
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap"
                        >
                          {copiedShareKey === 'free_section' ? (
                            <Check className="w-3.5 h-3.5 text-[#0F5C4D] shrink-0" />
                          ) : (
                            <Link2 className="w-3.5 h-3.5 text-[#0F5C4D] shrink-0" />
                          )}
                          <span>
                            {copiedShareKey === 'free_section' ? 'تم نسخ رابط المجانية' : 'نسخ رابط المجانية'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {loadingNotes ? (
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-10 text-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#0F5C4D] mx-auto mb-2" />
                <p className="text-xs text-[#5C5A54]">جارٍ تحميل قائمة المذكرات...</p>
              </div>
            ) : adminNotes.length === 0 ? (
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-10 text-center space-y-3">
                <p className="text-sm font-bold text-[#141413]">لا توجد مذكرات مضافة بعد</p>
                <p className="text-xs text-[#5C5A54] max-w-md mx-auto">
                  ابدأ بإضافة أول مذكرة عبر رابط Google Drive أو ملف PDF محلي، وسيتم تجهيز صفحات المعاينة السبع تلقائياً.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    resetNoteForm();
                    setShowNoteForm(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة أول مذكرة</span>
                </button>
              </div>
            ) : (() => {
              const filteredAdminNotes = adminNotes.filter((note) => {
                if (noteFilterStatus === 'published' && !note.isPublished) return false;
                if (noteFilterStatus === 'draft' && note.isPublished) return false;
                if (noteFilterStatus === 'free' && note.price > 0) return false;
                if (noteFilterStatus === 'paid' && note.price === 0) return false;
                if (noteFilterStatus === 'nafis' && !isNafisNote(note)) return false;
                const semVal = note.semester || 'both';
                if (noteFilterSemester !== 'all' && semVal !== noteFilterSemester) return false;
                if (
                  noteFilterGrade !== 'all' &&
                  normalizeGradeLabel(note.grade) !== noteFilterGrade
                ) {
                  return false;
                }
                if (
                  noteFilterSubject !== 'all' &&
                  (note.subject || '').trim() !== noteFilterSubject
                ) {
                  return false;
                }
                const q = noteFilterSearch.trim().toLowerCase();
                if (!q) return true;
                return (
                  note.title.toLowerCase().includes(q) ||
                  (note.description || '').toLowerCase().includes(q) ||
                  normalizeGradeLabel(note.grade).toLowerCase().includes(q) ||
                  note.subject.toLowerCase().includes(q)
                );
              });

              if (filteredAdminNotes.length === 0) {
                return (
                  <div className="bg-white border border-[#E5E3DC] rounded-xl p-8 text-center space-y-2.5">
                    <p className="text-sm font-medium text-[#141413]">لا توجد مذكرات مطابقة للتصفية الحالية</p>
                    <button
                      type="button"
                      onClick={() => {
                        setNoteFilterSearch('');
                        setNoteFilterStatus('all');
                        setNoteFilterSemester('all');
                        setNoteFilterGrade('all');
                        setNoteFilterSubject('all');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
                    >
                      عرض كل المذكرات
                    </button>
                  </div>
                );
              }

              return (
                <div className="bg-white border border-[#E5E3DC] rounded-xl divide-y divide-[#E5E3DC]">
                  {filteredAdminNotes.map((note) => {
                    const gradeCurrentlyOpen = isGradeOpen(note.grade, settings);
                    const downloadCount = noteDownloadCounts[note.id] || 0;
                    const viewCount = noteViewCounts[note.id] || 0;
                    return (
                      <div
                        key={note.id}
                        className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAF9F6]/60 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={note.coverUrl || COVER_PRESETS[0].url}
                            alt={note.title}
                            referrerPolicy="no-referrer"
                            className="w-10 h-13 rounded object-contain bg-[#FAF9F6] border border-[#E5E3DC] shrink-0"
                          />
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-bold text-[#141413] truncate">
                                {note.title}
                              </h3>
                              {!note.isPublished ? (
                                <span className="text-[11px] font-semibold text-amber-700 shrink-0">
                                  · مخفية
                                </span>
                              ) : !gradeCurrentlyOpen ? (
                                <span className="text-[11px] font-semibold text-[#8E8B82] shrink-0">
                                  · القسم مغلق
                                </span>
                              ) : null}
                            </div>
                            <div className="text-xs text-[#5C5A54] flex flex-wrap items-center gap-1.5">
                              <span>{normalizeGradeLabel(note.grade)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{note.subject}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[#0F5C4D]">
                                {note.semester === 'first'
                                  ? 'الفصل الأول'
                                  : note.semester === 'second'
                                  ? 'الفصل الثاني'
                                  : 'الفصلان'}
                              </span>
                              {isNafisNote(note) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[#0F5C4D] font-semibold">نافس</span>
                                </>
                              )}
                              {note.isFeatured && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[#0F5C4D] font-bold">الأكثر طلباً</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">
                                {note.price === 0 ? (
                                  <span className="text-[#0F5C4D] font-bold">مجانية</span>
                                ) : (
                                  <span>
                                    {note.price} {settingsForm.currency}
                                  </span>
                                )}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num tabular-nums text-[#141413]">
                                {viewCount} فتح · {downloadCount} تحميل
                              </span>
                            </div>
                            {note.description?.trim() && (
                              <p className="text-[11px] text-[#8E8B82] truncate max-w-xl">
                                {note.description.trim()}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleNoteFeatured(note)}
                            disabled={togglingFeaturedId === note.id}
                            aria-pressed={Boolean(note.isFeatured)}
                            title={
                              note.isFeatured
                                ? 'إزالة من الأكثر طلباً'
                                : 'تمييز كـ الأكثر طلباً'
                            }
                            className={`p-2 rounded-lg transition-colors disabled:opacity-60 ${
                              note.isFeatured
                                ? 'text-amber-500 bg-amber-50 hover:bg-amber-100'
                                : 'text-[#5C5A54] hover:text-amber-500 hover:bg-[#F2EFE9]'
                            }`}
                          >
                            {togglingFeaturedId === note.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Star
                                className={`w-4 h-4 ${
                                  note.isFeatured ? 'fill-amber-500 text-amber-500' : ''
                                }`}
                              />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const url = noteShortLink(window.location.origin, note.id);
                              void navigator.clipboard?.writeText(url).then(() => {
                                setCopiedShareKey(note.id);
                                setTimeout(() => setCopiedShareKey(''), 2000);
                              });
                            }}
                            title="نسخ الرابط المباشر للمذكرة (لمشاركته في تيك توك)"
                            className={`p-2 rounded-lg transition-colors ${
                              copiedShareKey === note.id
                                ? 'text-[#0F5C4D] bg-[#0F5C4D]/10'
                                : 'text-[#5C5A54] hover:text-[#0F5C4D] hover:bg-[#F2EFE9]'
                            }`}
                          >
                            {copiedShareKey === note.id ? (
                              <Check className="w-4 h-4" />
                            ) : (
                              <Link2 className="w-4 h-4" />
                            )}
                          </button>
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
                            onClick={() => setPendingDeleteTarget({ type: 'note', note })}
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
              );
            })()}
          </div>
        )
      ) : activeTab === 'bundles' ? (
        /* Admin Bundles Manager: Custom Bundles CRUD + Auto Grade Bundles Visibility Control */
        (() => {
          const paidAdminNotes = adminNotes.filter((n) => n.price > 0);
          const notesById = new Map(adminNotes.map((n) => [n.id, n]));
          const selectedBundleNotes = bundleNoteIds
            .map((id) => notesById.get(id))
            .filter((n): n is StudyNote => Boolean(n));
          const previewPricing = calculateBundlePricing(
            {
              title: bundleTitle || 'الباقة',
              discountMode: bundleDiscountMode,
              discountPercent: Number(toLatinDigits(bundleDiscountPercent)) || 0,
              customPrice: Number(toLatinDigits(bundleCustomPrice)) || 0,
            },
            selectedBundleNotes,
            settingsForm,
            paidAdminNotes
          );
          const hiddenInBundleEntries = selectedBundleNotes
            .map((n) => ({
              note: n,
              reason: getNoteStoreVisibilityIssue(n, settingsForm),
            }))
            .filter((entry): entry is { note: StudyNote; reason: string } => Boolean(entry.reason));
          const unpublishedSelectedIds = hiddenInBundleEntries
            .filter((entry) => !entry.note.isPublished)
            .map((entry) => entry.note.id);

          const filteredBundleChoices = paidAdminNotes.filter((n) => {
            const q = bundleNoteSearch.trim().toLowerCase();
            if (!q) return true;
            return (
              n.title.toLowerCase().includes(q) ||
              normalizeGradeLabel(n.grade).toLowerCase().includes(q) ||
              n.subject.toLowerCase().includes(q)
            );
          });

          const availableGradesForQuickPick = Array.from(
            new Set(paidAdminNotes.map((n) => normalizeGradeLabel(n.grade)))
          );

          return (
            <div className="space-y-6">
              {showBundleForm || editingBundleId ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E5E3DC] rounded-xl px-5 py-3.5">
                    <div>
                      <h2 className="text-base font-bold text-[#141413]">
                        {editingBundleId ? 'تعديل الباقة' : 'إضافة باقة جديدة'}
                      </h2>
                      <p className="text-xs text-[#5C5A54]">
                        اختر المذكرات المشمولة وحدد نسبة الخصم أو السعر الثابت بدقة.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        resetBundleForm();
                        setShowBundleForm(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>العودة لقائمة الباقات</span>
                    </button>
                  </div>

                  <form
                    onSubmit={handleSaveBundle}
                    className="bg-white border border-[#E5E3DC] rounded-xl p-6 space-y-5"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <label className="block">
                        <span className="block text-xs font-semibold text-[#141413] mb-1">
                          عنوان الباقة
                        </span>
                        <input
                          type="text"
                          required
                          maxLength={FIELD_LIMITS.bundleTitleMax}
                          value={bundleTitle}
                          onChange={(e) => setBundleTitle(e.target.value)}
                          placeholder="مثال: باقة التميز — أول متوسط"
                          className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                        />
                      </label>

                      <label className="block">
                        <span className="block text-xs font-semibold text-[#141413] mb-1">
                          وصف مختصر (اختياري)
                        </span>
                        <input
                          type="text"
                          maxLength={FIELD_LIMITS.bundleSubtitleMax}
                          value={bundleSubtitle}
                          onChange={(e) => setBundleSubtitle(e.target.value)}
                          placeholder="مثال: شاملة مذكرات الرياضيات والعلوم واللغتي"
                          className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                        />
                      </label>
                    </div>

                    {/* Notes Multi-Select Picker */}
                    <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#141413]">
                          اختر المذكرات المشمولة ({bundleNoteIds.length}/{FIELD_LIMITS.maxBundleNotes})
                        </span>
                        {bundleNoteIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setBundleNoteIds([])}
                            className="text-[11px] font-semibold text-red-700 hover:underline"
                          >
                            إلغاء تحديد الكل
                          </button>
                        )}
                      </div>

                      {availableGradesForQuickPick.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-[#5C5A54]">اختيار سريع لصف:</span>
                          {availableGradesForQuickPick.map((gLabel) => (
                            <button
                              key={gLabel}
                              type="button"
                              onClick={() => {
                                const gradeNoteIds = paidAdminNotes
                                  .filter((n) => normalizeGradeLabel(n.grade) === gLabel)
                                  .map((n) => n.id);
                                setBundleNoteIds((prev) =>
                                  Array.from(new Set([...prev, ...gradeNoteIds])).slice(
                                    0,
                                    FIELD_LIMITS.maxBundleNotes
                                  )
                                );
                              }}
                              className="px-2 py-1 bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] hover:text-[#0F5C4D] text-[11px] font-semibold rounded-md transition-colors"
                            >
                              + {gLabel}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[#8E8B82] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="search"
                          value={bundleNoteSearch}
                          onChange={(e) => setBundleNoteSearch(e.target.value)}
                          placeholder="ابحث عن مذكرة لإضافتها للباقة..."
                          className="w-full pr-9 pl-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-xs focus:outline-none focus:border-[#0F5C4D]"
                        />
                      </div>

                      {paidAdminNotes.length < 2 ? (
                        <p className="text-xs text-[#5C5A54] py-3 text-center">
                          يجب توفر مذكرتين مدفوعتين على الأقل لإنشاء باقة.
                        </p>
                      ) : (
                        <div className="max-h-56 overflow-y-auto divide-y divide-[#E5E3DC] bg-white border border-[#E5E3DC] rounded-lg">
                          {filteredBundleChoices.map((n) => {
                            const checked = bundleNoteIds.includes(n.id);
                            const issue = getNoteStoreVisibilityIssue(n, settingsForm);
                            return (
                              <label
                                key={n.id}
                                className={`flex items-center justify-between gap-3 px-3 py-2.5 cursor-pointer transition-colors ${
                                  checked ? 'bg-[#0F5C4D]/5' : 'hover:bg-[#FAF9F6]'
                                }`}
                              >
                                <span className="flex items-center gap-2.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => handleToggleBundleNote(n.id)}
                                    className="w-4 h-4 accent-[#0F5C4D] shrink-0"
                                  />
                                  <span className="min-w-0">
                                    <span className="block text-xs font-bold text-[#141413] truncate">
                                      {n.title}
                                    </span>
                                    <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#5C5A54]">
                                      <span>
                                        {normalizeGradeLabel(n.grade)} · {n.subject}
                                      </span>
                                      {issue && (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                                          {issue}
                                        </span>
                                      )}
                                    </span>
                                  </span>
                                </span>
                                <span className="text-xs font-bold font-mono-num text-[#0F5C4D] shrink-0">
                                  {n.price} {settingsForm.currency}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Discount & Pricing Configuration */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                      <div className="space-y-3">
                        <label className="block">
                          <span className="block text-xs font-semibold text-[#141413] mb-1">
                            طريقة تسعير الباقة
                          </span>
                          <select
                            value={bundleDiscountMode === 'fixed' ? 'fixed' : 'percent'}
                            onChange={(e) =>
                              setBundleDiscountMode(e.target.value as BundleDiscountMode)
                            }
                            className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm bg-white focus:outline-none focus:border-[#0F5C4D]"
                          >
                            <option value="percent">نسبة خصم ثابتة للباقة (%)</option>
                            <option value="fixed">سعر نهائي ثابت للباقة</option>
                          </select>
                        </label>

                        {bundleDiscountMode === 'percent' && (
                          <label className="block">
                            <span className="block text-xs font-semibold text-[#141413] mb-1">
                              نسبة الخصم (%)
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={bundleDiscountPercent}
                              onChange={(e) => setBundleDiscountPercent(e.target.value)}
                              placeholder="مثال: 30"
                              className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                            />
                          </label>
                        )}

                        {bundleDiscountMode === 'fixed' && (
                          <label className="block">
                            <span className="block text-xs font-semibold text-[#141413] mb-1">
                              السعر النهائي للباقة ({settingsForm.currency})
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={bundleCustomPrice}
                              onChange={(e) => setBundleCustomPrice(e.target.value)}
                              placeholder="مثال: 120"
                              className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                            />
                          </label>
                        )}

                        <label className="flex items-center gap-2 cursor-pointer pt-1">
                          <input
                            type="checkbox"
                            checked={bundleIsActive}
                            onChange={(e) => setBundleIsActive(e.target.checked)}
                            className="w-4 h-4 accent-[#0F5C4D]"
                          />
                          <span className="text-xs font-semibold text-[#141413]">
                            عرض الباقة للزوار في المتجر
                          </span>
                        </label>

                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={bundleIsFeatured}
                            onChange={(e) => setBundleIsFeatured(e.target.checked)}
                            className="w-4 h-4 accent-[#0F5C4D]"
                          />
                          <span className="text-xs font-semibold text-[#0F5C4D]">
                            تمييز بـ «الأكثر طلباً» (تظهر أولاً)
                          </span>
                        </label>
                      </div>

                      {/* Live Pricing Preview Box */}
                      <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-4 space-y-2 text-xs">
                        <div className="font-bold text-[#141413] pb-2 border-b border-[#E5E3DC]">
                          ملخص سعر الباقة المباشر
                        </div>
                        <div className="flex items-center justify-between text-[#5C5A54]">
                          <span>عدد المذكرات المختارة</span>
                          <span className="font-bold text-[#141413] font-mono-num">
                            {selectedBundleNotes.length}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[#5C5A54]">
                          <span>مجموع أسعارها منفردة</span>
                          <span className="font-mono-num">
                            {previewPricing.catalogSum} {settingsForm.currency}
                          </span>
                        </div>
                        <div className="flex items-center justify-between font-extrabold text-sm text-[#0F5C4D] pt-1.5 border-t border-[#E5E3DC]">
                          <span>السعر النهائي للباقة</span>
                          <span className="font-mono-num">
                            {previewPricing.finalTotal} {settingsForm.currency}
                          </span>
                        </div>
                        {previewPricing.totalSavings > 0 && (
                          <div className="flex items-center justify-between text-[#0F5C4D] font-semibold">
                            <span>توفير الطالب</span>
                            <span className="font-mono-num">
                              {previewPricing.totalSavings} {settingsForm.currency}
                              {previewPricing.bundleDiscountPercent > 0
                                ? ` (${previewPricing.bundleDiscountPercent}%)`
                                : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {hiddenInBundleEntries.length > 0 && (
                      <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
                        <p className="font-semibold">
                          تنبيه: {hiddenInBundleEntries.length} من المذكرات المختارة لن تظهر في العرض للزوار حالياً:
                        </p>
                        <ul className="space-y-0.5 text-[11px] text-amber-800 list-disc list-inside">
                          {hiddenInBundleEntries.map((entry) => (
                            <li key={entry.note.id}>
                              {entry.note.title}: {entry.reason}
                            </li>
                          ))}
                        </ul>
                        {unpublishedSelectedIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void handlePublishBundleNotes(unpublishedSelectedIds)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-semibold rounded-md transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>نشر المذكرات المخفية الآن ({unpublishedSelectedIds.length})</span>
                          </button>
                        )}
                      </div>
                    )}

                    {bundleFormError && (
                      <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                        {bundleFormError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={savingBundle}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#141413] hover:bg-[#2A2926] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
                    >
                      {savingBundle ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : editingBundleId ? (
                        <Save className="w-4 h-4" />
                      ) : (
                        <Plus className="w-4 h-4" />
                      )}
                      <span>
                        {savingBundle
                          ? 'جارٍ الحفظ...'
                          : editingBundleId
                          ? 'حفظ تعديلات الباقة'
                          : 'حفظ ونشر الباقة'}
                      </span>
                    </button>
                  </form>
                </div>
              ) : (
                <>
                  {/* Custom Bundles Section (Manual Control Only) */}
                  <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-bold text-[#141413] inline-flex items-center gap-2">
                          <Package className="w-4 h-4 text-[#0F5C4D]" />
                          <span>باقاتك المخصصة ({adminBundles.length})</span>
                        </h2>
                        <p className="text-xs text-[#5C5A54] mt-0.5">
                          تظهر هذه الباقات فقط للزوار بالأسعار ونسب الخصم التي تحددها أنت يدوياً بدون أي حساب تلقائي.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          resetBundleForm();
                          setShowBundleForm(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-4 h-4" />
                        <span>إضافة باقة جديدة</span>
                      </button>
                    </div>

                    {bundleStatusMsg && (
                      <p className="text-xs font-medium text-[#0F5C4D] bg-[#0F5C4D]/10 rounded-lg p-3">
                        {bundleStatusMsg}
                      </p>
                    )}

                    {loadingBundles ? (
                      <div className="py-8 text-center">
                        <Loader2 className="w-5 h-5 animate-spin text-[#0F5C4D] mx-auto mb-2" />
                        <p className="text-xs text-[#5C5A54]">جارٍ تحميل الباقات...</p>
                      </div>
                    ) : adminBundles.length === 0 ? (
                      <div className="bg-[#FAF9F6] border border-dashed border-[#E5E3DC] rounded-xl p-8 text-center space-y-2.5">
                        <p className="text-sm font-bold text-[#141413]">
                          لا توجد باقات مضافة بعد
                        </p>
                        <p className="text-xs text-[#5C5A54] max-w-md mx-auto">
                          اضغط «إضافة باقة جديدة» لاختيار المذكرات وتحديد نسبة الخصم أو السعر النهائي الذي يناسبك.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {adminBundles.map((bundle) => {
                          const rawBundleIds = Array.isArray(bundle.noteIds) ? bundle.noteIds : [];
                          const resolvedNotes = rawBundleIds
                            .map((id) => notesById.get(id))
                            .filter((n): n is StudyNote => Boolean(n));
                          const missingCount = Math.max(0, rawBundleIds.length - resolvedNotes.length);
                          const blockedEntries = resolvedNotes
                            .map((n) => ({
                              note: n,
                              reason: getNoteStoreVisibilityIssue(n, settingsForm),
                            }))
                            .filter((entry): entry is { note: StudyNote; reason: string } => Boolean(entry.reason));
                          const visibleStoreNotes = resolvedNotes.filter(
                            (n) => !getNoteStoreVisibilityIssue(n, settingsForm)
                          );
                          const unpublishedIdsInBundle = blockedEntries
                            .filter((entry) => !entry.note.isPublished)
                            .map((entry) => entry.note.id);
                          const pricingNotes =
                            visibleStoreNotes.length >= 2 ? visibleStoreNotes : resolvedNotes;
                          const bPricing = calculateBundlePricing(
                            bundle,
                            pricingNotes,
                            settingsForm,
                            paidAdminNotes
                          );
                          const canShowInStore = bundle.isActive && visibleStoreNotes.length >= 2;
                          return (
                            <div
                              key={bundle.id}
                              className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                            >
                              <div className="min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-sm font-bold text-[#141413] truncate">
                                    {bundle.title}
                                  </h3>
                                  {!bundle.isActive ? (
                                    <span className="text-[11px] font-semibold text-amber-700">
                                      مخفية عن المتجر
                                    </span>
                                  ) : !canShowInStore ? (
                                    <span className="text-[11px] font-semibold text-red-700">
                                      لا تظهر في العرض ({visibleStoreNotes.length} من {rawBundleIds.length} متاحة — يلزم 2 منشورتان)
                                    </span>
                                  ) : blockedEntries.length > 0 || missingCount > 0 ? (
                                    <span className="text-[11px] font-semibold text-amber-700">
                                      يظهر {visibleStoreNotes.length} من {rawBundleIds.length} مذكرات في العرض
                                    </span>
                                  ) : (
                                    <span className="text-[11px] font-semibold text-[#0F5C4D]">
                                      ظاهرة في المتجر ({visibleStoreNotes.length} مذكرات)
                                    </span>
                                  )}
                                </div>
                                {bundle.subtitle && (
                                  <p className="text-xs text-[#5C5A54] truncate">
                                    {bundle.subtitle}
                                  </p>
                                )}
                                <div className="text-xs text-[#5C5A54] flex flex-wrap items-center gap-1.5 font-mono-num">
                                  <span>{visibleStoreNotes.length} مذكرات ظاهرة</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-bold text-[#0F5C4D]">
                                    {bPricing.finalTotal} {settingsForm.currency}
                                  </span>
                                  {bPricing.originalSum > bPricing.finalTotal && (
                                    <span className="line-through text-[#8E8B82]">
                                      {bPricing.originalSum} {settingsForm.currency}
                                    </span>
                                  )}
                                  {bundle.discountMode === 'fixed' ? (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-[#0F5C4D] font-semibold">سعر ثابت</span>
                                    </>
                                  ) : bPricing.bundleDiscountPercent > 0 ? (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-[#0F5C4D] font-semibold">
                                        خصم {bPricing.bundleDiscountPercent}%
                                      </span>
                                    </>
                                  ) : null}
                                  {bundle.isFeatured && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-[#0F5C4D] font-bold">الأكثر طلباً</span>
                                    </>
                                  )}
                                </div>
                                {(blockedEntries.length > 0 || missingCount > 0) && (
                                  <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                                    <span>
                                      {blockedEntries.length > 0
                                        ? `مستبعدة من العرض: ${blockedEntries
                                            .map((e) => `${e.note.title} (${e.reason})`)
                                            .join(' · ')}`
                                        : ''}
                                      {blockedEntries.length > 0 && missingCount > 0 ? ' · ' : ''}
                                      {missingCount > 0 ? `${missingCount} مذكرة محذوفة` : ''}
                                    </span>
                                    {unpublishedIdsInBundle.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handlePublishBundleNotes(unpublishedIdsInBundle)
                                        }
                                        className="px-2.5 py-1 bg-amber-700 hover:bg-amber-800 text-white text-[10px] font-semibold rounded transition-colors whitespace-nowrap shrink-0"
                                      >
                                        نشر المذكرات المخفية
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleToggleBundleFeatured(bundle)}
                                  disabled={togglingFeaturedId === bundle.id}
                                  aria-pressed={Boolean(bundle.isFeatured)}
                                  title={
                                    bundle.isFeatured
                                      ? 'إزالة من الأكثر طلباً'
                                      : 'تمييز الباقة كـ الأكثر طلباً'
                                  }
                                  className={`p-2 rounded-lg transition-colors disabled:opacity-60 ${
                                    bundle.isFeatured
                                      ? 'text-amber-500 bg-amber-50 hover:bg-amber-100'
                                      : 'text-[#5C5A54] hover:text-amber-500 hover:bg-white'
                                  }`}
                                >
                                  {togglingFeaturedId === bundle.id ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : (
                                    <Star
                                      className={`w-4 h-4 ${
                                        bundle.isFeatured ? 'fill-amber-500 text-amber-500' : ''
                                      }`}
                                    />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleBundleActive(bundle)}
                                  title={bundle.isActive ? 'إخفاء عن المتجر' : 'إظهار في المتجر'}
                                  className="p-2 text-[#5C5A54] hover:text-[#141413] hover:bg-white rounded-lg transition-colors"
                                >
                                  {bundle.isActive ? (
                                    <EyeOff className="w-4 h-4" />
                                  ) : (
                                    <Eye className="w-4 h-4 text-[#0F5C4D]" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleEditBundle(bundle)}
                                  title="تعديل الباقة"
                                  className="p-2 text-[#5C5A54] hover:text-[#0F5C4D] hover:bg-white rounded-lg transition-colors"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteTarget({ type: 'bundle', bundle })}
                                  title="حذف الباقة"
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
                </>
              )}
            </div>
          );
        })()
      ) : activeTab === 'quiz' ? (
        <QuizAdminTab user={user} onQuizLessonsChanged={onQuizLessonsChanged} />
      ) : activeTab === 'codes' ? (
        /* Simple Post-Transfer Download Codes Generator & Manager */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form
            onSubmit={handleCreateDownloadCode}
            className="lg:col-span-5 bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E3DC]">
              <h2 className="text-base font-bold text-[#141413]">توليد كود تحميل</h2>
              <button
                type="button"
                onClick={() => setShowWhatsappParser((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#0F5C4D] text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3 h-3" />
                <span>{showWhatsappParser ? 'إخفاء مستورد الواتساب' : 'استيراد من رسالة واتساب'}</span>
              </button>
            </div>

            {showWhatsappParser && (
              <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#141413]">
                    تحديد تلقائي من رسالة واتساب
                  </span>
                  {whatsappOrderText && (
                    <button
                      type="button"
                      onClick={() => {
                        setWhatsappOrderText('');
                        setWhatsappParseStatus('');
                      }}
                      className="text-[11px] font-semibold text-[#5C5A54] hover:text-[#141413]"
                    >
                      مسح
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  value={whatsappOrderText}
                  onChange={(e) => {
                    setWhatsappOrderText(e.target.value);
                    if (whatsappParseStatus) setWhatsappParseStatus('');
                  }}
                  placeholder="ألصق رسالة طلب الطالب من واتساب هنا..."
                  className="w-full px-2.5 py-1.5 bg-white border border-[#E5E3DC] rounded-md text-xs leading-relaxed focus:outline-none focus:border-[#0F5C4D]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleAutoSelectFromWhatsApp}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#141413] hover:bg-[#0F5C4D] text-white text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>تحديد تلقائي</span>
                  </button>
                  {whatsappParseStatus && (
                    <span className="text-[11px] font-semibold text-[#0F5C4D]">
                      {whatsappParseStatus}
                    </span>
                  )}
                </div>
              </div>
            )}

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
            {(() => {
              const nowMs = Date.now();
              const searchLower = issuedCodeSearch.trim().toLowerCase();
              const searchNoHyphen = issuedCodeSearch.replace(/[\s-]+/g, '').toLowerCase();

              const filteredCodes = downloadCodes.filter((item) => {
                const expired = item.expiresAtMs > 0 && item.expiresAtMs <= nowMs;
                const isStoppedAfterDownload = item.isRevoked && item.usedCount > 0;
                const isActiveNow = !item.isRevoked && !expired;

                if (issuedCodeStatusFilter === 'active' && !isActiveNow) return false;
                if (issuedCodeStatusFilter === 'used' && !isStoppedAfterDownload) return false;
                if (issuedCodeStatusFilter === 'inactive' && (isActiveNow || isStoppedAfterDownload)) {
                  return false;
                }

                if (!searchLower) return true;
                const matchesCode =
                  item.code.toLowerCase().includes(searchNoHyphen) ||
                  formatDownloadCodeDisplay(item.code).toLowerCase().includes(searchLower);
                const matchesBuyer = (item.buyerLabel || '').toLowerCase().includes(searchLower);
                const matchesTitle = item.noteTitle.toLowerCase().includes(searchLower);
                const matchesItems = (item.items || []).some((it) =>
                  it.noteTitle.toLowerCase().includes(searchLower)
                );
                return matchesCode || matchesBuyer || matchesTitle || matchesItems;
              });

              return (
                <>
                  <div className="bg-white border border-[#E5E3DC] rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-[#141413]">
                        الأكواد الصادرة ({filteredCodes.length}
                        {filteredCodes.length !== downloadCodes.length
                          ? ` من ${downloadCodes.length}`
                          : ''}
                        )
                      </h2>
                      <button
                        type="button"
                        onClick={loadDownloadCodes}
                        disabled={loadingCodes}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className={`w-3.5 h-3.5 ${loadingCodes ? 'animate-spin' : ''}`} />
                        <span>تحديث</span>
                      </button>
                    </div>

                    {downloadCodes.length > 0 && (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-[#F2EFE9]">
                        <div className="relative flex-1">
                          <Search className="w-3.5 h-3.5 text-[#8E8B82] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="search"
                            value={issuedCodeSearch}
                            onChange={(e) => setIssuedCodeSearch(e.target.value)}
                            placeholder="بحث بالكود أو اسم الطالب أو المذكرة..."
                            className="w-full pr-8 pl-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-xs focus:outline-none focus:border-[#0F5C4D]"
                          />
                        </div>

                        <div className="flex items-center gap-1 p-1 bg-[#F2EFE9] rounded-lg overflow-x-auto shrink-0">
                          {(
                            [
                              { id: 'all', label: 'الكل' },
                              { id: 'active', label: 'نشط' },
                              { id: 'used', label: 'تم التحميل' },
                              { id: 'inactive', label: 'موقوف / منتهي' },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setIssuedCodeStatusFilter(st.id)}
                              className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                                issuedCodeStatusFilter === st.id
                                  ? 'bg-white text-[#141413] shadow-sm'
                                  : 'text-[#5C5A54] hover:text-[#141413]'
                              }`}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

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
                  ) : filteredCodes.length === 0 ? (
                    <div className="bg-white border border-[#E5E3DC] rounded-xl p-8 text-center">
                      <p className="text-sm font-medium text-[#141413]">لا توجد أكواد مطابقة للبحث</p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {filteredCodes.map((item) => {
                        const expired = item.expiresAtMs > 0 && item.expiresAtMs <= nowMs;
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
                          onClick={() =>
                            setPendingDeleteTarget({
                              type: 'code',
                              code: item.code,
                              label: formatted,
                            })
                          }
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
                </>
              );
            })()}
          </div>
        </div>
      ) : activeTab === 'analytics' ? (
        /* Streamlined Admin Analytics */
        (() => {
          const totalViews = totalNoteViews;
          const totalDownloads = totalNoteDownloads;
          const avgViewsPerVisit =
            storeAnalytics.visitCount > 0
              ? (totalViews / storeAnalytics.visitCount).toFixed(1)
              : '0.0';

          const freeNotes = adminNotes.filter((n) => n.price === 0);
          const paidNotes = adminNotes.filter((n) => n.price > 0);
          const freeViews = freeNotes.reduce((sum, n) => sum + (noteViewCounts[n.id] || 0), 0);
          const freeDownloads = freeNotes.reduce(
            (sum, n) => sum + (noteDownloadCounts[n.id] || 0),
            0
          );
          const paidViews = paidNotes.reduce((sum, n) => sum + (noteViewCounts[n.id] || 0), 0);
          const paidDownloads = paidNotes.reduce(
            (sum, n) => sum + (noteDownloadCounts[n.id] || 0),
            0
          );
          const totalCodeRedemptions = downloadCodes.reduce((sum, c) => sum + (c.usedCount || 0), 0);

          const weekTotalVisits = dailyVisits.reduce((sum, d) => sum + d.visitCount, 0);
          const maxDailyVisits = Math.max(1, ...dailyVisits.map((d) => d.visitCount));
          const peakDay = dailyVisits.reduce(
            (best, cur) => (cur.visitCount > best.visitCount ? cur : best),
            dailyVisits[0] || {
              dateKey: '',
              label: '—',
              visitCount: 0,
              uniqueVisitorCount: 0,
              appInstallCount: 0,
            }
          );

          const weekTotalDownloads = dailyDownloads.reduce((sum, d) => sum + d.downloadCount, 0);
          const maxDailyDownloads = Math.max(1, ...dailyDownloads.map((d) => d.downloadCount));
          const peakDownloadDay = dailyDownloads.reduce(
            (best, cur) => (cur.downloadCount > best.downloadCount ? cur : best),
            dailyDownloads[0] || {
              dateKey: '',
              label: '—',
              downloadCount: 0,
              paidCount: 0,
              freeCount: 0,
            }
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
          const semesterStats = {
            first: { label: 'الفصل الأول', views: 0, downloads: 0, count: 0 },
            second: { label: 'الفصل الثاني', views: 0, downloads: 0, count: 0 },
            both: { label: 'الفصلان / عام', views: 0, downloads: 0, count: 0 },
          };

          adminNotes.forEach((n) => {
            const views = noteViewCounts[n.id] || 0;
            const downloads = noteDownloadCounts[n.id] || 0;

            const semKey = n.semester || 'both';
            semesterStats[semKey].views += views;
            semesterStats[semKey].downloads += downloads;
            semesterStats[semKey].count += 1;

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

          const lastVisitLabel = storeAnalytics.updatedAtMs
            ? new Intl.DateTimeFormat('ar-SA', {
                dateStyle: 'medium',
                timeStyle: 'short',
              }).format(new Date(storeAnalytics.updatedAtMs))
            : 'لم تسجل زيارات بعد';

          return (
            <div className="space-y-4">
              {/* Compact Header & Reset */}
              <div className="bg-white border border-[#E5E3DC] rounded-xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[#5C5A54]">
                  آخر دخول مسجل:{' '}
                  <strong className="text-[#141413]">{lastVisitLabel}</strong>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={loadAnalytics}
                    disabled={loadingAnalytics}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${loadingAnalytics ? 'animate-spin' : ''}`} />
                    <span>تحديث</span>
                  </button>

                  {!confirmResetAnalytics ? (
                    <button
                      type="button"
                      onClick={() => setConfirmResetAnalytics(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#E5E3DC] bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-[#5C5A54] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>تصفير العدادات</span>
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1">
                      <span className="text-[11px] font-semibold text-red-700">تأكيد التصفير؟</span>
                      <button
                        type="button"
                        disabled={resettingAnalytics}
                        onClick={handleResetAnalytics}
                        className="px-2 py-0.5 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-[11px] font-bold rounded"
                      >
                        {resettingAnalytics ? 'جارٍ...' : 'نعم'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetAnalytics(false)}
                        className="px-2 py-0.5 bg-white border border-[#E5E3DC] text-[#5C5A54] text-[11px] font-semibold rounded"
                      >
                        إلغاء
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {analyticsStatusMsg && (
                <p className="text-xs font-medium text-[#0F5C4D] bg-[#0F5C4D]/10 border border-[#0F5C4D]/20 rounded-xl px-4 py-2.5">
                  {analyticsStatusMsg}
                </p>
              )}

              {/* Compact Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-3.5">
                  <span className="block text-[11px] text-[#5C5A54]">تثبيت التطبيق</span>
                  <span className="block text-lg font-extrabold font-mono-num tabular-nums text-[#0F5C4D] mt-0.5">
                    {storeAnalytics.appInstallCount.toLocaleString('en-US')} جهاز
                  </span>
                  <span className="block text-[11px] text-[#8E8B82] font-mono-num tabular-nums">
                    اليوم {(todayVisits ? todayVisits.appInstallCount : 0).toLocaleString('en-US')} · أندرويد وآيفون
                  </span>
                </div>
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-3.5">
                  <span className="block text-[11px] text-[#5C5A54]">معدل التحميل للفتح</span>
                  <span className="block text-lg font-extrabold font-mono-num tabular-nums text-[#0F5C4D] mt-0.5">
                    {conversionRate}%
                  </span>
                  <span className="block text-[11px] text-[#8E8B82] font-mono-num tabular-nums">
                    {totalDownloads} / {totalViews} · {avgViewsPerVisit} فتح/زيارة
                  </span>
                </div>
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-3.5">
                  <span className="block text-[11px] text-[#5C5A54]">المذكرات المجانية ({freeNotes.length})</span>
                  <span className="block text-lg font-extrabold font-mono-num tabular-nums text-[#141413] mt-0.5">
                    {freeDownloads} تحميل
                  </span>
                  <span className="block text-[11px] text-[#8E8B82] font-mono-num tabular-nums">
                    {freeViews} فتح ومعاينة
                  </span>
                </div>
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-3.5">
                  <span className="block text-[11px] text-[#5C5A54]">المذكرات المدفوعة ({paidNotes.length})</span>
                  <span className="block text-lg font-extrabold font-mono-num tabular-nums text-[#141413] mt-0.5">
                    {paidDownloads} تحميل
                  </span>
                  <span className="block text-[11px] text-[#8E8B82] font-mono-num tabular-nums">
                    {paidViews} فتح ومعاينة
                  </span>
                </div>
                <div className="col-span-2 lg:col-span-1 bg-white border border-[#E5E3DC] rounded-xl p-3.5">
                  <span className="block text-[11px] text-[#5C5A54]">الأكواد والنشر</span>
                  <span className="block text-lg font-extrabold font-mono-num tabular-nums text-[#141413] mt-0.5">
                    {totalCodeRedemptions} مُستخدم
                  </span>
                  <span className="block text-[11px] text-[#8E8B82] font-mono-num tabular-nums">
                    {activeCodesCount} كود نشط · {publishedNotesCount} منشورة
                  </span>
                </div>
              </div>

              {/* Daily 7-Day Trends: Visits & Downloads */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-4 sm:p-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E5E3DC]">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-[#0F5C4D]" />
                      <h3 className="text-sm font-bold text-[#141413]">الزيارات — آخر 7 أيام</h3>
                    </div>
                    <div className="text-xs text-[#5C5A54] font-mono-num tabular-nums">
                      الأسبوع: <strong className="text-[#141413]">{weekTotalVisits}</strong> ·
                      الأعلى: <strong className="text-[#0F5C4D]">{peakDay.label} ({peakDay.visitCount})</strong>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-2 items-end pt-2">
                    {dailyVisits.map((day) => {
                      const barHeight =
                        day.visitCount > 0
                          ? Math.max(12, Math.round((day.visitCount / maxDailyVisits) * 80))
                          : 4;
                      const isToday = day.label === 'اليوم';
                      return (
                        <div key={day.dateKey} className="flex flex-col items-center gap-1.5">
                          <span className="text-[11px] font-bold font-mono-num tabular-nums text-[#141413]">
                            {day.visitCount}
                          </span>
                          <div className="w-full h-24 flex items-end justify-center bg-[#FAF9F6] rounded-lg px-1.5 py-1 border border-[#F2EFE9]">
                            <svg
                              className="w-full h-20 block"
                              viewBox="0 0 24 80"
                              preserveAspectRatio="none"
                              aria-label={`${day.label}: ${day.visitCount} زيارة`}
                            >
                              <rect
                                x="2"
                                y={80 - barHeight}
                                width="20"
                                height={barHeight}
                                rx="4"
                                fill={isToday ? '#0F5C4D' : day.visitCount > 0 ? '#5C9486' : '#E5E3DC'}
                              />
                            </svg>
                          </div>
                          <span
                            className={`text-[11px] truncate max-w-full ${
                              isToday ? 'font-bold text-[#0F5C4D]' : 'text-[#5C5A54]'
                            }`}
                          >
                            {day.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-white border border-[#E5E3DC] rounded-xl p-4 sm:p-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E5E3DC]">
                    <div className="flex items-center gap-2">
                      <Download className="w-4 h-4 text-[#0F5C4D]" />
                      <h3 className="text-sm font-bold text-[#141413]">التحميلات — آخر 7 أيام</h3>
                    </div>
                    <div className="text-xs text-[#5C5A54] font-mono-num tabular-nums">
                      الأسبوع: <strong className="text-[#141413]">{weekTotalDownloads}</strong> ·
                      الأعلى:{' '}
                      <strong className="text-[#0F5C4D]">
                        {peakDownloadDay.label} ({peakDownloadDay.downloadCount})
                      </strong>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-2 items-end pt-2">
                    {dailyDownloads.map((day) => {
                      const barHeight =
                        day.downloadCount > 0
                          ? Math.max(12, Math.round((day.downloadCount / maxDailyDownloads) * 80))
                          : 4;
                      const isToday = day.label === 'اليوم';
                      return (
                        <div key={day.dateKey} className="flex flex-col items-center gap-1.5">
                          <span className="text-[11px] font-bold font-mono-num tabular-nums text-[#141413]">
                            {day.downloadCount}
                          </span>
                          <div className="w-full h-24 flex items-end justify-center bg-[#FAF9F6] rounded-lg px-1.5 py-1 border border-[#F2EFE9]">
                            <svg
                              className="w-full h-20 block"
                              viewBox="0 0 24 80"
                              preserveAspectRatio="none"
                              aria-label={`${day.label}: ${day.downloadCount} تحميل`}
                            >
                              <rect
                                x="2"
                                y={80 - barHeight}
                                width="20"
                                height={barHeight}
                                rx="4"
                                fill={
                                  isToday
                                    ? '#0F5C4D'
                                    : day.downloadCount > 0
                                    ? '#5C9486'
                                    : '#E5E3DC'
                                }
                              />
                            </svg>
                          </div>
                          <span
                            className={`text-[11px] truncate max-w-full ${
                              isToday ? 'font-bold text-[#0F5C4D]' : 'text-[#5C5A54]'
                            }`}
                          >
                            {day.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Ranked Most Viewed / Opened Notes */}
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E5E3DC]">
                  <h3 className="text-sm font-bold text-[#141413]">أكثر المذكرات فتحاً وتحميلاً</h3>
                  <span className="text-xs text-[#5C5A54] font-mono-num">{rankedNotes.length} مذكرة</span>
                </div>

                {rankedNotes.length === 0 ? (
                  <p className="text-xs text-[#5C5A54] py-4 text-center">لا توجد مذكرات لعرض إحصائياتها بعد.</p>
                ) : (
                  <div className="divide-y divide-[#F2EFE9]">
                    {rankedNotes.map((note, idx) => {
                      const views = noteViewCounts[note.id] || 0;
                      const downloads = noteDownloadCounts[note.id] || 0;
                      const noteConv = views > 0 ? Math.min(100, Math.round((downloads / views) * 100)) : 0;
                      const barPercent = views > 0 ? Math.max(4, Math.round((views / maxNoteViews) * 100)) : 0;

                      return (
                        <div key={note.id} className="py-3 first:pt-1 last:pb-1 space-y-1.5">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-[11px] font-bold font-mono-num shrink-0 ${
                                  idx === 0 && views > 0
                                    ? 'bg-[#0F5C4D] text-white'
                                    : idx < 3 && views > 0
                                    ? 'bg-[#0F5C4D]/15 text-[#0F5C4D]'
                                    : 'bg-[#F2EFE9] text-[#5C5A54]'
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <h4 className="text-xs sm:text-sm font-bold text-[#141413] truncate">
                                  {note.title}
                                </h4>
                                <div className="text-[11px] text-[#5C5A54] flex flex-wrap items-center gap-1.5">
                                  <span>{normalizeGradeLabel(note.grade)}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{note.subject}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-[#0F5C4D]">
                                    {note.semester === 'first'
                                      ? 'الفصل الأول'
                                      : note.semester === 'second'
                                      ? 'الفصل الثاني'
                                      : 'الفصلان'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono-num tabular-nums">تحويل {noteConv}%</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0 text-xs font-bold font-mono-num tabular-nums">
                              <span className="text-[#141413]">{views} فتح</span>
                              <span aria-hidden="true" className="text-[#E5E3DC]">|</span>
                              <span className="text-[#0F5C4D]">{downloads} تحميل</span>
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

              {/* Subjects, Grades & Semesters Breakdown */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-center gap-2 pb-2.5 border-b border-[#E5E3DC]">
                    <BookOpen className="w-4 h-4 text-[#0F5C4D]" />
                    <h3 className="text-sm font-bold text-[#141413]">أكثر المواد مشاهدةً</h3>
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
                          <div key={item.subject} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-[#141413]">
                                {item.subject}{' '}
                                <span className="font-normal text-[#5C5A54]">({item.count})</span>
                              </span>
                              <span className="font-mono-num tabular-nums text-[#5C5A54]">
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

                <div className="bg-white border border-[#E5E3DC] rounded-xl p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-center gap-2 pb-2.5 border-b border-[#E5E3DC]">
                    <Layers className="w-4 h-4 text-[#0F5C4D]" />
                    <h3 className="text-sm font-bold text-[#141413]">أكثر الصفوف والأقسام مشاهدةً</h3>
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
                          <div key={item.grade} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-[#141413]">
                                {item.grade}{' '}
                                <span className="font-normal text-[#5C5A54]">({item.count})</span>
                              </span>
                              <span className="font-mono-num tabular-nums text-[#5C5A54]">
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

                  <div className="pt-3 border-t border-[#F2EFE9] grid grid-cols-3 gap-2 text-center">
                    {Object.values(semesterStats).map((sem) => (
                      <div key={sem.label} className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-2">
                        <span className="block text-[10px] font-semibold text-[#5C5A54] truncate">
                          {sem.label}
                        </span>
                        <span className="block text-xs font-bold font-mono-num tabular-nums text-[#141413] mt-0.5">
                          {sem.views} / {sem.downloads}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Compact Device Exclusion Bar */}
              <div
                className={`border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  deviceExcluded
                    ? 'bg-white border-[#E5E3DC]'
                    : 'bg-amber-50 border-amber-200'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {deviceExcluded ? (
                    <MonitorOff className="w-4 h-4 text-[#0F5C4D] shrink-0" />
                  ) : (
                    <MonitorCheck className="w-4 h-4 text-amber-700 shrink-0" />
                  )}
                  <p className="text-xs text-[#141413] font-semibold">
                    {deviceExcluded
                      ? 'جهازك مستثنى تلقائياً من العدادات ✓'
                      : 'تنبيه: جهازك غير مستثنى حالياً (وضع الاختبار)'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleDeviceExclusion}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      deviceExcluded
                        ? 'bg-[#FAF9F6] border border-[#E5E3DC] text-[#5C5A54] hover:text-[#141413]'
                        : 'bg-[#0F5C4D] hover:bg-[#0A4237] text-white'
                    }`}
                  >
                    {deviceExcluded ? 'تضمين جهازي مؤقتاً' : 'استثناء جهازي الآن'}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyNotrackLink}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#141413] hover:bg-[#2A2926] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    {copiedNotrackLink ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5" />
                        <span>رابط استثناء جهاز آخر</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          );
        })()
      ) : (
        /* Unified Store Settings Tab (General & Lock + Promo & Discounts + Stages & Subjects) */
        <div className="space-y-4">
          {/* Sub-Navigation Pills */}
          <div className="flex items-center gap-1 p-1 bg-white border border-[#E5E3DC] rounded-xl overflow-x-auto w-fit max-w-full">
            {(
              [
                { id: 'general', label: 'بيانات المتجر والقفل', icon: Settings },
                { id: 'promo', label: 'الشريط الدعائي والخصومات', icon: Megaphone },
                { id: 'stages', label: 'الفصول والمراحل والمواد', icon: Layers },
              ] as const
            ).map((sub) => {
              const SubIcon = sub.icon;
              const active = settingsSubTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSettingsSubTab(sub.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#0F5C4D] text-white'
                      : 'text-[#5C5A54] hover:text-[#141413] hover:bg-[#FAF9F6]'
                  }`}
                >
                  <SubIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>{sub.label}</span>
                </button>
              );
            })}
          </div>

          {settingsSubTab === 'general' ? (
            <div className="space-y-4">
              {/* Whole-Site Lock / Unlock Card */}
              <div
                className={`border rounded-xl p-5 space-y-3.5 ${
                  settingsForm.isStoreClosed
                    ? 'bg-red-50/70 border-red-200'
                    : 'bg-white border-[#E5E3DC]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#141413]">قفل أو فتح المتجر بالكامل</h2>
                    <p className="text-xs text-[#5C5A54] mt-0.5">
                      {settingsForm.isStoreClosed
                        ? 'الموقع مغلق حالياً أمام الزوار وتظهر لهم رسالة الإغلاق.'
                        : 'الموقع مفتوح حالياً للزوار.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={handleToggleStoreClosed}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap ${
                      settingsForm.isStoreClosed
                        ? 'bg-[#0F5C4D] hover:bg-[#0A4237]'
                        : 'bg-[#141413] hover:bg-[#2A2926]'
                    }`}
                  >
                    {savingSettings ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : settingsForm.isStoreClosed ? (
                      <LockOpen className="w-3.5 h-3.5" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {settingsForm.isStoreClosed ? 'إعادة فتح المتجر' : 'قفل المتجر مؤقتاً'}
                    </span>
                  </button>
                </div>

                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">
                    رسالة الإغلاق المؤقت للزوار
                  </span>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.closedStoreMessageMax}
                    value={settingsForm.closedStoreMessage || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, closedStoreMessage: e.target.value })
                    }
                    placeholder="مغلق مؤقتاً"
                    className="w-full px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                  />
                </label>
              </div>

              {/* Electronic Quiz Section Lock / Unlock Card */}
              <div
                id="quiz-lock-card"
                className={`border rounded-xl p-5 space-y-3.5 ${
                  settingsForm.isQuizClosed
                    ? 'bg-amber-50/70 border-amber-200'
                    : 'bg-white border-[#E5E3DC]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#141413]">
                      قفل أو فتح قسم الأسئلة الإلكترونية
                    </h2>
                    <p className="text-xs text-[#5C5A54] mt-0.5">
                      {settingsForm.isQuizClosed
                        ? 'قسم الأسئلة مغلق حالياً للتجهيز وتظهر رسالة الإغلاق للزوار.'
                        : 'قسم الأسئلة الإلكترونية مفتوح حالياً للزوار.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={handleToggleQuizClosed}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap ${
                      settingsForm.isQuizClosed
                        ? 'bg-[#0F5C4D] hover:bg-[#0A4237]'
                        : 'bg-[#141413] hover:bg-[#2A2926]'
                    }`}
                  >
                    {savingSettings ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : settingsForm.isQuizClosed ? (
                      <LockOpen className="w-3.5 h-3.5" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {settingsForm.isQuizClosed
                        ? 'فتح قسم الأسئلة'
                        : 'قفل الأسئلة مؤقتاً'}
                    </span>
                  </button>
                </div>

                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">
                    رسالة إغلاق الأسئلة الإلكترونية للزوار
                  </span>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.closedQuizMessageMax}
                    value={settingsForm.closedQuizMessage || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, closedQuizMessage: e.target.value })
                    }
                    placeholder="قسم الأسئلة الإلكترونية مغلق حالياً للتجهيز، نعود قريباً."
                    className="w-full px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                  />
                </label>
              </div>

              {/* Certificates Section Lock / Unlock Card */}
              <div
                id="certificates-lock-card"
                className={`border rounded-xl p-5 space-y-3.5 ${
                  certificatesClosed
                    ? 'bg-amber-50/70 border-amber-200'
                    : 'bg-white border-[#E5E3DC]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#141413]">
                      قفل أو فتح قسم شهادات التقدير
                    </h2>
                    <p className="text-xs text-[#5C5A54] mt-0.5">
                      {certificatesClosed
                        ? 'قسم الشهادات مغلق حالياً وتظهر رسالة الإغلاق للزوار.'
                        : 'قسم الشهادات مفتوح: الزائر يكتب البيانات ثم يحمّل أي تصميم من العشرة.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={handleToggleCertificatesClosed}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap ${
                      certificatesClosed
                        ? 'bg-[#0F5C4D] hover:bg-[#0A4237]'
                        : 'bg-[#141413] hover:bg-[#2A2926]'
                    }`}
                  >
                    {savingSettings ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : certificatesClosed ? (
                      <LockOpen className="w-3.5 h-3.5" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {certificatesClosed ? 'فتح قسم الشهادات' : 'قفل الشهادات مؤقتاً'}
                    </span>
                  </button>
                </div>

                <div className="border-t border-[#E5E3DC] pt-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#141413]">زر الشهادات العائم</p>
                      <p className="text-[11px] text-[#5C5A54] mt-0.5">
                        {certificatesFloatHidden
                          ? 'الزر مخفي نهائياً عن الزوار.'
                          : 'يظهر للزائر كزر يتحرك مع التمرير، ويقدر يخفيه بزر × ويظهر له في الزيارة التالية.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={handleToggleCertificatesFloat}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap ${
                        certificatesFloatHidden
                          ? 'bg-[#0F5C4D] hover:bg-[#0A4237] text-white'
                          : 'bg-[#F2EFE9] hover:bg-[#E7E2D8] text-[#141413]'
                      }`}
                    >
                      {savingSettings ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : certificatesFloatHidden ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                      <span>{certificatesFloatHidden ? 'إظهار الزر' : 'إخفاء الزر نهائياً'}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#141413]">زر «شرح مصوّر» العائم</p>
                      <p className="text-[11px] text-[#5C5A54] mt-0.5">
                        {howtoFloatHidden
                          ? 'الزر مخفي نهائياً عن الزوار.'
                          : 'يظهر للزائر كزر يتحرك مع التمرير ويفتح فيديوهات الشرح، ويقدر يخفيه بزر × ويظهر له في الزيارة التالية.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={handleToggleHowToFloat}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap ${
                        howtoFloatHidden
                          ? 'bg-[#0F5C4D] hover:bg-[#0A4237] text-white'
                          : 'bg-[#F2EFE9] hover:bg-[#E7E2D8] text-[#141413]'
                      }`}
                    >
                      {savingSettings ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : howtoFloatHidden ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                      <span>{howtoFloatHidden ? 'إظهار الزر' : 'إخفاء الزر نهائياً'}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#141413]">رابط قسم الشهادات</p>
                      <p className="text-[11px] text-[#5C5A54] mt-0.5 break-all font-mono" dir="ltr">
                        {certificatesShareLink}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyCertificatesShareLink()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#F2EFE9] hover:bg-[#E7E2D8] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                    >
                      {certificatesLinkCopied ? (
                        <Check className="w-3.5 h-3.5 text-[#0F5C4D]" />
                      ) : (
                        <Link2 className="w-3.5 h-3.5" />
                      )}
                      <span>{certificatesLinkCopied ? 'تم النسخ' : 'نسخ الرابط'}</span>
                    </button>
                  </div>
                </div>


              </div>

              {/* Speed Reading Section Lock / Unlock Card */}
              <div
                id="speed-lock-card"
                className={`border rounded-xl p-5 space-y-3.5 ${
                  settingsForm.isSpeedReadingClosed
                    ? 'bg-amber-50/70 border-amber-200'
                    : 'bg-white border-[#E5E3DC]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#141413]">
                      قفل أو فتح قسم القراءة السريعة
                    </h2>
                    <p className="text-xs text-[#5C5A54] mt-0.5">
                      {settingsForm.isSpeedReadingClosed
                        ? 'قسم القراءة السريعة مغلق حالياً للتجهيز (مستقل عن الأسئلة الإلكترونية).'
                        : 'قسم القراءة السريعة مفتوح حالياً للطلاب داخل قسم الأسئلة الإلكترونية.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={handleToggleSpeedReadingClosed}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap ${
                      settingsForm.isSpeedReadingClosed
                        ? 'bg-[#0F5C4D] hover:bg-[#0A4237]'
                        : 'bg-[#141413] hover:bg-[#2A2926]'
                    }`}
                  >
                    {savingSettings ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : settingsForm.isSpeedReadingClosed ? (
                      <LockOpen className="w-3.5 h-3.5" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {settingsForm.isSpeedReadingClosed
                        ? 'فتح القراءة السريعة'
                        : 'قفل القراءة السريعة مؤقتاً'}
                    </span>
                  </button>
                </div>

                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">
                    رسالة إغلاق القراءة السريعة للزوار
                  </span>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.closedSpeedReadingMessageMax}
                    value={settingsForm.closedSpeedReadingMessage || ''}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        closedSpeedReadingMessage: e.target.value,
                      })
                    }
                    placeholder="قسم القراءة السريعة مغلق حالياً للتجهيز، نعود قريباً."
                    className="w-full px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                  />
                </label>
              </div>

              <DatabaseQuotaCard
                todayVisits={dailyVisits[dailyVisits.length - 1]?.visitCount || 0}
                publishedNotesCount={adminNotes.filter((n) => n.isPublished).length}
                activeBundlesCount={adminBundles.filter((b) => b.isActive).length}
              />

              <form
                onSubmit={handleSaveSettings}
                className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4"
              >
                <div className="pb-2.5 border-b border-[#E5E3DC]">
                  <h2 className="text-sm font-bold text-[#141413]">الهوية ووسائل التواصل والعملة</h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="block">
                    <span className="block text-xs font-semibold text-[#141413] mb-1">اسم المتجر</span>
                    <input
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.storeNameMax}
                      value={settingsForm.storeName}
                      onChange={(e) => setSettingsForm({ ...settingsForm, storeName: e.target.value })}
                      className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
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
                      className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                    />
                  </label>
                </div>

                <label className="block">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">نبذة مختصرة تحت الاسم</span>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.taglineMax}
                    value={settingsForm.tagline}
                    onChange={(e) => setSettingsForm({ ...settingsForm, tagline: e.target.value })}
                    className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                  />
                </label>

                <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-3.5 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-14 h-14 rounded-2xl bg-[#0F5C4D] border border-[#E5E3DC] overflow-hidden shrink-0 flex items-center justify-center shadow-xs">
                        <img
                          src={settingsForm.appIconUrl || '/pwa-192x192.png'}
                          alt="أيقونة تطبيق مكتبة أسامة إبراهيم"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#141413]">
                          صورة وأيقونة الموقع والتطبيق (مكتبة أسامة إبراهيم)
                        </div>
                        <p className="text-[11px] text-[#5C5A54] mt-0.5 leading-relaxed">
                          تُحفظ تلقائياً وتظهر في أعلى الموقع ومربع التثبيت وأيقونة التطبيق
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors">
                        {appIconFeedback.type === 'saving' ? (
                          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                        ) : (
                          <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {appIconFeedback.type === 'saving'
                            ? 'جارٍ الحفظ...'
                            : settingsForm.appIconUrl
                            ? 'تغيير الصورة'
                            : 'إضافة صورة للتطبيق'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={savingSettings || appIconFeedback.type === 'saving'}
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            setAppIconFeedback({ type: 'saving', text: 'جارٍ تجهيز وحفظ الصورة...' });
                            try {
                              const dataUrl = await new Promise<string>((resolve, reject) => {
                                const reader = new FileReader();
                                reader.onload = () => resolve(String(reader.result || ''));
                                reader.onerror = () => reject(new Error('تعذر قراءة الملف'));
                                reader.readAsDataURL(file);
                              });
                              const compressed = await compressImageSourceToAppIcon(dataUrl);
                              const nextSettings = { ...settingsForm, appIconUrl: compressed };
                              setSettingsForm(nextSettings);
                              await persistStoreSettings(nextSettings, 'settings');
                              setAppIconFeedback({
                                type: 'ok',
                                text: 'تم حفظ الصورة وتحديث الموقع فوراً. لتحديث أيقونة التطبيق المثبت على شاشة الجوال مباشرة، احذف الاختصار وأعد تثبيته من الرابط المنشور.',
                              });
                            } catch (err) {
                              setAppIconFeedback({
                                type: 'error',
                                text:
                                  err instanceof Error ? err.message : 'تعذر تحميل أو حفظ الصورة المختارة.',
                              });
                            }
                          }}
                        />
                      </label>
                      {settingsForm.appIconUrl && (
                        <button
                          type="button"
                          disabled={savingSettings || appIconFeedback.type === 'saving'}
                          onClick={async () => {
                            setAppIconFeedback({ type: 'saving', text: 'جارٍ استعادة الأيقونة الافتراضية...' });
                            try {
                              const nextSettings = { ...settingsForm, appIconUrl: '' };
                              setSettingsForm(nextSettings);
                              await persistStoreSettings(nextSettings, 'settings');
                              setAppIconFeedback({
                                type: 'ok',
                                text: 'تمت استعادة الأيقونة الافتراضية وحفظها بنجاح.',
                              });
                            } catch (err) {
                              setAppIconFeedback({
                                type: 'error',
                                text: err instanceof Error ? err.message : 'تعذر استعادة الأيقونة الافتراضية.',
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-2 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#5C5A54] text-xs font-semibold rounded-lg transition-colors disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                          <span>افتراضي</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {appIconFeedback.text && (
                    <p
                      className={`text-[11px] font-medium rounded-lg px-3 py-2 ${
                        appIconFeedback.type === 'error'
                          ? 'bg-red-50 text-red-700 border border-red-200'
                          : appIconFeedback.type === 'ok'
                          ? 'bg-[#0F5C4D]/10 text-[#0F5C4D]'
                          : 'bg-white text-[#5C5A54] border border-[#E5E3DC]'
                      }`}
                    >
                      {appIconFeedback.text}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                      className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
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
                      placeholder="ر.س"
                      className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
                    />
                  </label>
                </div>

                {settingsStatusMsg && (
                  <p className="text-xs font-medium text-[#0F5C4D] bg-[#0F5C4D]/10 rounded-lg p-3">
                    {settingsStatusMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors"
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
          ) : settingsSubTab === 'promo' ? (
            <div className="space-y-4">
              {/* Top Promotional Banner Editor */}
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E3DC]">
                  <div>
                    <h2 className="text-sm font-bold text-[#141413]">الشريط الدعائي في أعلى المتجر</h2>
                    <p className="text-xs text-[#5C5A54] mt-0.5">
                      كل سطر يظهر كإعلان مستقل في الشريط المتحرك.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setSettingsForm({
                        ...settingsForm,
                        promoBannerEnabled: settingsForm.promoBannerEnabled === false,
                      })
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      settingsForm.promoBannerEnabled !== false
                        ? 'bg-[#0F5C4D] text-white hover:bg-[#0A4237]'
                        : 'bg-[#141413] text-white hover:bg-[#2A2926]'
                    }`}
                  >
                    {settingsForm.promoBannerEnabled !== false ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>مفعّل</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>مخفي</span>
                      </>
                    )}
                  </button>
                </div>

                {settingsForm.promoBannerEnabled === false ||
                parsePromoAnnouncements(settingsForm.promoBannerText).length === 0 ? (
                  <div className="border border-dashed border-[#E5E3DC] bg-[#FAF9F6] rounded-lg px-4 py-2 text-center text-xs text-[#8E8B82]">
                    {settingsForm.promoBannerEnabled === false
                      ? 'الشريط الدعائي مخفي حالياً عن الزوار'
                      : 'أضف إعلاناً في الصندوق أدناه للمعاينة'}
                  </div>
                ) : (
                  <PromoMarqueeBanner
                    text={settingsForm.promoBannerText || ''}
                    bannerStyle={settingsForm.promoBannerStyle}
                    roundedPreview
                  />
                )}

                <label className="block">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-semibold text-[#141413]">نص الإعلانات (سطر لكل إعلان)</span>
                    <div className="flex items-center gap-3">
                      {(settingsForm.promoBannerText || '').trim().length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSettingsForm({ ...settingsForm, promoBannerText: '' })}
                          className="text-[11px] font-semibold text-red-600 hover:underline"
                        >
                          مسح
                        </button>
                      )}
                      <span className="text-[11px] text-[#8E8B82] font-mono-num">
                        {(settingsForm.promoBannerText || '').length}/{FIELD_LIMITS.promoBannerMax}
                      </span>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={FIELD_LIMITS.promoBannerMax}
                    value={settingsForm.promoBannerText || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, promoBannerText: e.target.value })
                    }
                    placeholder={'عروض الباقات: خصم يصل إلى 40%\nتمت إضافة ملخصات جديدة'}
                    className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm leading-relaxed focus:outline-none focus:border-[#0F5C4D]"
                  />
                </label>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-[#141413]">إضافة إعلان جاهز:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        {
                          label: '+ خصم السلة 40%',
                          text: 'عروض الباقات: خصم يصل إلى 40% عند طلب أكثر من مذكرة',
                        },
                        {
                          label: '+ خصم الصف الكامل',
                          text: 'خصم خاص عند شراء باقة الصف الكامل من السلة',
                        },
                        {
                          label: '+ مواد جديدة',
                          text: 'تمت إضافة مذكرات ومراجعات جديدة — تصفحها الآن',
                        },
                      ].map((tpl) => (
                        <button
                          key={tpl.label}
                          type="button"
                          onClick={() => {
                            const existing = parsePromoAnnouncements(settingsForm.promoBannerText);
                            const nextList = existing.includes(tpl.text)
                              ? existing
                              : [...existing, tpl.text];
                            const nextText = nextList
                              .join('\n')
                              .slice(0, FIELD_LIMITS.promoBannerMax);
                            setSettingsForm({
                              ...settingsForm,
                              promoBannerEnabled: true,
                              promoBannerText: nextText,
                            });
                          }}
                          className="px-2.5 py-1 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-[11px] font-semibold rounded-md transition-colors"
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-[#141413]">لون الشريط:</span>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { id: 'emerald', label: 'أخضر', swatch: 'bg-[#0F5C4D]' },
                          { id: 'dark', label: 'أسود', swatch: 'bg-[#141413]' },
                          { id: 'warm', label: 'ذهبي', swatch: 'bg-[#FBF3E4] border border-[#C89D54]' },
                        ] as Array<{ id: PromoBannerStyle; label: string; swatch: string }>
                      ).map((st) => {
                        const active = (settingsForm.promoBannerStyle || 'emerald') === st.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() =>
                              setSettingsForm({ ...settingsForm, promoBannerStyle: st.id })
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                              active
                                ? 'border-[#0F5C4D] bg-[#0F5C4D]/10 text-[#0F5C4D]'
                                : 'border-[#E5E3DC] bg-white text-[#5C5A54] hover:text-[#141413]'
                            }`}
                          >
                            <span className={`w-3 h-3 rounded-full ${st.swatch}`} />
                            <span>{st.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Cart Bundle Discounts */}
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
                <div className="pb-2.5 border-b border-[#E5E3DC]">
                  <h3 className="text-sm font-bold text-[#141413] inline-flex items-center gap-2">
                    <Tag className="w-4 h-4 text-[#0F5C4D]" />
                    <span>خصومات السلة التلقائية</span>
                  </h3>
                </div>

                <label className="block max-w-lg">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">
                    نوع العرض التلقائي في السلة
                  </span>
                  <select
                    value={settingsForm.bundlePromoMode || 'tiered'}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        bundlePromoMode: e.target.value as BundlePromoMode,
                      })
                    }
                    className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm bg-white focus:outline-none focus:border-[#0F5C4D]"
                  >
                    <option value="tiered">خصم متدرج حسب العدد (مذكرتان / 3 / 4 فأكثر)</option>
                    <option value="b2g1">اشترِ مذكرتين واحصل على الثالثة مجاناً</option>
                    <option value="flat">نسبة خصم ثابتة عند طلب أكثر من مذكرة</option>
                    <option value="off">إيقاف خصومات السلة حالياً</option>
                  </select>
                </label>

                {(settingsForm.bundlePromoMode || 'tiered') === 'tiered' && (
                  <div className="grid grid-cols-3 gap-3 max-w-lg">
                    <label className="block">
                      <span className="block text-[11px] font-semibold text-[#141413] mb-1">مذكرتين (%)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(settingsForm.tier2Percent ?? 15)}
                        onChange={(e) => {
                          const v = toLatinDigits(e.target.value).replace(/[^0-9]/g, '');
                          const num = v === '' ? 0 : Math.min(90, Number(v));
                          setSettingsForm({ ...settingsForm, tier2Percent: num });
                        }}
                        className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[11px] font-semibold text-[#141413] mb-1">3 مذكرات (%)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(settingsForm.tier3Percent ?? 30)}
                        onChange={(e) => {
                          const v = toLatinDigits(e.target.value).replace(/[^0-9]/g, '');
                          const num = v === '' ? 0 : Math.min(90, Number(v));
                          setSettingsForm({ ...settingsForm, tier3Percent: num });
                        }}
                        className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[11px] font-semibold text-[#141413] mb-1">4+ مذكرات (%)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(settingsForm.tier4Percent ?? 40)}
                        onChange={(e) => {
                          const v = toLatinDigits(e.target.value).replace(/[^0-9]/g, '');
                          const num = v === '' ? 0 : Math.min(90, Number(v));
                          setSettingsForm({ ...settingsForm, tier4Percent: num });
                        }}
                        className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                      />
                    </label>
                  </div>
                )}

                {settingsForm.bundlePromoMode === 'flat' && (
                  <label className="block max-w-xs">
                    <span className="block text-xs font-semibold text-[#141413] mb-1">
                      نسبة الخصم الثابتة (%)
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={String(settingsForm.flatBundlePercent ?? 30)}
                      onChange={(e) => {
                        const v = toLatinDigits(e.target.value).replace(/[^0-9]/g, '');
                        const num = v === '' ? 0 : Math.min(90, Number(v));
                        setSettingsForm({ ...settingsForm, flatBundlePercent: num });
                      }}
                      className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                    />
                  </label>
                )}

                {settingsForm.bundlePromoMode !== 'off' && (
                  <label className="block max-w-lg">
                    <span className="block text-xs font-semibold text-[#141413] mb-1">
                      خصم باقة الصف الكامل (%) — 3 مذكرات فأكثر من نفس الصف
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={String(settingsForm.fullGradeBundlePercent ?? 35)}
                      onChange={(e) => {
                        const v = toLatinDigits(e.target.value).replace(/[^0-9]/g, '');
                        const num = v === '' ? 0 : Math.min(90, Number(v));
                        setSettingsForm({ ...settingsForm, fullGradeBundlePercent: num });
                      }}
                      className="w-full max-w-xs px-3 py-2 border border-[#E5E3DC] rounded-lg text-sm font-mono-num focus:outline-none focus:border-[#0F5C4D]"
                    />
                  </label>
                )}

                {promoStatusMsg && (
                  <p className="text-xs font-medium text-[#0F5C4D] bg-[#0F5C4D]/10 rounded-lg p-3">
                    {promoStatusMsg}
                  </p>
                )}

                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => persistStoreSettings(settingsForm, 'promo')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors"
                >
                  {savingSettings ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>حفظ الشريط والخصومات</span>
                </button>
              </div>
            </div>
          ) : (
            /* Stages, Semesters, Grades & Subjects Sub-Tab */
            <div className="space-y-4">
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenPrimaryToSecondSec}
                    className="px-3 py-1.5 bg-[#F2EFE9] hover:bg-[#E5E3DC] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    فتح (1 ابتدائي — 2 ثانوي)
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenAllStagesAndGrades}
                    className="px-3 py-1.5 bg-[#F2EFE9] hover:bg-[#E5E3DC] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    فتح الكل
                  </button>
                </div>

                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => persistStoreSettings(settingsForm, 'stages')}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                >
                  {savingSettings ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>حفظ تغييرات الأقسام</span>
                </button>
              </div>

              {stagesStatusMsg && (
                <p className="text-xs font-medium text-[#0F5C4D] bg-[#0F5C4D]/10 rounded-lg p-3">
                  {stagesStatusMsg}
                </p>
              )}

              {/* Semesters Control */}
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-4 space-y-2.5">
                <h3 className="text-xs font-bold text-[#141413]">الفصل الدراسي</h3>
                <label className="block">
                  <span className="block text-[11px] font-semibold text-[#5C5A54] mb-1">
                    الفصل الذي يفتح تلقائياً للزائر
                  </span>
                  <select
                    value={defaultSemester}
                    disabled={savingSettings}
                    onChange={(e) => void handleChangeDefaultSemester(e.target.value as DefaultSemester)}
                    className="w-full px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D] disabled:opacity-60"
                  >
                    <option value="all">بدون تحديد (كل الفصول)</option>
                    <option value="first">الفصل الأول</option>
                    <option value="second">الفصل الثاني</option>
                  </select>
                  <span className="block text-[11px] text-[#8E8B82] mt-1">
                    يفتح الزائر على هذا الفصل مباشرة، ويقدر يغيّره بنفسه.
                  </span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {SEMESTERS.map((sem) => {
                    const open = isSemesterOpen(sem.id, settingsForm);
                    return (
                      <div
                        key={sem.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg"
                      >
                        <span className="text-xs font-bold text-[#141413]">{sem.label}</span>
                        <button
                          type="button"
                          onClick={() => handleToggleSemester(sem.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            open
                              ? 'bg-[#0F5C4D] text-white hover:bg-[#0A4237]'
                              : 'bg-[#141413] text-white hover:bg-[#2A2926]'
                          }`}
                        >
                          {open ? <LockOpen className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                          <span>{open ? 'مفتوح' : 'مغلق'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Stages, Teaching Staff & Grades Control */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {EDUCATION_STAGES.map((stage) => {
                  const stageOpen = isStageOpen(stage.id, settingsForm);
                  return (
                    <div
                      key={stage.id}
                      className="bg-white border border-[#E5E3DC] rounded-xl p-4 flex flex-col gap-3"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E5E3DC]">
                        <h3 className="text-sm font-bold text-[#141413] truncate">{stage.label}</h3>
                        <button
                          type="button"
                          onClick={() => handleToggleStage(stage.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            stageOpen
                              ? 'bg-[#0F5C4D] text-white hover:bg-[#0A4237]'
                              : 'bg-[#141413] text-white hover:bg-[#2A2926]'
                          }`}
                        >
                          {stageOpen ? <LockOpen className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                          <span>{stageOpen ? 'مفتوح' : 'مغلق'}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {stage.grades.map((gradeLabel) => {
                          const gradeIndividuallyOpen =
                            !settingsForm.closedGrades.includes(gradeLabel);

                          return (
                            <button
                              key={gradeLabel}
                              type="button"
                              disabled={!stageOpen}
                              onClick={() => handleToggleGrade(gradeLabel)}
                              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 ${
                                gradeIndividuallyOpen
                                  ? 'bg-[#FAF9F6] border-[#E5E3DC] text-[#141413] hover:border-[#0F5C4D]'
                                  : 'bg-[#E5E3DC]/60 border-[#E5E3DC] text-[#5C5A54]'
                              }`}
                            >
                              <span className="truncate">{gradeLabel}</span>
                              {gradeIndividuallyOpen ? (
                                <LockOpen className="w-3 h-3 text-[#0F5C4D] shrink-0" />
                              ) : (
                                <Lock className="w-3 h-3 text-[#5C5A54] shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Subjects Control */}
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-xs font-bold text-[#141413]">المواد الدراسية (اضغط للفتح أو الغلق)</h3>
                  <form onSubmit={handleAddAndCloseSubject} className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.subjectMax}
                      value={newClosedSubject}
                      onChange={(e) => setNewClosedSubject(e.target.value)}
                      placeholder="إضافة مادة لغلقها..."
                      className="px-2.5 py-1 border border-[#E5E3DC] rounded-lg text-xs focus:outline-none focus:border-[#0F5C4D]"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1 bg-[#141413] hover:bg-[#2A2926] text-white text-xs font-semibold rounded-lg whitespace-nowrap"
                    >
                      غلق
                    </button>
                  </form>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {Array.from(
                    new Set([
                      ...adminNotes.map((n) => n.subject.trim()).filter(Boolean),
                      ...(settingsForm.closedSubjects || []).filter(
                        (s) => s !== CERTIFICATES_CLOSED_KEY
                      ),
                      ...SUBJECT_SUGGESTIONS,
                    ])
                  ).map((subjectName) => {
                    const open = isSubjectOpen(subjectName, settingsForm);
                    return (
                      <button
                        key={subjectName}
                        type="button"
                        onClick={() => handleToggleSubject(subjectName)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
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

                <label className="block pt-2 border-t border-[#F2EFE9]">
                  <span className="block text-xs font-semibold text-[#141413] mb-1">
                    رسالة القسم المغلق للطلاب
                  </span>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.closedStageMessageMax}
                    value={settingsForm.closedStageMessage}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, closedStageMessage: e.target.value })
                    }
                    placeholder="هذا القسم مغلق حالياً من إدارة المتجر..."
                    className="w-full px-3 py-2 border border-[#E5E3DC] rounded-lg text-xs focus:outline-none focus:border-[#0F5C4D]"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      )}
      </div>
      </div>

      {/* Delete Confirmation Modal (Prevents accidental single-click deletion) */}
      {pendingDeleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#141413]/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="تأكيد الحذف"
          onClick={() => {
            if (!deletingTarget) setPendingDeleteTarget(null);
          }}
        >
          <div
            className="bg-white border border-[#E5E3DC] rounded-xl w-full max-w-sm p-6 shadow-xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={deletingTarget}
              onClick={() => setPendingDeleteTarget(null)}
              aria-label="إغلاق"
              className="absolute left-4 top-4 p-1.5 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-11 h-11 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto mb-3">
              <AlertTriangle className="w-5 h-5" />
            </div>

            <h3 className="text-base font-bold text-[#141413] text-center mb-2">
              {pendingDeleteTarget.type === 'note'
                ? 'تأكيد حذف المذكرة'
                : pendingDeleteTarget.type === 'bundle'
                ? 'تأكيد حذف الباقة'
                : 'تأكيد حذف الكود'}
            </h3>

            <p className="text-xs text-[#5C5A54] text-center leading-relaxed mb-5">
              {pendingDeleteTarget.type === 'note' ? (
                <>
                  هل أنت متأكد من حذف المذكرة{' '}
                  <strong className="text-[#141413]">«{pendingDeleteTarget.note.title}»</strong>{' '}
                  نهائياً؟ لا يمكن التراجع عن هذه الخطوة بعد التأكيد.
                </>
              ) : pendingDeleteTarget.type === 'bundle' ? (
                <>
                  هل أنت متأكد من حذف الباقة{' '}
                  <strong className="text-[#141413]">«{pendingDeleteTarget.bundle.title}»</strong>{' '}
                  نهائياً؟ لا يؤثر حذف الباقة على المذكرات الفردية داخلها.
                </>
              ) : (
                <>
                  هل أنت متأكد من حذف كود التحميل{' '}
                  <strong dir="ltr" className="font-mono-num text-[#141413]">
                    {pendingDeleteTarget.label}
                  </strong>
                  ؟ لن يتمكن الطالب من استخدامه بعد الحذف.
                </>
              )}
            </p>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={deletingTarget}
                onClick={async () => {
                  if (!pendingDeleteTarget || deletingTarget) return;
                  setDeletingTarget(true);
                  try {
                    if (pendingDeleteTarget.type === 'note') {
                      await handleDeleteNote(pendingDeleteTarget.note);
                    } else if (pendingDeleteTarget.type === 'bundle') {
                      await handleDeleteBundle(pendingDeleteTarget.bundle);
                    } else {
                      await handleDeleteDownloadCode(pendingDeleteTarget.code);
                    }
                    setPendingDeleteTarget(null);
                  } finally {
                    setDeletingTarget(false);
                  }
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-bold rounded-lg transition-colors"
              >
                {deletingTarget ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                <span>{deletingTarget ? 'جارٍ الحذف...' : 'نعم، احذف'}</span>
              </button>

              <button
                type="button"
                disabled={deletingTarget}
                onClick={() => setPendingDeleteTarget(null)}
                className="flex-1 px-4 py-2.5 bg-[#FAF9F6] hover:bg-[#F2EFE9] border border-[#E5E3DC] text-[#141413] text-xs font-semibold rounded-lg transition-colors disabled:opacity-50"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
