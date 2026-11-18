"use client";
import { useEffect, useRef, useState } from "react";
import { ImagePlus, RefreshCw, Sparkles, Trash2, X } from "lucide-react";
import { generateBrollImage, planBroll } from "@/lib/broll";
import { getImageModel, type ImageQuality } from "@/lib/ai-models";
import { getBrollImage, hasBrollImage } from "@/lib/broll-registry";
import { deleteBrollImage, saveBrollImage } from "@/lib/broll-store";
import { formatTime } from "@/lib/transcript";
import type { Broll, Clip, Project } from "@/lib/types";

function Thumb({ id, version }: { id: string; version: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const image = getBrollImage(id);
    const context = element?.getContext("2d");
    if (!element || !context) return;
    context.clearRect(0, 0, element.width, element.height);
    if (!image) return;
    const scale = Math.max(
      element.width / image.width,
      element.height / image.height,
    );
    const w = image.width * scale;
    const h = image.height * scale;
    context.drawImage(
      image,
      (element.width - w) / 2,
      (element.height - h) / 2,
      w,
      h,
    );
  }, [id, version]);
  return (
    <canvas
      ref={canvas}
      className="broll-thumb"
      width={54}
      height={96}
      aria-hidden="true"
    />
  );
}

export function BrollPanel({
  project,
  clip,
  settings,
  onChange,
  notify,
}: {
  project: Project;
  clip?: Clip;
  settings: {
    key: string;
    model: string;
    imageModel: string;
    imageQuality: ImageQuality;
  };
  onChange: (broll: Broll[] | undefined) => void;
  notify: (message: string) => void;
}) {
  const [busy, setBusy] = useState("");
  const [version, setVersion] = useState(0);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const hasKey = !!settings.key.trim();
  const all = project.broll ?? [];
  const inClip = clip
    ? all.filter((item) => item.end > clip.start && item.start < clip.end)
    : [];
  const missing = inClip.filter((item) => !hasBrollImage(item.id));

  async function run(
    label: string,
    work: (signal: AbortSignal) => Promise<void>,
  ) {
    if (controller.current) return;
    const own = new AbortController();
    controller.current = own;
    setBusy(label);
    try {
      await work(own.signal);
    } catch (error) {
      if (!own.signal.aborted)
        notify(error instanceof Error ? error.message : "B-roll failed.");
    } finally {
      if (controller.current === own) controller.current = null;
      setBusy("");
      setVersion((v) => v + 1);
    }
  }

  async function generate(items: Broll[], signal: AbortSignal) {
    let done = 0;
    for (const item of items) {
      signal.throwIfAborted();
      setBusy(`Generating image ${done + 1} of ${items.length}…`);
      const blob = await generateBrollImage({
        prompt: item.prompt,
        key: settings.key,
        model: settings.imageModel,
        quality: settings.imageQuality,
        signal,
      });
      await saveBrollImage(project.id, item.id, blob);
      done++;
      setVersion((v) => v + 1);
    }
  }

  const plan = () =>
    clip &&
    run("Planning moments…", async (signal) => {
      const planned = await planBroll({
        cues: project.cues,
        range: clip,
        key: settings.key,
        model: settings.model,
        signal,
      });
      if (!planned.length) {
        notify("The AI found no moments that need a picture in this clip.");
        return;
      }
      // Replace this clip's earlier plan; keep cutaways elsewhere in the video.
      const removed = inClip;
      for (const item of removed) await deleteBrollImage(project.id, item.id);
      const kept = all.filter((item) => !removed.includes(item));
      onChange([...kept, ...planned].sort((a, b) => a.start - b.start));
      await generate(planned, signal);
      notify(`Added ${planned.length} B-roll cutaways.`);
    });

  const remove = async (item: Broll) => {
    await deleteBrollImage(project.id, item.id).catch(() => {});
    const rest = all.filter((other) => other.id !== item.id);
    onChange(rest.length ? rest : undefined);
    setVersion((v) => v + 1);
  };
  const edit = (item: Broll, prompt: string) =>
    onChange(
      all.map((other) => (other.id === item.id ? { ...other, prompt } : other)),
    );

  if (!clip)
    return (
      <p className="hint">Select a clip to add AI cutaway pictures to it.</p>
    );
  return (
    <div className="broll">
      <h4>AI B-roll</h4>
      <p className="hint">
        Cutaway pictures shown over parts of the clip while the audio keeps
        playing. An image model on OpenRouter creates them from your transcript,
        billed to your account ({getImageModel(settings.imageModel).name}
        {getImageModel(settings.imageModel).quality
          ? `, ${settings.imageQuality} quality`
          : ""}
        ; change it in AI settings). Pictures stay on this device and are not
        included in project backups.
      </p>
      {!project.cues.length && (
        <p className="error-text">
          Add captions first so the AI can read them.
        </p>
      )}
      <div className="button-row">
        <button
          className="button secondary compact"
          disabled={!!busy || !hasKey || !project.cues.length}
          title={hasKey ? undefined : "Add your OpenRouter key in AI settings"}
          onClick={plan}
        >
          <Sparkles size={14} /> {inClip.length ? "Plan again" : "Plan with AI"}
        </button>
        {missing.length > 0 && (
          <button
            className="button secondary compact"
            disabled={!!busy || !hasKey}
            onClick={() =>
              run("Generating images…", (signal) => generate(missing, signal))
            }
          >
            <ImagePlus size={14} /> Generate {missing.length} missing
          </button>
        )}
      </div>
      {busy && (
        <div className="tighten-summary" role="status">
          <span>{busy}</span>
          <button
            className="text-link"
            onClick={() => controller.current?.abort()}
          >
            <X size={12} /> Cancel
          </button>
        </div>
      )}
      {inClip.length > 0 && (
        <ul className="broll-list" aria-label="B-roll in this clip">
          {inClip.map((item) => (
            <li key={item.id}>
              <Thumb id={item.id} version={version} />
              <div>
                <span className="broll-time">
                  {formatTime(item.start, true)} – {formatTime(item.end, true)}
                  {!hasBrollImage(item.id) && " · needs image"}
                </span>
                <textarea
                  aria-label={`Prompt for B-roll at ${formatTime(item.start)}`}
                  defaultValue={item.prompt}
                  maxLength={400}
                  rows={3}
                  onBlur={(e) =>
                    e.target.value.trim() &&
                    e.target.value !== item.prompt &&
                    edit(item, e.target.value.trim())
                  }
                />
                <div className="broll-actions">
                  <button
                    className="text-link"
                    disabled={!!busy || !hasKey}
                    onClick={() =>
                      run("Generating image…", async (signal) => {
                        await generate([item], signal);
                      })
                    }
                  >
                    <RefreshCw size={12} />{" "}
                    {hasBrollImage(item.id) ? "Regenerate" : "Generate"}
                  </button>
                  <button
                    className="text-link"
                    disabled={!!busy}
                    onClick={() => void remove(item)}
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
