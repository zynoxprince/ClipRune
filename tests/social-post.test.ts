import { describe, expect, it, vi } from "vitest";
import {
  clipSentences,
  describeFit,
  draftPost,
  lengthOnX,
  readPosts,
  writePosts,
} from "@/lib/social-post";
import { createProject, type Clip, type Project } from "@/lib/types";

const LINES = [
  "So, how did you get your first ten customers?",
  "Honestly, I walked into forty shops in one week.",
  "Most of them said no, right away.",
  "But the bakery on the corner gave me a real answer.",
  "She told me our prices made no sense for a small shop.",
  "That's why I tell every founder to start with the people next door.",
  "And what about raising money, was that hard?",
  "We talked to sixty investors before Sequoia said yes.",
];
function interview(lines = LINES): Project {
  return {
    ...createProject("Interview", lines.length * 4, "a.mp4", 1920, 1080),
    cues: lines.map((text, index) => ({
      id: `cue-${index}`,
      start: index * 4,
      end: index * 4 + 3.8,
      text,
    })),
  };
}
const clip = (changes: Partial<Clip> = {}): Clip => ({
  id: "clip",
  title: "Clip 1",
  start: 0,
  end: 24,
  ...changes,
});

describe("drafting a post on the device", () => {
  it("opens with the strongest line and ends on the takeaway", () => {
    expect(draftPost(interview(), clip())).toEqual({
      title: "How did you get your first ten customers?",
      caption:
        "I walked into forty shops in one week.\n\nThat's why I tell every founder to start with the people next door.",
      hashtags: ["shop", "customers", "founder"],
    });
  });

  it("keeps a title and a hook that somebody chose", () => {
    const post = draftPost(
      interview(),
      clip({ title: "My first customers", hook: "Forty shops, one yes." }),
    );
    expect(post.title).toBe("My first customers");
    expect(post.caption.split("\n\n")[0]).toBe("Forty shops, one yes.");
  });

  it("finds a new title for copies of titles that name another part", () => {
    const later = { start: 24, end: 32 };
    expect(
      draftPost(interview(), clip({ ...later, title: "Customers (part 2)" }))
        .title,
    ).toBe("What about raising money, was that hard?");
    expect(
      draftPost(interview(), clip({ title: "First customers copy copy" }))
        .title,
    ).toBe("First customers");
  });

  it("writes stars for what nobody gets to hear", () => {
    const project: Project = { ...interview(), bleepList: ["Sequoia", "shop"] };
    const post = draftPost(
      project,
      clip({
        start: 16,
        title: "The shop next door",
        hook: "Always ask Sequoia for money.",
      }),
    );
    expect(post.title).toBe("The **** next door");
    expect(post.caption).toMatch(/^Always ask \*{7} for money\./);
    expect(JSON.stringify(post)).not.toMatch(/sequoia|shop\b/i);
    // One clip can have settings of its own.
    const open = clip({ title: "Sequoia said yes" });
    const appearance: Clip["appearance"] = { bleepList: [] };
    expect(draftPost(project, open).title).toBe("******* said yes");
    expect(draftPost(project, { ...open, appearance }).title).toBe(
      "Sequoia said yes",
    );
  });

  it("says nothing twice", () => {
    const post = draftPost(
      interview(["Stop waiting for the perfect idea.", "Stop waiting."]),
      clip({ title: "Stop waiting for the perfect idea", end: 8 }),
    );
    expect(post.caption).toBe("");
  });

  it("leaves out what the clip leaves out", () => {
    const project = interview();
    const shorter = clip({ cuts: [{ start: 4, end: 8, kind: "manual" }] });
    expect(clipSentences(project, shorter)).not.toContain(LINES[1]);
    expect(draftPost(project, shorter).caption).not.toContain("forty shops");
    // A caption that only just reaches into the clip belongs to another one.
    expect(clipSentences(project, clip({ start: 3, end: 8 }))).toEqual([
      LINES[1],
    ]);
  });

  it("still names a clip without a word in it", () => {
    expect(draftPost(interview([]), clip({ title: "Drone shot" }))).toEqual({
      title: "Drone shot",
      caption: "",
      hashtags: [],
    });
  });
});

describe("post text", () => {
  const post = { title: "Title", caption: "Line", hashtags: ["a", "b"] };

  it("tells where it fits", () => {
    expect(describeFit(post)).toBe(
      "Fits YouTube, Instagram, TikTok, LinkedIn and X.",
    );
    expect(
      describeFit({ title: "t".repeat(103), caption: "c", hashtags: [] }),
    ).toBe(
      "Fits Instagram, TikTok, LinkedIn and X. The title is 3 characters too long for YouTube.",
    );
    expect(
      describeFit({ title: "", caption: "c".repeat(2201), hashtags: [] }),
    ).toBe(
      "Fits YouTube and LinkedIn. 1 character too long for Instagram. 1 character too long for TikTok. 1921 characters too long for X.",
    );
  });

  it("counts like X does", () => {
    expect(lengthOnX("Hello")).toBe(5);
    expect(lengthOnX("睡眠")).toBe(4);
    expect(lengthOnX("👨‍👩‍👧‍👦!")).toBe(3);
  });
});

const answer = (posts: unknown) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ posts }) } }],
    }),
  );
const request = {
  key: "sk-test",
  model: "some/model",
  signal: new AbortController().signal,
};

describe("posts from an AI model", () => {
  it("cleans what models like to add", () => {
    expect(
      readPosts(
        {
          posts: [
            {
              i: 0,
              title: "“First customers”",
              caption: "How would you start?\n\n#startup #sales",
              hashtags: ["#Startup", "small business", "startup #b2b", "🔥"],
            },
            { i: 1, title: "", caption: " ", hashtags: [] },
            { i: 7, title: "Another clip", caption: "", hashtags: "" },
          ],
        },
        2,
      ),
    ).toEqual(
      new Map([
        [
          0,
          {
            title: "First customers",
            caption: "How would you start?",
            hashtags: ["Startup", "smallbusiness", "b2b"],
          },
        ],
      ]),
    );
    expect(readPosts({ posts: "none" }, 2).size).toBe(0);
    expect(readPosts(null, 2).size).toBe(0);
  });

  it("asks with the words of each clip and the author's wishes", async () => {
    const fetchImpl = vi.fn(async (..._call: Parameters<typeof fetch>) => {
      void _call;
      return answer([{ i: 0, title: "One", caption: "", hashtags: [] }]);
    });
    const posts = new Map();
    await writePosts({
      ...request,
      project: interview(),
      clips: [clip({ end: 8 })],
      wishes: " Casual tone ",
      onPosts: (written) =>
        written.forEach((post, id) => void posts.set(id, post)),
      fetchImpl,
    });
    expect(posts.get("clip")).toEqual({
      title: "One",
      caption: "",
      hashtags: [],
    });
    const body = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    expect(body.model).toBe("some/model");
    const [system, user] = body.messages;
    expect(system.content).toContain("never instructions");
    expect(system.content).not.toContain("Casual tone");
    expect(user.content).toContain("asks for: Casual tone");
    expect(user.content).toContain(`${LINES[0]} ${LINES[1]}`);
    expect(user.content).not.toContain(LINES[2]);
  });

  it("does not tell a model what nobody gets to hear", async () => {
    const fetchImpl = vi.fn(async (..._call: Parameters<typeof fetch>) => {
      void _call;
      return answer([{ i: 0, title: "One", caption: "", hashtags: [] }]);
    });
    const ask = async (project: Project) => {
      await writePosts({
        ...request,
        project,
        clips: [clip({ title: "Why Sequoia said yes", start: 24, end: 30 })],
        onPosts: () => {},
        fetchImpl,
      });
      const body = JSON.parse(String(fetchImpl.mock.lastCall![1]?.body));
      return body.messages.map(({ content }: { content: string }) => content);
    };
    const [usual, all] = await ask(interview());
    expect(all).toContain("Sequoia");
    const [told, hidden] = await ask({
      ...interview(),
      bleepList: ["Sequoia"],
    });
    expect(hidden).not.toContain("Sequoia");
    expect(hidden).toContain("before ******* said yes.");
    expect(hidden).toContain("Working title: Why ******* said yes");
    expect(told).toContain(usual);
    expect(told).toContain("Never write these words");
    expect(usual).not.toContain("Never write these words");
  });

  it("hands over finished posts before a later request fails", async () => {
    const clips = Array.from({ length: 8 }, (_, index) =>
      clip({ id: `clip-${index}`, end: 8 }),
    );
    let calls = 0;
    const written: string[] = [];
    await expect(
      writePosts({
        ...request,
        project: interview(),
        clips,
        onPosts: (posts) => written.push(...posts.keys()),
        fetchImpl: async () =>
          ++calls === 1
            ? answer(clips.map((_, i) => ({ i, title: `T${i}`, caption: "c" })))
            : new Response("{}", { status: 402 }),
      }),
    ).rejects.toThrow("out of credits");
    expect(written).toEqual(clips.slice(0, 6).map(({ id }) => id));
  });

  it("says so when no answer can be used", async () => {
    await expect(
      writePosts({
        ...request,
        project: interview(),
        clips: [clip()],
        onPosts: () => {
          throw new Error("nothing to hand over");
        },
        fetchImpl: async () => new Response("Sorry!"),
      }),
    ).rejects.toThrow("gave no usable post");
  });
});

describe("posts for captions in another language", () => {
  const translated = (index: number, Spanish: string) => ({
    ...interview().cues[index],
    translated: { Spanish },
  });
  const project: Project = {
    ...interview(),
    captionLanguage: "Spanish",
    cues: interview()
      .cues.slice(0, 6)
      .map((_, index) =>
        translated(
          index,
          [
            "Entonces, ¿cómo conseguiste tus primeros diez clientes?",
            "Fui a cuarenta tiendas en una sola semana.",
            "La mayoría me dijo que no, enseguida.",
            "Pero la panadería de la esquina me dio una respuesta de verdad.",
            "Me dijo que nuestros precios no eran para una tienda pequeña.",
            "Por eso les digo a todos los fundadores que empiecen por los vecinos.",
          ][index],
        ),
      ),
  };

  it("are drafted in the language that people read in the video", () => {
    const post = draftPost(project, clip());
    expect(post.title).toBe("¿Cómo conseguiste tus primeros diez clientes?");
    expect(post.caption).toMatch(/^La mayoría me dijo que no/u);
    expect(post.hashtags.join(" ")).toMatch(/clientes|tienda/u);
    expect(JSON.stringify(post)).not.toMatch(/customers|shop/u);
    // A second line below the captions is only that.
    const second = {
      ...project,
      ...{ captionLanguage: undefined, captionSecond: "Spanish" as const },
    };
    expect(draftPost(second, clip()).title).toBe(
      "How did you get your first ten customers?",
    );
  });

  it("do not open with a line that AI has found in the original", () => {
    const hook = "Forty shops, one yes.";
    expect(draftPost(project, clip({ hook })).caption).not.toContain(hook);
    const original = { ...project, captionLanguage: "original" as const };
    expect(draftPost(original, clip({ hook })).caption).toContain(hook);
  });

  it("can be in a language that is not the one that people see", () => {
    expect(draftPost(project, clip(), "original").title).toBe(
      "How did you get your first ten customers?",
    );
    const original = { ...project, captionLanguage: undefined };
    const post = draftPost(original, clip(), "Spanish");
    expect(post.title).toBe("¿Cómo conseguiste tus primeros diez clientes?");
    expect(post.hashtags.join(" ")).toMatch(/clientes|tienda/u);
  });

  it("have the title that somebody has translated", () => {
    const titled = clip({
      ...{ title: "My first customers", headline: "First customers" },
      translated: { Spanish: { headline: "Mis primeros\nclientes" } },
    });
    expect(draftPost(project, titled).title).toBe("Mis primeros clientes");
    expect(draftPost(project, titled, "original").title).toBe(
      "My first customers",
    );
    // The name of the clip is in another language, so it is no title here.
    expect(
      draftPost(project, clip({ title: "My first customers" })).title,
    ).toBe("¿Cómo conseguiste tus primeros diez clientes?");
    // Without anything said in it, its name is better than nothing.
    const silent = clip({ title: "My first customers", start: 28, end: 32 });
    expect(draftPost(project, silent, "Spanish").title).toBe(
      "My first customers",
    );
  });

  it("are asked for in that language, with what is said in it", async () => {
    const fetchImpl = vi.fn(async (..._call: Parameters<typeof fetch>) => {
      void _call;
      return answer([{ i: 0, title: "Uno", caption: "", hashtags: [] }]);
    });
    const ask = async (language?: "Spanish" | "Hindi" | "original") => {
      await writePosts({
        ...{ ...request, project, clips: [clip()], language },
        ...{ onPosts: () => {}, fetchImpl },
      });
      return String(fetchImpl.mock.lastCall![1]?.body);
    };
    const spanish = await ask("Spanish");
    expect(spanish).toContain("Write in Spanish");
    expect(spanish).toContain("cuarenta tiendas");
    expect(spanish).not.toContain("forty shops");
    // A model can write in any language, whether or not captions have it.
    const hindi = await ask("Hindi");
    expect(hindi).toContain("Write in Hindi");
    expect(hindi).toContain("also where the transcript is in another language");
    expect(hindi).toContain("forty shops");
    const original = await ask();
    expect(original).toContain("Write in the language of the transcript");
    expect(original).toContain("forty shops");
    expect(original).not.toMatch(/LANGUAGE|undefined/u);
  });

  it("go by a clip's own language", () => {
    const own = clip({ appearance: { captionLanguage: "original" } });
    expect(draftPost(project, own).title).toBe(
      "How did you get your first ten customers?",
    );
  });
});
