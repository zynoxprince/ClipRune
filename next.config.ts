import type { NextConfig } from "next";
import { listOfflineFiles } from "./scripts/list-offline-files.mjs";
const config: NextConfig = {
  poweredByHeader: false,
  compiler: { runAfterProductionCompile: listOfflineFiles },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          // Shared memory lets the speech model use several processor cores.
          // Workers need these headers on their own scripts as well.
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        ],
      },
    ];
  },
};
export default config;
