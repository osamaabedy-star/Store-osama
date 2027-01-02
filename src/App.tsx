import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Download,
  Gauge,
  Eye,
  KeyRound,
  Leaf,
  Loader2,
  Lock,
  MessageCircle,
  Moon,
  Search,
  ShoppingCart,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { ADMIN_EMAIL, auth, db, testConnection } from './lib/firebase';
import {
  THEME_META,
  applyThemeMode,
  loadThemeMode,
  nextThemeMode,
  saveThemeMode,
  type ThemeMode,
} from './theme';
import {
  checkAndApplyNotrackParam,
  recordNoteView,
  recordQuizVisit,
  recordStoreVisit,
} from './lib/analytics';
import {
  downloadFreeNote,
  redeemBundleSingleItem,
  redeemDownloadCode,
  type RedeemResult,
} from './lib/downloadCode';
import {
  buildDirectWhatsAppUrl,
  buildWhatsAppCartUrl,
  calculateBundlePricing,
  formatWhatsAppDisplay,
  getStorePromoHeadline,
  resolveCartPricingWithBundles,
} from './lib/whatsapp';
import {
  ALL_GRADES,
  COVER_PRESETS,
  DEFAULT_STORE_SETTINGS,
  DEFAULT_SUBJECTS,
  EDUCATION_STAGES,
  getStageForGrade,
  isGradeOpen,
  isNafisNote,
  isNoteSemesterOpen,
  isRecentlyUpdatedNote,
  isSemesterOpen,
  isStageOpen,
  canonicalSubject,
  isSubjectOpen,
  normalizeGradeLabel,
  SEMESTERS,
  type QuizLesson,
  type SpeedReadingLesson,
  type StageId,
  type StoreBundle,
  type StoreSettings,
  CERTIFICATES_CLOSED_MESSAGE,
  getDefaultSemester,
  isCertificatesFloatHidden,
  isHowToFloatHidden,
  isCertificatesSectionClosed,
  type StudyNote,
} from './types';

type NoteSortOption = 'featured' | 'newest' | 'priceAsc' | 'priceDesc' | 'freeFirst';
import { CatalogFilterBar } from './components/CatalogFilterBar';
import { CertificatesSection } from './components/CertificatesSection';
import { ElectronicQuizSection } from './components/ElectronicQuizSection';
import { loadStaticCatalog } from './lib/staticCatalog';
import { findByCode, isShortCode, parseFilterShareCode } from './lib/shortLinks';
import { ElegantSelect } from './components/ElegantSelect';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FlipbookViewerModal } from './components/FlipbookViewerModal';
import { OfflineIndicator, PWAInstallBottomBox } from './components/PWAInstallButton';
import { PromoMarqueeBanner } from './components/PromoMarqueeBanner';
import { HowToVideoCard } from './components/HowToVideoCard';
import { useFloatingDrag } from './lib/useFloatingDrag';
import { loadStaticPreviews, staticCoverPath } from './lib/staticPreviews';
import { SellerDashboard } from './components/SellerDashboard';

function isAdminRouteRequested(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = window.location.hash.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  return hash === '#admin' || params.has('admin');
}

function isLegacyPresetCover(coverUrl?: string): boolean {
  return !coverUrl || coverUrl.startsWith('/src/assets/images/cover_');
}

function getNoteDisplayCover(
  note: StudyNote,
  resolvedCovers: Record<string, string>
): string {
  return (
    resolvedCovers[note.id] ||
    (note.coverUrl && !isLegacyPresetCover(note.coverUrl) ? note.coverUrl : '') ||
    note.samplePages?.[0] ||
    note.coverUrl ||
    COVER_PRESETS[0].url
  );
}

const CANONICAL_STORE_ORIGIN = 'https://store-osama-ibrahem.vercel.app';
const OFFLINE_CATALOG_STORAGE_KEY = 'osama_store_offline_cache_v1';

interface OfflineCatalogSnapshot {
  settings: StoreSettings;
  notes: StudyNote[];
  bundles: StoreBundle[];
  quizLessons?: QuizLesson[];
  speedReadingLessons?: SpeedReadingLesson[];
}

function readOfflineCatalogSnapshot(): OfflineCatalogSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_CATALOG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineCatalogSnapshot>;
    return {
      settings: {
        ...DEFAULT_STORE_SETTINGS,
        ...(parsed.settings || {}),
      },
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      bundles: Array.isArray(parsed.bundles) ? parsed.bundles : [],
      quizLessons: Array.isArray(parsed.quizLessons) ? parsed.quizLessons : [],
      speedReadingLessons: Array.isArray(parsed.speedReadingLessons)
        ? parsed.speedReadingLessons
        : [],
    };
  } catch {
    return null;
  }
}

function writeOfflineCatalogSnapshot(snapshot: OfflineCatalogSnapshot): void {
  if (typeof window === 'undefined') return;
  const persistPayload = (compactCovers: boolean) => {
    const notesToStore = snapshot.notes.map((n) => ({
      ...n,
      samplePages: undefined,
      coverUrl: compactCovers && n.coverUrl && n.coverUrl.length > 80000 ? undefined : n.coverUrl,
    }));
    window.localStorage.setItem(
      OFFLINE_CATALOG_STORAGE_KEY,
      JSON.stringify({
        settings: snapshot.settings,
        notes: notesToStore,
        bundles: snapshot.bundles,
        quizLessons: snapshot.quizLessons || [],
        speedReadingLessons: snapshot.speedReadingLessons || [],
      })
    );
  };
  try {
    persistPayload(false);
  } catch {
    try {
      persistPayload(true);
    } catch {
      // Ignore storage quota errors
    }
  }
}

type StoreModalKind = 'none' | 'preview' | 'cart' | 'code' | 'freeDownload';

interface StoreHistorySnapshot {
  viewMode: 'store' | 'admin';
  semester: 'all' | 'first' | 'second';
  stage: 'all' | StageId;
  grade: string;
  subject: string;
  onlyFeatured: boolean;
  onlyNafis: boolean;
  onlyFree: boolean;
  modal: StoreModalKind;
  noteId: string;
}

interface StoreHistoryState extends StoreHistorySnapshot {
  __storeSession: string;
  __storeIdx: number;
}

function getCardPreviewLabel(note: StudyNote): string {
  const cap =
    note.price === 0
      ? Math.min(
          7,
          Math.max(1, note.previewCount || 7)
        )
      : note.pageCount < 14
      ? Math.max(1, Math.min(note.previewCount || 7, Math.floor(note.pageCount / 2)))
      : Math.min(7, Math.max(1, note.previewCount || 7));
  if (cap === 1) return 'تصفّح صفحة واحدة';
  if (cap === 2) return 'تصفّح صفحتين';
  return `تصفّح ${cap} صفحات`;
}

function getInitialStoreUrlFilters(): {
  stage: 'all' | StageId;
  grade: string;
  subject: string;
  onlyFeatured: boolean;
  onlyNafis: boolean;
  onlyFree: boolean;
  noteId: string;
  quizId: string;
  readingId: string;
  /** Eight-character codes from a shared short link (`?n=`, `?q=`, `?r=`). */
  shortNote: string;
  shortQuiz: string;
  shortReading: string;
  /** The quiz view code from a shared short link (`?s=`). */
  shortShare: string;
  section: string;
} {
  if (typeof window === 'undefined') {
    return {
      stage: 'all',
      grade: 'الكل',
      subject: 'الكل',
      onlyFeatured: false,
      onlyNafis: false,
      onlyFree: false,
      noteId: '',
      quizId: '',
      readingId: '',
      shortNote: '',
      shortQuiz: '',
      shortReading: '',
      shortShare: '',
      section: '',
    };
  }
  const params = new URLSearchParams(window.location.search);
  const rawStage = params.get('stage') || '';
  const validStage = EDUCATION_STAGES.some((s) => s.id === rawStage)
    ? (rawStage as StageId)
    : 'all';
  const rawGrade = params.get('grade')?.trim() || '';
  const rawSubject = params.get('subject')?.trim() || '';
  const nafisParam = params.get('nafis');
  const onlyNafis = nafisParam === '1' || nafisParam === 'true';
  const freeParam = params.get('free');
  const onlyFree = !onlyNafis && (freeParam === '1' || freeParam === 'true');
  const featuredParam = params.get('featured');
  const onlyFeatured = !onlyNafis && !onlyFree && (featuredParam === '1' || featuredParam === 'true');
  const noteId = params.get('note')?.trim() || '';
  const quizId = params.get('quiz')?.trim() || '';
  const readingId = params.get('reading')?.trim() || '';
  const shortParam = (key: string) => {
    const value = params.get(key)?.trim() || '';
    return value && isShortCode(value) ? value : '';
  };
  const shortNote = shortParam('n');
  const shortQuiz = shortParam('q');
  const shortReading = shortParam('r');
  const rawShare = (params.get('s') || '').trim();
  const shortShare = rawShare && parseFilterShareCode(rawShare) ? rawShare : '';
  const section = params.get('section')?.trim() || '';
  const lockCascading = onlyNafis || onlyFree || onlyFeatured;
  return {
    stage: lockCascading ? 'all' : validStage,
    grade: lockCascading || !rawGrade ? 'الكل' : normalizeGradeLabel(rawGrade),
    subject: lockCascading || !rawSubject ? 'الكل' : rawSubject,
    onlyFeatured,
    onlyNafis,
    onlyFree,
    noteId,
    quizId,
    readingId,
    shortNote,
    shortQuiz,
    shortReading,
    shortShare,
    section,
  };
}

function buildStoreHistoryUrl(snapshot: StoreHistorySnapshot): string {
  if (typeof window === 'undefined') return '/';
  if (snapshot.viewMode === 'admin') {
    return `${window.location.pathname}${window.location.search}#admin`;
  }
  const params = new URLSearchParams(window.location.search);
  ['stage', 'grade', 'subject', 'featured', 'nafis', 'free', 'note'].forEach((k) =>
    params.delete(k)
  );
  if (snapshot.onlyNafis) {
    params.set('nafis', '1');
  } else if (snapshot.onlyFree) {
    params.set('free', '1');
  } else if (snapshot.onlyFeatured) {
    params.set('featured', '1');
  } else {
    if (snapshot.stage !== 'all') params.set('stage', snapshot.stage);
    if (snapshot.grade !== 'الكل') params.set('grade', snapshot.grade);
    if (snapshot.subject !== 'الكل') params.set('subject', snapshot.subject);
  }
  if (snapshot.modal === 'preview' && snapshot.noteId) {
    params.set('note', snapshot.noteId);
  }
  const nextSearch = params.toString();
  const cleanHash =
    window.location.hash.toLowerCase() === '#admin' ? '' : window.location.hash;
  return `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${cleanHash}`;
}

function StorefrontApp() {
  const initialUrlFilters = useMemo(() => getInitialStoreUrlFilters(), []);
  const initialOfflineSnapshot = useMemo(() => readOfflineCatalogSnapshot(), []);
  const [certStudioOpen, setCertStudioOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'store' | 'admin'>(() =>
    isAdminRouteRequested() ? 'admin' : 'store'
  );
  const [storeSection, setStoreSection] = useState<
    'notes' | 'quiz' | 'speed' | 'certificates'
  >(() => {
    if (initialUrlFilters.section === 'certificates') return 'certificates';
    if (
      initialUrlFilters.section === 'speed' ||
      initialUrlFilters.readingId ||
      initialUrlFilters.shortReading
    )
      return 'speed';
    return initialUrlFilters.quizId ||
      initialUrlFilters.shortQuiz ||
      initialUrlFilters.shortShare ||
      initialUrlFilters.section === 'quiz'
      ? 'quiz'
      : 'notes';
  });
  /** Designing a certificate is a focused screen: the header steps aside and only the tabs stay. */
  const certStudioFocused = storeSection === 'certificates' && certStudioOpen;
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // News ticker text lives in a static file (public/catalog/announcements.json) so a
  // new announcement is a one-line edit with no database write.
  const [staticAnnouncements, setStaticAnnouncements] = useState('');

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch('/catalog/announcements.json', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { items?: unknown };
        if (!alive || !Array.isArray(data.items)) return;
        const text = data.items
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter((item) => item.length > 0)
          .join('\n');
        setStaticAnnouncements(text);
      } catch {
        // Fall back to the Firestore banner text
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const [settings, setSettings] = useState<StoreSettings>(
    initialOfflineSnapshot?.settings || DEFAULT_STORE_SETTINGS
  );
  const [quizSettingsReady, setQuizSettingsReady] = useState(false);
  // The certificates gate stays closed until a real settings source answers, so the
  // section never flashes open on first paint before the lock arrives.
  const [certificatesGateReady, setCertificatesGateReady] = useState(false);
  const [liveNotes, setLiveNotes] = useState<StudyNote[]>(initialOfflineSnapshot?.notes || []);
  const [liveBundles, setLiveBundles] = useState<StoreBundle[]>(
    initialOfflineSnapshot?.bundles || []
  );
  const [liveQuizLessons, setLiveQuizLessons] = useState<QuizLesson[]>(
    initialOfflineSnapshot?.quizLessons || []
  );
  // Questions come from the static quiz files, so this is never "loading" from Firestore.
  const [loadingQuizLessons, setLoadingQuizLessons] = useState(false);
  const [liveSpeedReadingLessons, setLiveSpeedReadingLessons] = useState<SpeedReadingLesson[]>(
    initialOfflineSnapshot?.speedReadingLessons || []
  );
  const [loadingSpeedReading, setLoadingSpeedReading] = useState(
    !(initialOfflineSnapshot?.speedReadingLessons?.length)
  );
  const [resolvedCovers, setResolvedCovers] = useState<Record<string, string>>({});
  const attemptedCoverIdsRef = useRef<Set<string>>(new Set());
  const [headerIconError, setHeaderIconError] = useState(false);

  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());

  useEffect(() => {
    applyThemeMode(themeMode);
  }, [themeMode]);

  const cycleThemeMode = () => {
    setThemeMode((current) => {
      const next = nextThemeMode(current);
      saveThemeMode(next);
      applyThemeMode(next);
      return next;
    });
  };
  const [loadingCatalog, setLoadingCatalog] = useState(!initialOfflineSnapshot?.notes.length);

  const [selectedSemester, setSelectedSemester] = useState<'all' | 'first' | 'second'>('all');
  // The owner picks which semester a visitor lands on; the visitor's own choice wins.
  const [semesterTouched, setSemesterTouched] = useState(false);
  const defaultSemesterAppliedRef = useRef(false);
  // Dismissing the floating certificates button lasts for this visit only, so the
  // next time the visitor opens the store it is back.
  const [certificatesFloatDismissed, setCertificatesFloatDismissed] = useState(false);
  const [selectedStage, setSelectedStage] = useState<'all' | StageId>(initialUrlFilters.stage);
  const [selectedGrade, setSelectedGrade] = useState<string>(initialUrlFilters.grade);
  const [selectedSubject, setSelectedSubject] = useState<string>(initialUrlFilters.subject);
  const [onlyFeatured, setOnlyFeatured] = useState(initialUrlFilters.onlyFeatured);
  const [onlyNafis, setOnlyNafis] = useState(initialUrlFilters.onlyNafis);
  const [onlyFree, setOnlyFree] = useState(initialUrlFilters.onlyFree);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<NoteSortOption>('featured');

  const [previewNote, setPreviewNote] = useState<StudyNote | null>(null);
  const initialNoteHandledRef = useRef(false);

  const [showCodeModal, setShowCodeModal] = useState(false);
  const [storeCodeInput, setStoreCodeInput] = useState('');
  const [redeemingStoreCode, setRedeemingStoreCode] = useState(false);
  const [storeCodeError, setStoreCodeError] = useState('');
  const [storeUnlocked, setStoreUnlocked] = useState<RedeemResult | null>(null);
  const [retryingBundleIdx, setRetryingBundleIdx] = useState<number | null>(null);

  const [cartNoteIds, setCartNoteIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem('osama_store_cart_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });
  const [showCartModal, setShowCartModal] = useState(false);

  const [downloadingNoteId, setDownloadingNoteId] = useState<string | null>(null);
  const [freeDownloadModal, setFreeDownloadModal] = useState<{
    noteTitle: string;
    downloadUrl?: string;
    error?: string;
  } | null>(null);

  const secretTapRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const historySessionIdRef = useRef<string>(
    `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  );
  const historyIdxRef = useRef<number>(0);
  const displayedNotesRef = useRef<StudyNote[]>([]);
  const latestSnapshotRef = useRef<StoreHistorySnapshot>({
    viewMode: isAdminRouteRequested() ? 'admin' : 'store',
    semester: 'all',
    stage: initialUrlFilters.stage,
    grade: initialUrlFilters.grade,
    subject: initialUrlFilters.subject,
    onlyFeatured: initialUrlFilters.onlyFeatured,
    onlyNafis: initialUrlFilters.onlyNafis,
    onlyFree: initialUrlFilters.onlyFree,
    modal: initialUrlFilters.noteId ? 'preview' : 'none',
    noteId: initialUrlFilters.noteId,
  });

  const [notrackToast, setNotrackToast] = useState(false);
  const [dismissedPromoText, setDismissedPromoText] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.sessionStorage.getItem('osama_dismissed_promo_v1') || '';
    } catch {
      return '';
    }
  });

  const commitStoreNav = useCallback(
    (patch: Partial<StoreHistorySnapshot>, mode: 'push' | 'replace' = 'push') => {
      const prev = latestSnapshotRef.current;
      const next: StoreHistorySnapshot = {
        ...prev,
        ...patch,
      };
      if (next.modal !== 'preview') {
        next.noteId = '';
      }
      latestSnapshotRef.current = next;
      if (typeof window === 'undefined') return;

      const nextUrl = buildStoreHistoryUrl(next);
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const unchangedSnapshot =
        prev.viewMode === next.viewMode &&
        prev.semester === next.semester &&
        prev.stage === next.stage &&
        prev.grade === next.grade &&
        prev.subject === next.subject &&
        prev.onlyFeatured === next.onlyFeatured &&
        prev.onlyNafis === next.onlyNafis &&
        prev.onlyFree === next.onlyFree &&
        prev.modal === next.modal &&
        prev.noteId === next.noteId;

      if (mode === 'push' && unchangedSnapshot && nextUrl === currentUrl) {
        return;
      }

      const nextIdx =
        mode === 'push' ? historyIdxRef.current + 1 : historyIdxRef.current;
      historyIdxRef.current = nextIdx;

      const statePayload: StoreHistoryState = {
        ...next,
        __storeSession: historySessionIdRef.current,
        __storeIdx: nextIdx,
      };

      if (mode === 'push') {
        window.history.pushState(statePayload, '', nextUrl);
      } else {
        window.history.replaceState(statePayload, '', nextUrl);
      }
    },
    []
  );

  // The section lives in the URL (?section=quiz) so a reload, a service-worker
  // update or a return from another app never drops the visitor back on the
  // notes list after they opened the questions section.
  const certificatesClosed =
    !certificatesGateReady || isCertificatesSectionClosed(settings);

  const certificatesFloatHidden = isCertificatesFloatHidden(settings);
  const howtoFloatHidden = isHowToFloatHidden(settings);
  // Both floating buttons can be dragged anywhere on the screen; the spot is remembered.
  const certificatesDrag = useFloatingDrag('osama_cert_float_pos_v1');

  useEffect(() => {
    if (defaultSemesterAppliedRef.current || semesterTouched) return;
    const preferred = getDefaultSemester(settings);
    if (preferred === 'all' || !isSemesterOpen(preferred, settings)) return;
    defaultSemesterAppliedRef.current = true;
    setSelectedSemester(preferred);
  }, [settings, semesterTouched]);

  const changeStoreSection = useCallback(
    (next: 'notes' | 'quiz' | 'speed' | 'certificates') => {
    setStoreSection(next);
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (next === 'quiz') {
      params.set('section', 'quiz');
    } else if (next === 'speed') {
      params.set('section', 'speed');
    } else if (next === 'certificates') {
      params.set('section', 'certificates');
    } else {
      params.delete('section');
    }
    const nextSearch = params.toString();
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    );
    },
    []
  );

  const canPopCurrentHistory = useCallback(
    (expectedModal?: StoreModalKind, expectedViewMode?: 'store' | 'admin') => {
      if (typeof window === 'undefined') return false;
      const st = window.history.state as Partial<StoreHistoryState> | null;
      if (!st || st.__storeSession !== historySessionIdRef.current) return false;
      if (typeof st.__storeIdx !== 'number' || st.__storeIdx <= 0) return false;
      if (expectedModal && st.modal !== expectedModal) return false;
      if (expectedViewMode && st.viewMode !== expectedViewMode) return false;
      return true;
    },
    []
  );

  const openHiddenAdmin = useCallback(() => {
    setViewMode('admin');
    setPreviewNote(null);
    setShowCartModal(false);
    setShowCodeModal(false);
    setFreeDownloadModal(null);
    commitStoreNav({ viewMode: 'admin', modal: 'none', noteId: '' }, 'push');
  }, [commitStoreNav]);

  useEffect(() => {
    const storeName = settings.storeName || DEFAULT_STORE_SETTINGS.storeName;
    const defaultDesc =
      'مذكرات وملخصات تعليمية شاملة PDF لجميع المراحل الدراسية الابتدائية والمتوسطة والثانوية والكادر التعليمي وملفات نافس مع معاينة مجانية وتحميل مباشر.';

    let nextTitle = storeName;
    let nextDesc = defaultDesc;
    let canonicalPath = '/';

    if (previewNote) {
      nextTitle = `${previewNote.title} – ${previewNote.grade} | ${storeName}`;
      nextDesc =
        previewNote.description?.trim() ||
        `${previewNote.title} (${previewNote.subject} - ${previewNote.grade}) – ${previewNote.pageCount} صفحة بصيغة PDF مع معاينة مجانية في ${storeName}.`;
      canonicalPath = `/?note=${encodeURIComponent(previewNote.id)}`;
    } else if (onlyNafis) {
      nextTitle = `ملفات نافس – نماذج وتدريبات الاختبارات الوطنية | ${storeName}`;
      nextDesc = `جميع ملفات ومذكرات اختبارات نافس الوطنية لمواد لغتي والرياضيات والعلوم مع معاينة مجانية في ${storeName}.`;
      canonicalPath = '/?nafis=1';
    } else if (onlyFree) {
      nextTitle = `مذكرات وملخصات مجانية PDF | ${storeName}`;
      nextDesc = `تحميل مجاني مباشر لنماذج ومذكرات دراسية مختارة بصيغة PDF من ${storeName}.`;
      canonicalPath = '/?free=1';
    } else if (onlyFeatured) {
      nextTitle = `المذكرات الأكثر طلباً | ${storeName}`;
      nextDesc = `أكثر المذكرات والملخصات التعليمية طلباً في ${storeName}.`;
      canonicalPath = '/?featured=1';
    } else if (selectedGrade !== 'الكل') {
      nextTitle = `مذكرات ${selectedGrade} | ${storeName}`;
      canonicalPath = selectedStage !== 'all' ? `/?stage=${encodeURIComponent(selectedStage)}` : '/';
    } else if (selectedStage !== 'all') {
      const stageLabel = EDUCATION_STAGES.find((s) => s.id === selectedStage)?.label || '';
      if (stageLabel) {
        nextTitle = `مذكرات ${stageLabel} | ${storeName}`;
      }
      canonicalPath = `/?stage=${encodeURIComponent(selectedStage)}`;
    }

    document.title = nextTitle;

    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) {
      descMeta.setAttribute('content', nextDesc);
    }

    const canonicalLink = document.querySelector('link[rel="canonical"]');
    if (canonicalLink) {
      canonicalLink.setAttribute('href', `${CANONICAL_STORE_ORIGIN}${canonicalPath}`);
    }
  }, [settings.storeName, previewNote, onlyFeatured, onlyNafis, onlyFree, selectedStage, selectedGrade]);

  useEffect(() => {
    setHeaderIconError(false);
    const customIcon = settings.appIconUrl?.trim() || '';

    const computeShortHash = (str: string) => {
      let h = 5381;
      for (let i = 0; i < str.length; i += 1) {
        h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
      }
      return h.toString(16).slice(0, 8);
    };

    const version = customIcon ? computeShortHash(customIcon) : '';
    const appleHref = customIcon ? `/api/app-icon?size=180&v=${version}` : '/apple-touch-icon.png';
    const pngHref = customIcon ? `/api/app-icon?size=192&v=${version}` : '/pwa-192x192.png';

    const appleLink = document.querySelector('link[rel="apple-touch-icon"]');
    if (appleLink) appleLink.setAttribute('href', appleHref);

    const pngIconLink = document.querySelector('link[rel="icon"][type="image/png"]');
    if (pngIconLink) pngIconLink.setAttribute('href', pngHref);

    const svgIconLink = document.querySelector('link[rel="icon"][type="image/svg+xml"]');
    if (svgIconLink) {
      svgIconLink.setAttribute('href', customIcon ? pngHref : '/icon.svg');
    }

    const manifestLink = document.querySelector('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.setAttribute(
        'href',
        version ? `/manifest.webmanifest?v=${version}` : '/manifest.webmanifest'
      );
    }
  }, [settings.appIconUrl]);

  useEffect(() => {
    const appliedNotrack = checkAndApplyNotrackParam();
    commitStoreNav(latestSnapshotRef.current, 'replace');
    if (appliedNotrack) {
      setNotrackToast(true);
      const timer = setTimeout(() => setNotrackToast(false), 5000);
      return () => clearTimeout(timer);
    }
  }, [commitStoreNav]);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || viewMode !== 'store') return;
    void recordStoreVisit(user?.email);
  }, [authReady, viewMode, user?.email]);

  useEffect(() => {
    if (!authReady || viewMode !== 'store') return;
    if (storeSection !== 'quiz') return;
    void recordQuizVisit();
  }, [authReady, viewMode, storeSection]);

  useEffect(() => {
    const applyPoppedState = (rawState: unknown) => {
      const st = rawState as Partial<StoreHistoryState> | null;
      if (st && st.__storeSession === historySessionIdRef.current) {
        const nextSnapshot: StoreHistorySnapshot = {
          viewMode: st.viewMode === 'admin' ? 'admin' : 'store',
          semester: st.semester || 'all',
          stage: st.stage || 'all',
          grade: st.grade || 'الكل',
          subject: st.subject || 'الكل',
          onlyFeatured: Boolean(st.onlyFeatured),
          onlyNafis: Boolean(st.onlyNafis),
          onlyFree: Boolean(st.onlyFree),
          modal: st.modal || 'none',
          noteId: st.noteId || '',
        };
        historyIdxRef.current = typeof st.__storeIdx === 'number' ? st.__storeIdx : 0;
        latestSnapshotRef.current = nextSnapshot;

        setViewMode(nextSnapshot.viewMode);
        setSelectedSemester(nextSnapshot.semester);
        setSelectedStage(nextSnapshot.stage);
        setSelectedGrade(nextSnapshot.grade);
        setSelectedSubject(nextSnapshot.subject);
        setOnlyFeatured(nextSnapshot.onlyFeatured);
        setOnlyNafis(nextSnapshot.onlyNafis);
        setOnlyFree(nextSnapshot.onlyFree);
        setShowCartModal(nextSnapshot.modal === 'cart');
        setShowCodeModal(nextSnapshot.modal === 'code');
        if (nextSnapshot.modal !== 'freeDownload') {
          setFreeDownloadModal(null);
        }
        if (nextSnapshot.modal === 'preview' && nextSnapshot.noteId) {
          const matched = displayedNotesRef.current.find((n) => n.id === nextSnapshot.noteId);
          setPreviewNote(matched || null);
        } else {
          setPreviewNote(null);
        }
        return;
      }

      const urlFilters = getInitialStoreUrlFilters();
      const adminRequested = isAdminRouteRequested();
      historyIdxRef.current = 0;
      const fallbackSnapshot: StoreHistorySnapshot = {
        viewMode: adminRequested ? 'admin' : 'store',
        semester: 'all',
        stage: urlFilters.stage,
        grade: urlFilters.grade,
        subject: urlFilters.subject,
        onlyFeatured: urlFilters.onlyFeatured,
        onlyNafis: urlFilters.onlyNafis,
        onlyFree: urlFilters.onlyFree,
        modal: urlFilters.noteId && !adminRequested ? 'preview' : 'none',
        noteId: adminRequested ? '' : urlFilters.noteId,
      };
      latestSnapshotRef.current = fallbackSnapshot;

      setViewMode(fallbackSnapshot.viewMode);
      setSelectedSemester('all');
      setSelectedStage(urlFilters.stage);
      setSelectedGrade(urlFilters.grade);
      setSelectedSubject(urlFilters.subject);
      setOnlyFeatured(urlFilters.onlyFeatured);
      setOnlyNafis(urlFilters.onlyNafis);
      setOnlyFree(urlFilters.onlyFree);
      setShowCartModal(false);
      setShowCodeModal(false);
      setFreeDownloadModal(null);
      if (!adminRequested && urlFilters.noteId) {
        const matched = displayedNotesRef.current.find((n) => n.id === urlFilters.noteId);
        setPreviewNote(matched || null);
      } else {
        setPreviewNote(null);
      }
    };

    const onPopState = (e: PopStateEvent) => {
      applyPoppedState(e.state);
    };

    const onHashChange = () => {
      if (isAdminRouteRequested()) {
        setViewMode('admin');
        latestSnapshotRef.current = {
          ...latestSnapshotRef.current,
          viewMode: 'admin',
          modal: 'none',
          noteId: '',
        };
      } else if (latestSnapshotRef.current.viewMode === 'admin') {
        setViewMode('store');
        latestSnapshotRef.current = {
          ...latestSnapshotRef.current,
          viewMode: 'store',
        };
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey || e.altKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        if (latestSnapshotRef.current.viewMode === 'admin') {
          if (canPopCurrentHistory(undefined, 'admin')) {
            window.history.back();
          } else {
            setViewMode('store');
            commitStoreNav({ viewMode: 'store', modal: 'none', noteId: '' }, 'replace');
          }
        } else {
          openHiddenAdmin();
        }
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [canPopCurrentHistory, commitStoreNav, openHiddenAdmin]);

  const hasLiveSettingsRef = useRef(false);

  const fetchStoreData = useCallback(async () => {
    // The storefront reads its catalog from the static files in public/catalog, so
    // browsing costs no Firestore reads and the store survives the daily quota.
    const staticCatalog = await loadStaticCatalog();
    if (staticCatalog.settings && !hasLiveSettingsRef.current) {
      setSettings({ ...DEFAULT_STORE_SETTINGS, ...staticCatalog.settings });
    }
    if (staticCatalog.notes.length > 0) setLiveNotes(staticCatalog.notes);
    if (staticCatalog.bundles.length > 0) setLiveBundles(staticCatalog.bundles);
    if (staticCatalog.quizLessons.length > 0) setLiveQuizLessons(staticCatalog.quizLessons);
    if (staticCatalog.speedReadingLessons.length > 0) {
      setLiveSpeedReadingLessons(staticCatalog.speedReadingLessons);
    }
    setLoadingCatalog(false);
    setLoadingQuizLessons(false);
    setLoadingSpeedReading(false);
    // Settings stay live through the settings listener below: one document keeps the
    // store's open/closed state, subject locks and WhatsApp number under the owner's
    // control, and the static file covers the case where that read fails.
  }, []);

  useEffect(() => {
    void fetchStoreData();
  }, [fetchStoreData]);

  const returnToStorefront = useCallback(() => {
    if (canPopCurrentHistory(undefined, 'admin')) {
      window.history.back();
    } else {
      setViewMode('store');
      commitStoreNav({ viewMode: 'store', modal: 'none', noteId: '' }, 'replace');
    }
  }, [canPopCurrentHistory, commitStoreNav]);

  // Live Firestore sync so edits made by the admin reflect simultaneously on website and installed app
  // (No separate getDocs() on mount — onSnapshot delivers initial cached/live data once without double-reading.)
  useEffect(() => {
    if (viewMode !== 'store') return;

    // Safety net: never leave the quiz section gated on the settings listener.
    const quizReadyTimer = window.setTimeout(() => setQuizSettingsReady(true), 4000);
    const certificatesReadyTimer = window.setTimeout(() => setCertificatesGateReady(true), 6000);

    const unsubSettings = onSnapshot(
      doc(db, 'storeSettings', 'main'),
      { includeMetadataChanges: true },
      (settingsSnap) => {
        if (settingsSnap.exists()) {
          hasLiveSettingsRef.current = true;
          setSettings({
            ...DEFAULT_STORE_SETTINGS,
            ...(settingsSnap.data() as Partial<StoreSettings>),
          });
          // Cached settings are enough to open the quiz section. Waiting for a
          // server-confirmed snapshot left the section stuck on the checking message
          // whenever the listener kept serving cache.
          setQuizSettingsReady(true);
          setCertificatesGateReady(true);
        }
      },
      () => {
        // The static practice remains usable; do not guess that the legacy bank is open.
        // The certificates gate falls back to the published settings snapshot.
        setCertificatesGateReady(true);
      }
    );

    // Notes and bundles come from the static catalog; only settings need a listener.
    setLoadingCatalog(false);

    return () => {
      window.clearTimeout(quizReadyTimer);
      window.clearTimeout(certificatesReadyTimer);
      unsubSettings();
    };
  }, [viewMode]);

  // Questions and speed reading come from the static catalog files, so the quiz
  // section opens no Firestore listener.
  useEffect(() => {
    if (viewMode !== 'store' || storeSection !== 'quiz') return;
    setLoadingSpeedReading(false);
  }, [viewMode, storeSection]);

  useEffect(() => {
    if (
      liveNotes.length === 0 &&
      liveQuizLessons.length === 0 &&
      liveSpeedReadingLessons.length === 0
    ) {
      return;
    }
    writeOfflineCatalogSnapshot({
      settings,
      notes: liveNotes,
      bundles: liveBundles,
      quizLessons: liveQuizLessons,
      speedReadingLessons: liveSpeedReadingLessons,
    });
  }, [settings, liveNotes, liveBundles, liveQuizLessons, liveSpeedReadingLessons]);

  // Automatically resolve the note's real Page 1 cover for any live note still storing a legacy preset cover
  useEffect(() => {
    let cancelled = false;
    const notesNeedingCover = liveNotes.filter(
      (n) =>
        !n.isSample &&
        isLegacyPresetCover(n.coverUrl) &&
        !resolvedCovers[n.id] &&
        !attemptedCoverIdsRef.current.has(n.id)
    );
    if (notesNeedingCover.length === 0) return;

    async function loadRealCovers() {
      // Covers exported by scripts/capture-covers.py come first: they need no
      // Firestore read, so the storefront still shows covers when the free daily
      // read quota is exhausted. The API stays as the fallback for a note that was
      // published after the last capture.
      const staticPreviews = await loadStaticPreviews();
      if (cancelled) return;
      const updates: Record<string, string> = {};
      for (const note of notesNeedingCover) {
        attemptedCoverIdsRef.current.add(note.id);
        const version =
          note.updatedAtMs && Number.isFinite(note.updatedAtMs)
            ? String(Math.floor(note.updatedAtMs))
            : '0';
        updates[note.id] =
          staticCoverPath(note.id, staticPreviews) ||
          `/api/preview-image?noteId=${encodeURIComponent(note.id)}&page=1&v=${encodeURIComponent(version)}`;
      }
      if (Object.keys(updates).length > 0) {
        setResolvedCovers((prev) => ({ ...prev, ...updates }));
      }
    }

    loadRealCovers();
    return () => {
      cancelled = true;
    };
  }, [liveNotes, resolvedCovers]);

  const displayedNotes = useMemo(() => {
    // Never stand in sample products for the real catalog: if the catalog cannot be
    // read, show the outage state instead of products a student could try to order.
    return liveNotes;
  }, [liveNotes]);

  useEffect(() => {
    displayedNotesRef.current = displayedNotes;
  }, [displayedNotes]);

  /** A shared short link names a code, not an id: resolve it once the catalog is here. */
  const shortNoteId = useMemo(() => {
    if (!initialUrlFilters.shortNote) return '';
    return findByCode(displayedNotes, initialUrlFilters.shortNote, (n) => n.id)?.id || '';
  }, [displayedNotes, initialUrlFilters.shortNote]);

  const resolvedQuizLessonId = useMemo(() => {
    if (initialUrlFilters.quizId) return initialUrlFilters.quizId;
    const sharedLessonCode =
      parseFilterShareCode(initialUrlFilters.shortShare)?.lessonCode || '';
    const wantedCode = initialUrlFilters.shortQuiz || sharedLessonCode;
    if (!wantedCode) return '';
    return findByCode(liveQuizLessons, wantedCode, (l) => l.id)?.id || '';
  }, [
    initialUrlFilters.quizId,
    initialUrlFilters.shortQuiz,
    initialUrlFilters.shortShare,
    liveQuizLessons,
  ]);

  const resolvedReadingLessonId = useMemo(() => {
    if (initialUrlFilters.readingId) return initialUrlFilters.readingId;
    if (!initialUrlFilters.shortReading) return '';
    return findByCode(liveSpeedReadingLessons, initialUrlFilters.shortReading, (l) => l.id)?.id || '';
  }, [initialUrlFilters.readingId, initialUrlFilters.shortReading, liveSpeedReadingLessons]);

  useEffect(() => {
    const wantedNoteId = initialUrlFilters.noteId || shortNoteId;
    if (loadingCatalog || initialNoteHandledRef.current || !wantedNoteId) return;
    const match = displayedNotes.find((n) => n.id === wantedNoteId);
    if (match) {
      initialNoteHandledRef.current = true;
      setPreviewNote(match);
    } else if (liveNotes.length > 0) {
      initialNoteHandledRef.current = true;
    }
  }, [loadingCatalog, displayedNotes, liveNotes.length, initialUrlFilters.noteId, shortNoteId]);

  useEffect(() => {
    if (typeof document === 'undefined' || loadingCatalog) return;
    const catalogNotes = displayedNotes
      .filter(
        (n) =>
          !n.isSample &&
          isGradeOpen(n.grade, settings) &&
          isNoteSemesterOpen(n.semester, settings) &&
          isSubjectOpen(n.subject, settings)
      )
      .slice(0, 40);

    if (catalogNotes.length === 0) return;

    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: `${settings.storeName || DEFAULT_STORE_SETTINGS.storeName} – قائمة المذكرات`,
      numberOfItems: catalogNotes.length,
      itemListElement: catalogNotes.map((note, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        item: {
          '@type': 'Product',
          name: note.title,
          description:
            note.description?.trim() ||
            `${note.title} – ${note.subject} – ${note.grade} (${note.pageCount} صفحة PDF)`,
          category: `${note.grade} / ${note.subject}${isNafisNote(note) ? ' / نافس' : ''}`,
          url: `${CANONICAL_STORE_ORIGIN}/?note=${encodeURIComponent(note.id)}`,
          offers: {
            '@type': 'Offer',
            price: String(note.price || 0),
            priceCurrency: 'SAR',
            availability: 'https://schema.org/InStock',
          },
        },
      })),
    };

    let scriptEl = document.getElementById('dynamic-catalog-jsonld') as HTMLScriptElement | null;
    if (!scriptEl) {
      scriptEl = document.createElement('script');
      scriptEl.id = 'dynamic-catalog-jsonld';
      scriptEl.type = 'application/ld+json';
      document.head.appendChild(scriptEl);
    }
    scriptEl.textContent = JSON.stringify(jsonLd);
  }, [displayedNotes, loadingCatalog, settings]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem('osama_store_cart_v1', JSON.stringify(cartNoteIds));
    } catch {
      // Ignore storage quota issues
    }
  }, [cartNoteIds]);

  const openPaidCatalogNotes = useMemo(() => {
    return displayedNotes.filter(
      (n) =>
        n.price > 0 &&
        isGradeOpen(n.grade, settings) &&
        isNoteSemesterOpen(n.semester, settings) &&
        isSubjectOpen(n.subject, settings)
    );
  }, [displayedNotes, settings]);

  const cartNotes = useMemo(() => {
    const byId = new Map(openPaidCatalogNotes.map((n) => [n.id, n]));
    return cartNoteIds
      .map((id) => byId.get(id))
      .filter((n): n is StudyNote => Boolean(n));
  }, [cartNoteIds, openPaidCatalogNotes]);

  const cartPricing = useMemo(
    () =>
      resolveCartPricingWithBundles(
        cartNotes,
        settings,
        openPaidCatalogNotes,
        liveBundles
      ),
    [cartNotes, settings, openPaidCatalogNotes, liveBundles]
  );

  const readyBundles = useMemo(() => {
    const cartSet = new Set(cartNoteIds);
    const notesById = new Map(openPaidCatalogNotes.map((n) => [n.id, n]));

    const matchesCurrentFilters = (note: StudyNote) => {
      if (onlyNafis && !isNafisNote(note)) {
        return false;
      }
      const noteSem = note.semester || 'both';
      if (selectedSemester !== 'all' && noteSem !== 'both' && noteSem !== selectedSemester) {
        return false;
      }
      const noteStage = getStageForGrade(note.grade);
      if (selectedStage !== 'all' && (!noteStage || noteStage.id !== selectedStage)) {
        return false;
      }
      if (selectedGrade !== 'الكل' && normalizeGradeLabel(note.grade) !== selectedGrade) {
        return false;
      }
      if (
        selectedSubject !== 'الكل' &&
        canonicalSubject(note.subject) !== canonicalSubject(selectedSubject)
      ) {
        return false;
      }
      return true;
    };

    if (onlyFree) return [];

    // Only show admin-created active bundles (no automatic grade bundles)
    return liveBundles
      .filter((b) => b.isActive !== false && (!onlyFeatured || Boolean(b.isFeatured)))
      .map((bundle) => {
        const resolved = (bundle.noteIds || [])
          .map((id) => notesById.get(id))
          .filter((n): n is StudyNote => Boolean(n));
        if (resolved.length < 2) return null;
        if (!resolved.some(matchesCurrentFilters)) return null;

        const pricing = calculateBundlePricing(
          bundle,
          resolved,
          settings,
          openPaidCatalogNotes
        );
        const allInCart = resolved.every((n) => cartSet.has(n.id));
        const totalPages = resolved.reduce((sum, n) => sum + (Number(n.pageCount) || 0), 0);
        const distinctStages = Array.from(
          new Set(
            resolved
              .map((n) => getStageForGrade(n.grade)?.label || '')
              .filter(Boolean)
          )
        );
        const stageLabel = distinctStages.length === 1 ? distinctStages[0] : 'باقة مخصصة';
        const subjectsPreview = Array.from(
          new Set(resolved.map((n) => n.subject.trim()).filter(Boolean))
        ).slice(0, 3);

        return {
          key: `custom_${bundle.id}`,
          title: bundle.title,
          subtitle: bundle.subtitle || '',
          notes: resolved,
          pricing,
          allInCart,
          totalPages,
          stageLabel,
          subjectsPreview,
          customBundle: bundle,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .sort((a, b) => Number(Boolean(b.customBundle?.isFeatured)) - Number(Boolean(a.customBundle?.isFeatured)));
  }, [
    liveBundles,
    openPaidCatalogNotes,
    selectedSemester,
    selectedStage,
    selectedGrade,
    selectedSubject,
    onlyFeatured,
    onlyNafis,
    onlyFree,
    cartNoteIds,
    settings,
  ]);

  const toggleCartNote = useCallback((note: StudyNote) => {
    if (note.price <= 0) return;
    setCartNoteIds((prev) =>
      prev.includes(note.id) ? prev.filter((id) => id !== note.id) : [...prev, note.id]
    );
  }, []);

  const openCartModal = useCallback(() => {
    setShowCartModal(true);
    commitStoreNav({ modal: 'cart' }, 'push');
  }, [commitStoreNav]);

  const closeCartModal = useCallback(() => {
    if (canPopCurrentHistory('cart')) {
      window.history.back();
    } else {
      setShowCartModal(false);
      commitStoreNav({ modal: 'none' }, 'replace');
    }
  }, [canPopCurrentHistory, commitStoreNav]);

  const openCodeModal = useCallback(
    (options?: { replaceCurrentModal?: boolean }) => {
      setShowCartModal(false);
      setShowCodeModal(true);
      setStoreCodeError('');
      setStoreUnlocked(null);
      commitStoreNav(
        { modal: 'code' },
        options?.replaceCurrentModal ? 'replace' : 'push'
      );
    },
    [commitStoreNav]
  );

  const closeCodeModal = useCallback(() => {
    if (canPopCurrentHistory('code')) {
      window.history.back();
    } else {
      setShowCodeModal(false);
      commitStoreNav({ modal: 'none' }, 'replace');
    }
  }, [canPopCurrentHistory, commitStoreNav]);

  const closeFreeDownloadModal = useCallback(() => {
    if (canPopCurrentHistory('freeDownload')) {
      window.history.back();
    } else {
      setFreeDownloadModal(null);
      commitStoreNav({ modal: 'none' }, 'replace');
    }
  }, [canPopCurrentHistory, commitStoreNav]);

  const addGradeNotesToCart = useCallback(
    (notesToAdd: StudyNote[]) => {
      const ids = notesToAdd.filter((n) => n.price > 0).map((n) => n.id);
      if (ids.length === 0) return;
      setCartNoteIds((prev) => Array.from(new Set([...prev, ...ids])));
      openCartModal();
    },
    [openCartModal]
  );

  const removeFromCart = useCallback((noteId: string) => {
    setCartNoteIds((prev) => prev.filter((id) => id !== noteId));
  }, []);

  const clearCart = useCallback(() => {
    setCartNoteIds([]);
  }, []);

  const visibleGrades = useMemo(() => {
    if (selectedStage === 'all') {
      return ALL_GRADES.filter((g) => isGradeOpen(g, settings));
    }
    const stageObj = EDUCATION_STAGES.find((s) => s.id === selectedStage);
    return stageObj ? stageObj.grades : [];
  }, [selectedStage, settings]);

  const availableSubjects = useMemo(() => {
    const collected: string[] = [];
    displayedNotes.forEach((note) => {
      const noteSem = note.semester || 'both';
      const matchesSemester =
        selectedSemester === 'all' || noteSem === 'both' || noteSem === selectedSemester;
      const noteStage = getStageForGrade(note.grade);
      const matchesStage =
        selectedStage === 'all' || (noteStage && noteStage.id === selectedStage);
      const matchesGrade =
        selectedGrade === 'الكل' || normalizeGradeLabel(note.grade) === selectedGrade;
      if (matchesSemester && matchesStage && matchesGrade && note.subject.trim()) {
        collected.push(note.subject.trim());
      }
    });
    // One chip per subject however it is spelled, and the chip keeps the spelling the
    // student is already filtering by so the selection stays visible.
    const byKey = new Map<string, string>();
    for (const item of [...collected, ...DEFAULT_SUBJECTS]) {
      const key = canonicalSubject(item);
      if (!key) continue;
      if (byKey.has(key)) continue;
      byKey.set(key, item);
    }
    const selectedKey = selectedSubject === 'الكل' ? '' : canonicalSubject(selectedSubject);
    if (selectedKey && byKey.has(selectedKey)) byKey.set(selectedKey, selectedSubject);
    return Array.from(byKey.values());
  }, [displayedNotes, selectedSemester, selectedStage, selectedGrade, selectedSubject]);

  const closedSelectionLabel = useMemo(() => {
    if (selectedSemester !== 'all' && !isSemesterOpen(selectedSemester, settings)) {
      const semObj = SEMESTERS.find((s) => s.id === selectedSemester);
      return `${semObj?.label || 'هذا الفصل الدراسي'} مغلق حالياً`;
    }
    if (selectedStage !== 'all' && !isStageOpen(selectedStage, settings)) {
      const stageObj = EDUCATION_STAGES.find((s) => s.id === selectedStage);
      return `${stageObj?.label || 'هذا القسم'} مغلق حالياً`;
    }
    if (selectedGrade !== 'الكل' && !isGradeOpen(selectedGrade, settings)) {
      return `${selectedGrade} مغلق حالياً`;
    }
    if (selectedSubject !== 'الكل' && !isSubjectOpen(selectedSubject, settings)) {
      return `مادة ${selectedSubject} مغلقة حالياً`;
    }
    return '';
  }, [selectedSemester, selectedStage, selectedGrade, selectedSubject, settings]);

  const isCurrentSelectionClosed = Boolean(closedSelectionLabel);

  const openFreeNotes = useMemo(() => {
    return displayedNotes.filter(
      (note) =>
        note.price === 0 &&
        isGradeOpen(note.grade, settings) &&
        isNoteSemesterOpen(note.semester, settings) &&
        isSubjectOpen(note.subject, settings)
    );
  }, [displayedNotes, settings]);

  const openFeaturedNotes = useMemo(() => {
    return displayedNotes.filter(
      (note) =>
        Boolean(note.isFeatured) &&
        isGradeOpen(note.grade, settings) &&
        isNoteSemesterOpen(note.semester, settings) &&
        isSubjectOpen(note.subject, settings)
    );
  }, [displayedNotes, settings]);

  const filteredNotes = useMemo(() => {
    if (isCurrentSelectionClosed) return [];

    const term = searchTerm.trim().toLowerCase();
    return displayedNotes
      .filter((note) => {
        if (!isGradeOpen(note.grade, settings)) return false;
        if (!isNoteSemesterOpen(note.semester, settings)) return false;
        if (!isSubjectOpen(note.subject, settings)) return false;
        if (onlyFeatured && !note.isFeatured) return false;
        if (onlyNafis && !isNafisNote(note)) return false;
        if (onlyFree && note.price !== 0) return false;

        const noteSem = note.semester || 'both';
        const matchesSemester =
          selectedSemester === 'all' || noteSem === 'both' || noteSem === selectedSemester;
        const noteStage = getStageForGrade(note.grade);
        const matchesStage =
          selectedStage === 'all' || (noteStage && noteStage.id === selectedStage);
        const matchesGrade =
          selectedGrade === 'الكل' || normalizeGradeLabel(note.grade) === selectedGrade;
        const matchesSubject =
          selectedSubject === 'الكل' ||
          canonicalSubject(note.subject) === canonicalSubject(selectedSubject);
        const matchesSearch =
          !term ||
          note.title.toLowerCase().includes(term) ||
          (note.description || '').toLowerCase().includes(term) ||
          note.subject.toLowerCase().includes(term) ||
          normalizeGradeLabel(note.grade).toLowerCase().includes(term);

        return (
          matchesSemester &&
          matchesStage &&
          matchesGrade &&
          matchesSubject &&
          matchesSearch
        );
      })
      .sort((a, b) => {
        const aTime = a.updatedAtMs || a.createdAtMs || 0;
        const bTime = b.updatedAtMs || b.createdAtMs || 0;

        if (sortBy === 'newest') {
          if (aTime !== bTime) return bTime - aTime;
        } else if (sortBy === 'priceAsc') {
          if (a.price !== b.price) return a.price - b.price;
        } else if (sortBy === 'priceDesc') {
          if (a.price !== b.price) return b.price - a.price;
        } else if (sortBy === 'freeFirst') {
          const aFree = a.price === 0 ? 1 : 0;
          const bFree = b.price === 0 ? 1 : 0;
          if (aFree !== bFree) return bFree - aFree;
        }

        const aFeat = a.isFeatured ? 1 : 0;
        const bFeat = b.isFeatured ? 1 : 0;
        if (aFeat !== bFeat) return bFeat - aFeat;
        const aFree = a.price === 0 ? 1 : 0;
        const bFree = b.price === 0 ? 1 : 0;
        if (aFree !== bFree) return bFree - aFree;
        return bTime - aTime;
      });
  }, [
    displayedNotes,
    selectedSemester,
    selectedStage,
    selectedGrade,
    selectedSubject,
    onlyFeatured,
    onlyNafis,
    onlyFree,
    searchTerm,
    sortBy,
    settings,
    isCurrentSelectionClosed,
  ]);

  const handleSemesterSelect = (semId: 'all' | 'first' | 'second') => {
    setSemesterTouched(true);
    setOnlyFeatured(false);
    setOnlyFree(false);
    setOnlyNafis(false);
    setSelectedSemester(semId);
    setSelectedSubject('الكل');
    commitStoreNav(
      { onlyFeatured: false, onlyFree: false, onlyNafis: false, semester: semId, subject: 'الكل' },
      'push'
    );
  };

  const handleStageSelect = (stageId: 'all' | StageId) => {
    setOnlyFeatured(false);
    setOnlyNafis(false);
    setOnlyFree(false);
    setSelectedStage(stageId);
    setSelectedGrade('الكل');
    setSelectedSubject('الكل');
    commitStoreNav(
      {
        onlyFeatured: false,
        onlyNafis: false,
        onlyFree: false,
        stage: stageId,
        grade: 'الكل',
        subject: 'الكل',
      },
      'push'
    );
  };

  const handleGradeSelect = (gradeValue: string) => {
    setOnlyFeatured(false);
    setOnlyNafis(false);
    setOnlyFree(false);
    setSelectedGrade(gradeValue);
    setSelectedSubject('الكل');
    const inferredStage =
      gradeValue !== 'الكل' && selectedStage === 'all'
        ? getStageForGrade(gradeValue)?.id
        : undefined;
    if (inferredStage) {
      setSelectedStage(inferredStage);
    }
    commitStoreNav(
      {
        onlyFeatured: false,
        onlyNafis: false,
        onlyFree: false,
        ...(inferredStage ? { stage: inferredStage } : {}),
        grade: gradeValue,
        subject: 'الكل',
      },
      'push'
    );
  };

  const handleSubjectSelect = (subjectValue: string) => {
    setOnlyFeatured(false);
    setSelectedSubject(subjectValue);
    commitStoreNav({ onlyFeatured: false, subject: subjectValue }, 'push');
  };

  const handleToggleFeatured = () => {
    const nextFeatured = !onlyFeatured;
    setOnlyNafis(false);
    setOnlyFree(false);
    setOnlyFeatured(nextFeatured);
    if (nextFeatured) {
      setSelectedSemester('all');
      setSelectedStage('all');
      setSelectedGrade('الكل');
      setSelectedSubject('الكل');
      commitStoreNav(
        {
          onlyFeatured: true,
          onlyNafis: false,
          onlyFree: false,
          semester: 'all',
          stage: 'all',
          grade: 'الكل',
          subject: 'الكل',
        },
        'push'
      );
    } else {
      commitStoreNav({ onlyFeatured: false }, 'push');
    }
  };

  const handleToggleNafis = () => {
    const nextNafis = !onlyNafis;
    setOnlyFeatured(false);
    setOnlyFree(false);
    setOnlyNafis(nextNafis);
    if (nextNafis) {
      setSelectedSemester('all');
      setSelectedStage('all');
      setSelectedGrade('الكل');
      setSelectedSubject('الكل');
      commitStoreNav(
        {
          onlyFeatured: false,
          onlyFree: false,
          onlyNafis: true,
          semester: 'all',
          stage: 'all',
          grade: 'الكل',
          subject: 'الكل',
        },
        'push'
      );
    } else {
      commitStoreNav({ onlyFeatured: false, onlyFree: false, onlyNafis: false }, 'push');
    }
  };

  const handleShowFreeOnly = () => {
    const nextFree = !onlyFree;
    setOnlyFeatured(false);
    setOnlyNafis(false);
    setOnlyFree(nextFree);
    if (nextFree) {
      setSelectedSemester('all');
      setSelectedStage('all');
      setSelectedGrade('الكل');
      setSelectedSubject('الكل');
      commitStoreNav(
        {
          onlyFeatured: false,
          onlyNafis: false,
          onlyFree: true,
          semester: 'all',
          stage: 'all',
          grade: 'الكل',
          subject: 'الكل',
        },
        'push'
      );
    } else {
      commitStoreNav({ onlyFeatured: false, onlyNafis: false, onlyFree: false }, 'push');
    }
  };

  const resetAllFilters = () => {
    setSelectedSemester('all');
    setSelectedStage('all');
    setSelectedGrade('الكل');
    setSelectedSubject('الكل');
    setOnlyFeatured(false);
    setOnlyNafis(false);
    setOnlyFree(false);
    setSearchTerm('');
    commitStoreNav(
      {
        semester: 'all',
        stage: 'all',
        grade: 'الكل',
        subject: 'الكل',
        onlyFeatured: false,
        onlyNafis: false,
        onlyFree: false,
      },
      'push'
    );
  };

  const handleSecretFooterTap = () => {
    const now = Date.now();
    if (now - secretTapRef.current.lastAt > 2000) {
      secretTapRef.current = { count: 1, lastAt: now };
    } else {
      const nextCount = secretTapRef.current.count + 1;
      secretTapRef.current = { count: nextCount, lastAt: now };
      if (nextCount >= 5) {
        secretTapRef.current = { count: 0, lastAt: 0 };
        openHiddenAdmin();
      }
    }
  };

  const handleOpenPreviewNote = useCallback(
    (note: StudyNote) => {
      setPreviewNote(note);
      commitStoreNav(
        {
          modal: 'preview',
          noteId: !note.isSample ? note.id : '',
        },
        'push'
      );
      if (!note.isSample && authReady) {
        void recordNoteView(note.id, user?.email);
      }
    },
    [authReady, commitStoreNav, user?.email]
  );

  const handleClosePreviewNote = useCallback(() => {
    if (canPopCurrentHistory('preview')) {
      window.history.back();
    } else {
      setPreviewNote(null);
      commitStoreNav({ modal: 'none', noteId: '' }, 'replace');
    }
  }, [canPopCurrentHistory, commitStoreNav]);

  const handleFreeDownload = async (note: StudyNote) => {
    if (downloadingNoteId) return;
    setDownloadingNoteId(note.id);
    setFreeDownloadModal(null);
    try {
      const result = await downloadFreeNote(note.id, note.title);
      if (result.downloadUrl) {
        setFreeDownloadModal({
          noteTitle: result.noteTitle,
          downloadUrl: result.downloadUrl,
        });
        commitStoreNav({ modal: 'freeDownload' }, 'push');
      }
    } catch (err) {
      setFreeDownloadModal({
        noteTitle: note.title,
        error: err instanceof Error ? err.message : 'تعذر تحميل المذكرة حالياً.',
      });
      commitStoreNav({ modal: 'freeDownload' }, 'push');
    } finally {
      setDownloadingNoteId(null);
    }
  };

  const directWaUrl = buildDirectWhatsAppUrl(settings);
  const displayWaNumber = formatWhatsAppDisplay(settings.whatsappNumber);
  const tiktokHandleClean = settings.tiktokHandle.replace(/^@/, '').trim();
  const tiktokUrl = tiktokHandleClean
    ? `https://www.tiktok.com/@${encodeURIComponent(tiktokHandleClean)}`
    : '#catalog';

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-[#141413]">
      {viewMode === 'admin' ? (
        <main className="flex-1">
          <SellerDashboard
            user={user}
            authReady={authReady}
            settings={settings}
            onSettingsUpdated={(next) => setSettings(next)}
            onNotesChanged={fetchStoreData}
            onBundlesChanged={fetchStoreData}
            onQuizLessonsChanged={fetchStoreData}
            onPreviewNote={handleOpenPreviewNote}
            onOpenStorefront={returnToStorefront}
          />
        </main>
      ) : (
        <main className="flex-1">
          {!certStudioFocused &&
            !settings.isStoreClosed &&
            settings.promoBannerEnabled !== false &&
            (staticAnnouncements || (settings.promoBannerText || '')).trim().length > 0 &&
            dismissedPromoText !== (staticAnnouncements || settings.promoBannerText || '').trim() && (
              <PromoMarqueeBanner
                text={staticAnnouncements || settings.promoBannerText || ''}
                bannerStyle={settings.promoBannerStyle}
                onDismiss={() => {
                  const promoText = (staticAnnouncements || settings.promoBannerText || '').trim();
                  setDismissedPromoText(promoText);
                  try {
                    window.sessionStorage.setItem('osama_dismissed_promo_v1', promoText);
                  } catch {
                    // Ignore session storage errors
                  }
                }}
              />
            )}
          {notrackToast && (
            <div className="max-w-6xl mx-auto px-3 sm:px-6 pt-3">
              <div className="bg-[#0F5C4D] text-white text-xs font-semibold rounded-lg px-4 py-2 flex items-center justify-between gap-3">
                <span>تم استثناء هذا الجهاز من عداد الزيارات والمشاهدات بنجاح ✓</span>
                <button
                  type="button"
                  onClick={() => setNotrackToast(false)}
                  className="text-white/80 hover:text-white"
                  aria-label="إغلاق"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          {/* Simplified Identity Header Card */}
          <section
            className={`max-w-6xl mx-auto px-3 sm:px-6 pt-3 pb-3 ${certStudioFocused ? 'hidden' : ''}`}
          >
            <div className="bg-white/95 border border-[#E5E3DC]/90 shadow-[0_1px_3px_rgba(20,20,19,0.03)] rounded-xl px-3.5 sm:px-5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              {/* Row 1 on mobile: Brand (with emerald emblem) on right + Cart at far left */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between min-w-0">
                <div className="flex items-center gap-2.5 min-w-0 w-full sm:w-auto">
                  <div className="w-9 h-9 rounded-lg bg-[#0F5C4D] text-white flex items-center justify-center shrink-0 overflow-hidden border border-[#E5E3DC]/70">
                    {settings.appIconUrl?.trim() && !headerIconError ? (
                      <img
                        src={settings.appIconUrl.trim()}
                        alt={settings.storeName}
                        onError={() => setHeaderIconError(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <BookOpen className="w-4 h-4" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h1 className="text-base sm:text-xl font-extrabold text-[#141413] leading-tight break-words">
                      {settings.storeName}
                    </h1>
                    {settings.tagline && (
                      <p className="text-[10.5px] sm:text-xs text-[#5C5A54] mt-0.5 leading-snug break-words">
                        {settings.tagline}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={cycleThemeMode}
                    aria-label={`تبديل المظهر — الحالي: ${THEME_META[themeMode].hint}`}
                    title={`المظهر الحالي: ${THEME_META[themeMode].hint} — اضغط للتبديل`}
                    className="theme-toggle shrink-0"
                  >
                    {themeMode === 'day' && <Sun className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                    {themeMode === 'night' && <Moon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                    {themeMode === 'calm' && <Leaf className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                    <span className="hidden sm:inline">{THEME_META[themeMode].label}</span>
                  </button>
                {!settings.isStoreClosed && (
                  <button
                    type="button"
                    onClick={openCartModal}
                    className="md:hidden relative inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC]/80 hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <ShoppingCart className="w-4 h-4 text-[#0F5C4D]" />
                    <span>السلة</span>
                    {cartNotes.length > 0 && (
                      <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 bg-[#C81E1E] text-white text-[10px] font-bold rounded-full font-mono-num">
                        {cartNotes.length}
                      </span>
                    )}
                  </button>
                )}
                </div>
              </div>

              {/* Row 2 on mobile / Left cluster on desktop: WhatsApp + TikTok + Install App, Lock, and Desktop Cart at far left */}
              <div className="flex items-center justify-between md:justify-end gap-1.5 sm:gap-2 shrink-0">
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-wrap">
                  <a
                    href={directWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] sm:text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span dir="ltr" className="font-mono-num">
                      {displayWaNumber}
                    </span>
                  </a>
                  {settings.tiktokHandle && (
                    <a
                      href={tiktokUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      dir="ltr"
                      className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-[11px] sm:text-xs font-semibold rounded-lg transition-colors whitespace-nowrap min-w-0 max-w-[140px] sm:max-w-none"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        aria-hidden="true"
                        className="w-3.5 h-3.5 shrink-0"
                      >
                        <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.29 0 .58.04.86.13V9.4a6.33 6.33 0 0 0-.86-.06A6.34 6.34 0 0 0 3 15.67 6.34 6.34 0 0 0 9.34 22a6.34 6.34 0 0 0 6.34-6.33V8.72a8.18 8.18 0 0 0 4.78 1.53V6.81a4.83 4.83 0 0 1-.87-.12Z" />
                      </svg>
                      <span className="truncate">
                        {settings.tiktokHandle.startsWith('@')
                          ? settings.tiktokHandle
                          : `@${settings.tiktokHandle}`}
                      </span>
                    </a>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={openHiddenAdmin}
                    title="دخول الإدارة"
                    aria-label="دخول الإدارة"
                    className="p-1.5 sm:p-2 text-[#8E8B82] hover:text-[#141413] hover:bg-[#FAF9F6] border border-transparent hover:border-[#E5E3DC] rounded-lg transition-colors shrink-0"
                  >
                    <Lock className="w-4 h-4" />
                  </button>
                  {!settings.isStoreClosed && (
                    <button
                      type="button"
                      onClick={openCartModal}
                      className="hidden md:inline-flex relative items-center gap-1.5 px-3.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC]/80 hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <ShoppingCart className="w-4 h-4 text-[#0F5C4D]" />
                      <span>السلة</span>
                      {cartNotes.length > 0 && (
                        <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 bg-[#C81E1E] text-white text-[10px] font-bold rounded-full font-mono-num">
                          {cartNotes.length}
                        </span>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Whole-Store Closed Gate OR Compact Catalog */}
          {settings.isStoreClosed ? (
            <section className="max-w-6xl mx-auto px-3 sm:px-6 pb-12 pt-4">
              <div className="bg-white border border-[#E5E3DC] rounded-xl p-8 sm:p-10 text-center max-w-md mx-auto space-y-4">
                <div className="w-12 h-12 rounded-full bg-[#F2EFE9] text-[#141413] flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5" />
                </div>
                <h2 className="text-lg font-extrabold text-[#141413]">
                  الموقع مغلق مؤقتاً
                </h2>
                <p className="text-xs sm:text-sm text-[#5C5A54] leading-relaxed">
                  {settings.closedStoreMessage || DEFAULT_STORE_SETTINGS.closedStoreMessage}
                </p>
                <a
                  href={directWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>التواصل عبر واتساب</span>
                </a>
              </div>
            </section>
          ) : (
            <div className="space-y-4">
              {/* Compact Store Section Switcher: Study Notes vs Electronic Questions */}
              <div className="max-w-6xl mx-auto px-3 sm:px-6">
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#F2EFE9] border border-[#E5E3DC] rounded-xl w-full sm:flex sm:items-center">
                  <button
                    type="button"
                    onClick={() => changeStoreSection('notes')}
                    className={`inline-flex flex-1 min-w-0 items-center justify-center gap-1 px-1.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                      storeSection === 'notes'
                        ? 'bg-white text-[#141413] shadow-sm'
                        : 'text-[#5C5A54] hover:text-[#141413]'
                    }`}
                  >
                    <BookOpen className="hidden sm:block w-3.5 h-3.5 shrink-0 text-[#0F5C4D]" />
                    <span className="sm:hidden">المذكرات</span>
                    <span className="hidden sm:inline">المذكرات الدراسية</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => changeStoreSection('quiz')}
                    className={`inline-flex flex-1 min-w-0 items-center justify-center gap-1 px-1.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                      storeSection === 'quiz'
                        ? 'bg-white text-[#141413] shadow-sm'
                        : 'text-[#5C5A54] hover:text-[#141413]'
                    }`}
                  >
                    {settings.isQuizClosed ? (
                      <Lock className="hidden sm:block w-3.5 h-3.5 shrink-0 text-[#8E8B82]" />
                    ) : (
                      <ClipboardCheck className="hidden sm:block w-3.5 h-3.5 shrink-0 text-[#0F5C4D]" />
                    )}
                    <span className="sm:hidden">الأسئلة</span>
                    <span className="hidden sm:inline">الأسئلة الإلكترونية</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => changeStoreSection('speed')}
                    className={`inline-flex flex-1 min-w-0 items-center justify-center gap-1 px-1.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                      storeSection === 'speed'
                        ? 'bg-white text-[#141413] shadow-sm'
                        : 'text-[#5C5A54] hover:text-[#141413]'
                    }`}
                  >
                    {settings.isSpeedReadingClosed ? (
                      <Lock className="hidden sm:block w-3.5 h-3.5 shrink-0 text-[#8E8B82]" />
                    ) : (
                      <Gauge className="hidden sm:block w-3.5 h-3.5 shrink-0 text-[#0F5C4D]" />
                    )}
                    <span className="sm:hidden">القراءة</span>
                    <span className="hidden sm:inline">القراءة السريعة</span>
                  </button>

                </div>
              </div>

              {storeSection === 'certificates' ? (
                certificatesClosed ? (
                  <section className="max-w-xl mx-auto px-3 sm:px-6 pb-10">
                    <div className="bg-white border border-[#E5E3DC] rounded-2xl p-8 text-center space-y-3.5">
                      <div className="w-11 h-11 rounded-full bg-[#F2EFE9] text-[#141413] flex items-center justify-center mx-auto">
                        <Lock className="w-5 h-5" />
                      </div>
                      <h2 className="text-base font-extrabold text-[#141413]">
                        قسم شهادات التقدير مغلق مؤقتاً
                      </h2>
                      <p className="text-xs sm:text-sm text-[#5C5A54] leading-relaxed">
                        {CERTIFICATES_CLOSED_MESSAGE}
                      </p>
                      <button
                        type="button"
                        onClick={() => changeStoreSection('notes')}
                        className="px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
                      >
                        العودة إلى المذكرات الدراسية
                      </button>
                    </div>
                  </section>
                ) : (
                  <CertificatesSection
                    onStudioChange={setCertStudioOpen}
                    onRequestExit={() => changeStoreSection('notes')}
                  />
                )
              ) : storeSection === 'quiz' || storeSection === 'speed' ? (
                storeSection === 'quiz' && settings.isQuizClosed ? (
                  <section className="max-w-xl mx-auto px-3 sm:px-6 pb-10">
                    <div className="bg-white border border-[#E5E3DC] rounded-2xl p-8 text-center space-y-3.5">
                      <div className="w-11 h-11 rounded-full bg-[#F2EFE9] text-[#141413] flex items-center justify-center mx-auto">
                        <Lock className="w-5 h-5" />
                      </div>
                      <h2 className="text-base font-extrabold text-[#141413]">
                        قسم الأسئلة الإلكترونية مغلق مؤقتاً
                      </h2>
                      <p className="text-xs sm:text-sm text-[#5C5A54] leading-relaxed">
                        {settings.closedQuizMessage || DEFAULT_STORE_SETTINGS.closedQuizMessage}
                      </p>
                      <button
                        type="button"
                        onClick={() => changeStoreSection('notes')}
                        className="px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
                      >
                        العودة إلى المذكرات الدراسية
                      </button>
                    </div>
                  </section>
                ) : !quizSettingsReady ? (
                  <p role="status" className="mx-auto max-w-xl px-3 text-sm text-[#5C5A54]">جارٍ التحقق من توفر بقية الأسئلة...</p>
                ) : (
                  <ElectronicQuizSection
                    initialSubTab={storeSection === 'speed' ? 'speed' : 'quiz'}
                    lessons={liveQuizLessons}
                    speedReadingLessons={liveSpeedReadingLessons}
                    notes={liveNotes}
                    currency={settings.currency}
                    loading={loadingQuizLessons && liveQuizLessons.length === 0}
                    speedReadingLoading={loadingSpeedReading && liveSpeedReadingLessons.length === 0}
                    isSpeedReadingClosed={Boolean(settings.isSpeedReadingClosed)}
                    closedSpeedReadingMessage={settings.closedSpeedReadingMessage}
                    storeName={settings.storeName}
                    tiktokHandle={settings.tiktokHandle}
                    whatsappNumber={settings.whatsappNumber}
                    logoUrl={settings.appIconUrl}
                    initialQuizLessonId={resolvedQuizLessonId}
                    initialReadingLessonId={resolvedReadingLessonId}
                    initialSemester={selectedSemester === 'all' ? undefined : selectedSemester}
                    initialGrade={selectedGrade === 'الكل' ? undefined : selectedGrade}
                    initialSubject={selectedSubject === 'الكل' ? undefined : selectedSubject}
                    onOpenNotePreview={handleOpenPreviewNote}
                    onBrowseSubjectNotes={(targetGrade, targetSubject) => {
                      const stageMatch = getStageForGrade(targetGrade);
                      setOnlyFeatured(false);
                      setOnlyNafis(false);
                      setOnlyFree(false);
                      setSelectedSemester('all');
                      setSelectedStage(stageMatch ? stageMatch.id : 'all');
                      setSelectedGrade(normalizeGradeLabel(targetGrade));
                      setSelectedSubject(targetSubject || 'الكل');
                      changeStoreSection('notes');
                      if (typeof window !== 'undefined') {
                        const params = new URLSearchParams(window.location.search);
                        params.delete('quiz');
                        params.delete('reading');
                        const nextSearch = params.toString();
                        window.history.replaceState(
                          null,
                          '',
                          `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`
                        );
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }
                    }}
                    onBackToNotes={() => changeStoreSection('notes')}
                  />
                )
              ) : (
                <section id="catalog" className="max-w-6xl mx-auto px-3 sm:px-6 pb-10">
                  {/* Parent-friendly Grade & Subject Filter Card */}
                  <div className="mb-4 space-y-2.5">
                    <CatalogFilterBar
                      settings={settings}
                      selectedSemester={selectedSemester}
                      selectedStage={selectedStage}
                      selectedGrade={selectedGrade}
                      selectedSubject={selectedSubject}
                      onlyFeatured={onlyFeatured}
                      onlyNafis={onlyNafis}
                      onlyFree={onlyFree}
                      hasFeaturedNotes={openFeaturedNotes.length > 0}
                      freeNotesCount={openFreeNotes.length}
                      visibleGrades={visibleGrades}
                      availableSubjects={availableSubjects}
                      onResetAll={resetAllFilters}
                      onSelectSemester={handleSemesterSelect}
                      onSelectStage={handleStageSelect}
                      onSelectGrade={handleGradeSelect}
                      onSelectSubject={handleSubjectSelect}
                      onToggleFeatured={handleToggleFeatured}
                      onToggleNafis={handleToggleNafis}
                      onToggleFree={handleShowFreeOnly}
                      searchTerm={searchTerm}
                      onSearchChange={setSearchTerm}
                      onOpenCodeModal={openCodeModal}
                      sortValue={sortBy}
                      onSortChange={(value) => setSortBy(value as NoteSortOption)}
                    />


                {(() => {
                  const selectedGradePaidNotes =
                    selectedGrade !== 'الكل' && !isCurrentSelectionClosed
                      ? openPaidCatalogNotes.filter(
                          (n) => normalizeGradeLabel(n.grade) === selectedGrade
                        )
                      : [];
                  const hasGradePackAction = selectedGradePaidNotes.length >= 2;
                  if (cartNotes.length === 0 && !hasGradePackAction) return null;

                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#0F5C4D] font-semibold">
                      <div className="flex flex-wrap items-center gap-2">
                        {hasGradePackAction && (
                          <button
                            type="button"
                            onClick={() => addGradeNotesToCart(selectedGradePaidNotes)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0F5C4D]/10 hover:bg-[#0F5C4D]/15 text-[#0F5C4D] rounded-md transition-colors whitespace-nowrap"
                          >
                            <ShoppingCart className="w-3 h-3" />
                            <span>
                              أضف كل مذكرات {selectedGrade} للسلة ({selectedGradePaidNotes.length})
                            </span>
                          </button>
                        )}
                      </div>
                      {cartNotes.length > 0 && (
                        <button
                          type="button"
                          onClick={openCartModal}
                          className="inline-flex items-center gap-1.5 text-[#0F5C4D] hover:text-[#0A4237] underline shrink-0"
                        >
                          <span className="font-mono-num">
                            السلة ({cartNotes.length}) · {cartPricing.finalTotal} {settings.currency}
                            {cartPricing.totalSavings > 0
                              ? ` — وفّرت ${cartPricing.totalSavings} ${settings.currency}`
                              : ''}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Simple Single-Action Free Trial Strip */}
              {!isCurrentSelectionClosed &&
                !loadingCatalog &&
                openFreeNotes.length > 0 &&
                (() => {
                  const trialNote =
                    openFreeNotes.find(
                      (n) =>
                        (selectedGrade === 'الكل' ||
                          normalizeGradeLabel(n.grade) === selectedGrade) &&
                        (selectedStage === 'all' ||
                          getStageForGrade(n.grade)?.id === selectedStage)
                    ) ?? openFreeNotes[0];
                  const canTrialDirectDownload = Boolean(
                    trialNote.freeDownloadUrl || trialNote.hasDriveSource
                  );

                  return (
                    <div className="mb-3 bg-white border border-[#E5E3DC] rounded-lg px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => handleOpenPreviewNote(trialNote)}
                        className="flex items-center gap-1.5 min-w-0 text-right group"
                      >
                        <span className="text-[11px] font-extrabold text-[#0F5C4D] whitespace-nowrap shrink-0">
                          تجربة مجانية:
                        </span>
                        <span className="text-[11px] sm:text-xs font-semibold text-[#141413] group-hover:text-[#0F5C4D] truncate">
                          {trialNote.title}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          canTrialDirectDownload
                            ? handleFreeDownload(trialNote)
                            : handleOpenPreviewNote(trialNote)
                        }
                        disabled={downloadingNoteId === trialNote.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        {downloadingNoteId === trialNote.id ? (
                          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                        ) : (
                          <Download className="w-3 h-3 shrink-0" />
                        )}
                        <span>
                          {downloadingNoteId === trialNote.id
                            ? 'جارٍ...'
                            : canTrialDirectDownload
                            ? 'تحميل مجاني'
                            : 'تصفّح'}
                        </span>
                      </button>
                    </div>
                  );
                })()}

              {/* Closed Semester / Stage / Grade / Subject Gate */}
              {isCurrentSelectionClosed ? (
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-8 text-center max-w-md mx-auto">
                  <div className="w-10 h-10 rounded-full bg-[#F2EFE9] text-[#141413] flex items-center justify-center mx-auto mb-3">
                    <Lock className="w-4 h-4" />
                  </div>
                  <h2 className="text-base font-bold text-[#141413] mb-1.5">
                    {closedSelectionLabel}
                  </h2>
                  <p className="text-xs text-[#5C5A54] mb-4">
                    {settings.closedStageMessage || DEFAULT_STORE_SETTINGS.closedStageMessage}
                  </p>
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
                  >
                    عرض الأقسام المفتوحة
                  </button>
                </div>
              ) : loadingCatalog && liveNotes.length === 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div
                      key={i}
                      className="bg-white border border-[#E5E3DC] rounded-lg p-2.5 h-64 animate-pulse"
                    />
                  ))}
                </div>
              ) : displayedNotes.length === 0 ? (
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-8 text-center space-y-2">
                  <p className="text-sm font-bold text-[#141413]">
                    المذكرات راجعة قريباً بإذن الله
                  </p>
                  <p className="text-xs text-[#5C5A54]">
                    نحدّث المكتبة الآن. تقدر تتواصل معنا على واتساب لأي طلب مستعجل.
                  </p>
                </div>
              ) : filteredNotes.length === 0 ? (
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-8 text-center">
                  <p className="text-sm font-bold text-[#141413] mb-2">
                    لا توجد مذكرات متاحة وفق هذا الاختيار حالياً
                  </p>
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="px-4 py-2 bg-[#0F5C4D] text-white text-xs font-semibold rounded-lg hover:bg-[#0A4237] transition-colors"
                  >
                    عرض جميع المذكرات
                  </button>
                </div>
              ) : (
              <>
                {onlyFeatured && (
                  <div className="mb-3 flex items-center justify-between gap-2 px-1 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-[#141413]">
                      <Star className="w-4 h-4 fill-amber-500 text-amber-500 shrink-0" />
                      <span>المذكرات الأكثر طلباً</span>
                      <span className="text-[#5C5A54] font-normal font-mono-num">
                        ({filteredNotes.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOnlyFeatured(false);
                        commitStoreNav({ onlyFeatured: false }, 'push');
                      }}
                      className="text-[11px] font-semibold text-[#0F5C4D] hover:underline whitespace-nowrap shrink-0"
                    >
                      عرض كل المذكرات
                    </button>
                  </div>
                )}
                {onlyNafis && (
                  <div className="mb-3 flex items-center justify-between gap-2 px-1 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-[#141413]">
                      <Award className="w-4 h-4 text-[#0F5C4D] shrink-0" />
                      <span>ملفات الاختبارات الوطنية (نافس)</span>
                      <span className="text-[#5C5A54] font-normal font-mono-num">
                        ({filteredNotes.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOnlyNafis(false);
                        commitStoreNav({ onlyNafis: false }, 'push');
                      }}
                      className="text-[11px] font-semibold text-[#0F5C4D] hover:underline whitespace-nowrap shrink-0"
                    >
                      عرض كل المذكرات
                    </button>
                  </div>
                )}
                {onlyFree && (
                  <div className="mb-3 flex items-center justify-between gap-2 px-1 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-[#141413]">
                      <Download className="w-4 h-4 text-[#0F5C4D] shrink-0" />
                      <span>الملفات المجانية للتحميل المباشر</span>
                      <span className="text-[#5C5A54] font-normal font-mono-num">
                        ({filteredNotes.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOnlyFree(false);
                        commitStoreNav({ onlyFree: false }, 'push');
                      }}
                      className="text-[11px] font-semibold text-[#0F5C4D] hover:underline whitespace-nowrap shrink-0"
                    >
                      عرض كل المذكرات
                    </button>
                  </div>
                )}
              {/* Slim Results Counter, Bundles Jump & Sort Strip */}
              <div className="mb-3 flex items-center justify-between gap-2 px-0.5 text-[11px] sm:text-xs text-[#5C5A54]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono-num whitespace-nowrap">
                    عرض <strong className="text-[#141413]">{filteredNotes.length}</strong>{' '}
                    {filteredNotes.length === 1
                      ? 'مذكرة'
                      : filteredNotes.length <= 10
                      ? 'مذكرات'
                      : 'مذكرة'}
                  </span>
                  {readyBundles.length > 0 && !searchTerm.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        document
                          .getElementById('ready-bundles')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="inline-flex items-center gap-1 font-bold text-[#0F5C4D] hover:underline whitespace-nowrap shrink-0"
                    >
                      <span>الباقات ({readyBundles.length})</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Compact Mini Note Cards Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                {filteredNotes.map((note) => {
                  const isInCart = cartNotes.some((c) => c.id === note.id);
                  const hasDiscount =
                    typeof note.originalPrice === 'number' && note.originalPrice > note.price;
                  const discountPct = hasDiscount
                    ? Math.round(
                        ((note.originalPrice! - note.price) / note.originalPrice!) * 100
                      )
                    : 0;
                  const displayCover = getNoteDisplayCover(note, resolvedCovers);
                  const previewLabel = getCardPreviewLabel(note);
                  const canDownloadFree =
                    note.price === 0 && Boolean(note.freeDownloadUrl || note.hasDriveSource);
                  const isUpdated = isRecentlyUpdatedNote(note);

                  return (
                    <article
                      key={note.id}
                      className={`group bg-white rounded-lg overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm border ${
                        note.isFeatured
                          ? 'border-amber-300/80 hover:border-amber-400'
                          : 'border-[#E5E3DC]/90 hover:border-[#D5D2C8]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenPreviewNote(note)}
                        className={`relative h-36 sm:h-40 w-full p-2.5 sm:p-3 overflow-hidden flex items-center justify-center focus:outline-none ${
                          note.isFeatured ? 'bg-[#FDFBF4]' : 'bg-[#F2EFE9]'
                        }`}
                      >
                        <img
                          src={displayCover}
                          alt={note.title}
                          referrerPolicy="no-referrer"
                          draggable={false}
                          className="w-auto max-w-full h-full object-contain rounded-[3px] border border-[#E5E3DC]/90 bg-white booklet-cover-shadow transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                        {note.price === 0 ? (
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 bg-[#0F5C4D] text-white text-[10px] font-bold rounded">
                            مجاني
                          </span>
                        ) : hasDiscount && discountPct > 0 ? (
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 bg-[#0F5C4D] text-white text-[10px] font-bold rounded font-mono-num">
                            -{discountPct}%
                          </span>
                        ) : isNafisNote(note) ? (
                          <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#141413]/90 text-white text-[10px] font-bold rounded">
                            <Award className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                            <span>نافس</span>
                          </span>
                        ) : null}
                        {note.isFeatured && (
                          <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 bg-white/95 border border-amber-300 text-[#141413] text-[10px] font-bold rounded shadow-xs">
                            <Star className="w-3 h-3 fill-amber-500 text-amber-500 shrink-0" />
                            <span>الأكثر طلباً</span>
                          </span>
                        )}
                      </button>

                      <div className="p-2.5 sm:p-3 flex-1 flex flex-col">
                        <div className="text-[10px] sm:text-[11px] text-[#5C5A54] truncate mb-1">
                          {normalizeGradeLabel(note.grade)} · {note.subject}
                          {note.semester === 'first'
                            ? ' · الفصل الأول'
                            : note.semester === 'second'
                            ? ' · الفصل الثاني'
                            : ''}
                          {isNafisNote(note) ? ' · نافس' : ''}
                        </div>

                        <h2 className="text-xs sm:text-[13px] font-bold text-[#141413] leading-snug line-clamp-2 mb-1">
                          {note.title}
                        </h2>

                        {note.description?.trim() && (
                          <p className="text-[11px] text-[#5C5A54] leading-snug line-clamp-2 mb-2">
                            {note.description.trim()}
                          </p>
                        )}

                        <div className="mt-auto pt-2 border-t border-[#E5E3DC] space-y-1.5">
                          <div className="flex items-baseline justify-between gap-1">
                            {note.price === 0 ? (
                              <div className="flex items-baseline gap-1.5 flex-wrap">
                                <span className="text-sm font-extrabold text-[#0F5C4D]">
                                  مجانية
                                </span>
                                {hasDiscount && (
                                  <span className="text-[11px] text-[#8E8B82] line-through font-mono-num">
                                    {note.originalPrice} {settings.currency}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-baseline gap-1.5 flex-wrap">
                                <span className="text-sm font-extrabold text-[#141413] font-mono-num">
                                  {note.price} {settings.currency}
                                </span>
                                {hasDiscount && (
                                  <span className="text-[11px] text-[#8E8B82] line-through font-mono-num">
                                    {note.originalPrice} {settings.currency}
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="flex items-center gap-1.5 shrink-0">
                              {isUpdated && (
                                <span
                                  title="محدثة للمنهج الحالي"
                                  className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0F5C4D]"
                                >
                                  <span
                                    aria-hidden="true"
                                    className="w-1.5 h-1.5 rounded-full bg-[#0F5C4D]"
                                  />
                                  <span>محدّثة</span>
                                </span>
                              )}
                              <span className="text-[10px] text-[#5C5A54] font-mono-num">
                                {note.pageCount} ص
                              </span>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenPreviewNote(note)}
                              className={`w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                                note.price === 0 && !canDownloadFree
                                  ? 'bg-[#0F5C4D] hover:bg-[#0A4237] text-white'
                                  : 'bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413]'
                              }`}
                            >
                              <Eye className="w-3.5 h-3.5 shrink-0" />
                              <span>{previewLabel}</span>
                            </button>

                            {canDownloadFree ? (
                              <button
                                type="button"
                                onClick={() => handleFreeDownload(note)}
                                disabled={downloadingNoteId === note.id}
                                className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap"
                              >
                                {downloadingNoteId === note.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                ) : (
                                  <Download className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span>
                                  {downloadingNoteId === note.id
                                    ? 'جارٍ التحميل...'
                                    : 'تحميل مجاني'}
                                </span>
                              </button>
                            ) : note.price > 0 ? (
                              <button
                                type="button"
                                onClick={() => toggleCartNote(note)}
                                className={`w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap ${
                                  isInCart
                                    ? 'bg-[#0F5C4D]/10 border-[#0F5C4D] text-[#0F5C4D]'
                                    : 'bg-[#0F5C4D] border-[#0F5C4D] hover:bg-[#0A4237] text-white'
                                }`}
                              >
                                {isInCart ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 shrink-0" />
                                    <span>في السلة</span>
                                  </>
                                ) : (
                                  <>
                                    <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                                    <span>أضف للسلة</span>
                                  </>
                                )}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
              </>
            )}

              {/* Compact Ready-Made & Custom Discounted Bundles Showcase */}
              {!isCurrentSelectionClosed &&
                !loadingCatalog &&
                !searchTerm.trim() &&
                readyBundles.length > 0 && (
                  <div
                    id="ready-bundles"
                    className="mt-7 pt-5 border-t border-[#E5E3DC] space-y-3 scroll-mt-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-1.5 px-0.5">
                      <div>
                        <span className="block text-[11px] font-bold text-[#0F5C4D]">
                          توفير أكبر عند طلب باقة متكاملة
                        </span>
                        <h2 className="text-base font-extrabold text-[#141413]">
                          الباقات المخفضة
                        </h2>
                      </div>
                      <p className="text-[11px] text-[#5C5A54]">
                        أسعار مخفضة عند الإضافة للسلة أو الطلب عبر واتساب
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                      {readyBundles.map((bundle) => {
                        const coverSamples = bundle.notes.slice(0, 3);
                        const bundleWaUrl = buildWhatsAppCartUrl(
                          bundle.notes,
                          settings,
                          openPaidCatalogNotes,
                          bundle.customBundle,
                          liveBundles
                        );

                        return (
                          <article
                            key={bundle.key}
                            className={`group bg-white rounded-xl overflow-hidden flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm border ${
                              bundle.customBundle?.isFeatured
                                ? 'border-amber-300/80 hover:border-amber-400'
                                : 'border-[#E5E3DC]/90 hover:border-[#0F5C4D]/40'
                            }`}
                          >
                            {/* Visual Cover Stack Header */}
                            <div
                              className={`border-b border-[#E5E3DC]/80 px-2.5 sm:px-3.5 pt-2 sm:pt-3 pb-2.5 ${
                                bundle.customBundle?.isFeatured ? 'bg-[#FDFBF4]' : 'bg-[#F2EFE9]/75'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1 mb-2">
                                <span className="text-[10px] sm:text-[11px] font-semibold text-[#5C5A54] truncate font-mono-num">
                                  {bundle.notes.length} مذكرات
                                  {bundle.totalPages > 0 ? (
                                    <span className="hidden sm:inline"> · {bundle.totalPages} صفحة</span>
                                  ) : null}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  {bundle.customBundle?.isFeatured && (
                                    <Star
                                      aria-label="الأكثر طلباً"
                                      className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-amber-500 text-amber-500 shrink-0"
                                    />
                                  )}
                                  {bundle.pricing.bundleDiscountPercent > 0 && (
                                    <span className="px-1.5 py-0.5 bg-[#0F5C4D] text-white text-[9px] sm:text-[10px] font-bold rounded font-mono-num">
                                      خصم {bundle.pricing.bundleDiscountPercent}%
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="relative h-14 sm:h-20 flex items-center justify-center">
                                {coverSamples.map((sampleNote, idx) => {
                                  const coverSrc = getNoteDisplayCover(sampleNote, resolvedCovers);
                                  let posClass = 'z-20 scale-100';
                                  if (coverSamples.length === 2) {
                                    posClass =
                                      idx === 0
                                        ? '-translate-x-3.5 sm:-translate-x-4 -rotate-6 z-10 scale-95 group-hover:-translate-x-5'
                                        : 'translate-x-3.5 sm:translate-x-4 rotate-3 z-20 scale-100 group-hover:translate-x-5';
                                  } else if (coverSamples.length >= 3) {
                                    if (idx === 0) {
                                      posClass =
                                        '-translate-x-5 sm:-translate-x-7 -rotate-8 z-10 scale-90 opacity-95 group-hover:-translate-x-8';
                                    } else if (idx === 1) {
                                      posClass = 'z-20 scale-105 shadow-sm';
                                    } else {
                                      posClass =
                                        'translate-x-5 sm:translate-x-7 rotate-8 z-10 scale-90 opacity-95 group-hover:translate-x-8';
                                    }
                                  }

                                  return (
                                    <button
                                      key={sampleNote.id}
                                      type="button"
                                      onClick={() => handleOpenPreviewNote(sampleNote)}
                                      title={`معاينة ${sampleNote.title}`}
                                      className={`absolute w-10 h-14 sm:w-14 sm:h-20 rounded border border-[#E5E3DC] bg-white p-0.5 shadow-xs overflow-hidden transition-transform duration-200 focus:outline-none ${posClass}`}
                                    >
                                      <img
                                        src={coverSrc}
                                        alt={sampleNote.title}
                                        referrerPolicy="no-referrer"
                                        draggable={false}
                                        className="w-full h-full object-cover rounded-[2px]"
                                      />
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Body: Title + Clean Checklist */}
                            <div className="p-2.5 sm:p-3.5 flex-1 flex flex-col gap-1.5 sm:gap-2">
                              <div>
                                {bundle.stageLabel && (
                                  <span className="block text-[10px] font-semibold text-[#0F5C4D] truncate mb-0.5">
                                    {bundle.stageLabel}
                                  </span>
                                )}
                                <h3 className="text-xs sm:text-sm font-extrabold text-[#141413] leading-snug line-clamp-2 sm:line-clamp-1">
                                  {bundle.title}
                                </h3>
                                <p className="hidden sm:block text-[11px] text-[#5C5A54] line-clamp-1 mt-0.5">
                                  {bundle.subtitle
                                    ? bundle.subtitle
                                    : bundle.subjectsPreview.length > 0
                                    ? bundle.subjectsPreview.join(' · ')
                                    : 'مجموعة مذكرات PDF'}
                                </p>
                              </div>

                              <div className="bg-[#FAF9F6] rounded-lg px-2 sm:px-2.5 py-1.5 sm:py-2 space-y-1 flex-1">
                                {bundle.notes.slice(0, 3).map((itemNote) => (
                                  <button
                                    key={itemNote.id}
                                    type="button"
                                    onClick={() => handleOpenPreviewNote(itemNote)}
                                    className="w-full flex items-center justify-between gap-1.5 text-right hover:text-[#0F5C4D] transition-colors group/item"
                                  >
                                    <span className="flex items-center gap-1 min-w-0">
                                      <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-[#0F5C4D] shrink-0" />
                                      <span className="text-[10px] sm:text-[11px] font-medium text-[#141413] group-hover/item:text-[#0F5C4D] truncate">
                                        {itemNote.title}
                                      </span>
                                    </span>
                                    <span className="hidden sm:inline text-[10px] text-[#5C5A54] font-mono-num shrink-0">
                                      {itemNote.price} {settings.currency}
                                    </span>
                                  </button>
                                ))}
                                {bundle.notes.length > 3 && (
                                  <div className="pt-0.5 text-[9px] sm:text-[10px] font-semibold text-[#0F5C4D] font-mono-num">
                                    +{bundle.notes.length - 3} مذكرات أخرى
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Pricing & Actions */}
                            <div className="px-2.5 sm:px-3.5 pb-2.5 sm:pb-3.5 pt-2 border-t border-[#E5E3DC] space-y-2">
                              <div className="flex items-baseline justify-between gap-1 flex-wrap">
                                <div className="flex items-baseline gap-1 font-mono-num">
                                  <span className="text-sm sm:text-base font-extrabold text-[#0F5C4D]">
                                    {bundle.pricing.finalTotal} {settings.currency}
                                  </span>
                                  {bundle.pricing.originalSum > bundle.pricing.finalTotal && (
                                    <span className="text-[10px] sm:text-[11px] text-[#8E8B82] line-through">
                                      {bundle.pricing.originalSum}
                                    </span>
                                  )}
                                </div>
                                {bundle.pricing.totalSavings > 0 && (
                                  <span className="text-[9px] sm:text-[10px] font-bold text-[#0F5C4D] font-mono-num shrink-0">
                                    وفّر {bundle.pricing.totalSavings}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1 sm:gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (bundle.allInCart) {
                                      openCartModal();
                                    } else {
                                      addGradeNotesToCart(bundle.notes);
                                    }
                                  }}
                                  className={`flex-1 inline-flex items-center justify-center gap-1 px-2 sm:px-3 py-1.5 text-[10px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap min-w-0 ${
                                    bundle.allInCart
                                      ? 'bg-[#0F5C4D]/10 text-[#0F5C4D] border border-[#0F5C4D]/30 hover:bg-[#0F5C4D]/15'
                                      : 'bg-[#0F5C4D] hover:bg-[#0A4237] text-white'
                                  }`}
                                >
                                  {bundle.allInCart ? (
                                    <>
                                      <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                                      <span className="truncate">في السلة</span>
                                    </>
                                  ) : (
                                    <>
                                      <ShoppingCart className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                                      <span className="truncate">أضف للسلة</span>
                                    </>
                                  )}
                                </button>

                                <a
                                  href={bundleWaUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center justify-center gap-1 px-2 sm:px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-[10px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0"
                                >
                                  <MessageCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#0F5C4D] shrink-0" />
                                  <span className="hidden sm:inline">طلب سريع</span>
                                  <span className="sm:hidden">طلب</span>
                                </a>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}
                </section>
              )}
            </div>
          )}
        </main>
      )}

      {/* Floating, draggable "طريقة الدخول لبنك الأسئلة" video tile */}
      {viewMode === 'store' && <HowToVideoCard hidden={howtoFloatHidden} />}

      {/* Store Mission Note */}
      <footer className="border-t border-[#E5E3DC]/80">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3.5 text-center">
          <p
            onClick={handleSecretFooterTap}
            className="text-[11px] sm:text-xs text-[#5C5A54] select-none cursor-default truncate"
          >
            هدفنا تبسيط المذاكرة ومساعدة الطالب على التفوق.
          </p>
        </div>
      </footer>

      {/* Dedicated Bottom App Install Box */}
      {viewMode === 'store' && (
        <PWAInstallBottomBox
          appIconUrl={settings.appIconUrl}
          officialOrigin={CANONICAL_STORE_ORIGIN}
          extraBottomPadding={
            !settings.isStoreClosed &&
            cartNotes.length > 0 &&
            !showCartModal &&
            !previewNote &&
            !showCodeModal &&
            !freeDownloadModal
          }
        />
      )}

      {/* Floating certificates button: the section is a temporary offer, so it is
          reached from a moving button instead of a tab. Dismissing it lasts for this
          visit only; the owner can hide it for good from the dashboard. */}
      {viewMode === 'store' &&
        storeSection !== 'certificates' &&
        !certificatesFloatHidden &&
        !certificatesFloatDismissed && (
          <div
            className={`fixed z-40 print:hidden ${
              certificatesDrag.style.left === undefined
                ? 'bottom-24 left-3 sm:bottom-6 sm:left-6'
                : ''
            }`}
            style={certificatesDrag.style}
          >
            <div className="relative">
              <button
                type="button"
                data-float-key="osama_cert_float_pos_v1"
                onPointerDown={certificatesDrag.handlePointerDown}
                onPointerMove={certificatesDrag.handlePointerMove}
                onPointerUp={certificatesDrag.handlePointerUp}
                onPointerCancel={certificatesDrag.handlePointerUp}
                onClick={() => {
                  if (certificatesDrag.wasDragged()) return;
                  changeStoreSection('certificates');
                }}
                style={{ touchAction: 'none' }}
                className={`inline-flex items-center gap-2 pr-3.5 pl-3 py-2.5 rounded-full bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-extrabold shadow-[0_6px_20px_rgba(15,92,77,0.35)] border border-[#0A4237]/40 select-none transition-[background-color,transform,box-shadow] duration-150 ${
                  certificatesDrag.dragging
                    ? 'scale-105 shadow-[0_10px_28px_rgba(15,92,77,0.45)] cursor-grabbing'
                    : 'cursor-grab active:scale-95'
                }`}
              >
                <Award className="w-4 h-4 shrink-0" />
                <span>شهادات تقدير</span>
                {certificatesClosed && <Lock className="w-3.5 h-3.5 shrink-0 opacity-80" />}
              </button>
              <button
                type="button"
                onClick={() => setCertificatesFloatDismissed(true)}
                aria-label="إخفاء زر الشهادات"
                className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-white border border-[#E5E3DC] text-[#5C5A54] shadow flex items-center justify-center"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

      {/* Slim Floating Mobile Bottom Cart Bar */}
      {viewMode === 'store' &&
        !settings.isStoreClosed &&
        cartNotes.length > 0 &&
        !showCartModal &&
        !previewNote &&
        !showCodeModal &&
        !freeDownloadModal && (
          <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-sm border-t border-[#E5E3DC] shadow-[0_-4px_16px_rgba(20,20,19,0.08)] px-3 py-2">
            <div className="max-w-6xl mx-auto flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#141413] leading-tight">
                    <span className="font-mono-num">{cartNotes.length}</span>
                    <span>{cartNotes.length === 1 ? 'مذكرة' : 'مذكرات'}</span>
                    <span className="text-[#8E8B82]">·</span>
                    <span className="text-[#0F5C4D] font-mono-num">
                      {cartPricing.finalTotal} {settings.currency}
                    </span>
                  </div>
                  {cartPricing.totalSavings > 0 && (
                    <div className="text-[10px] font-semibold text-[#0F5C4D] truncate font-mono-num">
                      وفّرت {cartPricing.totalSavings} {settings.currency}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={openCartModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <span>عرض السلة</span>
              </button>
            </div>
          </div>
        )}

      {/* Protected Full-Image 7-Page Flipbook Modal */}
      {previewNote && (
        <FlipbookViewerModal
          note={previewNote}
          settings={settings}
          isInCart={cartNotes.some((c) => c.id === previewNote.id)}
          onToggleCart={toggleCartNote}
          onClose={handleClosePreviewNote}
        />
      )}

      {/* Simple Post-Transfer Download Code Modal (supports single note OR multi-book bundle) */}
      {showCodeModal && (
        <div
          className="fixed inset-0 z-50 bg-[#141413]/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="تحميل المذكرة بالكود"
        >
          <div className="bg-white border border-[#E5E3DC] rounded-xl w-full max-w-md p-6 shadow-xl relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={closeCodeModal}
              aria-label="إغلاق"
              className="absolute left-4 top-4 p-1.5 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-11 h-11 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto mb-3">
              {storeUnlocked ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <KeyRound className="w-5 h-5" />
              )}
            </div>

            <h2 className="text-base font-extrabold text-[#141413] text-center mb-1">
              {storeUnlocked
                ? storeUnlocked.buyerLabel
                  ? `شكراً لك يا ${storeUnlocked.buyerLabel}`
                  : `شكراً لثقتك في ${settings.storeName}`
                : 'تحميل المذكرات بالكود'}
            </h2>
            <p className="text-xs text-[#5C5A54] text-center mb-4">
              {storeUnlocked
                ? storeUnlocked.noteTitle
                : 'أدخل الكود الذي أرسله لك أستاذ أسامة بعد تأكيد التحويل'}
            </p>

            {storeUnlocked ? (
              <div className="space-y-3">
                <div className="bg-[#0F5C4D]/10 border border-[#0F5C4D]/25 rounded-xl p-3.5 text-center space-y-1">
                  <p className="text-xs font-extrabold text-[#0F5C4D]">
                    {storeUnlocked.buyerLabel
                      ? `نقدّر ثقتك في ${settings.storeName} يا ${storeUnlocked.buyerLabel}، ونتمنى لك دوام التفوّق والنجاح.`
                      : `نقدّر ثقتك في ${settings.storeName}، ونتمنى لك دوام التفوّق والنجاح.`}
                  </p>
                  <p className="text-[11px] font-semibold text-[#0A4237]">
                    {storeUnlocked.isBundle
                      ? storeUnlocked.downloadedDirectly
                        ? 'تم تنزيل جميع ملفات الباقة على جهازك بنجاح، وتوقف الكود تلقائياً.'
                        : 'تم تفعيل كود الباقة. تابع تنزيل الملفات من القائمة أدناه:'
                      : storeUnlocked.downloadedDirectly
                      ? 'تم تنزيل ملف PDF على جهازك بنجاح، وتوقف الكود تلقائياً.'
                      : 'تم التحقق وتوقف الكود تلقائياً. اضغط الزر أدناه لبدء تحميل الملف.'}
                  </p>
                </div>

                {storeUnlocked.isBundle && storeUnlocked.bundleItems && (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {storeUnlocked.bundleItems.map((item) => (
                      <div
                        key={`${item.noteId}-${item.index}`}
                        className="flex items-center justify-between gap-2 p-2.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[#141413] truncate">
                            {item.noteTitle}
                          </div>
                          {item.error && (
                            <div className="text-[11px] text-red-700 mt-0.5">{item.error}</div>
                          )}
                        </div>
                        {item.status === 'done' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 bg-[#0F5C4D]/10 text-[#0F5C4D] text-[11px] font-semibold rounded-md shrink-0">
                            <Check className="w-3 h-3" />
                            تم التنزيل
                          </span>
                        ) : item.status === 'redirect' && item.downloadUrl ? (
                          <a
                            href={item.downloadUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] font-semibold rounded-md shrink-0"
                          >
                            <Download className="w-3 h-3" />
                            <span>تنزيل PDF</span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled={retryingBundleIdx === item.index}
                            onClick={async () => {
                              setRetryingBundleIdx(item.index);
                              try {
                                const retried = await redeemBundleSingleItem(
                                  storeCodeInput,
                                  item.index,
                                  item.noteId,
                                  item.noteTitle
                                );
                                setStoreUnlocked((prev) => {
                                  if (!prev?.bundleItems) return prev;
                                  const nextItems = prev.bundleItems.map((it) =>
                                    it.index === item.index ? retried : it
                                  );
                                  return {
                                    ...prev,
                                    bundleItems: nextItems,
                                    downloadedDirectly: nextItems.every(
                                      (it) => it.downloadedDirectly
                                    ),
                                  };
                                });
                              } finally {
                                setRetryingBundleIdx(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#141413] hover:bg-[#0F5C4D] disabled:opacity-60 text-white text-[11px] font-semibold rounded-md shrink-0"
                          >
                            {retryingBundleIdx === item.index ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            <span>إعادة المحاولة</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {storeUnlocked.downloadUrl && !storeUnlocked.isBundle && (
                  <a
                    href={storeUnlocked.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>تحميل PDF الآن</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setStoreUnlocked(null);
                    setStoreCodeInput('');
                  }}
                  className="w-full px-4 py-2 text-xs font-semibold text-[#5C5A54] hover:text-[#141413]"
                >
                  إدخال كود آخر
                </button>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setStoreCodeError('');
                  setRedeemingStoreCode(true);
                  try {
                    const result = await redeemDownloadCode(storeCodeInput);
                    setStoreUnlocked(result);
                  } catch (err) {
                    setStoreCodeError(
                      err instanceof Error
                        ? err.message
                        : 'كود التحميل غير صحيح أو منتهي الصلاحية.'
                    );
                  } finally {
                    setRedeemingStoreCode(false);
                  }
                }}
                className="space-y-3"
              >
                <input
                  type="text"
                  dir="ltr"
                  required
                  autoFocus
                  value={storeCodeInput}
                  onChange={(e) => setStoreCodeInput(e.target.value)}
                  placeholder="K7M9-P4X2"
                  className="w-full px-3.5 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-sm font-mono-num text-center tracking-widest uppercase focus:outline-none focus:border-[#0F5C4D]"
                />
                {storeCodeError && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-2.5 text-center">
                    {storeCodeError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={redeemingStoreCode}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  {redeemingStoreCode ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>{redeemingStoreCode ? 'جارٍ التحقق...' : 'تأكيد وتحميل الملف'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Large Free PDF Fallback / Error Modal */}
      {freeDownloadModal && (
        <div
          className="fixed inset-0 z-50 bg-[#141413]/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="تحميل المذكرة المجانية"
        >
          <div className="bg-white border border-[#E5E3DC] rounded-xl w-full max-w-sm p-6 shadow-xl relative text-center">
            <button
              type="button"
              onClick={closeFreeDownloadModal}
              aria-label="إغلاق"
              className="absolute left-4 top-4 p-1.5 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-11 h-11 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto mb-3">
              <Download className="w-5 h-5" />
            </div>

            <h2 className="text-base font-bold text-[#141413] mb-1">
              {freeDownloadModal.noteTitle}
            </h2>

            {freeDownloadModal.error ? (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mt-3">
                {freeDownloadModal.error}
              </p>
            ) : freeDownloadModal.downloadUrl ? (
              <div className="space-y-3 mt-3">
                <p className="text-xs text-[#5C5A54]">
                  تم تجهيز الملف، اضغط الزر أدناه لتنزيل PDF على جهازك:
                </p>
                <a
                  href={freeDownloadModal.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={closeFreeDownloadModal}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>تنزيل PDF الآن</span>
                </a>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Shopping Cart Modal */}
      {showCartModal && (
        <div
          className="fixed inset-0 z-50 bg-[#141413]/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="سلة المشتريات"
        >
          <div className="bg-white border border-[#E5E3DC] rounded-xl w-full max-w-lg p-5 sm:p-6 shadow-xl relative max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E3DC]">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center">
                  <ShoppingCart className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#141413]">سلة المشتريات</h2>
                  <p className="text-[11px] text-[#5C5A54]">
                    {getStorePromoHeadline(settings) ||
                      'أرسل طلبك دفعة واحدة لتستلم كود تحميل واحد لجميع المذكرات'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeCartModal}
                aria-label="إغلاق السلة"
                className="p-1.5 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Simple Purchase Method Inside Cart */}
            <div className="mt-2.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg px-3 py-2 text-[11px] text-[#5C5A54] flex items-center justify-center flex-wrap gap-x-1.5 gap-y-1 text-center">
              <span className="font-bold text-[#141413]">طريقة الشراء:</span>
              <span>١. أضف المذكرات</span>
              <span aria-hidden="true">←</span>
              <span>٢. أرسل الطلب واتساب</span>
              <span aria-hidden="true">←</span>
              <button
                type="button"
                onClick={() => openCodeModal({ replaceCurrentModal: true })}
                className="font-bold text-[#0F5C4D] hover:underline"
              >
                ٣. أدخل الكود وحمّل PDF
              </button>
            </div>

            {cartNotes.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <ShoppingCart className="w-9 h-9 text-[#8E8B82] mx-auto" />
                <p className="text-sm font-bold text-[#141413]">السلة فارغة حالياً</p>
                <p className="text-xs text-[#5C5A54]">
                  {getStorePromoHeadline(settings)
                    ? `اضغط «أضف للسلة» على المذكرات التي تريدها (${getStorePromoHeadline(settings)}).`
                    : 'اضغط «أضف للسلة» على المذكرات التي تريدها ثم أرسل الطلب عبر واتساب.'}
                </p>
                <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={closeCartModal}
                    className="px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
                  >
                    تصفح المذكرات
                  </button>
                  <button
                    type="button"
                    onClick={() => openCodeModal({ replaceCurrentModal: true })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#0F5C4D]" />
                    <span>لدي كود تحميل</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
                  {cartPricing.upsellHint && (
                    <div
                      className={`rounded-lg px-3 py-2.5 text-xs border space-y-1.5 ${
                        cartPricing.hasBundleDiscount
                          ? 'bg-[#0F5C4D]/10 border-[#0F5C4D]/25 text-[#0F5C4D]'
                          : 'bg-amber-50 border-amber-200/80 text-amber-900'
                      }`}
                    >
                      <div className="font-bold text-center">{cartPricing.upsellHint}</div>
                      <div className="w-full h-1.5 bg-white/80 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            cartPricing.hasBundleDiscount ? 'bg-[#0F5C4D]' : 'bg-amber-500'
                          }`}
                          style={{ width: `${cartPricing.progressPercent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {cartNotes.map((item) => {
                    const thumb =
                      resolvedCovers[item.id] ||
                      (item.coverUrl && !isLegacyPresetCover(item.coverUrl) ? item.coverUrl : '') ||
                      item.samplePages?.[0] ||
                      item.coverUrl ||
                      COVER_PRESETS[0].url;
                    const itemDiscount =
                      typeof item.originalPrice === 'number' && item.originalPrice > item.price;

                    return (
                      <div
                        key={item.id}
                        className="flex items-center gap-3 p-2.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg"
                      >
                        <img
                          src={thumb}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-11 h-14 object-cover rounded border border-[#E5E3DC] bg-white shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[#141413] truncate">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[#5C5A54] truncate mt-0.5">
                            {normalizeGradeLabel(item.grade)} · {item.subject}
                          </div>
                          <div className="flex items-baseline gap-1.5 mt-1">
                            <span className="text-xs font-extrabold text-[#0F5C4D] font-mono-num">
                              {item.price} {settings.currency}
                            </span>
                            {itemDiscount && (
                              <span className="text-[11px] text-[#8E8B82] line-through font-mono-num">
                                {item.originalPrice} {settings.currency}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFromCart(item.id)}
                          aria-label={`حذف ${item.title} من السلة`}
                          className="p-1.5 text-[#8E8B82] hover:text-red-700 hover:bg-red-50 rounded-md transition-colors shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-[#E5E3DC] space-y-3">
                  <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-[#5C5A54]">
                      <span>عدد المذكرات</span>
                      <span className="font-bold text-[#141413] font-mono-num">
                        {cartPricing.itemCount}
                      </span>
                    </div>
                    {cartPricing.hasItemDiscounts && (
                      <div className="flex items-center justify-between text-[#5C5A54]">
                        <span>الإجمالي قبل الخصم</span>
                        <span className="line-through font-mono-num text-[#8E8B82]">
                          {cartPricing.originalSum} {settings.currency}
                        </span>
                      </div>
                    )}
                    {cartPricing.hasBundleDiscount && (
                      <>
                        <div className="flex items-center justify-between text-[#5C5A54]">
                          <span>مجموع أسعار المذكرات</span>
                          <span className="font-mono-num text-[#141413]">
                            {cartPricing.catalogSum} {settings.currency}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[#0F5C4D] font-bold">
                          <span>{cartPricing.bundleDiscountLabel}</span>
                          <span className="font-mono-num">
                            -{cartPricing.bundleDiscountAmount} {settings.currency}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="flex items-center justify-between text-sm font-extrabold text-[#141413] pt-1 border-t border-[#E5E3DC]">
                      <span>الإجمالي النهائي</span>
                      <span className="text-[#0F5C4D] font-mono-num">
                        {cartPricing.finalTotal} {settings.currency}
                      </span>
                    </div>
                    {cartPricing.totalSavings > 0 && (
                      <div className="flex items-center justify-between text-xs font-bold text-[#0F5C4D]">
                        <span>إجمالي التوفير في السلة</span>
                        <span className="font-mono-num">
                          وفّرت {cartPricing.totalSavings} {settings.currency}
                        </span>
                      </div>
                    )}
                  </div>

                  <a
                    href={buildWhatsAppCartUrl(
                      cartNotes,
                      settings,
                      openPaidCatalogNotes,
                      null,
                      liveBundles
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>إرسال الطلب عبر واتساب ({cartNotes.length})</span>
                  </a>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openCodeModal({ replaceCurrentModal: true })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#0F5C4D]" />
                      <span>لدي كود تحميل</span>
                    </button>
                    <button
                      type="button"
                      onClick={clearCart}
                      className="px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      إفراغ السلة
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StorefrontApp />
    </ErrorBoundary>
  );
}
