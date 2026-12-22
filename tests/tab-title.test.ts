import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  askForNotices,
  noticeChoice,
  tellOutside,
} from "../src/lib/done-notice";
import { showInTitle, workTitle } from "../src/lib/tab-title";
import { untilVisible } from "../src/lib/visible-tab";

const NAME = "ClipRune — Find your next great clip";
let page: EventTarget & { title: string; visibilityState: string };
const see = (visibilityState: "visible" | "hidden") => {
  page.visibilityState = visibilityState;
  page.dispatchEvent(new Event("visibilitychange"));
};
beforeEach(() => {
  page = Object.assign(new EventTarget(), {
    title: NAME,
    visibilityState: "visible",
  });
  vi.stubGlobal("document", page);
});
afterEach(() => vi.unstubAllGlobals());

describe("the title of the tab", () => {
  it("shows what began last, and in the end its own name", () => {
    const [video, faces] = [{}, {}];
    showInTitle(video, undefined);
    expect(page.title).toBe(NAME);
    showInTitle(video, "3% Exporting");
    showInTitle(faces, "80% Looking for faces");
    showInTitle(video, "4% Exporting");
    expect(page.title).toBe("80% Looking for faces · ClipRune");
    showInTitle(faces, undefined);
    expect(page.title).toBe("4% Exporting · ClipRune");
    showInTitle(video, undefined);
    expect(page.title).toBe(NAME);
    showInTitle(video, undefined);
    expect(page.title).toBe(NAME);
  });
  it("begins with a percentage, if there is one", () => {
    expect(workTitle("Transcribing", "Transcribing… 45% · 2 min left")).toBe(
      "45% Transcribing",
    );
    expect(workTitle("Transcribing", "Preparing audio…")).toBe("Transcribing");
    expect(workTitle("Transcribing")).toBe("Transcribing");
  });
});

describe("waiting for somebody to look", () => {
  it("takes no time in a tab that is visible", async () => {
    await untilVisible(new AbortController().signal);
  });
  it("ends when the tab is visible, or nobody wants it any more", async () => {
    see("hidden");
    const done = vi.fn();
    const waiting = untilVisible(new AbortController().signal).then(done);
    see("hidden");
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    see("visible");
    await waiting;
    expect(done).toHaveBeenCalledOnce();

    see("hidden");
    const controller = new AbortController();
    const cancelled = untilVisible(controller.signal);
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("telling somebody elsewhere that something is finished", () => {
  const shown: { title: string; options: NotificationOptions }[] = [];
  const closed = vi.fn();
  let permission: NotificationPermission;
  let registration: unknown;
  let made: { title: string; onclick?: () => void }[];
  const focus = vi.fn();
  beforeEach(() => {
    shown.length = 0;
    made = [];
    closed.mockReset();
    focus.mockReset();
    permission = "granted";
    registration = {
      active: {},
      showNotification: async (title: string, options: NotificationOptions) => {
        shown.push({ title, options });
      },
      getNotifications: async () => shown.map(() => ({ close: closed })),
    };
    vi.stubGlobal("location", { href: "http://localhost/?project=one" });
    vi.stubGlobal("window", { focus });
    vi.stubGlobal("navigator", {
      serviceWorker: { getRegistration: async () => registration },
    });
    vi.stubGlobal(
      "Notification",
      class {
        static get permission() {
          return permission;
        }
        static requestPermission = async () => (permission = "granted");
        onclick?: () => void;
        close = closed;
        constructor(public title: string) {
          made.push(this);
        }
      },
    );
  });

  it("says nothing to whoever is here", async () => {
    tellOutside("Your video is ready", "My clip");
    await vi.waitFor(() => expect(page.title).toBe(NAME));
    expect(shown).toEqual([]);
  });
  it("stays in the title and the notification until they are back", async () => {
    see("hidden");
    tellOutside("Your video is ready", "My clip");
    expect(page.title).toBe("Your video is ready · ClipRune");
    await vi.waitFor(() => expect(shown).toHaveLength(1));
    expect(shown[0]).toMatchObject({
      title: "Your video is ready",
      options: { body: "My clip", data: "http://localhost/?project=one" },
    });
    see("visible");
    expect(page.title).toBe(NAME);
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
  });
  it("needs no permission for the title", async () => {
    permission = "default";
    see("hidden");
    tellOutside("Your video is ready");
    expect(page.title).toBe("Your video is ready · ClipRune");
    await Promise.resolve();
    expect(shown).toEqual([]);
    see("visible");
  });
  it("works without a service worker, and where notifications fail", async () => {
    registration = undefined;
    see("hidden");
    tellOutside("Your captions are ready");
    await vi.waitFor(() => expect(made).toHaveLength(1));
    made[0].onclick?.();
    expect(focus).toHaveBeenCalledOnce();
    see("visible");
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(2));

    registration = {
      active: {},
      showNotification: async () => {
        throw new TypeError("Not on this phone");
      },
    };
    see("hidden");
    tellOutside("Your captions are ready");
    see("visible");
    await Promise.resolve();
    expect(page.title).toBe(NAME);
  });
  it("knows whether asking makes sense", async () => {
    permission = "default";
    expect(noticeChoice()).toBe("ask");
    expect(await askForNotices()).toBe("on");
    permission = "denied";
    expect(noticeChoice()).toBe("off");
    vi.stubGlobal("Notification", undefined);
    expect(noticeChoice()).toBe("off");
  });
});
