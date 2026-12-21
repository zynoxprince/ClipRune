"use client";
import { useEffect, useEffectEvent, useState } from "react";

const carriesFiles = (event: DragEvent) =>
  event.dataTransfer?.types.includes("Files") ?? false;

/**
 * Accept files anywhere in the window. Without this, a file that misses a
 * drop zone replaces the app in its tab. Returns whether files hover over it.
 */
export function useFileDrop(onDrop: (file: File) => void) {
  const [hovering, setHovering] = useState(false);
  const receive = useEffectEvent(onDrop);
  useEffect(() => {
    // Enter and leave also fire for every element inside the window.
    let depth = 0;
    const onEnter = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth++;
      setHovering(true);
    };
    const onOver = (event: DragEvent) => {
      if (carriesFiles(event)) event.preventDefault();
    };
    const onLeave = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setHovering(false);
    };
    const onFile = (event: DragEvent) => {
      depth = 0;
      setHovering(false);
      // A drop zone inside the page has already dealt with it.
      if (event.defaultPrevented || !carriesFiles(event)) return;
      event.preventDefault();
      const file = event.dataTransfer?.files[0];
      if (file) receive(file);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onFile);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onFile);
    };
  }, []);
  return hovering;
}
