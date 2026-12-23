import { describe, expect, it } from "vitest";
import { isScreenRecording } from "../src/lib/screen-recordings";

describe("files that are called like a recording of a screen", () => {
  it.each([
    "Screen Recording 2026-12-20 at 10.15.42.mov",
    // macOS puts a narrow space before AM and PM, and Unicode can be split up.
    "Screen Recording 2026-12-20 at 10.15.42\u202fAM.mov",
    "Screen_Recording_20261220_101542_Chrome.mp4",
    "Screen Recording (3).mov",
    "Screencast from 2026-12-20 10-15-42.webm",
    "Screencast From 2026-12-20 14-50-25.mp4",
    "screen-capture.webm",
    "my screenrecording final.mp4",
    "Tutorial (screen recording).mp4",
    "Screen_20261220_101542.mp4",
    "screen-20261220-101542.mp4",
    "RPReplay_Final1766225742.mov",
    "Bildschirmaufnahme 2026-12-20 um 10.15.42.mov",
    "Enregistrement de l’écran 2026-12-20 à 10.15.42.mov",
    "Grabación de pantalla 2026-12-20 a las 10.15.42.mov",
    "Grabación de pantalla.mov".normalize("NFD"),
    "Gravação de Tela 2026-12-20.mov",
    "Registrazione schermo 2026-12-20 alle 10.15.42.mov",
    "Запись экрана 2026-12-20.mov",
    "画面収録 2026-12-20 10.15.42.mov",
    "屏幕录制 2026-12-20.mov",
    "화면 기록 2026-12-20.mov",
  ])("%s", (name) => {
    expect(isScreenRecording(name)).toBe(true);
  });

  it.each([
    "Interview.mp4",
    "green screen recording.mp4",
    "Blue-Screen-Capture.mov",
    "split screen recording.mp4",
    "widescreen recording.mp4",
    "Big screen premiere.mp4",
    "Screen test 2.mov",
    "screenplay.mp4",
    "Screen 2026.mp4",
    "My screen 20261220.mp4",
    "Recording 2026-12-20.webm",
    "recorded on screen.mp4",
    "",
  ])("not “%s”", (name) => {
    expect(isScreenRecording(name)).toBe(false);
  });
});
