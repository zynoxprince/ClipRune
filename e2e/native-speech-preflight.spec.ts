import { test, expect } from "@playwright/test";
import path from "node:path";
import { replaceSource } from "./helpers/stored-source";

type PreflightProbe = {
  requests: string[];
  responses: string[];
  errors: string[];
  decodeCalls: number;
  terminations: number;
};

for (const timing of ["offset", "short"] as const) {
  test(`unsupported native AAC ${timing} presentation fails before fallback or model loading`, async ({
    page,
    context,
  }) => {
    const modelRequests: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await context.route("https://huggingface.co/**", (route) => {
      modelRequests.push(route.request().url());
      return route.abort();
    });
    await page.addInitScript(() => {
      const state = window as typeof window & { preflight: PreflightProbe };
      const probe: PreflightProbe = {
        requests: [],
        responses: [],
        errors: [],
        decodeCalls: 0,
        terminations: 0,
      };
      state.preflight = probe;
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          if (options?.name !== "cliprune-transcription") return;
          this.addEventListener("message", ({ data }) => {
            probe.responses.push(data.type);
            if (data.type === "error") probe.errors.push(data.message);
          });
          const post = this.postMessage.bind(this);
          this.postMessage = (
            message: { type: string },
            transfer?: Transferable[] | StructuredSerializeOptions,
          ) => {
            probe.requests.push(message.type);
            if (Array.isArray(transfer)) post(message, transfer);
            else post(message, transfer);
          };
          const terminate = this.terminate.bind(this);
          this.terminate = () => {
            probe.terminations++;
            terminate();
          };
        }
      };
      const decode = AudioContext.prototype.decodeAudioData;
      AudioContext.prototype.decodeAudioData = function (bytes: ArrayBuffer) {
        probe.decodeCalls++;
        return decode.call(this, bytes);
      };
    });
    const file = `aac-24k-${timing}-presentation.mp4`;
    const source = path.join(process.cwd(), "e2e/fixtures", file);
    await page.goto("/");
    await page
      .getByRole("button", { name: "Import a video", exact: true })
      .click();
    await page
      .getByLabel("Upload video", { exact: true })
      .setInputFiles(source);
    await expect(page.getByLabel("Project name", { exact: true })).toHaveValue(
      file.replace(".mp4", ""),
      { timeout: 30_000 },
    );
    await expect(page.getByText("Saved on this device")).toBeVisible();
    // Such a file is converted by now, but older projects still have them.
    await replaceSource(page, source);
    await page.reload();
    await page
      .getByRole("button", { name: "Add transcript", exact: true })
      .first()
      .click();
    await page.getByRole("button", { name: "Transcribe audio" }).click();
    await page
      .getByRole("button", { name: "Download model & transcribe" })
      .click();
    const kind = timing === "offset" ? "offset" : "edit";
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as typeof window & { preflight: PreflightProbe }).preflight
              .errors,
        ),
      )
      .toEqual([
        `This source has an audio ${kind} that compatibility decoding cannot preserve. Re-encode it with continuous audio timing or use a browser with native AAC decoding.`,
      ]);
    await expect(
      page.getByText(
        `Transcription failed: This source has an audio ${kind} that compatibility decoding cannot preserve. Re-encode it with continuous audio timing or use a browser with native AAC decoding.`,
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Download model & transcribe" }),
    ).toBeEnabled();
    const probe = await page.evaluate(
      () => (window as typeof window & { preflight: PreflightProbe }).preflight,
    );
    expect(probe.requests).toEqual(["transcribe-source"]);
    expect(probe.responses).toEqual(["error"]);
    expect(probe.decodeCalls).toBe(0);
    expect(probe.terminations).toBe(1);
    expect(modelRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    await expect(page.getByLabel("Caption 1", { exact: true })).toHaveCount(0);
  });
}
