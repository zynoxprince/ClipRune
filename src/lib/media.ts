export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export function safeName(name: string) {
  return (
    name
      .replace(/[^\p{L}\p{N}\s._-]/gu, "")
      .trim()
      .slice(0, 100) || "openclip"
  );
}
export async function inspectVideo(
  file: Blob,
): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const timer = setTimeout(
      () =>
        finish(
          new Error("Reading this video timed out. Try an MP4 or WebM file."),
        ),
      20000,
    );
    const finish = (error?: Error) => {
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      if (error) reject(error);
    };
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      if (
        !Number.isFinite(video.duration) ||
        video.duration <= 0 ||
        !video.videoWidth
      ) {
        finish(
          new Error("This video has no readable duration or video track."),
        );
        return;
      }
      const data = {
        duration: video.duration,
        width: video.videoWidth,
        height: video.videoHeight,
      };
      finish();
      resolve(data);
    };
    video.onerror = () =>
      finish(
        new Error(
          "Your browser cannot read this video. Try H.264 MP4 or WebM.",
        ),
      );
    video.src = url;
  });
}
export async function audioSamples(file: Blob): Promise<Float32Array> {
  const context = new AudioContext({ sampleRate: 16000 });
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    const offline = new OfflineAudioContext(
      1,
      Math.ceil(decoded.duration * 16000),
      16000,
    );
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    return (await offline.startRendering()).getChannelData(0);
  } finally {
    await context.close();
  }
}
