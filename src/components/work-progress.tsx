import type { ReactNode } from "react";

/** How far something is that takes a while, with a few words about it. */
export const WorkProgress = ({
  share,
  children,
}: {
  /** From 0 to 1. */
  share: number;
  children: ReactNode;
}) => (
  <div className="export-progress" role="status">
    <div className="progress-track">
      <div style={{ width: `${share * 100}%` }} />
    </div>
    <div>{children}</div>
  </div>
);
