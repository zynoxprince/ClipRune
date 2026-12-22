import type { Metadata, Viewport } from "next";
import { APP_NAME } from "@/lib/offline-store";
import { THEME_COLORS, THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";
import "./editor.css";
export const metadata: Metadata = {
  applicationName: APP_NAME,
  icons: { icon: "/icon.svg", apple: "/icon-apple.png" },
  title: "ClipRune — Find your next great clip",
  description:
    "The open-source, local-first video studio. Turn long videos into short stories with AI clip discovery, editable captions, and watermark-free exports.",
};
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
