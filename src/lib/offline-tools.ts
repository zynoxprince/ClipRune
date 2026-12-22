import { writesMp4 } from "./mp4-support";
import {
  keepTools,
  offlineTools,
  removeTools,
  type ToolState,
} from "./offline-copy";
import { OFFLINE_TOOLS, type OfflineTool } from "./offline-store";
import {
  keepSpeechModel,
  keptSpeechModels,
  removeSpeechModels,
} from "./speech-model-store";
import { getSpeechModel, type SpeechModelId } from "./speech-models";

export type OfflineState = Record<OfflineTool, ToolState>;

const sum = (tools: OfflineState, part: keyof ToolState) =>
  OFFLINE_TOOLS.reduce((bytes, tool) => bytes + tools[tool][part], 0);
/** Bytes that would still have to come to have everything here. */
export const missingBytes = (tools: OfflineState) => sum(tools, "missing");
/** Bytes that can make room for something else. */
export const keptBytes = (tools: OfflineState) => sum(tools, "kept");

/** What works without a connection, or nothing before the studio itself does. */
export async function lookAtTools(
  speech: SpeechModelId,
): Promise<OfflineState | undefined> {
  const [tools, native, models] = await Promise.all([
    offlineTools(),
    writesMp4(),
    keptSpeechModels(),
  ]);
  if (!tools) return;
  // The converter is only for browsers that cannot write MP4 themselves.
  if (native) tools.mp4.missing = 0;
  for (const { modelDownloadBytes } of models)
    tools.speech.kept += modelDownloadBytes;
  if (!models.some(({ id }) => id === speech))
    tools.speech.missing += getSpeechModel(speech).modelDownloadBytes;
  return tools;
}

/** Brings everything that is missing. What has come before an error stays. */
export async function getEverything(
  speech: SpeechModelId,
  {
    signal,
    onProgress,
  }: { signal: AbortSignal; onProgress: (bytes: number) => void },
): Promise<void> {
  const tools = await lookAtTools(speech);
  if (!tools) throw new Error("The studio itself is not kept here yet.");
  const wanted = OFFLINE_TOOLS.filter((tool) => tools[tool].missing);
  let files = 0;
  await keepTools(wanted, {
    signal,
    onProgress: (bytes) => onProgress((files = bytes)),
  });
  if ((await keptSpeechModels()).some(({ id }) => id === speech)) return;
  await keepSpeechModel(speech, {
    signal,
    onProgress: (bytes) => onProgress(files + bytes),
  });
}

/** Makes room. Everything comes back when it is needed. */
export async function removeEverything(): Promise<void> {
  await removeTools();
  await removeSpeechModels();
}
