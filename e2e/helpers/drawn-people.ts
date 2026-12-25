import type { BrowserContext, TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";

/** A face made of a few shapes, so that no test needs a picture of a person. */
function face(mouth: "shut" | "open", width = 170) {
  const drop = mouth === "open" ? 16 : 0;
  const eye = (x: number) => `
    <ellipse cx="${x}" cy="92" rx="11" ry="6" fill="#fbf7f2"/>
    <circle cx="${x}" cy="92" r="5.6" fill="#4b3a2a"/>
    <circle cx="${x}" cy="92" r="2.6" fill="#0c0908"/>
    <path d="M${x - 13} 90 Q${x} 80 ${x + 13} 90" stroke="#3a281e"
      stroke-width="2.6" fill="none"/>
    <path d="M${x - 15} 77 Q${x} 68 ${x + 15} 76" stroke="#2c1d15"
      stroke-width="5" fill="none" stroke-linecap="round"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 220"
    width="${width}" height="${width * 1.1}">
    <defs><radialGradient id="skin" cx="45%" cy="40%" r="65%">
      <stop offset="0" stop-color="#f0c7a6"/>
      <stop offset=".7" stop-color="#d9a27c"/>
      <stop offset="1" stop-color="#9c6a4b"/>
    </radialGradient></defs>
    <rect x="72" y="150" width="56" height="70" fill="#b98261"/>
    <ellipse cx="100" cy="82" rx="68" ry="74" fill="#2f1f17"/>
    <path fill="url(#skin)" d="M46 90 Q44 44 100 42 Q156 44 154 90 Q154 132
      130 158 Q116 174 100 174 Q84 174 70 158 Q46 132 46 90 Z"/>
    ${eye(75)}${eye(125)}
    <path d="M100 88 L93 122 Q100 128 107 122" stroke="#a56f50"
      stroke-width="3" fill="none" stroke-linecap="round"/>
    <ellipse cx="94" cy="123" rx="3" ry="2" fill="#7c4c36"/>
    <ellipse cx="106" cy="123" rx="3" ry="2" fill="#7c4c36"/>
    <path fill="#a84848" d="M80 143 Q92 136 100 139 Q108 136 120 143
      Q100 ${152 + drop} 80 143 Z"/>
    <path fill="#3a1216" d="M84 143 Q100 143 116 143 Q100 ${146 + drop}
      84 143 Z"/>
  </svg>`;
}

/**
 * Somebody in a green shirt who sits in the middle of a picture of 960 × 540,
 * in front of a bright wall with a dark window. Lasts for three seconds.
 */
export async function drawnSpeaker(
  context: BrowserContext,
  testInfo: TestInfo,
) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 960, height: 540 });
  await page.setContent(`<body style="margin:0;background:#c9d3dc">
    <svg xmlns="http://www.w3.org/2000/svg" width="960" height="540">
      <rect x="60" y="60" width="180" height="240" fill="#26323d"/>
      <path fill="#2f7d4f" d="M250 540 Q262 400 390 372 L440 356 H520
        L570 372 Q698 400 710 540 Z"/>
      <svg x="358" y="110">${face("shut", 244)}</svg>
    </svg></body>`);
  const picture = testInfo.outputPath("speaker.png");
  await page.screenshot({ path: picture });
  await page.close();
  const film = testInfo.outputPath("speaker.mp4");
  execFileSync("ffmpeg", [
    ...["-hide_banner", "-loglevel", "error", "-y"],
    ...["-loop", "1", "-framerate", "30", "-t", "3", "-i", picture],
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart"],
    film,
  ]);
  return film;
}

/** The middles of the two faces, in pixels of the video. */
export const LEFT = 165;
export const RIGHT = 785;

/**
 * Two drawn people in a wide picture of 960 × 540. The left one talks for
 * three seconds, and then the right one for as long.
 */
export async function drawnConversation(
  context: BrowserContext,
  testInfo: TestInfo,
) {
  const page = await context.newPage();
  const pictures: string[] = [];
  for (const mouth of ["shut", "open"] as const) {
    await page.setContent(
      `<body style="margin:0;background:transparent">${face(mouth)}</body>`,
    );
    pictures.push(testInfo.outputPath(`${mouth}.png`));
    await page
      .locator("svg")
      .screenshot({ path: pictures.at(-1), omitBackground: true });
  }
  await page.close();
  const film = testInfo.outputPath("conversation.mp4");
  // Mouths change between the moments that ClipRune looks at.
  const talking = "gt(mod(t+0.05,0.4),0.2)";
  const at = (x: number) => `overlay=x=${x - 85}:y=150`;
  execFileSync("ffmpeg", [
    ...["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi"],
    ...["-i", "color=c=0x5b6b7a:size=960x540:rate=30:duration=6"],
    ...pictures.flatMap((picture) => ["-i", picture]),
    "-filter_complex",
    [
      `[0][1]${at(LEFT)}[a]`,
      `[a][1]${at(RIGHT)}[b]`,
      `[b][2]${at(LEFT)}:enable='lt(t,3)*${talking}'[c]`,
      `[c][2]${at(RIGHT)}:enable='gte(t,3)*${talking}'`,
    ].join(";"),
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p"],
    ...["-movflags", "+faststart", film],
  ]);
  return film;
}
