import { describe, expect, it } from "vitest";
import {
  captionText,
  cleanHashtag,
  formatHashtags,
  isEmptyPost,
  parseHashtags,
  postText,
} from "@/lib/post-copy";

describe("hashtags", () => {
  it("reads whatever somebody types", () => {
    expect(parseHashtags("#one, two  #Three;four #TWO # 2025 a-b")).toEqual([
      "one",
      "two",
      "Three",
      "four",
      "ab",
    ]);
    expect(parseHashtags("a ".repeat(3) + "b")).toEqual(["a", "b"]);
    expect(parseHashtags("")).toEqual([]);
  });

  it("keeps what other scripts need inside a word", () => {
    expect(cleanHashtag("#हिन्दी")).toBe("हिन्दी");
    expect(cleanHashtag("می‌خواهم")).toBe("می‌خواهم");
    expect(cleanHashtag("🔥")).toBe("");
    // The same letter can be written as one sign or as two.
    expect(cleanHashtag("cafe\u0301")).toBe("caf\u00e9");
  });

  it("stays within what a project may hold", () => {
    const many = Array.from({ length: 50 }, (_, index) => `tag${index}`);
    expect(parseHashtags(many.join(" "))).toHaveLength(30);
    expect(cleanHashtag("x".repeat(500))).toHaveLength(100);
  });
});

describe("post text", () => {
  const post = { title: "Title", caption: "Line", hashtags: ["a", "b"] };

  it("puts the parts where they are pasted", () => {
    expect(captionText(post)).toBe("Line\n\n#a #b");
    expect(postText(post)).toBe("Title\n\nLine\n\n#a #b");
    expect(postText({ title: " ", caption: "Line", hashtags: [] })).toBe(
      "Line",
    );
    expect(formatHashtags([])).toBe("");
    expect(isEmptyPost({ title: " ", caption: "\n", hashtags: [] })).toBe(true);
  });
});
