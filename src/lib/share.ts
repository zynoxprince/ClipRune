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

/** Hands a video to another app. Changing one's mind is not a failure. */
export async function shareVideo(
  file: File,
  { title, text }: { title: string; text: string },
): Promise<"shared" | "cancelled" | "failed"> {
  try {
    await navigator.share({ files: [file], title, text });
    return "shared";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError"
      ? "cancelled"
      : "failed";
  }
}
