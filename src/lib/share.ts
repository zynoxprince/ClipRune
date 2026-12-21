/** Whether this browser hands video files to other apps, as phones do. */
export function canShare(file: File): boolean {
  try {
    return (
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] })
    );
  } catch {
    return false;
  }
}

/** Resolves to what went wrong, if anything did. Changing one's mind is fine. */
export async function shareVideo(
  file: File,
  { title, text }: { title: string; text: string },
): Promise<string | undefined> {
  try {
    await navigator.share({ files: [file], title, text });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    return "Sharing did not work here. The video is in your downloads.";
  }
}
