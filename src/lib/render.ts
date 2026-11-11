import { ASPECTS, type Project } from "./types";
import { frameRect } from "./framing";
import { drawBroll } from "./broll-render";
import { drawCaption } from "./caption-render";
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
  drawBroll(ctx, project, time, width, height);
  drawCaption(ctx, project, time, width, height);
}
