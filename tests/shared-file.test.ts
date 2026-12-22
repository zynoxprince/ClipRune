import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/share/route";
import { receiveShared, takeShared } from "@/lib/shared-file";
import { MemoryCaches } from "./helpers/memory-caches";

let caches: MemoryCaches;
beforeEach(() => {
  caches = new MemoryCaches();
  vi.stubGlobal("caches", caches);
});
afterEach(() => vi.unstubAllGlobals());

function share(file?: File) {
  const body = new FormData();
  if (file) body.set("file", file);
  const address = "https://studio.test/share";
  return receiveShared(new Request(address, { method: "POST", body }));
}
const video = (name: string, content = "a video") =>
  new File([content], name, { type: "video/mp4" });

describe("a file that another app shares", () => {
  it("waits on the device for the studio, which gets it once", async () => {
    const answer = await share(video("Folge 12 – Gäste & Käse.mp4"));
    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe("/?shared");
    const file = await takeShared();
    expect(file?.name).toBe("Folge 12 – Gäste & Käse.mp4");
    expect(file?.type).toBe("video/mp4");
    expect(await file?.text()).toBe("a video");
    expect(await takeShared()).toBeUndefined();
  });

  it("takes the place of one that nobody has picked up", async () => {
    await share(video("old.mp4", "old"));
    await share(video("new.mp4", "new"));
    expect((await takeShared())?.name).toBe("new.mp4");
    expect(await takeShared()).toBeUndefined();
  });

  it("opens the studio even if nothing could be kept", async () => {
    expect((await share()).headers.get("location")).toBe("/?shared");
    expect(await takeShared()).toBeUndefined();
    vi.spyOn(caches, "open").mockRejectedValueOnce(new Error("Full"));
    expect((await share(video("big.mp4"))).status).toBe(303);
    expect(await takeShared()).toBeUndefined();
  });

  it("is not even read by the server", async () => {
    const answer = POST();
    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe("/?shared");
  });
});
