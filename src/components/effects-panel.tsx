"use client";
import { useMemo, useRef, useState } from "react";
import { ImagePlus, LoaderCircle, RotateCcw, Trash2 } from "lucide-react";
import { LOGO_DEFAULTS } from "@/lib/logo";
import { LOOKS } from "@/lib/looks";
import { HEADLINE_DEFAULTS } from "@/lib/overlay-render";
import { momentsOf } from "@/lib/cuts";
import { PICTURE_TYPES, readLogo } from "@/lib/picture-file";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { TRANSITIONS } from "@/lib/transitions";
import type {
  Clip,
  Corner,
  HeadlineStyle,
  Motion,
  Project,
  Transition,
  VisualSettings,
} from "@/lib/types";
import { FrameThumb, useRestingTime, type FrameSource } from "./frame-thumb";
import { Choice, Slider } from "./controls";
import styles from "./inspector.module.css";

const CORNERS: { value: Corner; label: string }[] = [
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];
const TITLE_SECONDS = [
  { value: 2, label: "First 2 seconds" },
  { value: 4, label: "First 4 seconds" },
  { value: 7, label: "First 7 seconds" },
  { value: 0, label: "Whole clip" },
];

export function EffectsPanel({
  project,
  clip,
  source,
  update,
  updateClip,
}: {
  project: Project;
  clip?: Clip;
  source: FrameSource;
  update: (changes: Partial<VisualSettings>) => void;
  updateClip: (changes: Partial<Clip>) => void;
}) {
  const time = useRestingTime(source);
  const looks = useMemo(() => {
    const plain: Project = {
      ...project,
      captionStyle: "none",
      motion: "none",
      progressBar: "none",
      handle: undefined,
      logo: undefined,
    };
    return LOOKS.map((look) => ({
      look,
      project: { ...plain, look: look.id },
    }));
  }, [project]);
  const adjusted =
    (project.brightness ?? 100) !== 100 ||
    (project.contrast ?? 100) !== 100 ||
    (project.saturation ?? 100) !== 100 ||
    !!project.vignette;
  const suggestions = [
    { label: "Use hook", text: clip?.hook },
    { label: "Use clip title", text: clip?.title },
  ].filter(
    (entry): entry is { label: string; text: string } =>
      !!entry.text && entry.text !== clip?.headline,
  );
  return (
    <>
      <div className="control-heading">
        <h3>Set the mood.</h3>
        <p>Color, movement and finishing touches.</p>
      </div>
      <h4 className={styles.section}>Color look</h4>
      <div className={styles.looks}>
        {looks.map(({ look, project: styled }) => (
          <button
            key={look.id}
            className={styles.look}
            aria-pressed={(project.look ?? "none") === look.id}
            onClick={() => update({ look: look.id })}
          >
            <FrameThumb
              project={styled}
              time={time}
              source={source}
              height={120}
            />
            {look.name}
          </button>
        ))}
      </div>
      <Slider
        label="Brightness"
        value={project.brightness ?? 100}
        min={50}
        max={150}
        onChange={(brightness) => update({ brightness })}
      />
      <Slider
        label="Contrast"
        value={project.contrast ?? 100}
        min={50}
        max={150}
        onChange={(contrast) => update({ contrast })}
      />
      <Slider
        label="Saturation"
        value={project.saturation ?? 100}
        min={0}
        max={200}
        onChange={(saturation) => update({ saturation })}
      />
      <Slider
        label="Dark edges"
        value={project.vignette ?? 0}
        min={0}
        max={100}
        onChange={(vignette) => update({ vignette })}
      />
      {adjusted && (
        <button
          className="text-link"
          onClick={() =>
            update({
              brightness: 100,
              contrast: 100,
              saturation: 100,
              vignette: 0,
            })
          }
        >
          <RotateCcw size={12} /> Reset adjustments
        </button>
      )}

      <h4 className={styles.section}>Movement</h4>
      <Choice<Motion>
        label="Movement"
        value={project.motion ?? "none"}
        options={[
          { value: "none", label: "None" },
          { value: "push", label: "Slow push" },
          { value: "punch", label: "Punch-in" },
        ]}
        onChange={(motion) => update({ motion })}
      />
      <p className="hint">
        {project.motion === "push"
          ? "Drifts gently closer from the first second to the last."
          : project.motion === "punch"
            ? "Zooms in and out at each new sentence and cut, like a second camera."
            : "Keep the picture still, or add energy without a second camera."}
        {project.frameMode === "fit" &&
          " Movement needs Fill frame or Split screen in Layout."}
      </p>

      {clip && momentsOf(clip).length > 1 && (
        <>
          <h4 className={styles.section}>Between moments</h4>
          <Choice<Transition>
            label="Between moments"
            value={project.transition ?? "none"}
            options={TRANSITIONS}
            onChange={(transition) => update({ transition })}
          />
          <p className="hint">
            {
              TRANSITIONS.find(
                ({ value }) => value === (project.transition ?? "none"),
              )!.hint
            }{" "}
            Play the clip to see it.
          </p>
        </>
      )}

      <h4 className={styles.section}>On-screen title</h4>
      {clip ? (
        <>
          <label className="sr-only" htmlFor="clip-headline">
            On-screen title
          </label>
          <textarea
            id="clip-headline"
            dir="auto"
            rows={2}
            maxLength={PROJECT_LIMITS.headlineCharacters}
            placeholder="A line that stops the scroll"
            value={clip.headline ?? ""}
            onChange={(event) =>
              updateClip({ headline: event.target.value || undefined })
            }
          />
          {suggestions.length > 0 && (
            <div className={styles.links}>
              {suggestions.map((entry) => (
                <button
                  key={entry.label}
                  className="text-link"
                  onClick={() =>
                    updateClip({
                      headline: entry.text.slice(
                        0,
                        PROJECT_LIMITS.headlineCharacters,
                      ),
                    })
                  }
                >
                  {entry.label}
                </button>
              ))}
            </div>
          )}
          {clip.headline && (
            <>
              <Choice<HeadlineStyle>
                label="Title style"
                value={project.headlineStyle ?? HEADLINE_DEFAULTS.style}
                options={[
                  { value: "banner", label: "White" },
                  { value: "accent", label: "Accent" },
                  { value: "outline", label: "Outline" },
                ]}
                onChange={(headlineStyle) => update({ headlineStyle })}
              />
              <label className="field-label" htmlFor="headline-seconds">
                Show the title for
              </label>
              <select
                id="headline-seconds"
                value={project.headlineSeconds ?? HEADLINE_DEFAULTS.seconds}
                onChange={(event) =>
                  update({ headlineSeconds: Number(event.target.value) })
                }
              >
                {TITLE_SECONDS.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>
              <Slider
                label="Title size"
                value={project.headlineSize ?? HEADLINE_DEFAULTS.size}
                min={3}
                max={12}
                step={0.5}
                onChange={(headlineSize) => update({ headlineSize })}
              />
              <Slider
                label="Title height"
                value={project.headlinePosition ?? HEADLINE_DEFAULTS.position}
                min={5}
                max={90}
                onChange={(headlinePosition) => update({ headlinePosition })}
              />
            </>
          )}
        </>
      ) : (
        <p className="hint">Select a clip to give it a title.</p>
      )}

      <h4 className={styles.section}>Progress bar</h4>
      <Choice<NonNullable<VisualSettings["progressBar"]>>
        label="Progress bar"
        value={project.progressBar ?? "none"}
        options={[
          { value: "none", label: "Off" },
          { value: "top", label: "Top" },
          { value: "bottom", label: "Bottom" },
        ]}
        onChange={(progressBar) => update({ progressBar })}
      />

      <label className="field-label" htmlFor="handle">
        Your name or @handle
      </label>
      <input
        id="handle"
        maxLength={PROJECT_LIMITS.handleCharacters}
        autoComplete="off"
        spellCheck={false}
        placeholder="@yourchannel"
        value={project.handle ?? ""}
        onChange={(event) => update({ handle: event.target.value })}
      />
      {project.handle && (
        <>
          <label className="field-label" htmlFor="handle-corner">
            Handle position
          </label>
          <select
            id="handle-corner"
            value={project.handlePosition ?? "top-left"}
            onChange={(event) =>
              update({ handlePosition: event.target.value as Corner })
            }
          >
            {CORNERS.map((corner) => (
              <option key={corner.value} value={corner.value}>
                {corner.label}
              </option>
            ))}
          </select>
        </>
      )}
      <LogoControls project={project} update={update} />
    </>
  );
}

function LogoControls({
  project,
  update,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  async function choose(file: File) {
    setReading(true);
    setError("");
    try {
      update({ logo: await readLogo(file) });
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "This logo could not be read.",
      );
    } finally {
      setReading(false);
    }
  }
  return (
    <>
      <h4 className={styles.section}>Your logo</h4>
      <div className={styles.logo}>
        {project.logo && (
          // A data URL that is this small gains nothing from an image service.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={project.logo} alt="Your logo" />
        )}
        <button
          className="button secondary compact"
          disabled={reading}
          onClick={() => input.current?.click()}
        >
          {reading ? (
            <LoaderCircle size={14} className="spin" aria-hidden="true" />
          ) : (
            <ImagePlus size={14} aria-hidden="true" />
          )}{" "}
          {project.logo ? "Use another logo" : "Add your logo"}
        </button>
        {project.logo && (
          <button className="text-link" onClick={() => update({ logo: "" })}>
            <Trash2 size={12} aria-hidden="true" /> Remove
          </button>
        )}
        <input
          ref={input}
          type="file"
          aria-label="Logo file"
          accept={PICTURE_TYPES}
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void choose(file);
          }}
        />
      </div>
      {error && <p className="error-text">{error}</p>}
      {project.logo ? (
        <>
          <label className="field-label" htmlFor="logo-corner">
            Logo position
          </label>
          <select
            id="logo-corner"
            value={project.logoPosition ?? LOGO_DEFAULTS.corner}
            onChange={(event) =>
              update({ logoPosition: event.target.value as Corner })
            }
          >
            {CORNERS.map((corner) => (
              <option key={corner.value} value={corner.value}>
                {corner.label}
              </option>
            ))}
          </select>
          <Slider
            label="Logo size"
            value={project.logoSize ?? LOGO_DEFAULTS.size}
            min={6}
            max={40}
            onChange={(logoSize) => update({ logoSize })}
          />
          <Slider
            label="Logo opacity"
            value={project.logoOpacity ?? LOGO_DEFAULTS.opacity}
            min={20}
            max={100}
            step={5}
            onChange={(logoOpacity) => update({ logoOpacity })}
          />
        </>
      ) : (
        <p className="hint">
          PNG, SVG or WebP files keep their transparent background.
        </p>
      )}
    </>
  );
}
