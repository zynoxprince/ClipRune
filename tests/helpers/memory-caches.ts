const ORIGIN = "https://studio.test";
const addressOf = (request: RequestInfo | URL) =>
  new URL(request instanceof Request ? request.url : request, ORIGIN).href;

type Entry = {
  body: Uint8Array<ArrayBuffer>;
  status: number;
  headers: Headers;
};

/** As much of the browser's Cache as the studio uses, for a page at ORIGIN. */
class MemoryCache {
  readonly entries = new Map<string, Entry>();

  async put(request: RequestInfo | URL, response: Response) {
    const body = new Uint8Array(await response.arrayBuffer());
    const { status, headers } = response;
    this.entries.set(addressOf(request), {
      body,
      status,
      headers: new Headers(headers),
    });
  }
  async match(
    request: RequestInfo | URL,
    { ignoreSearch = false }: CacheQueryOptions = {},
  ) {
    const wanted = addressOf(request);
    const plain = (address: string) =>
      ignoreSearch ? address.split("?")[0] : address;
    for (const [url, { body, status, headers }] of this.entries)
      if (plain(url) === plain(wanted))
        // In browsers, what is found brings the address it was kept under.
        return Object.defineProperty(
          new Response(body, { status, headers }),
          "url",
          { value: url },
        );
  }
  async keys() {
    return [...this.entries.keys()].map((url) => new Request(url));
  }
  async delete(request: RequestInfo | URL) {
    return this.entries.delete(addressOf(request));
  }
}

export class MemoryCaches {
  readonly stores = new Map<string, MemoryCache>();

  async open(name: string) {
    let store = this.stores.get(name);
    if (!store) this.stores.set(name, (store = new MemoryCache()));
    return store;
  }
  async has(name: string) {
    return this.stores.has(name);
  }
  async delete(name: string) {
    return this.stores.delete(name);
  }
}
