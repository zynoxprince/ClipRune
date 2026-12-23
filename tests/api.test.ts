import { describe, it, expect, vi, afterEach } from "vitest";
import { POST } from "../src/app/api/analyze/route";
const body = {
  model: "openai/gpt-4o-mini",
  duration: 60,
  minDuration: 15,
  maxDuration: 30,
  count: 5,
  focus: "",
  cues: [{ start: 0, end: 20, text: "hello" }],
};
function request(data: unknown = body, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/analyze", {
    method: "POST",
    headers: {
      Authorization: "Bearer test-user-key",
      "Content-Type": "application/json",
      ...headers,
    },
    body: typeof data === "string" ? data : JSON.stringify(data),
  });
}
afterEach(() => vi.unstubAllGlobals());
describe("analysis route", () => {
  it("requires a user key", async () => {
    expect((await POST(request(body, { Authorization: "" }))).status).toBe(401);
  });
  it("rejects cross-origin requests", async () => {
    expect(
      (await POST(request(body, { Origin: "https://evil.test" }))).status,
    ).toBe(403);
  });
  it("rejects malformed JSON and excessive payloads before upstream work", async () => {
    expect((await POST(request("{bad"))).status).toBe(400);
    expect((await POST(request("x".repeat(750001)))).status).toBe(413);
  });
  it("sends the user key to OpenRouter and returns validated clips", async () => {
    const fetch = vi.fn().mockResolvedValue(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                clips: [
                  {
                    title: "Hi",
                    start: 0,
                    end: 20,
                    score: 88,
                    reason: "Self contained",
                    hook: "Hello",
                  },
                ],
              }),
            },
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect((await response.json()).clips).toHaveLength(1);
    expect(fetch.mock.calls[0][0]).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer test-user-key",
    );
  });
  it("tells the model about several recordings, but not what they are called", async () => {
    const clip = { title: "Hi", score: 88, reason: "Good", hook: "Hello" };
    const clips = [{ ...clip, start: 2, end: 26 }];
    const fetch = vi.fn(async (_: string, init: RequestInit) => {
      asked.push(String(init.body));
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ clips }) } }],
      });
    });
    const asked: string[] = [];
    vi.stubGlobal("fetch", fetch);
    const parts = [
      { start: 0, name: "Secret plans.mp4" },
      { start: 25, name: "More of them.mp4" },
    ];
    const response = await POST(request({ ...body, parts }));
    expect((await response.json()).clips).toMatchObject([
      { start: 2, end: 24.999 },
    ]);
    await POST(request());
    expect(asked[0]).toContain(
      "The source consists of 2 separate recordings, which begin at 0, 25 seconds. Every clip has to stay within one of them.",
    );
    expect(asked[0]).not.toContain("Secret");
    expect(asked[1]).not.toContain("separate recordings");
  });
  it("returns actionable credit errors without provider payload leakage", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(new Response("sensitive error", { status: 402 })),
    );
    const response = await POST(request());
    expect(response.status).toBe(402);
    expect((await response.json()).error).toContain("credits");
  });
  it("rejects invalid model output", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ choices: [{ message: { content: "nonsense" } }] }),
        ),
    );
    expect((await POST(request())).status).toBe(502);
  });
});
