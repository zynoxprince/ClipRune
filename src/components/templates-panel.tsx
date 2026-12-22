"use client";
import { useMemo } from "react";
import { Check } from "lucide-react";
import {
  matchingTemplate,
  STYLE_TEMPLATES,
  styleIn,
  type StyleTemplate,
} from "@/lib/style-templates";
import type { Clip, Project } from "@/lib/types";
import {
  FrameThumb,
  sampleMoment,
  useRestingTime,
  type FrameSource,
} from "./frame-thumb";
import styles from "./inspector.module.css";

export function TemplatesPanel({
  project,
  clip,
  source,
  onApply,
}: {
  /** With the selected clip's own settings already applied. */
  project: Project;
  clip?: Clip;
  source: FrameSource;
  onApply: (template: StyleTemplate) => void;
}) {
  const time = useRestingTime(source);
  const active = matchingTemplate(project)?.id;
  const cards = useMemo(() => {
    const sample = sampleMoment(project, clip, time);
    return STYLE_TEMPLATES.map((template) => ({
      template,
      ...sample,
      project: {
        ...sample.project,
        ...styleIn(sample.project.aspect, template),
        motion: "none" as const,
      },
    }));
  }, [project, clip, time]);
  return (
    <>
      <div className="control-heading">
        <h3>One click, whole new mood.</h3>
        <p>
          Captions, color and motion together, shown on your video. Your crop
          stays as it is.
        </p>
      </div>
      <div className={styles.templates}>
        {cards.map(({ template, project: styled, clip: titled, time: at }) => (
          <button
            key={template.id}
            className={styles.template}
            aria-pressed={active === template.id}
            title={template.description}
            onClick={() => onApply(template)}
          >
            <span className={styles.templateFrame}>
              <FrameThumb
                project={styled}
                clip={titled}
                time={at}
                source={source}
              />
              {active === template.id && (
                <i aria-hidden="true">
                  <Check size={13} />
                </i>
              )}
            </span>
            <strong>{template.name}</strong>
          </button>
        ))}
      </div>
      <p className="hint">
        Templates only change style, so you can fine-tune anything afterwards.
        Undo brings the previous look back.
      </p>
    </>
  );
}
