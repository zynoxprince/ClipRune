import { wrapCaption, captionDirection } from "./caption-layout";
import { ASPECTS, type Project } from "./types";
import { frameRect } from "./framing";
import { activeCue } from "./transcript";
import { cropFocusAtTime } from "./crop-motion";
export function outputSize(project: Project, height = 1280) {
  const ratio = ASPECTS[project.aspect];
  return { width: Math.round((height * ratio) / 2) * 2, height };
}
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | HTMLCanvasElement | null,
  project: Project,
  time: number,
  width: number,
  height: number,
) {
  ctx.direction = "ltr";
  ctx.fillStyle = project.backgroundColor ?? "#111817";
  ctx.fillRect(0, 0, width, height);
  const sourceReady =
    video && (!("readyState" in video) || video.readyState >= 2);
  const sourceWidth =
    video && ("videoWidth" in video ? video.videoWidth : video.width);
  const sourceHeight =
    video && ("videoHeight" in video ? video.videoHeight : video.height);
  if (sourceReady && video && sourceWidth && sourceHeight) {
    const mode = project.frameMode ?? "fill";
    if (mode === "fit" && project.frameBackground === "blur") {
      const back = frameRect(sourceWidth, sourceHeight, width, height, "fill");
      const bleed = Math.max(width, height) * 0.035;
      ctx.save();
      ctx.filter = `blur(${bleed / 2}px)`;
      ctx.drawImage(
        video,
        back.sx,
        back.sy,
        back.sw,
        back.sh,
        -bleed,
        -bleed,
        width + bleed * 2,
        height + bleed * 2,
      );
      ctx.restore();
      ctx.fillStyle = "#00000044";
      ctx.fillRect(0, 0, width, height);
    }
    const focus = cropFocusAtTime(project, time);
    const r = frameRect(
      sourceWidth,
      sourceHeight,
      width,
      height,
      mode,
      focus.x,
      focus.y,
    );
    ctx.drawImage(video, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
  } else if (project.demo) {
    const g = ctx.createLinearGradient(0, 0, width, height);
    g.addColorStop(0, "#364946");
    g.addColorStop(0.5, "#182d2e");
    g.addColorStop(1, "#0c161b");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    const x = width * 0.5 + Math.sin(time * 0.2) * width * 0.15,
      y = height * 0.34;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, width * 0.6);
    glow.addColorStop(0, "#90a77655");
    glow.addColorStop(1, "#90a77600");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(width * 0.5, height * 0.4);
    ctx.rotate(time * 0.05);
    ctx.strokeStyle = "#d4f77d";
    ctx.lineWidth = width * 0.003;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.ellipse(
        0,
        0,
        width * 0.22,
        width * (0.07 + i * 0.021),
        i * 0.24,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = "#ffffff77";
    ctx.textAlign = "center";
    ctx.font = `${width * 0.026}px sans-serif`;
    ctx.fillText("CLIPRUNE  /  SAMPLE PROJECT", width * 0.5, height * 0.12);
  }
  const cue = activeCue(project.cues, time);
  if (!cue || project.captionStyle === "none") return;
  let size = (width * project.fontSize) / 100;
  const serif = project.captionStyle === "serif";
  ctx.font = `${serif ? "italic 600" : "800"} ${size}px ${serif ? "Georgia" : "Arial"}, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const direction = captionDirection(cue.text);
  ctx.direction = direction;
  const words = cue.text.trim().split(/\s+/);
  let lines = wrapCaption(
    cue.text,
    width * 0.85,
    (text) => ctx.measureText(text).width,
  );
  // Fit unusually long imported captions and keep their block inside the frame.
  while (lines.length * size * 1.25 > height * 0.75 && size > width * 0.015) {
    size *= 0.9;
    ctx.font = `${serif ? "italic 600" : "800"} ${size}px ${serif ? "Georgia" : "Arial"}, sans-serif`;
    lines = wrapCaption(
      cue.text,
      width * 0.85,
      (text) => ctx.measureText(text).width,
    );
  }
  const lineHeight = size * 1.25;
  const blockHeight = lines.length * lineHeight;
  const top = Math.max(
    height * 0.04,
    Math.min(
      (height * project.captionPosition) / 100 - blockHeight / 2,
      height * 0.96 - blockHeight,
    ),
  );
  const startY = top + lineHeight / 2;
  const activeWord = Math.min(
    words.length - 1,
    Math.floor(((time - cue.start) / (cue.end - cue.start)) * words.length),
  );
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].text,
      y = startY + i * lineHeight;
    const measured = ctx.measureText(text).width;
    if (project.captionStyle === "boxed") {
      ctx.fillStyle = "#101510e8";
      ctx.fillRect(
        (width - measured) / 2 - size * 0.3,
        y - lineHeight * 0.5,
        measured + size * 0.6,
        lineHeight,
      );
    }
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#000000bb";
    ctx.lineWidth = size * 0.12;
    if (project.captionStyle === "karaoke") {
      // Shape the full line once so cursive scripts and bidi text keep their order.
      ctx.strokeText(text, width / 2, y);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(text, width / 2, y);
      const lineWords = lines[i].words;
      const highlighted = lineWords.findIndex(
        (word) => word.index === activeWord,
      );
      if (highlighted >= 0) {
        const before = lineWords
          .slice(0, highlighted)
          .map((word) => word.text)
          .join(" ");
        const prefix = before ? ctx.measureText(before + " ").width : 0;
        const wordWidth = ctx.measureText(lineWords[highlighted].text).width;
        const x =
          direction === "rtl"
            ? (width + measured) / 2 - prefix - wordWidth
            : (width - measured) / 2 + prefix;
        ctx.save();
        ctx.beginPath();
        ctx.rect(
          x - size * 0.04,
          y - lineHeight / 2,
          wordWidth + size * 0.08,
          lineHeight,
        );
        ctx.clip();
        ctx.fillStyle = project.accent;
        ctx.fillText(text, width / 2, y);
        ctx.restore();
      }
    } else {
      ctx.strokeText(text, width / 2, y);
      ctx.fillStyle =
        project.captionStyle === "pop" ? project.accent : "#ffffff";
      ctx.fillText(text, width / 2, y);
    }
  }
}
