import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

export interface FloatingPosition {
  x: number;
  y: number;
}

export interface FloatingDrag {
  /** Inline position; empty until the visitor moves the button once. */
  style: React.CSSProperties;
  dragging: boolean;
  handlePointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  handlePointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  handlePointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  /** True when the last gesture was a drag, so the tap handler must do nothing. */
  wasDragged: () => boolean;
}

const DRAG_THRESHOLD = 5;
const EDGE = 8;

function clamp(position: FloatingPosition, width: number, height: number): FloatingPosition {
  if (typeof window === 'undefined') return position;
  const maxX = Math.max(EDGE, window.innerWidth - width - EDGE);
  const maxY = Math.max(EDGE, window.innerHeight - height - EDGE);
  return {
    x: Math.min(Math.max(EDGE, position.x), maxX),
    y: Math.min(Math.max(EDGE, position.y), maxY),
  };
}

function readStored(key: string): FloatingPosition | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FloatingPosition>;
    if (typeof parsed.x !== 'number' || typeof parsed.y !== 'number') return null;
    return { x: parsed.x, y: parsed.y };
  } catch {
    return null;
  }
}

function measure(key: string): { width: number; height: number } {
  const element = document.querySelector<HTMLElement>(`[data-float-key="${key}"]`);
  return {
    width: element?.offsetWidth || 140,
    height: element?.offsetHeight || 44,
  };
}

/**
 * Makes a floating button follow the visitor's finger: press and drag it anywhere on
 * screen, and it stays where it was left (also after a reload). A plain tap still runs
 * the button's own action, so dragging never swallows a click.
 */
export function useFloatingDrag(storageKey: string): FloatingDrag {
  const [position, setPosition] = useState<FloatingPosition | null>(null);
  const [dragging, setDragging] = useState(false);
  const gestureRef = useRef<{
    offsetX: number;
    offsetY: number;
    startX: number;
    startY: number;
    width: number;
    height: number;
    moved: boolean;
  } | null>(null);
  const lastMovedRef = useRef(false);

  useEffect(() => {
    const stored = readStored(storageKey);
    if (!stored) return;
    const { width, height } = measure(storageKey);
    setPosition(clamp(stored, width, height));
  }, [storageKey]);

  useEffect(() => {
    const onResize = () => {
      const { width, height } = measure(storageKey);
      setPosition((prev) => (prev ? clamp(prev, width, height) : prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [storageKey]);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    gestureRef.current = {
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      startX: event.clientX,
      startY: event.clientY,
      width: rect.width,
      height: rect.height,
      moved: false,
    };
    lastMovedRef.current = false;
    setPosition({ x: rect.left, y: rect.top });
    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best effort
    }
  }, []);

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    const distance = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);
    if (!gesture.moved && distance < DRAG_THRESHOLD) return;
    gesture.moved = true;
    lastMovedRef.current = true;
    setPosition(
      clamp(
        { x: event.clientX - gesture.offsetX, y: event.clientY - gesture.offsetY },
        gesture.width,
        gesture.height
      )
    );
  }, []);

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const gesture = gestureRef.current;
      gestureRef.current = null;
      setDragging(false);
      try {
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }
      if (!gesture || !gesture.moved) return;
      setPosition((prev) => {
        if (!prev) return prev;
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(prev));
        } catch {
          // Ignore storage errors
        }
        return prev;
      });
    },
    [storageKey]
  );

  const wasDragged = useCallback(() => lastMovedRef.current, []);

  return {
    style: position ? { left: position.x, top: position.y, right: 'auto', bottom: 'auto' } : {},
    dragging,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    wasDragged,
  };
}
