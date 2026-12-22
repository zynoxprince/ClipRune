"use client";
import { RotateCcw } from "lucide-react";
import type { Placed } from "@/lib/types";
import styles from "./inspector.module.css";

/** Takes back where somebody put something, or how big, once they have. */
export function PlaceByItself({
  places,
  onChoose,
}: {
  places: (Placed | undefined)[];
  onChoose: () => void;
}) {
  if (!places.some((place) => typeof place === "number")) return null;
  return (
    <button className={`text-link ${styles.nextRow}`} onClick={onChoose}>
      <RotateCcw size={12} aria-hidden="true" /> Place it automatically
    </button>
  );
}
