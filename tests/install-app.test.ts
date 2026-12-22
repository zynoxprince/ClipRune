import { afterEach, beforeEach, expect, it, vi } from "vitest";

let device: EventTarget;
let asApp: boolean;
let app: typeof import("@/lib/install-app");
beforeEach(async () => {
  asApp = false;
  device = new EventTarget();
  vi.stubGlobal("window", device);
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("matchMedia", () => ({ matches: asApp }));
  vi.resetModules();
  app = await import("@/lib/install-app");
});
afterEach(() => vi.unstubAllGlobals());

function offerFrom(browser: EventTarget) {
  const prompt = vi.fn(async () => {});
  const event = new Event("beforeinstallprompt", { cancelable: true });
  browser.dispatchEvent(Object.assign(event, { prompt }));
  return { event, prompt };
}

it("offers to install the studio once the browser does", async () => {
  const seen: string[] = [];
  const stop = app.subscribeInstallation(() => seen.push(app.installation()));
  expect(app.installation()).toBe("unknown");
  const { event, prompt } = offerFrom(device);
  // The studio's own button takes the place of the browser's.
  expect(event.defaultPrevented).toBe(true);
  expect(app.installation()).toBe("offered");
  await app.installApp();
  expect(prompt).toHaveBeenCalledOnce();
  // An offer can only be used once. Browsers may make another one.
  expect(app.installation()).toBe("unknown");
  await app.installApp();
  expect(prompt).toHaveBeenCalledOnce();
  offerFrom(device);
  device.dispatchEvent(new Event("appinstalled"));
  expect(seen).toEqual(["offered", "unknown", "offered", "installed"]);
  stop();
  offerFrom(device);
  expect(seen).toHaveLength(4);
});

it("knows when it runs as an app", () => {
  asApp = true;
  expect(app.installation()).toBe("installed");
  asApp = false;
  // This is how iPhones say it.
  vi.stubGlobal("navigator", { standalone: true });
  expect(app.installation()).toBe("installed");
});
