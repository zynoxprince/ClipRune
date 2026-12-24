import { beforeEach, describe, expect, it, vi } from "vitest";

const device = vi.hoisted(() => ({
  writesMp4: vi.fn(),
  offlineTools: vi.fn(),
  keepTools: vi.fn(),
  removeTools: vi.fn(),
  keptSpeechModels: vi.fn(),
  keepSpeechModel: vi.fn(),
  removeSpeechModels: vi.fn(),
}));
vi.mock("@/lib/mp4-support", () => ({ writesMp4: device.writesMp4 }));
vi.mock("@/lib/offline-copy", () => device);
vi.mock("@/lib/speech-model-store", () => device);

import {
  getEverything,
  keptBytes,
  lookAtTools,
  missingBytes,
  removeEverything,
} from "@/lib/offline-tools";
import { getSpeechModel } from "@/lib/speech-models";

const tiny = getSpeechModel("tiny");
const base = getSpeechModel("base");
beforeEach(() => {
  vi.resetAllMocks();
  device.writesMp4.mockResolvedValue(false);
  device.offlineTools.mockImplementation(async () => ({
    mp4: { kept: 0, missing: 30 },
    faces: { kept: 15, missing: 0 },
    speech: { kept: 0, missing: 14 },
  }));
  device.keptSpeechModels.mockResolvedValue([]);
});

describe("what works offline", () => {
  it("counts the speech model as a part of its tool", async () => {
    const before = (await lookAtTools("tiny"))!;
    expect(before.speech.missing).toBe(14 + tiny.modelDownloadBytes);
    expect(missingBytes(before)).toBe(44 + tiny.modelDownloadBytes);
    expect(keptBytes(before)).toBe(15);
    device.keptSpeechModels.mockResolvedValue([tiny, base]);
    const after = (await lookAtTools("tiny"))!;
    expect(after.speech.missing).toBe(14);
    expect(keptBytes(after)).toBe(
      15 + tiny.modelDownloadBytes + base.modelDownloadBytes,
    );
  });

  it("asks for the model that is used", async () => {
    device.keptSpeechModels.mockResolvedValue([tiny]);
    const { speech } = (await lookAtTools("base"))!;
    expect(speech.missing).toBe(14 + base.modelDownloadBytes);
    expect(speech.kept).toBe(tiny.modelDownloadBytes);
  });

  it("needs the converter for MP3 even where the browser writes MP4", async () => {
    expect(await lookAtTools("tiny")).toMatchObject({
      ...{ writesMp4: false, mp4: { missing: 30 } },
    });
    device.writesMp4.mockResolvedValue(true);
    expect(await lookAtTools("tiny")).toMatchObject({
      ...{ writesMp4: true, mp4: { missing: 30 } },
    });
  });

  it("is nothing before the studio itself is here", async () => {
    device.offlineTools.mockResolvedValue(undefined);
    expect(await lookAtTools("tiny")).toBeUndefined();
  });
});

describe("getting everything ready", () => {
  const start = (onProgress = vi.fn()) => {
    const { signal } = new AbortController();
    return getEverything("tiny", { signal, onProgress });
  };

  it("brings what is missing and counts it as one", async () => {
    device.keepTools.mockImplementation(async (_tools, { onProgress }) => {
      onProgress(20);
      onProgress(44);
    });
    device.keepSpeechModel.mockImplementation(async (_id, { onProgress }) =>
      onProgress(1_000),
    );
    const onProgress = vi.fn();
    await start(onProgress);
    expect(device.keepTools.mock.calls[0][0]).toEqual(["mp4", "speech"]);
    expect(device.keepSpeechModel.mock.calls[0][0]).toBe("tiny");
    expect(onProgress.mock.calls.flat()).toEqual([20, 44, 1_044]);
  });

  it("does not bring a model twice", async () => {
    device.keptSpeechModels.mockResolvedValue([tiny]);
    await start();
    expect(device.keepSpeechModel).not.toHaveBeenCalled();
  });

  it("stops at the first problem", async () => {
    device.keepTools.mockRejectedValue(new Error("No room"));
    await expect(start()).rejects.toThrow("No room");
    expect(device.keepSpeechModel).not.toHaveBeenCalled();
  });
});

it("makes room by removing tools and models", async () => {
  await removeEverything();
  expect(device.removeTools).toHaveBeenCalledOnce();
  expect(device.removeSpeechModels).toHaveBeenCalledOnce();
});
