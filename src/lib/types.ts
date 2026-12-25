import type { EffectId } from "./effect-sounds";
import type { LanguageName } from "./languages";
import type { Waveform } from "./waveform";

/**
 * "cover" fills the frame, "contain" shows the whole picture on a soft copy of
 * itself, and "half" leaves the other half of the frame to the video.
 */
export type BrollFit = "cover" | "contain" | "half";
/** What makes a cutaway a video, and not a picture. */
export type BrollFilm = {
  /** How long the file is. */
  seconds: number;
  /** Where in the file it begins, in seconds. It starts over at the end. */
  from?: number;
  /**
   * How loud its own sound is: 100 is as loud as a voice, and nobody hears it
   * without this.
   */
  volume?: number;
};
/** Something shown over the video for a few seconds (source time). */
export type Broll = {
  id: string;
  start: number;
  end: number;
  /** What a model should draw, or the name of somebody's own file. */
  prompt: string;
  /** Brought by its creator, so no model may replace it. */
  own?: boolean;
  fit?: BrollFit;
  /** Which part stays in view where the picture is cropped, in percent. */
  x?: number;
  y?: number;
  film?: BrollFilm;
};
/**
 * Something somebody says that nobody gets to hear, in seconds of the source.
 * It counts in every clip, or a name that is hidden in one could be heard in
 * another one.
 */
export type Bleep = {
  id: string;
  start: number;
  end: number;
  /** Where the words are that this is about, if that is somewhere else. */
  of?: [start: number, end: number];
  /** These words, if nobody knows exactly when they are said. */
  text?: string;
  /** They are heard after all, although one of the lists has them. */
  off?: true;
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
  /** What it says in other languages. */
  translated?: Partial<Record<LanguageName, string>>;
};
/** What captions are written in: the words that were said, or others. */
export type CaptionLanguage = "original" | LanguageName;
/** Somebody who talks. Captions and words know them by their number. */
export type SpeakerInfo = {
  name?: string;
  /** Without one of their own, they get one that others do not have. */
  color?: string;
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
/** A part of the picture, aimed at like a crop. */
export type SplitPart = {
  x: number;
  y: number;
  /** Percent of the zoom that the whole clip has. */
  zoom?: number;
};
/** One view in each half of the frame, or a single one in all of it. */
export type SplitKeyframe = {
  time: number;
  parts: [SplitPart] | [SplitPart, SplitPart];
};
/** What somebody wants to see from some moment on, until the next one. */
export type Scene = {
  time: number;
  /**
   * The only view of a split screen that is seen. Without it, both share the
   * frame. Where there is only one view, 0 gives it a look of its own.
   */
  only?: 0 | 1;
  /** The one of both that looks closer, or at something else, meanwhile. */
  closer?: 0 | 1;
  /** How close it is, in percent of what fills its part of the frame. */
  zoom?: number;
  /** Where it is aimed, if not at the same as usual. */
  points?: CropKeyframe[];
  /** These points follow somebody, and were not set by hand. */
  follows?: boolean;
};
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
  /** How fast the clip plays; absent for as fast as it was recorded. */
  speed?: number;
  appearance?: Partial<VisualSettings>;
  /** On-screen title burned into this clip; empty means no title. */
  headline?: string;
  /** Words and emoji on the picture, by source time like everything else. */
  texts?: TextOverlay[];
  /** Sounds that somebody has put at a moment of it. */
  sounds?: ClipSound[];
  /** Text for posting this clip, written by the user, on device, or by AI. */
  post?: PostCopy;
  /** The same in other languages, as far as somebody has translated it. */
  translated?: Partial<Record<LanguageName, ClipWords>>;
};
export type PostCopy = {
  title: string;
  caption: string;
  /** Without the leading "#". */
  hashtags: string[];
};
/** What is written on a clip or goes along with it, in one more language. */
export type ClipWords = {
  headline?: string;
  /** What its texts say, by their ids. */
  texts?: Record<string, string>;
  post?: Partial<PostCopy>;
};
export type CaptionStyle =
  | "pop"
  | "clean"
  | "boxed"
  | "serif"
  | "karaoke"
  | "highlight"
  | "impact"
  | "wordpop"
  | "glow"
  | "typewriter"
  | "none";
export type CaptionFont =
  | "auto"
  | "anton"
  | "bebas"
  | "montserrat"
  | "poppins"
  | "rubik"
  | "bangers"
  | "luckiest"
  | "marker"
  | "playfair";
/** "auto" keeps each style's own casing. */
export type CaptionCase = "auto" | "typed" | "upper" | "lower";
export type CaptionAnimation = "none" | "pop" | "fade" | "rise";
/** Something written on the picture for a while. An emoji is a sticker. */
export type TextOverlay = {
  id: string;
  start: number;
  end: number;
  text: string;
  /** Where its middle is, in percent of the frame. */
  x: number;
  y: number;
  /** Of its letters, in percent of the width of an upright frame. */
  size: number;
  style: "box" | "outline" | "shadow";
  /** Of the box or else the letters; "accent" is the one that captions have. */
  color: string;
  /** Absent for the font of the captions. */
  font?: CaptionFont;
  align?: "left" | "center" | "right";
  /** Degrees by which it is turned clockwise. */
  angle?: number;
  /** "type" writes it letter by letter. */
  animation?: CaptionAnimation | "type";
  /** People are in front of it. */
  behind?: true;
};
/** A sound over a clip, at one moment of the source. */
export type ClipSound = {
  id: string;
  time: number;
  sound: SoundChoice;
  /** In percent of the volume that all sounds have. */
  volume?: number;
  /** How long it is heard, if not all of it. */
  seconds?: number;
};
/** One that ClipRune makes, or a file from this device's own collection. */
export type SoundChoice = EffectId | MusicChoice;
/** What can have a sound whenever it happens in a clip. */
export type Happening = "jumps" | "views" | "pictures" | "texts" | "emoji";
export type LookId =
  | "none"
  | "vivid"
  | "bright"
  | "golden"
  | "cool"
  | "cinema"
  | "vintage"
  | "mono"
  | "noir";
/** "push" zooms in slowly; "punch" changes zoom at sentences and cuts. */
export type Motion = "none" | "push" | "punch";
/** How a clip changes to a moment from another part of the video. */
export type Transition = "none" | "flash" | "fade" | "zoom" | "slide";
/** What is seen behind people: what was recorded, changed or not, or others. */
export type BehindPeople =
  "keep" | "blur" | "dark" | "mono" | "color" | "picture";
export type HeadlineStyle = "banner" | "accent" | "outline";
/** A wave that moves with the sound. "auto" shows one where there is no video. */
export type WaveStyle = "auto" | "none" | "bars" | "memo" | "ribbon" | "blocks";
export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
/** Width by height, or "frame" for what fills a frame of any shape. */
export type PanelShape = number | "frame";
export type Aspect = "9:16" | "1:1" | "16:9" | "4:5";
/** As somebody wants it, or "auto", as when absent, to go where there is room. */
export type Placed = number | "auto";
/** "source" keeps the shape of the picture, so that all of it is there. */
export type CardShape = "source" | Aspect;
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
  language: LanguageName;
  source: Cue[];
  translated: { id: string; text: string }[];
  status: "pending" | "complete" | "error" | "cancelled";
  error?: string;
  cost?: number;
};
/** A track from this device's own collection; the name helps where it is gone. */
export type MusicChoice = { id: string; name: string };
/** Which of the swear words that ClipRune knows nobody gets to hear. */
export type BleepChoice = "keep" | "strong" | "all";
/** What happens to noise that never changes, such as a fan or a street. */
export type NoiseChoice = "keep" | "reduce" | "remove";
/** How a clip sounds. Absent settings leave the sound as it was recorded. */
export type SoundSettings = {
  /** The video's own sound in percent. */
  volume?: number;
  /** Bring quiet and loud voices to the loudness other posts have. */
  evenLoudness?: boolean;
  /** The same on both sides, for a voice that was recorded on one only. */
  mono?: boolean;
  noise?: NoiseChoice;
  /** Seconds in which all sound comes in and goes out. */
  fadeIn?: number;
  fadeOut?: number;
  /** Music under the clip; null means none, whatever other clips have. */
  music?: MusicChoice | null;
  musicVolume?: number;
  /** How many percent quieter the music gets while somebody speaks. */
  musicDucking?: number;
  /** Seconds of the track to skip. */
  musicStart?: number;
  /** What has a sound by itself. An empty list means nothing, as when absent. */
  soundFor?: Happening[];
  /** Of all sounds over a clip, in percent. */
  soundVolume?: number;
  /** Swear words that are not heard. */
  bleep?: BleepChoice;
  /** The same for other words, such as names. A star stands for any ending. */
  bleepList?: string[];
  /** What is heard in their place. */
  bleepSound?: "beep" | "silence";
  /** Captions and other texts have them all the same, and no stars. */
  bleepShown?: boolean;
};
/** How a clip looks and sounds, for the whole project or for one clip. */
export type VisualSettings = SoundSettings & {
  aspect: Aspect;
  captionStyle: CaptionStyle;
  /** Color the emphasized words of each caption. */
  captionKeywords?: boolean;
  /** Show each caption's emoji. */
  captionEmoji?: boolean;
  captionFont?: CaptionFont;
  captionCase?: CaptionCase;
  captionAnimation?: CaptionAnimation;
  /** Words on screen at once; 0 or absent shows the whole caption. */
  captionWordLimit?: number;
  /** Outline strength as a percentage of the style's own outline. */
  captionOutline?: number;
  /** Text color for styles that do not take it from the accent. */
  captionColor?: string;
  /** Captions in the color of whoever talks. */
  captionSpeakers?: boolean;
  /** The name of whoever talks above their captions. */
  captionNames?: boolean;
  /** What the captions are written in. */
  captionLanguage?: CaptionLanguage;
  /** Another language that is seen below them. */
  captionSecond?: "none" | CaptionLanguage;
  /** Its size in percent of theirs. */
  captionSecondSize?: number;
  /** A color of its own, or "text" or "accent" for one of theirs. */
  captionSecondColor?: string;
  accent: string;
  captionPosition: number;
  fontSize: number;
  cropX: number;
  cropY?: number;
  /** Crop scale in percent; 100 shows as much of the source as fits. */
  cropZoom?: number;
  /** Focus of each split-screen panel, separate from the normal crop. */
  splitX?: number;
  splitY?: number;
  splitX2?: number;
  splitY2?: number;
  /** Zoom of each panel, in percent of the zoom that both have. */
  splitZoom?: number;
  splitZoom2?: number;
  /**
   * The shape that one panel keeps in every frame, while the other one gets
   * what is left. Without any, or with 0, both have half of the frame.
   */
  splitShape?: PanelShape;
  splitShape2?: PanelShape;
  /** Where the smaller panel is that lies on the other one, and its look. */
  splitCorner?: Corner;
  /** In percent of the frame's short side. */
  splitCornerSize?: number;
  splitCornerShape?: "square" | "circle";
  /** Panels that follow people. An empty clip track explicitly disables it. */
  splitKeyframes?: SplitKeyframe[];
  /** When only one of them is seen, and when both are again. */
  splitScenes?: Scene[];
  /** When the only view of other layouts looks closer, or at all of it. */
  cropScenes?: Scene[];
  /** Whether views move to their new places then, or are there at once. */
  splitChange?: "glide" | "cut";
  /** undefined inherits defaults; an empty clip track explicitly disables motion. */
  cropKeyframes?: CropKeyframe[];
  /** A card is the picture with round corners, on a calm background. */
  frameMode?: "fill" | "fit" | "split" | "card";
  /** Absent means solid in the "fit" layout, and blurred everywhere else. */
  frameBackground?: "blur" | "solid";
  backgroundColor?: string;
  cardShape?: CardShape;
  /** In percent of its usual size. */
  cardSize?: Placed;
  /** Where its middle is, in percent from the top. */
  cardPosition?: Placed;
  look?: LookId;
  /** Percentages where 100 leaves the picture unchanged. */
  brightness?: number;
  contrast?: number;
  saturation?: number;
  /** Darkened edges, 0 to 100. */
  vignette?: number;
  behindPeople?: BehindPeople;
  /** How blurred or dark it is there, in percent. */
  behindStrength?: number;
  /** A color, or "accent" for the one that captions have, as when absent. */
  behindColor?: string;
  /** A picture as a data URL, which is only seen if that is chosen. */
  behindPicture?: string;
  /** Pictures without anybody stay as they are, if this is not set. */
  behindAlways?: boolean;
  motion?: Motion;
  transition?: Transition;
  progressBar?: "none" | "top" | "bottom";
  waveStyle?: WaveStyle;
  /** A color, or "accent" for the one that captions have, as when absent. */
  waveColor?: string;
  /** Height in percent of the frame's short side; its width goes with it. */
  waveSize?: number;
  /** Where its middle is, in percent from the top. */
  wavePosition?: Placed;
  headlineStyle?: HeadlineStyle;
  headlinePosition?: number;
  headlineSize?: number;
  /** How long the title stays; 0 keeps it for the whole clip. */
  headlineSeconds?: number;
  /** Channel name or @handle shown in a corner. */
  handle?: string;
  handlePosition?: Corner;
  /** A small picture as a data URL; empty means none, whatever others have. */
  logo?: string;
  logoPosition?: Corner;
  /** Percent of the frame's short side, for a logo that is a square. */
  logoSize?: number;
  logoOpacity?: number;
};
/** One of several files that became the source of a project. */
export type Part = {
  name: string;
  start: number;
  /** Nobody talks in it, as far as anybody has heard. */
  speechless?: true;
};
/** Where something else begins in a source. It goes on until the next one. */
export type Chapter = { id: string; time: number; title: string };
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
  /**
   * Stretches with a voice that is newer than the captions: nobody knows yet
   * when it says what.
   */
  unwritten?: { start: number; end: number }[];
  /**
   * Somebody talks over some of the source. Only one file has that voice in it,
   * and it is so long.
   */
  voiceOver?: { bytes: number };
  /** The same for one that has the sound of another recording in it. */
  separateSound?: { bytes: number };
  /** What is known about the people who talk, in the order of their numbers. */
  speakers?: SpeakerInfo[];
  /** What somebody read in it, which is how its captions are written. */
  script?: string;
  /** What the source is about from when on, for whoever wants to find that. */
  chapters?: Chapter[];
  /** Cutaways by source time; the pictures live in browser storage. */
  broll?: Broll[];
  /** What somebody has decided about single words, besides the lists. */
  bleeps?: Bleep[];
  clips: Clip[];
  demo?: boolean;
  /** The source is a recording without video; its artwork is the picture. */
  audioOnly?: boolean;
  /** That picture as a data URL; absent means one with the project's name. */
  artwork?: string;
  /** The source is a recording of a screen, and of nothing else. */
  screenOnly?: boolean;
  /** The files that the source was made of, one after the other. */
  parts?: Part[];
  /**
   * Only of a screen with the picture of a camera next to it: where that one
   * begins, as a share of the width.
   */
  cameraAt?: number;
  analyses?: AnalysisRun[];
  translations?: TranslationRun[];
  /** What listening to the source once revealed. */
  waveform?: Waveform;
};
export type StoredProject = { project: Project; media?: Blob; poster?: Blob };
/** Presets saved by older versions hold only the four required fields. */
export type BrandPreset = Pick<
  Project,
  "captionStyle" | "accent" | "captionPosition" | "fontSize"
> &
  Partial<VisualSettings> & { id: string; name: string; createdAt?: number };
export const ASPECTS: Record<Aspect, number> = {
  "9:16": 9 / 16,
  "1:1": 1,
  "16:9": 16 / 9,
  "4:5": 4 / 5,
};
export const isWide = (aspect: Aspect) => ASPECTS[aspect] > 1;
/** Whether pictures are there without the source, because they are drawn. */
export const isDrawn = ({
  demo,
  audioOnly,
}: Pick<Project, "demo" | "audioOnly">) => !!demo || !!audioOnly;
/** What to call the source of a project where people read about it. */
export const sourceWord = ({ audioOnly }: Pick<Project, "audioOnly">) =>
  audioOnly ? "recording" : "video";
export function uid() {
  return crypto.randomUUID();
}
/** A changed copy of a project, marked as modified now. */
export function revise(project: Project, changes: Partial<Project>): Project {
  return { ...project, ...changes, updatedAt: Date.now() };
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
