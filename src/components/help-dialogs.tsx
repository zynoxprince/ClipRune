"use client";
import { Keyboard, ShieldCheck } from "lucide-react";
import { POINTER_TIPS, SHORTCUT_GROUPS } from "@/lib/shortcuts";
import { Dialog } from "./dialog";
import { AllKeys, Keys } from "./shortcut-keys";
import styles from "./shortcuts.module.css";

const STEPS = [
  {
    title: "Bring your video or podcast",
    text: "Drop a file anywhere, or import one of up to 8 GB. A podcast without video gets its cover art and a moving sound wave. Your files and edits stay in this browser’s storage.",
  },
  {
    title: "Find your story",
    text: "Import SRT/VTT captions, paste a transcript, or transcribe on your device. Then let ClipRune suggest moments, on your device or with your own AI key.",
  },
  {
    title: "Make it yours",
    text: "Drag a clip’s edges on the timeline, fix the words, and start from a template. Drag captions or the picture itself to place them. What you see in the preview is what gets exported.",
  },
  {
    title: "Take it anywhere",
    text: "Export captioned video or subtitle files. Download a project backup to move edits between devices, then reattach the original video there.",
  },
];

export function HelpDialog({
  onShortcuts,
  onClose,
}: {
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
      <button className="button secondary full" onClick={onShortcuts}>
        <Keyboard size={16} /> See keyboard shortcuts
      </button>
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
