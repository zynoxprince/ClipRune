"use client";
import { useId } from "react";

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
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented wide" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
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
