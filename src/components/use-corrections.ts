"use client";
import type { RefObject } from "react";
import type { Captions, Difference } from "@/lib/correct-captions";
import { correctClips } from "@/lib/correct-clips";
import { idiomOf } from "@/lib/idiom";
import { learnName, readNames } from "@/lib/known-names";
import { findNames } from "@/lib/names";
import {
  findMore,
  noticeCorrection,
  type Noticed,
} from "@/lib/noticed-correction";
import { wordsOf } from "@/lib/sentences";
import type { Project } from "@/lib/types";
import type { Notice } from "./toast";

/** Captions that are written right, and what was replaced in them. */
export type Corrected = {
  captions: Captions;
  /** Titles and posts can have the same words. */
  corrected: readonly Pick<Difference, "said" | "written">[];
};
/** Something that goes well with what somebody has just corrected. */
export type Suggestion = {
  message: string;
  offer: NonNullable<Notice["offer"]>;
};

const times = (count: number) =>
  count === 1 ? "once more" : `${count} more times`;
const inClips = (count: number) =>
  count === 1
    ? "in the title or post of one clip"
    : `in the titles and posts of ${count} clips`;
/** What to add where titles and posts were corrected along with captions. */
export const alsoInClips = (count: number) =>
  count ? `, also ${inClips(count)}` : "";

/** Whether new captions have this name in the right way already. */
const isRemembered = ({ said, name }: Noticed) =>
  findNames(wordsOf(said), readNames()).some(
    (found) => found.name === name && found.same,
  );
/** All places that still have what somebody has corrected in one of them. */
function findRest(project: Project, correction: Noticed) {
  const { differences, count, correct } = findMore(project, correction);
  const captions = correct();
  const { said, name: written } = correction;
  const corrected = [{ said, written }, ...differences];
  const clips = correctClips(project.clips, captions.cues, corrected);
  return {
    captions,
    corrected,
    count,
    clips: clips.filter((clip, at) => clip !== project.clips[at]).length,
    /** It was heard in more than one way. */
    varies: differences.some(
      (item) => item.said.toLowerCase() !== said.toLowerCase(),
    ),
  };
}

/** Offers to do what somebody has corrected by hand everywhere else. */
export function useCorrections({
  projectRef,
  apply,
  notify,
  onNames,
}: {
  projectRef: RefObject<Project | null>;
  /** Returns how many clips were changed, or nothing if it failed. */
  apply: (corrected: Corrected) => number | undefined;
  notify: (message: string, undo?: string, offer?: Notice["offer"]) => void;
  /** Shows the list of names. */
  onNames: () => void;
}) {
  const remember = (label: string, correction: Noticed) => ({
    label,
    accept() {
      const { said, name } = correction;
      learnName({ said, name, isName: true });
      notify(`“${name}” is on your list of names now.`, undefined, {
        label: "See the list",
        accept: onNames,
      });
    },
  });
  return {
    /** What to suggest after a text was changed, if there is anything. */
    suggest(before: string, after: string): Suggestion | undefined {
      const project = projectRef.current;
      const correction =
        project && noticeCorrection(before, after, idiomOf(project.cues));
      if (!correction) return;
      const { said, name } = correction;
      const canLearn = correction.isTerm && !isRemembered(correction);
      const { count, clips, varies } = findRest(project, correction);
      if (!count && !clips)
        return canLearn
          ? {
              message: `“${name}” can be right in other videos, too.`,
              offer: remember("Remember it", correction),
            }
          : undefined;
      return {
        message: count
          ? varies
            ? `“${said}” and the like were heard ${times(count)}.`
            : `“${said}” was heard ${times(count)}.`
          : `“${said}” is also ${inClips(clips)}.`,
        offer: {
          label:
            count === 1 || (!count && clips === 1)
              ? "Correct that, too"
              : "Correct these, too",
          accept() {
            // Something else can have been changed in the meantime.
            const current = projectRef.current;
            if (current?.id !== project.id) return;
            const rest = findRest(current, correction);
            const clips = apply(rest);
            if (clips === undefined) return;
            notify(
              rest.count
                ? `Wrote “${name}” ${times(rest.count)}${alsoInClips(clips)}.`
                : `Wrote “${name}” ${inClips(clips)}, too.`,
              "Take it back",
              canLearn
                ? remember("Remember it for other videos", correction)
                : undefined,
            );
          },
        },
      };
    },
  };
}
