import type { EffectId, MadeSound } from "./effect-sounds";
import { MIX_RATE } from "./mix-audio";
import { evenGain } from "./sound-level";

/*
 * Sounds that ClipRune makes itself. Nobody needs a license for them, and
 * nothing has to be downloaded. Each of them is the same every time.
 *
 * What changes with every sample is kept in typed arrays: engines put other
 * numbers that a function remembers into a new place each time, which takes
 * longer than the sound itself.
 */

type Planes = [left: Float32Array, right: Float32Array];
type Random = () => number;

/** Numbers from 0 to 1 that are always the same for one seed. */
function dice(seed: number): Random {
  const state = Int32Array.of(seed);
  return () => {
    const next = (state[0] += 0x6d2b79f5);
    let mixed = Math.imul(next ^ (next >>> 15), 1 | next);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
const noiseOf = (random: Random) => () => random() * 2 - 1;

type Placed = {
  /** From -1 on the left to 1 on the right. */
  pan?: number;
  gain?: number;
};
/** Nothing at first, for as many seconds as a sound takes with its end. */
function silence(seconds: number) {
  const frames = Math.round(seconds * MIX_RATE);
  const planes: Planes = [new Float32Array(frames), new Float32Array(frames)];
  return {
    planes,
    /** Adds something from a moment on, told by the seconds since then. */
    add(
      at: number,
      seconds: number,
      wave: (time: number) => number,
      { pan = 0, gain = 1 }: Placed = {},
    ) {
      const from = Math.round(at * MIX_RATE);
      const to = Math.min(frames, from + Math.round(seconds * MIX_RATE));
      const angle = ((pan + 1) * Math.PI) / 4;
      const left = gain * Math.SQRT2 * Math.cos(angle);
      const right = gain * Math.SQRT2 * Math.sin(angle);
      for (let index = from; index < to; index++) {
        const value = wave((index - from) / MIX_RATE);
        planes[0][index] += left * value;
        planes[1][index] += right * value;
      }
    },
  };
}
type Canvas = ReturnType<typeof silence>;

/**
 * Lets low, high or medium pitches through. Where the border is can change with
 * every sample (Zavalishin's filter); a small width lets it ring.
 */
function filter(kind: "low" | "band" | "high") {
  const state = new Float64Array(2);
  const border = new Float64Array(2);
  return (input: number, pitch: number, width = 1.4) => {
    if (pitch !== border[0]) {
      border[0] = pitch;
      border[1] = Math.tan(Math.PI * Math.min(0.45, pitch / MIX_RATE));
    }
    const [first, second, g] = [state[0], state[1], border[1]];
    const band = (first + g * (input - second)) / (1 + g * (g + width));
    const low = second + g * band;
    state[0] = 2 * band - first;
    state[1] = 2 * low - second;
    if (kind === "low") return low;
    return kind === "band" ? width * band : input - width * band - low;
  };
}
/** A tone whose pitch can change all the time. The wave gets its phase. */
function tone(
  pitch: (time: number) => number,
  wave: (phase: number, step: number) => number = sine,
) {
  const state = new Float64Array(1);
  return (time: number) => {
    const step = pitch(time) / MIX_RATE;
    const phase = state[0];
    const next = phase + step;
    state[0] = next >= 1 ? next - 1 : next;
    return wave(phase, step);
  };
}
/** A tone that never changes, for which there is a quicker way. */
function ring(pitch: number) {
  const step = (2 * Math.PI * pitch) / MIX_RATE;
  const turn = 2 * Math.cos(step);
  const state = Float64Array.of(Math.sin(-step), 0);
  return () => {
    const value = state[1];
    state[1] = turn * value - state[0];
    state[0] = value;
    return value;
  };
}
const sine = (phase: number) => Math.sin(2 * Math.PI * phase);
/** A saw without the pitches that do not fit into a file. */
function saw(phase: number, step: number) {
  const value = 2 * phase - 1;
  const after = phase / step;
  if (after < 1) return value + (1 - after) ** 2;
  const until = (1 - phase) / step;
  return until < 1 ? value - (1 - until) ** 2 : value;
}
/** Gets quieter with every sample, to about a third after so many seconds. */
function fading(seconds: number) {
  const stays = Math.exp(-1 / (seconds * MIX_RATE));
  const state = Float64Array.of(1);
  return () => {
    const now = state[0];
    state[0] = now * stays;
    return now;
  };
}
/** Steps this small are not heard, and there is less to calculate. */
function slowly(value: (time: number) => number) {
  const last = new Float64Array(1);
  let left = 0;
  return (time: number) => {
    if (left-- === 0) {
      last[0] = value(time);
      left = 15;
    }
    return last[0];
  };
}

/** The walls around a sound, or it would end in nothing (Schroeder, 1962). */
function inRoom({ planes }: Canvas, seconds: number, amount: number) {
  const input = planes[0].map((value, at) => (value + planes[1][at]) / 2);
  for (const [side, plane] of planes.entries()) {
    const heard = new Float32Array(input.length);
    for (const length of [1687, 1931, 2053, 2251]) {
      const line = new Float32Array(length + side * 23);
      const stays = 10 ** ((-3 * line.length) / (seconds * MIX_RATE));
      let soft = 0;
      for (let index = 0, at = 0; index < input.length; index++) {
        const back = line[at];
        // Walls swallow high pitches first.
        soft += (back - soft) * 0.6;
        line[at] = input[index] + soft * stays;
        heard[index] += back / 4;
        if (++at === line.length) at = 0;
      }
    }
    for (const length of [347, 113]) {
      const line = new Float32Array(length + side * 7);
      for (let index = 0, at = 0; index < heard.length; index++) {
        const back = line[at];
        const value = heard[index] + back * 0.6;
        line[at] = value;
        heard[index] = back - value * 0.6;
        if (++at === line.length) at = 0;
      }
    }
    for (let index = 0; index < plane.length; index++)
      plane[index] += amount * heard[index];
  }
}

/** Air that something moves on its way from the left to the right. */
function rush(
  seconds: number,
  /** When it is closest. */
  peak: number,
  [first, highest, last]: readonly [number, number, number],
  seed: number,
): Planes {
  const noise = noiseOf(dice(seed));
  const canvas = silence(seconds);
  for (const [side, plane] of canvas.planes.entries()) {
    const air = filter("band");
    const body = filter("low");
    for (let index = 0; index < plane.length; index++) {
      const time = index / MIX_RATE;
      const comes = time < peak;
      const far = comes ? 1 - time / peak : (time - peak) / (seconds - peak);
      const pitch = highest * ((comes ? first : last) / highest) ** far;
      const near = (1 - far) ** (comes ? 2.2 : 2.8);
      const angle = (0.15 + (0.7 * time) / seconds) * (Math.PI / 2);
      const value = noise();
      plane[index] =
        near *
        (side ? Math.sin(angle) : Math.cos(angle)) *
        (air(value, pitch, 0.9) + 0.6 * body(value, pitch / 6));
    }
  }
  return canvas.planes;
}

function riser(): Planes {
  const canvas = silence(2.4);
  const noise = noiseOf(dice(3));
  const end = 2;
  const share = (time: number) => Math.min(1, time / end);
  for (const side of [-1, 1]) {
    const air = filter("band");
    const airPitch = slowly((time) => 250 * 32 ** share(time));
    const airGain = slowly((time) => share(time) ** 1.7);
    const open = filter("low");
    const opening = slowly((time) => 300 * 20 ** share(time));
    const toneGain = slowly((time) => 0.12 * share(time) ** 1.4);
    const voices = [-1, 0, 1].map((apart) =>
      tone(
        slowly((time) => 110 * 4 ** (time / end) * (1 + 0.006 * apart)),
        saw,
      ),
    );
    const beat = tone(
      (time) => 5 + 13 * share(time),
      slowly((phase) => 1 + Math.cos(2 * Math.PI * phase)),
    );
    canvas.add(
      0,
      end + 0.05,
      (time) => {
        const pulse = 1 - 0.35 * share(time) * beat(time);
        const tones = voices.reduce((sum, voice) => sum + voice(time), 0);
        const over = Math.min(1, Math.max(0, 1 - (time - end) / 0.05));
        return (
          over *
          (airGain(time) * air(noise(), airPitch(time), 0.7) +
            pulse * toneGain(time) * open(tones, opening(time), 1))
        );
      },
      { pan: 0.7 * side, gain: 0.7 },
    );
  }
  inRoom(canvas, 0.8, 0.25);
  return canvas.planes;
}

/** Something heavy that falls. Small speakers only play what lies above it. */
function boom(): Planes {
  const canvas = silence(1.9);
  const noise = noiseOf(dice(4));
  const deep = tone(slowly((time) => 44 + 120 * Math.exp(-time / 0.045)));
  const hit = filter("low");
  const opening = slowly((time) => 90 + 1100 * Math.exp(-time / 0.05));
  const [long, short] = [0.4, 0.11].map(fading);
  canvas.add(0, 1.9, (time) =>
    Math.tanh(
      2.6 * deep(time) * long() + 5 * hit(noise(), opening(time)) * short(),
    ),
  );
  inRoom(canvas, 1.8, 0.3);
  return canvas.planes;
}

function glitch(): Planes {
  const random = dice(5);
  const canvas = silence(0.42);
  for (let at = 0; at < 0.34;) {
    const seconds = 0.012 + 0.035 * random();
    const pitch = 160 * 2 ** (4.2 * random());
    const steps = 3 + Math.floor(5 * random());
    const isTone = random() < 0.6;
    const voice = tone(
      () => pitch,
      (phase) => (phase < 0.5 ? 1 : -1),
    );
    let held = 0;
    let left = 0;
    canvas.add(
      at,
      seconds * (random() < 0.25 ? 0.4 : 1),
      (time) => {
        if (isTone) return 0.55 * voice(time);
        // Too few samples, and too few steps for each of them.
        if (left-- <= 0) {
          held = Math.round(steps * (random() * 2 - 1)) / steps;
          left = MIX_RATE / (pitch * 6);
        }
        return held;
      },
      { pan: 1.4 * random() - 0.7, gain: 0.5 + 0.5 * random() },
    );
    at += seconds;
  }
  return canvas.planes;
}

function pop(): Planes {
  const canvas = silence(0.16);
  const bubble = tone((time) => 420 + 780 * (1 - Math.exp(-time / 0.022)));
  const fade = fading(0.028);
  canvas.add(0, 0.16, (time) => bubble(time) * fade());
  return canvas.planes;
}

/** A key or a button: something small that hits something hard. */
function tick(
  canvas: Canvas,
  at: number,
  noise: () => number,
  {
    pitch,
    body,
    seconds = 0.004,
    ...placed
  }: Placed & { pitch: number; body: number; seconds?: number },
) {
  const edge = filter("band");
  const wood = ring(body);
  const [short, long] = [seconds, 2.2 * seconds].map(fading);
  canvas.add(
    at,
    seconds * 14,
    (time) =>
      2.4 * edge(time < seconds * 5 ? noise() : 0, pitch, 0.5) * short() +
      0.5 * wood() * long(),
    placed,
  );
}
function click(): Planes {
  const canvas = silence(0.2);
  const noise = noiseOf(dice(7));
  tick(canvas, 0, noise, { pitch: 3400, body: 1250, seconds: 0.003 });
  tick(canvas, 0.085, noise, {
    ...{ pitch: 4300, body: 1700, seconds: 0.002 },
    gain: 0.55,
  });
  return canvas.planes;
}
function typing(): Planes {
  const canvas = silence(1.5);
  const random = dice(8);
  const noise = noiseOf(random);
  for (let at = 0; at < 1.36; at += 0.075 + 0.065 * random()) {
    const pan = random() - 0.5;
    const gain = 0.6 + 0.4 * random();
    const pitch = 1700 + 1500 * random();
    tick(canvas, at, noise, { pitch, body: 230 + 90 * random(), pan, gain });
    // A key also makes a sound when it comes up again.
    tick(canvas, at + 0.045, noise, {
      ...{ pitch: pitch * 1.3, body: 520, seconds: 0.002 },
      ...{ pan, gain: gain * 0.25 },
    });
  }
  return canvas.planes;
}
function camera(): Planes {
  const canvas = silence(0.4);
  const noise = noiseOf(dice(9));
  const hits = [
    { at: 0, pitch: 2100, body: 170, seconds: 0.009, gain: 1 },
    { at: 0.022, pitch: 3600, body: 420, seconds: 0.004, gain: 0.5 },
    { at: 0.095, pitch: 2700, body: 210, seconds: 0.012, gain: 0.9 },
    { at: 0.118, pitch: 4200, body: 520, seconds: 0.005, gain: 0.4 },
  ];
  for (const { at, ...hit } of hits) tick(canvas, at, noise, hit);
  inRoom(canvas, 0.25, 0.2);
  return canvas.planes;
}

type Overtone = readonly [ratio: number, gain: number, seconds: number];
/** What a metal bar sounds like that swings freely. */
const BAR: readonly Overtone[] = [
  [1, 1, 1],
  [2.756, 0.32, 0.5],
  [5.404, 0.16, 0.22],
  [8.933, 0.07, 0.1],
];
const SOFT: readonly Overtone[] = [
  [1, 1, 1],
  [2, 0.35, 0.6],
  [3, 0.14, 0.35],
];
function bell(
  canvas: Canvas,
  at: number,
  pitch: number,
  {
    seconds = 0.5,
    partials = BAR,
    ...placed
  }: Placed & { seconds?: number; partials?: readonly Overtone[] } = {},
) {
  for (const [ratio, gain, share] of partials) {
    const swing = ring(pitch * ratio);
    // Two that are almost the same make it shimmer.
    const other = ring(pitch * ratio * 1.0014);
    const fade = fading(seconds * share);
    canvas.add(
      at,
      seconds * share * 7,
      (time) =>
        gain *
        (0.7 * swing() + 0.3 * other()) *
        fade() *
        Math.min(1, time / 0.0015),
      placed,
    );
  }
}
function ding(): Planes {
  const canvas = silence(2);
  bell(canvas, 0, 1568, { seconds: 0.42 });
  inRoom(canvas, 1.1, 0.12);
  return canvas.planes;
}
function sparkle(): Planes {
  const canvas = silence(1.6);
  const random = dice(10);
  const notes = [2093, 2637, 3136, 2349, 3520, 4186, 3136, 5274, 4186, 6272];
  notes.forEach((pitch, index) =>
    bell(canvas, index * 0.055 + 0.018 * random(), pitch, {
      ...{ seconds: 0.2, partials: SOFT },
      ...{ pan: 1.5 * random() - 0.75, gain: 0.45 + 0.35 * random() },
    }),
  );
  inRoom(canvas, 1.2, 0.35);
  return canvas.planes;
}
function correct(): Planes {
  const canvas = silence(1.3);
  bell(canvas, 0, 1046.5, { seconds: 0.16, partials: SOFT, gain: 0.8 });
  bell(canvas, 0.12, 1568, { seconds: 0.3, partials: SOFT });
  inRoom(canvas, 0.8, 0.14);
  return canvas.planes;
}
function wrong(): Planes {
  const canvas = silence(0.8);
  for (const { at, seconds, pitch } of [
    { at: 0, seconds: 0.16, pitch: 164 },
    { at: 0.2, seconds: 0.42, pitch: 123 },
  ]) {
    const voices = [1, 1.058, 2.01].map((ratio) =>
      tone(() => pitch * ratio, saw),
    );
    const soft = filter("low");
    canvas.add(at, seconds + 0.02, (time) => {
      const edges = Math.min(1, time / 0.006, (seconds + 0.02 - time) / 0.02);
      const buzz = voices.reduce((sum, voice) => sum + voice(time), 0);
      return 0.4 * edges * soft(buzz, 1900, 1);
    });
  }
  return canvas.planes;
}
function cash(): Planes {
  const canvas = silence(1.7);
  const random = dice(11);
  const noise = noiseOf(random);
  // The drawer, the bell, and coins that are still moving.
  for (const [at, pitch, gain] of [
    [0, 1300, 0.9],
    [0.055, 2600, 0.6],
    [0.12, 1700, 0.8],
  ] as const)
    tick(canvas, at, noise, { pitch, body: 260, seconds: 0.014, gain });
  bell(canvas, 0.17, 2637, { seconds: 0.36, gain: 0.8 });
  bell(canvas, 0.17, 3322, { seconds: 0.28, gain: 0.5, pan: 0.2 });
  for (let count = 0; count < 9; count++)
    bell(canvas, 0.2 + 0.45 * random(), 4200 + 3600 * random(), {
      ...{ seconds: 0.05, pan: 1.4 * random() - 0.7 },
      gain: 0.12 + 0.12 * random(),
    });
  inRoom(canvas, 0.7, 0.12);
  return canvas.planes;
}

/** Many people who clap their hands, each at a pace of their own. */
function applause(): Planes {
  const canvas = silence(3.6);
  const random = dice(12);
  const noise = noiseOf(random);
  for (let person = 0; person < 48; person++) {
    const pan = 1.7 * random() - 0.85;
    const near = 0.25 + 0.75 * random() ** 2;
    const pitch = 750 * 3 ** random();
    const pace = 0.2 + 0.09 * random();
    const until = 2.2 + 1.1 * random();
    for (let at = 0.5 * random() ** 2; at < until;) {
      const hands = filter("band");
      const seconds = 0.005 + 0.004 * random();
      const own = pitch * (0.85 + 0.3 * random());
      const fade = fading(seconds);
      canvas.add(
        at,
        seconds * 6,
        (time) =>
          hands(noise(), own, 0.7) * fade() * Math.min(1, time / 0.0006),
        { pan, gain: near * Math.min(1, (until - at) / 0.9 + 0.15) },
      );
      at += pace * (0.85 + 0.3 * random());
    }
  }
  inRoom(canvas, 0.9, 0.35);
  return canvas.planes;
}

type Drum = Placed & {
  /** The pitch falls from the first to the second. */
  from: number;
  to: number;
  seconds: number;
  /** How much of the wires or of the stick is heard. */
  wires?: number;
};
function drum(
  canvas: Canvas,
  at: number,
  noise: () => number,
  { from, to, seconds, wires = 0, ...placed }: Drum,
) {
  const falling = fading(0.03);
  const skin = tone(() => to + (from - to) * falling());
  const rattle = filter("high");
  const [long, short] = [seconds, seconds * 0.7].map(fading);
  canvas.add(
    at,
    seconds * 7,
    (time) =>
      Math.tanh(1.6 * skin(time) * long()) +
      wires * rattle(noise(), 1500, 1) * short(),
    placed,
  );
}
/** Metal that swings in every way at once, and long. */
function crash(
  canvas: Canvas,
  at: number,
  noise: () => number,
  { seconds = 0.5, ...placed }: Placed & { seconds?: number } = {},
) {
  for (const side of [-1, 1]) {
    const thin = filter("high");
    const metal = [2053, 3044, 3696, 5227, 5400, 8000].map((pitch) =>
      tone(
        () => pitch * (1 + 0.004 * side),
        (phase) => (phase < 0.5 ? 1 : -1),
      ),
    );
    const [long, short] = [seconds, seconds / 6].map(fading);
    canvas.add(
      at,
      seconds * 5,
      (time) => {
        const rings = metal.reduce((sum, ring) => sum + ring(time), 0) / 6;
        return (
          thin(noise() + 0.35 * rings, 3800, 1.2) *
          (0.65 * long() + 0.35 * short())
        );
      },
      { ...placed, pan: 0.6 * side, gain: 0.5 * (placed.gain ?? 1) },
    );
  }
}
/** What follows a joke. */
function rimshot(): Planes {
  const canvas = silence(2.3);
  const noise = noiseOf(dice(13));
  drum(canvas, 0, noise, {
    ...{ from: 260, to: 185, seconds: 0.07, wires: 0.5 },
    pan: -0.2,
  });
  drum(canvas, 0.16, noise, {
    ...{ from: 190, to: 120, seconds: 0.1, wires: 0.25 },
    pan: 0.25,
  });
  drum(canvas, 0.44, noise, { from: 130, to: 52, seconds: 0.13 });
  crash(canvas, 0.44, noise, { seconds: 0.4 });
  inRoom(canvas, 0.6, 0.15);
  return canvas.planes;
}
/** Leads to something great, and ends with it. */
function drumroll(): Planes {
  const canvas = silence(3.6);
  const random = dice(14);
  const noise = noiseOf(random);
  const end = 1.9;
  for (let at = 0; at < end - 0.03; at += 0.036 + 0.006 * random()) {
    const near = at / end;
    drum(canvas, at, noise, {
      ...{ from: 215, to: 185, seconds: 0.03, wires: 1.1 },
      gain: (0.12 + 0.5 * near ** 2) * (0.75 + 0.25 * random()),
      pan: 0.3 * random() - 0.15,
    });
  }
  drum(canvas, end, noise, { from: 140, to: 52, seconds: 0.14, gain: 1.1 });
  crash(canvas, end, noise, { seconds: 0.45, gain: 1.2 });
  inRoom(canvas, 0.7, 0.18);
  return canvas.planes;
}

/** Four notes down, the last one long and full of regret. */
function trombone(): Planes {
  const canvas = silence(3.2);
  const notes = [
    { at: 0, pitch: 293.66, seconds: 0.36 },
    { at: 0.42, pitch: 277.18, seconds: 0.36 },
    { at: 0.84, pitch: 261.63, seconds: 0.36 },
    { at: 1.26, pitch: 246.94, seconds: 1.6 },
  ];
  for (const { at, pitch, seconds } of notes) {
    const isLast = seconds > 1;
    const mouth = filter("low");
    /** How far the hand is off the horn, which makes it say "wah". */
    const open = (time: number) =>
      isLast
        ? 0.5 - 0.5 * Math.cos(2 * Math.PI * Math.min(time, 1.5) * 3.33)
        : Math.sin(Math.PI * Math.min(1, time / seconds)) ** 0.8;
    const horn = tone(
      (time) =>
        pitch *
        // Every note is reached from below, and the last one gives up.
        (1 - 0.03 * Math.exp(-time / 0.03)) *
        (isLast ? 1 - 0.035 * (time / seconds) ** 3 : 1),
      saw,
    );
    canvas.add(at, seconds, (time) => {
      const edges = Math.min(1, time / 0.03, (seconds - time) / 0.08);
      const tired = isLast ? 1 - 0.55 * (time / seconds) : 1;
      return (
        0.8 * edges * tired * mouth(horn(time), 420 + 1500 * open(time), 0.55)
      );
    });
  }
  inRoom(canvas, 0.8, 0.16);
  return canvas.planes;
}

function crickets(): Planes {
  const canvas = silence(3.4);
  const random = dice(15);
  for (const { pitch, pan, gain, first, pause } of [
    { pitch: 4550, pan: -0.5, gain: 1, first: 0.05, pause: 0.62 },
    { pitch: 4980, pan: 0.6, gain: 0.5, first: 0.33, pause: 0.71 },
  ])
    for (let at = first; at < 3.1; at += pause * (0.95 + 0.1 * random()))
      for (let pulse = 0; pulse < 4; pulse++) {
        const seconds = 0.024;
        const wing = ring(pitch * (1 + 0.004 * pulse));
        canvas.add(
          at + pulse * 0.041,
          seconds,
          (time) => wing() * Math.sin((Math.PI * time) / seconds) ** 2,
          { pan, gain: gain * (0.55 + 0.15 * pulse) },
        );
      }
  inRoom(canvas, 0.9, 0.2);
  return canvas.planes;
}
function heartbeat(): Planes {
  const canvas = silence(2.5);
  for (const at of [0, 0.86, 1.72])
    for (const [after, pitch, gain] of [
      [0, 64, 1],
      [0.21, 52, 0.75],
    ] as const) {
      const falling = fading(0.018);
      const beat = tone(() => pitch * (1 + 0.9 * falling()));
      const fade = fading(0.075);
      canvas.add(
        at + after,
        0.42,
        (time) =>
          Math.tanh(3.2 * beat(time) * fade()) * Math.min(1, time / 0.004),
        { gain },
      );
    }
  return canvas.planes;
}
function clock(): Planes {
  const canvas = silence(3.1);
  const noise = noiseOf(dice(16));
  for (let count = 0; count < 6; count++) {
    const isTock = count % 2 === 1;
    tick(canvas, count * 0.5, noise, {
      ...{ pitch: isTock ? 1900 : 2500, body: isTock ? 640 : 820 },
      ...{ seconds: 0.007, gain: isTock ? 0.8 : 1 },
    });
  }
  inRoom(canvas, 0.5, 0.25);
  return canvas.planes;
}

/** A tone that goes on evenly when it begins again after a second. */
function beep(): Planes {
  const moving = 0.005;
  const { planes, add } = silence(1 + moving);
  add(0, 1 + moving, (time) => {
    const left = 1 + moving - time;
    const level = Math.min(1, time / moving, left / moving);
    return level * Math.sin(2 * Math.PI * 1000 * time);
  });
  return planes;
}

const RECIPES: Record<EffectId, () => Planes> = {
  whoosh: () => rush(0.9, 0.42, [260, 2600, 500], 1),
  swish: () => rush(0.36, 0.17, [1100, 6200, 2400], 2),
  riser,
  boom,
  glitch,
  pop,
  click,
  ding,
  sparkle,
  camera,
  typing,
  correct,
  wrong,
  cash,
  applause,
  rimshot,
  drumroll,
  trombone,
  crickets,
  heartbeat,
  clock,
};

/** In decibels, for those that would be too much among all others. */
const QUIETER: Partial<Record<EffectId, number>> = {
  applause: 4,
  crickets: 8,
  typing: 3,
  swish: 3,
};

/** One of the sounds in stereo at `MIX_RATE`, as loud as the others. */
export function synthesize(id: MadeSound): Planes {
  if (id === "beep") return beep();
  const planes = RECIPES[id]();
  const frames = planes[0].length;
  const ending = Math.round(0.02 * MIX_RATE);
  for (const plane of planes)
    for (let index = 0; index < ending; index++)
      plane[frames - 1 - index] *= index / ending;
  const gain = evenGain(planes, QUIETER[id]);
  for (const plane of planes)
    for (let index = 0; index < frames; index++) plane[index] *= gain;
  return planes;
}
