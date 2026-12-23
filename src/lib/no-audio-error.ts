/** There is nothing to hear, so no other way of reading the file helps. */
export class NoAudioError extends Error {
  constructor(message = "This video has no sound.") {
    super(message);
    this.name = "NoAudioError";
  }
}
