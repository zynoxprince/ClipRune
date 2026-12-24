import { createMarks, type Marks } from "./sound-marks";
import { createTinyWave, type TinyWave } from "./tiny-wave";

/** What it takes to find a sound in another one, and to bring both in step. */
export type Traits = {
  /** These tell where to look, whatever a room or a microphone did to it. */
  marks: Marks;
  /** This tells whether it is the very same sound, and exactly where it is. */
  wave: TinyWave;
};

/** Listens to a sound at `SOUND_RATE`, piece by piece, from its beginning. */
export function createTraits(seconds: number) {
  const marks = createMarks(seconds);
  const wave = createTinyWave(seconds);
  return {
    add(samples: Float32Array) {
      marks.add(samples);
      wave.add(samples);
    },
    finish: (): Traits => ({ marks: marks.finish(), wave: wave.finish() }),
  };
}
