import { afterEach, describe, expect, it, vi } from "vitest";
import { isOffline, missingTool, reach } from "@/lib/connection";

afterEach(() => vi.unstubAllGlobals());
const offline = () => vi.stubGlobal("navigator", { onLine: false });
const nobody = () => Promise.reject(new TypeError("Failed to fetch"));

describe("reaching somebody", () => {
  it("passes every answer on", async () => {
    const answer = new Response("No", { status: 500 });
    expect(await reach(Promise.resolve(answer), "OpenRouter")).toBe(answer);
  });

  it("says who did not answer, and why", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    expect(isOffline()).toBe(false);
    await expect(reach(nobody(), "OpenRouter")).rejects.toThrow(
      "Could not reach OpenRouter. Check your connection and try again.",
    );
    offline();
    expect(isOffline()).toBe(true);
    await expect(reach(nobody(), "OpenRouter")).rejects.toThrow(
      "You are offline, and this needs OpenRouter.",
    );
  });

  it("does not hide that something was cancelled", async () => {
    offline();
    const stop = new DOMException("Stopped", "AbortError");
    await expect(reach(Promise.reject(stop), "OpenRouter")).rejects.toBe(stop);
  });
});

it("says how to get a tool that is not here", () => {
  vi.stubGlobal("navigator", { onLine: true });
  expect(missingTool("The converter")).toBe(
    "The converter could not load. Check your connection and try again.",
  );
  offline();
  expect(missingTool("The converter")).toBe(
    "The converter is not on this device yet. Connect to the internet once to get it.",
  );
});
