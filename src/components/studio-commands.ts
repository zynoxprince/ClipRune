import { chaptersOf, nameOfChapter } from "@/lib/chapters";
import { languagesIn } from "@/lib/clip-languages";
import type { Command } from "@/lib/commands";
import { fitsOneClip } from "@/lib/export-settings";
import { LANGUAGES } from "@/lib/languages";
import type { SectionId } from "@/lib/open-sections";
import { hasCrop } from "@/lib/picture-area";
import { SHORTCUT_GROUPS, type ShortcutId } from "@/lib/shortcuts";
import { isOwnStyle, type Style } from "@/lib/style-templates";
import { formatTime } from "@/lib/transcript";
import { speedLabel } from "@/lib/cuts";
import { EFFECTS, type EffectId } from "@/lib/effect-sounds";
import { captionsIn } from "@/lib/translation-edits";
import {
  sourceWord,
  type Aspect,
  type BehindPeople,
  type CaptionLanguage,
  type Clip,
  type Project,
  type VisualSettings,
} from "@/lib/types";
import type { ViewName } from "@/lib/view-names";
import { COMMON_SPEEDS } from "./clip-speed";
import { INSPECTOR_TABS, type InspectorTab } from "./inspector";
import type { ThemeSwitch } from "./use-theme";

/** Words people may type for a command that its label does not contain. */
const SYNONYMS: Partial<Record<ShortcutId, string>> = {
  play: "stop start",
  split: "cut divide",
  "add-text": "write note sticker emoji words title label callout overlay",
  "add-sound": "effect sfx noise again same",
  bleep: "censor beep hide silence unbleep",
  "voice-over":
    "voiceover narration narrate commentary comment dub talk speak explain microphone audio",
  "new-clip": "create add",
  duplicate: "copy",
  delete: "remove",
  export: "render download save video",
  "set-in": "trim in point",
  "set-out": "trim out point",
  loop: "repeat",
  mute: "sound volume",
  undo: "revert back",
  "show-both": "switch split screen side by side together",
  "show-first": "switch split screen alone full",
  "show-second": "switch split screen alone full",
  "show-closer": "closer look magnify punch detail crop from here on",
  chapter: "add marker section topic bookmark timestamp here",
};
const TAB_WORDS: Record<InspectorTab, string> = {
  templates: "style preset look brand",
  captions: "subtitles text",
  text: "title headline words write font emoji sticker label note",
  frame:
    "crop reframe zoom split screen aspect face corner bubble picture in picture pip reaction gaming",
  effects: "look picture",
  sound: "volume loudness level audio mono mix voice",
  tighten:
    "cut words edit by text filler um uh pause silence dead air remove speed",
  broll:
    "images cutaway pictures photos screenshot slide insert overlay footage stock film",
  post: "write title caption hashtags description social copy publish",
};
/** The tool that a part belongs to. */
export const toolOf = (section: SectionId) =>
  section.split(".")[0] as InspectorTab;
/** Parts of the tools that somebody may look for by their names. */
const SECTIONS: [SectionId, string, string][] = [
  [
    "captions.look",
    "Caption color, size and place",
    "bigger smaller position move accent",
  ],
  [
    "captions.letters",
    "Caption font and animation",
    "typeface letters uppercase case outline entrance words on screen",
  ],
  [
    "captions.emphasis",
    "Key words and emoji in captions",
    "highlight emphasis keywords colors automatic",
  ],
  [
    "frame.aim",
    "Aim the crop by hand",
    "focus points keyframes position pan move horizontal vertical",
  ],
  ["frame.scenes", "Closer looks and changes of view", "zoom scenes list cut"],
  ["effects.look", "Color look", "filter grade lut vintage mono cinematic"],
  [
    "effects.adjust",
    "Brightness, contrast and saturation",
    "color correction vignette dark edges exposure",
  ],
  [
    "effects.behind",
    "What is behind people",
    "background room replace picture green screen",
  ],
  ["effects.motion", "Movement", "slow push punch in zoom ken burns energy"],
  ["effects.wave", "Sound wave", "audiogram waveform visualizer podcast bars"],
  ["effects.progress", "Progress bar", "line time left"],
  ["effects.brand", "Your name and logo", "handle watermark brand channel"],
  ["sound.music", "Music", "song background track soundtrack"],
  ["sound.effects", "Sound effects", "sfx library whoosh pop ding own"],
  ["sound.fades", "Fade the sound in or out", "volume beginning end"],
  ["post.cover", "Cover image", "thumbnail picture poster"],
];
/** Some parts are left out where they could not change anything. */
const isThere = (id: SectionId, project: Project, hasClip: boolean) => {
  if (id === "frame.aim") return hasCrop(project);
  if (id === "frame.scenes") return hasClip && !project.demo;
  if (id === "post.cover") return hasClip;
  if (id === "effects.behind") return !project.audioOnly;
  return id !== "captions.emphasis" || project.captionStyle !== "none";
};
/** What people may call a sound that has another name here. */
const SOUND_WORDS: Record<EffectId, string> = {
  whoosh: "swoosh transition wind fly",
  swish: "quick transition slide page turn",
  riser: "build up tension suspense uplifter",
  drumroll: "tension suspense reveal crash",
  boom: "impact bass drop hit explosion thud",
  glitch: "error digital static broken",
  pop: "bubble appear plop",
  click: "mouse button press",
  ding: "bell notification reminder",
  sparkle: "magic shine glitter chime",
  camera: "photo shutter picture snapshot",
  typing: "keyboard typewriter keys",
  clock: "tick tock timer countdown waiting",
  correct: "right answer success win yes",
  wrong: "answer buzzer fail no",
  cash: "register money kaching sale price",
  rimshot: "ba dum tss joke punchline drums",
  applause: "clapping cheer audience crowd",
  trombone: "sad fail wah loser disappointed",
  crickets: "silence awkward night",
  heartbeat: "nervous tension pulse scary",
};
const POLISH_WORDS = "finish improve auto automatic ready magic clean enhance";
const DIRECTOR_WORDS =
  "auto automatic automatically camera screen speaker closer change director recording tutorial cursor";
const FACE_WORDS =
  "auto reframe track people person speaker talking center crop smart ai";
const BACKGROUNDS: [Exclude<BehindPeople, "picture">, string, string][] = [
  [
    "blur",
    "Blur what is behind people",
    "background blurred bokeh soft defocus room portrait person",
  ],
  [
    "dark",
    "Darken what is behind people",
    "background darker dim room spotlight person",
  ],
  [
    "mono",
    "Make what is behind people black and white",
    "background gray grey colorless room person",
  ],
  [
    "color",
    "Put a color behind people",
    "background green screen chroma solid plain replace remove cut out room person",
  ],
  [
    "keep",
    "Show what is behind people as it is",
    "background room person reset normal original",
  ],
];
const SHAPES: [Aspect, string][] = [
  ["9:16", "vertical tiktok reels shorts"],
  ["4:5", "portrait instagram feed"],
  ["1:1", "square"],
  ["16:9", "landscape youtube wide"],
];

export type StudioDialog =
  | "import"
  | "record"
  | "settings"
  | "transcript"
  | "analyze"
  | "help"
  | "history"
  | "batch"
  | "reel"
  | "translate"
  | "correct"
  | "names"
  | "offline"
  | "storage";

/** What the keys for a split screen do, with the names of its views. */
const viewCommands = ([first, second]: readonly ViewName[]): Partial<
  Record<ShortcutId, string>
> => ({
  "show-both": `Show ${first.phrase} and ${second.phrase} from here on`,
  "show-first": `Show only ${first.phrase} from here on`,
  "show-second": `Show only ${second.phrase} from here on`,
});
const NEED_VIEWS = Object.keys(viewCommands([{}, {}] as ViewName[]));

const dialogCommand = (
  open: (dialog: StudioDialog) => void,
  id: StudioDialog,
  label: string,
  keywords = "",
  group = "ClipRune",
): Command => ({
  id: `dialog-${id}`,
  label,
  group,
  keywords,
  run: () => open(id),
});
type Everywhere = {
  open: (dialog: StudioDialog) => void;
  theme: ThemeSwitch;
};
const everywhere = ({ open, theme }: Everywhere): Command[] => [
  dialogCommand(open, "import", "New project", "import video upload link url"),
  dialogCommand(
    open,
    "record",
    "Record something new",
    "camera webcam screen microphone voice podcast capture film script teleprompter",
  ),
  dialogCommand(open, "settings", "AI settings", "openrouter key model"),
  dialogCommand(open, "storage", "Device storage", "space free disk delete"),
  dialogCommand(
    open,
    "offline",
    "Install ClipRune, or use it offline",
    "app desktop home screen internet connection plane travel",
  ),
  {
    id: "theme",
    label: `Switch to the ${theme.other} theme`,
    group: "ClipRune",
    keywords: "mode dark light night day colors appearance",
    run: theme.switchTheme,
  },
  dialogCommand(open, "help", "How ClipRune works", "help guide tour"),
];

/** Shows captions in the languages that they are there in. */
function languageCommands(
  project: Project,
  onLanguages: (changes: Partial<VisualSettings>) => void,
): Command[] {
  const translated = languagesIn(project);
  if (!translated.length) return [];
  const shared = {
    group: "Caption languages",
    keywords: "subtitles language translation bilingual dual second two",
  };
  const large = project.captionLanguage ?? "original";
  const all: CaptionLanguage[] = ["original", ...translated];
  return [
    ...all.map((language) => ({
      ...shared,
      id: `captions-in-${language}`,
      label:
        language === "original"
          ? "Show captions as they were said"
          : `Show captions in ${language}`,
      run: () => onLanguages(captionsIn(project, language)),
    })),
    ...all
      .filter((language) => language !== large)
      .map((language) => ({
        ...shared,
        id: `captions-below-${language}`,
        label: `Show ${language === "original" ? "what was said" : language} below the captions`,
        run: () => onLanguages({ captionSecond: language }),
      })),
    {
      ...shared,
      id: "captions-alone",
      label: "Show nothing below the captions",
      run: () => onLanguages({ captionSecond: "none" }),
    },
  ];
}

/** Everything the editor can do, for the command menu. */
export function editorCommands({
  project,
  views,
  canFind,
  run,
  open,
  onTab,
  onSection,
  onUseAll,
  onUseEach,
  onChapters,
  onUseChapters,
  onChapterTexts,
  onChapter,
  onOnlySound,
  onVideos,
  onSeparate,
  onAspect,
  styles,
  onStyle,
  onSaveStyle,
  onPolish,
  onPolishAll,
  onSuggestFraming,
  onFollowFaces,
  director,
  onBackground,
  onLettersBehind,
  onEvenLoudness,
  onRemoveNoise,
  onBleep,
  onSound,
  onSoundsByThemselves,
  onSpeed,
  onClip,
  onTranscriptTab,
  onLanguages,
  onLatin,
  onSpeakers,
  onBackup,
  onHome,
  theme,
}: Everywhere & {
  /** With the settings of the selected clip. */
  project: Project;
  /** Both views of the selected clip, if it has a split screen. */
  views?: readonly ViewName[];
  /** There are captions to search, or a video to get them from. */
  canFind: boolean;
  run: (id: ShortcutId) => void;
  onTab: (tab: InspectorTab) => void;
  /** Goes to a part of a tool. */
  onSection: (section: SectionId) => void;
  onUseAll: () => void;
  /** For projects that were made of several videos. */
  onUseEach?: () => void;
  /** Shows them, and finds some if there are none. */
  onChapters: () => void;
  /** Makes a clip of each of them. */
  onUseChapters: () => void;
  /** Absent without a selected clip that has several of them. */
  onChapterTexts?: () => void;
  /** Goes to one of them. */
  onChapter: (time: number) => void;
  /** Exports the selected clip without its picture. */
  onOnlySound?: () => void;
  /** Absent without a source that others can be added to. */
  onVideos?: () => void;
  /** Absent without a source that could have another sound. */
  onSeparate?: () => void;
  onAspect: (aspect: Aspect) => void;
  /** The templates, and what somebody saved. */
  styles: readonly Style[];
  onStyle: (style: Style) => void;
  onSaveStyle: () => void;
  /** Absent without a selected clip. */
  onPolish?: () => void;
  onPolishAll: () => void;
  /** Absent without a video, or when nothing of it is left out. */
  onSuggestFraming?: () => void;
  onFollowFaces?: () => void;
  /** Decides what is seen when. Absent without a video. */
  director?: { name: string; onDirect: () => void; onDirectAll?: () => void };
  /** Changes what is behind people. Absent where nobody could be seen. */
  onBackground?: (behindPeople: BehindPeople) => void;
  onLettersBehind?: () => void;
  onEvenLoudness: () => void;
  onRemoveNoise: () => void;
  /** Leaves out what not everybody should hear. */
  onBleep: () => void;
  /** Puts a sound where the playhead is. */
  onSound: (sound: EffectId) => void;
  /** Gives everything a sound that happens in the picture. */
  onSoundsByThemselves: () => void;
  /** Absent without a selected clip. */
  onSpeed?: (speed: number) => void;
  onClip: (clip: Clip) => void;
  onTranscriptTab: () => void;
  /** Changes which languages of captions are seen. */
  onLanguages: (changes: Partial<VisualSettings>) => void;
  /** Absent for captions without any Hindi letters. */
  onLatin?: () => void;
  onSpeakers: () => void;
  onBackup: () => void;
  onHome: () => void;
}): Command[] {
  const hasCaptions = project.cues.length > 0;
  const chapters = chaptersOf(project);
  const named = views && viewCommands(views);
  return [
    ...SHORTCUT_GROUPS.flatMap((group) =>
      group.items
        .filter(
          ({ id }) => id !== "palette" && (named || !NEED_VIEWS.includes(id)),
        )
        .map((item) => ({
          id: item.id,
          label: named?.[item.id] ?? item.label,
          group: group.title,
          keywords: SYNONYMS[item.id],
          shortcut: item.id,
          run: () => run(item.id),
        })),
    ),
    {
      id: "use-all",
      label: `Use the entire ${sourceWord(project)} as one clip${fitsOneClip(project.duration) ? "" : ", for its sound"}`,
      group: "Project",
      keywords: "whole full complete episode everything create add",
      run: onUseAll,
    },
    ...(onOnlySound
      ? [
          {
            id: "export-sound",
            label: "Export only the sound",
            group: "Project",
            keywords:
              "audio podcast episode mp3 m4a wav music save download render",
            run: onOnlySound,
          },
        ]
      : []),
    ...(onUseEach
      ? [
          {
            id: "use-each",
            label: `Make a clip of each ${sourceWord(project)}`,
            group: "Project",
            keywords: "whole full separate every single files create add",
            run: onUseEach,
          },
        ]
      : []),
    {
      id: "chapters",
      label: chapters.length ? "Show chapters" : "Find chapters",
      group: "Project",
      keywords:
        "table of contents sections timestamps topics parts outline description youtube",
      run: onChapters,
    },
    ...(chapters.length
      ? [
          {
            id: "use-chapters",
            label: "Make a clip of each chapter",
            group: "Project",
            keywords: "separate every single topic section create add",
            run: onUseChapters,
          },
        ]
      : []),
    ...(onChapterTexts
      ? [
          {
            id: "chapter-texts",
            label: "Write chapters on the picture",
            group: "Project",
            keywords: "add text titles topics labels overlay lower third",
            run: onChapterTexts,
          },
        ]
      : []),
    ...(onVideos
      ? [
          {
            id: "videos",
            label: `Add ${sourceWord(project)}s, or change their order`,
            group: "Project",
            keywords:
              "more another files footage import append insert intro outro merge join combine rearrange leave out",
            run: onVideos,
          },
        ]
      : []),
    ...(onSeparate
      ? [
          {
            id: "separate",
            label: "Use a separate recording",
            group: "Project",
            keywords:
              "sync synchronize external audio sound recorder lavalier lav wireless microphone clap replace better quality dual system",
            run: onSeparate,
          },
        ]
      : []),
    ...(onPolish
      ? [
          {
            id: "polish",
            label: "Polish this clip",
            group: "Project",
            keywords: `${POLISH_WORDS} selected`,
            run: onPolish,
          },
        ]
      : []),
    ...(project.clips.length > 1
      ? [
          {
            id: "polish-all",
            label: "Polish all clips",
            group: "Project",
            keywords: `${POLISH_WORDS} every`,
            run: onPolishAll,
          },
          dialogCommand(
            open,
            "reel",
            "Make a highlight reel",
            "best of trailer teaser compilation merge join combine clips",
            "Project",
          ),
        ]
      : []),
    dialogCommand(
      open,
      "transcript",
      hasCaptions ? "Replace the transcript" : "Add captions",
      "transcribe speech subtitles srt vtt import",
      "Project",
    ),
    ...(canFind
      ? [
          dialogCommand(
            open,
            "analyze",
            "Find clips",
            "ai suggest moments highlights auto automatic",
            "Project",
          ),
        ]
      : []),
    ...(hasCaptions
      ? [
          dialogCommand(
            open,
            "translate",
            "Translate captions",
            `languages translation bilingual dual second two subtitles ${LANGUAGES.join(" ")}`,
            "Project",
          ),
          ...languageCommands(project, onLanguages),
          ...(onLatin
            ? [
                {
                  id: "latin-letters",
                  label: "Write captions in Latin letters (Hinglish)",
                  group: "Project",
                  keywords:
                    "hindi roman romanize romanise transliterate transliteration devanagari alphabet script",
                  run: onLatin,
                },
              ]
            : []),
          dialogCommand(
            open,
            "correct",
            "Correct misheard words",
            "script text read teleprompter names spelling typos wrong mistakes captions transcript",
            "Project",
          ),
          dialogCommand(
            open,
            "names",
            "Names and terms that are always written right",
            "misheard spelling brand product jargon dictionary vocabulary glossary list",
            "Project",
          ),
          {
            id: "transcript-tab",
            label: "Edit the transcript",
            group: "Project",
            keywords: "captions words text search replace",
            run: onTranscriptTab,
          },
          {
            id: "speakers",
            label: "Say who is talking",
            group: "Project",
            keywords:
              "speaker speakers people person names colors guest host interview conversation",
            run: onSpeakers,
          },
        ]
      : []),
    ...(project.clips.length
      ? [
          dialogCommand(
            open,
            "batch",
            "Export several clips or shapes",
            "batch zip folder all formats sizes",
            "Project",
          ),
        ]
      : []),
    dialogCommand(open, "history", "AI notebook", "analysis runs", "Project"),
    {
      id: "backup",
      label: "Download a project backup",
      group: "Project",
      keywords: "save json file move device",
      run: onBackup,
    },
    ...INSPECTOR_TABS.map((tab) => ({
      id: `tab-${tab.id}`,
      label:
        tab.id === "post"
          ? "Write the post"
          : tab.id === "sound"
            ? "Sound and music"
            : `Open ${tab.label.toLowerCase()}`,
      group: "Tools",
      keywords: TAB_WORDS[tab.id],
      run: () => onTab(tab.id),
    })),
    ...SECTIONS.filter(([id]) => isThere(id, project, !!onSpeed)).map(
      ([id, label, keywords]) => ({
        ...{ id: `part-${id}`, label, group: "Tools", keywords },
        run: () => onSection(id),
      }),
    ),
    ...(onSuggestFraming
      ? [
          {
            id: "suggest-framing",
            label: "Suggest face framing",
            group: "Tools",
            keywords: `${FACE_WORDS} preview`,
            run: onSuggestFraming,
          },
        ]
      : []),
    ...(onFollowFaces
      ? [
          {
            id: "follow-faces",
            label: "Follow faces in all clips",
            group: "Tools",
            keywords: `${FACE_WORDS} every`,
            run: onFollowFaces,
          },
        ]
      : []),
    ...(director
      ? [
          {
            id: "direct",
            label: director.name,
            group: "Tools",
            keywords: DIRECTOR_WORDS,
            run: director.onDirect,
          },
          ...(director.onDirectAll
            ? [
                {
                  id: "direct-all",
                  label: `${director.name} in all clips`,
                  group: "Tools",
                  keywords: `${DIRECTOR_WORDS} every`,
                  run: director.onDirectAll,
                },
              ]
            : []),
        ]
      : []),
    ...(onBackground
      ? BACKGROUNDS.filter(
          ([kind]) => kind !== (project.behindPeople ?? "keep"),
        ).map(([kind, label, keywords]) => ({
          ...{ id: `behind-${kind}`, label, group: "Tools", keywords },
          run: () => onBackground(kind),
        }))
      : []),
    ...(onLettersBehind
      ? [
          {
            id: "letters-behind",
            label: "Put big letters behind people",
            group: "Tools",
            keywords: "text title words person head background depth",
            run: onLettersBehind,
          },
        ]
      : []),
    // The sample has no voice.
    ...(project.demo
      ? []
      : [
          {
            id: "even-loudness",
            label: "Even out loudness",
            group: "Tools",
            keywords: "volume quiet loud voice level normalize sound audio",
            run: onEvenLoudness,
          },
          {
            id: "remove-noise",
            label: "Remove background noise",
            group: "Tools",
            keywords:
              "denoise clean voice fan hiss hum street room sound audio",
            run: onRemoveNoise,
          },
        ]),
    {
      id: "bleep-words",
      label: "Bleep swear words",
      group: "Tools",
      keywords:
        "censor beep curse profanity explicit bad language names hide stars family friendly",
      run: onBleep,
    },
    {
      id: "sounds",
      label: "Sounds where something happens",
      group: "Tools",
      keywords: "auto automatic effects sfx whoosh pop transitions",
      run: onSoundsByThemselves,
    },
    ...EFFECTS.map(({ id, name }) => ({
      id: `sound-${id}`,
      label: `Add the sound “${name}” here`,
      group: "Sound effects",
      keywords: `sfx ${SOUND_WORDS[id]}`,
      run: () => onSound(id),
    })),
    ...(onSpeed
      ? COMMON_SPEEDS.map((speed) => ({
          id: `speed-${speed}`,
          label:
            speed === 1
              ? "Play this clip as fast as recorded"
              : `Play this clip at ${speedLabel(speed)} speed`,
          group: "Clip speed",
          keywords: `tempo ${speed < 1 ? "slower slow motion" : speed > 1 ? "faster quick" : "normal reset"}`,
          run: () => onSpeed(speed),
        }))
      : []),
    ...SHAPES.map(([aspect, words]) => ({
      id: `shape-${aspect}`,
      label: `Change shape to ${aspect}`,
      group: "Video shape",
      keywords: `format resize ratio ${words}`,
      run: () => onAspect(aspect),
    })),
    ...styles.map((style) => ({
      id: `template-${style.id}`,
      label: isOwnStyle(style)
        ? `Use your style ${style.name}`
        : `Use the ${style.name} template`,
      group: "Templates",
      keywords: `style ${style.description}`,
      run: () => onStyle(style),
    })),
    {
      id: "save-style",
      label: "Save this style for other videos",
      group: "Templates",
      keywords: "preset brand look keep remember default new projects",
      run: onSaveStyle,
    },
    ...project.clips.map((clip, index) => ({
      id: `clip-${clip.id}`,
      label: clip.title,
      group: "Go to clip",
      keywords: `clip ${index + 1}`,
      detail: `Clip ${index + 1} · ${formatTime(clip.start)}`,
      run: () => onClip(clip),
    })),
    ...chapters.map(({ id, time, title }, index) => ({
      id: `chapter-${id}`,
      label: nameOfChapter(title, index),
      group: "Go to chapter",
      keywords: `chapter ${index + 1}`,
      detail: formatTime(time),
      run: () => onChapter(time),
    })),
    {
      id: "home",
      label: "All projects",
      group: "ClipRune",
      keywords: "close leave dashboard home",
      run: onHome,
    },
    ...everywhere({ open, theme }),
  ];
}

/** Captions that contain the typed words, to jump straight to them. */
export function captionCommands(
  project: Project,
  query: string,
  seek: (time: number) => void,
  limit = 8,
): Command[] {
  const wanted = query.toLowerCase();
  const found: Command[] = [];
  for (const cue of project.cues) {
    const says = [cue.text, ...Object.values(cue.translated ?? {})];
    const text = says.find((text) => text.toLowerCase().includes(wanted));
    if (text === undefined) continue;
    found.push({
      id: `cue-${cue.id}`,
      label: `“${text}”`,
      group: "Transcript",
      detail: formatTime(cue.start),
      run: () => seek(cue.start),
    });
    if (found.length === limit) break;
  }
  return found;
}

export function dashboardCommands({
  projects,
  open,
  onOpen,
  onDemo,
  onShortcuts,
  theme,
}: Everywhere & {
  projects: readonly Project[];
  onOpen: (id: string) => void;
  onDemo: () => void;
  onShortcuts: () => void;
}): Command[] {
  return [
    ...everywhere({ open, theme }),
    {
      id: "sample",
      label: "Open the sample project",
      group: "ClipRune",
      keywords: "demo explore try",
      run: onDemo,
    },
    {
      id: "shortcuts",
      label: "Show keyboard shortcuts",
      group: "ClipRune",
      keywords: "keys hotkeys",
      shortcut: "shortcuts",
      run: onShortcuts,
    },
    ...projects.map((project) => ({
      id: `project-${project.id}`,
      label: project.name,
      group: "Open project",
      detail: `${project.clips.length} clips · ${formatTime(project.duration)}`,
      run: () => onOpen(project.id),
    })),
  ];
}
