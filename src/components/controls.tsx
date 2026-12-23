"use client";
import { useId, useState } from "react";
import { Check } from "lucide-react";
import { CAPTION_FONTS } from "@/lib/caption-fonts";
import { contrastInk } from "@/lib/overlay-render";
import type { CaptionFont, Corner } from "@/lib/types";
import styles from "./inspector.module.css";

/** A labelled range with its current value. */
export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "%",
  text,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** Replaces the plain number, for example "Whole caption". */
  text?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const shown = text ?? `${Math.round(value * 10) / 10}${unit}`;
  return (
    <>
      <div className="range-heading">
        <label htmlFor={id}>{label}</label>
        <span>{shown}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={shown}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </>
  );
}

/** A small set of mutually exclusive buttons. */
export function Choice<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented wide" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          disabled={disabled}
          className={value === option.value ? "active" : ""}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

const CORNERS: { value: Corner; label: string }[] = [
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];
/** In which corner of the frame something is. */
export function CornerField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Corner;
  onChange: (corner: Corner) => void;
}) {
  const id = useId();
  return (
    <>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as Corner)}
      >
        {CORNERS.map((corner) => (
          <option key={corner.value} value={corner.value}>
            {corner.label}
          </option>
        ))}
      </select>
    </>
  );
}

/** Every font, each written in itself, after one that needs no choice. */
export function FontChoice<T extends string>({
  value,
  other,
  onChange,
}: {
  value: CaptionFont | T;
  other: { value: T; label: string };
  onChange: (value: CaptionFont | T) => void;
}) {
  const id = useId();
  return (
    <>
      <span className="field-label" id={id}>
        Font
      </span>
      <div className={styles.fonts} role="group" aria-labelledby={id}>
        <button
          aria-pressed={value === other.value}
          onClick={() => onChange(other.value)}
        >
          {other.label}
        </button>
        {CAPTION_FONTS.map((face) => (
          <button
            key={face.id}
            aria-pressed={value === face.id}
            style={{
              fontFamily: `"${face.family}", sans-serif`,
              fontWeight: face.weight,
            }}
            onClick={() => onChange(face.id)}
          >
            {face.name}
          </button>
        ))}
      </div>
    </>
  );
}

/** Colors to pick with one click, and a field for every other one. */
export function ColorRow({
  id,
  colors,
  value,
  shown,
  onChange,
}: {
  /** Of the field, so that a label can name it. */
  id: string;
  /** A swatch can stand for something else than its color. */
  colors: { value: string; color?: string; name: string }[];
  value: string;
  /** The color that this means, where it is a name. */
  shown?: string;
  onChange: (color: string) => void;
}) {
  return (
    <div className="color-row">
      {colors.map((swatch) => {
        const color = swatch.color ?? swatch.value;
        const chosen = value === swatch.value;
        return (
          <button
            key={swatch.value}
            className={chosen ? "color-swatch selected" : "color-swatch"}
            style={{ background: color, color: contrastInk(color) }}
            aria-label={swatch.name}
            aria-pressed={chosen}
            onClick={() => onChange(swatch.value)}
          >
            {chosen && <Check size={14} />}
          </button>
        );
      })}
      <input
        id={id}
        type="color"
        value={shown ?? value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/** A number of seconds that can be typed freely; only valid values apply. */
export function SecondsField({
  label,
  value,
  min,
  max,
  valid,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  valid: (value: number) => boolean;
  onChange: (value: number) => void;
}) {
  // Half-typed numbers such as "1" on the way to "12" may not be valid yet.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      aria-label={label}
      min={min}
      max={max}
      step={0.1}
      value={draft ?? Number(value.toFixed(2))}
      onChange={(event) => {
        setDraft(event.target.value);
        const next = Number(event.target.value);
        if (event.target.value && valid(next)) onChange(next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
