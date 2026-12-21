import type { PointerEvent as ReactPointerEvent } from "react";

/** Movement below this many pixels is a click, not a drag. */
const DRAG_THRESHOLD = 3;

/**
 * Follow a pressed pointer until it is released, at most once per frame.
 * Escape, an interrupted touch or the element disappearing cancels the drag.
 */
export function followPointer(
  event: ReactPointerEvent<HTMLElement>,
  {
    move,
    done,
    cancel,
    threshold = DRAG_THRESHOLD,
  }: {
    move: (pointer: PointerEvent) => void;
    /** Called on release, with false when it was only a click. */
    done?: (dragged: boolean) => void;
    cancel?: () => void;
    threshold?: number;
  },
) {
  const element = event.currentTarget;
  const { pointerId, clientX, clientY } = event;
  element.setPointerCapture(pointerId);
  let latest: PointerEvent | null = null;
  let dragged = threshold === 0;
  let frame = 0;
  const flush = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (latest) move(latest);
    latest = null;
  };
  const onMove = (pointer: PointerEvent) => {
    if (pointer.pointerId !== pointerId) return;
    dragged ||=
      Math.hypot(pointer.clientX - clientX, pointer.clientY - clientY) >=
      threshold;
    if (!dragged) return;
    latest = pointer;
    frame ||= requestAnimationFrame(flush);
  };
  const release = () => {
    element.removeEventListener("pointermove", onMove);
    element.removeEventListener("pointerup", onUp);
    element.removeEventListener("pointercancel", onCancel);
    document.removeEventListener("lostpointercapture", onLost, true);
    window.removeEventListener("keydown", onKey, true);
    if (element.hasPointerCapture(pointerId))
      element.releasePointerCapture(pointerId);
  };
  const onUp = (pointer: PointerEvent) => {
    if (pointer.pointerId !== pointerId) return;
    flush();
    release();
    done?.(dragged);
  };
  const onCancel = () => {
    cancelAnimationFrame(frame);
    release();
    cancel?.();
  };
  // A removed element gets no further events; the document hears about it.
  const onLost = (pointer: PointerEvent) => {
    if (pointer.pointerId === pointerId) onCancel();
  };
  const onKey = (key: KeyboardEvent) => {
    if (key.key !== "Escape") return;
    key.preventDefault();
    key.stopPropagation();
    onCancel();
  };
  element.addEventListener("pointermove", onMove);
  element.addEventListener("pointerup", onUp);
  element.addEventListener("pointercancel", onCancel);
  document.addEventListener("lostpointercapture", onLost, true);
  window.addEventListener("keydown", onKey, true);
}
