"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { draftPost, writePosts } from "@/lib/social-post";
import type { CaptionLanguage, PostCopy, Project } from "@/lib/types";

export type PostTools = ReturnType<typeof usePosts>;
type Posts = Map<string, PostCopy>;

const count = (posts: number) => (posts === 1 ? "a post" : `${posts} posts`);

/** Writes the posts of clips, on the device or with an AI model. */
export function usePosts({
  projectRef,
  projectId,
  apiKey,
  model,
  notify,
  onPosts,
}: {
  projectRef: RefObject<Project | null>;
  projectId?: string;
  apiKey: string;
  model: string;
  notify: (message: string, undo?: string) => void;
  /** Saves them in a language; returns whether that worked. */
  onPosts: (posts: Posts, language: CaptionLanguage) => boolean;
}) {
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), [projectId]);

  const chosen = (project: Project, ids: readonly string[]) =>
    project.clips.filter((clip) => ids.includes(clip.id));

  function draft(ids: readonly string[], language: CaptionLanguage) {
    const project = projectRef.current;
    if (!project) return;
    const posts: Posts = new Map(
      chosen(project, ids).map((clip) => [
        clip.id,
        draftPost(project, clip, language),
      ]),
    );
    if (posts.size && onPosts(posts, language))
      notify(`Drafted ${count(posts.size)} on your device.`, "Undo");
  }

  async function write(
    ids: readonly string[],
    wishes: string,
    language: CaptionLanguage,
  ) {
    const project = projectRef.current;
    if (!project || running.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    setBusy(true);
    let written = 0;
    try {
      await writePosts({
        project,
        clips: chosen(project, ids),
        language,
        wishes,
        key: apiKey,
        model,
        signal,
        onPosts: (posts) => {
          if (!signal.aborted && onPosts(posts, language))
            written += posts.size;
        },
      });
      if (written) notify(`Wrote ${count(written)}. Read before you publish.`);
    } catch (error) {
      if (!signal.aborted)
        notify(
          `${written ? `Wrote ${count(written)}, then stopped. ` : ""}${error instanceof Error ? error.message : "Writing posts failed."}`,
        );
    } finally {
      running.current = null;
      setBusy(false);
    }
  }

  return {
    /** Set while an AI model writes. */
    busy,
    canUseAi: !!apiKey,
    draft,
    write,
    stop: () => running.current?.abort(),
  };
}
