import { describe, it, expect } from "vitest";
import { createProject, type Project } from "../src/lib/types";
import {
  captureFaceFramingTarget,
  faceFramingTargetIsCurrent,
  faceFramingUnavailableReason,
} from "../src/lib/face-framing-target";

function fixture() {
  const project = createProject("Faces", 120, "faces.mp4", 1920, 1080);
  project.cropKeyframes = [
    { time: 0, x: 10, y: 50 },
    { time: 20, x: 90, y: 50 },
  ];
  project.clips = [{ id: "chosen", title: "Chosen", start: 10, end: 30 }];
  const blob = new Blob(["source"]);
  return {
    project,
    blob,
    target: captureFaceFramingTarget(project, project.clips[0], blob, 7),
  };
}

describe("face framing proposal ownership", () => {
  it("starts from the actual inherited or clip-specific focus at the clip's source time", () => {
    const { project, blob, target } = fixture();
    expect(target.input.currentFocus).toEqual({ x: 50, y: 50 });
    project.clips[0] = {
      ...project.clips[0],
      appearance: { cropX: 75, cropY: 30, cropKeyframes: [], aspect: "1:1" },
    };
    const custom = captureFaceFramingTarget(project, project.clips[0], blob, 7);
    expect(custom.input.currentFocus).toEqual({ x: 75, y: 30 });
    expect(custom.input).toMatchObject({ start: 10, end: 30, aspect: "1:1" });
  });

  it("keeps a proposal through unrelated edits and semantically equal restored points", () => {
    const { project, blob, target } = fixture();
    const changed: Project = {
      ...project,
      name: "Renamed",
      cues: [{ id: "new", start: 0, end: 1, text: "New speech" }],
      captionStyle: "clean",
      cropKeyframes: structuredClone(project.cropKeyframes),
      clips: [
        { ...project.clips[0], title: "New title" },
        { id: "other", title: "Other", start: 50, end: 60 },
      ],
    };
    expect(faceFramingTargetIsCurrent(target, changed, blob, 7)).toBe(true);
    expect(faceFramingTargetIsCurrent(target, changed, blob, 7, "other")).toBe(
      false,
    );
    expect(
      faceFramingTargetIsCurrent(target, changed, new Blob(["source"]), 7),
    ).toBe(false);
    expect(faceFramingTargetIsCurrent(target, changed, blob, 8)).toBe(false);
    expect(faceFramingTargetIsCurrent(target, null, blob, 7)).toBe(false);
  });

  it.each([
    { id: "another" },
    { width: 1080 },
    { height: 1920 },
    { duration: 121 },
    { aspect: "1:1" },
    { frameMode: "fit" },
    { frameMode: "split" },
    { cropZoom: 150 },
    { cropX: 25 },
    { cropY: 25 },
    { cropKeyframes: [] },
    { clips: [] },
    { clips: [{ id: "chosen", title: "Trimmed", start: 11, end: 30 }] },
    {
      clips: [
        {
          id: "chosen",
          title: "New framing",
          start: 10,
          end: 30,
          appearance: { cropX: 25 },
        },
      ],
    },
  ] as Partial<Project>[])(
    "rejects changed source or crop geometry: %j",
    (change) => {
      const { project, blob, target } = fixture();
      expect(
        faceFramingTargetIsCurrent(target, { ...project, ...change }, blob, 7),
      ).toBe(false);
    },
  );

  it("uses the chosen clip's effective settings and enforces real-source and range limits", () => {
    const { project, blob } = fixture();
    expect(faceFramingUnavailableReason(project, undefined, blob)).toMatch(
      /Select a clip/,
    );
    expect(
      faceFramingUnavailableReason(project, project.clips[0], undefined),
    ).toMatch(/Reattach/);
    expect(
      faceFramingUnavailableReason(
        { ...project, demo: true },
        project.clips[0],
        blob,
      ),
    ).toMatch(/Import/);
    expect(
      faceFramingUnavailableReason(
        project,
        { ...project.clips[0], end: 101 },
        blob,
      ),
    ).toMatch(/90 seconds/);
    expect(
      faceFramingUnavailableReason(
        project,
        { ...project.clips[0], appearance: { frameMode: "fit" } },
        blob,
      ),
    ).toMatch(/Fill frame/);
    expect(
      faceFramingUnavailableReason(
        project,
        { ...project.clips[0], appearance: { aspect: "16:9" } },
        blob,
      ),
    ).toMatch(/full source/);
    // Zoomed in, even a matching shape has room to move.
    const zoomed = {
      ...project.clips[0],
      appearance: { aspect: "16:9" as const, cropZoom: 150 },
    };
    expect(faceFramingUnavailableReason(project, zoomed, blob)).toBeUndefined();
    expect(captureFaceFramingTarget(project, zoomed, blob, 7).input.zoom).toBe(
      1.5,
    );
    expect(
      captureFaceFramingTarget(project, project.clips[0], blob, 7).input,
    ).not.toHaveProperty("zoom");
  });
});
