"use client";
import { useMemo } from "react";
import { RotateCcw } from "lucide-react";
import { chapterStops } from "@/lib/chapters";
import { LOGO_DEFAULTS } from "@/lib/logo";
import { LOOKS } from "@/lib/looks";
import { readLogo } from "@/lib/picture-file";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { soundsFor } from "@/lib/sound-settings";
import { betweenIn, shotsOf, TRANSITIONS } from "@/lib/transitions";
import type { Clip, Motion, Project, VisualSettings } from "@/lib/types";
import { BehindControls } from "./behind-controls";
import { BetweenChoice } from "./between-choice";
import { FrameThumb, useRestingTime, type FrameSource } from "./frame-thumb";
import { Choice, CornerField, Slider } from "./controls";
import { PictureField } from "./picture-field";
import type { ListeningControls } from "./tighten-panel";
import { WaveControls } from "./wave-controls";
import styles from "./inspector.module.css";

export function EffectsPanel({
  project,
  clip,
  source,
  listening,
  update,
}: {
  project: Project;
  clip?: Clip;
  source: FrameSource;
  listening: ListeningControls;
  update: (changes: Partial<VisualSettings>) => void;
}) {
  const time = useRestingTime(source);
  const looks = useMemo(() => {
    const plain: Project = {
      ...project,
      captionStyle: "none",
      motion: "none",
      progressBar: "none",
      waveStyle: "none",
      handle: undefined,
      logo: undefined,
    };
    return LOOKS.map((look) => ({
      look,
      project: { ...plain, look: look.id },
    }));
  }, [project]);
  const hasStops =
    !!clip &&
    (project.progressBar ?? "none") !== "none" &&
    !!chapterStops(project, clip).length;
  const adjusted =
    (project.brightness ?? 100) !== 100 ||
    (project.contrast ?? 100) !== 100 ||
    (project.saturation ?? 100) !== 100 ||
    !!project.vignette;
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

      <BehindControls project={project} update={update} />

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

      {clip && shotsOf(clip, project.parts).length > 1 && (
        <>
          <h4 className={styles.section}>Between moments</h4>
          <BetweenChoice
            label="Between moments"
            value={betweenIn(project)}
            onChange={({ transition, sound }) =>
              update(
                sound === undefined
                  ? { transition }
                  : { soundFor: soundsFor(project.soundFor, "jumps", sound) },
              )
            }
          >
            <p className="hint">
              {
                TRANSITIONS.find(
                  ({ value }) => value === (project.transition ?? "none"),
                )!.hint
              }{" "}
              Play the clip to see it.
            </p>
          </BetweenChoice>
        </>
      )}

      <WaveControls project={project} listening={listening} update={update} />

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
      {hasStops && (
        <p className="hint">It has a gap wherever another chapter begins.</p>
      )}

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
        <CornerField
          label="Handle position"
          value={project.handlePosition ?? "top-left"}
          onChange={(handlePosition) => update({ handlePosition })}
        />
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
  return (
    <>
      <h4 className={styles.section}>Your logo</h4>
      <PictureField
        picture={project.logo}
        alt="Your logo"
        fileLabel="Logo file"
        choose={project.logo ? "Use another logo" : "Add your logo"}
        failure="This logo could not be read."
        onChoose={async (file) => update({ logo: await readLogo(file) })}
        onRemove={() => update({ logo: "" })}
      />
      {project.logo ? (
        <>
          <CornerField
            label="Logo position"
            value={project.logoPosition ?? LOGO_DEFAULTS.corner}
            onChange={(logoPosition) => update({ logoPosition })}
          />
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
