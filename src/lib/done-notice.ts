import { showInTitle } from "./tab-title";
import { tabIsHidden } from "./visible-tab";

/** One notification at a time: the latest says what there is to know. */
const TAG = "cliprune-done";

/** Whether notifications are on, could be asked for, or are out of reach. */
export type NoticeChoice = "on" | "ask" | "off";
export function noticeChoice(): NoticeChoice {
  // Phones only have them for apps that were installed.
  if (typeof Notification === "undefined") return "off";
  const { permission } = Notification;
  return permission === "granted"
    ? "on"
    : permission === "denied"
      ? "off"
      : "ask";
}
/** Browsers only ask while somebody presses a button. */
export async function askForNotices(): Promise<NoticeChoice> {
  await Notification.requestPermission().catch(() => {});
  return noticeChoice();
}

const kept = async () =>
  await navigator.serviceWorker?.getRegistration().catch(() => undefined);

async function notify(title: string, body: string) {
  if (noticeChoice() !== "on") return;
  const options = {
    body,
    tag: TAG,
    icon: "/icon-192.png",
    // Several projects can be open in tabs of their own.
    data: location.href,
  };
  const registration = await kept();
  // Some phones know only the first way, and studios in development the other.
  if (registration?.active) await registration.showNotification(title, options);
  else {
    const notice = new Notification(title, options);
    notice.onclick = () => {
      window.focus();
      notice.close();
    };
    return () => notice.close();
  }
}

/**
 * Tells somebody who is in another tab or app that something is finished, in
 * the title until they are back, and with a notification if they want those.
 * Whoever is here sees it anyway.
 */
export function tellOutside(title: string, body = "") {
  if (!tabIsHidden()) return;
  const notice = {};
  showInTitle(notice, title);
  const shown = notify(title, body).catch(() => undefined);
  const back = async () => {
    if (tabIsHidden()) return;
    document.removeEventListener("visibilitychange", back);
    showInTitle(notice, undefined);
    (await shown)?.();
    const old = await (await kept())?.getNotifications?.({ tag: TAG });
    for (const notification of old ?? []) notification.close();
  };
  document.addEventListener("visibilitychange", back);
}
