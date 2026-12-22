"use client";
import { useSyncExternalStore } from "react";
import {
  installation,
  subscribeInstallation,
  type Installation,
} from "@/lib/install-app";
import { isOffline } from "@/lib/connection";

function subscribeConnection(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/** Whether this device has no connection at all. */
export const useOffline = () =>
  useSyncExternalStore(subscribeConnection, isOffline, () => false);

/** Whether the studio is an app on this device, or could become one. */
export const useInstallation = () =>
  useSyncExternalStore<Installation>(
    subscribeInstallation,
    installation,
    () => "unknown",
  );
