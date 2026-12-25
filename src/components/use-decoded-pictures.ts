import { useEffect } from "react";
import type { Project } from "@/lib/types";

/**
 * Has the pictures decoded that a project and its clips bring with them.
 * Everything that shows one is drawn again when it is there.
 */
export function useDecodedPictures(
  project: Project | null | undefined,
  setting: "logo" | "behindPicture",
  load: (url: string) => Promise<void>,
  onProblem: (message: string) => void,
) {
  const urls = [
    project,
    ...(project?.clips.map(({ appearance }) => appearance) ?? []),
  ]
    .map((settings) => settings?.[setting])
    .filter((url) => !!url)
    .join("\n");
  useEffect(() => {
    if (!urls) return;
    for (const url of new Set(urls.split("\n")))
      load(url).catch((error: Error) => onProblem(error.message));
  }, [urls, load, onProblem]);
}
