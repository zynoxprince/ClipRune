import { isPlanned } from "./planned-tracks";
import type { Clip, Project, VisualSettings } from "./types";

/** What suits a recorded screen, so that nothing of it is cut off. */
const ALL_OF_IT = {
  frameMode: "fit",
  frameBackground: "blur",
} satisfies Partial<Project>;
export const SCREEN_ONLY = {
  screenOnly: true,
  ...ALL_OF_IT,
} satisfies Partial<Project>;

/** Whether a video is known to show a screen, so that nobody has to say so. */
export const hasScreen = ({
  screenOnly,
  cameraAt,
}: Pick<Project, "screenOnly" | "cameraAt">) =>
  !!screenOnly || cameraAt !== undefined;

/**
 * Shows all of a video that turns out to be a recorded screen, like of those
 * that are known from the start. What somebody has framed stays like that.
 */
export function showAllOfIt(project: Project): Project {
  if (isFramed(project)) return project;
  const { frameBackground = ALL_OF_IT.frameBackground } = project;
  const keepFilled = (clip: Clip): Clip => {
    const { appearance } = clip;
    if (!isFramed(appearance)) return clip;
    const { frameMode = "fill" } = appearance!;
    return { ...clip, appearance: { ...appearance, frameMode } };
  };
  return {
    ...project,
    ...ALL_OF_IT,
    frameBackground,
    clips: project.clips.map(keepFilled),
  };
}
/** Whether somebody has chosen what is seen. Following faces is no choice. */
const isFramed = (settings: Partial<VisualSettings> = {}) =>
  settings.frameMode !== undefined ||
  AIMS.some(([key, usual]) => (settings[key] ?? usual) !== usual) ||
  TRACKS.some((key) => settings[key]?.length && !isPlanned(settings[key]));
const AIMS = [
  ["cropX", 50],
  ["cropY", 50],
  ["cropZoom", 100],
] as const;
const TRACKS = ["cropKeyframes", "cropScenes"] as const;

/** What a recording of a screen is called in the language of a system. */
const NAMES = [
  "bildschirmaufnahme",
  "bildschirmaufzeichnung",
  "bildschirmvideo",
  "ekran kaydı",
  "enregistrement d'écran",
  "enregistrement de l'écran",
  "grabación de la pantalla",
  "grabación de pantalla",
  "gravação da tela",
  "gravação de ecrã",
  "gravação de tela",
  "gravação do ecrã",
  "nagranie ekranu",
  "registrazione dello schermo",
  "registrazione schermo",
  "schermopname",
  "skjermopptak",
  "skærmoptagelse",
  "skärminspelning",
  "запис екрана",
  "запись экрана",
  "स्क्रीन रिकॉर्डिंग",
  "录屏",
  "屏幕录制",
  "螢幕錄影",
  "螢幕錄製",
  "画面収録",
  "画面録画",
  "화면 기록",
  "화면 녹화",
];
/** Phones number them, or only say that they replay something. */
const NUMBERED = /^(screen \d{8}|rpreplay)/;
/** Somebody in front of a green screen is no screen at all. */
const IN_ENGLISH =
  /(?<!\p{L}|(green|blue|split) )screen ?(record|cast|capture)/u;

/** Whether a file is called like a recording of a screen. */
export function isScreenRecording(fileName: string): boolean {
  const name = fileName
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_-]+/g, " ")
    .replace(/[’‘`]/g, "'")
    .trim();
  return (
    NUMBERED.test(name) ||
    IN_ENGLISH.test(name) ||
    NAMES.some((words) => name.includes(words))
  );
}
