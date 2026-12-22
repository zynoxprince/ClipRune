"use client";
import { useEffect, useRef } from "react";
import { wordsIn } from "@/lib/recording";
import styles from "./recording.module.css";

/** Further away than rounding can explain: somebody has scrolled by hand. */
const BY_HAND = 2;
/** After a longer break, for example in another tab, nobody has read on. */
const LONGEST_STEP = 0.25;

/** A script that moves on as fast as somebody reads. */
export function Teleprompter({
  script,
  speed,
  running,
}: {
  script: string;
  /** Words in a minute. */
  speed: number;
  running: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLParagraphElement>(null);
  const words = wordsIn(script);
  useEffect(() => {
    if (!running) return;
    let last: number | undefined;
    let place = 0;
    let frame = requestAnimationFrame(function scroll(now) {
      frame = requestAnimationFrame(scroll);
      const [frameBox, lines] = [box.current, text.current];
      if (!frameBox || !lines) return;
      if (Math.abs(frameBox.scrollTop - place) > BY_HAND)
        place = frameBox.scrollTop;
      const seconds = Math.min(LONGEST_STEP, (now - (last ?? now)) / 1000);
      last = now;
      place += (lines.offsetHeight / words) * (speed / 60) * seconds;
      frameBox.scrollTop = place;
    });
    return () => cancelAnimationFrame(frame);
  }, [running, speed, words]);
  return (
    <div
      ref={box}
      className={styles.prompter}
      role="region"
      aria-label="Your script"
      tabIndex={0}
    >
      <p ref={text}>{script.trim()}</p>
    </div>
  );
}
