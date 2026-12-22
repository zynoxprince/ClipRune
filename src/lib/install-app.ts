/** Chrome, Edge and some others offer to install a page with this event. */
type InstallOffer = Event & { prompt(): Promise<unknown> };
/** Many browsers can install the studio, but only some of them say so. */
export type Installation = "installed" | "offered" | "unknown";

let offer: InstallOffer | undefined;
let installed = false;
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    // The studio has a button of its own for this.
    event.preventDefault();
    offer = event as InstallOffer;
    tell();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    offer = undefined;
    tell();
  });
}

export function installation(): Installation {
  const asApp =
    matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone;
  if (installed || asApp) return "installed";
  return offer ? "offered" : "unknown";
}
export function subscribeInstallation(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
/** Asks whether to install the studio. Every offer can be used once. */
export async function installApp(): Promise<void> {
  const current = offer;
  if (!current) return;
  offer = undefined;
  tell();
  await current.prompt();
}
