import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Play, X } from 'lucide-react';

/**
 * Compact square entry for the in-app how-to video.
 * The square sits on the store home page (outside the sections) and opens the
 * same video player in a modal.
 */
export function HowToVideoCard() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="طريقة الدخول للأسئلة — فيديو"
        className="group relative shrink-0 w-[74px] h-[74px] sm:w-[92px] sm:h-[92px] rounded-2xl overflow-hidden border border-[#D4AF37]/60 bg-gradient-to-br from-[#0F5C4D] via-[#0C4E42] to-[#07332A] shadow-[0_3px_10px_rgba(7,51,42,0.18)] transition-transform active:scale-[0.97]"
      >
        <span className="pointer-events-none absolute -top-7 -end-7 w-[64px] h-[64px] rounded-full bg-[#D4AF37]/20 blur-[6px]" />
        <span className="pointer-events-none absolute inset-[3px] rounded-[13px] border border-white/10" />
        <span className="relative flex h-full flex-col items-center justify-center gap-[3px] px-1">
          <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white text-[#0F5C4D] flex items-center justify-center shadow-sm transition-transform group-hover:scale-105">
            <Play className="w-3.5 h-3.5 fill-current ms-[1px]" aria-hidden="true" />
          </span>
          <span className="text-[9.5px] sm:text-[10.5px] font-extrabold text-white leading-tight">
            طريقة الدخول
          </span>
          <span className="text-[8px] sm:text-[9px] font-bold text-[#E6C77E] leading-none">
            فيديو دقيقة
          </span>
        </span>
      </button>

      {open &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="طريقة الدخول للأسئلة"
            className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-3"
            onClick={() => setOpen(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl overflow-hidden bg-[#07332A] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-white text-[12.5px] font-extrabold">طريقة الدخول للأسئلة</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="إغلاق الفيديو"
                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <video
                src="/media/howto-k7q2.mp4"
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[74vh] bg-black object-contain"
              />
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
