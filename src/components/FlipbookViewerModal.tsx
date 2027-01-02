import { noteShortLink } from '../lib/shortLinks';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Maximize2,
  MessageCircle,
  ShoppingCart,
  Star,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeForwardCurlFrame,
  type CurlCorner,
  type CurlPoint,
} from '../lib/arabicPageCurl';
import { staticPreviewPath } from '../lib/staticPreviews';
import {
  downloadFreeNote,
  redeemBundleSingleItem,
  redeemDownloadCode,
  type RedeemResult,
} from '../lib/downloadCode';
import { playPageFlipSound, prewarmPageFlipSounds } from '../lib/pageFlipSound';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import {
  FIELD_LIMITS,
  normalizeGradeLabel,
  type StoreSettings,
  type StudyNote,
} from '../types';

interface FlipbookViewerModalProps {
  note: StudyNote;
  settings: StoreSettings;
  onClose: () => void;
  isInCart?: boolean;
  onToggleCart?: (note: StudyNote) => void;
}

type BookSlot =
  | { kind: 'page'; src: string; pageNumber: number }
  | { kind: 'locked-cover' }
  | { kind: 'free-back' };

interface ActiveCurlState {
  fromIndex: number;
  toIndex: number;
  direction: 'next' | 'prev';
  corner: CurlCorner;
  pos: CurlPoint;
  isHoverPeek?: boolean;
}

interface PointerDragState {
  pointerId: number;
  startX: number;
  startY: number;
  direction: 'next' | 'prev';
  corner: CurlCorner;
  toIndex: number;
  moved: boolean;
  startTime: number;
  grabbedCorner: boolean;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function computeBookDimensions(expanded = false): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: 380, height: 537 };
  }
  const viewportH = window.innerHeight;
  const viewportW = window.innerWidth;
  const targetH = expanded
    ? Math.max(400, viewportH - 120)
    : Math.max(330, Math.min(575, viewportH - 250));
  const maxAllowedW = expanded
    ? Math.max(280, viewportW - 24)
    : Math.max(240, viewportW - 56);
  const targetW = Math.min(Math.round(targetH / 1.414), maxAllowedW);
  const finalH = Math.round(targetW * 1.414);
  return { width: targetW, height: finalH };
}

const ZOOM_STEPS = [1, 1.4, 1.85, 2.35] as const;

const previewPagesSessionCache = new Map<string, string[]>();

function buildPreviewImageUrl(noteId: string, pageNumber: number, updatedAtMs?: number): string {
  // Pages exported by scripts/capture-covers.py are served as plain static files, so
  // opening a note costs no Firestore read and keeps working when the daily quota is
  // gone. The API stays as the fallback for pages that were never exported.
  const staticPath = staticPreviewPath(noteId, pageNumber);
  if (staticPath) return staticPath;
  const version = updatedAtMs && Number.isFinite(updatedAtMs) ? String(Math.floor(updatedAtMs)) : '0';
  return `/api/preview-image?noteId=${encodeURIComponent(noteId)}&page=${pageNumber}&v=${encodeURIComponent(version)}`;
}

function BookSlotFace({
  slot,
  noteTitle,
  notePageCount,
  onPageError,
}: {
  slot: BookSlot;
  noteTitle: string;
  notePageCount: number;
  onPageError?: (pageNumber: number) => void;
}) {
  if (slot.kind === 'page') {
    return (
      <div className="book-rtl-page-surface overflow-hidden">
        <img
          src={slot.src}
          alt={`صفحة ${slot.pageNumber} من ${noteTitle}`}
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => onPageError?.(slot.pageNumber)}
          className="w-full h-full object-contain bg-[#FCFBF7] pointer-events-none select-none"
        />
        <span className="pointer-events-none select-none absolute bottom-1.5 inset-x-0 text-center text-[10px] font-mono-num text-[#8E8B82]/85">
          {slot.pageNumber}
        </span>
      </div>
    );
  }

  if (slot.kind === 'locked-cover') {
    return (
      <div
        dir="rtl"
        className="w-full h-full bg-[#141413] text-white flex flex-col items-center justify-center p-6 text-center select-none"
      >
        <div className="w-12 h-12 rounded-full bg-white/10 text-amber-300 flex items-center justify-center mb-3">
          <Lock className="w-5 h-5" />
        </div>
        <p className="text-base font-extrabold mb-1">انتهت صفحات المعاينة المجانية</p>
        <p className="text-xs text-white/75">المذكرة الكاملة: {notePageCount} صفحة</p>
      </div>
    );
  }

  return (
    <div
      dir="rtl"
      className="w-full h-full bg-[#0F5C4D] text-white flex flex-col items-center justify-center p-6 text-center select-none"
    >
      <p className="text-base font-extrabold mb-1.5">نهاية المعاينة</p>
      <p className="text-xs text-white/80">
        هذه المذكرة مجانية بالكامل — يمكنك تحميل ملف PDF من الزر بالأسفل
      </p>
    </div>
  );
}

function CurledLeafBackFace({
  slot,
}: {
  slot: BookSlot;
}) {
  return (
    <div className="relative w-full h-full book-leaf-paper-back overflow-hidden select-none">
      {slot.kind === 'page' && (
        <img
          src={slot.src}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          draggable={false}
          className="w-full h-full object-contain opacity-[0.09] blur-[1px] pointer-events-none select-none"
        />
      )}
      {slot.kind === 'locked-cover' && (
        <div className="w-full h-full bg-gradient-to-br from-[#2A2927] via-[#1F1E1C] to-[#141413]" />
      )}
      {slot.kind === 'free-back' && (
        <div className="w-full h-full bg-gradient-to-br from-[#136D5B] to-[#0B4A3E]" />
      )}
    </div>
  );
}

export function FlipbookViewerModal({
  note,
  settings,
  onClose,
  isInCart = false,
  onToggleCart,
}: FlipbookViewerModalProps) {
  const isFree = note.price === 0;
  const canDownloadFree = isFree && Boolean(note.freeDownloadUrl || note.hasDriveSource);
  const maxVisiblePages = isFree
    ? FIELD_LIMITS.maxPreviewPages
    : note.pageCount < 14
    ? Math.max(1, Math.floor(note.pageCount / 2))
    : FIELD_LIMITS.maxPreviewPages;

  const [pages, setPages] = useState<string[]>((note.samplePages || []).slice(0, maxVisiblePages));
  const [loading, setLoading] = useState(!note.samplePages?.length);
  const [loadError, setLoadError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  // Natural Arabic book reading index (0 = Page 1, 1 = Page 2, ...)
  const [currentIndex, setCurrentIndex] = useState(0);
  const currentIndexRef = useRef(0);
  currentIndexRef.current = currentIndex;

  const [activeCurl, setActiveCurl] = useState<ActiveCurlState | null>(null);
  const activeCurlRef = useRef<ActiveCurlState | null>(null);
  activeCurlRef.current = activeCurl;

  const [showPaywallPanel, setShowPaywallPanel] = useState(false);

  const [isExpanded, setIsExpanded] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const zoomLevelRef = useRef(1);
  zoomLevelRef.current = zoomLevel;

  const [bookDimensions, setBookDimensions] = useState(() => computeBookDimensions(false));

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return typeof window === 'undefined' || window.localStorage.getItem('store_flip_sound') !== 'false';
    } catch {
      return true;
    }
  });
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const zoomViewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const dragRef = useRef<PointerDragState | null>(null);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const lastSoundAtRef = useRef<number>(0);
  const paywallTimerRef = useRef<number | null>(null);

  const [showCodeBox, setShowCodeBox] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [codeError, setCodeError] = useState('');
  const [unlockedResult, setUnlockedResult] = useState<RedeemResult | null>(null);
  const [retryingBundleIdx, setRetryingBundleIdx] = useState<number | null>(null);

  const [downloadingFree, setDownloadingFree] = useState(false);
  const [freeDownloadNotice, setFreeDownloadNotice] = useState<{
    message?: string;
    error?: string;
    fallbackUrl?: string;
  } | null>(null);
  const [copiedNoteLink, setCopiedNoteLink] = useState(false);

  const waUrl = buildWhatsAppUrl(note, settings);

  // Keep dimensions responsive on window resize or expanded toggle
  useEffect(() => {
    const updateDims = () => {
      setBookDimensions(computeBookDimensions(isExpanded));
    };
    updateDims();
    window.addEventListener('resize', updateDims);
    return () => window.removeEventListener('resize', updateDims);
  }, [isExpanded]);

  // Preload real book page-flip audio clips on viewer open
  useEffect(() => {
    prewarmPageFlipSounds();
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      if (paywallTimerRef.current !== null) {
        window.clearTimeout(paywallTimerRef.current);
      }
    };
  }, []);

  const handleCopyNoteLink = async () => {
    if (typeof window === 'undefined' || note.isSample) return;
    const shareUrl = noteShortLink(window.location.origin, note.id);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedNoteLink(true);
      setTimeout(() => setCopiedNoteLink(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  useEffect(() => {
    let active = true;
    const cacheKey = `${note.id}:${note.updatedAtMs ?? 0}:${maxVisiblePages}`;

    async function fetchPreviewPages() {
      if (note.samplePages && note.samplePages.length > 0) {
        setPages(note.samplePages.slice(0, maxVisiblePages));
        setLoadError('');
        setLoading(false);
        return;
      }

      if (retryCount === 0) {
        const cached = previewPagesSessionCache.get(cacheKey);
        if (cached && cached.length > 0) {
          setPages(cached.slice(0, maxVisiblePages));
          setLoadError('');
          setLoading(false);
          return;
        }
      }

      setLoading(true);
      setLoadError('');
      const expectedCount = Math.max(
        1,
        Math.min(maxVisiblePages, Math.floor(note.previewCount || maxVisiblePages))
      );
      const urls = Array.from({ length: expectedCount }, (_, idx) =>
        buildPreviewImageUrl(note.id, idx + 1, note.updatedAtMs)
      );

      try {
        const probeRes = await fetch(urls[0], {
          method: 'GET',
          cache: retryCount > 0 ? 'reload' : 'default',
        });
        if (!active) return;

        if (probeRes.status === 404) {
          setPages([]);
          return;
        }
        if (!probeRes.ok) {
          setLoadError(
            'تعذر تحميل صفحات المعاينة مؤقتاً بسبب أعمال صيانة. يرجى المحاولة بعد قليل، أو التواصل معنا عبر واتساب.'
          );
          return;
        }

        previewPagesSessionCache.set(cacheKey, urls);
        setPages(urls);
      } catch {
        if (!active) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setLoadError(
            'أنت غير متصل بالإنترنت حالياً. المعاينات التي فتحتها مسبقاً تعمل بدون إنترنت.'
          );
        } else {
          setLoadError(
            'تعذر تحميل صفحات المعاينة مؤقتاً بسبب أعمال صيانة. يرجى المحاولة بعد قليل، أو التواصل معنا عبر واتساب.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchPreviewPages();
    return () => {
      active = false;
    };
  }, [note, maxVisiblePages, retryCount]);

  const handlePageImageError = useCallback(
    (pageNumber: number) => {
      if (pageNumber <= 1) {
        setLoadError(
          'تعذر تحميل صفحات المعاينة مؤقتاً بسبب أعمال صيانة. يرجى المحاولة بعد قليل، أو التواصل معنا عبر واتساب.'
        );
        return;
      }
      setPages((prev) => {
        if (pageNumber - 1 >= prev.length) return prev;
        const trimmed = prev.slice(0, pageNumber - 1);
        const cacheKey = `${note.id}:${note.updatedAtMs ?? 0}:${maxVisiblePages}`;
        if (trimmed.length > 0) {
          previewPagesSessionCache.set(cacheKey, trimmed);
        }
        return trimmed;
      });
    },
    [maxVisiblePages, note.id, note.updatedAtMs]
  );

  const bookSlots = useMemo<BookSlot[]>(() => {
    if (pages.length === 0) return [];
    const list: BookSlot[] = pages.map((src, idx) => ({
      kind: 'page',
      src,
      pageNumber: idx + 1,
    }));

    if (!isFree) {
      list.push({ kind: 'locked-cover' });
    } else if (list.length === 1) {
      list.push({ kind: 'free-back' });
    }

    return list;
  }, [isFree, pages]);

  // Reset stage cleanly when note slots reload
  useEffect(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setActiveCurl(null);
    setCurrentIndex(0);
    setShowPaywallPanel(false);
  }, [bookSlots.length, note.id]);

  const triggerFlipSound = useCallback((dir: 'next' | 'prev' = 'next') => {
    if (!soundEnabledRef.current) return;
    const now = Date.now();
    if (now - lastSoundAtRef.current < 160) return;
    lastSoundAtRef.current = now;
    playPageFlipSound(dir);
  }, []);

  const schedulePaywallIfLocked = useCallback(
    (landedIndex: number) => {
      if (paywallTimerRef.current !== null) {
        window.clearTimeout(paywallTimerRef.current);
        paywallTimerRef.current = null;
      }

      const landedSlot = bookSlots[landedIndex];
      if (!isFree && landedSlot?.kind === 'locked-cover') {
        paywallTimerRef.current = window.setTimeout(() => {
          setShowPaywallPanel(true);
          paywallTimerRef.current = null;
        }, 320);
      } else {
        setShowPaywallPanel(false);
      }
    },
    [bookSlots, isFree]
  );

  const stopRunningAnimation = useCallback(
    (commitIfHalfway = true) => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const inFlight = activeCurlRef.current;
      if (inFlight && !inFlight.isHoverPeek && commitIfHalfway) {
        setCurrentIndex(inFlight.toIndex);
        currentIndexRef.current = inFlight.toIndex;
        schedulePaywallIfLocked(inFlight.toIndex);
      }
      setActiveCurl(null);
      activeCurlRef.current = null;
    },
    [schedulePaywallIfLocked]
  );

  /**
   * Animates a symmetric curved paper fold from `startPos` -> `endPos`.
   * Both 'next' (Left -> Right curl) and 'prev' (Right -> Left curl) share the exact same
   * continuous 60fps curved page-curl geometry and parabolic corner arc.
   */
  const runCurlAnimation = useCallback(
    ({
      fromIndex,
      toIndex,
      direction,
      corner,
      startPos,
      endPos,
      commitOnEnd,
      durationMs = 540,
      arcLift = true,
    }: {
      fromIndex: number;
      toIndex: number;
      direction: 'next' | 'prev';
      corner: CurlCorner;
      startPos: CurlPoint;
      endPos: CurlPoint;
      commitOnEnd: boolean;
      durationMs?: number;
      arcLift?: boolean;
    }) => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      if (prefersReducedMotion) {
        if (commitOnEnd) {
          setCurrentIndex(toIndex);
          currentIndexRef.current = toIndex;
          schedulePaywallIfLocked(toIndex);
        }
        setActiveCurl(null);
        activeCurlRef.current = null;
        return;
      }

      const { height } = bookDimensions;
      const startTime = performance.now();
      const easing = arcLift ? easeInOutQuad : easeOutCubic;

      const tick = (now: number) => {
        const rawT = Math.min(1, (now - startTime) / durationMs);
        const t = easing(rawT);

        const x = startPos.x + (endPos.x - startPos.x) * t;
        const arcOffset = arcLift
          ? (corner === 'bottom' ? -1 : 1) * Math.sin(rawT * Math.PI) * (height * 0.085)
          : 0;
        const y = startPos.y + (endPos.y - startPos.y) * t + arcOffset;

        const nextCurl: ActiveCurlState = {
          fromIndex,
          toIndex,
          direction,
          corner,
          pos: { x, y },
          isHoverPeek: false,
        };
        setActiveCurl(nextCurl);
        activeCurlRef.current = nextCurl;

        if (rawT < 1) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          rafRef.current = null;
          if (commitOnEnd) {
            setCurrentIndex(toIndex);
            currentIndexRef.current = toIndex;
            schedulePaywallIfLocked(toIndex);
          }
          setActiveCurl(null);
          activeCurlRef.current = null;
        }
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    [bookDimensions, schedulePaywallIfLocked]
  );

  const maxNavIndex = isFree ? Math.max(0, pages.length - 1) : bookSlots.length - 1;
  const isAtStart = currentIndex <= 0;
  const isAtEnd = currentIndex >= maxNavIndex;

  const animateFlipToIndex = useCallback(
    (targetIdx: number, corner: CurlCorner = 'bottom', customStartPos?: CurlPoint) => {
      const clamped = Math.max(0, Math.min(maxNavIndex, targetIdx));
      if (clamped === currentIndexRef.current && !activeCurlRef.current) return;

      if (zoomLevelRef.current > 1) {
        setZoomLevel(1);
        zoomLevelRef.current = 1;
      }

      // Commit any previous flying sheet cleanly before launching the next
      if (activeCurlRef.current && !activeCurlRef.current.isHoverPeek && !customStartPos) {
        stopRunningAnimation(true);
      }

      const fromIdx = currentIndexRef.current;
      if (clamped === fromIdx) return;

      const direction: 'next' | 'prev' = clamped > fromIdx ? 'next' : 'prev';
      setShowPaywallPanel(false);
      triggerFlipSound(direction);

      const { width, height } = bookDimensions;
      const topMargin = Math.max(20, height * 0.1);
      const startPos = customStartPos || {
        x: width - Math.max(14, topMargin * 0.4),
        y: corner === 'bottom' ? height - topMargin : topMargin,
      };
      const endPos = {
        x: -width + 3,
        y: corner === 'bottom' ? height - 1 : 1,
      };

      const remainingDistanceRatio = Math.max(
        0.28,
        Math.min(1, Math.abs(startPos.x - endPos.x) / (width * 2))
      );

      runCurlAnimation({
        fromIndex: fromIdx,
        toIndex: clamped,
        direction,
        corner,
        startPos,
        endPos,
        commitOnEnd: true,
        durationMs: Math.round(540 * (customStartPos ? remainingDistanceRatio : 1)),
        arcLift: !customStartPos,
      });
    },
    [bookDimensions, maxNavIndex, runCurlAnimation, stopRunningAnimation, triggerFlipSound]
  );

  const flipToNextPage = useCallback(
    (corner: CurlCorner = 'bottom') => {
      if (currentIndexRef.current >= maxNavIndex) return;
      animateFlipToIndex(currentIndexRef.current + 1, corner);
    },
    [animateFlipToIndex, maxNavIndex]
  );

  const flipToPrevPage = useCallback(
    (corner: CurlCorner = 'bottom') => {
      if (showPaywallPanel) {
        setShowPaywallPanel(false);
      }
      if (currentIndexRef.current <= 0) return;
      animateFlipToIndex(currentIndexRef.current - 1, corner);
    },
    [animateFlipToIndex, showPaywallPanel]
  );

  const openLockedPaywall = useCallback(() => {
    if (isFree) return;
    const lockedIdx = pages.length;
    if (currentIndexRef.current < lockedIdx) {
      animateFlipToIndex(lockedIdx, 'bottom');
    } else {
      setShowPaywallPanel(true);
    }
  }, [animateFlipToIndex, isFree, pages.length]);

  const toggleFlipSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      soundEnabledRef.current = next;
      try {
        window.localStorage.setItem('store_flip_sound', next ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
      if (next) {
        playPageFlipSound('next');
      }
      return next;
    });
  };

  const applyZoom = useCallback((nextZoom: number) => {
    const clamped = Math.max(1, Math.min(2.35, nextZoom));
    if (clamped > 1 && activeCurlRef.current) {
      stopRunningAnimation(false);
    }
    setZoomLevel(clamped);
    zoomLevelRef.current = clamped;
    requestAnimationFrame(() => {
      const vp = zoomViewportRef.current;
      if (!vp) return;
      if (clamped <= 1) {
        vp.scrollTo({ left: 0, top: 0 });
      } else {
        vp.scrollTo({
          left: Math.max(0, (vp.scrollWidth - vp.clientWidth) / 2),
          top: 0,
        });
      }
    });
  }, [stopRunningAnimation]);

  const handleZoomIn = useCallback(() => {
    const next = ZOOM_STEPS.find((step) => step > zoomLevelRef.current + 0.05);
    applyZoom(next ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]);
  }, [applyZoom]);

  const handleZoomOut = useCallback(() => {
    const prev = [...ZOOM_STEPS].reverse().find((step) => step < zoomLevelRef.current - 0.05);
    applyZoom(prev ?? 1);
  }, [applyZoom]);

  const handleToggleFullscreen = useCallback(() => {
    setIsExpanded((prev) => !prev);
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Escape') onClose();
        return;
      }
      if (e.key === 'Escape') {
        if (zoomLevelRef.current > 1) {
          applyZoom(1);
        } else if (isExpanded) {
          setIsExpanded(false);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft') {
        flipToNextPage('bottom');
      } else if (e.key === 'ArrowRight') {
        flipToPrevPage('bottom');
      } else if (e.key === '+' || e.key === '=') {
        handleZoomIn();
      } else if (e.key === '-') {
        handleZoomOut();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [applyZoom, flipToNextPage, flipToPrevPage, handleZoomIn, handleZoomOut, isExpanded, onClose]);

  // Pointer interaction on the Arabic book stage (supports pan when zoomed OR corner curl when 1x)
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (loading || bookSlots.length === 0) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    if (zoomLevelRef.current > 1) {
      const vp = zoomViewportRef.current;
      if (vp && e.pointerType === 'mouse') {
        panDragRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          scrollLeft: vp.scrollLeft,
          scrollTop: vp.scrollTop,
        };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture failures
        }
      }
      return;
    }

    const stage = stageRef.current;
    if (!stage) return;

    const rect = stage.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const { width, height } = bookDimensions;

    const direction: 'next' | 'prev' = screenX < width / 2 ? 'next' : 'prev';
    if (direction === 'next' && currentIndexRef.current >= maxNavIndex) return;
    if (direction === 'prev' && currentIndexRef.current <= 0) return;

    const toIndex =
      direction === 'next' ? currentIndexRef.current + 1 : currentIndexRef.current - 1;
    const corner: CurlCorner = screenY >= height / 2 ? 'bottom' : 'top';
    const grabbedCorner =
      (direction === 'next' && screenX < width * 0.28) ||
      (direction === 'prev' && screenX > width * 0.72);

    dragRef.current = {
      pointerId: e.pointerId,
      startX: screenX,
      startY: screenY,
      direction,
      corner,
      toIndex,
      moved: false,
      startTime: performance.now(),
      grabbedCorner,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const panDrag = panDragRef.current;
    if (panDrag && panDrag.pointerId === e.pointerId) {
      const vp = zoomViewportRef.current;
      if (vp) {
        vp.scrollLeft = panDrag.scrollLeft - (e.clientX - panDrag.startX);
        vp.scrollTop = panDrag.scrollTop - (e.clientY - panDrag.startY);
      }
      return;
    }

    if (zoomLevelRef.current > 1) {
      if (activeCurlRef.current?.isHoverPeek) {
        setActiveCurl(null);
      }
      return;
    }

    const stage = stageRef.current;
    if (!stage || loading || bookSlots.length === 0) return;

    const rect = stage.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const { width, height } = bookDimensions;

    const drag = dragRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      const dx = screenX - drag.startX;
      const dy = screenY - drag.startY;

      if (!drag.moved) {
        if (Math.hypot(dx, dy) < 8) return;
        // Let vertical scrolling pass naturally on touch if user wasn't swiping horizontally
        if (!drag.grabbedCorner && e.pointerType === 'touch' && Math.abs(dy) > Math.abs(dx) * 1.25) {
          dragRef.current = null;
          return;
        }
        drag.moved = true;
        stopRunningAnimation(false);
        try {
          stage.setPointerCapture(e.pointerId);
        } catch {
          // Ignore pointer capture errors
        }
      }

      // Compute canonical fold coordinates so left-pull (next) & right-pull (prev) feel 1:1
      let posX: number;
      if (drag.direction === 'next') {
        // Dragging Left -> Right: finger at screenX maps to canonical pos.x = width - effectiveX
        const effectiveX = drag.grabbedCorner
          ? Math.max(8, screenX)
          : Math.max(12, 24 + Math.max(0, dx) * 1.65);
        posX = width - effectiveX;
      } else {
        // Dragging Right -> Left: finger at screenX maps directly to canonical pos.x
        const effectiveX = drag.grabbedCorner
          ? Math.min(width - 8, screenX)
          : Math.min(width - 12, width - 24 - Math.max(0, -dx) * 1.65);
        posX = effectiveX;
      }

      const clampedPos: CurlPoint = {
        x: Math.max(-width + 4, Math.min(width - 6, posX)),
        y: Math.max(10, Math.min(height - 10, screenY)),
      };

      const nextDragCurl: ActiveCurlState = {
        fromIndex: currentIndexRef.current,
        toIndex: drag.toIndex,
        direction: drag.direction,
        corner: drag.corner,
        pos: clampedPos,
        isHoverPeek: false,
      };
      setActiveCurl(nextDragCurl);
      activeCurlRef.current = nextDragCurl;
      return;
    }

    // Mouse hover corner-peek affordance when idle
    if (e.pointerType !== 'mouse' || (activeCurlRef.current && !activeCurlRef.current.isHoverPeek)) {
      return;
    }

    const cornerThresholdX = width * 0.22;
    const cornerThresholdY = height * 0.24;
    const inTopBand = screenY >= 0 && screenY <= cornerThresholdY;
    const inBottomBand = screenY >= height - cornerThresholdY && screenY <= height;
    const inLeftCorner = screenX >= 0 && screenX <= cornerThresholdX && (inTopBand || inBottomBand);
    const inRightCorner =
      screenX >= width - cornerThresholdX && screenX <= width && (inTopBand || inBottomBand);

    if (inLeftCorner && currentIndexRef.current < maxNavIndex) {
      const hoverCorner: CurlCorner = inBottomBand ? 'bottom' : 'top';
      const peekX = Math.max(width - 48, Math.min(width - 22, width - screenX * 0.55));
      const peekY =
        hoverCorner === 'bottom'
          ? Math.min(height - 14, Math.max(height - 46, screenY))
          : Math.max(14, Math.min(46, screenY));
      setActiveCurl({
        fromIndex: currentIndexRef.current,
        toIndex: currentIndexRef.current + 1,
        direction: 'next',
        corner: hoverCorner,
        pos: { x: peekX, y: peekY },
        isHoverPeek: true,
      });
    } else if (inRightCorner && currentIndexRef.current > 0) {
      const hoverCorner: CurlCorner = inBottomBand ? 'bottom' : 'top';
      const peekX = Math.max(width - 48, Math.min(width - 22, width - (width - screenX) * 0.55));
      const peekY =
        hoverCorner === 'bottom'
          ? Math.min(height - 14, Math.max(height - 46, screenY))
          : Math.max(14, Math.min(46, screenY));
      setActiveCurl({
        fromIndex: currentIndexRef.current,
        toIndex: currentIndexRef.current - 1,
        direction: 'prev',
        corner: hoverCorner,
        pos: { x: peekX, y: peekY },
        isHoverPeek: true,
      });
    } else if (activeCurlRef.current?.isHoverPeek) {
      setActiveCurl(null);
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const panDrag = panDragRef.current;
    if (panDrag && panDrag.pointerId === e.pointerId) {
      panDragRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
      return;
    }

    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;

    const stage = stageRef.current;
    if (stage && drag.moved) {
      try {
        if (stage.hasPointerCapture(e.pointerId)) {
          stage.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release failures
      }
    }

    const { width, height } = bookDimensions;

    if (!drag.moved) {
      if (drag.direction === 'next') {
        flipToNextPage(drag.corner);
      } else {
        flipToPrevPage(drag.corner);
      }
      return;
    }

    const currentDragCurl = activeCurlRef.current;
    if (!currentDragCurl) return;

    const elapsed = performance.now() - drag.startTime;
    const isQuickFlick = elapsed < 260 && currentDragCurl.pos.x < width * 0.72;
    const crossedThreshold = currentDragCurl.pos.x <= width * 0.42 || isQuickFlick;

    if (crossedThreshold) {
      animateFlipToIndex(drag.toIndex, drag.corner, currentDragCurl.pos);
    } else {
      // Snap corner smoothly back to flat
      runCurlAnimation({
        fromIndex: currentIndexRef.current,
        toIndex: currentIndexRef.current,
        direction: drag.direction,
        corner: drag.corner,
        startPos: currentDragCurl.pos,
        endPos: {
          x: width - 2,
          y: drag.corner === 'bottom' ? height - 2 : 2,
        },
        commitOnEnd: false,
        durationMs: 220,
        arcLift: false,
      });
    }
  };

  const handleStagePointerLeave = () => {
    if (activeCurlRef.current?.isHoverPeek && !dragRef.current) {
      setActiveCurl(null);
    }
  };

  const curlGeometry = useMemo(() => {
    if (!activeCurl) return null;
    return computeForwardCurlFrame(
      bookDimensions.width,
      bookDimensions.height,
      activeCurl.corner,
      activeCurl.pos
    );
  }, [activeCurl, bookDimensions.height, bookDimensions.width]);

  const remainingPages = Math.max(0, note.pageCount - pages.length);

  const handleRedeemCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodeError('');
    setRedeeming(true);
    try {
      const result = await redeemDownloadCode(codeInput, note.id);
      setUnlockedResult(result);
    } catch (err) {
      setCodeError(
        err instanceof Error ? err.message : 'تعذر التحقق من الكود. تأكد من كتابته بشكل صحيح.'
      );
    } finally {
      setRedeeming(false);
    }
  };

  const handleFreeDownloadClick = async () => {
    if (downloadingFree) return;
    setDownloadingFree(true);
    setFreeDownloadNotice(null);
    try {
      const result = await downloadFreeNote(note.id, note.title);
      if (result.downloadedDirectly) {
        setFreeDownloadNotice({ message: 'تم تنزيل ملف PDF على جهازك بنجاح.' });
      } else if (result.downloadUrl) {
        setFreeDownloadNotice({
          message: 'تم تجهيز الملف، اضغط الزر أدناه للتنزيل:',
          fallbackUrl: result.downloadUrl,
        });
      }
    } catch (err) {
      setFreeDownloadNotice({
        error: err instanceof Error ? err.message : 'تعذر تحميل المذكرة حالياً.',
      });
    } finally {
      setDownloadingFree(false);
    }
  };

  const displayedIndex =
    activeCurl && !activeCurl.isHoverPeek && curlGeometry && curlGeometry.progress >= 55
      ? activeCurl.toIndex
      : currentIndex;
  const isLockedSlide = !isFree && displayedIndex >= pages.length;

  const baseSlot = bookSlots[activeCurl ? activeCurl.fromIndex : currentIndex];
  const targetSlot = activeCurl ? bookSlots[activeCurl.toIndex] : null;
  const isMirroredCurl = activeCurl?.direction === 'next';

  return (
    <div
      className={`fixed inset-0 z-50 bg-[#141413]/85 backdrop-blur-sm flex items-center justify-center protected-reader-surface ${
        isExpanded ? 'p-0' : 'p-2 sm:p-4'
      }`}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      role="dialog"
      aria-modal="true"
      aria-label={`معاينة ${note.title}`}
    >
      <div
        className={`bg-[#FAF9F6] flex flex-col overflow-hidden shadow-2xl transition-all ${
          isExpanded
            ? 'w-screen h-[100dvh] max-w-none max-h-none rounded-none border-0'
            : 'border border-[#E5E3DC] rounded-xl w-full max-w-4xl max-h-[96vh]'
        }`}
      >
        {/* Top Modal Header */}
        {isExpanded ? (
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white border-b border-[#E5E3DC] shrink-0">
            {canDownloadFree ? (
              <button
                type="button"
                onClick={handleFreeDownloadClick}
                disabled={downloadingFree}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {downloadingFree ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>{downloadingFree ? 'جارٍ التحميل...' : 'تحميل مجاني'}</span>
              </button>
            ) : !isFree ? (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-4 h-4" />
                <span>شراء</span>
              </a>
            ) : (
              <div />
            )}

            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label="غلق ملء الشاشة"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAF9F6] hover:bg-[#F2EFE9] border border-[#E5E3DC] text-[#141413] text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <X className="w-4 h-4" />
              <span>غلق</span>
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-4 sm:px-6 py-3 bg-white border-b border-[#E5E3DC] shrink-0">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-[15px] sm:text-base font-extrabold text-[#141413] leading-snug break-words flex-1 min-w-0">
                    {note.title}
                  </h2>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="إغلاق المعاينة"
                    className="sm:hidden p-1.5 -mt-0.5 -ml-1 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg transition-colors shrink-0"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5C5A54]">
                  <span className="whitespace-nowrap">{normalizeGradeLabel(note.grade)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">{note.subject}</span>
                  {(note.semester === 'first' || note.semester === 'second') && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="whitespace-nowrap font-semibold text-[#0F5C4D]">
                        {note.semester === 'first' ? 'الفصل الأول' : 'الفصل الثاني'}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num inline-flex items-center gap-1.5 whitespace-nowrap">
                    {note.originalPrice && note.originalPrice > note.price && (
                      <span className="line-through text-[#8E8B82] whitespace-nowrap">
                        {note.originalPrice} {settings.currency}
                      </span>
                    )}
                    {isFree ? (
                      <span className="font-bold text-[#0F5C4D] whitespace-nowrap">مجانية</span>
                    ) : (
                      <span className="font-bold text-[#141413] whitespace-nowrap">
                        {note.price} {settings.currency}
                      </span>
                    )}
                  </span>
                  {note.isFeatured && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-bold text-[#141413] whitespace-nowrap">
                        <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500 shrink-0" />
                        <span>الأكثر طلباً</span>
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-0.5 sm:pt-0">
                <div className="flex items-center gap-2">
                  {canDownloadFree ? (
                    <button
                      type="button"
                      onClick={handleFreeDownloadClick}
                      disabled={downloadingFree}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {downloadingFree ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      <span>{downloadingFree ? 'جارٍ التحميل...' : 'تحميل الملف مجاناً'}</span>
                    </button>
                  ) : !isFree ? (
                    <>
                      {onToggleCart && (
                        <button
                          type="button"
                          onClick={() => onToggleCart(note)}
                          className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 border text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                            isInCart
                              ? 'bg-[#0F5C4D]/10 border-[#0F5C4D]/30 text-[#0F5C4D]'
                              : 'bg-[#FAF9F6] border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413]'
                          }`}
                        >
                          {isInCart ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <ShoppingCart className="w-3.5 h-3.5 text-[#0F5C4D]" />
                          )}
                          <span>{isInCart ? 'في السلة' : 'أضف للسلة'}</span>
                        </button>
                      )}
                      {!note.isSample && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowCodeBox(true);
                            openLockedPaywall();
                          }}
                          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-[#0F5C4D]" />
                          <span>لدي كود تحميل</span>
                        </button>
                      )}
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>شراء مباشر</span>
                      </a>
                    </>
                  ) : null}
                </div>

                <div className="flex items-center gap-1">
                  {!note.isSample && (
                    <button
                      type="button"
                      onClick={handleCopyNoteLink}
                      title="نسخ رابط المذكرة للمشاركة"
                      aria-label="نسخ رابط المذكرة"
                      className={`p-2 rounded-lg transition-colors inline-flex items-center gap-1 text-xs font-semibold ${
                        copiedNoteLink
                          ? 'text-[#0F5C4D] bg-[#0F5C4D]/10'
                          : 'text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9]'
                      }`}
                    >
                      {copiedNoteLink ? (
                        <>
                          <Check className="w-4 h-4 shrink-0" />
                          <span className="hidden sm:inline">تم النسخ</span>
                        </>
                      ) : (
                        <Link2 className="w-4 h-4 shrink-0" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleToggleFullscreen}
                    title="عرض بملء الشاشة"
                    aria-label="عرض بملء الشاشة"
                    className="p-2 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg transition-colors"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="إغلاق المعاينة"
                    className="hidden sm:inline-flex p-2 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>

            {note.description?.trim() && (
              <div className="px-4 sm:px-6 py-2 bg-[#FAF9F6] border-b border-[#E5E3DC] text-xs text-[#5C5A54] leading-relaxed max-h-20 overflow-y-auto shrink-0">
                {note.description.trim()}
              </div>
            )}
          </>
        )}

        {/* Interactive Symmetric Arabic RTL Flipbook Viewport */}
        <div
          ref={zoomViewportRef}
          className={`relative flex-1 overflow-auto flex flex-col bg-[#E8E2D6] ${
            isExpanded ? 'p-2 sm:p-4' : 'p-4 sm:p-6'
          } ${zoomLevel > 1 ? 'items-start justify-start' : 'items-center justify-center'}`}
        >
          {loading ? (
            <div className="my-auto mx-auto py-20 text-center">
              <div className="w-8 h-8 border-2 border-[#0F5C4D] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-sm text-[#5C5A54]">جارٍ تحميل صفحات المعاينة...</p>
            </div>
          ) : loadError ? (
            <div className="my-auto mx-auto py-16 px-4 text-center max-w-sm space-y-3">
              <p className="text-sm text-[#141413] font-semibold leading-relaxed">{loadError}</p>
              <button
                type="button"
                onClick={() => setRetryCount((c) => c + 1)}
                className="inline-flex items-center justify-center px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : pages.length === 0 ? (
            <div className="my-auto mx-auto py-16 text-center max-w-sm">
              <p className="text-sm text-[#5C5A54]">لا توجد صفحات معاينة مضافة لهذه المذكرة بعد.</p>
            </div>
          ) : (
            <>
              <div className="w-full flex flex-col items-center justify-center my-auto">
                {/* Zoomable Book Stage Wrapper */}
                <div
                  style={{
                    width: `${Math.round(bookDimensions.width * zoomLevel)}px`,
                    height: `${Math.round(bookDimensions.height * zoomLevel)}px`,
                  }}
                  className="relative mx-auto shrink-0"
                >
                  {/* Symmetric Arabic RTL Book Stage */}
                  <div
                    ref={stageRef}
                    dir="ltr"
                    onPointerDown={handleStagePointerDown}
                    onPointerMove={handleStagePointerMove}
                    onPointerUp={handleStagePointerUp}
                    onPointerCancel={handleStagePointerUp}
                    onPointerLeave={handleStagePointerLeave}
                    onDoubleClick={() => applyZoom(zoomLevel > 1 ? 1 : 1.85)}
                    style={{
                      width: `${bookDimensions.width}px`,
                      height: `${bookDimensions.height}px`,
                      transform: zoomLevel !== 1 ? `scale(${zoomLevel})` : undefined,
                      transformOrigin: 'top left',
                      touchAction: zoomLevel > 1 ? 'pan-x pan-y' : 'pan-y',
                    }}
                    className={`book-rtl-stage relative select-none ${
                      zoomLevel > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                    }`}
                  >
                    {/* Base Static Page */}
                    {baseSlot && (
                      <div className="absolute inset-0 rounded-[6px_3px_3px_6px] overflow-hidden z-[1]">
                        <BookSlotFace
                          slot={baseSlot}
                          noteTitle={note.title}
                          notePageCount={note.pageCount}
                          onPageError={handlePageImageError}
                        />
                      </div>
                    )}

                  {/* Active Symmetric Curved Page-Curl Layer */}
                  {activeCurl && curlGeometry && baseSlot && targetSlot && (
                    <div
                      className="absolute inset-0 pointer-events-none z-[10]"
                      style={{
                        transform: isMirroredCurl ? 'scaleX(-1)' : undefined,
                      }}
                    >
                      {/* Revealed Destination Page underneath the curved fold */}
                      <div
                        className="absolute inset-0 overflow-hidden z-[3]"
                        style={{
                          clipPath: curlGeometry.bottomClipPath,
                          WebkitClipPath: curlGeometry.bottomClipPath,
                        }}
                      >
                        <div
                          className="w-full h-full"
                          style={{
                            transform: isMirroredCurl ? 'scaleX(-1)' : undefined,
                          }}
                        >
                          <BookSlotFace
                            slot={targetSlot}
                            noteTitle={note.title}
                            notePageCount={note.pageCount}
                            onPageError={handlePageImageError}
                          />
                        </div>
                      </div>

                      {/* Outer Drop Shadow cast onto destination page */}
                      {curlGeometry.outerShadow.visible && (
                        <div
                          className="absolute top-0 left-0 pointer-events-none z-[6]"
                          style={{
                            width: `${curlGeometry.outerShadow.width}px`,
                            height: `${curlGeometry.outerShadow.height}px`,
                            background: `linear-gradient(to right, rgba(20, 20, 19, ${curlGeometry.outerShadow.opacity}), rgba(20, 20, 19, 0))`,
                            transformOrigin: `${curlGeometry.outerShadow.originX}px ${curlGeometry.outerShadow.originY}px`,
                            transform: `translate3d(${curlGeometry.outerShadow.translateX}px, ${curlGeometry.outerShadow.translateY}px, 0) rotate(${curlGeometry.outerShadow.angleRad}rad)`,
                            clipPath: curlGeometry.outerShadow.clipPath,
                            WebkitClipPath: curlGeometry.outerShadow.clipPath,
                          }}
                        />
                      )}

                      {/* Turning Physical Paper Leaf (curled back surface) */}
                      <div
                        className="absolute top-0 left-0 pointer-events-none z-[12] overflow-hidden"
                        style={{
                          width: `${bookDimensions.width}px`,
                          height: `${bookDimensions.height}px`,
                          transformOrigin: '0 0',
                          transform: `translate3d(${curlGeometry.leafPos.x}px, ${curlGeometry.leafPos.y}px, 0) rotate(${curlGeometry.leafAngleRad}rad)`,
                          clipPath: curlGeometry.leafClipPath,
                          WebkitClipPath: curlGeometry.leafClipPath,
                        }}
                      >
                        <CurledLeafBackFace slot={baseSlot} />
                      </div>

                      {/* Inner Tubular Fold Highlight & Crease Shadow on the turned leaf */}
                      {curlGeometry.innerShadow.visible && (
                        <div
                          className="absolute top-0 left-0 pointer-events-none z-[15]"
                          style={{
                            width: `${curlGeometry.innerShadow.width}px`,
                            height: `${curlGeometry.innerShadow.height}px`,
                            background: `linear-gradient(to left, rgba(20, 20, 19, ${curlGeometry.innerShadow.opacity}) 4%, rgba(255, 255, 255, 0.28) 16%, rgba(20, 20, 19, ${curlGeometry.innerShadow.opacity * 0.72}) 36%, rgba(20, 20, 19, 0) 100%)`,
                            transformOrigin: `${curlGeometry.innerShadow.originX}px ${curlGeometry.innerShadow.originY}px`,
                            transform: `translate3d(${curlGeometry.innerShadow.translateX}px, ${curlGeometry.innerShadow.translateY}px, 0) rotate(${curlGeometry.innerShadow.angleRad}rad)`,
                            clipPath: curlGeometry.innerShadow.clipPath,
                            WebkitClipPath: curlGeometry.innerShadow.clipPath,
                          }}
                        />
                      )}
                    </div>
                  )}

                  {/* Subtle RTL Right-Edge Book Spine Crease Overlay */}
                  <div className="book-rtl-spine-overlay absolute inset-0 rounded-[6px_3px_3px_6px] z-[20]" />
                  </div>
                </div>

                {/* Navigation Arrows + Inline Zoom Pill (hidden in distraction-free fullscreen mode) */}
                {!isExpanded && (
                  <div className="w-full max-w-xl flex items-center justify-between mt-3.5 gap-2 sm:gap-3">
                    <button
                      type="button"
                      onClick={() => flipToPrevPage('bottom')}
                      disabled={isAtStart}
                      className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 bg-white border border-[#E5E3DC] rounded-lg text-xs font-semibold text-[#141413] hover:bg-[#FAF9F6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                    >
                      <ChevronRight className="w-4 h-4" />
                      <span>السابقة</span>
                    </button>

                    <div className="flex items-center gap-2 sm:gap-3">
                      <span className="text-xs font-semibold text-[#5C5A54] font-mono-num whitespace-nowrap">
                        {isLockedSlide
                          ? 'نهاية المعاينة'
                          : `${Math.min(pages.length, displayedIndex + 1)} / ${pages.length}`}
                      </span>

                      <div
                        dir="ltr"
                        className="inline-flex items-center bg-white border border-[#E5E3DC] rounded-lg overflow-hidden shrink-0"
                      >
                        <button
                          type="button"
                          onClick={handleZoomOut}
                          disabled={zoomLevel <= 1}
                          title="تصغير الصفحة (-)"
                          aria-label="تصغير الصفحة"
                          className="p-1.5 text-[#5C5A54] hover:text-[#141413] hover:bg-[#FAF9F6] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                        >
                          <ZoomOut className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => applyZoom(1)}
                          title="إعادة حجم الصفحة الأصلي"
                          className="px-1.5 py-1 text-[11px] font-bold font-mono-num text-[#141413] hover:bg-[#FAF9F6] transition-colors min-w-[42px] text-center border-x border-[#E5E3DC]/70"
                        >
                          {Math.round(zoomLevel * 100)}%
                        </button>
                        <button
                          type="button"
                          onClick={handleZoomIn}
                          disabled={zoomLevel >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
                          title="تكبير الصفحة (+)"
                          aria-label="تكبير الصفحة"
                          className="p-1.5 text-[#5C5A54] hover:text-[#141413] hover:bg-[#FAF9F6] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (isAtEnd && !isFree) {
                          setShowPaywallPanel(true);
                        } else {
                          flipToNextPage('bottom');
                        }
                      }}
                      disabled={isFree && isAtEnd}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#141413] text-white rounded-lg text-xs font-semibold hover:bg-[#2A2926] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>
                        {displayedIndex === pages.length - 1 && !isFree ? 'متابعة' : 'التالية'}
                      </span>
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Interactive Paywall Card Overlay when flipped past preview */}
              {showPaywallPanel && !isFree && (
                <div className="absolute inset-0 z-40 bg-[#141413]/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
                  <div className="w-full max-w-md bg-white border border-[#E5E3DC] rounded-xl p-6 sm:p-7 text-center shadow-xl my-auto">
                    <div className="w-12 h-12 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto mb-3.5">
                      {unlockedResult ? (
                        <CheckCircle2 className="w-6 h-6" />
                      ) : (
                        <Lock className="w-6 h-6" />
                      )}
                    </div>
                    <h3 className="text-lg font-bold text-[#141413] mb-1.5">
                      {unlockedResult ? 'تم فتح تحميل المذكرة بنجاح' : 'انتهت صفحات المعاينة المجانية'}
                    </h3>
                    <p className="text-sm text-[#5C5A54] mb-5 font-mono-num flex flex-wrap items-center justify-center gap-2">
                      <span>المذكرة الكاملة: {note.pageCount} صفحة</span>
                      <span aria-hidden="true">·</span>
                      {note.originalPrice && note.originalPrice > note.price && (
                        <span className="line-through text-[#8E8B82]">
                          {note.originalPrice} {settings.currency}
                        </span>
                      )}
                      <span className="font-bold text-[#141413]">
                        {note.price} {settings.currency}
                      </span>
                    </p>

                    {unlockedResult ? (
                      <div className="space-y-3 mb-4 text-right">
                        <div className="bg-[#0F5C4D]/10 border border-[#0F5C4D]/25 rounded-xl p-3.5 text-center space-y-1">
                          <div className="text-sm font-extrabold text-[#0F5C4D]">
                            {unlockedResult.buyerLabel
                              ? `شكراً لك يا ${unlockedResult.buyerLabel}`
                              : `شكراً لثقتك في ${settings.storeName}`}
                          </div>
                          <div className="text-[11px] font-semibold text-[#0A4237]">
                            {unlockedResult.buyerLabel
                              ? `نقدّر ثقتك في ${settings.storeName}، ونتمنى لك دوام التفوّق والنجاح.`
                              : 'نتمنى لك دوام التفوّق والنجاح.'}
                          </div>
                          <div className="text-[11px] font-semibold text-[#0F5C4D] pt-0.5">
                            {unlockedResult.isBundle
                              ? unlockedResult.downloadedDirectly
                                ? 'تم تنزيل جميع ملفات الباقة على جهازك بنجاح، وتوقف الكود تلقائياً.'
                                : 'تم التحقق وتوقف الكود تلقائياً. يمكنك تنزيل الملفات أدناه:'
                              : unlockedResult.downloadedDirectly
                              ? 'تم تنزيل ملف PDF على جهازك بنجاح، وتوقف الكود تلقائياً.'
                              : 'تم التحقق وتوقف الكود تلقائياً. اضغط الزر أدناه لبدء تحميل الملف.'}
                          </div>
                        </div>
                        {unlockedResult.isBundle && unlockedResult.bundleItems && (
                          <div className="space-y-1.5 max-h-48 overflow-y-auto">
                            {unlockedResult.bundleItems.map((item) => (
                              <div
                                key={`${item.noteId}-${item.index}`}
                                className="flex items-center justify-between gap-2 p-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg"
                              >
                                <div className="min-w-0 flex-1">
                                  <span className="block text-xs font-semibold text-[#141413] truncate">
                                    {item.noteTitle}
                                  </span>
                                  {item.error && (
                                    <span className="block text-[11px] text-red-700 mt-0.5">{item.error}</span>
                                  )}
                                </div>
                                {item.status === 'done' ? (
                                  <span className="text-[11px] font-semibold text-[#0F5C4D] shrink-0">
                                    تم التنزيل ✓
                                  </span>
                                ) : item.status === 'redirect' && item.downloadUrl ? (
                                  <a
                                    href={item.downloadUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2 py-1 bg-[#0F5C4D] text-white text-[11px] font-semibold rounded shrink-0"
                                  >
                                    <Download className="w-3 h-3" />
                                    <span>تنزيل</span>
                                  </a>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={retryingBundleIdx === item.index}
                                    onClick={async () => {
                                      setRetryingBundleIdx(item.index);
                                      try {
                                        const retried = await redeemBundleSingleItem(
                                          codeInput,
                                          item.index,
                                          item.noteId,
                                          item.noteTitle
                                        );
                                        setUnlockedResult((prev) => {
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
                                    className="inline-flex items-center gap-1 px-2 py-1 bg-[#141413] hover:bg-[#0F5C4D] disabled:opacity-60 text-white text-[11px] font-semibold rounded shrink-0"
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
                        {unlockedResult.downloadUrl && !unlockedResult.isBundle && (
                          <a
                            href={unlockedResult.downloadUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm font-semibold rounded-lg transition-colors"
                          >
                            <Download className="w-4 h-4" />
                            <span>تحميل ملف PDF الآن</span>
                          </a>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2.5">
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm font-semibold rounded-lg transition-colors"
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span>شراء مباشر عبر واتساب</span>
                        </a>

                        {onToggleCart && (
                          <button
                            type="button"
                            onClick={() => onToggleCart(note)}
                            className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 border text-xs font-semibold rounded-lg transition-colors ${
                              isInCart
                                ? 'bg-[#0F5C4D]/10 border-[#0F5C4D]/30 text-[#0F5C4D]'
                                : 'bg-[#FAF9F6] hover:bg-[#F2EFE9] border-[#E5E3DC] text-[#141413]'
                            }`}
                          >
                            {isInCart ? (
                              <Check className="w-4 h-4" />
                            ) : (
                              <ShoppingCart className="w-4 h-4 text-[#0F5C4D]" />
                            )}
                            <span>{isInCart ? 'مضافة في السلة (اضغط للإزالة)' : 'وضع في السلة'}</span>
                          </button>
                        )}

                        {!note.isSample && (
                          <div className="pt-2 border-t border-[#E5E3DC] mt-1">
                            {!showCodeBox ? (
                              <button
                                type="button"
                                onClick={() => setShowCodeBox(true)}
                                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#FAF9F6] hover:bg-[#F2EFE9] border border-[#E5E3DC] text-[#141413] text-xs font-semibold rounded-lg transition-colors"
                              >
                                <KeyRound className="w-3.5 h-3.5 text-[#0F5C4D]" />
                                <span>تم التحويل؟ لدي كود تحميل</span>
                              </button>
                            ) : (
                              <form onSubmit={handleRedeemCode} className="space-y-2.5 text-right pt-1">
                                <label className="block">
                                  <span className="block text-xs font-semibold text-[#141413] mb-1">
                                    أدخل كود التحميل الذي استلمته:
                                  </span>
                                  <input
                                    type="text"
                                    dir="ltr"
                                    required
                                    autoFocus
                                    value={codeInput}
                                    onChange={(e) => setCodeInput(e.target.value)}
                                    placeholder="K7M9-P4X2"
                                    className="w-full px-3.5 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-sm font-mono-num text-center tracking-widest uppercase focus:outline-none focus:border-[#0F5C4D]"
                                  />
                                </label>
                                {codeError && (
                                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-2 text-center">
                                    {codeError}
                                  </p>
                                )}
                                <button
                                  type="submit"
                                  disabled={redeeming}
                                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#141413] hover:bg-[#2A2926] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors"
                                >
                                  {redeeming ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : (
                                    <Download className="w-4 h-4" />
                                  )}
                                  <span>{redeeming ? 'جارٍ التحقق وتجهيز الملف...' : 'تأكيد وتحميل المذكرة'}</span>
                                </button>
                              </form>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-center gap-4 mt-3 pt-2 border-t border-[#E5E3DC]/70">
                      <button
                        type="button"
                        onClick={() => flipToPrevPage('bottom')}
                        className="text-xs font-semibold text-[#5C5A54] hover:text-[#141413] transition-colors"
                      >
                        العودة لتصفّح الصفحات
                      </button>
                      <span className="text-[#E5E3DC]">·</span>
                      <button
                        type="button"
                        onClick={() => animateFlipToIndex(0, 'bottom')}
                        className="text-xs font-semibold text-[#0F5C4D] hover:underline transition-colors"
                      >
                        الصفحة 1
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Free Download Inline Notice / Large-File Fallback */}
        {freeDownloadNotice && (
          <div
            className={`px-4 sm:px-6 py-2 text-xs flex flex-wrap items-center justify-between gap-2 border-t ${
              freeDownloadNotice.error
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-[#0F5C4D]/10 border-[#0F5C4D]/20 text-[#0F5C4D] font-semibold'
            }`}
          >
            <span>{freeDownloadNotice.error || freeDownloadNotice.message}</span>
            {freeDownloadNotice.fallbackUrl && (
              <a
                href={freeDownloadNotice.fallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1 bg-[#0F5C4D] hover:bg-[#0A4237] text-white rounded-md text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل PDF الآن</span>
              </a>
            )}
          </div>
        )}

        {/* Bottom Page Selector Strip */}
        {!loading && pages.length > 0 && (
          <div
            className={`px-4 sm:px-6 py-2.5 bg-white border-t border-[#E5E3DC] flex flex-wrap items-center gap-3 shrink-0 ${
              isExpanded ? 'justify-center' : 'justify-between'
            }`}
          >
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {pages.map((_, idx) => {
                const isSelected = displayedIndex === idx && !showPaywallPanel;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => animateFlipToIndex(idx, 'bottom')}
                    className={`w-8 h-8 rounded-md text-xs font-semibold font-mono-num transition-colors shrink-0 ${
                      isSelected
                        ? 'bg-[#0F5C4D] text-white'
                        : 'bg-[#F2EFE9] text-[#5C5A54] hover:text-[#141413]'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
              {!isExpanded &&
                (canDownloadFree ? (
                  <button
                    type="button"
                    onClick={handleFreeDownloadClick}
                    disabled={downloadingFree}
                    className="px-3 h-8 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white transition-colors shrink-0"
                  >
                    {downloadingFree ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>{downloadingFree ? 'جارٍ التحميل...' : 'تحميل PDF'}</span>
                  </button>
                ) : !isFree ? (
                  <>
                    <button
                      type="button"
                      onClick={openLockedPaywall}
                      className={`px-2.5 h-8 rounded-md text-xs font-semibold inline-flex items-center gap-1 transition-colors shrink-0 ${
                        showPaywallPanel || isLockedSlide
                          ? 'bg-[#141413] text-white'
                          : 'bg-[#F2EFE9] text-[#5C5A54] hover:text-[#141413]'
                      }`}
                    >
                      <Lock className="w-3 h-3" />
                      <span className="font-mono-num">
                        {remainingPages > 0 ? `+${remainingPages}` : 'النسخة الكاملة'}
                      </span>
                    </button>
                    {!note.isSample && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowCodeBox(true);
                          openLockedPaywall();
                        }}
                        className="sm:hidden px-2.5 h-8 rounded-md text-xs font-semibold inline-flex items-center gap-1 bg-[#FAF9F6] border border-[#E5E3DC] text-[#0F5C4D] shrink-0"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>كود</span>
                      </button>
                    )}
                  </>
                ) : null)}
            </div>

            {!isExpanded && (
              <div className="flex items-center gap-2 text-xs text-[#5C5A54] shrink-0">
                <button
                  type="button"
                  onClick={toggleFlipSound}
                  title={soundEnabled ? 'كتم صوت تقليب الصفحات' : 'تفعيل صوت تقليب الصفحات'}
                  aria-label={soundEnabled ? 'كتم صوت تقليب الصفحات' : 'تفعيل صوت تقليب الصفحات'}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    soundEnabled
                      ? 'bg-[#FAF9F6] border-[#E5E3DC] text-[#0F5C4D] hover:bg-[#F2EFE9]'
                      : 'bg-[#FAF9F6] border-[#E5E3DC] text-[#8E8B82] hover:text-[#141413]'
                  }`}
                >
                  {soundEnabled ? (
                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{soundEnabled ? 'الصوت' : 'صامت'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
