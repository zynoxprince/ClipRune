import { useEffect, useEffectEvent, type RefObject } from "react";

/**
 * Wheel events that may be handled instead of scrolling or zooming the page.
 * React's own listeners are passive, so they cannot prevent that. Pinching a
 * trackpad arrives here as well, as a wheel event with Ctrl.
 */
export function useWheel(
  ref: RefObject<HTMLElement | null>,
  handler: (event: WheelEvent) => void,
) {
  const onWheel = useEffectEvent(handler);
  useEffect(() => {
    const element = ref.current;
    const listen = (event: WheelEvent) => onWheel(event);
    element?.addEventListener("wheel", listen, { passive: false });
    return () => element?.removeEventListener("wheel", listen);
  }, [ref]);
}

/** How much a pinch or Ctrl+wheel step zooms; above 1 is closer. */
export const wheelZoom = (event: WheelEvent) =>
  Math.exp(-Math.max(-50, Math.min(50, event.deltaY)) * 0.01);
