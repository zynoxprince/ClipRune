/** Web Locks of one tab, which can be closed. */
export function fakeLocks() {
  const held = new Set<string>();
  return {
    async request(name: string, work: () => Promise<unknown>) {
      held.add(name);
      await work();
      held.delete(name);
    },
    query: async () => ({ held: [...held].map((name) => ({ name })) }),
    /** Browsers release everything that a tab has reserved. */
    closeTab: () => held.clear(),
  };
}
