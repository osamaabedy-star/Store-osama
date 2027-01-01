import { useCallback, useEffect, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Download, LogIn, Play, X } from 'lucide-react';
import { useFloatingDrag } from '../lib/useFloatingDrag';

const MENU_WIDTH = 246;

const VIDEOS = [
  {
    id: 'entry',
    title: 'طريقة الدخول لبنك الأسئلة',
    subtitle: 'دقيقة واحدة · من الصف إلى أول سؤال',
    src: '/media/howto-k7q2.mp4',
    Icon: LogIn,
  },
  {
    id: 'download',
    title: 'طريقة تحميل المذكرة',
    subtitle: 'من البحث إلى الملف على جهازك',
    src: '/media/howto-download-v3.mp4',
    Icon: Download,
  },
] as const;

interface HowToVideoCardProps {
  /** The owner can hide the button for good from the dashboard. */
  hidden?: boolean;
}

/**
 * Floating «شرح مصوّر» button. Same behaviour as the certificates button: it stays
 * on screen while the page scrolls, the small × hides it for this visit only (it is
 * back on the next reload), and the owner can hide it for good from the dashboard.
 * Tapping it opens the two short how-to videos.
 */
export function HowToVideoCard({ hidden = false }: HowToVideoCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeVideo, setActiveVideo] = useState<(typeof VIDEOS)[number] | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const drag = useFloatingDrag('osama_howto_float_pos_v1');

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const dismiss = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    event.preventDefault();
    setDismissed(true);
    setMenuOpen(false);
  }, []);

  if (hidden || dismissed) return null;

  return (
    <>
      <div
        className={`fixed z-40 print:hidden ${
          drag.style.left === undefined ? 'bottom-24 right-3 sm:bottom-6 sm:right-6' : ''
        }`}
        style={drag.style}
      >
        {menuOpen && (
          <div
            className="absolute bottom-full mb-2 right-0 rounded-2xl border border-[#E5E3DC] bg-white shadow-[0_10px_30px_rgba(20,20,19,0.18)] overflow-hidden"
            style={{ width: MENU_WIDTH }}
            role="menu"
            aria-label="فيديوهات الشرح"
          >
            <div className="px-3 py-2 bg-[#F7F5EF] border-b border-[#E5E3DC]">
              <span className="text-[11px] font-extrabold text-[#0B4A3E]">فيديوهات الشرح</span>
            </div>
            {VIDEOS.map((video) => (
              <button
                key={video.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setActiveVideo(video);
                  setMenuOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-right hover:bg-[#F7F5EF] transition-colors border-b border-[#F0EDE6] last:border-b-0"
              >
                <span className="w-8 h-8 rounded-full bg-[#0F5C4D] text-white flex items-center justify-center shrink-0">
                  <video.Icon className="w-4 h-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-extrabold text-[#141413] leading-tight">
                    {video.title}
                  </span>
                  <span className="block text-[10px] font-bold text-[#8E8B82] leading-tight mt-0.5">
                    {video.subtitle}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="relative">
          <button
            type="button"
            data-float-key="osama_howto_float_pos_v1"
            onPointerDown={drag.handlePointerDown}
            onPointerMove={drag.handlePointerMove}
            onPointerUp={drag.handlePointerUp}
            onPointerCancel={drag.handlePointerUp}
            onClick={() => {
              if (drag.wasDragged()) return;
              setMenuOpen((prev) => !prev);
            }}
            style={{ touchAction: 'none' }}
            aria-label="شرح مصوّر — فيديوهات طريقة الدخول وتحميل المذكرة"
            aria-expanded={menuOpen}
            className={`inline-flex items-center gap-2 pr-3.5 pl-3 py-2.5 rounded-full bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-extrabold shadow-[0_6px_20px_rgba(15,92,77,0.35)] border border-[#0A4237]/40 select-none transition-[background-color,transform,box-shadow] duration-150 ${
              drag.dragging
                ? 'scale-105 shadow-[0_10px_28px_rgba(15,92,77,0.45)] cursor-grabbing'
                : 'cursor-grab active:scale-95'
            }`}
          >
            <Play className="w-4 h-4 shrink-0 fill-current" aria-hidden="true" />
            <span>شرح مصوّر</span>
          </button>
          <button
            type="button"
            onClick={dismiss}
            aria-label="إخفاء زر الشرح"
            className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-white border border-[#E5E3DC] text-[#5C5A54] shadow flex items-center justify-center"
          >
            <X className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {activeVideo &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={activeVideo.title}
            className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-3"
            onClick={() => setActiveVideo(null)}
          >
            <div
              className="w-full max-w-sm rounded-2xl overflow-hidden bg-[#07332A] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-white text-[12.5px] font-extrabold">{activeVideo.title}</span>
                <button
                  type="button"
                  onClick={() => setActiveVideo(null)}
                  aria-label="إغلاق الفيديو"
                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <video
                src={activeVideo.src}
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
