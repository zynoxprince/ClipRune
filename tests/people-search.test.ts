import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WIDE = "selfie_segmenter_landscape.tflite";
const SQUARE = "selfie_segmenter.tflite";
const { open, supported, runtime, files } = vi.hoisted(() => ({
  open: vi.fn(),
  supported: vi.fn(),
  runtime: vi.fn(),
  /** Real ones are bigger, and not a part of the repository. */
  files: {
    "selfie_segmenter_landscape.tflite": Uint8Array.of(1, 2, 3, 4, 5),
    "selfie_segmenter.tflite": Uint8Array.of(6, 7, 8),
  },
}));
vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { isSimdSupported: supported, forVisionTasks: runtime },
  ImageSegmenter: { createFromOptions: open },
}));

vi.mock("../src/lib/face-framing-assets.json", () => ({
  default: {
    publicPath: "/models",
    assets: Object.entries(files).map(([name, bytes]) => ({
      ...{ name, bytes: bytes.length },
      sha256: createHash("sha256").update(bytes).digest("hex"),
    })),
  },
}));

import { loadPeopleSearch } from "../src/lib/people-search";
import { loadVision } from "../src/lib/vision-models";

const PROBLEMS = {
  ...{ unsupported: "Too old.", tool: "What does it" },
  ...{ missing: "Not here.", about: "test" },
};
/** What was fetched, and what comes back instead of the real thing. */
let fetched: string[];
let instead: Record<string, () => Response | Promise<Response>>;
const close = vi.fn();

beforeEach(() => {
  fetched = [];
  instead = {};
  supported.mockReset().mockResolvedValue(true);
  runtime.mockReset().mockResolvedValue("runtime");
  open.mockReset().mockImplementation(async () => ({
    close,
    segment(image: { width: number }, tell: (result: unknown) => void) {
      const shares = new Float32Array([0.1, 0.9]);
      const mask = { getAsFloat32Array: () => shares };
      tell({ confidenceMasks: [mask] });
      // The model uses the same memory for the next picture.
      shares.fill(image.width);
    },
  }));
  // Nothing in a module worker can import a script.
  vi.stubGlobal("self", {
    importScripts() {
      throw new TypeError("Module scripts don't support importScripts().");
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const name = url.split("/").at(-1)!;
      fetched.push(name);
      return instead[name]?.() ?? new Response(files[name as typeof WIDE]);
    }),
  );
});
afterEach(() => void vi.unstubAllGlobals());

describe("loading what finds people", () => {
  const signal = new AbortController().signal;

  it("takes the model that was made for the shape of a picture", async () => {
    const searchFor = await loadPeopleSearch(signal);
    expect(fetched.sort()).toEqual([SQUARE, WIDE].sort());
    expect(open).not.toHaveBeenCalled();
    const wide = await searchFor({ width: 960, height: 540 });
    expect(wide.size).toEqual({ width: 256, height: 144 });
    for (const size of [
      { width: 540, height: 960 },
      { width: 960, height: 960 },
      { width: 1100, height: 1000 },
    ])
      expect((await searchFor(size)).size).toEqual({ width: 256, height: 256 });
    // Each of them is only opened once, and only if somebody needs it.
    await searchFor({ width: 640, height: 480 });
    expect(open).toHaveBeenCalledTimes(2);
    const buffers = open.mock.calls.map(
      ([, { baseOptions }]) => baseOptions.modelAssetBuffer.length,
    );
    expect(buffers).toEqual([files[WIDE].length, files[SQUARE].length]);
  });

  it("keeps what it has found, although the model does not", async () => {
    const searchFor = await loadPeopleSearch(signal);
    const { find } = await searchFor({ width: 960, height: 540 });
    const shares = find({ width: 256 } as ImageData);
    expect([...shares].map((share) => share.toFixed(1))).toEqual([
      ...["0.1", "0.9"],
    ]);
  });

  it("says what is wrong with this browser or installation", async () => {
    supported.mockResolvedValue(false);
    await expect(loadPeopleSearch(signal)).rejects.toThrow(
      "This browser cannot tell people from what is behind them.",
    );
    expect(fetched).toEqual([]);
    supported.mockResolvedValue(true);
    instead[WIDE] = () => new Response("", { status: 404 });
    await expect(loadPeopleSearch(signal)).rejects.toThrow(
      "This installation cannot tell people from what is behind them.",
    );
  });
});

describe("a model", () => {
  const load = (signal = new AbortController().signal) =>
    loadVision([WIDE], PROBLEMS, signal);

  it("is the one that was reviewed, whole and unchanged", async () => {
    const { models, runtime: made } = await load();
    expect(models[WIDE]).toEqual(files[WIDE]);
    expect(made).toBe("runtime");
    instead[WIDE] = () => new Response(new Uint8Array(12));
    await expect(load()).rejects.toThrow(
      "The test model did not load completely. Try again.",
    );
    instead[WIDE] = () => new Response(Uint8Array.of(1, 2, 3, 4, 6));
    await expect(load()).rejects.toThrow(
      "The test model could not be verified. Try again.",
    );
  });

  it("can be out of reach, or not be needed anymore", async () => {
    instead[WIDE] = () => Promise.reject(new TypeError("Failed to fetch"));
    await expect(load()).rejects.toThrow(/^What does it/);
    await expect(load(AbortSignal.abort())).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("gets the runtime for the kind of worker that it is in", async () => {
    await load();
    expect(runtime).toHaveBeenLastCalledWith("/models", true);
    vi.stubGlobal("self", { importScripts() {} });
    await load();
    expect(runtime).toHaveBeenLastCalledWith("/models", false);
    // It would forget how to make itself, and there could be no second model.
    const scope = self as unknown as { ModuleFactory?: string };
    scope.ModuleFactory = "factory";
    scope.ModuleFactory = undefined;
    expect(scope.ModuleFactory).toBe("factory");
  });
});
