/** What a recording says while it runs, and while its tab is hidden. */
export const RECORDING = "Rendering your clip";
export const WAITING_FOR_TAB = "Waiting until this tab is visible again";
/** Stages in which the tab has to be visible. */
export const needsTab = (stage: string) =>
  stage === RECORDING || stage === WAITING_FOR_TAB;
