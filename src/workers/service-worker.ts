import { answerFile, answerPage, isStudio } from "../lib/offline-answers";
import { FRESH, PAGE, removeStore } from "../lib/offline-store";
import { receiveShared, SHARE_ADDRESS } from "../lib/shared-file";

/** The parts of a service worker that TypeScript's page library leaves out. */
type Lasting = Event & { waitUntil(work: Promise<unknown>): void };
type Fetching = Lasting & {
  request: Request;
  respondWith(answer: Promise<Response>): void;
};
type Pressing = Lasting & { notification: Notification };
type StudioWindow = { url: string; focus(): Promise<unknown> };
const worker = self as unknown as {
  skipWaiting(): Promise<void>;
  clients: {
    claim(): Promise<void>;
    matchAll(options: {
      type: "window";
      includeUncontrolled: boolean;
    }): Promise<StudioWindow[]>;
    openWindow(address: string): Promise<unknown>;
  };
  registration: ServiceWorkerRegistration;
  addEventListener(
    type: "install" | "activate",
    on: (e: Lasting) => void,
  ): void;
  addEventListener(type: "fetch", on: (event: Fetching) => void): void;
  addEventListener(
    type: "notificationclick",
    on: (event: Pressing) => void,
  ): void;
};

/** Folders with files that `scripts/list-offline-files.mjs` lists. */
const FILES =
  /^\/(_next\/static|ffmpeg|face-framing|speech-engine)\/|^\/[^/]+\.(png|svg)$/;

// The page decides which version is used, so a new worker can start at once.
worker.addEventListener("install", (event) =>
  event.waitUntil(worker.skipWaiting()),
);
worker.addEventListener("activate", (event) =>
  event.waitUntil(worker.clients.claim()),
);
worker.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin) return;
  if (request.method === "POST" && pathname === SHARE_ADDRESS)
    event.respondWith(receiveShared(request));
  if (request.method !== "GET") return;
  if (request.mode === "navigate") {
    if (pathname === PAGE) event.respondWith(openPage(event));
  } else if (FILES.test(pathname) && !request.headers.has(FRESH))
    event.respondWith(answerFile(request, (work) => event.waitUntil(work)));
});

// Something is finished, and whoever presses the notification wants to see it.
worker.addEventListener("notificationclick", (event) => {
  const { notification } = event;
  notification.close();
  event.waitUntil(
    worker.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((open) => {
        const right = open.find(({ url }) => url === notification.data);
        const window = right ?? open[0];
        return window ? window.focus() : worker.clients.openWindow(PAGE);
      }),
  );
});

async function openPage(event: Fetching) {
  const page = await answerPage(event.request);
  event.waitUntil(
    isStudio(page.clone()).then(async (here) => {
      if (here) return;
      await worker.registration.unregister();
      await removeStore();
    }),
  );
  return page;
}
