import type { CropKeyframe, Word } from "./types";
import type { FaceBox, FaceSample } from "./face-framing";

/** A stretch of one person talking, in source seconds. */
export type SpeakerSegment = { speaker: number; start: number; end: number };

const WORD_GAP = 1.0;
const MIN_TURN = 0.8;
const SLACK = 0.25;
const SWITCH_LEAD = 0.12;
const MIN_TRACK_SAMPLES = 3;
const MIN_SCORE = 0.12;

/** Group diarized words into talking turns, clipped to [start, end]. */
export function speakerSegmentsFromWords(
  words: readonly Word[] | undefined,
  start: number,
  end: number,
): SpeakerSegment[] {
  const segments: SpeakerSegment[] = [];
  for (const word of words ?? []) {
    if (word.speaker === undefined || word.end <= start || word.start >= end)
      continue;
    const a = Math.max(start, word.start);
    const b = Math.min(end, word.end);
    const last = segments[segments.length - 1];
    if (last && last.speaker === word.speaker && a - last.end <= WORD_GAP)
      last.end = Math.max(last.end, b);
    else segments.push({ speaker: word.speaker, start: a, end: b });
  }
  return segments;
}

export function distinctSpeakers(segments: readonly SpeakerSegment[]) {
  return new Set(segments.map((s) => s.speaker)).size;
}

type Observation = { box: FaceBox; motion?: number };
type Track = { id: number; obs: Map<number, Observation>; lastIndex: number };

/** Link per-sample face boxes into per-person tracks by position continuity. */
export function buildTracks(
  boxesPerSample: readonly FaceBox[][],
  sourceWidth: number,
): Track[] {
  const tracks: Track[] = [];
  boxesPerSample.forEach((boxes, index) => {
    const taken = new Set<Track>();
    for (const box of [...boxes].sort((a, b) => b.confidence - a.confidence)) {
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      let best: Track | undefined;
      let bestDistance = Infinity;
      for (const track of tracks) {
        if (taken.has(track) || index - track.lastIndex > 4) continue;
        const prev = track.obs.get(track.lastIndex)!.box;
        const distance = Math.hypot(
          cx - (prev.x + prev.width / 2),
          cy - (prev.y + prev.height / 2),
        );
        const gate = Math.max(box.width, prev.width) + 0.03 * sourceWidth;
        if (distance <= gate && distance < bestDistance) {
          best = track;
          bestDistance = distance;
        }
      }
      if (!best) {
        best = { id: tracks.length, obs: new Map(), lastIndex: index };
        tracks.push(best);
      }
      taken.add(best);
      best.obs.set(index, { box, motion: box.motion });
      best.lastIndex = index;
    }
  });
  return tracks.filter((track) => track.obs.size >= MIN_TRACK_SAMPLES);
}

function speakerAt(segments: readonly SpeakerSegment[], time: number) {
  let best: SpeakerSegment | undefined;
  for (const segment of segments)
    if (time >= segment.start - SLACK && time <= segment.end + SLACK)
      if (
        !best ||
        Math.abs(time - (segment.start + segment.end) / 2) <
          Math.abs(time - (best.start + best.end) / 2)
      )
        best = segment;
  return best?.speaker ?? null;
}

export type SpeakerAssignment = {
  speaker: number;
  track: number;
  score: number;
  confident: boolean;
};

/**
 * Decide whose face belongs to which voice: the person whose mouth region moves
 * more while that voice is heard, compared with the other faces in the frame.
 */
export function assignSpeakers(
  tracks: readonly Track[],
  times: readonly number[],
  segments: readonly SpeakerSegment[],
): SpeakerAssignment[] {
  const speakers = [...new Set(segments.map((s) => s.speaker))];
  if (!tracks.length || !speakers.length) return [];
  const active = times.map((time) => speakerAt(segments, time));
  // Relative mouth motion: how much this face moves versus the others at once.
  const relative = tracks.map(() => new Map<number, number>());
  times.forEach((_, index) => {
    const present = tracks.filter(
      (track) => track.obs.get(index)?.motion !== undefined,
    );
    if (present.length < 2) return;
    const mean =
      present.reduce((sum, t) => sum + t.obs.get(index)!.motion!, 0) /
      present.length;
    present.forEach((track) =>
      relative[tracks.indexOf(track)].set(
        index,
        track.obs.get(index)!.motion! / (mean + 0.002),
      ),
    );
  });
  const score = (speaker: number, trackIndex: number) => {
    const on: number[] = [];
    const off: number[] = [];
    relative[trackIndex].forEach((value, index) => {
      const who = active[index];
      if (who === speaker) on.push(value);
      else if (who !== null) off.push(value);
    });
    if (on.length < 2) return -Infinity;
    const mean = (values: number[]) =>
      values.reduce((a, b) => a + b, 0) / values.length;
    // With no other voice to compare against, use the all-faces average of 1.
    return mean(on) - (off.length >= 2 ? mean(off) : 1);
  };
  const table = speakers.map((speaker) =>
    tracks.map((_, trackIndex) => score(speaker, trackIndex)),
  );
  // Brute-force the best one-to-one pairing; speakers and faces are few.
  let best: { pairs: Array<[number, number]>; total: number } = {
    pairs: [],
    total: -Infinity,
  };
  const search = (
    index: number,
    used: Set<number>,
    pairs: Array<[number, number]>,
    total: number,
  ) => {
    if (index === speakers.length) {
      if (pairs.length && total > best.total)
        best = { pairs: [...pairs], total };
      return;
    }
    // A voice may stay unassigned when no face moves with it.
    search(index + 1, used, pairs, total);
    for (let t = 0; t < tracks.length; t++) {
      const value = table[index][t];
      if (used.has(t) || !Number.isFinite(value) || value < MIN_SCORE) continue;
      used.add(t);
      pairs.push([index, t]);
      search(index + 1, used, pairs, total + value);
      pairs.pop();
      used.delete(t);
    }
  };
  search(0, new Set(), [], 0);
  return best.pairs.map(([s, t]) => {
    const rivals = table[s].filter((_, other) => other !== t);
    const runnerUp = Math.max(-Infinity, ...rivals.filter(Number.isFinite));
    return {
      speaker: speakers[s],
      track: tracks[t].id,
      score: table[s][t],
      confident: table[s][t] - Math.max(runnerUp, 0) >= MIN_SCORE,
    };
  });
}

export type SpeakerPlan = {
  points: CropKeyframe[];
  speakers: number;
  tracks: number;
  turns: number;
  assignments: SpeakerAssignment[];
  unassigned: number[];
  warnings: string[];
};

/** Plan crop keyframes that cut to whoever is talking. Null if not applicable. */
export function planSpeakerFraming({
  samples,
  validBoxes,
  segments,
  start,
  end,
  sourceWidth,
  focusOf,
  initialFocus,
}: {
  samples: readonly FaceSample[];
  validBoxes: (sample: FaceSample) => FaceBox[];
  segments: readonly SpeakerSegment[];
  start: number;
  end: number;
  sourceWidth: number;
  focusOf: (box: FaceBox) => { x: number; y: number };
  initialFocus: { x: number; y: number };
}): SpeakerPlan | null {
  if (distinctSpeakers(segments) < 2) return null;
  const boxes = samples.map((sample) =>
    sample.missing ? [] : validBoxes(sample),
  );
  const tracks = buildTracks(boxes, sourceWidth);
  if (tracks.length < 2) return null;
  const times = samples.map((s) => s.time);
  const assignments = assignSpeakers(tracks, times, segments);
  if (!assignments.length) return null;
  const trackOf = new Map(assignments.map((a) => [a.speaker, a.track]));
  const byId = new Map(tracks.map((track) => [track.id, track]));

  // Talking turns that map to a face, with blips absorbed into their neighbour.
  const turns: Array<{ start: number; end: number; track: number }> = [];
  for (const segment of segments) {
    const track = trackOf.get(segment.speaker);
    if (track === undefined) continue;
    const last = turns[turns.length - 1];
    if (last && last.track === track) last.end = segment.end;
    else if (
      segment.end - segment.start < MIN_TURN &&
      last &&
      segment.start - last.end < MIN_TURN
    )
      last.end = Math.max(last.end, segment.end);
    else turns.push({ start: segment.start, end: segment.end, track });
  }
  if (!turns.length) return null;

  // Face focus of a track at a time: nearest observed sample, held across gaps.
  const focusAt = (trackId: number, time: number) => {
    const track = byId.get(trackId)!;
    let best: { focus: { x: number; y: number }; gap: number } | undefined;
    track.obs.forEach((observation, index) => {
      const gap = Math.abs(times[index] - time);
      if (!best || gap < best.gap)
        best = { focus: focusOf(observation.box), gap };
    });
    return best?.focus ?? initialFocus;
  };

  const points: CropKeyframe[] = [];
  const push = (time: number, focus: { x: number; y: number }) => {
    const t = Math.min(end, Math.max(start, time));
    const last = points[points.length - 1];
    if (last && t <= last.time + 1e-6) {
      if (t < last.time - 1e-6) return;
      last.x = focus.x;
      last.y = focus.y;
      return;
    }
    points.push({ time: t, x: focus.x, y: focus.y });
  };
  let current = turns[0].track;
  push(start, focusAt(current, turns[0].start));
  for (const turn of turns) {
    const switching = turn.track !== current;
    if (switching) {
      const cutAt = Math.max(start, turn.start - SWITCH_LEAD);
      const previous = points[points.length - 1];
      // Hold the old framing until just before the cut, then jump.
      if (cutAt - previous.time > 0.05)
        push(cutAt - 0.05, { x: previous.x, y: previous.y });
      push(cutAt, focusAt(turn.track, turn.start));
      current = turn.track;
    }
    // Follow this person's face while they talk.
    for (let i = 0; i < times.length; i++)
      if (times[i] > turn.start + 0.05 && times[i] < turn.end)
        if (byId.get(turn.track)!.obs.has(i))
          push(times[i], focusAt(turn.track, times[i]));
  }
  const final = points[points.length - 1];
  if (final.time < end - 1e-6) push(end, { x: final.x, y: final.y });
  if (points.length < 2) return null;

  const speakers = new Set(segments.map((s) => s.speaker));
  const unassigned = [...speakers].filter((s) => !trackOf.has(s));
  const warnings: string[] = [];
  if (unassigned.length)
    warnings.push(
      `Could not match ${unassigned.length === 1 ? "one voice" : `${unassigned.length} voices`} to a face; framing holds during their turns.`,
    );
  if (assignments.some((a) => !a.confident))
    warnings.push(
      "Some voice-to-face matches were close calls. Preview the framing and adjust any turn that looks wrong.",
    );
  return {
    points,
    speakers: speakers.size,
    tracks: tracks.length,
    turns: turns.length,
    assignments,
    unassigned,
    warnings,
  };
}
