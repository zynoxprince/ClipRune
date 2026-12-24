"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import styles from "./pages.module.css";

const number = (value: number) => value.toLocaleString("en-US");

/** Goes through a long list in parts; a list that fits into one has nothing. */
export function Pages({
  what,
  count,
  size,
  page,
  onPage,
}: {
  /** Such as "words". */
  what: string;
  count: number;
  /** How many of them are shown at once. */
  size: number;
  page: number;
  onPage: (page: number) => void;
}) {
  if (count <= size) return null;
  const from = page * size;
  return (
    <div className={styles.pages}>
      <button
        className="icon-button"
        aria-label={`Previous ${what}`}
        disabled={!page}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft size={16} />
      </button>
      <span>
        {number(from + 1)}–{number(Math.min(count, from + size))} of{" "}
        {number(count)}
      </span>
      <button
        className="icon-button"
        aria-label={`More ${what}`}
        disabled={from + size >= count}
        onClick={() => onPage(page + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
