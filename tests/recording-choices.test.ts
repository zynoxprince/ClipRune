import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  keepChoices,
  readChoices,
  type RecordingChoices,
} from "../src/lib/recording-choices";

const usual: RecordingChoices = {
  devices: { facing: "user" },
  countdown: 3,
  script: "",
  speed: 140,
  views: true,
  headphones: false,
};
let stored: Record<string, string> = {};
beforeEach(() => {
  stored = {};
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => void (stored[key] = value),
  });
});
afterEach(() => vi.unstubAllGlobals());

it("remembers how somebody likes to record", () => {
  expect(readChoices()).toEqual(usual);
  const own: RecordingChoices = {
    devices: { facing: "environment", microphone: "none", camera: "abc" },
    countdown: 10,
    script: "Hello there",
    speed: 180,
    views: false,
    headphones: true,
  };
  keepChoices(own);
  expect(readChoices()).toEqual(own);
});

it("keeps everything that still makes sense, and only that", () => {
  const key = "cliprune:recording";
  stored[key] = JSON.stringify({
    devices: { facing: "up" },
    countdown: 7,
    script: "Still good",
    speed: 9_000,
    views: "sometimes",
    headphones: 2,
    more: true,
  });
  expect(readChoices()).toEqual({ ...usual, script: "Still good" });
  for (const broken of ["", "{", "null", "[]", "7", '"text"']) {
    stored[key] = broken;
    expect(readChoices(), broken).toEqual(usual);
  }
});

it("does without a place to remember them", () => {
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new DOMException("Not allowed.", "SecurityError");
    },
    setItem: () => {
      throw new DOMException("No room.", "QuotaExceededError");
    },
  });
  keepChoices(usual);
  expect(readChoices()).toEqual(usual);
});
