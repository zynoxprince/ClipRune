/** What Safari wants to know about the sound of a page. Others do not ask. */
type AudioSession = { type: "auto" | "playback" | "play-and-record" };

let plays = false;
let microphones = 0;
function tell() {
  const { audioSession } = navigator as { audioSession?: AudioSession };
  if (audioSession)
    audioSession.type = microphones
      ? "play-and-record"
      : plays
        ? "playback"
        : "auto";
}

/** With its ring switch off, an iPhone would mute mixed sound only. */
export function startsToPlay() {
  plays = true;
  tell();
}
/** A page that only plays gets no microphone. Call what it returns to end it. */
export function startsToListen(): () => void {
  microphones++;
  tell();
  let over = false;
  return () => {
    if (over) return;
    over = true;
    microphones--;
    tell();
  };
}
