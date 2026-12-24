import { PROJECT_LIMITS } from "./project-limits";
import type { PostCopy } from "./types";

export const NO_POST: PostCopy = { title: "", caption: "", hashtags: [] };

const sameTag = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** One hashtag without its "#", or nothing when no letter is left. */
export function cleanHashtag(text: string): string {
  // Some scripts need the invisible joiners between letters.
  const tag = text
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}_\u200c\u200d]/gu, "")
    .slice(0, PROJECT_LIMITS.hashtagCharacters);
  return /\p{L}/u.test(tag) ? tag : "";
}
/** Hashtags from whatever somebody typed: "#one, two #three". */
export function parseHashtags(text: string): string[] {
  const tags: string[] = [];
  for (const part of text.split(/[\s,;#＃]+/u)) {
    const tag = cleanHashtag(part);
    if (tag && !tags.some((other) => sameTag(other, tag))) tags.push(tag);
  }
  return tags.slice(0, PROJECT_LIMITS.hashtags);
}
export const formatHashtags = (tags: readonly string[]) =>
  tags.map((tag) => `#${tag}`).join(" ");

const paragraphs = (...parts: string[]) =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n\n");
/** What goes into the caption or description field. */
export const captionText = ({ caption, hashtags }: PostCopy) =>
  paragraphs(caption, formatHashtags(hashtags));
export const postText = (post: PostCopy) =>
  paragraphs(post.title, captionText(post));
export const isEmptyPost = (post: PostCopy) => !postText(post);
