"use client";
import { useId, useSyncExternalStore, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import {
  ACCENT,
  backgroundColor,
  hasStrength,
  STRENGTH,
} from "@/lib/behind-people";
import { cutoutNews, NO_NEWS, onCutoutNews } from "@/lib/cutout-state";
import { readArtwork } from "@/lib/picture-file";
import type { BehindPeople, Project, VisualSettings } from "@/lib/types";
import { ColorRow, Slider } from "./controls";
import { PictureRow, usePictureFile } from "./picture-field";
import { Section } from "./section";
import styles from "./inspector.module.css";

const KINDS: { value: BehindPeople; label: string }[] = [
  { value: "keep", label: "As it is" },
  { value: "blur", label: "Blurred" },
  { value: "dark", label: "Darker" },
  { value: "mono", label: "Black & white" },
  { value: "color", label: "Color" },
  { value: "picture", label: "Picture" },
];

/** What is seen behind people, instead of the place where they are. */
export function BehindControls({
  project,
  update,
}: {
  /** With the clip's own settings applied. */
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
}) {
  const colorId = useId();
  const file = usePictureFile({
    fileLabel: "File for behind people",
    failure: "This picture could not be read.",
    onChoose: async (file) => {
      const { artwork } = await readArtwork(file);
      update({ behindPeople: "picture", behindPicture: artwork });
    },
  });
  const { problem } = usePeopleNews();
  // The music and the voice of a podcast have no picture at all.
  if (project.audioOnly) return null;
  const { behindPeople = "keep", behindPicture, behindAlways } = project;
  const kind =
    behindPeople === "picture" && !behindPicture ? "keep" : behindPeople;
  const { least, most, usual } = STRENGTH;
  return (
    <Section
      id="effects.behind"
      title="Behind people"
      state={KINDS.find(({ value }) => value === kind)?.label}
      changed={kind !== "keep"}
      problem={kind !== "keep" && problem ? "People are not found" : undefined}
    >
      <div className={styles.looks} role="group" aria-label="Behind people">
        {KINDS.map(({ value, label }) => (
          <button
            key={value}
            className={styles.look}
            aria-pressed={kind === value}
            disabled={project.demo || file.reading}
            onClick={() => {
              if (value === "picture" && !behindPicture) file.open();
              else update({ behindPeople: value });
            }}
          >
            <Sketch kind={value} project={project} />
            {label}
          </button>
        ))}
      </div>
      {file.field}
      {file.error && <p className="error-text">{file.error}</p>}
      {hasStrength(kind) && (
        <Slider
          label={kind === "blur" ? "Blur" : "Darkness"}
          value={project.behindStrength ?? usual}
          min={least}
          max={most}
          onChange={(behindStrength) => update({ behindStrength })}
        />
      )}
      {kind === "color" && (
        <>
          <label className="field-label" htmlFor={colorId}>
            Color behind people
          </label>
          <ColorRow
            id={colorId}
            colors={[
              { value: ACCENT, color: project.accent, name: "Accent" },
              { value: "#ffffff", name: "White" },
              { value: "#12180f", name: "Black" },
              { value: "#00b140", name: "Green screen" },
            ]}
            value={project.behindColor ?? ACCENT}
            shown={backgroundColor(project)}
            onChange={(behindColor) => update({ behindColor })}
          />
        </>
      )}
      {kind === "picture" && (
        <div className={styles.nextRow}>
          <PictureRow
            picture={behindPicture}
            alt="What is behind people"
            fills
            choose="Use another picture"
            file={file}
            onRemove={() => update({ behindPeople: "keep", behindPicture: "" })}
          />
        </div>
      )}
      {kind === "keep" ? (
        <p className="hint">
          {project.demo
            ? "The sample shows nobody. Try it with a video of your own."
            : "Blur the room, or put a color or a picture there. The people in front stay as they are."}
        </p>
      ) : (
        <>
          <label className={`check-row ${styles.nextRow}`}>
            <input
              type="checkbox"
              checked={!!behindAlways}
              onChange={(event) =>
                update({ behindAlways: event.target.checked })
              }
            />
            <span>
              Also where nobody is seen
              <small>
                {behindAlways
                  ? "The room is never shown as it was recorded."
                  : "Moments in which nobody is seen stay as they are."}
              </small>
            </span>
          </label>
          <PeopleNews />
          <p className="hint">
            Works best with people up to about 4 meters away. Hair, fingers and
            things near the camera can be mistaken, so take a look before you
            share it.
          </p>
        </>
      )}
    </Section>
  );
}

const usePeopleNews = () =>
  useSyncExternalStore(onCutoutNews, cutoutNews, () => NO_NEWS);

/** Whether people can be told from what is behind them, or could be soon. */
export function PeopleNews() {
  const { isLoading, problem, retry } = usePeopleNews();
  if (problem)
    return (
      <p className="error-text">
        {problem}{" "}
        {retry && (
          <button className="text-link" onClick={retry}>
            Try again
          </button>
        )}
      </p>
    );
  if (!isLoading) return null;
  return (
    <p className={`hint ${styles.soon}`}>
      <LoaderCircle size={13} className="spin" aria-hidden="true" /> Getting
      ready to find people…
    </p>
  );
}

/** What a choice does, shown with somebody in a room. */
function Sketch({ kind, project }: { kind: BehindPeople; project: Project }) {
  const id = useId();
  const blur = `${id}blur`;
  const mono = `${id}mono`;
  const filter =
    kind === "blur"
      ? `url(#${blur})`
      : kind === "mono"
        ? `url(#${mono})`
        : undefined;
  return (
    <svg viewBox="0 0 66 44" aria-hidden="true">
      <filter id={blur}>
        <feGaussianBlur stdDeviation="2.6" />
      </filter>
      <filter id={mono}>
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <Behind kind={kind} project={project}>
        <g filter={filter}>
          <path fill="#7fb0a4" d="M-8-8h82v60H-8z" />
          <path fill="#fff3c9" d="M5 7h15v17H5z" />
          <path fill="#5b8fd6" d="M7 9h11v13H7z" />
          <path fill="#8a5a3c" d="M46 17h16v3H46zM46 30h16v3H46z" />
          <path fill="#d9573f" d="M48 8h3v9h-3zM56 22h3v8h-3z" />
          <path fill="#f4c04e" d="M52 6h3v11h-3zM49 24h5v6h-5z" />
          <path fill="#3d6fb4" d="M56 9h4v8h-4z" />
        </g>
      </Behind>
      {kind === "dark" && <path opacity=".62" d={EVERYTHING} />}
      <path fill="#f2efe6" d="M14 44c1-11 8-16 19-16s18 5 19 16z" />
      <circle cx="33" cy="17.5" r="8.5" fill="#e9a978" />
      <path
        fill="#4a3227"
        d="M24 18c-1-9 4-12 9-12s10 3 9 12c-3-3-5-6-7-6-3 2-7 3-11 6z"
      />
    </svg>
  );
}
/** A bit more than is seen, so that no line shines through at the edges. */
const EVERYTHING = "M-1-1h68v46H-1z";
function Behind({
  kind,
  project,
  children,
}: {
  kind: BehindPeople;
  project: Project;
  /** The room as it was recorded, or nearly. */
  children: ReactNode;
}) {
  if (kind === "color")
    return <path fill={backgroundColor(project)} d={EVERYTHING} />;
  if (kind !== "picture") return children;
  if (project.behindPicture)
    return (
      <image
        href={project.behindPicture}
        width="66"
        height="44"
        preserveAspectRatio="xMidYMid slice"
      />
    );
  return (
    <>
      <path fill="#8ecbe8" d={EVERYTHING} />
      <circle cx="53" cy="10" r="5" fill="#ffd166" />
      <path fill="#4f8a68" d="M-1 34 15 17l11 12L46 12l21 21v12H-1z" />
    </>
  );
}
