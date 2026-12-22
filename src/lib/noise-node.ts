import type { NoiseSettings } from "./noise-remover";

const ready = new WeakSet<BaseAudioContext>();

/** Gets a context ready to remove noise while it plays. */
export async function loadNoiseRemover(context: BaseAudioContext) {
  if (ready.has(context)) return;
  // The browser gets this file as it is, so it has to be plain JavaScript. It
  // is only loaded once, however often somebody asks.
  await context.audioWorklet.addModule(
    new URL("./noise-remover.js", import.meta.url),
  );
  ready.add(context);
}

export type NoiseNode = {
  node: AudioNode;
  set: (settings: NoiseSettings) => void;
  close: () => void;
};
/** Undefined until the context is ready for it. */
export function createNoiseNode(
  context: BaseAudioContext,
  settings: NoiseSettings,
): NoiseNode | undefined {
  if (!ready.has(context)) return undefined;
  const node = new AudioWorkletNode(context, "noise-remover", {
    channelCount: 2,
    processorOptions: settings,
  });
  return {
    node,
    set: (settings) => node.port.postMessage(settings),
    close() {
      node.disconnect();
      node.port.postMessage(null);
    },
  };
}
