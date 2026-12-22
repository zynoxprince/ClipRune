"use client";
import { across, pictureAt } from "@/lib/pictures";
import { Choice } from "./controls";

const MIDDLE = 50;
/** Which picture a view shows, in a recording that has two of them. */
export function PictureChoice({
  label,
  x,
  onChange,
}: {
  label: string;
  /** Where it is aimed now. */
  x: number;
  /** Aims it at the middle of the other picture. */
  onChange: (focus: { x: number; y: number }) => void;
}) {
  return (
    <>
      <span className="field-label">{label}</span>
      <Choice
        label={label}
        value={pictureAt(x)}
        options={[
          { value: "screen", label: "Screen" },
          { value: "camera", label: "Camera" },
        ]}
        onChange={(picture) =>
          onChange({ x: across(picture, MIDDLE), y: MIDDLE })
        }
      />
    </>
  );
}
