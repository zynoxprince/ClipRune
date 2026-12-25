"use client";
import { useRef, useState } from "react";
import { ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { PICTURE_TYPES } from "@/lib/picture-file";
import styles from "./inspector.module.css";

type PictureFile = ReturnType<typeof usePictureFile>;

/** Lets somebody choose a picture, and tells how reading it goes. */
export function usePictureFile({
  fileLabel,
  failure,
  onChoose,
}: {
  fileLabel: string;
  failure: string;
  onChoose: (file: File) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  async function read(file: File) {
    setReading(true);
    setError("");
    try {
      await onChoose(file);
    } catch (error) {
      setError(error instanceof Error ? error.message : failure);
    } finally {
      setReading(false);
    }
  }
  return {
    reading,
    error,
    open: () => input.current?.click(),
    /** Has to be somewhere for as long as a file could be chosen. */
    field: (
      <input
        ref={input}
        type="file"
        aria-label={fileLabel}
        accept={PICTURE_TYPES}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Choosing the same file again has to count as well.
          event.target.value = "";
          if (file) void read(file);
        }}
      />
    ),
  };
}

/** A picture that is a part of the project, and what can be done with it. */
export function PictureField({
  fileLabel,
  failure,
  onChoose,
  ...row
}: {
  fileLabel: string;
  failure: string;
  onChoose: (file: File) => Promise<void>;
} & Omit<Parameters<typeof PictureRow>[0], "file">) {
  const file = usePictureFile({ fileLabel, failure, onChoose });
  return (
    <>
      <PictureRow {...row} file={file} />
      {file.field}
      {file.error && <p className="error-text">{file.error}</p>}
    </>
  );
}

/** The same without the field and what went wrong, which can be elsewhere. */
export function PictureRow({
  picture,
  alt,
  fills = false,
  choose,
  file,
  onRemove,
}: {
  /** A data URL. */
  picture?: string;
  alt: string;
  /** It has no transparent parts that need something behind them. */
  fills?: boolean;
  /** What the button says. */
  choose: string;
  file: Pick<PictureFile, "reading" | "open">;
  onRemove: () => void;
}) {
  return (
    <div className={styles.picture}>
      {picture && (
        // A data URL that is this small gains nothing from an image service.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={picture}
          alt={alt}
          className={fills ? styles.fills : undefined}
        />
      )}
      <button
        className="button secondary compact"
        disabled={file.reading}
        onClick={file.open}
      >
        {file.reading ? (
          <LoaderCircle size={14} className="spin" aria-hidden="true" />
        ) : (
          <ImagePlus size={14} aria-hidden="true" />
        )}{" "}
        {choose}
      </button>
      {picture && (
        <button className="text-link" onClick={onRemove}>
          <Trash2 size={12} aria-hidden="true" /> Remove
        </button>
      )}
    </div>
  );
}
