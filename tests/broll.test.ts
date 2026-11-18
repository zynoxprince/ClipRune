import { describe, expect, it, vi } from "vitest";
import {
  activeBroll,
  brollAlpha,
  brollScale,
  dataUrlToBlob,
  generateBrollImage,
  planBroll,
  validateMoments,
} from "@/lib/broll";

const range = { start: 10, end: 40 };
const moment = (start: number, end: number, prompt = "A student writing") => ({
  start,
  end,
  prompt,
});

describe("validating planned moments", () => {
  it("keeps good moments in time order with fresh ids", () => {
    const out = validateMoments(
      { moments: [moment(25, 28), moment(14, 17)] },
      range,
    );
    expect(out.map((m) => [m.start, m.end])).toEqual([
      [14, 17],
      [25, 28],
    ]);
    expect(new Set(out.map((m) => m.id)).size).toBe(2);
  });

  it("clamps to the clip, avoids hook and closing line, and caps length", () => {
    const [first] = validateMoments({ moments: [moment(10, 20)] }, range);
    expect(first.start).toBe(11.5); // after the 1.5 s hook
    expect(first.end - first.start).toBeLessThanOrEqual(5);
    const [last] = validateMoments({ moments: [moment(37, 45)] }, range);
    expect(last.end).toBeLessThanOrEqual(38.5);
  });

  it("drops overlaps, too-short moments and extras", () => {
    const out = validateMoments(
      {
        moments: [
          moment(14, 17),
          moment(16, 19), // overlaps the first
          moment(17.2, 17.4), // grown to the minimum but too close
          moment(22, 25),
          moment(27, 30),
          moment(31, 34),
          moment(35, 37),
        ],
      },
      range,
    );
    expect(out.length).toBeLessThanOrEqual(4);
    for (let i = 1; i < out.length; i++)
      expect(out[i].start).toBeGreaterThanOrEqual(out[i - 1].end + 1);
  });

  it("rejects malformed plans instead of guessing", () => {
    expect(validateMoments({ moments: "no" }, range)).toEqual([]);
    expect(validateMoments(null, range)).toEqual([]);
    expect(validateMoments({ moments: [moment(14, 17, "x")] }, range)).toEqual(
      [],
    );
  });
});

describe("planning with the chat model", () => {
  const cues = [
    {
      id: "1",
      start: 12,
      end: 15,
      text: "She drew the whole concept on a blank page.",
    },
    { id: "2", start: 90, end: 95, text: "Outside the clip." },
  ];
  const reply = (content: string, status = 200) =>
    vi.fn(async () =>
      Response.json({ choices: [{ message: { content } }] }, { status }),
    );

  it("sends only this clip's captions and parses fenced JSON", async () => {
    const fetchImpl = reply(
      '```json\n{"moments":[{"start":12.5,"end":15,"prompt":"A hand sketching a concept map on paper"}]}\n```',
    );
    const out = await planBroll({
      cues,
      range,
      key: "k",
      model: "google/gemini-3.8-flash",
      signal: new AbortController().signal,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(out).toHaveLength(1);
    const body = JSON.parse(
      ((fetchImpl.mock.calls[0] as unknown[])[1] as RequestInit).body as string,
    );
    expect(body.model).toBe("google/gemini-3.8-flash");
    expect(body.messages[1].content).toContain("blank page");
    expect(body.messages[1].content).not.toContain("Outside the clip");
  });

  it("returns nothing for an empty plan or a clip without captions", async () => {
    const ctl = new AbortController().signal;
    expect(
      await planBroll({ cues: [], range, key: "k", model: "m", signal: ctl }),
    ).toEqual([]);
    expect(
      await planBroll({
        cues,
        range,
        key: "k",
        model: "m",
        signal: ctl,
        fetchImpl: reply('{"moments":[]}') as unknown as typeof fetch,
      }),
    ).toEqual([]);
  });

  it("explains key and credit failures", async () => {
    const run = (status: number) =>
      planBroll({
        cues,
        range,
        key: "k",
        model: "m",
        signal: new AbortController().signal,
        fetchImpl: (async () => new Response("{}", { status })) as typeof fetch,
      });
    await expect(run(401)).rejects.toThrow(/rejected your API key/);
    await expect(run(402)).rejects.toThrow(/\$1\.00/);
    await expect(run(500)).rejects.toThrow(/failed \(500\)/);
  });
});

describe("image generation", () => {
  const b64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const png = `data:image/png;base64,${b64}`;
  const ok = (data: unknown, media_type?: string) =>
    vi.fn(async () =>
      Response.json({
        created: 1,
        data: data === undefined ? [] : [{ b64_json: data, media_type }],
      }),
    );
  const request = (fetchImpl: ReturnType<typeof vi.fn>) => {
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    return { url, init, body: JSON.parse(init.body as string) };
  };

  it("defaults to GPT Image 2.6 Sunburst at low quality, vertical", async () => {
    const fetchImpl = ok(b64, "image/png");
    const blob = await generateBrollImage({
      prompt: "A desk lamp at night",
      key: "sk-x",
      signal: new AbortController().signal,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBeGreaterThan(10);
    const { url, init, body } = request(fetchImpl);
    expect(url).toBe("https://openrouter.ai/api/v1/images");
    expect(body).toMatchObject({
      model: "openai/gpt-image-2.6-sunburst",
      quality: "low",
      aspect_ratio: "9:16",
      n: 1,
    });
    expect(body.prompt).toContain("A desk lamp at night");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer sk-x",
    );
  });

  it("honors a chosen quality and omits it for models without one", async () => {
    const gpt = ok(b64);
    await generateBrollImage({
      prompt: "x",
      key: "k",
      quality: "high",
      signal: new AbortController().signal,
      fetchImpl: gpt as unknown as typeof fetch,
    });
    expect(request(gpt).body.quality).toBe("high");
    const banana = ok(b64, "image/jpeg");
    const blob = await generateBrollImage({
      prompt: "x",
      key: "k",
      model: "google/gemini-nano-banana-2.1",
      quality: "high",
      signal: new AbortController().signal,
      fetchImpl: banana as unknown as typeof fetch,
    });
    expect(blob.type).toBe("image/jpeg");
    expect(request(banana).body.model).toBe("google/gemini-nano-banana-2.1");
    expect(request(banana).body).not.toHaveProperty("quality");
  });

  it("fails clearly when no image comes back", async () => {
    const run = (impl: unknown) =>
      generateBrollImage({
        prompt: "x",
        key: "k",
        signal: new AbortController().signal,
        fetchImpl: impl as typeof fetch,
      });
    await expect(run(ok(undefined))).rejects.toThrow(/did not return an image/);
    await expect(run(ok(""))).rejects.toThrow(/did not return an image/);
    await expect(run(ok("PGI+", "text/html"))).rejects.toThrow(
      /other than an image/,
    );
    await expect(
      run(async () => new Response("{}", { status: 402 })),
    ).rejects.toThrow(/\$1\.00/);
  });

  it("decodes plain and base64 data URLs", () => {
    expect(dataUrlToBlob(png).size).toBeGreaterThan(10);
    expect(() => dataUrlToBlob("nope")).toThrow();
  });
});

describe("cutaway timing", () => {
  const item = { id: "b", start: 10, end: 13 };
  it("fades in and out and pushes in slowly", () => {
    expect(brollAlpha(item, 9.9)).toBe(0);
    expect(brollAlpha(item, 10)).toBe(0);
    expect(brollAlpha(item, 10.1)).toBeCloseTo(0.5, 1);
    expect(brollAlpha(item, 11.5)).toBe(1);
    expect(brollAlpha(item, 12.9)).toBeCloseTo(0.5, 1);
    expect(brollAlpha(item, 13)).toBe(0);
    expect(brollScale(item, 10)).toBe(1);
    expect(brollScale(item, 13)).toBeCloseTo(1.07, 5);
  });
  it("finds the active cutaway", () => {
    expect(activeBroll([{ ...item, prompt: "p" }], 11)?.id).toBe("b");
    expect(activeBroll([{ ...item, prompt: "p" }], 14)).toBeUndefined();
    expect(activeBroll(undefined, 1)).toBeUndefined();
  });
});
