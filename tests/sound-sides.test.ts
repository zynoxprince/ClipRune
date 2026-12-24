import { describe, expect, it } from "vitest";
import { createSideMeter } from "../src/lib/sound-sides";
import { noise } from "./fixtures/noisy-voice";

const length = 9600;
const times = (sound: Float32Array, by: number) =>
  sound.map((value) => value * by);
const sum = (...sounds: Float32Array[]) =>
  sounds[0].map((_, at) => sounds.reduce((all, sound) => all + sound[at], 0));
/** Whether both sides of a sound have to be heard on both sides. */
function isUnlike(...planes: Float32Array[]) {
  const meter = createSideMeter();
  // It is told as they come.
  for (let at = 0; at < length; at += 4096)
    meter.add(planes.map((plane) => plane.subarray(at, at + 4096)));
  return meter.areUnlike();
}
// Noises whose seeds are close to each other have much in common.
const [voice, other, room] = [1, 1_009, 100_003].map((seed) =>
  noise(length / 48_000, 0.1, { rate: 48_000, seed }),
);
const silence = new Float32Array(length);

describe("the sides of a sound", () => {
  it("are fine if both of them hear about the same", () => {
    expect(isUnlike(voice, voice)).toBe(false);
    // Somebody sits further to the left, in a room with an echo.
    const left = sum(voice, times(room, 0.3));
    const right = sum(times(voice, 0.7), times(other, 0.3));
    expect(isUnlike(left, right)).toBe(false);
    expect(isUnlike(right, left)).toBe(false);
  });
  it("are not if a microphone was only connected to one of them", () => {
    expect(isUnlike(voice, silence)).toBe(true);
    expect(isUnlike(silence, voice)).toBe(true);
    // A little of it can be heard on the other side of many cables.
    expect(isUnlike(voice, times(voice, 0.1))).toBe(true);
    expect(isUnlike(times(voice, 0.4), voice)).toBe(true);
  });
  it("are not if each has a microphone of its own", () => {
    expect(isUnlike(voice, times(other, 0.9))).toBe(true);
  });
  it("must not be put together if nothing would be left of them", () => {
    expect(isUnlike(voice, times(voice, -1))).toBe(false);
  });
  it("do not matter where there is only one, or nothing to hear", () => {
    expect(isUnlike(voice)).toBe(false);
    expect(isUnlike(silence, silence)).toBe(false);
    expect(createSideMeter().areUnlike()).toBe(false);
  });
  it("are those that people hear of more than two channels", () => {
    // The microphones of a recorder, and two that people wear.
    expect(isUnlike(room, room, voice, voice)).toBe(false);
    expect(isUnlike(times(room, 0.1), times(room, 0.1), voice, other)).toBe(
      true,
    );
  });
});
