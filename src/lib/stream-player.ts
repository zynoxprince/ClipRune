import type { AudioReader } from "./audio-reader";
import { MIX_RATE } from "./mix-audio";
import { chunksOf } from "./pull-sound";

/** Seconds that are planned at once, so that few pieces make up a sound. */
const PIECE = 0.25;
/** So much is planned in advance that a busy computer does not interrupt it. */
const AHEAD = 1.5;
/** A sound begins as soon as so much of it is there. */
const ENOUGH = 0.1;
/** Another one gets a moment to be ready, before it takes over. */
const LEAD = 0.3;
/** What should begin right now would come too late. */
const SOON = 0.02;
/** Seconds between a sound and its picture that nobody notices. */
const APART = 0.02;
/** Whoever is further away than this has gone somewhere else. */
const ELSEWHERE = 0.5;
/** The time of a video is not that exact, but many times together are. */
const TIMES = 20;
/** Time constant of beginnings and endings: at once, but without a click. */
const GLIDE = 0.004;

/** A sound at `MIX_RATE`, and how long it is in seconds. */
export type Stream = { sound: AudioReader; seconds: number };
/** A sound from some moment on. */
type Run = {
  stream: Stream;
  /** The first moment of it, in seconds. */
  start: number;
  /** When that one is played, by the clock of the context. */
  begins?: number;
  /** Pieces that have come before it was known when to play them. */
  ready: { at: number; buffer: AudioBuffer }[];
  /** Up to which moment there is something to play. */
  until: number;
  isComplete: boolean;
  isOver: boolean;
  gain: GainNode;
  nodes: Set<AudioBufferSourceNode>;
  /** Lets it have a look whether more of it is needed by now. */
  wake: () => void;
};

export type StreamPlayer = ReturnType<typeof createStreamPlayer>;

/**
 * Plays a sound in step with a video, while that sound is still being made.
 * However long it is, only the next moments of it are in memory.
 */
export function createStreamPlayer(
  /** Has to work at `MIX_RATE`, or there would be a click at every joint. */
  context: AudioContext,
  /** Hears why nothing can be heard. */
  onFailure: (reason: unknown) => void,
) {
  const output = context.createGain();
  output.connect(context.destination);
  let stream: Stream | undefined;
  let current: Run | undefined;
  /** What takes its place as soon as it is ready. */
  let coming: Run | undefined;
  /** Where the video was when somebody last looked. */
  let last = 0;
  /** How much later it is by the clock of the context. */
  let later = 0;
  /** How often that was measured. */
  let times = 0;

  function open(stream: Stream, start: number): Run {
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(output);
    const run: Run = {
      ...{ stream, start, until: start, gain },
      ...{ ready: [], nodes: new Set(), wake: () => {} },
      ...{ isComplete: false, isOver: false },
    };
    void read(run).catch((reason: unknown) => {
      if (!run.isOver) onFailure(reason);
    });
    return run;
  }
  async function read(run: Run) {
    const { stream, start } = run;
    const { sound, seconds } = stream;
    const { numberOfChannels } = sound.metadata;
    const size = PIECE * MIX_RATE;
    const next = () => context.createBuffer(numberOfChannels, size, MIX_RATE);
    let buffer = next();
    let filled = 0;
    const deliver = async () => {
      run.ready.push({ at: run.until, buffer });
      run.until += filled / MIX_RATE;
      plan(run);
      await isWanted(run);
      buffer = next();
      filled = 0;
    };
    // So close to the end, there is nothing left to hear.
    const chunks =
      seconds - start > ENOUGH ? chunksOf(sound, { startTime: start }) : [];
    for await (const chunk of chunks) {
      for (let used = 0; used < chunk.numberOfFrames && !run.isOver;) {
        const until = Math.min(chunk.numberOfFrames, used + size - filled);
        for (const [side, plane] of chunk.planes.entries())
          buffer.getChannelData(side).set(plane.subarray(used, until), filled);
        filled += until - used;
        used = until;
        if (filled === size) await deliver();
      }
      if (run.isOver) return;
    }
    run.isComplete = true;
    // The rest of the last piece is silent.
    if (filled) await deliver();
  }
  /** Waits until more of it is needed. */
  async function isWanted(run: Run) {
    for (;;) {
      const { begins, start, until, isOver } = run;
      const isPlaying = begins !== undefined;
      const now = isPlaying ? start + context.currentTime - begins : last;
      const spare = until - Math.max(start, now) - AHEAD;
      if (isOver || spare <= 0) return;
      await new Promise<void>((resolve) => {
        run.wake = resolve;
        // It goes on in a tab that nobody sees.
        if (isPlaying) setTimeout(resolve, spare * 1000);
      });
    }
  }

  /** Tells the browser when to play what is there. */
  function plan(run: Run) {
    const { begins, start, gain, nodes } = run;
    if (begins === undefined || run.isOver) return;
    for (const { at, buffer } of run.ready.splice(0)) {
      const wanted = begins + at - start;
      const when = Math.max(wanted, context.currentTime + SOON);
      if (when - wanted >= PIECE) continue;
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(gain);
      nodes.add(node);
      node.onended = () => {
        nodes.delete(node);
        if (run.isOver && !nodes.size) gain.disconnect();
      };
      node.start(when, when - wanted);
    }
  }
  /** Ends it, and lets go of everything that it has open. */
  function close(run: Run | undefined, when = context.currentTime) {
    if (!run) return;
    run.isOver = true;
    run.wake();
    run.gain.gain.setTargetAtTime(0, when, GLIDE);
    for (const node of run.nodes) node.stop(when + 10 * GLIDE);
    if (!run.nodes.size) run.gain.disconnect();
  }
  function drop() {
    close(current);
    close(coming);
    current = coming = undefined;
    times = 0;
  }

  /** Learns how the clocks of the video and of the context go together. */
  function compare(time: number) {
    // What is heard now has left for the speakers a moment ago.
    const seen = context.currentTime - (context.outputLatency || 0) - time;
    if (Math.abs(seen - later) > ELSEWHERE) times = 0;
    times = Math.min(TIMES, times + 1);
    later += (seen - later) / times;
  }
  const isReady = ({ start, until, isComplete }: Run, time: number) =>
    start <= time && (isComplete || until - time > ENOUGH);
  /** Plays it from now on, and says when that is. */
  function begin(run: Run): number {
    // Pieces only meet without a gap if each of them begins with a sample.
    run.begins = Math.round((later + run.start) * MIX_RATE) / MIX_RATE;
    const first = Math.max(run.begins, context.currentTime + SOON);
    run.gain.gain.setTargetAtTime(1, first, GLIDE);
    plan(run);
    run.wake();
    return first;
  }

  return {
    /** Gets ready to play from there on, while nothing plays. */
    cue(time: number) {
      last = time;
      const isThere = current?.stream === stream && current?.start === time;
      if (isThere) return;
      drop();
      current = stream && open(stream, time);
    },
    /** Changes what is heard. If something plays, it goes on from there. */
    set(next: Stream | undefined) {
      if (next === stream) return;
      stream = next;
      close(coming);
      coming = undefined;
      if (!next || !current) return drop();
      if (current.begins !== undefined) coming = open(next, last + LEAD);
      else {
        close(current);
        current = open(next, current.start);
      }
    },
    /** Keeps up with a video that plays, and is there now. */
    follow(time: number) {
      const step = time - last;
      last = time;
      // Until it has really begun, its time stands still.
      if (!stream || !step || context.state !== "running") return;
      if (Math.abs(step) > ELSEWHERE) drop();
      compare(time);
      if (coming && isReady(coming, time)) {
        close(current, begin(coming));
        current = coming;
        coming = undefined;
      }
      current ??= open(stream, time);
      if (current.begins === undefined) {
        if (isReady(current, time)) begin(current);
        else current.wake();
        return;
      }
      const apart = Math.abs(current.begins - current.start - later);
      if (!coming && times === TIMES && apart > APART) {
        coming = open(stream, time + LEAD);
        // What was measured before that does not count any more.
        times = 0;
      }
      coming?.wake();
    },
    /** The video does not play anymore. */
    pause: drop,
    /** Goes on without being heard, so that something else can be. */
    mute(isMuted: boolean) {
      output.gain.setTargetAtTime(isMuted ? 0 : 1, context.currentTime, GLIDE);
    },
    close() {
      drop();
      output.disconnect();
    },
  };
}
