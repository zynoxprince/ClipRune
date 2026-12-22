import type { Page } from "@playwright/test";

/** Lets a test measure what comes out of the speakers. */
export async function tapSpeakers(page: Page) {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect as (
      this: AudioNode,
      ...to: unknown[]
    ) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, ...to: unknown[]) {
      if (to[0] instanceof AudioDestinationNode) {
        const ear = this.context.createAnalyser();
        ear.fftSize = 4096;
        ear.smoothingTimeConstant = 0;
        connect.call(this, ear);
        Object.assign(window, { __ear: ear });
      }
      return connect.apply(this, to);
    } as typeof AudioNode.prototype.connect;
  });
  /** How loud a pitch is right now, in decibels; very low without a mix. */
  return (frequency: number) =>
    page.evaluate((frequency) => {
      const { __ear: ear } = window as unknown as { __ear?: AnalyserNode };
      if (!ear) return -200;
      const levels = new Float32Array(ear.frequencyBinCount);
      ear.getFloatFrequencyData(levels);
      const bin = Math.round(
        (frequency / ear.context.sampleRate) * ear.fftSize,
      );
      return Math.max(-200, ...levels.slice(bin - 1, bin + 2));
    }, frequency);
}
