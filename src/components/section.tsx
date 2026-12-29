"use client";
import { useId, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  isSectionOpen,
  isUsuallyOpen,
  openSection,
  subscribeSections,
  type SectionId,
} from "@/lib/open-sections";
import styles from "./section.module.css";

const headingId = (id: SectionId) => `section-${id.replace(".", "-")}`;
const nameId = (id: SectionId) => `${headingId(id)}-name`;
/** Opens a part of a tool and goes there, wherever somebody comes from. */
export function showSection(id: SectionId) {
  openSection(id);
  requestAnimationFrame(() => {
    const heading = document.getElementById(headingId(id));
    heading?.focus();
    // After a click, the space bar should play, and not fold it away again.
    if (!heading?.matches(":focus-visible")) heading?.parentElement?.focus();
  });
}

/**
 * A part of a tool with a name of its own. Folded away, it still says what is
 * chosen in it, so nobody has to open all of them to find something.
 */
export function Section({
  id,
  title,
  state,
  changed = false,
  problem,
  progress,
  children,
}: {
  id: SectionId;
  title: string;
  /** What is chosen in it, in a word or two. */
  state?: string;
  /** It is something else than for a new project. */
  changed?: boolean;
  /** What does not work in it, as long as nobody looks inside. */
  problem?: string;
  /** The same for something that goes on in it right now. */
  progress?: string;
  children: ReactNode;
}) {
  const body = useId();
  const open = useSyncExternalStore(
    subscribeSections,
    () => isSectionOpen(id),
    () => isUsuallyOpen(id),
  );
  const news = open ? undefined : (problem ?? progress);
  return (
    <section className={styles.section} aria-labelledby={nameId(id)}>
      <h3 tabIndex={-1}>
        <button
          id={headingId(id)}
          aria-expanded={open}
          aria-controls={open ? body : undefined}
          onClick={() => openSection(id, !open)}
        >
          <span id={nameId(id)}>{title}</span>
          {(news || state) && (
            <small
              className={
                news && news === problem
                  ? styles.problem
                  : news || changed
                    ? styles.changed
                    : undefined
              }
            >
              {news || state}
            </small>
          )}
          <ChevronDown size={15} aria-hidden="true" />
        </button>
      </h3>
      {open && (
        <div id={body} className={styles.body}>
          {children}
        </div>
      )}
    </section>
  );
}
