import { describe, expect, it } from "vitest";
import {
  buildFaceFramingResult,
  faceBoxFocus,
  faceFramingInputError,
  faceFramingResultError,
  faceSampleTimes,
  type FaceSample,
} from "../src/lib/face-framing";
import { cropFocusAtTime } from "../src/lib/crop-motion";
import { frameRect } from "../src/lib/framing";
import type { FaceFramingInput } from "../src/lib/face-framing-protocol";

export const framingInput = (): FaceFramingInput => ({
  sourceBlob: new Blob(["MP4"]),
  start: 2,
  end: 5,
  sourceDuration: 12,
  sourceWidth: 960,
  sourceHeight: 540,
  aspect: "9:16",
  currentFocus: { x: 50, y: 50 },
});
const box = (x: number, y = 150) => ({
  x,
  y,
  width: 140,
  height: 140,
  confidence: 0.9,
});
const samples = (): FaceSample[] =>
  faceSampleTimes(2, 5).map((time, index) => ({
    time,
    faces: [box(100 + index * 60)],
  }));

describe("bounded geometric face framing", () => {
  it("uses crop travel on the active axis, including portrait sources", () => {
    const input = framingInput();
    expect(faceBoxFocus(box(410), input)).toEqual({ x: 50, y: 50 });
    expect(faceBoxFocus(box(0), input).x).toBe(0);
    expect(faceBoxFocus(box(900), input).x).toBe(100);
    expect(
      faceBoxFocus(box(200, 410), {
        ...input,
        sourceWidth: 540,
        sourceHeight: 960,
        aspect: "16:9",
      }).y,
    ).toBe(50);
    expect(faceBoxFocus(box(300), { ...input, aspect: "16:9" })).toEqual({
      x: 50,
      y: 50,
    });
  });

  it("lets a zoomed crop follow a face on both axes and stay on it", () => {
    const input: FaceFramingInput = {
      ...framingInput(),
      aspect: "16:9",
      zoom: 2,
    };
    // At 2x a 480 × 270 window travels 480 px across and 270 px down.
    expect(faceBoxFocus(box(410, 200), input)).toEqual({ x: 50, y: 50 });
    const corner = faceBoxFocus(box(170, 65), input);
    expect(corner.x).toBeCloseTo(0);
    expect(corner.y).toBeCloseTo(0);
    const faceAt = (index: number) => box(100 + index * 90, 100 + index * 30);
    const result = buildFaceFramingResult(
      faceSampleTimes(2, 5).map((time, index) => ({
        time,
        faces: [faceAt(index)],
      })),
      input,
    );
    expect(faceFramingResultError(result, input)).toBeUndefined();
    const focus = cropFocusAtTime(
      { cropX: 50, cropKeyframes: result.points },
      5,
    );
    const crop = frameRect(960, 540, 1920, 1080, "fill", focus.x, focus.y, 2);
    const face = faceAt(6);
    expect(crop.sx).toBeLessThanOrEqual(face.x);
    expect(crop.sx + crop.sw).toBeGreaterThanOrEqual(face.x + face.width);
    expect(crop.sy).toBeLessThanOrEqual(face.y);
    expect(crop.sy + crop.sh).toBeGreaterThanOrEqual(face.y + face.height);
    for (const zoom of [0.9, 3.1, NaN])
      expect(faceFramingInputError({ ...input, zoom })).toMatch(/zoom/);
  });

  it("bounds samples and deduplicates near endpoints while preserving exact source bounds", () => {
    const values = faceSampleTimes(33.1, 123.1);
    expect(values).toHaveLength(181);
    expect(values[0]).toBe(33.1);
    expect(values.at(-1)).toBe(123.1);
    expect(faceSampleTimes(2, 3 + 1e-9)).toEqual([2, 2.5, 3 + 1e-9]);
    expect(faceSampleTimes(2, 2 + 1e-9)).toEqual([2, 2 + 1e-9]);
    expect(() => faceSampleTimes(0, 90.01)).toThrow();
  });

  it("returns no proposal for decoded no-face frames without clearing caller points", () => {
    const input = framingInput();
    const result = buildFaceFramingResult(
      samples().map((s) => ({ ...s, faces: [] })),
      input,
    );
    expect(result).toMatchObject({
      status: "no-faces",
      points: [],
      detectedFrames: 0,
      missingFaceFrames: 7,
    });
    expect(input.currentFocus).toEqual({ x: 50, y: 50 });
  });

  it("follows geometric continuity when confidence ordering changes and holds gaps", () => {
    const input = framingInput();
    input.currentFocus.x = 0;
    const data = samples().map((s) => ({ ...s, faces: [box(700), box(100)] }));
    data[2].faces = [];
    data[3].faces = [];
    const result = buildFaceFramingResult(data, input);
    expect(result.multipleFaceFrames).toBe(5);
    expect(result.missingFaceFrames).toBe(2);
    const before = cropFocusAtTime(
      { cropX: 50, cropKeyframes: result.points },
      2.5,
    );
    expect(before.x).toBeLessThan(10);
    for (const time of [2.5, 2.75, 3, 3.25, 3.5])
      expect(
        cropFocusAtTime({ cropX: 50, cropKeyframes: result.points }, time),
      ).toEqual(before);
  });

  it("preserves a source-end held point but rejects missing interior coverage", () => {
    const input = framingInput(),
      data = samples();
    data[data.length - 1] = { time: input.end, faces: [], missing: true };
    const result = buildFaceFramingResult(data, input);
    expect(result.missingDecodedFrames).toBe(1);
    expect(result.points.at(-1)?.time).toBe(input.end);
    data[2] = { time: data[2].time, faces: [], missing: true };
    expect(() => buildFaceFramingResult(data, input)).toThrow("decoded");
    expect(() => buildFaceFramingResult(data.slice(1), input)).toThrow("cover");
  });

  it("validates generated tracks and contains detected faces after margin-limited simplification", () => {
    const input = framingInput(),
      data = samples(),
      result = buildFaceFramingResult(data, input);
    expect(faceFramingResultError(result, input)).toBeUndefined();
    for (const sample of data) {
      const focus = cropFocusAtTime(
          { cropX: 50, cropKeyframes: result.points },
          sample.time,
        ),
        crop = frameRect(960, 540, 720, 1280, "fill", focus.x, focus.y),
        face = sample.faces[0];
      expect(face.x).toBeGreaterThanOrEqual(crop.sx);
      expect(face.x + face.width).toBeLessThanOrEqual(crop.sx + crop.sw);
    }
  });

  it("filters invalid boxes and clips finite partial boxes to the source", () => {
    const input = framingInput(),
      data = samples().map((s) => ({
        ...s,
        faces: [
          { ...box(0), confidence: NaN },
          { ...box(10), width: -1 },
        ],
      }));
    expect(buildFaceFramingResult(data, input).status).toBe("no-faces");
    data[0].faces = [box(-20)];
    expect(buildFaceFramingResult(data, input).points[0].x).toBe(0);
  });

  it("rejects malformed results, impossible counts, out-of-range points and wrong model versions", () => {
    const input = framingInput(),
      result = buildFaceFramingResult(samples(), input);
    for (const change of [
      { sampledFrames: 200 },
      { detectedFrames: 8 },
      { runtime: "latest" },
      { points: [{ time: 1, x: 50, y: 50 }, ...result.points] },
      { maxSimplificationErrorPx: Infinity },
      { status: "no-faces" },
      { warnings: [100] },
    ])
      expect(
        faceFramingResultError(
          { ...result, ...change } as typeof result,
          input,
        ),
      ).toBeTruthy();
  });

  it("rejects unsupported source sizes, ranges, dimensions, aspects and focus before work", () => {
    expect(faceFramingInputError(framingInput())).toBeUndefined();
    for (const change of [
      { sourceBlob: new Blob() },
      { start: -1 },
      { end: 13 },
      { sourceDuration: Infinity },
      { sourceWidth: 0 },
      { sourceWidth: 4097, sourceHeight: 2160 },
      { aspect: "bad" },
      { currentFocus: { x: NaN, y: 0 } },
    ])
      expect(
        faceFramingInputError({
          ...framingInput(),
          ...change,
        } as FaceFramingInput),
      ).toBeTruthy();
    const huge = new Blob(["large"]);
    Object.defineProperty(huge, "size", { value: 500 * 1024 * 1024 + 1 });
    expect(
      faceFramingInputError({ ...framingInput(), sourceBlob: huge }),
    ).toContain("500 MiB");
  });
});
