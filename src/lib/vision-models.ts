import { FilesetResolver } from "@mediapipe/tasks-vision";
import { missingTool } from "./connection";
import assets from "./face-framing-assets.json";

/** What people read when models cannot be used. */
export type VisionProblems = {
  /** This browser is too old for them. */
  unsupported: string;
  /** What does the work, as at the beginning of a sentence. */
  tool: string;
  /** Whoever has set up this ClipRune left them out. */
  missing: string;
  /** What a model is about, as in "face". */
  about: string;
};

/**
 * Loads what models for pictures need, and these models. Everything comes from
 * where this app is hosted, and only a worker can use it.
 */
export async function loadVision<Name extends string>(
  names: readonly Name[],
  problems: VisionProblems,
  signal: AbortSignal,
) {
  const asModule = isModuleWorker();
  if (!(await FilesetResolver.isSimdSupported(asModule)))
    throw new Error(problems.unsupported);
  keepRuntime();
  const models = await Promise.all(
    names.map(
      async (name) => [name, await loadModel(name, problems, signal)] as const,
    ),
  );
  const runtime = await FilesetResolver.forVisionTasks(
    assets.publicPath,
    asModule,
  );
  signal.throwIfAborted();
  return {
    runtime,
    models: Object.fromEntries(models) as Record<Name, Uint8Array<ArrayBuffer>>,
  };
}

async function loadModel(
  name: string,
  { tool, missing, about }: VisionProblems,
  signal: AbortSignal,
) {
  const model = assets.assets.find((asset) => asset.name === name)!;
  const response = await fetch(`${assets.publicPath}/${name}`, {
    signal,
  }).catch((error) => {
    signal.throwIfAborted();
    throw new Error(missingTool(tool), { cause: error });
  });
  if (!response.ok) throw new Error(missing);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== model.bytes)
    throw new Error(`The ${about} model did not load completely. Try again.`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0"));
  if (hash.join("") !== model.sha256)
    throw new Error(`The ${about} model could not be verified. Try again.`);
  return bytes;
}

/**
 * A bundler can start a classic worker where a module was asked for, and they
 * need different runtimes. Importing nothing only fails in a module.
 */
function isModuleWorker() {
  const { importScripts } = self as unknown as { importScripts: () => void };
  try {
    importScripts();
    return false;
  } catch (error) {
    if (error instanceof TypeError) return true;
    throw error;
  }
}

/**
 * The runtime forgets how to make itself after its first model. A module only
 * runs once, so there would be no second model.
 */
function keepRuntime() {
  let factory: unknown;
  Object.defineProperty(self, "ModuleFactory", {
    configurable: true,
    get: () => factory,
    set: (made: unknown) => (factory = made ?? factory),
  });
}
