import { ASPECTS, type Project, type WaveStyle } from "./types";

export type ShownWave = Exclude<WaveStyle, "auto">;
export const WAVE_SIZE = 14;

/** Recordings without video have a wave unless somebody turns it off. */
export const waveStyle = ({
  waveStyle = "auto",
  audioOnly,
}: Pick<Project, "waveStyle" | "audioOnly">): ShownWave =>
  waveStyle === "auto" ? (audioOnly ? "bars" : "none") : waveStyle;

/** Its size is a share of the short side. This is one of the frame's height. */
export const waveHeight = ({
  waveSize = WAVE_SIZE,
  aspect,
}: Pick<Project, "waveSize" | "aspect">) =>
  waveSize * Math.min(1, ASPECTS[aspect]);

/** Whether a wave has to stay flat until somebody has listened to the sound. */
export const lacksLevels = (
  project: Pick<Project, "waveStyle" | "audioOnly" | "waveform" | "demo">,
) =>
  waveStyle(project) !== "none" && !project.waveform?.levels && !project.demo;

/** A wave has the color of the captions unless somebody picks another. */
export const ACCENT = "accent";
export const waveColor = ({
  waveColor = ACCENT,
  accent,
}: Pick<Project, "waveColor" | "accent">) =>
  waveColor === ACCENT ? accent : waveColor;
