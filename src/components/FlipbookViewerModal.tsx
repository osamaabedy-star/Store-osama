import { useEffect, useRef, useState } from 'react';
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
  MessageCircle,
  ShieldCheck,
  ShoppingCart,
  Star,
  X,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  downloadFreeNote,
  redeemBundleSingleItem,
  redeemDownloadCode,
  type RedeemResult,
} from '../lib/downloadCode';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import {
  FIELD_LIMITS,
  normalizeGradeLabel,
  type PreviewPageItem,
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
  const [currentIndex, setCurrentIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);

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

  const handleCopyNoteLink = async () => {
    if (typeof window === 'undefined' || note.isSample) return;
    const shareUrl = `${window.location.origin}/?note=${encodeURIComponent(note.id)}`;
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

    async function fetchPreviewPages() {
      if (note.samplePages && note.samplePages.length > 0) {
        setPages(note.samplePages.slice(0, maxVisiblePages));
        setLoading(false);
        return;
      }

      setLoading(true);
      setLoadError('');
      const path = `notes/${note.id}/previewPages`;
      try {
        const q = query(
          collection(db, 'notes', note.id, 'previewPages'),
          orderBy('pageNumber', 'asc'),
          limit(maxVisiblePages)
        );
        const snap = await getDocs(q);
        if (!active) return;
        const loaded = snap.docs
          .map((d) => d.data() as PreviewPageItem)
          .sort((a, b) => a.pageNumber - b.pageNumber)
          .map((item) => item.imageDataUrl);
        setPages(loaded.slice(0, maxVisiblePages));
      } catch (err) {
        if (!active) return;
        setLoadError('تعذر تحميل صفحات المعاينة حالياً.');
        handleFirestoreError(err, OperationType.LIST, path);
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchPreviewPages();
    return () => {
      active = false;
    };
  }, [note, maxVisiblePages]);

  const remainingPages = Math.max(0, note.pageCount - pages.length);
  const totalSlides = isFree ? Math.max(1, pages.length) : pages.length + 1;
  const isLockedSlide = !isFree && currentIndex >= pages.length;

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        setCurrentIndex((prev) => Math.min(totalSlides - 1, prev + 1));
      } else if (e.key === 'ArrowRight') {
        setCurrentIndex((prev) => Math.max(0, prev - 1));
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, totalSlides]);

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

  return (
    <div
      className="fixed inset-0 z-50 bg-[#141413]/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5 protected-reader-surface"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      role="dialog"
      aria-modal="true"
      aria-label={`معاينة ${note.title}`}
    >
      <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl w-full max-w-4xl max-h-[96vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-3 bg-white border-b border-[#E5E3DC]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5A54]">
              <span>{normalizeGradeLabel(note.grade)}</span>
              <span aria-hidden="true">·</span>
              <span>{note.subject}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num inline-flex items-center gap-1.5">
                {note.originalPrice && note.originalPrice > note.price && (
                  <span className="line-through text-[#8E8B82]">
                    {note.originalPrice} {settings.currency}
                  </span>
                )}
                {isFree ? (
                  <span className="font-bold text-[#0F5C4D]">مجانية</span>
                ) : (
                  <span className="font-bold text-[#141413]">
                    {note.price} {settings.currency}
                  </span>
                )}
              </span>
              {note.isFeatured && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-bold text-[#141413]">
                    <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500 shrink-0" />
                    <span>الأكثر طلباً</span>
                  </span>
                </>
              )}
            </div>
            <h2 className="text-sm sm:text-base font-bold text-[#141413] truncate mt-0.5">
              {note.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
                      setCurrentIndex(pages.length);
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
              onClick={onClose}
              aria-label="إغلاق المعاينة"
              className="p-2 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {note.description?.trim() && (
          <div className="px-4 sm:px-6 py-2 bg-[#FAF9F6] border-b border-[#E5E3DC] text-xs text-[#5C5A54] leading-relaxed max-h-24 overflow-y-auto shrink-0">
            {note.description.trim()}
          </div>
        )}

        {/* Full-Image Flipbook Viewport */}
        <div
          className="flex-1 overflow-y-auto p-3 sm:p-5 flex flex-col items-center bg-[#F2EFE9]/80"
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current === null) return;
            const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
            const diff = endX - touchStartX.current;
            touchStartX.current = null;
            if (Math.abs(diff) > 45) {
              if (diff > 0) {
                setCurrentIndex((prev) => Math.min(totalSlides - 1, prev + 1));
              } else {
                setCurrentIndex((prev) => Math.max(0, prev - 1));
              }
            }
          }}
        >
          {loading ? (
            <div className="my-auto py-20 text-center">
              <div className="w-8 h-8 border-2 border-[#0F5C4D] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-sm text-[#5C5A54]">جارٍ تحميل صفحات المعاينة...</p>
            </div>
          ) : loadError ? (
            <div className="my-auto py-16 text-center max-w-sm">
              <p className="text-sm text-[#141413] font-medium">{loadError}</p>
            </div>
          ) : pages.length === 0 ? (
            <div className="my-auto py-16 text-center max-w-sm">
              <p className="text-sm text-[#5C5A54]">لا توجد صفحات معاينة مضافة لهذه المذكرة بعد.</p>
            </div>
          ) : !isLockedSlide ? (
            <div className="my-auto w-full flex flex-col items-center">
              {/* Uncropped Full Page Container */}
              <div className="relative inline-flex items-center justify-center bg-white border border-[#E5E3DC] rounded-lg shadow-md overflow-hidden max-w-full">
                <img
                  src={pages[currentIndex]}
                  alt={`صفحة ${currentIndex + 1} من ${note.title}`}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="block w-auto h-auto max-w-full max-h-[72vh] object-contain"
                />
                {/* Transparent shield over the entire image */}
                <div
                  className="absolute inset-0 z-10 bg-transparent"
                  onContextMenu={(e) => e.preventDefault()}
                  onDragStart={(e) => e.preventDefault()}
                  aria-hidden="true"
                />
              </div>

              {/* Navigation Arrows */}
              <div className="w-full max-w-xl flex items-center justify-between mt-3.5 gap-3">
                <button
                  type="button"
                  onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                  disabled={currentIndex === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-[#E5E3DC] rounded-lg text-xs font-semibold text-[#141413] hover:bg-[#FAF9F6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                  <span>السابقة</span>
                </button>

                <span className="text-xs font-semibold text-[#5C5A54] font-mono-num">
                  صفحة {currentIndex + 1} من {pages.length}
                </span>

                <button
                  type="button"
                  onClick={() => setCurrentIndex((prev) => Math.min(totalSlides - 1, prev + 1))}
                  disabled={isFree && currentIndex === pages.length - 1}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#141413] text-white rounded-lg text-xs font-semibold hover:bg-[#2A2926] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                >
                  <span>
                    {currentIndex === pages.length - 1 && !isFree ? 'متابعة' : 'التالية'}
                  </span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            /* Locked Paywall Slide -> WhatsApp OR Simple Download Code */
            <div className="my-auto w-full max-w-md mx-auto bg-white border border-[#E5E3DC] rounded-xl p-6 sm:p-8 text-center shadow-sm">
              <div className="w-12 h-12 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto mb-4">
                {unlockedResult ? (
                  <CheckCircle2 className="w-6 h-6" />
                ) : (
                  <Lock className="w-6 h-6" />
                )}
              </div>
              <h3 className="text-lg font-bold text-[#141413] mb-2">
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
                  <div className="bg-[#0F5C4D]/10 border border-[#0F5C4D]/20 rounded-lg p-3 text-xs font-semibold text-[#0F5C4D] text-center">
                    {unlockedResult.isBundle
                      ? unlockedResult.downloadedDirectly
                        ? 'تم تنزيل جميع ملفات الباقة على جهازك بنجاح، وتوقف الكود تلقائياً.'
                        : 'تم التحقق وتوقف الكود تلقائياً. يمكنك تنزيل الملفات أدناه:'
                      : unlockedResult.downloadedDirectly
                      ? 'تم تنزيل ملف PDF على جهازك بنجاح، وتوقف الكود تلقائياً.'
                      : 'تم التحقق وتوقف الكود تلقائياً. اضغط الزر أدناه لبدء تحميل الملف.'}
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

              <button
                type="button"
                onClick={() => setCurrentIndex(0)}
                className="w-full px-4 py-2 mt-2 text-xs font-semibold text-[#5C5A54] hover:text-[#141413] transition-colors"
              >
                العودة للصفحة 1
              </button>
            </div>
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
          <div className="px-4 sm:px-6 py-2.5 bg-white border-t border-[#E5E3DC] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {pages.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  className={`w-8 h-8 rounded-md text-xs font-semibold font-mono-num transition-colors shrink-0 ${
                    currentIndex === idx
                      ? 'bg-[#0F5C4D] text-white'
                      : 'bg-[#F2EFE9] text-[#5C5A54] hover:text-[#141413]'
                  }`}
                >
                  {idx + 1}
                </button>
              ))}
              {canDownloadFree ? (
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
                    onClick={() => setCurrentIndex(pages.length)}
                    className={`px-2.5 h-8 rounded-md text-xs font-semibold inline-flex items-center gap-1 transition-colors shrink-0 ${
                      isLockedSlide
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
                        setCurrentIndex(pages.length);
                      }}
                      className="sm:hidden px-2.5 h-8 rounded-md text-xs font-semibold inline-flex items-center gap-1 bg-[#FAF9F6] border border-[#E5E3DC] text-[#0F5C4D] shrink-0"
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>كود</span>
                    </button>
                  )}
                </>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5 text-xs text-[#5C5A54]">
              <ShieldCheck className="w-4 h-4 text-[#0F5C4D] shrink-0" />
              <span>{isFree ? 'مذكرة مجانية' : 'معاينة محمية'}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
