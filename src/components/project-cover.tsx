"use client";
import { useEffect, useRef, useState } from "react";
import { artworkOf } from "@/lib/artwork";
import { keepCovers, loadCovers, saveCover } from "@/lib/cover-store";
import { drawFrame } from "@/lib/render";
import { isDrawn, type Project } from "@/lib/types";
import { useFixedPictures } from "./frame-thumb";

const COVER = { width: 480, height: 270 };

/** Without anything that would be too small to read in a list. */
const plain = (project: Project): Project => ({
  ...project,
  aspect: "16:9",
  cues: [],
  broll: undefined,
  waveStyle: "none",
  // A recording is known by its cover art.
  ...(project.audioOnly && {
    frameMode: "card",
    frameBackground: "blur",
    cardShape: "source",
    cardSize: 160,
    cardPosition: 50,
    cropZoom: 100,
  }),
});

/** Keep a picture of the open project for the project list. */
export function useProjectCover(
  project: Project,
  time: number,
  still: HTMLCanvasElement | null | undefined,
) {
  const { id } = project;
  const pictures = useFixedPictures(project);
  // Only what the picture shows matters, not every edit of the project.
  const art =
    project.audioOnly &&
    [project.artwork ?? project.name, project.accent].join(" ");
  const drawn = isDrawn(project);
  const latest = useRef(project);
  useEffect(() => {
    latest.current = project;
  });
  useEffect(() => {
    if (!still && !drawn) return;
    // Cover art that is not there yet will be soon.
    if (latest.current.audioOnly && !artworkOf(latest.current)) return;
    let canvas = still;
    if (!canvas) {
      canvas = document.createElement("canvas");
      Object.assign(canvas, COVER);
      const context = canvas.getContext("2d");
      if (!context) return;
      const { width, height } = COVER;
      drawFrame(context, null, plain(latest.current), time, width, height);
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
  }, [id, drawn, art, pictures, time, still]);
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
