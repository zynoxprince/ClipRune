export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
/** A name that every system takes, in any language but without signs. */
export function safeName(name: string) {
  return (
    name
      // The vowels of Hindi are marks, and so is what makes a sign an emoji.
      .replace(/[^\p{L}\p{M}\p{N}\s._-]|[\uFE0E\uFE0F\u20E3]/gu, "")
      .trim()
      .slice(0, 100) || "cliprune"
  );
}
/** Opens a file as a player would, and says what it finds there. */
export function inspectMedia(file: Blob): Promise<{
  /** Not finite where a file does not tell. */
  duration: number;
  /** Zero without a picture that this browser can show. */
  width: number;
  height: number;
}> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const timer = setTimeout(
      () => fail("Reading this file timed out. Try an MP4 or WebM file."),
      20000,
    );
    const finish = () => {
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };
    const fail = (message: string) => {
      finish();
      reject(new Error(message));
    };
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const { duration, videoWidth: width, videoHeight: height } = video;
      finish();
      resolve({ duration, width, height });
    };
    video.onerror = () =>
      fail(
        "Your browser cannot read this file. Try H.264 MP4 or WebM for video, and MP3, M4A or WAV for sound.",
      );
    video.src = url;
  });
}
