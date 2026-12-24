"use client";
import { useEffect, useRef, useState } from "react";
import { PencilLine, Share2 } from "lucide-react";
import { canShare, shareVideo } from "@/lib/share";
import { captionText, formatHashtags, isEmptyPost } from "@/lib/post-copy";
import type { PostCopy } from "@/lib/types";
import { CopyButton } from "./copy-button";
import styles from "./post-panel.module.css";

/** What to write next to a finished video, and a way to send both off. */
export function SharePost({
  post,
  file,
  word = "video",
  onEdit,
}: {
  post: PostCopy;
  file?: File;
  /** What the file is. */
  word?: string;
  onEdit?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const section = useRef<HTMLElement>(null);
  // It turns up when a video is ready, wherever the dialog is scrolled to.
  useEffect(() => {
    section.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const shareable = !!file && canShare(file);
  if (isEmptyPost(post) && !shareable) return null;
  const text = captionText(post);
  return (
    <section ref={section} className={styles.ready} aria-label="Post it">
      <h4>Post it</h4>
      {!isEmptyPost(post) && (
        <div className={styles.text}>
          {post.title && <strong>{post.title}</strong>}
          {post.caption && <p>{post.caption}</p>}
          {post.hashtags.length > 0 && (
            <p className={styles.tags}>{formatHashtags(post.hashtags)}</p>
          )}
        </div>
      )}
      <div className={styles.write}>
        {shareable && (
          <button
            className="button primary"
            onClick={async () =>
              setFailed(
                (await shareVideo(file, { title: post.title, text })) ===
                  "failed",
              )
            }
          >
            <Share2 size={15} /> Share {word}
          </button>
        )}
        {post.title && <CopyButton text={post.title} label="Copy title" />}
        {text && <CopyButton text={text} label="Copy caption" />}
      </div>
      {failed && (
        <p className="error-text">
          Sharing did not work here. The {word} is in your downloads.
        </p>
      )}
      {onEdit && (
        <button className="text-link" onClick={onEdit}>
          <PencilLine size={13} /> Edit this post
        </button>
      )}
    </section>
  );
}
