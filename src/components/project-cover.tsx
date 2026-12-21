"use client";
import { useEffect, useRef, useState } from "react";
import { keepCovers, loadCovers, saveCover } from "@/lib/cover-store";
import { drawFrame } from "@/lib/render";
import type { Project } from "@/lib/types";

const COVER = { width: 480, height: 270 };

/** Keep a picture of the open project for the project list. */
export function useProjectCover(
  project: Project,
  time: number,
  still: HTMLCanvasElement | null | undefined,
) {
  const { id, demo } = project;
  // Only what the picture shows matters, not every edit of the project.
  const latest = useRef(project);
  useEffect(() => {
    latest.current = project;
  });
  useEffect(() => {
    if (!still && !demo) return;
    let canvas = still;
    if (!canvas) {
      canvas = document.createElement("canvas");
      Object.assign(canvas, COVER);
      const context = canvas.getContext("2d");
      if (!context) return;
      const plain: Project = {
        ...latest.current,
        aspect: "16:9",
        cues: [],
        broll: undefined,
      };
      drawFrame(context, null, plain, time, COVER.width, COVER.height);
    }
    const picture = canvas;
    const timer = setTimeout(
      () =>
        picture.toBlob(
          (image) => {
            // A missing cover only costs a nicer project list.
            if (image) saveCover(id, image).catch(() => undefined);
          },
          "image/jpeg",
          0.82,
        ),
      400,
    );
    return () => clearTimeout(timer);
  }, [id, demo, time, still]);
}

/** Covers for the project list, by project id. */
export function useCovers(projects: readonly Project[]) {
  const [covers, setCovers] = useState<ReadonlyMap<string, Blob>>(new Map());
  const ids = projects.map((project) => project.id).join();
  useEffect(() => {
    let current = true;
    const known = ids.split(",");
    keepCovers(known)
      .then(() => loadCovers(known))
      .then((found) => current && setCovers(found))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [ids]);
  return covers;
}

/** Draws the picture itself, so no address has to be made and released. */
export function ProjectCover({ image }: { image: Blob }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    createImageBitmap(image)
      .then((bitmap) => {
        const element = canvas.current;
        if (current && element) {
          element.width = bitmap.width;
          element.height = bitmap.height;
          element.getContext("2d")?.drawImage(bitmap, 0, 0);
        }
        bitmap.close();
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [image]);
  return failed ? null : <canvas ref={canvas} aria-hidden="true" />;
}
