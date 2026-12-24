import { afterEach, expect, it, vi } from "vitest";
import { downloadTranslation } from "@/lib/translation-file";
import type { TranslationRun } from "@/lib/types";

const { download } = vi.hoisted(() => ({
  download: vi.fn<(blob: Blob, name: string) => void>(),
}));
vi.mock("@/lib/media", async (original) => ({
  ...(await original<typeof import("@/lib/media")>()),
  download,
}));
afterEach(() => download.mockClear());

const run: TranslationRun = {
  ...{ id: "run/1", createdAt: 5, model: "some/model" },
  ...{ language: "Chinese (Traditional)", status: "complete", cost: 0.01 },
  source: [{ id: "a", start: 0, end: 2, text: "Hello" }],
  translated: [{ id: "a", text: "你好" }],
};

it("keeps a paid translation as a file, with what it is a translation of", async () => {
  downloadTranslation(
    { name: "हिन्दी: Talk?", duration: 10, fileName: "talk.mp4" },
    run,
  );
  const [[blob, name]] = download.mock.calls;
  // A name that every system takes, with the vowels of Hindi.
  expect(name).toBe("हिन्दी Talk.Chinese Traditional-run1.translation.json");
  expect(blob.type).toBe("application/json");
  const { exportedAt, ...file } = JSON.parse(await blob.text());
  expect(new Date(exportedAt).getTime()).toBeGreaterThan(0);
  expect(file).toEqual({
    ...{ application: "ClipRune", version: 1, kind: "translation-result" },
    project: { name: "हिन्दी: Talk?", duration: 10, fileName: "talk.mp4" },
    run,
  });
});
