"use client";
import { useState } from "react";
import { Bell } from "lucide-react";
import { askForNotices, noticeChoice } from "@/lib/done-notice";

/** What people can do while a video is made, and how they hear of its end. */
export function GoesOn({ recording }: { recording: boolean }) {
  const [notices, setNotices] = useState(noticeChoice);
  if (recording)
    return (
      <p className="hint">
        Keep this tab visible. A recording waits while its tab is hidden.
      </p>
    );
  return (
    <p className="hint">
      This goes on while you use other tabs.{" "}
      {notices === "on" && "A notification tells you when it is ready."}
      {notices === "ask" && (
        <button
          className="text-link"
          onClick={async () => setNotices(await askForNotices())}
        >
          <Bell size={12} aria-hidden="true" /> Notify me at the end
        </button>
      )}
    </p>
  );
}
