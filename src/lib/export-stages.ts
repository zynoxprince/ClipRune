/** What a recording says while it runs, and while its tab is hidden. */
export const RECORDING = "Rendering your clip";
export const WAITING_FOR_TAB = "Waiting until this tab is visible again";
/** What an export says while it loads what it needs for that. */
export const FINDING_PEOPLE = "Getting ready to find people";
/** Stages in which the tab has to be visible. */
export const needsTab = (stage: string) =>
  stage === RECORDING || stage === WAITING_FOR_TAB;
