"use client";
import { useEffect, useRef } from "react";
import {
  ImagePlus,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { getImageModel } from "@/lib/ai-models";
import { getBrollThumb } from "@/lib/broll-store";
import {
  cutawaysIn,
  endAfter,
  longestStay,
  momentOf,
  secondsOnScreen,
  SHORTEST_CUTAWAY,
  sortCutaways,
  startAt,
} from "@/lib/cutaways";
import { PICTURE_TYPES } from "@/lib/picture-file";
import { getPicture, isMissing } from "@/lib/picture-registry";
import { cutawayAxis } from "@/lib/reframe";
import { formatTime } from "@/lib/transcript";
import type { Broll, BrollFit, Clip, Project } from "@/lib/types";
import { Choice, Slider } from "./controls";
import type { Settings } from "./settings";
import type { BrollTools } from "./use-broll";
import styles from "./broll-panel.module.css";

/** Seconds; longer than this, people should see a face again. */
const LONGEST_STAY = 15;
const FITS: { value: BrollFit; label: string; hint: string }[] = [
  {
    value: "cover",
    label: "Fill",
    hint: "Fills the frame. Drag the picture in the preview to choose what is seen.",
  },
  {
    value: "contain",
    label: "Whole",
    hint: "Shows all of the picture, in front of a soft copy of itself.",
  },
  {
    value: "half",
    label: "Half",
    hint: "Shares the frame with your video, so you stay in view while you explain.",
  },
];

/** Pictures that cover parts of a clip while its sound goes on. */
export function BrollPanel({
  project,
  clip,
  time,
  tools,
  settings,
  update,
  seek,
  notify,
}: {
  project: Project;
  clip?: Clip;
  time: number;
  tools: BrollTools;
  settings: Settings;
  update: (changes: Partial<Project>) => boolean;
  seek: (time: number) => void;
  notify: (message: string, undoLabel?: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const all = project.broll ?? [];
  const items = clip ? cutawaysIn(all, clip) : [];
  function toggle(item: Broll) {
    if (tools.opened === item.id) return tools.open(undefined);
    tools.open(item.id);
    seek(momentOf(item, time, clip));
  }
  const change = (item: Broll, changes: Partial<Broll>) =>
    update({
      broll: sortCutaways(
        all.map((other) =>
          other.id === item.id ? { ...other, ...changes } : other,
        ),
      ),
    });
  function remove(item: Broll) {
    const rest = all.filter(({ id }) => id !== item.id);
    if (update({ broll: sortCutaways(rest) }))
      notify("Removed the picture.", "Bring it back");
  }
  return (
    <>
      <div className="control-heading">
        <h3>Show, don’t just tell.</h3>
        <p>Pictures over parts of a clip, while its sound goes on.</p>
      </div>
      {!clip ? (
        <p className="hint">Select a clip to add pictures to it.</p>
      ) : (
        <>
          <button
            className="button secondary full"
            disabled={tools.reading}
            onClick={() => input.current?.click()}
          >
            {tools.reading ? (
              <LoaderCircle size={15} className="spin" aria-hidden="true" />
            ) : (
              <ImagePlus size={15} aria-hidden="true" />
            )}{" "}
            {tools.reading ? "Adding…" : "Add your pictures"}
          </button>
          <input
            ref={input}
            type="file"
            aria-label="Picture files"
            accept={PICTURE_TYPES}
            multiple
            hidden
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              void tools.add(files);
            }}
          />
          <p className="hint">
            They start at the playhead. You can also drop pictures anywhere in
            this window, or paste a screenshot.
          </p>
          {items.length > 0 && (
            <ul className={styles.list} aria-label="B-roll in this clip">
              {items.map((item) => (
                <Cutaway
                  key={item.id}
                  project={project}
                  item={item}
                  clip={clip}
                  time={time}
                  tools={tools}
                  canDraw={!!settings.key.trim()}
                  onToggle={() => toggle(item)}
                  onChange={(changes) => change(item, changes)}
                  onRemove={() => remove(item)}
                  notify={notify}
                />
              ))}
            </ul>
          )}
          <ModelPictures
            items={items.filter((item) => !item.own)}
            hasCaptions={project.cues.length > 0}
            tools={tools}
            settings={settings}
          />
        </>
      )}
    </>
  );
}

function Cutaway({
  project,
  item,
  clip,
  time,
  tools,
  canDraw,
  onToggle,
  onChange,
  onRemove,
  notify,
}: {
  project: Project;
  item: Broll;
  clip: Clip;
  time: number;
  tools: BrollTools;
  /** There is a key for the image model. */
  canDraw: boolean;
  onToggle: () => void;
  onChange: (changes: Partial<Broll>) => void;
  onRemove: () => void;
  notify: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const items = project.broll ?? [];
  const open = tools.opened === item.id;
  const missing = isMissing(item.id);
  const image = getPicture(item.id);
  const axis = image && cutawayAxis(project, { item, image });
  const seconds = secondsOnScreen(clip, item);
  const fit = item.fit ?? "cover";
  return (
    <li className={open ? styles.open : ""}>
      <button className={styles.item} aria-expanded={open} onClick={onToggle}>
        <Thumb id={item.id} version={tools.version} />
        <span>
          <strong>{item.prompt || "Picture"}</strong>
          <small>
            {formatTime(item.start, true)} · {seconds.toFixed(1)} s
            {missing && <em> · no picture</em>}
          </small>
        </span>
      </button>
      {open && (
        <div className={styles.controls}>
          <Choice<BrollFit>
            label="How the picture is shown"
            value={fit}
            options={FITS}
            onChange={(fit) => onChange({ fit })}
          />
          <p className="hint">
            {FITS.find(({ value }) => value === fit)!.hint}
          </p>
          {axis && (
            <Slider
              label="Visible part"
              value={item[axis] ?? 50}
              min={0}
              max={100}
              text={`${Math.round(item[axis] ?? 50)}%`}
              onChange={(at) => onChange({ [axis]: at })}
            />
          )}
          <Slider
            label="Stays for"
            value={Math.round(seconds * 10) / 10}
            min={SHORTEST_CUTAWAY}
            max={Math.max(
              Math.ceil(seconds * 10) / 10,
              Math.floor(longestStay(clip, items, item.id, LONGEST_STAY) * 10) /
                10,
            )}
            step={0.1}
            text={`${seconds.toFixed(1)} s`}
            onChange={(stay) =>
              onChange({ end: endAfter(clip, item.start, stay) })
            }
          />
          {!item.own && (
            <textarea
              aria-label={`Prompt for B-roll at ${formatTime(item.start)}`}
              defaultValue={item.prompt}
              maxLength={400}
              rows={3}
              onBlur={({ target }) => {
                const prompt = target.value.trim();
                if (prompt && prompt !== item.prompt) onChange({ prompt });
              }}
            />
          )}
          <div className={styles.actions}>
            <button
              className="text-link"
              onClick={() => {
                const range = startAt(clip, items, item.id, time);
                if (range) onChange(range);
                else notify("Move the playhead to a free moment of this clip.");
              }}
            >
              Start at the playhead
            </button>
            {item.own ? (
              <button
                className="text-link"
                disabled={tools.reading}
                onClick={() => input.current?.click()}
              >
                {missing ? "Choose the file again" : "Use another picture"}
              </button>
            ) : (
              <button
                className="text-link"
                disabled={!!tools.drawing || !canDraw}
                onClick={() => void tools.generate([item])}
              >
                <RefreshCw size={12} aria-hidden="true" />{" "}
                {missing ? "Generate" : "Regenerate"}
              </button>
            )}
            <button className="text-link" onClick={onRemove}>
              <Trash2 size={12} aria-hidden="true" /> Remove
            </button>
          </div>
          {item.own && missing && (
            <p className="error-text">
              This picture is not on this device. Until you choose it again, the
              video is shown.
            </p>
          )}
          <input
            ref={input}
            type="file"
            aria-label="Another picture file"
            accept={PICTURE_TYPES}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void tools.replace(item, file);
            }}
          />
        </div>
      )}
    </li>
  );
}

/** Pictures from an image model, which finds their moments as well. */
function ModelPictures({
  items,
  hasCaptions,
  tools,
  settings,
}: {
  items: Broll[];
  hasCaptions: boolean;
  tools: BrollTools;
  settings: Settings;
}) {
  const model = getImageModel(settings.imageModel);
  const hasKey = !!settings.key.trim();
  const busy = !!tools.drawing;
  const missing = items.filter(({ id }) => isMissing(id));
  return (
    <section className={styles.model} aria-label="AI B-roll">
      <h4>Let AI make pictures</h4>
      <p className="hint">
        An image model on OpenRouter finds moments in your transcript and makes
        a picture for each of them, billed to your account ({model.name}
        {model.quality ? `, ${settings.imageQuality} quality` : ""}).
        {!hasKey && " Add your OpenRouter key in AI settings to use it."}
      </p>
      {!hasCaptions && (
        <p className="error-text">
          Add captions first so the AI can read them.
        </p>
      )}
      <div className="button-row">
        <button
          className="button secondary compact"
          disabled={busy || !hasKey || !hasCaptions}
          onClick={() => void tools.plan()}
        >
          <Sparkles size={14} aria-hidden="true" />{" "}
          {items.length ? "Plan again" : "Plan with AI"}
        </button>
        {missing.length > 0 && (
          <button
            className="button secondary compact"
            disabled={busy || !hasKey}
            onClick={() => void tools.generate(missing)}
          >
            <ImagePlus size={14} aria-hidden="true" /> Generate {missing.length}{" "}
            missing
          </button>
        )}
      </div>
      {busy && (
        <div className="busy-note" role="status">
          <span>{tools.drawing}</span>
          <button className="text-link" onClick={tools.cancel}>
            <X size={12} aria-hidden="true" /> Cancel
          </button>
        </div>
      )}
      <p className="hint">
        All pictures stay on this device and are not part of project backups.
      </p>
    </section>
  );
}

/** Drawn again whenever a picture has come or gone. */
export function Thumb({ id, version }: { id: string; version: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const thumb = getBrollThumb(id);
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const { width, height } = context.canvas;
    context.clearRect(0, 0, width, height);
    if (thumb && !isMissing(id)) context.drawImage(thumb, 0, 0, width, height);
  }, [id, version]);
  return <canvas ref={canvas} width={96} height={96} aria-hidden="true" />;
}
