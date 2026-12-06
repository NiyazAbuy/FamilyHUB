"use client";

import { Trash2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { cn } from "cn";

// Fraction of the row width past which releasing deletes.
const COMMIT_FRACTION = 0.35;
// Horizontal movement before the row starts following the finger; vertical
// scrolling wins below it.
const START_PX = 10;

// A list row that can be swiped left to delete (touch and pen; mouse users
// delete from the item's sheet or the selection mode). The red layer behind
// names the action.
export function SwipeRow({
  children,
  onDelete,
  label,
  disabled = false,
  className,
}: {
  children: ReactNode;
  onDelete: () => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const [offset, setOffset] = useState(0);
  const [animating, setAnimating] = useState(false);
  const start = useRef<{ x: number; y: number; id: number; swiping: boolean } | null>(null);
  const width = useRef(1);

  function reset() {
    setAnimating(true);
    setOffset(0);
  }

  return (
    <div className={cn("relative overflow-hidden", className)}>
      <div
        aria-hidden
        className="absolute inset-0 flex items-center justify-end gap-2 bg-destructive px-4 text-sm font-medium text-white"
      >
        <Trash2 className="size-4" />
        {label}
      </div>
      <div
        className={cn(
          "relative touch-pan-y bg-card",
          animating && "transition-transform duration-200 ease-out motion-reduce:transition-none",
        )}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
        onTransitionEnd={() => setAnimating(false)}
        onPointerDown={(event) => {
          if (disabled || event.pointerType === "mouse") return;
          width.current = event.currentTarget.offsetWidth || 1;
          start.current = {
            x: event.clientX,
            y: event.clientY,
            id: event.pointerId,
            swiping: false,
          };
        }}
        onPointerMove={(event) => {
          const s = start.current;
          if (!s || s.id !== event.pointerId) return;
          const dx = event.clientX - s.x;
          const dy = event.clientY - s.y;
          if (!s.swiping) {
            if (Math.abs(dy) > START_PX) {
              start.current = null;
              return;
            }
            if (dx > -START_PX) return;
            s.swiping = true;
            event.currentTarget.setPointerCapture(event.pointerId);
          }
          setAnimating(false);
          setOffset(Math.min(0, dx));
        }}
        onPointerUp={(event) => {
          const s = start.current;
          start.current = null;
          if (!s?.swiping) return;
          if (-offset > width.current * COMMIT_FRACTION) {
            setAnimating(true);
            setOffset(-width.current);
            onDelete();
          } else {
            reset();
          }
          event.preventDefault();
        }}
        onPointerCancel={() => {
          start.current = null;
          reset();
        }}
        onClickCapture={(event) => {
          // A swipe that moved the row is not a tap.
          if (offset !== 0) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
