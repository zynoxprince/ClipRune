"use client";
import { useId } from "react";
import { STYLE_TEMPLATES, type Style } from "@/lib/style-templates";
import type { StyleTools } from "./use-styles";
import styles from "./templates-panel.module.css";

/** What a list of styles offers, with those of one's own first. */
export function StyleOptions({ own }: { own: readonly Style[] }) {
  const templates = STYLE_TEMPLATES.map(({ id, name, description }) => (
    <option key={id} value={id}>
      {name}: {description}
    </option>
  ));
  if (!own.length) return templates;
  return (
    <>
      <optgroup label="Your styles">
        {own.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </optgroup>
      <optgroup label="Templates">{templates}</optgroup>
    </>
  );
}

/** Chooses what projects look like from their first moment on. */
export function StartingStyle({ tools }: { tools: StyleTools }) {
  // The import dialog can lie over the templates, which show this as well.
  const id = useId();
  return (
    <div className={styles.starting}>
      <label htmlFor={id}>New projects start with</label>
      <select
        id={id}
        value={tools.starting}
        onChange={(event) => tools.start(event.target.value)}
      >
        <StyleOptions own={tools.own} />
      </select>
    </div>
  );
}
