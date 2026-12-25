import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { fileKind } from "@/lib/dropped-file";

const app = manifest();

describe("the installed app", () => {
  it("has icons of the size they say", () => {
    for (const { src, sizes, type } of app.icons ?? []) {
      const file = readFileSync(`public${src}`);
      if (type !== "image/png") {
        expect(file.toString()).toContain("<svg");
        continue;
      }
      // Every PNG starts with its width and height at this place.
      const size = `${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`;
      expect(size, src).toBe(sizes);
    }
    expect(app.icons?.map(({ purpose }) => purpose)).toContain("maskable");
    expect(existsSync("public/icon-apple.png")).toBe(true);
  });

  it("opens every kind of video and sound file", () => {
    const [{ action, accept }] = app.file_handlers ?? [];
    expect(action).toBe("/");
    const kinds = Object.values(accept)
      .flat()
      .map((extension) => fileKind({ name: `file${extension}`, type: "" }));
    expect(new Set(kinds)).toEqual(new Set(["video", "music"]));
    expect(Object.keys(accept)).toContain("video/mp4");
    expect(accept["video/mp4"]).toEqual([".mp4", ".m4v"]);
    // Files of cameras are called like those of programs in TypeScript.
    expect(accept["video/mp2t"]).toEqual([".mts", ".m2ts"]);
  });

  it("gets shared files at an address that exists", () => {
    const { share_target } = app;
    expect(share_target).toMatchObject({
      action: "/share",
      method: "POST",
      params: { files: [{ name: "file" }] },
    });
    expect(existsSync("src/app/share/route.ts")).toBe(true);
  });
});
