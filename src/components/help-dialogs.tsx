"use client";
import type { ReactNode } from "react";
import { Keyboard, Search, ShieldCheck } from "lucide-react";
import { POINTER_TIPS, SHORTCUT_GROUPS } from "@/lib/shortcuts";
import { Dialog } from "./dialog";
import { AllKeys, Keys } from "./shortcut-keys";
import styles from "./shortcuts.module.css";

/** What there is to press has its name in bold. */
const STEPS: { title: string; text: ReactNode }[] = [
  {
    title: "Bring your video or podcast",
    text: "Drop a file anywhere, or import one of up to 8 GB. A podcast without video gets its cover art and a moving sound wave. Your files and edits stay in this browser’s storage.",
  },
  {
    title: "Find your story",
    text: (
      <>
        Press <b>Transcribe and find clips</b>, and ClipRune suggests the best
        moments, on your device or with your own AI key. A video of up to three
        minutes only needs <b>Add captions</b>. Those that you have already,
        such as an SRT file, work as well.
      </>
    ),
  },
  {
    title: "Make it yours",
    text: (
      <>
        Pick one of the <b>Templates</b> and fix the words. Drag captions, the
        picture and the edges of a clip to where you want them. Every tool
        begins with what most people need, and its other parts open with a
        click. What you see in the preview is what gets exported.
      </>
    ),
  },
  {
    title: "Take it anywhere",
    text: (
      <>
        Press <b>Export clip</b>. The arrow next to it is for several clips or
        shapes at once, or only the sound. To go on editing on another device,
        download a backup from the <b>Menu</b> and attach the original video
        there.
      </>
    ),
  },
];

export function HelpDialog({
  onSearch,
  onShortcuts,
  onClose,
}: {
  /** Finds everything by its name. Absent without a project to do it in. */
  onSearch?: () => void;
  onShortcuts: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title="How ClipRune works" onClose={onClose}>
      <div className="help-steps">
        {STEPS.map((step, index) => (
          <div key={step.title}>
            <span>{index + 1}</span>
            <section>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </section>
          </div>
        ))}
      </div>
      {onSearch && (
        <>
          <h3>Looking for something?</h3>
          <p className="muted">
            Search for what you want to do, such as “fade” or “watermark”, and
            ClipRune takes you there.
          </p>
        </>
      )}
      <div className="button-row">
        {onSearch && (
          <button className="button secondary" onClick={onSearch}>
            <Search size={16} aria-hidden="true" /> Search commands
          </button>
        )}
        <button className="button secondary" onClick={onShortcuts}>
          <Keyboard size={16} aria-hidden="true" /> See keyboard shortcuts
        </button>
      </div>
      <div className="notice">
        <ShieldCheck size={20} />
        <p>
          Clearing browser data deletes local projects. Keep your original
          videos and download project backups for anything important.
        </p>
      </div>
    </Dialog>
  );
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} wide>
      <div className={styles.groups}>
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} className={styles.group}>
            <h3>{group.title}</h3>
            <dl>
              {group.items.map((item) => (
                <div key={item.id}>
                  <dt>{item.label}</dt>
                  <dd>
                    <AllKeys combos={item.keys} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <section className={styles.group}>
          <h3>Mouse and trackpad</h3>
          <dl>
            {POINTER_TIPS.map((tip) => (
              <div key={tip.label}>
                <dt>{tip.label}</dt>
                <dd>
                  <Keys keys={tip.keys} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Dialog>
  );
}
