import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Download, LogIn, Play, X } from 'lucide-react';

const DISMISS_KEY = 'osama_howto_tile_dismissed_v1';
const POSITION_KEY = 'osama_howto_tile_position_v1';
const BUBBLE_SIZE = 64;
const DRAG_THRESHOLD = 6;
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

interface BubblePosition {
  x: number;
  y: number;
}

function defaultPosition(): BubblePosition {
  if (typeof window === 'undefined') return { x: 14, y: 0 };
  const bottomGap = window.innerWidth < 768 ? 104 : 28;
  return {
    x: 14,
    y: Math.max(12, window.innerHeight - BUBBLE_SIZE - bottomGap),
  };
}

function clampPosition(position: BubblePosition): BubblePosition {
  if (typeof window === 'undefined') return position;
  const maxX = Math.max(8, window.innerWidth - BUBBLE_SIZE - 8);
  const maxY = Math.max(8, window.innerHeight - BUBBLE_SIZE - 8);
  return {
    x: Math.min(Math.max(8, position.x), maxX),
    y: Math.min(Math.max(8, position.y), maxY),
  };
}

function readStoredPosition(): BubblePosition | null {
  try {
    const raw = window.localStorage.getItem(POSITION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BubblePosition>;
    if (typeof parsed.x !== 'number' || typeof parsed.y !== 'number') return null;
    return clampPosition({ x: parsed.x, y: parsed.y });
  } catch {
    return null;
  }
}

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Floating help bubble. One small square that opens a short menu with the two
 * how-to videos (entering the question bank, downloading a note). It can be dragged
 * anywhere and dismissed with the small X; position and dismissal are remembered on
 * the device.
 */
export function HowToVideoCard() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeVideo, setActiveVideo] = useState<(typeof VIDEOS)[number] | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : readDismissed()
  );
  const [position, setPosition] = useState<BubblePosition>({ x: 14, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ offsetX: number; offsetY: number; moved: boolean } | null>(null);

  useEffect(() => {
    setDismissed(readDismissed());
    setPosition(readStoredPosition() || defaultPosition());
    const onResize = () => setPosition((prev) => clampPosition(prev));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }, []);

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      if (!drag) return;
      const next = clampPosition({
        x: event.clientX - drag.offsetX,
        y: event.clientY - drag.offsetY,
      });
      if (
        Math.abs(next.x - position.x) > DRAG_THRESHOLD ||
        Math.abs(next.y - position.y) > DRAG_THRESHOLD
      ) {
        drag.moved = true;
      }
      setPosition(next);
    },
    [position.x, position.y]
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      dragRef.current = null;
      setDragging(false);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      if (!drag) return;
      if (drag.moved) {
        try {
          window.localStorage.setItem(POSITION_KEY, JSON.stringify(position));
        } catch {
          // Ignore storage errors
        }
        return;
      }
      setMenuOpen((prev) => !prev);
    },
    [position]
  );

  const dismiss = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    event.preventDefault();
    setDismissed(true);
    setMenuOpen(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  if (dismissed) return null;

  const menuLeft = Math.min(
    Math.max(8, position.x - Math.max(0, (MENU_WIDTH - BUBBLE_SIZE) / 2)),
    typeof window === 'undefined' ? position.x : window.innerWidth - MENU_WIDTH - 8
  );
  const menuBelow = position.y < 320;

  return (
    <>
      <div
        className="fixed z-40"
        style={{ left: position.x, top: position.y, touchAction: 'none' }}
      >
        {menuOpen && (
          <div
            className="absolute rounded-2xl border border-[#E5E3DC] bg-white shadow-[0_10px_30px_rgba(20,20,19,0.18)] overflow-hidden"
            style={{
              width: MENU_WIDTH,
              left: menuLeft - position.x,
              ...(menuBelow
                ? { top: BUBBLE_SIZE + 10 }
                : { bottom: BUBBLE_SIZE + 10 }),
            }}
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

        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-label="فيديوهات الشرح — طريقة الدخول وتحميل المذكرة"
          aria-expanded={menuOpen}
          className={`relative w-16 h-16 rounded-2xl overflow-hidden border border-[#D4AF37]/60 bg-gradient-to-br from-[#0F5C4D] via-[#0C4E42] to-[#07332A] shadow-[0_6px_18px_rgba(7,51,42,0.28)] select-none flex flex-col items-center justify-center gap-[2px] ${
            dragging ? 'scale-[1.05] cursor-grabbing' : 'cursor-grab transition-transform'
          }`}
        >
          <span className="pointer-events-none absolute -top-6 -end-6 w-[52px] h-[52px] rounded-full bg-[#D4AF37]/20 blur-[6px]" />
          <span className="pointer-events-none absolute inset-[3px] rounded-[13px] border border-white/10" />
          <Play className="relative w-5 h-5 text-white fill-current ms-[1px]" aria-hidden="true" />
          <span className="relative text-[8.5px] font-extrabold text-[#E6C77E] leading-none">
            شرح مصوّر
          </span>
        </button>

        <button
          type="button"
          onClick={dismiss}
          aria-label="إخفاء زر الشرح"
          className="absolute -top-2 -start-2 w-7 h-7 rounded-full bg-white text-[#5C5A54] border border-[#E5E3DC] shadow-md flex items-center justify-center hover:bg-[#F2EFE9] hover:text-[#141413]"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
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
