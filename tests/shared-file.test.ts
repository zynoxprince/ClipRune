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

function share(...files: File[]) {
  const body = new FormData();
  for (const file of files) body.append("file", file);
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
    const [file, ...others] = await takeShared();
    expect(file.name).toBe("Folge 12 – Gäste & Käse.mp4");
    expect(file.type).toBe("video/mp4");
    expect(await file.text()).toBe("a video");
    expect(others).toEqual([]);
    expect(await takeShared()).toEqual([]);
  });

  it("can come with others, which stay in their order", async () => {
    const names = ["b.mp4", "a.mp4", "c.mp4"];
    await share(...names.map((name) => video(name, `in ${name}`)));
    const files = await takeShared();
    expect(files.map(({ name }) => name)).toEqual(names);
    expect(await files[2].text()).toBe("in c.mp4");
    expect(await takeShared()).toEqual([]);
  });

  it("does not come without those that found no room", async () => {
    const cache = Object.getPrototypeOf(await caches.open("any"));
    const { put } = cache;
    vi.spyOn(cache, "put")
      .mockImplementationOnce(put)
      .mockRejectedValueOnce(new Error("Full"));
    await share(video("small.mp4"), video("big.mp4"));
    expect(await takeShared()).toEqual([]);
  });

  it("takes the place of one that nobody has picked up", async () => {
    await share(video("old.mp4", "old"), video("older.mp4", "older"));
    await share(video("new.mp4", "new"));
    expect((await takeShared()).map(({ name }) => name)).toEqual(["new.mp4"]);
    expect(await takeShared()).toEqual([]);
  });

  it("opens the studio even if nothing could be kept", async () => {
    expect((await share()).headers.get("location")).toBe("/?shared");
    expect(await takeShared()).toEqual([]);
    vi.spyOn(caches, "open").mockRejectedValueOnce(new Error("Full"));
    expect((await share(video("big.mp4"))).status).toBe(303);
    expect(await takeShared()).toEqual([]);
  });

  it("is not even read by the server", async () => {
    const answer = POST();
    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe("/?shared");
  });
});
