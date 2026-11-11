/** A cutaway image shown over the video for a few seconds (source time). */
export type Broll = {
  id: string;
  start: number;
  end: number;
  /** What the image should show; used to generate or regenerate it. */
  prompt: string;
};
export type Cue = {
  id: string;
  start: number;
  end: number;
  text: string;
  /** Zero-based speaker index from diarization; absent when unknown. */
  speaker?: number;
  /** Normalized words to highlight; matched by text so edits stay safe. */
  keywords?: string[];
  /** One emoji shown with this caption when emoji captions are on. */
  emoji?: string;
};
/** One recognized word with source-time bounds (seconds). */
export type Word = {
  text: string;
  start: number;
  end: number;
  speaker?: number;
};
/** A source-time range removed from a clip's output (filler, pause, or manual). */
export type Cut = {
  start: number;
  end: number;
  kind: "filler" | "pause" | "manual";
};
/** Focus percentages use the available crop travel; time is in source seconds. */
export type CropKeyframe = { time: number; x: number; y: number };
export type Clip = {
  id: string;
  title: string;
  start: number;
  end: number;
  score?: number;
  reason?: string;
  hook?: string;
  /** Source-time ranges skipped in preview and removed from the export. */
  cuts?: Cut[];
  /** Auto-tighten settings; cuts are recomputed when the clip range changes. */
  tighten?: { fillers: boolean; pauses: boolean; maxPause: number };
  appearance?: Partial<VisualSettings>;
};
export type CaptionStyle =
  | "pop"
  | "clean"
  | "boxed"
  | "serif"
  | "karaoke"
  | "impact"
  | "wordpop"
  | "none";
export type Aspect = "9:16" | "1:1" | "16:9" | "4:5";
export type AnalysisRun = {
  id: string;
  createdAt: number;
  model: string;
  status: "pending" | "complete" | "error" | "cancelled";
  focus: string;
  minDuration: number;
  maxDuration: number;
  count: number;
  clips: Clip[];
  error?: string;
  usage?: { promptTokens?: number; completionTokens?: number; cost?: number };
};
export type TranslationRun = {
  id: string;
  createdAt: number;
  model: string;
  language: string;
  source: Cue[];
  translated: { id: string; text: string }[];
  status: "pending" | "complete" | "error" | "cancelled";
  error?: string;
  cost?: number;
};
export type VisualSettings = {
  aspect: Aspect;
  captionStyle: CaptionStyle;
  /** Color the emphasized words of each caption. */
  captionKeywords?: boolean;
  /** Show each caption's emoji. */
  captionEmoji?: boolean;
  accent: string;
  captionPosition: number;
  fontSize: number;
  cropX: number;
  cropY?: number;
  /** undefined inherits defaults; an empty clip track explicitly disables motion. */
  cropKeyframes?: CropKeyframe[];
  frameMode?: "fill" | "fit";
  frameBackground?: "blur" | "solid";
  backgroundColor?: string;
};
export type Project = VisualSettings & {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  duration: number;
  fileName: string;
  width: number;
  height: number;
  cues: Cue[];
  /** Word-level timing from the speech model; powers filler/pause cuts. */
  words?: Word[];
  /** AI cutaway images by source time; the pictures live in browser storage. */
  broll?: Broll[];
  clips: Clip[];
  demo?: boolean;
  analyses?: AnalysisRun[];
  translations?: TranslationRun[];
  waveform?: { peaks: number[]; duration: number };
};
export type StoredProject = { project: Project; media?: Blob; poster?: Blob };
export type BrandPreset = Pick<
  Project,
  "captionStyle" | "accent" | "captionPosition" | "fontSize"
> & { id: string; name: string };
export const ASPECTS: Record<Aspect, number> = {
  "9:16": 9 / 16,
  "1:1": 1,
  "16:9": 16 / 9,
  "4:5": 4 / 5,
};
export function uid() {
  return crypto.randomUUID();
}
export function createProject(
  name: string,
  duration: number,
  fileName: string,
  width: number,
  height: number,
): Project {
  return {
    id: uid(),
    name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    duration,
    fileName,
    width,
    height,
    cues: [],
    clips: [],
    aspect: "9:16",
    captionStyle: "pop",
    accent: "#d4f77d",
    captionPosition: 76,
    fontSize: 6,
    cropX: 50,
  };
}
