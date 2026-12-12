import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  Eye,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  Search,
  ShoppingCart,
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
  query,
  where,
} from 'firebase/firestore';
import { ADMIN_EMAIL, auth, db, handleFirestoreError, OperationType, testConnection } from './lib/firebase';
import {
  checkAndApplyNotrackParam,
  recordNoteView,
  recordStoreVisit,
  setDeviceExcludedFromAnalytics,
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
  buildWhatsAppUrl,
  calculateCartPricing,
  formatWhatsAppDisplay,
  getStorePromoHeadline,
} from './lib/whatsapp';
import { SAMPLE_NOTES } from './data/sampleNotes';
import {
  ALL_GRADES,
  COVER_PRESETS,
  DEFAULT_STORE_SETTINGS,
  DEFAULT_SUBJECTS,
  EDUCATION_STAGES,
  getStageForGrade,
  isGradeOpen,
  isNoteSemesterOpen,
  isSemesterOpen,
  isStageOpen,
  isSubjectOpen,
  normalizeGradeLabel,
  SEMESTERS,
  type StageId,
  type StoreSettings,
  type StudyNote,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FlipbookViewerModal } from './components/FlipbookViewerModal';
import { PromoMarqueeBanner } from './components/PromoMarqueeBanner';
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

function StorefrontApp() {
  const [viewMode, setViewMode] = useState<'store' | 'admin'>(() =>
    isAdminRouteRequested() ? 'admin' : 'store'
  );
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [liveNotes, setLiveNotes] = useState<StudyNote[]>([]);
  const [resolvedCovers, setResolvedCovers] = useState<Record<string, string>>({});
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [selectedSemester, setSelectedSemester] = useState<'all' | 'first' | 'second'>('all');
  const [selectedStage, setSelectedStage] = useState<'all' | StageId>('all');
  const [selectedGrade, setSelectedGrade] = useState<string>('الكل');
  const [selectedSubject, setSelectedSubject] = useState<string>('الكل');
  const [searchTerm, setSearchTerm] = useState('');

  const [previewNote, setPreviewNote] = useState<StudyNote | null>(null);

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

  const [notrackToast, setNotrackToast] = useState(false);
  const [dismissedPromoText, setDismissedPromoText] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.sessionStorage.getItem('osama_dismissed_promo_v1') || '';
    } catch {
      return '';
    }
  });

  const openHiddenAdmin = useCallback(() => {
    setDeviceExcludedFromAnalytics(true);
    setViewMode('admin');
    if (typeof window !== 'undefined' && window.location.hash !== '#admin') {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#admin`);
    }
  }, []);

  const returnToStorefront = useCallback(() => {
    setViewMode('store');
    if (typeof window !== 'undefined' && window.location.hash === '#admin') {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
  }, []);

  useEffect(() => {
    document.title = settings.storeName || DEFAULT_STORE_SETTINGS.storeName;
  }, [settings.storeName]);

  useEffect(() => {
    if (checkAndApplyNotrackParam()) {
      setNotrackToast(true);
      const timer = setTimeout(() => setNotrackToast(false), 5000);
      return () => clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      if (currentUser?.email && currentUser.email.toLowerCase() === ADMIN_EMAIL) {
        setDeviceExcludedFromAnalytics(true);
      }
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
    const onHashChange = () => {
      if (isAdminRouteRequested()) {
        setDeviceExcludedFromAnalytics(true);
        setViewMode('admin');
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey || e.altKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setViewMode((prev) => {
          if (prev === 'admin') {
            window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
            return 'store';
          }
          setDeviceExcludedFromAnalytics(true);
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#admin`);
          return 'admin';
        });
      }
    };

    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const fetchStoreData = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const settingsSnap = await getDoc(doc(db, 'storeSettings', 'main'));
      if (settingsSnap.exists()) {
        setSettings({
          ...DEFAULT_STORE_SETTINGS,
          ...(settingsSnap.data() as Partial<StoreSettings>),
        });
      }
    } catch {
      // Fallback gracefully to defaults if settings doc is not yet created
    }

    try {
      const q = query(
        collection(db, 'notes'),
        where('isPublished', '==', true),
        limit(50)
      );
      const snap = await getDocs(q);
      const loaded = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StudyNote, 'id'>),
      }));
      setLiveNotes(loaded);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'notes');
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    fetchStoreData();
  }, [fetchStoreData]);

  // Automatically resolve the note's real Page 1 cover for any live note still storing a legacy preset cover
  useEffect(() => {
    let cancelled = false;
    const notesNeedingCover = liveNotes.filter(
      (n) => !n.isSample && isLegacyPresetCover(n.coverUrl) && !resolvedCovers[n.id]
    );
    if (notesNeedingCover.length === 0) return;

    async function loadRealCovers() {
      const updates: Record<string, string> = {};
      await Promise.all(
        notesNeedingCover.map(async (note) => {
          try {
            const p1Snap = await getDoc(doc(db, 'notes', note.id, 'previewPages', 'page_1'));
            if (p1Snap.exists()) {
              const p1 = p1Snap.data() as { imageDataUrl?: string };
              if (p1.imageDataUrl) {
                updates[note.id] = p1.imageDataUrl;
              }
            }
          } catch {
            // Keep graceful fallback
          }
        })
      );
      if (!cancelled && Object.keys(updates).length > 0) {
        setResolvedCovers((prev) => ({ ...prev, ...updates }));
      }
    }

    loadRealCovers();
    return () => {
      cancelled = true;
    };
  }, [liveNotes, resolvedCovers]);

  const displayedNotes = useMemo(() => {
    return liveNotes.length > 0 ? liveNotes : SAMPLE_NOTES;
  }, [liveNotes]);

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
    () => calculateCartPricing(cartNotes, settings, openPaidCatalogNotes),
    [cartNotes, settings, openPaidCatalogNotes]
  );

  const toggleCartNote = useCallback((note: StudyNote) => {
    if (note.price <= 0) return;
    setCartNoteIds((prev) =>
      prev.includes(note.id) ? prev.filter((id) => id !== note.id) : [...prev, note.id]
    );
  }, []);

  const addGradeNotesToCart = useCallback((notesToAdd: StudyNote[]) => {
    const ids = notesToAdd.filter((n) => n.price > 0).map((n) => n.id);
    if (ids.length === 0) return;
    setCartNoteIds((prev) => Array.from(new Set([...prev, ...ids])));
    setShowCartModal(true);
  }, []);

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
    const subjects = new Set<string>(DEFAULT_SUBJECTS);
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
        subjects.add(note.subject.trim());
      }
    });
    return Array.from(subjects);
  }, [displayedNotes, selectedSemester, selectedStage, selectedGrade]);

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

  const filteredNotes = useMemo(() => {
    if (isCurrentSelectionClosed) return [];

    const term = searchTerm.trim().toLowerCase();
    return displayedNotes.filter((note) => {
      if (!isGradeOpen(note.grade, settings)) return false;
      if (!isNoteSemesterOpen(note.semester, settings)) return false;
      if (!isSubjectOpen(note.subject, settings)) return false;

      const noteSem = note.semester || 'both';
      const matchesSemester =
        selectedSemester === 'all' || noteSem === 'both' || noteSem === selectedSemester;
      const noteStage = getStageForGrade(note.grade);
      const matchesStage =
        selectedStage === 'all' || (noteStage && noteStage.id === selectedStage);
      const matchesGrade =
        selectedGrade === 'الكل' || normalizeGradeLabel(note.grade) === selectedGrade;
      const matchesSubject =
        selectedSubject === 'الكل' || note.subject.trim() === selectedSubject;
      const matchesSearch =
        !term ||
        note.title.toLowerCase().includes(term) ||
        note.subject.toLowerCase().includes(term) ||
        normalizeGradeLabel(note.grade).toLowerCase().includes(term);

      return (
        matchesSemester &&
        matchesStage &&
        matchesGrade &&
        matchesSubject &&
        matchesSearch
      );
    });
  }, [
    displayedNotes,
    selectedSemester,
    selectedStage,
    selectedGrade,
    selectedSubject,
    searchTerm,
    settings,
    isCurrentSelectionClosed,
  ]);

  const handleSemesterSelect = (semId: 'all' | 'first' | 'second') => {
    setSelectedSemester(semId);
    setSelectedSubject('الكل');
  };

  const handleStageSelect = (stageId: 'all' | StageId) => {
    setSelectedStage(stageId);
    setSelectedGrade('الكل');
    setSelectedSubject('الكل');
  };

  const handleGradeSelect = (gradeValue: string) => {
    setSelectedGrade(gradeValue);
    setSelectedSubject('الكل');
  };

  const resetAllFilters = () => {
    setSelectedSemester('all');
    setSelectedStage('all');
    setSelectedGrade('الكل');
    setSelectedSubject('الكل');
    setSearchTerm('');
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
      if (!note.isSample && authReady) {
        void recordNoteView(note.id, user?.email);
      }
    },
    [authReady, user?.email]
  );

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
      }
    } catch (err) {
      setFreeDownloadModal({
        noteTitle: note.title,
        error: err instanceof Error ? err.message : 'تعذر تحميل المذكرة حالياً.',
      });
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
            onPreviewNote={(note) => setPreviewNote(note)}
            onOpenStorefront={returnToStorefront}
          />
        </main>
      ) : (
        <main className="flex-1">
          {!settings.isStoreClosed &&
            settings.promoBannerEnabled !== false &&
            (settings.promoBannerText || '').trim().length > 0 &&
            dismissedPromoText !== (settings.promoBannerText || '').trim() && (
              <PromoMarqueeBanner
                sticky
                text={settings.promoBannerText || ''}
                bannerStyle={settings.promoBannerStyle}
                onDismiss={() => {
                  const promoText = (settings.promoBannerText || '').trim();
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
          <section className="max-w-6xl mx-auto px-3 sm:px-6 pt-3 pb-3">
            <div className="bg-white border border-[#E5E3DC] rounded-xl px-3.5 sm:px-5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              {/* Row 1 on mobile: Brand (with red emblem) on right + Cart at far left */}
              <div className="flex items-center justify-between gap-2.5 min-w-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    aria-hidden="true"
                    className="w-9 h-9 rounded-lg bg-[#C81E1E] text-white flex items-center justify-center shrink-0"
                  >
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h1 className="text-base sm:text-xl font-extrabold text-[#141413] leading-tight truncate">
                      {settings.storeName}
                    </h1>
                    {settings.tagline && (
                      <p className="text-[11px] sm:text-xs text-[#5C5A54] mt-0.5 truncate">
                        {settings.tagline}
                      </p>
                    )}
                  </div>
                </div>

                {!settings.isStoreClosed && (
                  <button
                    type="button"
                    onClick={() => setShowCartModal(true)}
                    className="md:hidden relative inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <ShoppingCart className="w-4 h-4 text-[#C81E1E]" />
                    <span>السلة</span>
                    {cartNotes.length > 0 && (
                      <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 bg-[#C81E1E] text-white text-[10px] font-bold rounded-full font-mono-num">
                        {cartNotes.length}
                      </span>
                    )}
                  </button>
                )}
              </div>

              {/* Row 2 on mobile / Left cluster on desktop: WhatsApp + TikTok side by side, Lock, and Desktop Cart at far left */}
              <div className="flex items-center justify-between md:justify-end gap-1.5 sm:gap-2 shrink-0">
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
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
                      className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-[11px] sm:text-xs font-semibold rounded-lg transition-colors whitespace-nowrap min-w-0 max-w-[165px] sm:max-w-none"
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
                      onClick={() => setShowCartModal(true)}
                      className="hidden md:inline-flex relative items-center gap-1.5 px-3.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <ShoppingCart className="w-4 h-4 text-[#C81E1E]" />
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
            <section id="catalog" className="max-w-6xl mx-auto px-3 sm:px-6 pb-10">
              {/* Single-Row Compact Filter Bar + Utility Controls */}
              <div className="mb-4 space-y-2">
                <div className="bg-white border border-[#E5E3DC] rounded-xl p-1.5 sm:p-2 flex flex-col lg:flex-row lg:items-center gap-1.5 sm:gap-2">
                  {/* Single Row Cascading Dropdowns: Semester -> Stage -> Grade -> Subject */}
                  <div className="grid grid-cols-4 lg:flex lg:items-center gap-1.5 sm:gap-2 flex-1 min-w-0">
                    <div className="relative min-w-0 lg:w-36">
                      <select
                        aria-label="اختيار الفصل"
                        value={selectedSemester}
                        onChange={(e) =>
                          handleSemesterSelect(e.target.value as 'all' | 'first' | 'second')
                        }
                        className="w-full appearance-none pr-2 pl-5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-[11px] sm:text-xs font-semibold text-[#141413] truncate focus:outline-none focus:border-[#0F5C4D]"
                      >
                        <option value="all">كل الفصول</option>
                        {SEMESTERS.map((sem) => {
                          const open = isSemesterOpen(sem.id, settings);
                          const shortSem = sem.id === 'first' ? 'الفصل الأول' : 'الفصل الثاني';
                          return (
                            <option key={sem.id} value={sem.id}>
                              {shortSem}
                              {!open ? ' (مغلق)' : ''}
                            </option>
                          );
                        })}
                      </select>
                      <ChevronDown className="w-3 h-3 text-[#5C5A54] absolute left-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>

                    <div className="relative min-w-0 lg:w-36">
                      <select
                        aria-label="اختيار المرحلة"
                        value={selectedStage}
                        onChange={(e) => handleStageSelect(e.target.value as 'all' | StageId)}
                        className="w-full appearance-none pr-2 pl-5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-[11px] sm:text-xs font-semibold text-[#141413] truncate focus:outline-none focus:border-[#0F5C4D]"
                      >
                        <option value="all">كل المراحل</option>
                        {EDUCATION_STAGES.map((stage) => {
                          const open = isStageOpen(stage.id, settings);
                          const shortLabel =
                            stage.id === 'primary'
                              ? 'الابتدائية'
                              : stage.id === 'prep'
                              ? 'المتوسطة'
                              : stage.id === 'secondary'
                              ? 'الثانوية'
                              : stage.label;
                          return (
                            <option key={stage.id} value={stage.id}>
                              {shortLabel}
                              {!open ? ' (مغلق)' : ''}
                            </option>
                          );
                        })}
                      </select>
                      <ChevronDown className="w-3 h-3 text-[#5C5A54] absolute left-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>

                    <div className="relative min-w-0 lg:w-40">
                      <select
                        aria-label="اختيار الصف"
                        value={selectedGrade}
                        onChange={(e) => handleGradeSelect(e.target.value)}
                        className="w-full appearance-none pr-2 pl-5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-[11px] sm:text-xs font-semibold text-[#141413] truncate focus:outline-none focus:border-[#0F5C4D]"
                      >
                        <option value="الكل">
                          {selectedStage === 'staff' ? 'ملفات الكادر' : 'كل الصفوف'}
                        </option>
                        {visibleGrades.map((gradeItem) => {
                          const open = isGradeOpen(gradeItem, settings);
                          return (
                            <option key={gradeItem} value={gradeItem}>
                              {gradeItem}
                              {!open ? ' (مغلق)' : ''}
                            </option>
                          );
                        })}
                      </select>
                      <ChevronDown className="w-3 h-3 text-[#5C5A54] absolute left-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>

                    <div className="relative min-w-0 lg:w-36">
                      <select
                        aria-label="اختيار المادة"
                        value={selectedSubject}
                        onChange={(e) => setSelectedSubject(e.target.value)}
                        className="w-full appearance-none pr-2 pl-5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-[11px] sm:text-xs font-semibold text-[#141413] truncate focus:outline-none focus:border-[#0F5C4D]"
                      >
                        <option value="الكل">كل المواد</option>
                        {availableSubjects.map((subj) => {
                          const open = isSubjectOpen(subj, settings);
                          return (
                            <option key={subj} value={subj}>
                              {subj}
                              {!open ? ' (مغلق)' : ''}
                            </option>
                          );
                        })}
                      </select>
                      <ChevronDown className="w-3 h-3 text-[#5C5A54] absolute left-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {/* Desktop inline search + code */}
                  <div className="hidden lg:flex items-center gap-2 shrink-0">
                    <div className="relative w-48">
                      <Search className="w-3.5 h-3.5 text-[#5C5A54] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="بحث عن مذكرة..."
                        className="w-full pr-8 pl-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-xs text-[#141413] placeholder:text-[#8E8B82] focus:outline-none focus:border-[#0F5C4D]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCodeModal(true);
                        setStoreCodeError('');
                        setStoreUnlocked(null);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#0F5C4D]" />
                      <span>لدي كود تحميل</span>
                    </button>
                  </div>
                </div>

                {/* Mobile & Tablet compact Search + Download Code strip */}
                <div className="flex lg:hidden items-center gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-[#5C5A54] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="بحث عن مذكرة..."
                      className="w-full pr-8 pl-2.5 py-1.5 bg-white border border-[#E5E3DC] rounded-lg text-xs text-[#141413] placeholder:text-[#8E8B82] focus:outline-none focus:border-[#0F5C4D]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCodeModal(true);
                      setStoreCodeError('');
                      setStoreUnlocked(null);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#0F5C4D]" />
                    <span>لدي كود تحميل</span>
                  </button>
                </div>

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
                            className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#0F5C4D]/10 hover:bg-[#0F5C4D]/15 text-[#0F5C4D] rounded transition-colors"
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
                          onClick={() => setShowCartModal(true)}
                          className="underline hover:text-[#0A4237] shrink-0"
                        >
                          عرض السلة ({cartNotes.length})
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>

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
              /* Compact Mini Note Cards Grid */
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                {filteredNotes.map((note) => {
                  const noteWaUrl = buildWhatsAppUrl(note, settings);
                  const isInCart = cartNotes.some((c) => c.id === note.id);
                  const hasDiscount =
                    typeof note.originalPrice === 'number' && note.originalPrice > note.price;
                  const discountPct = hasDiscount
                    ? Math.round(
                        ((note.originalPrice! - note.price) / note.originalPrice!) * 100
                      )
                    : 0;
                  const displayCover =
                    resolvedCovers[note.id] ||
                    (note.coverUrl && !isLegacyPresetCover(note.coverUrl) ? note.coverUrl : '') ||
                    note.samplePages?.[0] ||
                    note.coverUrl ||
                    COVER_PRESETS[0].url;

                  return (
                    <article
                      key={note.id}
                      className="group bg-white border border-[#E5E3DC] rounded-lg overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-sm"
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenPreviewNote(note)}
                        className="relative h-36 sm:h-40 w-full bg-[#F2EFE9] p-1.5 overflow-hidden flex items-center justify-center focus:outline-none"
                      >
                        <img
                          src={displayCover}
                          alt={note.title}
                          referrerPolicy="no-referrer"
                          draggable={false}
                          className="w-full h-full object-contain rounded-sm transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                        {hasDiscount && discountPct > 0 && (
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 bg-[#0F5C4D] text-white text-[10px] font-bold rounded font-mono-num">
                            -{discountPct}%
                          </span>
                        )}
                      </button>

                      <div className="p-2.5 sm:p-3 flex-1 flex flex-col">
                        <div className="text-[10px] sm:text-[11px] text-[#5C5A54] truncate mb-1">
                          {normalizeGradeLabel(note.grade)} · {note.subject}
                        </div>

                        <h2 className="text-xs sm:text-[13px] font-bold text-[#141413] leading-snug line-clamp-2 mb-2 flex-1">
                          {note.title}
                        </h2>

                        <div className="pt-2 border-t border-[#E5E3DC] space-y-1.5">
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
                            <span className="text-[10px] text-[#5C5A54] font-mono-num shrink-0">
                              {note.pageCount} ص
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenPreviewNote(note)}
                              className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap"
                            >
                              <Eye className="w-3 h-3 shrink-0" />
                              <span>معاينة</span>
                            </button>

                            {note.price === 0 && (note.freeDownloadUrl || note.hasDriveSource) ? (
                              <button
                                type="button"
                                onClick={() => handleFreeDownload(note)}
                                disabled={downloadingNoteId === note.id}
                                className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap"
                              >
                                {downloadingNoteId === note.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                ) : (
                                  <Download className="w-3 h-3 shrink-0" />
                                )}
                                <span>{downloadingNoteId === note.id ? 'جارٍ التحميل' : 'تحميل'}</span>
                              </button>
                            ) : note.price === 0 ? (
                              <button
                                type="button"
                                onClick={() => handleOpenPreviewNote(note)}
                                className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap"
                              >
                                <Eye className="w-3 h-3 shrink-0" />
                                <span>فتح</span>
                              </button>
                            ) : (
                              <a
                                href={noteWaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap"
                              >
                                <MessageCircle className="w-3 h-3 shrink-0" />
                                <span>شراء مباشر</span>
                              </a>
                            )}
                          </div>

                          {note.price > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleCartNote(note)}
                              className={`w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-semibold rounded-md border transition-colors ${
                                isInCart
                                  ? 'bg-[#0F5C4D]/10 border-[#0F5C4D] text-[#0F5C4D]'
                                  : 'bg-[#FAF9F6] border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413]'
                              }`}
                            >
                              {isInCart ? (
                                <>
                                  <Check className="w-3 h-3 shrink-0" />
                                  <span>في السلة</span>
                                </>
                              ) : (
                                <>
                                  <ShoppingCart className="w-3 h-3 shrink-0" />
                                  <span>أضف للسلة</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            </section>
          )}
        </main>
      )}

      {/* Minimal Footer (Hidden Admin tap trigger on store title) */}
      <footer className="border-t border-[#E5E3DC] bg-white">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 flex items-center justify-between gap-4 text-xs text-[#5C5A54]">
          <span
            onClick={handleSecretFooterTap}
            className="select-none cursor-default"
          >
            {settings.storeName}
          </span>
          {settings.tiktokHandle && (
            <span dir="ltr" className="text-[#5C5A54]">
              {settings.tiktokHandle}
            </span>
          )}
        </div>
      </footer>

      {/* Protected Full-Image 7-Page Flipbook Modal */}
      {previewNote && (
        <FlipbookViewerModal
          note={previewNote}
          settings={settings}
          isInCart={cartNotes.some((c) => c.id === previewNote.id)}
          onToggleCart={toggleCartNote}
          onClose={() => setPreviewNote(null)}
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
              onClick={() => setShowCodeModal(false)}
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

            <h2 className="text-base font-bold text-[#141413] text-center mb-1">
              {storeUnlocked ? 'تم تفعيل كود التحميل' : 'تحميل المذكرات بالكود'}
            </h2>
            <p className="text-xs text-[#5C5A54] text-center mb-4">
              {storeUnlocked
                ? storeUnlocked.noteTitle
                : 'أدخل الكود الذي أرسله لك أستاذ أسامة بعد تأكيد التحويل'}
            </p>

            {storeUnlocked ? (
              <div className="space-y-3">
                <div className="bg-[#0F5C4D]/10 border border-[#0F5C4D]/20 rounded-lg p-3 text-xs font-semibold text-[#0F5C4D] text-center">
                  {storeUnlocked.isBundle
                    ? storeUnlocked.downloadedDirectly
                      ? 'تم تنزيل جميع ملفات الباقة على جهازك بنجاح، وتوقف الكود تلقائياً.'
                      : 'تم تفعيل كود الباقة. تابع تنزيل الملفات من القائمة أدناه:'
                    : storeUnlocked.downloadedDirectly
                    ? 'تم تنزيل ملف PDF على جهازك بنجاح، وتوقف الكود تلقائياً.'
                    : 'تم التحقق وتوقف الكود تلقائياً. اضغط الزر أدناه لبدء تحميل الملف.'}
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
                    if (result.downloadUrl) {
                      window.open(result.downloadUrl, '_blank', 'noopener,noreferrer');
                    }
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
              onClick={() => setFreeDownloadModal(null)}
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
                  onClick={() => setFreeDownloadModal(null)}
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
                onClick={() => setShowCartModal(false)}
                aria-label="إغلاق السلة"
                className="p-1.5 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg"
              >
                <X className="w-4 h-4" />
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
                    onClick={() => setShowCartModal(false)}
                    className="px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
                  >
                    تصفح المذكرات
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCartModal(false);
                      setShowCodeModal(true);
                      setStoreCodeError('');
                      setStoreUnlocked(null);
                    }}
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
                  </div>

                  <a
                    href={buildWhatsAppCartUrl(cartNotes, settings, openPaidCatalogNotes)}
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
                      onClick={() => {
                        setShowCartModal(false);
                        setShowCodeModal(true);
                        setStoreCodeError('');
                        setStoreUnlocked(null);
                      }}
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
