/** There is nothing to hear, so no other way of reading the file helps. */
export class NoAudioError extends Error {
  constructor() {
    super("This video has no sound.");
    this.name = "NoAudioError";
  }
}
