"use client";
import { useEffect, useRef, useState } from "react";
import styles from "./recording.module.css";

/** A microphone that is on always hears something. */
const NOTHING = 0.02;
const WAIT_MS = 4_000;

/** Shows whether a microphone hears somebody, and says so if it does not. */
export function MicrophoneLevel({ level }: { level: () => number }) {
  const bar = useRef<HTMLDivElement>(null);
  const [silent, setSilent] = useState(false);
  useEffect(() => {
    let heard: number | undefined;
    let shown = 0;
    let frame = requestAnimationFrame(function look(now) {
      frame = requestAnimationFrame(look);
      const loud = level();
      if (loud > NOTHING) heard = now;
      heard ??= now;
      setSilent(now - heard > WAIT_MS);
      // It rises at once and falls slowly, so that eyes can follow.
      shown = Math.max(loud, shown - 0.02);
      bar.current?.style.setProperty("--level", String(shown));
    });
    return () => cancelAnimationFrame(frame);
  }, [level]);
  return (
    <>
      <div ref={bar} className={styles.level} aria-hidden="true" />
      {silent && (
        <p className="hint">
          Nothing is to be heard. Is this microphone muted, or another one the
          right one?
        </p>
      )}
    </>
  );
}

const BARS = 72;
/** What a voice looks like right now, for recordings without a picture. */
export function LiveWave({ level }: { level: () => number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const levels: number[] = [];
    let last = -Infinity;
    let peak = 0;
    let frame = requestAnimationFrame(function draw(now) {
      frame = requestAnimationFrame(draw);
      peak = Math.max(peak, level());
      if (now - last < 45) return;
      last = now;
      levels.push(peak);
      peak = 0;
      if (levels.length > BARS) levels.shift();
      const element = canvas.current;
      const context = element?.getContext("2d");
      if (!element || !context) return;
      const { width, height } = element;
      const step = width / BARS;
      context.clearRect(0, 0, width, height);
      context.fillStyle = getComputedStyle(element).color;
      levels.forEach((value, index) => {
        const tall = Math.max(step * 0.5, value * height);
        const x = width - (levels.length - index) * step;
        context.beginPath();
        context.roundRect(
          x + step * 0.2,
          (height - tall) / 2,
          step * 0.6,
          tall,
          step * 0.3,
        );
        context.fill();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [level]);
  return (
    <canvas
      ref={canvas}
      className={styles.wave}
      width={1296}
      height={280}
      aria-hidden="true"
    />
  );
}
