import { download, safeName } from "./media";
import type { Project, TranslationRun } from "./types";

/** Keeps a paid translation outside of ClipRune, along with its originals. */
export function downloadTranslation(
  { name, duration, fileName }: Pick<Project, "name" | "duration" | "fileName">,
  run: TranslationRun,
) {
  const archive = {
    application: "ClipRune",
    version: 1,
    kind: "translation-result",
    exportedAt: new Date().toISOString(),
    project: { name, duration, fileName },
    run,
  };
  download(
    new Blob([JSON.stringify(archive, null, 2)], { type: "application/json" }),
    `${safeName(name)}.${safeName(run.language)}-${safeName(run.id)}.translation.json`,
  );
}
