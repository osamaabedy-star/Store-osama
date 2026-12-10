import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  MessageCircle,
  ShieldCheck,
  X,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { buildWhatsAppUrl, toDirectDownloadUrl } from '../lib/whatsapp';
import type { PreviewPageItem, StoreSettings, StudyNote } from '../types';

interface FlipbookViewerModalProps {
  note: StudyNote;
  settings: StoreSettings;
  onClose: () => void;
}

export function FlipbookViewerModal({
  note,
  settings,
  onClose,
}: FlipbookViewerModalProps) {
  const [pages, setPages] = useState<string[]>(note.samplePages || []);
  const [loading, setLoading] = useState(!note.samplePages?.length);
  const [loadError, setLoadError] = useState('');
  const [currentIndex, setCurrentIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);

  const waUrl = buildWhatsAppUrl(note, settings);
  const isFree = note.price === 0;
  const freeDownloadUrl = isFree ? toDirectDownloadUrl(note.freeDownloadUrl) : '';

  useEffect(() => {
    let active = true;

    async function fetchPreviewPages() {
      if (note.samplePages && note.samplePages.length > 0) {
        setPages(note.samplePages.slice(0, 7));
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
          limit(7)
        );
        const snap = await getDocs(q);
        if (!active) return;
        const loaded = snap.docs
          .map((d) => d.data() as PreviewPageItem)
          .sort((a, b) => a.pageNumber - b.pageNumber)
          .map((item) => item.imageDataUrl);
        setPages(loaded.slice(0, 7));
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
  }, [note]);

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
            <div className="flex items-center gap-2 text-xs text-[#5C5A54]">
              <span>{note.grade}</span>
              <span aria-hidden="true">·</span>
              <span>{note.subject}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">
                {isFree ? 'مجانية' : `${note.price} ${settings.currency}`}
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-bold text-[#141413] truncate mt-0.5">
              {note.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isFree && freeDownloadUrl ? (
              <a
                href={freeDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>تحميل الملف مجاناً</span>
              </a>
            ) : !isFree ? (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-4 h-4" />
                <span>شراء واتساب</span>
              </a>
            ) : null}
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
            /* Page 8 Locked Paywall Slide -> Direct WhatsApp */
            <div className="w-full max-w-md mx-auto bg-white border border-[#E5E3DC] rounded-xl p-6 sm:p-8 text-center shadow-sm">
              <div className="w-12 h-12 rounded-full bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center mx-auto mb-4">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-[#141413] mb-2">
                انتهت صفحات المعاينة المجانية
              </h3>
              <p className="text-sm text-[#5C5A54] mb-6 font-mono-num">
                المذكرة الكاملة: {note.pageCount} صفحة · {note.price} {settings.currency}
              </p>

              <div className="flex flex-col gap-2.5">
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm font-semibold rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>طلب المذكرة عبر واتساب</span>
                </a>
                <button
                  type="button"
                  onClick={() => setCurrentIndex(0)}
                  className="w-full px-4 py-2.5 text-xs font-semibold text-[#5C5A54] hover:text-[#141413] transition-colors"
                >
                  العودة للصفحة 1
                </button>
              </div>
            </div>
          )}
        </div>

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
              {isFree && freeDownloadUrl ? (
                <a
                  href={freeDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 h-8 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white transition-colors shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تحميل PDF</span>
                </a>
              ) : !isFree ? (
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
