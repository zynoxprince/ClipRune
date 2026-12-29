"use client";
import {
  CircleHelp,
  Code,
  HardDrive,
  Keyboard,
  Menu as MenuIcon,
  MonitorDown,
  Moon,
  Search,
  Settings2,
  Sun,
  WifiOff,
} from "lucide-react";
import { installApp } from "@/lib/install-app";
import { Menu, type MenuGroup } from "./menu";
import type { StudioDialog } from "./studio-commands";
import { useInstallation } from "./use-device";
import { PHONE, useMedia } from "./use-media";
import { useTheme } from "./use-theme";

const SOURCE = "https://github.com/zynoxprince/ClipRune";

/** Everything that is needed now and then, at the same place everywhere. */
export function AppMenu({
  before = [],
  onOpen,
}: {
  /** What belongs to a project, if one is open. */
  before?: readonly MenuGroup[];
  onOpen: (dialog: StudioDialog | "palette" | "shortcuts") => void;
}) {
  const { other, switchTheme } = useTheme();
  // The search has a field of its own where there is room for it.
  const phone = useMedia(PHONE);
  const installable = useInstallation() === "offered";
  return (
    <Menu
      label="Menu"
      groups={[
        {
          items: [
            phone && {
              label: "Search commands",
              Icon: Search,
              run: () => onOpen("palette"),
            },
          ],
        },
        ...before,
        {
          items: [
            {
              label: "AI settings",
              Icon: Settings2,
              run: () => onOpen("settings"),
            },
            {
              label: "Device storage",
              Icon: HardDrive,
              run: () => onOpen("storage"),
            },
            installable && {
              label: "Install app",
              Icon: MonitorDown,
              run: () => void installApp(),
            },
            {
              label: installable ? "Use it offline" : "Install or use offline",
              Icon: installable ? WifiOff : MonitorDown,
              run: () => onOpen("offline"),
            },
            {
              label: other === "dark" ? "Dark theme" : "Light theme",
              Icon: other === "dark" ? Moon : Sun,
              run: switchTheme,
            },
          ],
        },
        {
          items: [
            !phone && {
              label: "Keyboard shortcuts",
              Icon: Keyboard,
              shortcut: "shortcuts",
              run: () => onOpen("shortcuts"),
            },
            {
              label: "How ClipRune works",
              Icon: CircleHelp,
              run: () => onOpen("help"),
            },
            {
              label: "Source code on GitHub",
              Icon: Code,
              run: () => void window.open(SOURCE, "_blank", "noreferrer"),
            },
          ],
        },
      ]}
    >
      <MenuIcon size={18} aria-hidden="true" />
    </Menu>
  );
}
