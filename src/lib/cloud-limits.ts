/** Hosted transcription accepts sources up to this long. */
export const MAX_CLOUD_SECONDS = 4 * 60 * 60;
/** Browsers read big files lazily, but keep a sane ceiling. */
export const MAX_CLOUD_BYTES = 8 * 1024 * 1024 * 1024;
