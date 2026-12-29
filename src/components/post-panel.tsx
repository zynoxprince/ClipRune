"use client";
import { useMemo, useState } from "react";
import {
  Captions,
  Languages,
  PencilLine,
  Sparkles,
  Square,
} from "lucide-react";
import { untranslated } from "@/lib/caption-languages";
import { clipIn, isSaidIn, postIn, shownLanguage } from "@/lib/clip-languages";
import type { LanguageName } from "@/lib/languages";
import {
  captionText,
  formatHashtags,
  isEmptyPost,
  NO_POST,
  parseHashtags,
} from "@/lib/post-copy";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { describeFit } from "@/lib/social-post";
import { linesOfPost } from "@/lib/translate-clips";
import type {
  CaptionLanguage,
  Clip,
  ClipWords,
  PostCopy,
  Project,
} from "@/lib/types";
import { ClipChapters } from "./clip-chapters";
import { CopyButton } from "./copy-button";
import type { PostTools } from "./use-posts";
import {
  FirstWords,
  useLanguages,
  WordsLanguage,
  wordsIn,
} from "./words-language";
import styles from "./post-panel.module.css";

export function PostPanel({
  project,
  clip,
  tools,
  onWrite,
  onTranscribe,
  onTranslate,
}: {
  project: Project;
  clip?: Clip;
  tools: PostTools;
  onWrite: (words: ClipWords, language: CaptionLanguage) => void;
  onTranscribe: () => void;
  /** Adds a language, or what is missing of it. */
  onTranslate: (language?: LanguageName) => void;
}) {
  const { cues, clips } = project;
  const [everyClip, setEveryClip] = useState(false);
  const [wishes, setWishes] = useState("");
  const languages = useLanguages(project);
  const seen: CaptionLanguage = shownLanguage(project, clip) ?? "original";
  // A post is no part of the video, so it can be read in another language.
  const [choice, setChoice] = useState({ seen, language: seen });
  const wanted = choice.seen === seen ? choice.language : seen;
  const language =
    wanted === "original" || languages.includes(wanted) ? wanted : "original";
  const unwritten = useMemo(
    () =>
      clips.filter(
        (entry) =>
          !postIn(entry, language) && isSaidIn({ cues }, entry, "original"),
      ),
    [cues, clips, language],
  );
  if (!clip)
    return (
      <p className="hint">
        Select a clip to write the title, caption and hashtags for its post.
      </p>
    );
  const other = language === "original" ? undefined : language;
  const written = postIn(clip, language);
  const {
    title = "",
    caption = "",
    hashtags = NO_POST.hashtags,
  } = written ?? {};
  /** What it says first of all, and what goes out in this language. */
  const first = (other && clip.post) || NO_POST;
  const post = clipIn(clip, other).post ?? NO_POST;
  const lines = linesOfPost(clip);
  const missing = other ? untranslated(lines, other).length : 0;
  const change = (post: Partial<PostCopy>) => onWrite({ post }, language);
  const others = unwritten.filter(({ id }) => id !== clip.id);
  const chosen = [
    ...(isSaidIn(project, clip, "original") ? [clip] : []),
    ...(everyClip ? others : []),
  ];
  const drafts = chosen.filter((entry) => isSaidIn(project, entry, language));
  const idsOf = (clips: readonly Clip[]) => clips.map(({ id }) => id);
  const { busy, canUseAi } = tools;
  return (
    <>
      <p className={`hint ${styles.intro}`}>
        What to write when you publish this clip. It comes along when you export
        several clips.
      </p>
      <WordsLanguage
        label="Post in"
        project={project}
        value={language}
        onChange={(language) => setChoice({ seen, language })}
      />
      {missing > 0 && (
        <p className="hint">
          {missing === lines.length
            ? `This post has no ${other} yet. `
            : `Parts of this post have no ${other} yet. `}
          <button className="text-link" onClick={() => onTranslate(other)}>
            Translate {missing === lines.length ? "it" : "them"}
          </button>
        </p>
      )}
      {chosen.length || others.length ? (
        <>
          <div className={styles.write}>
            <button
              className="button secondary"
              disabled={busy || !drafts.length}
              title={
                other && !drafts.length
                  ? `Translate its captions into ${other} first`
                  : undefined
              }
              onClick={() => tools.draft(idsOf(drafts), language)}
            >
              <PencilLine size={14} /> {written ? "Draft again" : "Draft it"}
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
                onClick={() =>
                  void tools.write(idsOf(chosen), wishes, language)
                }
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
                {other && ` in ${other}`}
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
        <span>{Array.from(title).length}</span>
      </div>
      <FirstWords>{first.title}</FirstWords>
      <input
        id="post-title"
        dir="auto"
        value={title}
        {...wordsIn(other, first.title)}
        maxLength={PROJECT_LIMITS.postTitleCharacters}
        readOnly={busy}
        onChange={(event) => change({ title: event.target.value })}
      />
      <div className="range-heading">
        <label htmlFor="post-caption">Post caption</label>
        <span>{Array.from(caption).length}</span>
      </div>
      <FirstWords>{first.caption}</FirstWords>
      <textarea
        id="post-caption"
        dir="auto"
        className={styles.caption}
        rows={5}
        value={caption}
        {...wordsIn(other, first.caption)}
        maxLength={PROJECT_LIMITS.postCaptionCharacters}
        readOnly={busy}
        onChange={(event) => change({ caption: event.target.value })}
      />
      {/* Their titles are in the language that is spoken. */}
      {!other && (
        <ClipChapters
          project={project}
          clip={clip}
          caption={caption}
          readOnly={busy}
          onChange={(caption) => change({ caption })}
        />
      )}
      <HashtagField
        key={`${clip.id} ${language}`}
        tags={hashtags}
        first={first.hashtags}
        readOnly={busy}
        onChange={(hashtags) => change({ hashtags })}
      />
      {!isEmptyPost(post) && (
        <>
          <p className="hint">{describeFit(post)}</p>
          <div className={styles.write}>
            <CopyButton text={post.title.trim()} label="Copy title" />
            <CopyButton text={captionText(post)} label="Copy caption" />
          </div>
          {!languages.length && (
            <button className="text-link" onClick={() => onTranslate()}>
              <Languages size={13} aria-hidden="true" /> Add a language
            </button>
          )}
        </>
      )}
    </>
  );
}

/** Hashtags are typed freely; what is not one yet does no harm. */
function HashtagField({
  tags,
  first,
  readOnly,
  onChange,
}: {
  tags: readonly string[];
  /** Those of the post in another language, to compare. */
  first: readonly string[];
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
      <FirstWords>{formatHashtags(first)}</FirstWords>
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
