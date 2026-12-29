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
import { Section } from "./section";
import type { ListeningControls } from "./tighten-panel";
import { WaveControls } from "./wave-controls";
import styles from "./inspector.module.css";

const MOTIONS: { value: Motion; label: string }[] = [
  { value: "none", label: "None" },
  { value: "push", label: "Slow push" },
  { value: "punch", label: "Punch-in" },
];
const BARS: { value: ProgressBar; label: string }[] = [
  { value: "none", label: "Off" },
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
];
type ProgressBar = NonNullable<VisualSettings["progressBar"]>;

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
  const { look: chosen = "none", motion = "none" } = project;
  const { progressBar = "none" } = project;
  const hasStops =
    !!clip && progressBar !== "none" && !!chapterStops(project, clip).length;
  const adjusted =
    (project.brightness ?? 100) !== 100 ||
    (project.contrast ?? 100) !== 100 ||
    (project.saturation ?? 100) !== 100 ||
    !!project.vignette;
  const between = betweenIn(project);
  const transition = TRANSITIONS.find(
    ({ value }) => value === between.transition,
  )!;
  return (
    <>
      <Section
        id="effects.look"
        title="Color look"
        state={LOOKS.find(({ id }) => id === chosen)?.name}
        changed={chosen !== "none"}
      >
        <div className={styles.looks}>
          {looks.map(({ look, project: styled }) => (
            <button
              key={look.id}
              className={styles.look}
              aria-pressed={chosen === look.id}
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
      </Section>
      <Section
        id="effects.adjust"
        title="Brightness and color"
        state={adjusted ? "Adjusted" : "As recorded"}
        changed={adjusted}
      >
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
      </Section>
      <BehindControls project={project} update={update} />
      <Section
        id="effects.motion"
        title="Movement"
        state={MOTIONS.find(({ value }) => value === motion)?.label}
        changed={motion !== "none"}
      >
        <Choice<Motion>
          label="Movement"
          value={motion}
          options={MOTIONS}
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
      </Section>
      {clip && shotsOf(clip, project.parts).length > 1 && (
        <Section
          id="effects.between"
          title="Between moments"
          state={`${transition.label}${between.sound ? ", with a whoosh" : ""}`}
          changed={between.transition !== "none" || between.sound}
        >
          <BetweenChoice
            label="Between moments"
            value={between}
            onChange={({ transition, sound }) =>
              update(
                sound === undefined
                  ? { transition }
                  : { soundFor: soundsFor(project.soundFor, "jumps", sound) },
              )
            }
          >
            <p className="hint">{transition.hint} Play the clip to see it.</p>
          </BetweenChoice>
        </Section>
      )}
      <WaveControls project={project} listening={listening} update={update} />
      <Section
        id="effects.progress"
        title="Progress bar"
        state={BARS.find(({ value }) => value === progressBar)?.label}
        changed={progressBar !== "none"}
      >
        <Choice<ProgressBar>
          label="Progress bar"
          value={progressBar}
          options={BARS}
          onChange={(progressBar) => update({ progressBar })}
        />
        {hasStops && (
          <p className="hint">It has a gap wherever another chapter begins.</p>
        )}
      </Section>
      <Section
        id="effects.brand"
        title="Your name and logo"
        state={project.handle?.trim() || (project.logo ? "Logo" : "None")}
        changed={!!project.handle?.trim() || !!project.logo}
      >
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
      </Section>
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
