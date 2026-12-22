/** Browsers know when they are offline, but not whether the internet works. */
export const isOffline = (): boolean =>
  typeof navigator !== "undefined" && navigator.onLine === false;

/**
 * Explains why nobody answered. Browsers only say "Failed to fetch", or
 * something else in every one of them.
 */
export async function reach(
  answer: Promise<Response>,
  /** Who should have answered. */
  whom: string,
): Promise<Response> {
  try {
    return await answer;
  } catch (error) {
    // Anything else, like being cancelled, has a reason of its own.
    if (!(error instanceof TypeError)) throw error;
    throw new Error(
      isOffline()
        ? `You are offline, and this needs ${whom}. Everything on this device goes on working.`
        : `Could not reach ${whom}. Check your connection and try again.`,
      { cause: error },
    );
  }
}

/** Why a tool cannot start whose files have to come first. */
export const missingTool = (what: string): string =>
  isOffline()
    ? `${what} is not on this device yet. Connect to the internet once to get it.`
    : `${what} could not load. Check your connection and try again.`;
