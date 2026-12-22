import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page } from "@playwright/test";

/**
 * A server for one test, at an address that nothing else has used. It passes
 * everything on to the one that is tested, but it can also change or go away.
 */
export async function startStudio() {
  const asked: string[] = [];
  const pages = new Map<string, string>();
  let edit = (_path: string, content: string) => content;
  let running = true;
  const server = createServer((from, to) => {
    const path = from.url ?? "/";
    if (!running) return void from.socket.destroy();
    asked.push(`${from.method} ${path}`);
    if (pages.has(path)) {
      to.setHeader("Content-Type", "text/html");
      return void to.end(pages.get(path));
    }
    const { method } = from;
    // Every answer has to be complete and readable, so that it can be changed.
    const headers = { ...from.headers };
    delete headers["accept-encoding"];
    delete headers["if-none-match"];
    from.pipe(
      request(
        { host: "localhost", port: 3000, path, method, headers },
        async (answer) => {
          delete answer.headers["content-length"];
          to.writeHead(answer.statusCode ?? 502, answer.headers);
          if (path !== "/" && path !== "/offline-files.json")
            return void answer.pipe(to);
          to.end(edit(path, Buffer.concat(await answer.toArray()).toString()));
        },
      ),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    address: `http://localhost:${port}/`,
    /** Everything it was asked for. */
    asked,
    /** Another page at one of its addresses. */
    show: (path: string, page: string) => pages.set(path, page),
    /** The same studio as if it had been built once more. */
    update(version: string) {
      edit = (path, content) =>
        path === "/"
          ? content.replace(
              "<head>",
              `<head><meta name="build" content="${version}"/>`,
            )
          : JSON.stringify({ ...JSON.parse(content), version });
    },
    disappear() {
      running = false;
      server.closeAllConnections();
    },
    close: () => server.close(),
  };
}

/** The version of the studio that is on the device, once all of it is. */
export const keptVersion = (page: Page) =>
  page.evaluate(async () => {
    if (!navigator.serviceWorker.controller) return;
    const store = await caches.open("cliprune-offline");
    const list = await store.match("/offline-files.json");
    return list && ((await list.json()).version as string);
  });
export const waitUntilKept = (page: Page) =>
  expect.poll(() => keptVersion(page), { timeout: 30_000 }).toBeTruthy();
