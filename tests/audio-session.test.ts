import { afterEach, beforeEach, expect, it, vi } from "vitest";

let page: { audioSession?: { type: string } };
let sessions: typeof import("../src/lib/audio-session");
beforeEach(async () => {
  page = { audioSession: { type: "auto" } };
  vi.stubGlobal("navigator", page);
  vi.resetModules();
  sessions = await import("../src/lib/audio-session");
});
afterEach(() => void vi.unstubAllGlobals());
const type = () => page.audioSession!.type;

it("lets mixed sound be heard with the ring switch off", () => {
  sessions.startsToPlay();
  expect(type()).toBe("playback");
});

it("gives a microphone to a page that has played something", () => {
  sessions.startsToPlay();
  const end = sessions.startsToListen();
  expect(type()).toBe("play-and-record");
  // Another one, such as the next microphone that somebody tries.
  const endOther = sessions.startsToListen();
  end();
  end();
  expect(type()).toBe("play-and-record");
  // Something can also be played for the first time meanwhile.
  sessions.startsToPlay();
  expect(type()).toBe("play-and-record");
  endOther();
  expect(type()).toBe("playback");
});

it("leaves everything as it was if nothing was played", () => {
  sessions.startsToListen()();
  expect(type()).toBe("auto");
});

it("is not needed anywhere else", () => {
  delete page.audioSession;
  sessions.startsToPlay();
  sessions.startsToListen()();
  expect(page).toEqual({});
});
