"use client";
import { useEffect, useEffectEvent, useState } from "react";

const carriesFiles = (event: DragEvent) =>
  event.dataTransfer?.types.includes("Files") ?? false;

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(target.tagName));

/** Accepts pictures from the clipboard, such as a screenshot. */
export function usePicturePaste(onPaste: (files: File[]) => void) {
  const receive = useEffectEvent(onPaste);
  useEffect(() => {
    const onClipboard = ({ clipboardData, target }: ClipboardEvent) => {
      const files = [...(clipboardData?.files ?? [])].filter(({ type }) =>
        type.startsWith("image/"),
      );
      // Copied text often comes with a picture of itself.
      const text = clipboardData?.types.includes("text/plain");
      if (!files.length || (text && typing(target))) return;
      receive(
        files.map(
          (file) => new File([file], "Pasted picture", { type: file.type }),
        ),
      );
    };
    window.addEventListener("paste", onClipboard);
    return () => window.removeEventListener("paste", onClipboard);
  }, []);
}

/**
 * Accept files anywhere in the window. Without this, a file that misses a
 * drop zone replaces the app in its tab. Returns whether files hover over it.
 */
export function useFileDrop(onDrop: (file: File, all: File[]) => void) {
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
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length) receive(files[0], files);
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
