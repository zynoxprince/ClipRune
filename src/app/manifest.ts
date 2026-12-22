import type { MetadataRoute } from "next";
import { APP_NAME } from "@/lib/offline-store";
import { SHARE_ADDRESS } from "@/lib/shared-file";
import { THEME_COLORS } from "@/lib/theme";
import { MEDIA_TYPES } from "@/lib/url-import";

/** Makes the studio an app that devices can install. */
export default function manifest(): MetadataRoute.Manifest {
  const extensions: Record<string, string[]> = {};
  for (const [extension, type] of Object.entries(MEDIA_TYPES))
    (extensions[type] ??= []).push(`.${extension}`);
  return {
    id: "/",
    name: APP_NAME,
    short_name: APP_NAME,
    description:
      "Turn long videos and podcasts into short clips, on your own device.",
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: THEME_COLORS.light,
    theme_color: THEME_COLORS.light,
    categories: ["photo", "video", "productivity"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icon-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    shortcuts: [
      { name: "New project", url: "/?new" },
      { name: "Record something new", url: "/?record" },
    ],
    // One window has everything. A second one could only get in its way.
    launch_handler: { client_mode: ["focus-existing", "auto"] },
    file_handlers: [{ action: "/", accept: extensions }],
    share_target: {
      action: SHARE_ADDRESS,
      method: "POST",
      enctype: "multipart/form-data",
      params: { files: [{ name: "file", accept: ["video/*", "audio/*"] }] },
    },
  };
}
