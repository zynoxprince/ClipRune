"use client";
import { useMemo, useState } from "react";
import { Captions, PencilLine, Sparkles, Square } from "lucide-react";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import {
  captionText,
  describeFit,
  formatHashtags,
  isEmptyPost,
  parseHashtags,
} from "@/lib/social-post";
import type { Clip, Cue, PostCopy, Project } from "@/lib/types";
import { CopyButton } from "./copy-button";
import type { PostTools } from "./use-posts";
import styles from "./post-panel.module.css";

const EMPTY: PostCopy = { title: "", caption: "", hashtags: [] };
const hasWords = (cues: readonly Cue[], clip: Clip) =>
  cues.some(
    (cue) => cue.start < clip.end && cue.end > clip.start && cue.text.trim(),
  );

export function PostPanel({
  project: { cues, clips },
  clip,
  tools,
  onChange,
  onTranscribe,
}: {
  project: Pick<Project, "cues" | "clips">;
  clip?: Clip;
  tools: PostTools;
  onChange: (changes: Partial<Clip>) => void;
  onTranscribe: () => void;
}) {
  const [everyClip, setEveryClip] = useState(false);
  const [wishes, setWishes] = useState("");
  const unwritten = useMemo(
    () => clips.filter((entry) => !entry.post && hasWords(cues, entry)),
    [cues, clips],
  );
  if (!clip)
    return (
      <p className="hint">
        Select a clip to write the title, caption and hashtags for its post.
      </p>
    );
  const post = clip.post ?? EMPTY;
  const change = (changes: Partial<PostCopy>) => {
    const next = { ...post, ...changes };
    onChange({ post: isEmptyPost(next) ? undefined : next });
  };
  const others = unwritten.filter(({ id }) => id !== clip.id);
  const chosen = [
    ...(hasWords(cues, clip) ? [clip] : []),
    ...(everyClip ? others : []),
  ].map(({ id }) => id);
  const { busy, canUseAi } = tools;
  return (
    <>
      <h4>Post</h4>
      <p className="hint">
        What to write when you publish this clip. Batch exports include it.
      </p>
      {chosen.length || others.length ? (
        <>
          <div className={styles.write}>
            <button
              className="button secondary"
              disabled={busy || !chosen.length}
              onClick={() => tools.draft(chosen)}
            >
              <PencilLine size={14} /> {clip.post ? "Draft again" : "Draft it"}
            </button>
            {busy ? (
              <button className="button secondary" onClick={tools.stop}>
                <Square size={13} /> Stop writing
              </button>
            ) : (
              <button
                className="button secondary"
                disabled={!canUseAi || !chosen.length}
                title={
                  canUseAi
                    ? "Use your AI model to write it"
                    : "Add your OpenRouter key in AI settings"
                }
                onClick={() => void tools.write(chosen, wishes)}
              >
                <Sparkles size={14} /> Write with AI
              </button>
            )}
          </div>
          {others.length > 0 && (
            <label className="check-row">
              <input
                type="checkbox"
                checked={everyClip}
                disabled={busy}
                onChange={(event) => setEveryClip(event.target.checked)}
              />
              <span>
                {others.length === 1
                  ? "Also for the other clip without a post"
                  : `Also for the ${others.length} other clips without a post`}
                <small>Posts you already have stay as they are</small>
              </span>
            </label>
          )}
          {canUseAi && (
            <>
              <label className="field-label" htmlFor="post-wishes">
                Wishes for the AI <span className="muted">Optional</span>
              </label>
              <input
                id="post-wishes"
                value={wishes}
                maxLength={500}
                placeholder="Casual tone, mention my newsletter…"
                onChange={(event) => setWishes(event.target.value)}
              />
            </>
          )}
          <p className="hint">
            Drafts use the words of the clip and stay on your device. AI gets
            its captions through OpenRouter.
          </p>
        </>
      ) : (
        <>
          <p className="hint">
            With captions, ClipRune can draft this for you. You can also write
            it yourself.
          </p>
          <button className="button secondary" onClick={onTranscribe}>
            <Captions size={15} /> Get captions
          </button>
        </>
      )}
      <div className="range-heading">
        <label htmlFor="post-title">Post title</label>
        <span>{Array.from(post.title).length}</span>
      </div>
      <input
        id="post-title"
        value={post.title}
        maxLength={PROJECT_LIMITS.postTitleCharacters}
        readOnly={busy}
        onChange={(event) => change({ title: event.target.value })}
      />
      <div className="range-heading">
        <label htmlFor="post-caption">Post caption</label>
        <span>{Array.from(post.caption).length}</span>
      </div>
      <textarea
        id="post-caption"
        className={styles.caption}
        rows={5}
        value={post.caption}
        maxLength={PROJECT_LIMITS.postCaptionCharacters}
        readOnly={busy}
        onChange={(event) => change({ caption: event.target.value })}
      />
      <HashtagField
        key={clip.id}
        tags={post.hashtags}
        readOnly={busy}
        onChange={(hashtags) => change({ hashtags })}
      />
      {clip.post && (
        <>
          <p className="hint">{describeFit(post)}</p>
          <div className={styles.write}>
            <CopyButton text={post.title.trim()} label="Copy title" />
            <CopyButton text={captionText(post)} label="Copy caption" />
          </div>
        </>
      )}
    </>
  );
}

/** Hashtags are typed freely; what is not one yet does no harm. */
function HashtagField({
  tags,
  readOnly,
  onChange,
}: {
  tags: readonly string[];
  readOnly: boolean;
  onChange: (tags: string[]) => void;
}) {
  const [text, setText] = useState(() => formatHashtags(tags));
  const [seen, setSeen] = useState(tags);
  if (tags !== seen) {
    setSeen(tags);
    // Changed from outside, by a draft or undo; typing got there first.
    if (parseHashtags(text).join() !== tags.join())
      setText(formatHashtags(tags));
  }
  return (
    <>
      <div className="range-heading">
        <label htmlFor="post-hashtags">Hashtags</label>
        <span>{tags.length}</span>
      </div>
      <input
        id="post-hashtags"
        value={text}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        placeholder="#topic #another"
        readOnly={readOnly}
        onChange={(event) => {
          setText(event.target.value);
          onChange(parseHashtags(event.target.value));
        }}
        onBlur={() => setText(formatHashtags(tags))}
      />
    </>
  );
}
