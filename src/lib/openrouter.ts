import { reach } from "./connection";

/** What a model has to know about the stars in what it reads. */
export const ABOUT_STARS =
  " Stars stand for words that nobody gets to hear. Never write these words, or what they may be.";

/** One request to a text model that answers with a JSON object. */
export async function askForJson({
  key,
  model,
  instructions,
  material,
  temperature = 0.3,
  failure,
  signal,
  fetchImpl = fetch,
}: {
  key: string;
  model: string;
  /** What to do, in our own words. */
  instructions: string;
  /** What to do it with; never mixed into the instructions. */
  material: string;
  temperature?: number;
  /** Starts the message for an unexpected status, like "Styling failed". */
  failure: string;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<unknown> {
  const response = await reach(
    fetchImpl("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "X-Title": "ClipRune",
      },
      body: JSON.stringify({
        model,
        temperature,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: instructions },
          { role: "user", content: material },
        ],
      }),
    }),
    "OpenRouter",
  );
  if (response.status === 401 || response.status === 403)
    throw new Error("OpenRouter rejected your API key. Check AI settings.");
  if (response.status === 402)
    throw new Error("Your OpenRouter account is out of credits.");
  if (!response.ok) throw new Error(`${failure} (${response.status}).`);
  const body = await response.json().catch(() => null);
  return readJson(body?.choices?.[0]?.message?.content);
}

/** The JSON object in an answer, even when it is wrapped in prose or fences. */
export function readJson(content: unknown): unknown {
  if (typeof content !== "string") return null;
  for (const text of [content, content.match(/\{[\s\S]*\}/)?.[0]])
    try {
      if (text) return JSON.parse(text);
    } catch {
      // Try again with only what is between the outermost braces.
    }
  return null;
}
