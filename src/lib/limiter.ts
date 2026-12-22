import { amplitude } from "./loudness";

/** Room for what codecs and speakers make of the highest peaks. */
const CEILING = amplitude(-1.5);
/** Seconds to see a peak coming, and to forget it again. */
const LOOK_AHEAD = 0.005;
const RELEASE = 0.12;

/**
 * Turns sound down for just as long as it would be too loud for a file. What
 * comes out is `delay` frames late, because the gain moves before a peak does.
 */
export function createLimiter(channels: number, sampleRate: number) {
  const delay = Math.max(1, Math.round(LOOK_AHEAD * sampleRate));
  const recovery = 1 - Math.exp(-1 / (RELEASE * sampleRate));
  const late = Array.from({ length: channels }, () => new Float32Array(delay));
  let place = 0;
  let frame = 0;
  // The lowest gain wanted by the frames in sight: a queue of ever higher ones.
  const size = delay + 2;
  const wanted = new Float32Array(size);
  const expires = new Float64Array(size);
  let head = 0;
  let length = 0;
  let envelope = 1;
  // An average over the look-ahead turns steps into ramps.
  const recent = new Float32Array(delay).fill(1);
  let sum = delay;

  return {
    delay,
    /** Replaces the samples of all channels with the limited, later ones. */
    process(planes: readonly Float32Array[]) {
      for (let index = 0; index < planes[0].length; index++) {
        let peak = 0;
        for (const plane of planes)
          peak = Math.max(peak, Math.abs(plane[index]));
        const gain = peak > CEILING ? CEILING / peak : 1;
        while (length && wanted[(head + length - 1) % size] >= gain) length--;
        const tail = (head + length++) % size;
        wanted[tail] = gain;
        expires[tail] = frame + delay;
        if (expires[head] < frame) {
          head = (head + 1) % size;
          length--;
        }
        const lowest = wanted[head];
        envelope =
          lowest < envelope
            ? lowest
            : envelope + (lowest - envelope) * recovery;
        sum -= recent[place];
        recent[place] = envelope;
        sum += recent[place];
        for (let channel = 0; channel < planes.length; channel++) {
          const plane = planes[channel];
          const sample = late[channel][place];
          late[channel][place] = plane[index];
          plane[index] = sample * (sum / delay);
        }
        place = (place + 1) % delay;
        frame++;
      }
    },
  };
}
