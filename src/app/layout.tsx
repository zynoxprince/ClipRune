import type { Metadata } from "next";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";
import "./editor.css";
export const metadata: Metadata = {
  icons: { icon: "/icon.svg" },
  title: "ClipRune — Find your next great clip",
  description:
    "The open-source, local-first video studio. Turn long videos into short stories with AI clip discovery, editable captions, and watermark-free exports.",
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
