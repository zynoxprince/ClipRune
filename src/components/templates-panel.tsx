"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BookmarkPlus, Check, Ellipsis } from "lucide-react";
import { loadLogo } from "@/lib/logo";
import { USUAL_STYLE } from "@/lib/starting-style";
import {
  hasStyle,
  isSavedAs,
  matchingTemplate,
  STYLE_TEMPLATES,
  styleIn,
  type Style,
} from "@/lib/style-templates";
import type { Clip, Project } from "@/lib/types";
import {
  FrameThumb,
  sampleMoment,
  useRestingTime,
  type FrameSource,
} from "./frame-thumb";
import { StartingStyle } from "./starting-style";
import type { StyleTools } from "./use-styles";
import styles from "./inspector.module.css";
import own from "./templates-panel.module.css";

const NAME_LENGTH = 60;

export function TemplatesPanel({
  project,
  clip,
  source,
  tools,
  onApply,
}: {
  /** With the selected clip's own settings already applied. */
  project: Project;
  clip?: Clip;
  source: FrameSource;
  tools: StyleTools;
  onApply: (style: Style) => void;
}) {
  const time = useRestingTime(source);
  const sample = useMemo(
    () => sampleMoment(project, clip, time),
    [project, clip, time],
  );
  /** The style of one's own that can be renamed, changed or deleted. */
  const [openId, setOpenId] = useState<string>();
  const open = tools.own.find(({ id }) => id === openId);
  const mine = tools.own.filter((style) => hasStyle(project, style));
  const template = mine.length ? undefined : matchingTemplate(project);
  const logos = tools.own.map(({ style }) => style.logo ?? "").join("\n");
  useEffect(() => {
    // A logo that cannot be read is reported to whoever uses its style.
    for (const logo of new Set(logos.split("\n")))
      loadLogo(logo).catch(() => {});
  }, [logos]);
  const card = (style: Style, active: boolean, more?: ReactNode) => (
    <StyleCard
      key={style.id}
      style={style}
      active={active}
      sample={sample}
      source={source}
      onApply={onApply}
    >
      {more}
    </StyleCard>
  );
  const hasOwn = tools.own.length > 0;
  const saving = (
    <>
      <button
        className="text-link"
        aria-expanded={tools.naming}
        onClick={() => {
          setOpenId(undefined);
          tools.setNaming(!tools.naming);
        }}
      >
        <BookmarkPlus size={14} aria-hidden="true" /> Save this style
      </button>
      {tools.naming && <NameStyle project={project} tools={tools} />}
    </>
  );
  return (
    <>
      {hasOwn && (
        <div className={own.heading}>
          <h3>Your styles</h3>
          {saving}
        </div>
      )}
      {hasOwn && (
        <div className={styles.templates} role="group" aria-label="Your styles">
          {tools.own.map((style) =>
            card(
              style,
              mine.includes(style),
              <button
                className={own.more}
                aria-label={`Change the style ${style.name}`}
                aria-expanded={openId === style.id}
                onClick={() => {
                  tools.setNaming(false);
                  setOpenId(openId === style.id ? undefined : style.id);
                }}
              >
                <Ellipsis size={15} aria-hidden="true" />
              </button>,
            ),
          )}
        </div>
      )}
      {open && !tools.naming && (
        <ChangeStyle
          key={open.id}
          style={open}
          project={project}
          tools={tools}
        />
      )}
      {hasOwn && <h3 className={styles.section}>For everybody</h3>}
      <div className={styles.templates}>
        {STYLE_TEMPLATES.map((style) => card(style, style === template))}
      </div>
      <p className="hint">
        They change captions, color and motion at once. Your crop and layout
        stay as they are.
      </p>
      <div className={own.last}>
        {!hasOwn && (
          <div>
            {!tools.naming && (
              <p className={own.none}>
                Keep how your clips look now, with your handle and your logo,
                for the next videos.
              </p>
            )}
            {saving}
          </div>
        )}
        <StartingStyle tools={tools} />
      </div>
    </>
  );
}

function StyleCard({
  style,
  active,
  sample,
  source,
  onApply,
  children,
}: {
  style: Style;
  active: boolean;
  /** The moment that the picture shows. */
  sample: ReturnType<typeof sampleMoment>;
  source: FrameSource;
  onApply: (style: Style) => void;
  /** Goes next to its name. */
  children?: ReactNode;
}) {
  const { project } = sample;
  const styled = useMemo(
    () => ({
      ...project,
      ...styleIn(project.aspect, style),
      motion: "none" as const,
    }),
    [project, style],
  );
  const card = (
    <button
      className={styles.template}
      aria-pressed={active}
      title={style.description}
      onClick={() => onApply(style)}
    >
      <span className={styles.templateFrame}>
        <FrameThumb
          project={styled}
          clip={sample.clip}
          time={sample.time}
          source={source}
        />
        {active && (
          <i aria-hidden="true">
            <Check size={13} />
          </i>
        )}
      </span>
      <strong>{style.name}</strong>
    </button>
  );
  return children ? (
    <div className={own.card}>
      {card}
      {children}
    </div>
  ) : (
    card
  );
}

/** Asks what to call the current style. */
function NameStyle({
  project,
  tools,
}: {
  project: Project;
  tools: StyleTools;
}) {
  const [name, setName] = useState("");
  // The first one is most likely meant to be how everything looks.
  const [starts, setStarts] = useState(tools.starting === USUAL_STYLE);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className={own.form}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!name.trim() || busy) return;
        setBusy(true);
        const saved = await tools.save(name.trim(), project, { starts });
        setBusy(false);
        if (saved) tools.setNaming(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        tools.setNaming(false);
      }}
    >
      <label className="field-label" htmlFor="style-name">
        Name of the style
      </label>
      <input
        id="style-name"
        autoFocus
        maxLength={NAME_LENGTH}
        placeholder="e.g. My channel"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <label className="check-row">
        <input
          type="checkbox"
          checked={starts}
          onChange={(event) => setStarts(event.target.checked)}
        />
        <span>
          Start new projects with it
          <small>In this shape too, {project.aspect}</small>
        </span>
      </label>
      <div className="button-row">
        <button
          className="button primary compact"
          disabled={!name.trim() || busy}
        >
          Save style
        </button>
        <button
          type="button"
          className="button secondary compact"
          onClick={() => tools.setNaming(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/** What can be done with a style of one's own, apart from using it. */
function ChangeStyle({
  style,
  project,
  tools,
}: {
  style: Style;
  project: Project;
  tools: StyleTools;
}) {
  const [name, setName] = useState(style.name);
  const wanted = name.trim() || style.name;
  const same = isSavedAs(project, style);
  const rename = () => {
    setName(wanted);
    void tools.rename(style, wanted);
  };
  return (
    <form
      className={own.form}
      onSubmit={(event) => {
        event.preventDefault();
        rename();
      }}
    >
      <label className="field-label" htmlFor="style-name">
        Name of the style
      </label>
      <input
        id="style-name"
        maxLength={NAME_LENGTH}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onBlur={rename}
      />
      <div className={own.actions}>
        <button
          type="button"
          className="button secondary compact"
          disabled={same}
          title={same ? "Your clips look like this already" : undefined}
          onClick={() => void tools.change(style, wanted, project)}
        >
          Update it to the current look
        </button>
        <button
          type="button"
          className="text-link"
          onClick={() => void tools.remove(style)}
        >
          Delete this style
        </button>
      </div>
    </form>
  );
}
