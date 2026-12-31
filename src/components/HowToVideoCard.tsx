import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Play, X } from 'lucide-react';

const DISMISS_KEY = 'osama_howto_tile_dismissed_v1';
const POSITION_KEY = 'osama_howto_tile_position_v1';
const TILE_SIZE = 78;
const DRAG_THRESHOLD = 6;

interface TilePosition {
  x: number;
  y: number;
}

function defaultPosition(): TilePosition {
  if (typeof window === 'undefined') return { x: 12, y: 0 };
  const mobileBar = window.innerWidth < 768 ? 96 : 24;
  return {
    x: 12,
    y: Math.max(12, window.innerHeight - TILE_SIZE - mobileBar),
  };
}

function clampPosition(position: TilePosition): TilePosition {
  if (typeof window === 'undefined') return position;
  const maxX = Math.max(8, window.innerWidth - TILE_SIZE - 8);
  const maxY = Math.max(8, window.innerHeight - TILE_SIZE - 8);
  return {
    x: Math.min(Math.max(8, position.x), maxX),
    y: Math.min(Math.max(8, position.y), maxY),
  };
}

function readStoredPosition(): TilePosition | null {
  try {
    const raw = window.localStorage.getItem(POSITION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TilePosition>;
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
 * Floating square that opens the "طريقة الدخول لبنك الأسئلة" video.
 * It can be dragged anywhere on the screen and dismissed with the small X; both the
 * position and the dismissal are remembered on the device.
 */
export function HowToVideoCard() {
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [position, setPosition] = useState<TilePosition>({ x: 12, y: 0 });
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

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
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
  }, [position.x, position.y]);

  const handlePointerUp = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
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
    setOpen(true);
  }, [position]);

  const dismiss = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    event.preventDefault();
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  if (dismissed) return null;

  return (
    <>
      <div
        className="fixed z-40"
        style={{ left: position.x, top: position.y, touchAction: 'none' }}
      >
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-label="طريقة الدخول لبنك الأسئلة — فيديو"
          className={`group relative w-[78px] h-[78px] rounded-2xl overflow-hidden border border-[#D4AF37]/60 bg-gradient-to-br from-[#0F5C4D] via-[#0C4E42] to-[#07332A] shadow-[0_6px_18px_rgba(7,51,42,0.28)] select-none ${
            dragging ? 'scale-[1.04] cursor-grabbing' : 'cursor-grab transition-transform'
          }`}
        >
          <span className="pointer-events-none absolute -top-7 -end-7 w-[64px] h-[64px] rounded-full bg-[#D4AF37]/20 blur-[6px]" />
          <span className="pointer-events-none absolute inset-[3px] rounded-[13px] border border-white/10" />
          <span className="relative flex h-full flex-col items-center justify-center gap-[3px] px-1 pt-1">
            <span className="w-7 h-7 rounded-full bg-white text-[#0F5C4D] flex items-center justify-center shadow-sm">
              <Play className="w-3.5 h-3.5 fill-current ms-[1px]" aria-hidden="true" />
            </span>
            <span className="text-[9px] font-extrabold text-white leading-[1.15]">طريقة الدخول</span>
            <span className="text-[8.5px] font-extrabold text-[#E6C77E] leading-none">لبنك الأسئلة</span>
          </span>
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="إخفاء زر طريقة الدخول"
          className="absolute -top-1.5 -start-1.5 w-5 h-5 rounded-full bg-white text-[#5C5A54] border border-[#E5E3DC] shadow-sm flex items-center justify-center hover:bg-[#F2EFE9] hover:text-[#141413]"
        >
          <X className="w-3 h-3" aria-hidden="true" />
        </button>
      </div>

      {open &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="طريقة الدخول لبنك الأسئلة"
            className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-3"
            onClick={() => setOpen(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl overflow-hidden bg-[#07332A] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-white text-[12.5px] font-extrabold">طريقة الدخول لبنك الأسئلة</span>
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
