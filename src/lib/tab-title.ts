/** Puts a percentage from a longer message first, where narrow tabs show it. */
export function workTitle(work: string, message = "") {
  const share = /\d+%/.exec(message)?.[0];
  return share ? `${share} ${work}` : work;
}

/** What is going on, in the order in which it began. */
const running = new Map<object, string>();
let own: string | undefined;

/**
 * Long work says in the title of the tab how far it is, where people see it
 * from another one. With several at once, the latest to begin is shown.
 */
export function showInTitle(work: object, text: string | undefined) {
  if (text) running.set(work, text);
  else if (!running.delete(work)) return;
  own ??= document.title;
  const latest = [...running.values()].at(-1);
  document.title = latest ? `${latest} · ClipRune` : own;
  if (!latest) own = undefined;
}
