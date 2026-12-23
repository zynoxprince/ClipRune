/** Moves the focus to something that is only seen after what happens now. */
export const goOnAt = (id: string) =>
  requestAnimationFrame(() => document.getElementById(id)?.focus());
