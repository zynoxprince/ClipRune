"use client";
import { PreparingFile } from "./preparing";
import type { Listening } from "./use-listening";
import type { Preparing } from "./use-preparing";

/** What everybody needs who waits for the sound of a source. */
export type Hearing = Listening & {
  /** Makes a copy of the source whose sound this browser can read. */
  onConvert: () => void;
  /** How far that is, and the way out of it. */
  converting?: Preparing;
};

/**
 * Whether somebody wants to know what went wrong: they have waited for it, or
 * there is a sound that they can get back. Many videos have none.
 */
export const isWorthTelling = ({
  failure,
  canWait,
}: Pick<Listening, "failure" | "canWait">) =>
  !!failure && (!canWait || failure.isUnreadable);

/** Why nobody knows how the source sounds, and what helps against that. */
export function NotHeard({ listening }: { listening: Hearing }) {
  const { busy, failure, converting } = listening;
  if (converting) return <PreparingFile {...converting} />;
  if (busy || !failure) return null;
  return (
    <p className="error-text">
      <WhyNotHeard listening={listening} />
    </p>
  );
}
/** The same in words, for wherever there is less room. */
export function WhyNotHeard({
  listening: { failure, start, onConvert },
}: {
  listening: Hearing;
}) {
  return (
    <>
      {failure?.message}{" "}
      {failure?.isUnreadable ? (
        <button className="text-link" onClick={onConvert}>
          Convert it on this device
        </button>
      ) : (
        !failure?.isSilent && (
          <button className="text-link" onClick={() => void start()}>
            Try again
          </button>
        )
      )}
    </>
  );
}
