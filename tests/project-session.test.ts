import { describe, expect, it, vi } from "vitest";
import {
  assertProjectRevision,
  getProjectSession,
  nextProjectRevision,
  ProjectConflictError,
  ProjectSession,
  ProjectSessionSupersededError,
} from "../src/lib/project-session";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("project session revision control", () => {
  it("checks legacy version zero, mismatches, and safe revision increments", () => {
    expect(() => assertProjectRevision("project", 0)).not.toThrow();
    expect(() => assertProjectRevision("project", 7, 7)).not.toThrow();
    expect(() => assertProjectRevision("project", 7, 8)).toThrow(
      ProjectConflictError,
    );
    expect(nextProjectRevision(7)).toBe(8);
    for (const invalid of [-1, 1.5, NaN, Infinity]) {
      expect(() => new ProjectSession("project", invalid)).toThrow();
      expect(() => assertProjectRevision("project", 0, invalid)).toThrow();
      expect(() => nextProjectRevision(invalid)).toThrow();
    }
    expect(() => nextProjectRevision(Number.MAX_SAFE_INTEGER)).toThrow(
      "exhausted",
    );
  });

  it("serializes overlapping writes in one tab using committed revisions", async () => {
    const session = new ProjectSession("project", 4);
    const gate = deferred();
    const started = deferred();
    const revisions: number[] = [];
    const first = session.write(async (expected) => {
      revisions.push(expected);
      started.resolve();
      await gate.promise;
      return { value: "autosave", revision: expected + 1 };
    });
    const second = session.write(async (expected) => {
      revisions.push(expected);
      return { value: "paid result", revision: expected + 1 };
    });
    await started.promise;
    expect(revisions).toEqual([4]);
    expect(session.revision).toBe(4);
    gate.resolve();
    await expect(first).resolves.toBe("autosave");
    await expect(second).resolves.toBe("paid result");
    expect(revisions).toEqual([4, 5]);
    expect(session.revision).toBe(6);
  });

  it("prevents an older tab from overwriting another tab's paid result", async () => {
    const firstTab = new ProjectSession("project");
    const secondTab = new ProjectSession("project");
    let stored = { revision: 0, text: "Original" };
    const commit = (expected: number, text: string) => {
      // The real adapter performs these steps in one readwrite IDB transaction.
      assertProjectRevision("project", expected, stored.revision);
      stored = { revision: nextProjectRevision(expected), text };
      return { value: text, revision: stored.revision };
    };
    const gate = deferred();
    const staleWrite = firstTab.write(async (expected) => {
      await gate.promise;
      return commit(expected, "Stale first-tab edit");
    });
    const staleResult =
      expect(staleWrite).rejects.toBeInstanceOf(ProjectConflictError);
    await secondTab.write(async (expected) =>
      commit(expected, "Paid AI result"),
    );
    gate.resolve();
    await staleResult;
    expect(stored).toEqual({ revision: 1, text: "Paid AI result" });
    expect(firstTab.blockedError).toMatchObject({
      projectId: "project",
      expectedRevision: 0,
      actualRevision: 1,
    });
    expect(() => firstTab.assertWritable()).toThrow(
      "Download a project backup",
    );
    const retry = vi.fn(async (expected: number) => commit(expected, "Retry"));
    await expect(firstTab.write(retry)).rejects.toBeInstanceOf(
      ProjectConflictError,
    );
    expect(retry).not.toHaveBeenCalled();
    expect(stored.text).toBe("Paid AI result");
  });

  it("does not poison the queue on quota failures and does not advance its revision", async () => {
    const session = new ProjectSession("project", 2);
    const quota = new DOMException("No space", "QuotaExceededError");
    await expect(
      session.write(async () => {
        throw quota;
      }),
    ).rejects.toBe(quota);
    expect(session.revision).toBe(2);
    expect(session.blockedError).toBeNull();
    const retry = vi.fn(async (expected: number) => ({
      value: "saved after freeing space",
      revision: expected + 1,
    }));
    await expect(session.write(retry)).resolves.toBe(
      "saved after freeing space",
    );
    expect(retry).toHaveBeenCalledWith(2);
    expect(session.revision).toBe(3);
  });

  it("recovers from a latched conflict only after explicitly adopting loaded state", async () => {
    const session = new ProjectSession("project", 2);
    await expect(
      session.write(async (expected) => {
        assertProjectRevision("project", expected, 5);
        return { value: undefined, revision: expected + 1 };
      }),
    ).rejects.toBeInstanceOf(ProjectConflictError);
    await session.waitForIdle();
    await session.adoptRevision(5);
    expect(session.blockedError).toBeNull();
    expect(() => session.assertWritable()).not.toThrow();
    await expect(
      session.write(async (expected) => ({
        value: "edit based on explicitly loaded version",
        revision: expected + 1,
      })),
    ).resolves.toBe("edit based on explicitly loaded version");
    expect(session.revision).toBe(6);
  });

  it("does not authorize old snapshots queued while a reload is being adopted", async () => {
    const session = new ProjectSession("project", 1);
    const gate = deferred();
    const first = session.write(async (expected) => {
      await gate.promise;
      return { value: "old editor save", revision: expected + 1 };
    });
    const adoption = session.adoptRevision(2);
    const staleWriter = vi.fn(async (expected: number) => ({
      value: "stale snapshot submitted during reload",
      revision: expected + 1,
    }));
    const stale = session.write(staleWriter);
    const rejected = expect(stale).rejects.toBeInstanceOf(
      ProjectSessionSupersededError,
    );
    gate.resolve();
    await first;
    await adoption;
    await rejected;
    expect(staleWriter).not.toHaveBeenCalled();
    expect(session.revision).toBe(2);
    await expect(
      session.write(async (expected) => ({
        value: "fresh editor snapshot",
        revision: expected + 1,
      })),
    ).resolves.toBe("fresh editor snapshot");
  });

  it("blocks unsafe retries when an adapter reports an unexpected committed revision", async () => {
    const session = new ProjectSession("project", 5);
    await expect(
      session.write(async () => ({ value: "bad adapter", revision: 5 })),
    ).rejects.toThrow("unexpected project revision");
    expect(() => session.assertWritable()).toThrow(
      "unexpected project revision",
    );
    expect(session.revision).toBe(5);
    await session.adoptRevision(6);
    expect(() => session.assertWritable()).not.toThrow();
  });

  it("returns stable independent sessions without implicitly resetting revisions", async () => {
    const first = getProjectSession("session-registry-first");
    const other = getProjectSession("session-registry-other");
    expect(first.revision).toBe(0);
    await first.adoptRevision(12);
    expect(getProjectSession("session-registry-first")).toBe(first);
    expect(getProjectSession("session-registry-first").revision).toBe(12);
    expect(other).not.toBe(first);
    expect(other.revision).toBe(0);
  });
});
