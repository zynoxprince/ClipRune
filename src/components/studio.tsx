"use client";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Film,
  LoaderCircle,
  Play,
  Scissors,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import {
  type Project,
  type AnalysisRun,
  type Broll,
  type CaptionLanguage,
  type Clip,
  type ClipWords,
  type ClipSound,
  type Cue,
  type PostCopy,
  type SpeakerInfo,
  type Scene,
  type TextOverlay,
  type TranslationRun,
  type VisualSettings,
  revise,
  sourceWord,
  uid,
} from "@/lib/types";
import {
  deleteProject,
  attachProjectMedia,
  persistAnalysisRun,
  listProjects,
  loadProject,
  saveProject,
} from "@/lib/storage";
import {
  encodedProjectBytes,
  parseProjectBackup,
  projectBackupError,
  serializeProjectBackup,
} from "@/lib/project-backup";
import {
  getProjectSession,
  ProjectConflictError,
  ProjectSessionSupersededError,
} from "@/lib/project-session";
import { ProjectConflictNotice } from "./project-conflict-notice";
import { demoProject } from "@/lib/demo";
import { tellOutside } from "@/lib/done-notice";
import { reach } from "@/lib/connection";
import {
  fileKind,
  isVideo,
  mayBeHeard,
  RECORDED_FILES,
  soundsApart,
  VIDEO_FILES,
} from "@/lib/dropped-file";
import { download, safeName } from "@/lib/media";
import { Dialog } from "./dialog";
import { ImportDialog, type Refusal } from "./import-dialog";
import { CLIP_LIMIT, JoinDialog, type Joined } from "./join-dialog";
import { counted } from "./join-list";
import { RecordDialog } from "./record-dialog";
import { SettingsDialog, type Settings } from "./settings";
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_IMAGE_QUALITY,
  DEFAULT_TEXT_MODEL,
  MODEL_ID_PATTERN,
  getImageModel,
  getImageQuality,
} from "@/lib/ai-models";
import { Toast, type Notice } from "./toast";
import { TranscriptDialog } from "./transcript-dialog";
import {
  TranscriptionFailure,
  TranscriptionStatus,
} from "./transcription-status";
import {
  DEFAULT_TRANSCRIPTION_MODEL,
  getTranscriptionModel,
  localSpeechModel,
  SPOKEN_LANGUAGES,
  type TranscriptionModelId,
} from "@/lib/speech-models";
import { chapterStops, clipOfEachChapter } from "@/lib/chapters";
import {
  duplicateClip,
  notThereYet,
  resizeClip,
  splitClip,
} from "@/lib/clip-edits";
import {
  clipIn,
  draftLanguage,
  languagesIn,
  shownLanguage,
  withWords,
} from "@/lib/clip-languages";
import {
  correctChapters,
  correctClips,
  correctTranslations,
} from "@/lib/correct-clips";
import type { LanguageName } from "@/lib/languages";
import { withOriginals } from "@/lib/translation";
import { countOf } from "@/lib/translate-clips";
import { showTranslation, withoutTranslation } from "@/lib/translation-edits";
import type { Captions } from "@/lib/correct-captions";
import { readNames } from "@/lib/known-names";
import { hasHindiLetters, keepLatinHindi, wantsLatinHindi } from "@/lib/hindi";
import { idiomOf } from "@/lib/idiom";
import { withNames } from "@/lib/name-captions";
import {
  heardIn,
  knowsPauses,
  outputDuration,
  speedLabel,
  speedOf,
  withSpeed,
} from "@/lib/cuts";
import {
  continuesEdit,
  editSignature,
  selectionAfter,
  stepTo,
  withinReach,
  type EditMark,
  type HistoryEntry,
} from "@/lib/edit-history";
import { FRAME_STEP, LARGE_STEP, SMALL_STEP } from "@/lib/shortcuts";
import { openSection, type SectionId } from "@/lib/open-sections";
import type { ShortcutId } from "@/lib/shortcuts";
import { MAX_SPEECH_BYTES as MAX_IMPORT_BYTES } from "@/lib/speech-limits";
import {
  aiEmphasis,
  applyEmphasis,
  emphasizeNew,
  fillEmphasis,
  heuristicEmphasis,
  showsEmphasis,
} from "@/lib/emphasis";
import {
  DEFAULT_FINDER,
  isShort,
  parseFinder,
  serializeFinder,
  type FinderOptions,
  type FinderPlace,
} from "@/lib/clip-finder";
import type { ExportKind } from "@/lib/export-choices";
import { fitsOneClip } from "@/lib/export-settings";
import { clipOfAll, recordedProject } from "@/lib/recorded-project";
import type { Take } from "@/lib/recording-session";
import { removeRecording } from "@/lib/recording-store";
import { finishClips } from "@/lib/finish-clips";
import type { Between } from "@/lib/transitions";
import { makeReel, type ReelPart } from "@/lib/highlight-reel";
import { suggestClips, takenMoments } from "@/lib/local-suggestions";
import {
  momentAfter,
  movesBack,
  movesFor,
  type Arrangement,
  type Moves,
  type Newcomer,
  type Range,
} from "@/lib/moves";
import type { VoiceOver } from "@/lib/overdub";
import { clipOfEach, partRanges, rangeAt, titleOf } from "@/lib/parts";
import { peopleIn } from "@/lib/people";
import { screenIn } from "@/lib/screen";
import { HAPPENINGS } from "@/lib/sound-settings";
import { addCaptions } from "@/lib/added-captions";
import {
  describeMissing,
  isFileWithAll,
  nameAdded,
  plainFileName,
  withoutAdded,
  withSeparateSound,
} from "@/lib/added-sound";
import { listenedTo } from "@/lib/excerpts";
import { replaceCaptions, speakersIn } from "@/lib/speakers";
import { overdubbed } from "@/lib/talked-over";
import {
  followProject,
  isAim,
  isReshaped,
  keepAims,
  swapViews,
} from "@/lib/reframe";
import { scenesOf, withScenes } from "@/lib/scenes";
import type { Style } from "@/lib/style-templates";
import { startingStyle, startWith } from "@/lib/starting-style";
import { workTitle } from "@/lib/tab-title";
import { formatTime } from "@/lib/transcript";
import type { Hidden } from "@/lib/bleep-times";
import { deleteProjectBrollImages } from "@/lib/broll-store";
import { momentOf, sortCutaways } from "@/lib/cutaways";
import { momentOfText } from "@/lib/text-overlays";
import { loadLogo } from "@/lib/logo";
import { loadArtwork } from "@/lib/artwork";
import { canShowPeople, loadBehindPicture } from "@/lib/behind-people";
import { onCutoutProblem } from "@/lib/cutout-state";
import {
  filesOf,
  joinAgain,
  joinedProject,
  type Becoming,
} from "@/lib/joined-project";
import { describeChange, nameStretches } from "@/lib/project-videos";
import { rearranged, type NewcomersAs } from "@/lib/rearrange";
import {
  importedProject,
  readSourceFile,
  type SourceFile,
} from "@/lib/source-file";
import { keepCovers } from "@/lib/cover-store";
import { ExportDialog } from "./export-dialog";
import { OfflineDialog } from "./offline-dialog";
import { StorageDialog } from "./storage-dialog";
import { Inspector, type InspectorTab, type StyleScope } from "./inspector";
import { FaceFramingDialog } from "./face-framing-dialog";
import { useFaceFraming } from "./use-face-framing";
import { useDecodedPictures } from "./use-decoded-pictures";
import { useCameraWork } from "./use-camera-work";
import { useChapters } from "./use-chapters";
import { useListening } from "./use-listening";
import { useMusic } from "./use-music";
import { usePauses } from "./use-pauses";
import { usePolish } from "./use-polish";
import { describePreparation, usePreparing } from "./use-preparing";
import { useStyles } from "./use-styles";
import { useSound, useSoundPlayer } from "./use-sound";
import { useSounds } from "./use-sounds";
import { usePosts } from "./use-posts";
import { PLAYBACK_SPEEDS, usePlayback } from "./use-playback";
import { useScrollPlaces } from "./use-scroll-places";
import { useScenes } from "./use-scenes";
import { TITLE, useTexts } from "./use-texts";
import { bleepKey, useBleeps } from "./use-bleeps";
import { useBroll } from "./use-broll";
import { useOffline } from "./use-device";
import { useFileDrop, usePicturePaste } from "./use-file-drop";
import { useOpenedFiles } from "./use-opened-files";
import { useShortcuts } from "./use-shortcuts";
import {
  useTranscription,
  type HeardCaptions,
  type Transcribed,
} from "./use-transcription";
import { useWakeLock } from "./use-wake-lock";
import { useVoicePreview } from "./use-voice-over";
import { VideosDialog } from "./videos-dialog";
import { VoiceDialog } from "./voice-dialog";
import { useWorkTitle } from "./use-work-title";
import { CommandPalette } from "./command-palette";
import { HelpDialog, ShortcutsDialog } from "./help-dialogs";
import { cannotDirect, hasTwoViews, planAgain } from "@/lib/direct-views";
import { cannotFollow, describeSearch } from "@/lib/follow-faces";
import { movingPoints } from "@/lib/split-view";
import { viewNames } from "@/lib/view-names";
import { EditorTimeline, type TimelineHandle } from "./editor-timeline";
import { EditorHeader } from "./editor-header";
import type { TextId, WrittenTexts } from "./preview-handles";
import { PreviewPanel } from "./preview-panel";
import { SeparateDialog } from "./separate-dialog";
import { UndoRedo } from "./undo-redo";
import { useTheme } from "./use-theme";
import {
  captionCommands,
  dashboardCommands,
  editorCommands,
  toolOf,
  type StudioDialog,
} from "./studio-commands";
import type { Waveform } from "@/lib/waveform";
import { ClipPanel, type ClipPanelTab } from "./clip-panel";
import { CAPTION_SPEAKERS_ID } from "./caption-speakers";
import { goOnAt } from "./go-on-at";
import { showSection } from "./section";
import { SPEAKERS_ID } from "./speaker-list";
import { Dashboard } from "./dashboard";
import {
  applyAppearance,
  movementIn,
  ownSettings,
  projectForClip,
  styleOnly,
  type SettingsKind,
} from "@/lib/appearance";
import { applyStyle, changeShape } from "@/lib/text-sizes";
import {
  PROJECT_LIMITS,
  projectLimitError,
  transcriptLimitError,
} from "@/lib/project-limits";
import { BatchExportDialog } from "./batch-export-dialog";
import { FindClipsDialog } from "./find-clips-dialog";
import { ReelDialog } from "./reel-dialog";
import type { SpeechChoice } from "./speech-options";
import { CorrectDialog, type Correction } from "./correct-dialog";
import { alsoInClips, useCorrections, type Corrected } from "./use-corrections";
import { TranslationDialog, type Translated } from "./translation-dialog";
import { TRANSCRIPT_LANGUAGE_ID } from "./transcript-language";
import { AnalysisHistory } from "./analysis-history";
import { directorName } from "./view-director";
/** A moment, if a clip shows it. Otherwise that where the clip begins. */
const momentWithin = (clip: Clip | undefined, moment?: number) =>
  clip && !(moment !== undefined && moment >= clip.start && moment < clip.end)
    ? clip.start
    : (moment ?? 0);
/** It is the same dialog, which begins with a file or with the sound. */
const isAboutCaptions = (modal: string | null) =>
  modal === "transcript" || modal === "listen";
/** Seconds of a source that ClipRune listens to without being asked. */
const QUICK_TO_HEAR = 30 * 60;
const misheard = (count: number) =>
  count === 1 ? "one misheard word" : `${count} misheard words`;
/** The tools for what somebody clicks on the picture. */
const TOOL_OF: Record<TextId, InspectorTab> = {
  headline: "text",
  caption: "captions",
  wave: "effects",
};
const SECTION_OF: Partial<Record<TextId, SectionId>> = {
  caption: "captions.look",
  wave: "effects.wave",
};

/** A project that has just been made of a file. */
type Begun = {
  id: string;
  /** This device has room for it. */
  saved: boolean;
  /** It is what somebody sees now. */
  isOpen: boolean;
};

export function Studio() {
  const theme = useTheme();
  const offline = useOffline();
  const [projects, setProjects] = useState<Project[]>([]),
    [project, setProject] = useState<Project | null>(null),
    [ready, setReady] = useState(false);
  const [modal, setModal] = useState<
      | StudioDialog
      | "listen"
      | "several"
      | "videos"
      | "voice"
      | "separate"
      | "export"
      | "shortcuts"
      | "palette"
      | "framing"
      | null
    >(null),
    [settings, setSettings] = useState<Settings>({
      key: "",
      model: DEFAULT_TEXT_MODEL,
      imageModel: DEFAULT_IMAGE_MODEL,
      imageQuality: DEFAULT_IMAGE_QUALITY,
    });
  const [batchClip, setBatchClip] = useState<string>();
  /** Somebody only wants to have captions, for all of a short video. */
  const asOneClip = useRef(false);
  /** The next export begins with a file that has no picture. */
  const [onlySound, setOnlySound] = useState(false);
  const [toast, setToast] = useState<Notice | null>(null),
    [busy, setBusy] = useState(false),
    /** Files that somebody wants to have in one project. */
    [several, setSeveral] = useState<readonly File[]>([]),
    /** A video or recording is being read and stored for this project. */
    /** A source is on its way: a file, or a copy of what is there already. */
    [attaching, setAttaching] = useState<"file" | "copy">(),
    /** Why the last thing that somebody has brought could not be opened. */
    [refusal, setRefusal] = useState<Refusal>(),
    [sourceUrl, setSourceUrl] = useState<string>(),
    [media, setMedia] = useState<Blob>();
  const [selectedId, setSelectedId] = useState<string | null>(null),
    [tab, setTab] = useState<ClipPanelTab>("clips"),
    /** Those who talk are listed above the transcript. */
    [listsSpeakers, setListsSpeakers] = useState(false),
    [inspector, setInspector] = useState<InspectorTab>("captions"),
    // Phones show one editor pane at a time; wider screens ignore this.
    [mobilePane, setMobilePane] = useState<"clips" | "preview" | "style">(
      "preview",
    );
  useScrollPlaces(project?.id ?? "", mobilePane);
  const [styleScope, setStyleScope] = useState<StyleScope>("all");
  /** The language of the transcript, also if nobody has written in it yet. */
  const [transcriptIn, setTranscriptIn] = useState<{
    language: CaptionLanguage;
    isNew?: boolean;
  }>({ language: "original" });
  /** The one that somebody wants to have more captions in. */
  const [translateInto, setTranslateInto] = useState<LanguageName>();
  /** Whoever adds a key wants to go on with what needed it. */
  const [afterSettings, setAfterSettings] = useState<StudioDialog | null>(null);
  // Selected by the app because the chosen clip is gone. Style changes meant
  // for that clip must not land on this one, so they apply to all clips until
  // somebody picks a clip again.
  const [standIn, setStandIn] = useState(false);
  const scope = standIn ? "all" : styleScope;
  const [activeAnalysisId, setActiveAnalysisId] = useState<string>();
  const [conflictId, setConflictId] = useState<string>();
  const [deleteRevision, setDeleteRevision] = useState<number>();
  const editorEpoch = useRef(0);
  const [editorVersion, setEditorVersion] = useState(0);
  const [mediaFrame, setMediaFrame] = useState(0);
  const [saveState, setSaveState] = useState("Saved on this device"),
    [deleteId, setDeleteId] = useState<string | null>(null);
  // Clips are looked for as soon as the captions are there.
  const [findsNext, setFindsNext] = useState(false),
    [speechLanguage, setSpeechLanguage] = useState("english"),
    [latinHindi, setLatinHindi] = useState(false),
    [speechModel, setSpeechModel] = useState<TranscriptionModelId>(
      DEFAULT_TRANSCRIPTION_MODEL,
    ),
    [analyzing, setAnalyzing] = useState(false),
    [analysisError, setAnalysisError] = useState("");
  const [finder, setFinder] = useState(DEFAULT_FINDER);
  const [history, setHistory] = useState<HistoryEntry[]>([]),
    [future, setFuture] = useState<HistoryEntry[]>([]);
  const lastEdit = useRef<EditMark | null>(null);
  const timelineRef = useRef<TimelineHandle>(null),
    screenRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null),
    analysisController = useRef<AbortController | null>(null),
    relinkRef = useRef<HTMLInputElement>(null);
  /** Counts searches for clips, so a closed dialog leaves nothing to happen. */
  const finderRun = useRef(0);
  const projectRef = useRef<Project | null>(null);
  const generationReservations = useRef(new Map<string, number>());
  const pendingMedia = useRef<Promise<void> | null>(null);
  const mediaRef = useRef<Blob | undefined>(undefined);
  const mediaNeedsSave = useRef(false);
  const navigationVersion = useRef(0);
  const setSourceMedia = useCallback((blob: Blob | undefined) => {
    mediaRef.current = blob;
    setMedia(blob);
  }, []);
  const replaceProject = useCallback((next: Project | null) => {
    projectRef.current = next;
    setProject(next);
  }, []);
  const unsaved = useRef(false);
  /** Show a changed project; the autosave below picks it up. */
  const commit = useCallback(
    (next: Project) => {
      unsaved.current = true;
      setSaveState("Saving…");
      replaceProject(next);
    },
    [replaceProject],
  );
  const selected = project?.clips.find((c) => c.id === selectedId);
  // One that is gone again, such as by undoing it, is not shown anymore.
  const transcriptLanguage =
    transcriptIn.isNew ||
    (project &&
      languagesIn(project).some(
        (language) => language === transcriptIn.language,
      ))
      ? transcriptIn.language
      : "original";
  const canFind = !!project?.cues.length || !!media;
  const anyPartFits =
    !!project?.parts &&
    partRanges(project).some(({ start, end }) =>
      fitsOneClip(end - start, project),
    );
  const [emphasisBusy, setEmphasisBusy] = useState(false);
  const [linkProgress, setLinkProgress] = useState<{
    loaded: number;
    total?: number;
  } | null>(null);
  const linkController = useRef<AbortController | null>(null);
  /** Files on their way into a project. Whoever drops one can see it wait. */
  const importing = usePreparing(() => setModal((open) => open ?? "import"));
  /** Those of a project that has none here. They can be attached again. */
  const reattaching = usePreparing();
  // A cutaway that is dragged is shown where it will be, but not saved yet.
  const [movedBroll, setMovedBroll] = useState<Broll[] | null>(null);
  const shownProject = useMemo(
    () => project && (movedBroll ? { ...project, broll: movedBroll } : project),
    [project, movedBroll],
  );
  // The same for when something else is seen, like a closer look.
  const [movedScenes, setMovedScenes] = useState<Scene[] | null>(null);
  const styledProject = shownProject
    ? projectForClip(shownProject, selected)
    : null;
  const visualProject =
    styledProject && movedScenes
      ? { ...styledProject, ...withScenes(styledProject, movedScenes) }
      : styledProject;
  // The same for a text, and for a sound.
  const [movedTexts, setMovedTexts] = useState<TextOverlay[] | null>(null);
  const [movedSounds, setMovedSounds] = useState<ClipSound[] | null>(null);
  const shownClip = useMemo(
    () =>
      selected &&
      (movedTexts || movedSounds
        ? {
            ...selected,
            ...(movedTexts && { texts: movedTexts }),
            ...(movedSounds && { sounds: movedSounds }),
          }
        : selected),
    [selected, movedTexts, movedSounds],
  );
  const notify = useCallback(
    (message: string, undo?: string, offer?: Notice["offer"]) =>
      setToast({ message, undo, offer }),
    [],
  );
  const dismissToast = useCallback(
    (notice: Notice) =>
      setToast((current) => (current === notice ? null : current)),
    [],
  );
  /** What is offered about a project means nothing once it is closed. */
  const withdrawOffers = useCallback(
    () =>
      setToast((current) => (current?.undo || current?.offer ? null : current)),
    [],
  );
  const inDialog = useRef(false);
  useEffect(() => {
    inDialog.current = modal !== null;
  }, [modal]);
  /** Says why something cannot be opened. Nobody sees what is behind a dialog. */
  function refuse(what: Refusal["what"], reason: string) {
    if (inDialog.current) setRefusal({ what, reason });
    else notify(reason);
  }
  function closeImport() {
    linkController.current?.abort();
    importing.cancel();
    setRefusal(undefined);
    setModal(null);
  }
  const toldOffline = useRef(false);
  useEffect(() => {
    // Connections can come and go many times. Knowing it once is enough.
    if (!offline || toldOffline.current) return;
    toldOffline.current = true;
    notify("You are offline. Everything on this device goes on working.");
  }, [offline, notify]);
  const player = useSoundPlayer();
  const voice = useVoicePreview(player, project, selected);
  const playback = usePlayback({
    project,
    clip: selected,
    videoRef,
    sound: voice.player,
    onBlocked: useCallback(
      () =>
        notify(
          "Playback could not start. Check that the source file is attached.",
        ),
      [notify],
    ),
  });
  const { time, playing, seek, stop: stopPlayback, show: showTime } = playback;
  const { artwork, audioOnly } = project ?? {};
  useEffect(() => {
    loadArtwork({ artwork, audioOnly }).catch((error: Error) =>
      notify(error.message),
    );
  }, [artwork, audioOnly, notify]);
  useDecodedPictures(project, "logo", loadLogo, notify);
  useDecodedPictures(project, "behindPicture", loadBehindPicture, notify);
  useEffect(
    () =>
      onCutoutProblem((problem, retry) =>
        notify(
          problem,
          undefined,
          retry && { label: "Try again", accept: retry },
        ),
      ),
    [notify],
  );
  const reportStorageError = useCallback(
    (error: unknown, id: string, fallback: string) => {
      if (error instanceof ProjectSessionSupersededError) return;
      const conflict =
        error instanceof ProjectConflictError ||
        getProjectSession(id).blockedError;
      if (projectRef.current?.id === id) {
        unsaved.current = true;
        setSaveState(conflict ? "Changes in another tab" : "Save failed");
        if (conflict) setConflictId(id);
      }
      notify(
        conflict
          ? "This project changed in another tab. Back up your edits before loading the saved version."
          : fallback,
      );
    },
    [notify],
  );
  const reservedBytes = useCallback((except?: string) => {
    let total = 0;
    for (const [id, bytes] of generationReservations.current)
      if (id !== except) total += bytes;
    return total;
  }, []);
  const mutationError = useCallback(
    (next: Project, except?: string) => {
      const limitError = projectLimitError(next);
      if (limitError) return limitError;
      const current = projectRef.current;
      // Old browser projects may predate the byte budget. Permit reductions so
      // they can be repaired without silently dropping any existing work.
      if (
        !reservedBytes(except) &&
        current?.id === next.id &&
        encodedProjectBytes(next) < encodedProjectBytes(current)
      )
        return;
      return projectBackupError(next, reservedBytes(except));
    },
    [reservedBytes],
  );
  const reserveGeneration = useCallback(
    (id: string, bytes: number) => {
      const current = projectRef.current;
      if (!current) throw new Error("Open a project before starting AI work.");
      getProjectSession(current.id).assertWritable();
      const error = projectBackupError(current, reservedBytes(id) + bytes);
      if (error) throw new Error(error);
      generationReservations.current.set(id, bytes);
    },
    [reservedBytes],
  );
  const releaseGeneration = useCallback((id: string) => {
    generationReservations.current.delete(id);
  }, []);
  /** Where a project opens: at its clips, or at what it takes to get some. */
  const showBeginning = useCallback(
    ({ clips }: Project) => {
      setSelectedId(clips[0]?.id ?? null);
      showTime(clips[0]?.start ?? 0);
      setTab(clips.length ? "clips" : "transcript");
      setMobilePane(clips.length ? "preview" : "clips");
    },
    [showTime],
  );
  useEffect(() => {
    let mounted = true;
    const initialEpoch = editorEpoch.current;
    const initialNavigation = navigationVersion.current;
    listProjects()
      .then(async (items) => {
        if (mounted && editorEpoch.current === initialEpoch) setProjects(items);
        try {
          const speech = localStorage.getItem("cliprune:speech-model");
          if (mounted && speech) setSpeechModel(getTranscriptionModel(speech));
          const spoken = localStorage.getItem("cliprune:spoken-language");
          if (mounted && spoken && SPOKEN_LANGUAGES.includes(spoken))
            setSpeechLanguage(spoken);
          if (mounted) setLatinHindi(wantsLatinHindi());
          if (mounted)
            setFinder(parseFinder(localStorage.getItem("cliprune:finder")));
          const downloader = localStorage.getItem("cliprune:downloader");
          if (mounted && downloader)
            setSettings((previous) => ({ ...previous, downloader }));
          const model = localStorage.getItem("cliprune:model");
          if (mounted && model && MODEL_ID_PATTERN.test(model))
            setSettings((previous) => ({ ...previous, model }));
          const imageModel = localStorage.getItem("cliprune:image-model");
          const imageQuality = localStorage.getItem("cliprune:image-quality");
          if (mounted && (imageModel || imageQuality))
            setSettings((previous) => ({
              ...previous,
              imageModel: getImageModel(imageModel ?? previous.imageModel).id,
              imageQuality: getImageQuality(
                imageQuality ?? previous.imageQuality,
              ),
            }));
        } catch {
          /* Model preferences are optional when storage is unavailable or stale. */
        }
        const id = new URL(window.location.href).searchParams.get("project");
        if (id)
          await loadProject(id)
            .then(async (stored) => {
              if (
                !mounted ||
                editorEpoch.current !== initialEpoch ||
                navigationVersion.current !== initialNavigation
              )
                return;
              if (!stored) {
                notify(
                  "This project is not saved in this browser. Restore its backup to open it here.",
                );
                return;
              }
              await getProjectSession(id).adoptRevision(stored.revision);
              if (
                !mounted ||
                editorEpoch.current !== initialEpoch ||
                navigationVersion.current !== initialNavigation
              )
                return;
              replaceProject(stored.project);
              setSourceMedia(stored.media);
              setSourceUrl(
                stored.media ? URL.createObjectURL(stored.media) : undefined,
              );
              showBeginning(stored.project);
              if (new URL(window.location.href).searchParams.has("run"))
                setModal("history");
              else if (
                new URL(window.location.href).searchParams.has("translation")
              )
                setModal("translate");
            })
            .catch(() => notify("Could not restore this project."));
      })
      .catch(() =>
        notify(
          "Browser storage is unavailable. Projects cannot be saved in this session.",
        ),
      )
      .finally(() => {
        if (mounted) setReady(true);
      });
    return () => {
      mounted = false;
    };
  }, [notify, replaceProject, setSourceMedia, showBeginning]);
  useEffect(() => {
    if (
      !project ||
      !unsaved.current ||
      getProjectSession(project.id).blockedError
    )
      return;
    const timer = setTimeout(async () => {
      await pendingMedia.current;
      if (projectRef.current !== project) return;
      setSaveState("Saving…");
      const source = mediaNeedsSave.current ? mediaRef.current : undefined;
      saveProject(revise(project, {}), source)
        .then(() => {
          if (source && mediaRef.current === source)
            mediaNeedsSave.current = false;
          if (projectRef.current === project) {
            unsaved.current = false;
            setSaveState("Saved on this device");
          }
        })
        .catch((error) =>
          reportStorageError(
            error,
            project.id,
            "Storage is full or unavailable. Download a project backup to keep your edits.",
          ),
        );
    }, 500);
    return () => clearTimeout(timer);
  }, [project, reportStorageError]);
  useEffect(() => {
    const protectEdits = (event: BeforeUnloadEvent) => {
      if (!unsaved.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protectEdits);
    return () => window.removeEventListener("beforeunload", protectEdits);
  }, []);
  useEffect(
    () => () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    },
    [sourceUrl],
  );
  useEffect(() => () => analysisController.current?.abort(), []);
  const update = useCallback(
    (changes: Partial<Project>) => {
      const current = projectRef.current;
      if (!current) return false;
      const next = revise(current, changes);
      const error = mutationError(next);
      if (error) {
        notify(error);
        return false;
      }
      // One drag, or one burst of typing, is one step back.
      const signature = editSignature(current, next);
      const at = performance.now();
      if (!continuesEdit(lastEdit.current, signature, at))
        setHistory((h) => [...h.slice(-39), { project: current, selectedId }]);
      lastEdit.current = signature ? { signature, at } : null;
      setFuture([]);
      // The offer only ever takes back the latest change.
      setToast((current) =>
        !current?.undo
          ? current
          : current.offer
            ? { ...current, undo: undefined }
            : null,
      );
      commit(next);
      return true;
    },
    [commit, notify, mutationError, selectedId],
  );
  /** Shows a tool, with the part of it that somebody has come for. */
  function showTool(tool: InspectorTab, section?: SectionId) {
    if (section) openSection(section);
    setInspector(tool);
    // Phones show the tools in place of the picture.
    setMobilePane("style");
  }
  /** Goes to a part of a tool, for whoever has asked for it by its name. */
  function goToSection(section: SectionId) {
    setInspector(toolOf(section));
    setMobilePane("style");
    showSection(section);
  }
  /** Shows another list, but takes nobody away from what they write. */
  function turnTo(tab: ClipPanelTab) {
    const field = document.activeElement;
    if (!field?.matches(".content-panel :is(input, textarea)")) setTab(tab);
  }
  function showTranscript() {
    setTab("transcript");
    setMobilePane("clips");
  }
  function showSpeakers() {
    setListsSpeakers(true);
    showTranscript();
    goOnAt(SPEAKERS_ID);
  }
  function leaveSettings() {
    setModal(afterSettings);
    setAfterSettings(null);
  }
  function changeScope(next: StyleScope) {
    setStyleScope(next);
    setStandIn(false);
  }
  const dismissFraming = useCallback(() => {
    setModal((current) => (current === "framing" ? null : current));
  }, []);
  // Who is to be seen when only has to be found out once for each video.
  const { width, height, duration, demo, cameraAt } = project ?? {};
  const film = useMemo(
    () =>
      media && width && height && duration && !demo && !audioOnly
        ? { source: media, width, height, duration }
        : undefined,
    [media, width, height, duration, demo, audioOnly],
  );
  const people = useMemo(() => film && peopleIn(film), [film]);
  // The same goes for what happens in it, or on a screen next to a camera.
  const screen = useMemo(
    () => film && screenIn({ ...film, cameraAt }),
    [film, cameraAt],
  );
  const seen = useMemo(() => ({ people, screen }), [people, screen]);
  const listening = useListening({
    media,
    projectId: project?.id,
    duration: project?.duration ?? 0,
    onHeard: storeWaveform,
  });
  const pauses = usePauses({ projectRef, listening, update: updateAlone });
  const transcription = useTranscription({
    projectRef,
    sourceRef: mediaRef,
    editorEpoch,
    media,
    apiKey: settings.key,
    notify,
    onCaptions: importCues,
    onNothingSaid: rememberSilence,
    onWaveform: storeWaveform,
  });
  const { busy: transcribing, problem: transcriptionProblem } = transcription;
  const cameraWork = useCameraWork({
    projectRef,
    people,
    screen,
    update: updateAlone,
    notify,
  });
  const search = cameraWork.search && {
    ...cameraWork.search,
    onStop: cameraWork.stop,
  };
  /** The new project of somebody who has just recorded something to look at. */
  const [unframed, setUnframed] = useState<{ id: string; views: boolean }>();
  const frameRecording = useEffectEvent(() => {
    setUnframed(undefined);
    cameraWork.assist(project?.clips.map(({ id }) => id) ?? [], {
      faces: true,
      views: !!unframed?.views,
    });
  });
  const hasUnframed = !!people && !!unframed && unframed.id === project?.id;
  useEffect(() => {
    if (!hasUnframed) return;
    const timer = setTimeout(() => frameRecording());
    return () => clearTimeout(timer);
  }, [hasUnframed]);
  const chapters = useChapters({
    projectRef,
    projectId: project?.id,
    apiKey: settings.key,
    model: settings.model,
    now: playback.now,
    update,
    updateAlone,
    notify,
  });
  /** Somebody waits for what is heard. */
  const isListening = transcribing || (listening.busy && !listening.canWait);
  useWakeLock(isListening || !!search);
  useWorkTitle(
    transcribing
      ? workTitle("Transcribing", transcription.status)
      : analyzing
        ? "Finding clips"
        : chapters.busy
          ? "Finding chapters"
          : search &&
            workTitle(
              search.what === "screen"
                ? "Watching the screen"
                : "Looking for faces",
              describeSearch(search),
            ),
  );
  const library = useMusic();
  const styles = useStyles(notify);
  const posts = usePosts({
    projectRef,
    projectId: project?.id,
    apiKey: settings.key,
    model: settings.model,
    notify,
    onPosts: savePosts,
  });
  function showChapters() {
    setTab("chapters");
    setMobilePane("clips");
  }
  /** Shows the chapter that begins somewhere, to change what it is called. */
  function writeChapter(id: string) {
    const chapter = project?.chapters?.find((chapter) => chapter.id === id);
    if (chapter) seek(chapter.time);
    showChapters();
    chapters.open(id);
  }
  function savePosts(
    written: ReadonlyMap<string, PostCopy>,
    language: CaptionLanguage,
  ) {
    const current = projectRef.current;
    if (!current) return false;
    const clips = current.clips.map((clip) => {
      const post = written.get(clip.id);
      return post ? withWords(clip, { post }, language) : clip;
    });
    return updateAlone({ clips });
  }
  /** One step back, apart from typing or dragging before and after it. */
  function updateAlone(changes: Partial<Project>) {
    lastEdit.current = null;
    const done = update(changes);
    lastEdit.current = null;
    return done;
  }
  const faceFraming = useFaceFraming({
    project,
    clip: selected,
    people,
    onDismiss: dismissFraming,
    onNotice: notify,
    onApply: (clipId, { changes, points }) => {
      const current = projectRef.current;
      if (!current)
        throw new Error("Open the source project before applying framing.");
      getProjectSession(current.id).assertWritable();
      const next = applyAppearance(current, changes, clipId);
      const error = mutationError(next);
      if (error) throw new Error(error);
      if (!update({ clips: next.clips }))
        throw new Error("Could not apply the proposed focus points.");
      // The only clip there is has nothing to be told apart from.
      if (current.clips.length > 1) changeScope("clip");
      setInspector("frame");
      notify(
        `Applied ${points.length} focus points to this clip. Undo restores its previous framing.`,
      );
    },
  });
  /** Other videos sound different, so what was known about that is gone. */
  const [unheard, setUnheard] = useState<Blob>();
  const [talking, setTalking] = useState(false);
  const listenAgain = useEffectEvent(() => {
    void listening.start({ canWait: true });
  });
  /** Everybody wants to see its sound, and that only takes some seconds. */
  const isQuickToHear =
    !!media &&
    !!project &&
    !project.waveform &&
    !attaching &&
    project.duration <= QUICK_TO_HEAR &&
    navigator.hardwareConcurrency >= 4;
  const isForgotten =
    !!unheard && unheard === media && !project?.waveform?.loudness;
  // Whenever nothing else is going on, until it is known.
  const isUnheard =
    (isForgotten || isQuickToHear) &&
    !listening.busy &&
    !listening.failure &&
    !talking &&
    !transcribing &&
    !search &&
    !faceFraming.session?.busy;
  useEffect(() => {
    if (!isUnheard) return;
    // The studio shows its pictures first.
    const timer = setTimeout(() => listenAgain(), 800);
    return () => clearTimeout(timer);
  }, [isUnheard, media]);
  // Whoever talks needs a device that has nothing else to do.
  const makeRoom = useEffectEvent(() => void listening.givesWay());
  useEffect(() => {
    if (talking) makeRoom();
  }, [talking]);
  const pictures = useBroll({
    project,
    projectRef,
    clip: selected,
    time,
    settings,
    now: playback.now,
    update,
    notify,
    onAdded: (item) => {
      showTool("broll");
      stopPlayback();
      seek(momentOf(item, item.start));
    },
  });
  const pictureFrame = mediaFrame + pictures.version;
  const texts = useTexts({
    projectRef,
    clipId: selected?.id,
    now: playback.now,
    update,
    notify,
    onAdded: (item, clip) => {
      showTool("text");
      stopPlayback();
      seek(momentOfText(item, playback.now(), clip));
    },
  });
  const scenes = useScenes({
    projectRef,
    clipId: selected?.id,
    now: playback.now,
    seek,
    save: updateScenes,
    notify,
  });
  /** Shows a text with its settings, at a moment when it is there. */
  function openText(id: string, open: (id: string) => void = texts.open) {
    const item = selected?.texts?.find((text) => text.id === id);
    if (!item || !selected) return;
    open(id);
    showTool("text");
    seek(momentOfText(item, playback.now(), selected));
  }
  const written: WrittenTexts = {
    opened: inspector === "text" ? texts.opened : undefined,
    onOpen: (id) => openText(id),
    onWrite: (id) => openText(id, texts.write),
    // Two drags are two steps back, however soon one follows the other.
    onChange: (items) => void texts.put(items, updateAlone),
  };
  const effects = useSounds({
    projectRef,
    clipId: selected?.id,
    now: playback.now,
    playing,
    player,
    library,
    update,
    notify,
  });
  const bleeps = useBleeps({
    projectRef,
    project: visualProject,
    clip: selected,
    now: playback.now,
    playing,
    onOpen: () => effects.open(),
    update,
    updateAlone,
    notify,
  });
  /** Shows a sound with its settings, or how some come by themselves. */
  function openSound(id?: string) {
    const item = selected?.sounds?.find((sound) => sound.id === id);
    effects.open(item?.id);
    if (item) bleeps.open();
    showTool("sound", "sound.effects");
    if (item) seek(item.time);
  }
  /** The same for something that nobody gets to hear. */
  function openBleep(item: Hidden) {
    bleeps.open(bleepKey(item));
    showTool("sound", "sound.bleeps");
    seek(item.start);
  }
  const listeningBlocked =
    transcribing || !!attaching || !!faceFraming.session?.busy;
  const sound = useSound({
    player: voice.player,
    project: voice.heard.project,
    clip: voice.heard.clip,
    muted: playback.muted,
    media,
    listening,
    blocked: listeningBlocked,
    library,
  });
  const { waiting: polishing, polish } = usePolish({
    projectRef,
    media,
    attaching: !!attaching,
    listening,
    blocked: listeningBlocked,
    update,
    follow: (ids, before) =>
      !transcription.isRunning() &&
      cameraWork.assist(ids, { faces: true, views: true }, before),
    notify,
  });
  /** Says why faces cannot be looked for right now, if that is so. */
  function facesHaveToWait() {
    const wait =
      transcription.isRunning() ||
      reattaching.isRunning() ||
      !!pendingMedia.current ||
      !listening.givesWay();
    if (wait)
      notify(
        "Wait for the current audio or source operation to finish before suggesting framing.",
      );
    return wait;
  }
  const noFraming = project
    ? cannotFollow(project, selected, !!people)
    : undefined;
  function suggestFaceFraming() {
    if (noFraming) return notify(noFraming);
    if (facesHaveToWait()) return;
    stopPlayback();
    setModal("framing");
    void faceFraming.start();
  }
  function followFacesIn(clips: readonly Clip[] = []) {
    const ids = clips.map(({ id }) => id);
    if (ids.length && !facesHaveToWait()) cameraWork.follow(ids);
  }
  const noDirecting = project
    ? cannotDirect(project, selected, !!film)
    : undefined;
  function directIn(clips: readonly Clip[] = []) {
    const ids = clips.map(({ id }) => id);
    if (ids.length && !facesHaveToWait()) cameraWork.direct(ids);
  }
  /** Decides what is seen when in all clips with as many views as this one. */
  function directAll() {
    const current = projectRef.current;
    if (!current) return;
    const twoViews = (clip?: Clip) =>
      hasTwoViews(projectForClip(current, clip));
    directIn(
      current.clips.filter((clip) => twoViews(clip) === twoViews(selected)),
    );
  }
  const onFollowAll =
    people && project && project.clips.length > 1
      ? () => followFacesIn(projectRef.current?.clips)
      : undefined;
  const onDirectAll =
    film && project && project.clips.length > 1 ? directAll : undefined;
  /** Move through the edit history. Media and AI results are never undone. */
  function travel(target: HistoryEntry | undefined, forward: boolean) {
    if (!target || !project) return;
    if (!target.source) return step(target, forward);
    if (videosHaveToWait()) return;
    // It is stored nowhere else anymore, so a browser may have cleaned it up.
    const reading = target.source.media.slice(0, 1).arrayBuffer();
    // What is heard meanwhile is no edit, and must not be in the way.
    const isSame = ({ id, updatedAt }: Project) =>
      id === project.id && updatedAt === project.updatedAt;
    reading.then(
      () =>
        projectRef.current &&
        isSame(projectRef.current) &&
        step(target, forward),
      () =>
        notify(
          `The ${sourceWord(project)}s from before are gone, so there is no way back to them.`,
        ),
    );
  }
  function step(target: HistoryEntry, forward: boolean) {
    const project = projectRef.current;
    if (!project) return;
    const { source } = target;
    const next = stepTo(target, project);
    const error = mutationError(next);
    if (error) {
      notify(error);
      return;
    }
    lastEdit.current = null;
    if (!forward) cameraWork.takenBack(target.project);
    const here: HistoryEntry = {
      project,
      selectedId,
      ...(source &&
        mediaRef.current && {
          source: { media: mediaRef.current, moves: movesBack(source.moves) },
        }),
    };
    if (source) switchSource(source.media);
    if (forward) {
      setHistory((h) => [...h, here]);
      setFuture((f) => f.slice(1));
    } else {
      setFuture((f) => [here, ...f]);
      setHistory((h) => h.slice(0, -1));
    }
    commit(next);
    const at = source ? momentAfter(source.moves, time) : time;
    const id = selectionAfter(here, target, at ?? 0);
    const clip = next.clips.find((entry) => entry.id === id);
    if (source) showTime(momentWithin(clip, at));
    if (id === selectedId) return;
    setSelectedId(id);
    setStandIn(project.clips.some((clip) => clip.id === id));
    if (clip && !source && (time < clip.start || time >= clip.end))
      seek(clip.start);
  }
  /** Shows other videos from now on. */
  function switchSource(media: Blob, isStored = false) {
    stopPlayback();
    transcription.stop();
    setSourceMedia(media);
    setSourceUrl(URL.createObjectURL(media));
    mediaNeedsSave.current = !isStored;
  }
  const undo = () => travel(history.at(-1), false);
  const redo = () => travel(future[0], true);
  function stopWork() {
    generationReservations.current.clear();
    setActiveAnalysisId(undefined);
    stopPlayback();
    transcription.stop();
    faceFraming.stop();
    cameraWork.stop();
    analysisController.current?.abort();
    setAnalyzing(false);
    pictures.stopReading();
    library.cancel();
  }
  async function flushForNavigation(request: number) {
    await pendingMedia.current;
    const id = projectRef.current?.id;
    while (request === navigationVersion.current) {
      const latest = projectRef.current;
      if (!latest) return true;
      if (latest.id !== id) return false;
      if (!unsaved.current) return true;
      const source = mediaNeedsSave.current ? mediaRef.current : undefined;
      await saveProject(latest, source);
      if (source && mediaRef.current === source) mediaNeedsSave.current = false;
      // Edits made during a slow save need their own completed save before leaving.
      if (projectRef.current === latest) {
        unsaved.current = false;
        return request === navigationVersion.current;
      }
    }
    return false;
  }
  async function open(
    p: Project,
    blob?: Blob,
    loadedRevision?: number,
    navigationRequest?: number,
  ) {
    const request = navigationRequest ?? ++navigationVersion.current;
    reattaching.cancel();
    await pendingMedia.current;
    if (request !== navigationVersion.current) return;
    const previousId = projectRef.current?.id;
    // Explicit reload of the same project replaces its conflict snapshot.
    if (previousId && previousId !== p.id) {
      try {
        if (!(await flushForNavigation(request))) return;
      } catch (error) {
        reportStorageError(
          error,
          previousId,
          "Could not save this project. Download a backup before switching projects.",
        );
        return;
      }
    }
    if (loadedRevision !== undefined)
      await getProjectSession(p.id).adoptRevision(loadedRevision);
    if (request !== navigationVersion.current) return;
    editorEpoch.current++;
    setEditorVersion(editorEpoch.current);
    setConflictId(undefined);
    const url = new URL(window.location.href);
    url.searchParams.set("project", p.id);
    url.searchParams.delete("run");
    url.searchParams.delete("translation");
    window.history.replaceState(null, "", url);
    stopWork();
    unsaved.current = false;
    mediaNeedsSave.current = false;
    setHistory([]);
    setFuture([]);
    lastEdit.current = null;
    setStyleScope("all");
    styles.setNaming(false);
    setListsSpeakers(false);
    setTranscriptIn({ language: "original" });
    replaceProject(p);
    setSaveState("Saved on this device");
    setProjects((previous) => [
      p,
      ...previous.filter((item) => item.id !== p.id),
    ]);
    showBeginning(p);
    setSourceMedia(blob);
    setSourceUrl(blob ? URL.createObjectURL(blob) : undefined);
    setRefusal(undefined);
    setModal(null);
    withdrawOffers();
  }
  async function openSaved(id: string) {
    const request = ++navigationVersion.current;
    try {
      await getProjectSession(id).waitForIdle();
      const stored = await loadProject(id);
      if (request !== navigationVersion.current) return;
      if (stored)
        await open(stored.project, stored.media, stored.revision, request);
      else notify("This project is no longer saved on this device.");
    } catch {
      notify("Could not open this project from browser storage.");
    }
  }
  async function reloadSavedVersion() {
    const current = projectRef.current;
    if (!current) return;
    await pendingMedia.current;
    if (analyzing || transcribing || faceFraming.session?.busy)
      throw new Error(
        "Finish or cancel active work before loading the saved version.",
      );
    await getProjectSession(current.id).waitForIdle();
    const stored = await loadProject(current.id);
    if (!stored)
      throw new Error(
        "This project was deleted in another tab. Download a backup here, then restore it as a new project after reloading the page.",
      );
    if (projectRef.current?.id !== current.id) return;
    await open(stored.project, stored.media, stored.revision);
    notify("Loaded the version saved on this device.");
  }
  async function importLink(input: string) {
    if (linkController.current) return;
    const controller = new AbortController();
    linkController.current = controller;
    setRefusal(undefined);
    setLinkProgress({ loaded: 0 });
    try {
      const { downloadVideo } = await import("@/lib/url-import");
      const file = await downloadVideo(input, {
        service: settings.downloader,
        signal: controller.signal,
        onProgress: (loaded, total) => setLinkProgress({ loaded, total }),
      });
      setLinkProgress(null);
      linkController.current = null;
      await importSource(file);
    } catch (error) {
      if (!controller.signal.aborted)
        refuse(
          "link",
          error instanceof Error
            ? error.message
            : "Could not import that link.",
        );
    } finally {
      if (linkController.current === controller) linkController.current = null;
      setLinkProgress(null);
    }
  }
  /** One file is a project, and several can become one. */
  function importFiles(files: readonly File[]) {
    const { rest, sounds } = soundsApart(files);
    if (rest.length === 1) return void importWith(rest[0], sounds);
    setRefusal(undefined);
    setSeveral(files);
    setModal("several");
  }
  /** Starts a project with one file, and with what recorders heard meanwhile. */
  async function importWith(file: File, sounds: readonly File[]) {
    const begun = await importSource(file);
    if (begun?.saved && begun.isOpen) goOnWith(sounds);
  }
  /** Finds out where they belong, once their videos are in the editor. */
  function goOnWith(sounds: readonly File[]) {
    if (!sounds.length) return;
    setSeveral(sounds);
    setModal("separate");
  }
  /** Starts a project with a video, or with sound alone. */
  async function importSource(
    file: File,
    /** What is known about it if it was recorded right here. */
    take?: Take,
  ): Promise<Begun | undefined> {
    setRefusal(undefined);
    if (file.size > MAX_IMPORT_BYTES) {
      refuse("file", "Choose a file under 8 GB.");
      return;
    }
    setBusy(true);
    const asked = navigationVersion.current;
    try {
      const read = await importing.run(({ converting }) =>
        readSourceFile(file, converting(file)),
      );
      // Somebody did not want to wait for it.
      if (!read) return;
      const { media, ...source } = read;
      if (source.duration > 86400)
        throw new Error("Please use a file shorter than 24 hours.");
      const made = take
        ? recordedProject(source, take)
        : importedProject(source, file.name);
      const begun = await beginWith(made, media, asked);
      const { length } = made.chapters ?? [];
      if (length && begun.saved && begun.isOpen)
        notify(`Its ${length} chapters came along.`, undefined, {
          label: "Show them",
          accept: showChapters,
        });
      return begun;
    } catch (e) {
      refuse(
        "file",
        e instanceof Error ? e.message : "Could not import this file.",
      );
    } finally {
      setBusy(false);
    }
  }
  /** Starts a project with several files that have just become one. */
  async function importJoined(
    { source, files }: Joined,
    becoming: Becoming,
    between: Between,
    sounds: readonly File[],
  ): Promise<void> {
    setRefusal(undefined);
    setBusy(true);
    try {
      const made = joinedProject(source, files, becoming, between);
      const { saved } = await beginWith(made, source.media);
      const all = `Your ${files.length} ${sourceWord(made)}s are`;
      if (!saved) return;
      notify(
        becoming === "all"
          ? `${all} one after the other now.`
          : made.clips.length === files.length
            ? `${all} in one project now, with a clip for each of them.`
            : `${all} in one project now.`,
        undefined,
        { label: "Add captions", accept: () => setModal("listen") },
      );
      goOnWith(sounds);
    } catch (e) {
      refuse(
        "file",
        e instanceof Error ? e.message : "Could not import these files.",
      );
    } finally {
      setBusy(false);
    }
  }
  /** Makes a project of each file, and shows them all. */
  async function importApart(files: Joined["files"]) {
    setBusy(true);
    let made = 0;
    try {
      // The newest is at the top of the list, and the first belongs there.
      for (const { name, media, ...source } of files.toReversed()) {
        const project = importedProject(source, name);
        await saveProject(startWith(project, await startingStyle()), media);
        made++;
      }
    } catch {
      // How many there are says enough: the rest had no room.
    }
    await goHome();
    setModal(null);
    setBusy(false);
    notify(
      made === files.length
        ? `Each of your ${made} files has a project now.`
        : `${made ? `Only ${made}` : "None"} of your ${files.length} files could be stored on this device. Make room for ${made ? "the others" : "them"} in Device storage.`,
    );
  }
  /** Opens a new project, also where this device cannot keep it. */
  async function beginWith(
    made: Project,
    media: Blob,
    /** Where somebody was when it was asked for. */
    asked = navigationVersion.current,
  ): Promise<Begun> {
    const p = startWith(made, await startingStyle());
    let saved = true;
    try {
      await saveProject(p, media);
    } catch {
      saved = false;
    }
    // Big files take a while. Whoever works on something else by now stays there.
    if (saved && asked !== navigationVersion.current) {
      notify(`“${p.name}” is ready.`, undefined, {
        label: "Open it",
        accept: () => void openSaved(p.id),
      });
      return { id: p.id, saved, isOpen: false };
    }
    await open(p, media);
    if (!saved && projectRef.current?.id === p.id) {
      mediaNeedsSave.current = true;
      unsaved.current = true;
      setSaveState("Save failed");
      notify(
        `${p.audioOnly ? "Recording" : "Video"} could not be saved to browser storage. You can still edit it; download a project backup before leaving.`,
      );
    }
    return { id: p.id, saved, isOpen: true };
  }
  /** Makes a project of a recording. Only then it can leave its own place. */
  async function takeRecording(take: Take, { views }: { views: boolean }) {
    const project = await importSource(take.file, take);
    if (project?.isOpen && take.kind !== "voice")
      setUnframed({ id: project.id, views });
    if (project?.saved) await removeRecording(take.id).catch(() => {});
  }
  async function restore(file: File) {
    setRefusal(undefined);
    try {
      const data = await parseProjectBackup(file);
      const p = revise(data, { id: uid() });
      const error = projectBackupError(p);
      if (error) throw new Error(error);
      await saveProject(p);
      await open(p);
      notify(
        `Project restored. Reattach its ${p.audioOnly ? "recording" : "source video"} to preview and export.`,
      );
    } catch (error) {
      refuse(
        "project",
        error instanceof Error
          ? error.message
          : "This is not a valid ClipRune project file.",
      );
    }
  }
  async function openSample() {
    const p = demoProject();
    let saved = true;
    await saveProject(p).catch(() => {
      saved = false;
    });
    await open(p);
    if (!saved && projectRef.current?.id === p.id) {
      unsaved.current = true;
      setSaveState("Save failed");
      notify(
        "The sample could not be saved to browser storage. Download a backup to keep your edits.",
      );
    }
  }
  async function goHome() {
    const request = ++navigationVersion.current;
    reattaching.cancel();
    await pendingMedia.current;
    if (request !== navigationVersion.current) return;
    stopWork();
    const current = projectRef.current;
    try {
      if (!(await flushForNavigation(request))) return;
    } catch (error) {
      if (current)
        reportStorageError(
          error,
          current.id,
          "Could not save the project. Download a backup before leaving this device.",
        );
      return;
    }
    if (request !== navigationVersion.current) return;
    unsaved.current = false;
    mediaNeedsSave.current = false;
    const url = new URL(window.location.href);
    url.searchParams.delete("project");
    url.searchParams.delete("run");
    url.searchParams.delete("translation");
    window.history.replaceState(null, "", url);
    editorEpoch.current++;
    setEditorVersion(editorEpoch.current);
    setConflictId(undefined);
    withdrawOffers();
    replaceProject(null);
    setSourceMedia(undefined);
    setSourceUrl(undefined);
    setProjects(await listProjects().catch(() => []));
  }
  function relink(files: readonly File[], isCopy = false) {
    if (reattaching.isRunning() || pendingMedia.current) return;
    setAttaching(isCopy ? "copy" : "file");
    void attachSource(files, isCopy).finally(() => setAttaching(undefined));
  }
  /** What is known about the sound of the source, and what changes that. */
  const hearing = {
    ...listening,
    onConvert: convertAttached,
    ...(attaching === "copy" && {
      converting: {
        cancel: reattaching.cancel,
        preparation: reattaching.preparation ?? {
          what: `Converting “${project?.fileName}”`,
          share: 0,
        },
      },
    }),
  };
  /** Makes a copy of the source whose sound this browser can read. */
  function convertAttached() {
    if (!project || !media || videosHaveToWait()) return;
    const { type } = media;
    relink([new File([media], project.fileName, { type })], true);
  }
  /** Nothing is saved until this is over, and nobody leaves the project. */
  function holdSource() {
    let settle = () => {};
    pendingMedia.current = new Promise((resolve) => (settle = resolve));
    return () => {
      pendingMedia.current = null;
      settle();
    };
  }
  async function attachSource(files: readonly File[], isCopy: boolean) {
    if (!project) return;
    const [file] = files;
    if (files.reduce((sum, { size }) => sum + size, 0) > MAX_IMPORT_BYTES) {
      notify(
        files.length > 1
          ? "Choose files that have less than 8 GB together."
          : "Choose a file under 8 GB.",
      );
      return;
    }
    const recording = !!project.audioOnly;
    const reservationId = `media:${uid()}`;
    let release = () => {};
    try {
      // This may take minutes, so everything else goes on meanwhile.
      const info = await reattaching.run(({ signal, follow, converting }) =>
        files.length > 1
          ? joinAgain(files, project, {
              ...{ signal, converting },
              onProgress: follow("Putting your files together again"),
            })
          : readSourceFile(file, converting(file)),
      );
      if (!info) return;
      if (isCopy && info.media === file)
        throw new Error(
          `This browser can read this ${sourceWord(project)}, so nothing had to be converted. Press “Show audio waveform” to try again.`,
        );
      if (!!info.audioOnly !== recording)
        throw new Error(
          recording
            ? "This project was made from a recording without video. Reattach that, or start a new project with this file."
            : "There is no video in this file. Reattach the original source video.",
        );
      if (Math.abs(info.duration - project.duration) > 1)
        throw new Error(
          project.parts
            ? `This project was made of ${project.parts.length} files. Choose all of them at once: ${filesOf(project.parts)}.`
            : recording
              ? "This recording has a different duration. Reattach the original one."
              : "This video has a different duration. Reattach the original source video.",
        );
      if (projectRef.current?.id !== project.id) return;
      release = holdSource();
      const before = projectRef.current;
      // Somebody may have chosen other cover art for a recording since.
      const { width, height } = recording ? before : info;
      const fileName = files.length > 1 ? plainFileName(before) : file.name;
      const isIt = files.length === 1 && isFileWithAll(before, file);
      const missing = isIt ? "" : describeMissing(before);
      const details = {
        ...{ width, height, fileName },
        ...(missing && withoutAdded(before)),
      };
      const attached = { ...details, demo: false, waveform: undefined };
      const proposed = revise(before, attached);
      const preflightError = mutationError(proposed);
      if (preflightError) throw new Error(preflightError);
      const growth = Math.max(
        0,
        encodedProjectBytes(proposed) - encodedProjectBytes(before),
      );
      reserveGeneration(reservationId, growth + 64);
      await attachProjectMedia(project.id, info.media, details);
      const current = projectRef.current;
      if (current?.id !== project.id) return;
      const next = revise(current, attached);
      const error = mutationError(next, reservationId);
      if (error) throw new Error(error);
      commit(next);
      if (transcription.isRunning()) transcription.cancel();
      setSourceMedia(info.media);
      mediaNeedsSave.current = false;
      setSourceUrl(URL.createObjectURL(info.media));
      if (isCopy) {
        setUnheard(info.media);
        return notify("Your browser can read this sound now.");
      }
      const done = recording ? "Recording attached" : "Source video attached";
      notify(missing ? `${done}, but ${missing}` : `${done}.`);
    } catch (e) {
      reportStorageError(
        e,
        project.id,
        e instanceof Error ? e.message : "Could not attach this file.",
      );
    } finally {
      releaseGeneration(reservationId);
      release();
    }
  }
  /** Says why the videos of a project have to stay as they are for now. */
  function videosHaveToWait() {
    const wait =
      transcription.isRunning() ||
      analyzing ||
      !!chapters.busy ||
      reattaching.isRunning() ||
      !!pendingMedia.current ||
      !!cameraWork.search ||
      !!faceFraming.session?.busy ||
      !!polishing ||
      pictures.reading ||
      !!pictures.drawing;
    if (wait)
      notify(
        `ClipRune is still working with this ${sourceWord(project ?? {})}. Try again when that is finished.`,
      );
    return wait;
  }
  /** Shows what a project is made of, with something that comes to it. */
  function openVideos(files: readonly File[] = []) {
    if (project?.cameraAt)
      return notify(
        "A recording of a screen and a camera has two pictures, so nothing else can follow it. Start a new project for other videos.",
      );
    if (videosHaveToWait()) return;
    stopPlayback();
    setSeveral(files);
    setModal("videos");
  }
  /**
   * Gives a project another source, as one step that can be taken back.
   * Resolves to nothing if it did not come to that.
   */
  async function changeSource(
    media: Blob,
    make: (before: Project) => { project: Project; moves: Moves },
    /** What to do about a device that is full. */
    advice: string,
  ): Promise<{ before: Project; next: Project; moves: Moves } | undefined> {
    const opened = projectRef.current;
    const former = mediaRef.current;
    if (!opened || !former || pendingMedia.current) return;
    const release = holdSource();
    setBusy(true);
    try {
      getProjectSession(opened.id).assertWritable();
      let made = make(opened);
      const error = mutationError(made.project);
      if (error) throw new Error(error);
      let isStored = true;
      try {
        await saveProject(made.project, media);
      } catch (error) {
        const { blockedError } = getProjectSession(opened.id);
        if (blockedError || error instanceof ProjectConflictError) {
          setModal(null);
          reportStorageError(error, opened.id, "");
          return;
        }
        // Without a copy of what was there before, there is none to lose.
        if (!mediaNeedsSave.current)
          throw new Error(
            `There is not enough room for this on your device. ${advice}`,
          );
        isStored = false;
      }
      const before = projectRef.current;
      if (before?.id !== opened.id) return;
      // Something small may have come in meanwhile, such as a drafted post.
      if (before !== opened) made = make(before);
      const { project: next, moves } = made;
      const back = { media: former, moves: movesBack(moves) };
      setHistory((h) =>
        withinReach([
          ...h.slice(-39),
          { project: before, selectedId, source: back },
        ]),
      );
      setFuture([]);
      lastEdit.current = null;
      switchSource(media, isStored);
      commit(next);
      if (before.waveform) setUnheard(media);
      return { before, next, moves };
    } finally {
      release();
      setBusy(false);
    }
  }
  /** Gives a project more videos, or puts them into another order. */
  async function changeVideos(
    source: SourceFile,
    order: Arrangement,
    as: NewcomersAs,
    sounds: readonly File[],
  ): Promise<void> {
    const made = await changeSource(
      source.media,
      (before) => rearranged(before, order, source, as),
      "Make some in Device storage, or leave something out.",
    );
    if (!made) return;
    const { before, next, moves } = made;
    const added = order.filter(
      (item): item is Newcomer => typeof item !== "number",
    );
    const clip =
      next.clips.find(({ id }) => !before.clips.some((c) => c.id === id)) ??
      next.clips.find(({ id }) => id === selectedId) ??
      next.clips[0];
    // What is new is what somebody wants to see, if a clip shows it.
    const place =
      as === "nothing" ? undefined : moves.places.find(({ from }) => !from);
    showTime(
      momentWithin(clip, place ? place.start : momentAfter(moves, time)),
    );
    if (clip?.id !== selectedId) pickClip(clip?.id ?? null);
    if (added.length && as === "clips") setTab("clips");
    setModal(null);
    notify(
      describeChange(before, next, order, as),
      "Take it back",
      added.length
        ? { label: "Add captions", accept: () => setModal("listen") }
        : undefined,
    );
    goOnWith(sounds);
  }
  /** Lets somebody talk while the selected clip plays. */
  function openVoice() {
    if (!project) return;
    const word = sourceWord(project);
    if (project.demo) return notify("Import a video to talk over it.");
    if (!selected) return notify("Select a clip first, then talk over it.");
    if (!media) return notify(`Attach the ${word} first, then talk over it.`);
    if (!fitsOneClip(outputDuration(selected)))
      return notify(
        "A clip can be up to 30 minutes long to talk over it. Shorten or split this one first.",
      );
    if (videosHaveToWait()) return;
    stopPlayback();
    if (time < selected.start || time >= selected.end) seek(selected.start);
    setModal("voice");
  }
  /** Makes what somebody said over a clip a part of the source. */
  async function addVoice(
    clipId: string,
    voiceOver: VoiceOver,
    media: Blob,
  ): Promise<boolean> {
    const made = await changeSource(
      media,
      (before) => {
        const clip = before.clips.find(({ id }) => id === clipId);
        if (!clip) throw new Error("The clip that you talked over is gone.");
        return {
          project: overdubbed(before, clip, voiceOver, media),
          moves: movesFor(before, [...partRanges(before).keys()]),
        };
      },
      "Make some in Device storage, then try again.",
    );
    if (!made) return false;
    showTime(time);
    notify(
      `Your voice is a part of this ${sourceWord(made.next)} now.`,
      "Take it back",
      { label: "Add captions", accept: () => setModal("listen") },
    );
    return true;
  }
  /** Lets a recorder take the place of a camera's microphone. */
  function openSeparate(files: readonly File[] = []) {
    const project = projectRef.current;
    const media = mediaRef.current;
    if (!project) return;
    const word = sourceWord(project);
    if (project.demo)
      return notify("Import a video to give it the sound of a recorder.");
    if (!media)
      return notify(`Attach the ${word} first, then give it another sound.`);
    if (videosHaveToWait()) return;
    stopPlayback();
    setSeveral(files);
    setModal("separate");
  }
  /** Makes separate recordings a part of the source. */
  async function addSeparate(media: Blob): Promise<boolean> {
    const made = await changeSource(
      media,
      (before) => ({
        project: withSeparateSound(before, media),
        moves: movesFor(before, [...partRanges(before).keys()]),
      }),
      "Make some in Device storage, then try again.",
    );
    if (!made) return false;
    const { next } = made;
    showTime(time);
    notify(
      `This ${sourceWord(next)} has its new sound now.`,
      "Take it back",
      next.cues.length
        ? undefined
        : { label: "Add captions", accept: () => setModal("listen") },
    );
    return true;
  }
  function pickClip(id: string | null) {
    setSelectedId(id);
    setStandIn(false);
  }
  function selectClip(clip: Clip) {
    pickClip(clip.id);
    seek(clip.start);
  }
  function newClip() {
    if (!project) return;
    const now = playback.now();
    const part = rangeAt(partRanges(project), now);
    const start = Math.max(part.start, Math.min(now, part.end - 1));
    const clip = {
      id: uid(),
      title: `Clip ${project.clips.length + 1}`,
      start,
      end: Math.min(start + 30, part.end),
    };
    if (!update({ clips: [...project.clips, clip] })) return;
    pickClip(clip.id);
    setTab("clips");
    seek(start);
  }
  function clipOfEverything() {
    const current = projectRef.current;
    if (!current) return;
    const clip = clipOfAll(current);
    if (!update({ clips: [...current.clips, clip] })) return;
    selectClip(clip);
    setTab("clips");
    if (!fitsOneClip(current.duration))
      notify(
        `A video can only have ${CLIP_LIMIT}, but the sound of this clip can be exported as a whole.`,
      );
  }
  /**
   * Adds those that are not there yet, and returns how many that were. Where
   * the project has no room for them, somebody already knows.
   */
  function addClips(possible: readonly Clip[]): number | undefined {
    const { clips } = projectRef.current ?? { clips: [] };
    const added = notThereYet(clips, possible);
    if (!added.length) return 0;
    if (!update({ clips: [...clips, ...added] })) return;
    selectClip(added[0]);
    setTab("clips");
    return added.length;
  }
  function clipOfEveryPart() {
    const current = projectRef.current;
    if (!current) return;
    const possible = clipOfEach(current);
    if (addClips(possible) === 0)
      notify(
        possible.length === current.parts?.length
          ? `Each ${sourceWord(current)} has a clip already.`
          : `The ${sourceWord(current)}s without a clip are too long for one. Find clips in them instead.`,
      );
  }
  function clipOfEveryChapter() {
    const current = projectRef.current;
    if (!current) return;
    const { clips, tooLong } = clipOfEachChapter(current);
    const added = addClips(clips);
    if (added === undefined) return;
    const rest = tooLong.length
      ? `${tooLong.length === 1 ? `“${tooLong[0]}” is` : `${tooLong.length} chapters are`} longer than ${CLIP_LIMIT}, so find clips in there.`
      : "";
    if (added)
      notify(`Made ${counted(added, "clip")}. ${rest}`.trim(), "Take them out");
    else notify(rest || "Each chapter has a clip already.");
  }
  function clipFromTranscript(start: number, end: number, title: string) {
    const current = projectRef.current;
    if (!current || start < 0 || end > current.duration || end <= start)
      return false;
    const clip: Clip = { id: uid(), start, end, title };
    if (!update({ clips: [...current.clips, clip] })) return false;
    selectClip(clip);
    setTab("clips");
    notify(
      "Clip created from your transcript selection. Fine-tune its timing before exporting.",
    );
    return true;
  }
  function backupProject() {
    const current = projectRef.current;
    if (!current) return;
    try {
      download(
        new Blob([serializeProjectBackup(current)], {
          type: "application/json",
        }),
        `${safeName(current.name)}.cliprune.json`,
      );
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not create a backup.",
      );
    }
  }
  async function deleteSavedResult(
    kind: "analyses" | "translations",
    id: string,
  ) {
    const current = projectRef.current;
    if (!current) throw new Error("The project is no longer open.");
    getProjectSession(current.id).assertWritable();
    if (generationReservations.current.has(id) || activeAnalysisId === id)
      throw new Error(
        "Wait for this AI request to finish before deleting its result.",
      );
    const next = revise(current, {
      [kind]: current[kind]?.filter((run) => run.id !== id),
    });
    const error = mutationError(next);
    if (error) throw new Error(error);
    commit(next);
    try {
      await saveProject(next);
    } catch (error) {
      reportStorageError(
        error,
        next.id,
        "Could not save the updated history. Download a backup.",
      );
      throw error;
    }
  }
  function updateAppearance(
    changes: Partial<VisualSettings>,
    clipId = scope === "clip" ? selected?.id : undefined,
  ) {
    const current = projectRef.current;
    if (!current) return;
    const { aspect, ...others } = changes;
    let next = applyAppearance(current, others, clipId);
    if (aspect) next = changeShape(next, aspect, clipId);
    if (isReshaped(changes)) next = keepAims(current, next, clipId);
    update(planAgain(current, next, seen));
  }
  /** Whether the picture of the selected clip is aimed for this clip only. */
  function aimedAlone(current: Project, changes?: Partial<VisualSettings>) {
    const moving = movementIn(projectForClip(current, selected));
    if (scope === "clip" || selected?.appearance?.[moving]) return true;
    // Nobody is asked whom a focus point is for as long as there is one clip.
    // The next one shows other moments, so it must not get this track.
    const begins = !!changes?.[moving]?.length && !current[moving]?.length;
    return begins && !!selected && current.clips.length === 1;
  }
  /**
   * Aims the crop. Focus points follow one shot, so they stay on the track they
   * came from, and tracks of other clips are left alone.
   */
  function updateFocus(changes: Partial<VisualSettings>) {
    const current = projectRef.current;
    if (!current) return;
    if (aimedAlone(current, changes))
      return updateAppearance(changes, selected?.id);
    const { cropKeyframes, splitKeyframes, ...rest } = changes;
    const { splitScenes, cropScenes, ...others } = rest;
    const next = {
      ...applyAppearance(current, others),
      ...(cropKeyframes && { cropKeyframes }),
      ...(splitKeyframes && { splitKeyframes }),
    };
    const scenes = splitScenes ?? cropScenes;
    update(scenes ? withSeen(next, scenes) : next);
  }
  /** What is seen when belongs to one clip, like everything that has a time. */
  function withSeen(current: Project, scenes: Scene[]) {
    const changes = withScenes(projectForClip(current, selected), scenes);
    const next = applyAppearance(current, changes, selected?.id);
    return planAgain(current, next, seen);
  }
  function updateScenes(scenes: Scene[]) {
    const current = projectRef.current;
    return !!current && updateAlone(withSeen(current, scenes));
  }
  function swapBothViews() {
    const current = projectRef.current;
    if (!current) return;
    update(swapViews(current, aimedAlone(current) ? selected?.id : undefined));
  }
  /**
   * Play a file under the clips. It takes the place of a missing track, whose
   * id is given then. Resolves to its name once it is in use, if it is.
   */
  async function addMusic(file: File, missing?: string) {
    const target = projectRef.current?.id;
    const added = await library.add(file, missing);
    // Somebody may have opened another project by now.
    if (!added || projectRef.current?.id !== target) return;
    const { id, name } = added;
    updateAppearance({
      music: { id, name },
      ...(!missing && { musicStart: 0 }),
    });
    return name;
  }
  /** Finds out what sounds are for that somebody drops on an open project. */
  function takeSounds(files: readonly File[], project: Project) {
    const [file] = files;
    const takesOther = !!media && !project.demo;
    // Music comes alone, and has a name. Recorders only count their files.
    const isMusic =
      fileKind(file) === "music" &&
      (!takesOther || (files.length === 1 && titleOf(file.name)));
    // A podcast may rather go on with them.
    if (!isMusic)
      return project.audioOnly && takesOther
        ? openVideos(files)
        : openSeparate(files);
    const instead: Notice["offer"] = takesOther
      ? {
          label: `Use it as the ${sourceWord(project)}’s sound`,
          accept: () =>
            projectRef.current?.id === project.id && openSeparate(files),
          instead: true,
        }
      : undefined;
    const clips = scope === "clip" && selected ? "this clip" : "every clip";
    showTool("sound", "sound.music");
    addMusic(file).then(
      (name) =>
        name &&
        notify(`“${name}” plays under ${clips}.`, "Take it out", instead),
      (error: Error) => notify(error.message, undefined, instead),
    );
  }
  /** Changes made by dragging the picture itself. */
  function updateFromPicture(changes: Partial<VisualSettings>) {
    if (isAim(changes)) updateFocus(changes);
    else updateAppearance(changes);
  }
  /** A style can highlight words, so pick some where none are chosen yet. */
  function restyle({ name, style, aspect }: Style) {
    const current = projectRef.current;
    if (!current) return;
    const target = scope === "clip" ? selected : undefined;
    const next = applyStyle(current, style, aspect, target?.id);
    if (showsEmphasis(style))
      next.cues = fillEmphasis(
        current.cues,
        target ? heardIn(target) : () => true,
      );
    if (update(next)) notify(`${name} applied. Undo to go back.`);
  }
  /** Asks for a name where the other styles are. */
  function nameStyle() {
    styles.setNaming(true);
    showTool("templates");
  }
  function dropOwnStyle(kind: SettingsKind) {
    const current = projectRef.current;
    if (!current || !selected) return;
    const next = followProject(current, kind, selected.id);
    update(planAgain(current, next, seen));
  }
  function copyStyleToAll(kind: SettingsKind) {
    const current = projectRef.current;
    const clip = current?.clips.find((clip) => clip.id === selectedId);
    const own = current && ownSettings(clip, kind, current);
    if (!current || !own) return;
    const next = applyAppearance(current, styleOnly(own));
    if (update(planAgain(current, next, seen)))
      notify(
        `Every clip now uses this ${kind === "sound" ? "sound" : "style"}.`,
      );
  }
  function copySpeedToAll() {
    const current = projectRef.current;
    if (!current || !selected) return;
    const speed = speedOf(selected);
    if (update({ clips: current.clips.map((clip) => withSpeed(clip, speed)) }))
      notify(
        speed === 1
          ? "Every clip plays as fast as recorded now."
          : `Every clip plays at ${speedLabel(speed)} speed now.`,
      );
  }
  function deleteSelectedClip() {
    const current = projectRef.current;
    const index = current?.clips.findIndex((clip) => clip.id === selectedId);
    if (!current || index === undefined || index < 0) return;
    const clips = current.clips.filter((_, position) => position !== index);
    if (!update({ clips })) return;
    const neighbor = clips[Math.min(index, clips.length - 1)];
    if (neighbor) selectClip(neighbor);
    else pickClip(null);
    setStandIn(true);
    notify("Clip deleted.", "Bring it back");
  }
  /** What somebody works on, like a text, or else the whole clip. */
  function deleteWhatIsOpen(clip: Clip) {
    const { opened } =
      inspector === "broll"
        ? pictures
        : inspector === "sound"
          ? effects
          : texts;
    const isOpen = ({ id }: { id: string }) => id === opened;
    const change =
      inspector === "frame"
        ? scenes.openedAt(scenesOf(projectForClip(project!, clip)), time)
        : undefined;
    const openedBleep = bleeps.hidden.find(
      (item) => bleepKey(item) === bleeps.opened,
    );
    if (inspector === "text" && clip.texts?.some(isOpen)) texts.remove(opened!);
    else if (inspector === "sound" && clip.sounds?.some(isOpen))
      effects.remove(opened!);
    else if (inspector === "sound" && openedBleep) bleeps.show(openedBleep);
    else if (change !== undefined) scenes.remove(change);
    else if (inspector === "broll" && project?.broll?.some(isOpen))
      pictures.remove(opened!);
    else deleteSelectedClip();
  }
  /** Captions in the selected clip, or every caption with no clip. */
  const emphasisScope: (cue: Cue) => boolean = selected
    ? heardIn(selected)
    : () => true;
  async function pickEmphasis(mode: "quick" | "ai") {
    const current = projectRef.current;
    if (!current || emphasisBusy) return;
    const scoped = current.cues.filter(emphasisScope);
    if (!scoped.length) {
      notify("Add captions first, then pick words to highlight.");
      return;
    }
    try {
      let picked;
      if (mode === "ai") {
        setEmphasisBusy(true);
        picked = await aiEmphasis({
          cues: scoped,
          key: settings.key,
          model: settings.model,
          signal: new AbortController().signal,
        });
      } else picked = heuristicEmphasis(scoped, idiomOf(current.cues));
      const latest = projectRef.current;
      if (!latest || latest.id !== current.id) return;
      const cues = applyEmphasis(latest.cues, picked, emphasisScope);
      const next = { ...latest, cues };
      const error = mutationError(next);
      if (error) {
        notify(error);
        return;
      }
      update({ cues });
      notify(
        picked.size
          ? `Styled ${picked.size} of ${scoped.length} captions.`
          : "No strong words found. Try Pick with AI.",
      );
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not style captions.",
      );
    } finally {
      setEmphasisBusy(false);
    }
  }
  function updateClip(changes: Partial<Clip>) {
    const current = projectRef.current;
    if (!current || !selected) return;
    const moved = "start" in changes || "end" in changes;
    update({
      clips: current.clips.map((c) =>
        c.id !== selected.id
          ? c
          : moved && !("cuts" in changes)
            ? resizeClip(c, changes, current)
            : { ...c, ...changes },
      ),
    });
  }
  function renameClip(id: string, title: string) {
    const { clips } = projectRef.current ?? {};
    if (clips)
      update({
        clips: clips.map((clip) =>
          clip.id === id ? { ...clip, title } : clip,
        ),
      });
  }
  /** Titles and posts of the selected clip, in one of its languages. */
  function writeOnClip(words: ClipWords, language?: CaptionLanguage) {
    const current = projectRef.current;
    if (!current || !selected) return;
    update({
      clips: current.clips.map((clip) =>
        clip.id === selected.id ? withWords(clip, words, language) : clip,
      ),
    });
  }
  /** Start or end the selected clip where the playhead is. */
  function setClipEdge(edge: "start" | "end") {
    if (!selected) return;
    const at = playback.now();
    if (edge === "start" ? at < selected.end : at > selected.start)
      updateClip({ [edge]: at });
    else
      notify(
        edge === "start"
          ? "Move the playhead before the clip’s end to start it there."
          : "Move the playhead after the clip’s start to end it there.",
      );
  }
  function splitSelectedClip() {
    const current = projectRef.current;
    if (!current || !selected) return;
    const parts = splitClip(selected, playback.now(), current, uid());
    if (!parts) {
      notify("Move the playhead inside the clip to split it there.");
      return;
    }
    if (
      !update({
        clips: current.clips.flatMap((clip) =>
          clip.id === selected.id ? parts : [clip],
        ),
      })
    )
      return;
    selectClip(parts[1]);
    notify("Split into two clips. Undo to join them again.");
  }
  function duplicateSelectedClip() {
    const current = projectRef.current;
    if (!current || !selected) return;
    const copy = duplicateClip(selected, uid());
    if (
      !update({
        clips: current.clips.flatMap((clip) =>
          clip.id === selected.id ? [clip, copy] : [clip],
        ),
      })
    )
      return;
    pickClip(copy.id);
    setTab("clips");
    notify("Clip duplicated. Try another cut or style on the copy.");
  }
  /** Resolves what stands in the way, if anything, for the dialog to show. */
  function addReel(parts: ReelPart[], between: Between) {
    const current = projectRef.current;
    const reel = current && makeReel(current, parts, { id: uid(), ...between });
    if (!reel) return "There is nothing to put together. Choose other clips.";
    const next = { ...current, clips: [...current.clips, reel] };
    const problem = mutationError(next);
    if (problem) return problem;
    update(next);
    setModal(null);
    setTab("clips");
    setMobilePane("preview");
    selectClip(reel);
    notify(
      `Your reel runs ${formatTime(outputDuration(reel))}. Press play to watch it.`,
      "Remove it",
    );
  }
  function stepClip(step: 1 | -1) {
    const clips = projectRef.current?.clips ?? [];
    const index = clips.findIndex((clip) => clip.id === selectedId);
    const next = clips[index < 0 ? 0 : index + step];
    if (next) selectClip(next);
  }
  function toggleFullScreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else
      screenRef.current
        ?.requestFullscreen()
        .catch(() =>
          notify("This browser cannot show the preview in full screen."),
        );
  }
  function openExport(kind: ExportKind = "video") {
    if (!selected) return;
    stopPlayback();
    setOnlySound(kind === "sound");
    setModal("export");
  }
  function openDialog(dialog: StudioDialog | "palette" | "shortcuts") {
    if (dialog === "batch") openBatchExport();
    else setModal(dialog);
  }
  /** Offers all clips, or just the one that somebody was about to export. */
  function openBatchExport(only?: string) {
    stopPlayback();
    setBatchClip(only);
    setModal("batch");
  }
  function changeSpeed(step: 1 | -1) {
    const index = PLAYBACK_SPEEDS.findIndex((rate) => rate >= playback.speed);
    const next =
      PLAYBACK_SPEEDS[
        Math.min(PLAYBACK_SPEEDS.length - 1, Math.max(0, index + step))
      ];
    playback.setSpeed(next);
    notify(`Playing at ${next}× speed.`);
  }
  /** Returns false when the command has nothing to act on. */
  function runShortcut(id: ShortcutId): boolean | void {
    if (id === "palette" || id === "shortcuts") return setModal(id);
    if (!project) return false;
    const at = playback.now();
    switch (id) {
      case "play":
        return playback.toggle();
      case "back":
        return seek(at - SMALL_STEP);
      case "forward":
        return seek(at + SMALL_STEP);
      case "back-far":
        return seek(at - LARGE_STEP);
      case "forward-far":
        return seek(at + LARGE_STEP);
      case "previous-frame":
        return seek(at - FRAME_STEP);
      case "next-frame":
        return seek(at + FRAME_STEP);
      case "clip-start":
        return seek(selected?.start ?? 0);
      case "clip-end":
        return seek(selected?.end ?? project.duration);
      case "slower":
        return changeSpeed(-1);
      case "faster":
        return changeSpeed(1);
      case "loop":
        playback.setLoop(!playback.loop);
        return notify(playback.loop ? "Repeat is off." : "Repeat is on.");
      case "mute":
        playback.setMuted(!playback.muted);
        return notify(playback.muted ? "Sound is on." : "Sound is off.");
      case "fullscreen":
        return toggleFullScreen();
      case "zoom-in":
        return timelineRef.current?.zoomIn();
      case "zoom-out":
        return timelineRef.current?.zoomOut();
      case "zoom-clip":
        return timelineRef.current?.toggleFit();
      case "set-in":
        return selected ? setClipEdge("start") : false;
      case "set-out":
        return selected ? setClipEdge("end") : false;
      case "split":
        return selected ? splitSelectedClip() : false;
      case "new-clip":
        return newClip();
      case "duplicate":
        return selected ? duplicateSelectedClip() : false;
      case "delete":
        return selected ? deleteWhatIsOpen(selected) : false;
      case "add-text":
        return texts.add();
      case "add-sound":
        return effects.add();
      case "bleep":
        return bleeps.toggleHere();
      case "voice-over":
        return openVoice();
      case "chapter":
        // Whoever reads along sees it between the captions.
        if (tab === "clips") setTab("chapters");
        return chapters.add();
      case "show-both":
        return scenes.show();
      case "show-first":
        return scenes.show(0);
      case "show-second":
        return scenes.show(1);
      case "show-closer":
        return scenes.zoom();
      case "previous-clip":
        return stepClip(-1);
      case "next-clip":
        return stepClip(1);
      case "export":
        return selected ? openExport() : false;
      case "undo":
        return undo();
      case "redo":
        return redo();
    }
  }
  useShortcuts(runShortcut);
  const [droppedCaptions, setDroppedCaptions] = useState<readonly File[]>();
  const takesVideos =
    !!media && !!project && !project.audioOnly && !project.cameraAt;
  /** Somebody is choosing what is seen over a clip. */
  const takesCutaways = !!project && !!selected && inspector === "broll";
  const cutawayFiles = (files: readonly File[]) =>
    files.filter((file) => ["picture", "video"].includes(fileKind(file)));
  /** Takes files into the list that is open, if there is one. */
  const addToList = useRef<(files: readonly File[]) => void>(null);
  const dropping = useFileDrop((first, files) => {
    const recorded = files.filter(mayBeHeard);
    // Open dialogs keep their own drop zones, or they have such a list.
    if (modal || deleteId || busy) return addToList.current?.(recorded);
    // What a recorder heard goes along with a video, even if it comes first.
    const { rest, sounds } = soundsApart(files);
    const file = (sounds.length && rest.find(isVideo)) || first;
    const kind = fileKind(file);
    // A project that lost its source gets it back.
    const lost =
      project &&
      !project.demo &&
      !sourceUrl &&
      (file.name === project.fileName ||
        kind === (project.audioOnly ? "music" : "video"));
    if (kind === "project") void restore(file);
    // Only a project of several files has a use for more than one of them.
    else if (lost) relink(project.parts ? rest.filter(mayBeHeard) : [file]);
    else if (kind === "video" && takesCutaways)
      void pictures.add(cutawayFiles(files));
    else if (kind === "video" && takesVideos) openVideos(recorded);
    // An open project has a use for sounds. Without one, they are podcasts.
    else if (kind === "video" || (!project && mayBeHeard(file)))
      importFiles(recorded);
    else if (project && mayBeHeard(file)) takeSounds(recorded, project);
    else if (kind === "captions" && project) {
      // Every video of a project can have a file of its own.
      const own = files.filter((file) => fileKind(file) === "captions");
      setDroppedCaptions(project.parts ? own : [file]);
      setModal("transcript");
    } else if (kind === "picture" && project)
      void pictures.add(cutawayFiles(files));
    else
      notify(
        kind === "captions"
          ? "Open a project first, then drop its captions."
          : kind === "picture"
            ? "Open a project first, then drop pictures for its clips."
            : "Drop a video, a sound file, pictures, captions (SRT or VTT) or a project backup.",
      );
  });
  useOpenedFiles(ready && !modal && !deleteId && !busy, {
    open: (what) => {
      if (what === "new") setModal("import");
      else if (what === "record") setModal("record");
      else if (fileKind(what[0]) === "project") void restore(what[0]);
      else importFiles(what);
    },
    lost: () => notify("The shared file did not get here. Import it instead."),
  });
  usePicturePaste((files) => {
    if (project && !modal && !deleteId && !busy) void pictures.add(files);
  });
  /** Returns whether they are in the project now. */
  function importCues(
    heard: HeardCaptions,
    /** Those whom the captions name. */
    speakers?: SpeakerInfo[],
  ) {
    // Transcription can finish after the user has made other edits.
    const current = projectRef.current;
    if (!current) return false;
    const { read, latin, only, complete, ...captions } = heard;
    // A short video is one clip, unless somebody has made some by now.
    const whole =
      asOneClip.current && !current.clips.length && isShort(current)
        ? clipOfAll(current)
        : undefined;
    const withCaptions = (found: Captions) => {
      const take = (cues: Cue[]) => {
        const captions = { ...found, cues, speakers };
        const next = revise(current, {
          ...(only
            ? addCaptions(current, captions, only)
            : replaceCaptions(current, captions)),
          ...(whole && { clips: [whole] }),
        });
        return complete ? { ...next, ...listenedTo(next, only) } : next;
      };
      const next = take(emphasizeNew(current, found.cues));
      // Highlights are a nicety, and must never keep captions out.
      return mutationError(next)
        ? take(found.cues)
        : planAgain(current, next, seen);
    };
    const original = withCaptions(captions);
    const error = transcriptLimitError(heard.cues) ?? mutationError(original);
    if (error) {
      notify(error);
      return false;
    }
    const named = withNames(read ?? latin ?? captions, readNames());
    const corrected = (read || named.corrected) && withCaptions(named.captions);
    // What was heard is a step of its own, for those who like that better, and
    // so are other letters for the very same words.
    const versions = [original, latin && withCaptions(latin), corrected].filter(
      (version) => !!version && !mutationError(version),
    ) as Project[];
    const next = versions.pop()!;
    const steps = [current, ...versions];
    setHistory((previous) => [
      ...previous.slice(steps.length - 40),
      ...steps.map((project) => ({ project, selectedId })),
    ]);
    setFuture([]);
    lastEdit.current = null;
    commit(next);
    if (whole) pickClip(whole.id);
    transcription.dismiss();
    setDroppedCaptions(undefined);
    setModal((open) => (isAboutCaptions(open) ? null : open));
    turnTo("transcript");
    const people = speakersIn(only ? captions.cues : next.cues).length;
    const { names, open, corrected: count } = named;
    const isCorrected = next === corrected;
    const { length } = only ? named.captions.cues : next.cues;
    const added = [
      `Added ${length} ${length === 1 ? "caption" : "captions"}${only ? ` to ${nameStretches(current, only).names}` : ""}`,
    ];
    if (people > 1) added.push(`spoken by ${people} people`);
    if (latin && next !== original) added.push("written in Latin letters");
    if (isCorrected) {
      if (read && !read.corrected) added.push("written like your script");
      const how = [
        ...(read?.corrected
          ? [`${misheard(read.corrected)} corrected by your script`]
          : []),
        ...(count
          ? [
              names.length > 1
                ? `${count} names written right`
                : `“${names[0]}” written right`,
            ]
          : []),
      ];
      if (how.length) added.push(`with ${how.join(" and ")}`);
    }
    const advice = open
      ? open === 1
        ? " One word may be a name from your list."
        : ` ${open} words may be names from your list.`
      : isCorrected
        ? ""
        : " Review the timing before exporting.";
    notify(
      `${added.join(", ")}.${advice}`,
      next === original
        ? undefined
        : isCorrected
          ? "Keep what was heard"
          : "Keep the Hindi letters",
      open
        ? { label: "Have a look", accept: () => setModal("names") }
        : (latin ?? named.captions).cues.some(({ text }) =>
              hasHindiLetters(text),
            )
          ? {
              label: "Write them in Latin letters",
              accept: () => void writeLatin(),
            }
          : undefined,
    );
    return true;
  }
  /** Captions of a file, also in the letters that somebody wants to have. */
  async function inWantedLetters(captions: HeardCaptions) {
    const isHindi = captions.cues.some(({ text }) => hasHindiLetters(text));
    if (!isHindi || !wantsLatinHindi()) return captions;
    const letters = await import("@/lib/latin-captions").catch(() => undefined);
    return { ...captions, latin: letters?.latinCaptions(captions) };
  }
  function chooseLatin(wanted: boolean) {
    setLatinHindi(wanted);
    keepLatinHindi(wanted);
  }
  /** Writes Hindi with Latin letters, in captions and what is made of them. */
  async function writeLatin() {
    const epoch = editorEpoch.current;
    const letters = await import("@/lib/latin-captions").catch(() => undefined);
    const current = projectRef.current;
    if (!current || epoch !== editorEpoch.current) return;
    if (!letters)
      return notify(
        "Could not load what this needs. Check your connection, then try again.",
      );
    const changes = letters.inLatin(current);
    // Names could not be told as long as they had other letters.
    const { captions, names, corrected } = withNames(changes, readNames());
    if (!updateAlone({ ...changes, ...captions })) return;
    const written =
      names.length > 1
        ? `, with ${corrected} names written right`
        : corrected
          ? `, with “${names[0]}” written right`
          : "";
    notify(
      `Your captions are written in Latin letters now${written}.`,
      "Take it back",
      wantsLatinHindi()
        ? undefined
        : {
            label: "Always do that",
            accept() {
              chooseLatin(true);
              notify("New captions in Hindi get Latin letters from now on.");
            },
          },
    );
  }
  /** Nobody talks in these stretches. That is no edit, either. */
  function rememberSilence(only?: readonly Range[]) {
    const current = projectRef.current;
    if (!current) return;
    const next = revise(current, listenedTo(current, only));
    if (!mutationError(next)) commit(next);
    if (!only) return;
    setModal((open) => (isAboutCaptions(open) ? null : open));
    notify(
      `Nobody was heard talking in ${nameStretches(current, only).names}.`,
    );
  }
  /** Remembers what was read. That is no edit, so there is nothing to undo. */
  function keepScript(text: string) {
    const current = projectRef.current;
    const script = text.trim() ? text : undefined;
    if (!current || current.script === script) return true;
    const next = revise(current, { script });
    const error = mutationError(next);
    if (error) notify(error);
    else commit(next);
    return !error;
  }
  function openTranslation(language?: LanguageName) {
    setTranslateInto(language);
    setModal("translate");
  }
  /** A link leads to a saved translation once, and not every time after it. */
  function closeTranslation() {
    const url = new URL(window.location.href);
    if (url.searchParams.has("translation")) {
      url.searchParams.delete("translation");
      window.history.replaceState(null, "", url);
    }
    setModal(null);
  }
  /** Changes a project from a dialog, which has to say what is in the way. */
  function change(from: (current: Project) => Partial<Project>) {
    const current = projectRef.current;
    if (
      !current ||
      current.id !== project?.id ||
      editorEpoch.current !== editorVersion
    )
      return "This project is not open anymore.";
    const changes = from(current);
    const error = mutationError(revise(current, changes));
    if (!error) updateAlone(changes);
    return error;
  }
  function addTranslation({ language, texts, both }: Translated) {
    const error = change((current) =>
      showTranslation(current, language, texts, { both }),
    );
    if (error) return error;
    setTranscriptIn({ language });
    const { captions, texts: written } = countOf(
      [...texts.keys()].map((id) => ({ id })),
    );
    const what = !written
      ? "captions"
      : captions
        ? "captions and texts"
        : "texts";
    notify(
      both
        ? `Your captions are in two languages now, with ${language} below.`
        : `Your ${what} are in ${language} now.`,
      "Take it back",
    );
  }
  function removeTranslation(language: LanguageName) {
    const isOnClips = projectRef.current?.clips.some(
      ({ translated }) => translated?.[language],
    );
    const error = change((current) => withoutTranslation(current, language));
    if (error) return notify(error);
    setTranscriptIn({ language: "original" });
    notify(
      `${language} is gone from your captions${isOnClips ? " and clips" : ""}.`,
      "Take it back",
    );
  }
  /** Translations took the place of what was said, before they had their own. */
  function restoreOriginals(run: TranslationRun) {
    return change(({ cues }) => ({ cues: withOriginals(cues, run) }));
  }
  /** Somebody writes a translation, next to what was said. */
  function writeTranslation(language: LanguageName) {
    setTranscriptIn({ language, isNew: true });
    closeTranslation();
    showTranscript();
    goOnAt(TRANSCRIPT_LANGUAGE_ID);
  }
  async function saveTranslation(run: TranslationRun) {
    const current = projectRef.current;
    if (
      !current ||
      current.id !== project?.id ||
      editorEpoch.current !== editorVersion
    )
      throw new Error("Project changed. Open the original project to resume.");
    const translations = current.translations ?? [];
    const next = revise(current, {
      translations: (translations.some(({ id }) => id === run.id)
        ? translations.map((saved) => (saved.id === run.id ? run : saved))
        : [...translations, run]
      ).slice(-PROJECT_LIMITS.translationRuns),
    });
    const error = mutationError(next, run.id);
    if (error) throw new Error(error);
    commit(next);
    try {
      await saveProject(next);
    } catch (error) {
      reportStorageError(
        error,
        next.id,
        "Could not save the translation. Download it before closing.",
      );
      throw error;
    }
  }
  /** Corrects captions along with the titles and posts made from them. */
  function correct({ captions, corrected }: Corrected) {
    const current = projectRef.current;
    if (!current) return;
    const clips = correctClips(current.clips, captions.cues, corrected);
    const cues = correctTranslations(captions.cues, corrected);
    const chapters = correctChapters(
      current.chapters,
      captions.cues,
      corrected,
    );
    if (!updateAlone({ ...captions, cues, clips, chapters })) return;
    return clips.filter((clip, at) => clip !== current.clips[at]).length;
  }
  function correctCaptions({ script, count, ...rest }: Correction) {
    if (script !== undefined && !keepScript(script)) return;
    const clips = correct(rest);
    if (clips === undefined) return;
    setModal(null);
    setTab("transcript");
    notify(
      count
        ? `Corrected ${misheard(count)}${alsoInClips(clips)}.`
        : "Your captions have the punctuation of this text now.",
      "Take it back",
    );
  }
  const { suggest } = useCorrections({
    projectRef,
    apply: correct,
    notify,
    onNames: () => setModal("names"),
  });
  function storeWaveform(waveform: Waveform, source: Blob, isWanted = true) {
    const current = projectRef.current;
    if (!current || current.id !== project?.id || source !== mediaRef.current)
      return;
    const next = revise(current, { waveform });
    const error = mutationError(next);
    // What nobody has asked for is no edit. It is stored along with the next
    // one, and never stands in the way of another tab that has the project.
    if (!isWanted && source !== unheard) {
      if (!error) replaceProject({ ...current, waveform });
      return;
    }
    if (error) {
      notify(error);
      return;
    }
    commit(next);
  }
  /** Resolves to whether new captions are in the project now. */
  async function transcribe(
    language: string,
    model: TranscriptionModelId,
    /** Videos that get captions, while those of the others stay. */
    only?: readonly Range[],
  ): Promise<Transcribed> {
    if (transcription.isRunning() || !mediaRef.current) return;
    if (
      faceFraming.session?.busy ||
      reattaching.isRunning() ||
      !listening.givesWay()
    ) {
      notify(
        "Wait for the current framing or waveform operation to finish before transcribing.",
      );
      return;
    }
    return transcription.start(language, model, only);
  }
  const speech: SpeechChoice = {
    model: speechModel,
    onModelChange: (next) => {
      setSpeechModel(next);
      try {
        localStorage.setItem("cliprune:speech-model", next);
      } catch {
        /* Preference is optional when storage is unavailable. */
      }
    },
    language: speechLanguage,
    onLanguageChange: (next) => {
      setSpeechLanguage(next);
      try {
        localStorage.setItem("cliprune:spoken-language", next);
      } catch {
        /* Preference is optional when storage is unavailable. */
      }
    },
    latin: latinHindi,
    onLatinChange: chooseLatin,
  };
  function changeFinder(changes: Partial<FinderOptions>) {
    const next = { ...finder, ...changes };
    setFinder(next);
    try {
      localStorage.setItem("cliprune:finder", serializeFinder(next));
    } catch {
      /* Preferences are optional when storage is unavailable. */
    }
  }
  /** Look for moments, after transcribing a video that has no captions. */
  async function findClips(
    place: FinderPlace,
    model: TranscriptionModelId,
    /** Videos to listen to first, next to others that have captions. */
    only?: readonly Range[],
  ) {
    if (place === "ai" && !settings.key) {
      setModal("settings");
      notify("Add your OpenRouter key, then choose Find clips.");
      return;
    }
    setAnalysisError("");
    const hasNone = !projectRef.current?.cues.length;
    if (hasNone || only) {
      setModal(null);
      setFindsNext(true);
      const heard = await transcribe(speechLanguage, model, only);
      setFindsNext(false);
      // Where nobody talks in some of the videos, the others are still there.
      if (hasNone ? heard !== "added" : !heard) return;
    }
    const current = projectRef.current;
    const { tighten, noise } = finder.finish;
    if (
      current &&
      ((tighten && !knowsPauses(current)) ||
        (noise && !current.waveform?.loudness))
    ) {
      const run = ++finderRun.current;
      await listening.start();
      // Closing the dialog or the project meanwhile calls the search off.
      if (run !== finderRun.current || projectRef.current?.id !== current.id)
        return;
    }
    if (place === "device") suggestOnDevice();
    else {
      // The dialog shows progress, and closing it stops the request.
      setModal((open) => open ?? "analyze");
      await analyze();
    }
  }
  function suggestOnDevice() {
    const current = projectRef.current;
    if (!current) return;
    const clips: Clip[] = suggestClips(current, {
      ...finder,
      taken: takenMoments(current.clips, finder),
    }).map((clip) => ({ ...clip, id: uid() }));
    const ids = clips.map(({ id }) => id);
    const next = finishClips(
      { ...current, clips: [...current.clips, ...clips] },
      ids,
      finder.finish,
      styles.all,
    );
    const problem = clips.length
      ? mutationError(next)
      : `Nothing${current.clips.length ? " new" : ""} stands out at this length. Try another length${finder.focus.trim() ? " or leave out what you are looking for" : ""}.`;
    if (problem) {
      setAnalysisError(problem);
      setModal((open) => open ?? "analyze");
      return;
    }
    if (!update(next)) return;
    cameraWork.assist(ids, finder, current);
    selectClip(clips[0]);
    turnTo("clips");
    setModal((open) => (open === "analyze" ? null : open));
    notify(
      clips.length === 1
        ? "Found one moment, right on your device."
        : `Found ${clips.length} moments, right on your device.`,
      clips.length === 1 ? "Remove it" : "Remove them",
    );
  }
  async function analyze() {
    const project = projectRef.current;
    if (
      !project ||
      analyzing ||
      (analysisController.current && !analysisController.current.signal.aborted)
    )
      return;
    const { minDuration, maxDuration, count, focus } = finder;
    try {
      getProjectSession(project.id).assertWritable();
    } catch (error) {
      setAnalysisError(
        error instanceof Error
          ? error.message
          : "Resolve the project conflict before starting AI work.",
      );
      return;
    }
    const generation = editorEpoch.current;
    const run: AnalysisRun = {
      id: uid(),
      createdAt: Date.now(),
      model: settings.model,
      status: "pending",
      focus,
      minDuration,
      maxDuration,
      count,
      clips: [],
    };
    const pending = {
      ...project,
      analyses: [...(project.analyses ?? []), run],
    };
    const limitError =
      projectLimitError(pending) ??
      projectBackupError(pending, reservedBytes() + 256 * 1024);
    if (limitError || project.clips.length + count > PROJECT_LIMITS.clips) {
      setAnalysisError(
        limitError ??
          `This project supports up to ${PROJECT_LIMITS.clips.toLocaleString()} clips. Remove clips or request fewer suggestions.`,
      );
      return;
    }
    setAnalyzing(true);
    setAnalysisError("");
    const controller = new AbortController();
    analysisController.current = controller;
    setActiveAnalysisId(run.id);
    generationReservations.current.set(run.id, 256 * 1024);
    commit(pending);
    try {
      await saveProject(pending);
      controller.signal.throwIfAborted();
      if (
        projectRef.current?.id !== project.id ||
        editorEpoch.current !== generation
      )
        throw new DOMException("Analysis cancelled", "AbortError");
      const answer = fetch("/api/analyze", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${settings.key}`,
        },
        body: JSON.stringify({
          model: settings.model,
          duration: project.duration,
          cues: project.cues.map(({ start, end, text }) => ({
            start,
            end,
            text,
          })),
          minDuration,
          maxDuration,
          count,
          focus,
          // Where they begin, but not what they are called.
          parts: project.parts?.map(({ start }) => ({ start })),
        }),
      });
      const response = await reach(answer, "the server of this studio");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Analysis failed.");
      if (controller.signal.aborted)
        throw new DOMException("Analysis cancelled", "AbortError");
      const clips: Clip[] = data.clips.map((c: Clip) => ({ ...c, id: uid() }));
      const numeric = (n: unknown) =>
        typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : undefined;
      const completed: AnalysisRun = {
        ...run,
        status: "complete",
        clips,
        usage: {
          promptTokens: numeric(data.usage?.prompt_tokens),
          completionTokens: numeric(data.usage?.completion_tokens),
          cost: numeric(data.usage?.cost),
        },
      };
      const base = projectRef.current;
      if (!base || base.id !== project.id || editorEpoch.current !== generation)
        throw new DOMException("Analysis cancelled", "AbortError");
      // Editing can add clips while the model is working. Keep every result in
      // the notebook even if the project no longer has room to insert them.
      const addedClips =
        base.clips.length + clips.length <= PROJECT_LIMITS.clips ? clips : [];
      const updated = revise(base, {
        clips: [...base.clips, ...addedClips],
        analyses: (base.analyses ?? [run]).map((r) =>
          r.id === run.id ? completed : r,
        ),
      });
      const budgetError = mutationError(updated, run.id);
      if (budgetError) throw new Error(budgetError);
      commit(updated);
      if (addedClips.length) {
        selectClip(addedClips[0]);
        const ids = addedClips.map(({ id }) => id);
        if (Object.values(finder.finish).some(Boolean))
          update(finishClips(updated, ids, finder.finish, styles.all));
        cameraWork.assist(ids, finder);
      }
      turnTo("clips");
      setModal((current) => (current === "analyze" ? null : current));
      try {
        await persistAnalysisRun(project.id, completed, addedClips);
        if (projectRef.current?.id === project.id)
          notify(
            addedClips.length
              ? `Found ${clips.length} new moments. Results and usage saved to your AI notebook.`
              : "Suggestions saved to your AI notebook. Remove some clips before restoring them; this project has reached its clip limit.",
          );
        tellOutside("Your clips are ready", project.name);
      } catch (error) {
        reportStorageError(
          error,
          project.id,
          "Your suggestions are ready, but could not be saved. Download a project backup to keep them.",
        );
      }
    } catch (e) {
      const cancelled = controller.signal.aborted;
      const message = (
        e instanceof Error ? e.message : "Analysis failed."
      ).slice(0, 2000);
      const failedRun: AnalysisRun = {
        ...run,
        status: cancelled ? "cancelled" : "error",
        error: cancelled ? undefined : message,
      };
      const current = projectRef.current;
      if (current?.id === project.id && editorEpoch.current === generation) {
        commit({
          ...current,
          analyses: (current.analyses ?? [run]).map((r) =>
            r.id === run.id ? failedRun : r,
          ),
        });
      }
      if (editorEpoch.current === generation) {
        await persistAnalysisRun(project.id, failedRun).catch((error) =>
          reportStorageError(
            error,
            project.id,
            "Could not save analysis history. Download a project backup.",
          ),
        );
        if (!cancelled) {
          setAnalysisError(message);
          tellOutside("Finding clips needs attention", message);
        }
      }
    } finally {
      releaseGeneration(run.id);
      if (analysisController.current === controller) {
        analysisController.current = null;
        setActiveAnalysisId(undefined);
        setAnalyzing(false);
      }
    }
  }
  return (
    <div className={`app ${project ? "editing" : ""}`}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <main id="main" className="main">
        {!project ? (
          <Dashboard
            projects={projects}
            ready={ready}
            busy={busy}
            covered={modal !== null}
            onFiles={importFiles}
            onDialog={openDialog}
            onDemo={openSample}
            onOpen={openSaved}
            onDelete={async (id) => {
              try {
                const stored = await loadProject(id);
                if (!stored) {
                  setProjects(await listProjects());
                  return;
                }
                setDeleteRevision(stored.revision);
                setDeleteId(id);
              } catch {
                notify("Could not read this project before deletion.");
              }
            }}
          />
        ) : (
          <div className="editor">
            <h1 className="sr-only">ClipRune video editor</h1>
            <EditorHeader
              name={project.name}
              source={sourceWord(project)}
              status={
                conflictId === project.id ? "Changes in another tab" : saveState
              }
              problem={saveState === "Save failed" || conflictId === project.id}
              canUndo={history.length > 0}
              canRedo={future.length > 0}
              canExport={!!selected}
              clipCount={project.clips.length}
              onName={(name) => update({ name })}
              onHome={goHome}
              onOpen={openDialog}
              onVideos={media ? () => openVideos() : undefined}
              onUndo={undo}
              onRedo={redo}
              onBackup={backupProject}
              onExport={() => openExport()}
              onExportSound={() => openExport("sound")}
            />
            {transcribing && !isAboutCaptions(modal) && (
              <TranscriptionStatus
                inCloud={transcription.inCloud}
                message={transcription.status}
                next={findsNext ? "Then ClipRune picks your clips." : undefined}
                onCancel={transcription.cancel}
              />
            )}
            {transcriptionProblem &&
              !transcribing &&
              !isAboutCaptions(modal) && (
                <TranscriptionFailure
                  problem={transcriptionProblem}
                  onKeep={transcription.keepBegun}
                  onReview={() => setModal("transcript")}
                  onDismiss={transcription.dismiss}
                />
              )}
            {conflictId === project.id && (
              <ProjectConflictNotice
                onBackup={backupProject}
                onReload={reloadSavedVersion}
                working={
                  analyzing || transcribing || !!faceFraming.session?.busy
                }
              />
            )}
            {!sourceUrl && !project.demo && (
              <div className="missing-media">
                {attaching ? (
                  <>
                    <LoaderCircle
                      size={17}
                      className="spin"
                      aria-hidden="true"
                    />
                    <span>
                      {reattaching.preparation
                        ? describePreparation(reattaching.preparation)
                        : `Getting your ${sourceWord(project)} ready. Big files take a moment.`}
                    </span>
                    {reattaching.preparation && (
                      <button
                        className="text-link"
                        onClick={reattaching.cancel}
                      >
                        Cancel
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <Film size={17} />
                    <span>
                      Attach{" "}
                      <strong>
                        {project.parts && !nameAdded(project)
                          ? filesOf(project.parts)
                          : project.fileName}
                      </strong>{" "}
                      to preview and export this project.
                      {nameAdded(project) &&
                        ` Without that file, the original ${project.parts ? `${sourceWord(project)}s have` : `${sourceWord(project)} has`} everything but ${nameAdded(project)}.`}
                    </span>
                    <button
                      className="text-link"
                      onClick={() => relinkRef.current?.click()}
                    >
                      {`Attach ${sourceWord(project)}${project.parts ? "s" : ""}`}
                    </button>
                  </>
                )}
              </div>
            )}
            <input
              ref={relinkRef}
              className="sr-only"
              type="file"
              multiple={!!project.parts}
              // A recording can be in the same kinds of files as a video.
              accept={project.audioOnly ? RECORDED_FILES : VIDEO_FILES}
              aria-label={`Reattach source ${sourceWord(project)}`}
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                // Choosing the same file again has to count as well.
                e.target.value = "";
                if (files.length) relink(files);
              }}
            />
            <div className="editor-grid" data-pane={mobilePane}>
              <ClipPanel
                key={project.id}
                project={project}
                sourceUrl={sourceUrl}
                tab={tab}
                onTab={setTab}
                selectedId={selectedId}
                time={time}
                playing={playing}
                busy={modal !== null}
                canFind={canFind}
                polishing={polishing}
                awaited={transcribing && findsNext}
                search={search}
                clipActions={{
                  onSelect: (clip) => {
                    selectClip(clip);
                    setMobilePane("preview");
                  },
                  onCreate: newClip,
                  onUseAll: clipOfEverything,
                  onUseEach: anyPartFits ? clipOfEveryPart : undefined,
                  onVideos: media ? () => openVideos() : undefined,
                  onDuplicate: duplicateSelectedClip,
                  onDelete: deleteSelectedClip,
                  onRename: renameClip,
                  onPolish: (ids) => void polish(ids),
                  onReel: () => setModal("reel"),
                  onAnalyze: () => setModal("analyze"),
                  onTranscript: () => setModal("transcript"),
                }}
                transcript={{
                  hearing: transcribing
                    ? {
                        hasBegun: transcription.listens,
                        heard: transcription.heard,
                        findsClips: findsNext,
                      }
                    : undefined,
                  listsSpeakers,
                  onListSpeakers: setListsSpeakers,
                  language: transcriptLanguage,
                  onLanguage: (language) => setTranscriptIn({ language }),
                  onRemoveLanguage: removeTranslation,
                  seek,
                  onPlayFrom: playback.playFrom,
                  update,
                  notify,
                  suggest,
                  onTranscript: () => setModal("transcript"),
                  onListen: media ? () => setModal("listen") : undefined,
                  onFindClips: canFind ? () => setModal("analyze") : undefined,
                  onUseAll: clipOfEverything,
                  onTranslate: openTranslation,
                  onLatin: () => void writeLatin(),
                  onCorrect: () => setModal("correct"),
                  onCreateClip: clipFromTranscript,
                  onChapter: chapters.add,
                  onOpenChapter: writeChapter,
                  onCaptions: () => {
                    showTool("captions", "captions.speakers");
                    goOnAt(CAPTION_SPEAKERS_ID);
                  },
                }}
                chapters={{
                  tools: chapters,
                  seek,
                  onCaptions: () => setModal("transcript"),
                  onSettings: () => setModal("settings"),
                  onClips: clipOfEveryChapter,
                  onPost: () => showTool("post"),
                }}
              />
              <PreviewPanel
                project={visualProject ?? project}
                clip={shownClip}
                playback={playback}
                isCovered={
                  modal === "voice" ||
                  modal === "separate" ||
                  modal === "framing"
                }
                videoRef={videoRef}
                screenRef={screenRef}
                sourceUrl={sourceUrl}
                mediaFrame={pictureFrame}
                onFrame={() => setMediaFrame((frame) => frame + 1)}
                onError={() =>
                  notify(
                    `The source ${project.audioOnly ? "recording" : "video"} could not be decoded by this browser.`,
                  )
                }
                written={written}
                onStyle={updateFromPicture}
                onCutaways={(broll) => update({ broll })}
                onText={(text) => {
                  if (text === "headline") texts.open(TITLE);
                  showTool(TOOL_OF[text], SECTION_OF[text]);
                }}
                scenes={scenes}
                onProblem={notify}
                onFullScreen={toggleFullScreen}
              />
              <EditorTimeline
                key={`${project.id}:${sourceUrl ?? "demo"}`}
                ref={timelineRef}
                project={shownProject ?? project}
                selected={shownClip}
                focusPoints={movingPoints(visualProject ?? project)}
                time={time}
                playing={playing}
                now={playback.now}
                seek={seek}
                sourceUrl={sourceUrl}
                busy={modal !== null}
                media={media}
                onSelect={selectClip}
                onResize={updateClip}
                onEdgeHere={setClipEdge}
                onSplit={splitSelectedClip}
                cutaways={{
                  version: pictures.version,
                  opened: inspector === "broll" ? pictures.opened : undefined,
                  onOpen: (id) => {
                    const item = project.broll?.find((item) => item.id === id);
                    pictures.open(id);
                    showTool("broll");
                    if (item) seek(momentOf(item, time, selected));
                  },
                  onDraft: setMovedBroll,
                  onChange: (items) => update({ broll: sortCutaways(items) }),
                }}
                texts={{ ...written, onDraft: setMovedTexts }}
                sounds={{
                  project: visualProject ?? project,
                  own: library.sounds,
                  opened: inspector === "sound" ? effects.opened : undefined,
                  onOpen: openSound,
                  onDraft: setMovedSounds,
                  // Two drags are two steps back.
                  onChange: (items) => void effects.put(items, updateAlone),
                }}
                bleeps={{
                  hidden: bleeps.hidden,
                  opened: inspector === "sound" ? bleeps.opened : undefined,
                  onOpen: openBleep,
                  onChange: (item, range) =>
                    bleeps.move(item, range, updateAlone),
                }}
                chapters={{
                  onWrite: writeChapter,
                  onChange: (chapters) => updateAlone({ chapters }),
                }}
                views={
                  visualProject && !visualProject.demo
                    ? {
                        project: visualProject,
                        opened:
                          inspector === "frame"
                            ? scenes.openedAt(scenesOf(visualProject), time)
                            : undefined,
                        onDraft: setMovedScenes,
                        onOpen: (stretch) => {
                          scenes.open(stretch);
                          showTool("frame", "frame.scenes");
                        },
                        onChange: scenes.put,
                      }
                    : undefined
                }
                listening={hearing}
                blocked={listeningBlocked}
                hearsItself={isQuickToHear && !listening.failure}
              />
              <Inspector
                tab={inspector}
                onTab={(tool) => {
                  // Nobody asked for the title here: start at the top.
                  if (texts.opened === TITLE) texts.open();
                  setInspector(tool);
                }}
                project={project}
                styled={visualProject ?? project}
                clip={selected}
                scope={scope}
                onScope={changeScope}
                source={{
                  videoRef,
                  mediaFrame: pictureFrame,
                  time,
                  playing,
                }}
                settings={settings}
                emphasis={{
                  keywordCount: project.cues.filter(
                    (cue) => emphasisScope(cue) && !!cue.keywords?.length,
                  ).length,
                  emojiCount: project.cues.filter(
                    (cue) => emphasisScope(cue) && !!cue.emoji,
                  ).length,
                  busy: emphasisBusy,
                  canUseAi: !!settings.key.trim(),
                  onQuick: () => void pickEmphasis("quick"),
                  onAi: () => void pickEmphasis("ai"),
                }}
                faceFraming={{
                  reason: noFraming,
                  waiting: isListening,
                  onSuggest: suggestFaceFraming,
                  onShare: () => followFacesIn(selected && [selected]),
                  onFollowAll,
                  search,
                }}
                listening={{
                  ...hearing,
                  available: !!media,
                  blocked: listeningBlocked,
                  pauses,
                }}
                sound={{
                  ...sound,
                  library,
                  // The panel shows what is wrong with a file.
                  onAddMusic: (file, missing) =>
                    void addMusic(file, missing).catch(() => {}),
                  effects,
                  onShow: openSound,
                  bleeps,
                  onShowBleep: openBleep,
                  onFindBleeps: () => goToSection("sound.bleeps"),
                  onTalkOver: openVoice,
                  onSeparate: () => openSeparate(),
                }}
                texts={texts}
                onShowText={openText}
                pictures={pictures}
                posts={posts}
                notify={notify}
                seek={seek}
                onPlayFrom={playback.playFrom}
                update={update}
                updateStyle={updateAppearance}
                updateFocus={updateFocus}
                onSwapViews={swapBothViews}
                scenes={scenes}
                director={{
                  reason: noDirecting,
                  waiting: isListening,
                  onDirect: () => directIn(selected && [selected]),
                  onDirectAll,
                  search,
                }}
                updateClip={updateClip}
                onWrite={writeOnClip}
                styles={styles}
                onStyle={restyle}
                onSaveStyle={nameStyle}
                onLikeAll={dropOwnStyle}
                onStyleToAll={copyStyleToAll}
                onSpeedToAll={copySpeedToAll}
                onTranscribe={() => setModal("transcript")}
                onSpeakers={showSpeakers}
                onTranslate={openTranslation}
              />
            </div>
            <div className="mobile-bar">
              <UndoRedo
                className="mobile-history"
                canUndo={history.length > 0}
                canRedo={future.length > 0}
                onUndo={undo}
                onRedo={redo}
              />
              <nav className="mobile-tabs" aria-label="Editor sections">
                {(
                  [
                    ["clips", "Clips", Scissors],
                    ["preview", "Preview", Play],
                    ["style", "Style", SlidersHorizontal],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    className={mobilePane === id ? "active" : ""}
                    aria-pressed={mobilePane === id}
                    onClick={() => setMobilePane(id)}
                  >
                    <Icon size={18} />
                    {label}
                  </button>
                ))}
              </nav>
            </div>
          </div>
        )}
      </main>
      {modal === "storage" && (
        <StorageDialog
          activeProject={project}
          activeMedia={media}
          music={library}
          onOffline={() => setModal("offline")}
          onClose={() => setModal(null)}
          onSaveError={(error, id) =>
            reportStorageError(error, id, "Could not remove the stored video.")
          }
          onRemoved={(id) => {
            if (projectRef.current?.id === id) {
              transcription.stop();
              stopPlayback();
              setSourceMedia(undefined);
              mediaNeedsSave.current = false;
              setSourceUrl(undefined);
            }
          }}
        />
      )}
      {modal === "offline" && (
        <OfflineDialog
          speech={localSpeechModel(speechModel, speechLanguage)}
          onStorage={() => setModal("storage")}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "import" && (
        <ImportDialog
          busy={busy}
          styles={styles}
          preparation={importing.preparation}
          onCancel={importing.cancel}
          refusal={refusal}
          onClose={closeImport}
          onFiles={importFiles}
          onRecord={() => setModal("record")}
          onRestore={restore}
          onLink={importLink}
          onCancelLink={() => linkController.current?.abort()}
          linkProgress={linkProgress}
        />
      )}
      {modal === "videos" && project && media && (
        <VideosDialog
          project={project}
          media={media}
          files={several}
          clip={selected}
          drops={{ hovering: dropping, ref: addToList }}
          busy={busy}
          onClose={() => setModal(null)}
          onApart={(files) => {
            setModal(null);
            importFiles(files);
          }}
          onOver={(files) => {
            setModal(null);
            showTool("broll");
            void pictures.add(files);
          }}
          onSounds={openSeparate}
          onChange={changeVideos}
        />
      )}
      {modal === "voice" && project && selected && media && (
        <VoiceDialog
          project={project}
          clip={selected}
          media={media}
          voice={voice}
          screen={{ playback, videoRef, mediaFrame: pictureFrame }}
          drops={{ hovering: dropping, ref: addToList }}
          busy={busy}
          onTalking={setTalking}
          onAdd={(voiceOver, written) =>
            addVoice(selected.id, voiceOver, written)
          }
          onClose={() => setModal(null)}
        />
      )}
      {modal === "separate" && project && media && (
        <SeparateDialog
          project={project}
          media={media}
          files={several}
          screen={{ playback, videoRef, mediaFrame: pictureFrame }}
          drops={{ hovering: dropping, ref: addToList }}
          busy={busy}
          onAdd={addSeparate}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "several" && (
        <JoinDialog
          files={several}
          styles={styles}
          drops={{ hovering: dropping, ref: addToList }}
          busy={busy}
          refusal={refusal?.reason}
          onClose={closeImport}
          onFile={(...chosen) => void importWith(...chosen)}
          onApart={(files) => void importApart(files)}
          onJoined={(...made) => void importJoined(...made)}
        />
      )}
      {modal === "record" && (
        <RecordDialog
          busy={busy}
          refusal={refusal?.reason}
          onUse={(take, options) => void takeRecording(take, options)}
          onClose={closeImport}
        />
      )}
      {modal === "settings" && (
        <SettingsDialog
          settings={settings}
          onClose={leaveSettings}
          onSave={(s) => {
            setSettings(s);
            try {
              localStorage.setItem("cliprune:model", s.model);
              localStorage.setItem("cliprune:image-model", s.imageModel);
              localStorage.setItem("cliprune:image-quality", s.imageQuality);
              if (s.downloader)
                localStorage.setItem("cliprune:downloader", s.downloader);
              else localStorage.removeItem("cliprune:downloader");
            } catch {
              /* The API key is deliberately never persisted. */
            }
            leaveSettings();
            notify("AI settings saved for this tab.");
          }}
        />
      )}
      {modal === "framing" && faceFraming.session && media && (
        <FaceFramingDialog
          project={faceFraming.session.target.project}
          clip={faceFraming.session.target.clip}
          sourceBlob={media}
          progress={faceFraming.session.progress}
          plan={faceFraming.session.plan}
          error={faceFraming.session.error}
          busy={faceFraming.session.busy}
          onClose={faceFraming.stop}
          onApply={faceFraming.apply}
          onRetry={() => void faceFraming.start()}
        />
      )}
      {isAboutCaptions(modal) && project && (
        <TranscriptDialog
          project={project}
          files={droppedCaptions}
          listens={modal === "listen"}
          hasMedia={!!media}
          mediaBytes={media?.size}
          onClose={() => {
            setDroppedCaptions(undefined);
            setModal(null);
          }}
          onImport={async (cues, speakers, only) => {
            const captions = await inWantedLetters({ cues, only });
            const current = projectRef.current;
            if (
              current?.id !== project.id ||
              editorEpoch.current !== editorVersion ||
              current.cues !== project.cues
            ) {
              notify(
                "The project or captions changed. Import the transcript again to replace the current captions.",
              );
              return;
            }
            importCues(captions, speakers);
          }}
          onTranscribe={async (script, only) => {
            if (!keepScript(script)) return;
            // Nobody who only wants to have captions has to look for clips.
            asOneClip.current = modal === "listen";
            await transcribe(speechLanguage, speechModel, only);
            asOneClip.current = false;
          }}
          {...speech}
          hasKey={!!settings.key.trim()}
          problem={transcriptionProblem}
          onKeepBegun={transcription.keepBegun}
          onDismissProblem={transcription.dismiss}
          busy={transcribing}
          status={transcription.status}
          onCancel={transcription.cancel}
        />
      )}
      {(modal === "correct" || modal === "names") && project && (
        <CorrectDialog
          project={project}
          first={modal === "correct" && project.script ? "script" : "names"}
          hearing={{
            time,
            playing: playback.playing,
            onHear: sourceUrl ? playback.playFrom : undefined,
            onStop: () => seek(time),
          }}
          onApply={correctCaptions}
          onLatin={() => void writeLatin()}
          onLeave={() => {
            stopPlayback();
            setModal(null);
            notify("These words are left alone from now on.");
          }}
          onClose={() => {
            stopPlayback();
            setModal(null);
          }}
        />
      )}
      {modal === "translate" && project && (
        <TranslationDialog
          project={project}
          language={translateInto}
          runId={
            new URL(window.location.href).searchParams.get("translation") ??
            undefined
          }
          apiKey={settings.key}
          model={settings.model}
          keeper={{
            save: saveTranslation,
            reserve: reserveGeneration,
            release: releaseGeneration,
          }}
          onApply={addTranslation}
          onRestore={restoreOriginals}
          onDelete={(id) => deleteSavedResult("translations", id)}
          onWrite={writeTranslation}
          onSettings={(language) => {
            setTranslateInto(language);
            setAfterSettings("translate");
            setModal("settings");
          }}
          onClose={closeTranslation}
        />
      )}
      {modal === "batch" && project && (
        <BatchExportDialog
          project={project}
          sourceUrl={sourceUrl}
          sourceBlob={media}
          seen={seen}
          search={search}
          only={batchClip}
          onTranslate={openTranslation}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "reel" && project && (
        <ReelDialog
          project={project}
          onMake={addReel}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "export" && project && selected && (
        <ExportDialog
          project={projectForClip(project, selected)}
          clip={selected}
          sourceUrl={sourceUrl}
          sourceBlob={media}
          search={search?.ids.includes(selected.id) ? search : undefined}
          onlySound={onlySound}
          onEditPost={(post) => {
            setModal(null);
            showTool("post");
            if (!clipIn(selected, shownLanguage(project, selected)).post)
              savePosts(
                new Map([[selected.id, post]]),
                draftLanguage(project, selected),
              );
          }}
          onMoreShapes={() => openBatchExport(selected.id)}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "analyze" && project && (
        <FindClipsDialog
          project={project}
          mediaBytes={media?.size}
          own={styles.own}
          options={finder}
          onOptions={changeFinder}
          speech={speech}
          aiModel={settings.model}
          hasKey={!!settings.key.trim()}
          busy={
            analyzing
              ? "Looking for your best moments…"
              : transcribing
                ? "Still listening to your video…"
                : listening.busy && !listening.canWait
                  ? `Listening for pauses… ${Math.round(listening.share * 100)}%`
                  : undefined
          }
          error={analysisError}
          onFind={findClips}
          onTranscript={() => setModal("transcript")}
          onSettings={() => setModal("settings")}
          onClose={() => {
            finderRun.current++;
            analysisController.current?.abort();
            setModal(null);
          }}
        />
      )}
      {modal === "history" && project && (
        <AnalysisHistory
          project={project}
          activeRunId={activeAnalysisId}
          onDelete={(id) => deleteSavedResult("analyses", id)}
          onClose={() => setModal(null)}
          onNotify={notify}
          onRestore={(clips) => {
            const restored = clips.map((c) => ({ ...c, id: uid() }));
            if (!update({ clips: [...project.clips, ...restored] })) return;
            if (restored[0]) selectClip(restored[0]);
            setModal(null);
            turnTo("clips");
            notify("Saved suggestions restored. No new AI request was made.");
          }}
        />
      )}
      {modal === "palette" && (
        <CommandPalette
          commands={() =>
            project
              ? editorCommands({
                  project: visualProject ?? project,
                  views:
                    selected &&
                    !project.demo &&
                    visualProject?.frameMode === "split"
                      ? viewNames(visualProject)
                      : undefined,
                  canFind,
                  run: runShortcut,
                  open: openDialog,
                  onTab: showTool,
                  onSection: goToSection,
                  onUseAll: clipOfEverything,
                  onUseEach: anyPartFits ? clipOfEveryPart : undefined,
                  onChapters: () => {
                    showChapters();
                    if (!project.chapters && project.cues.length)
                      chapters.find("device");
                  },
                  onUseChapters: clipOfEveryChapter,
                  onChapterTexts:
                    selected && chapterStops(project, selected).length
                      ? texts.addChapters
                      : undefined,
                  onChapter: seek,
                  onVideos: media ? () => openVideos() : undefined,
                  onSeparate:
                    media && !project.demo ? () => openSeparate() : undefined,
                  onAspect: (aspect) => updateAppearance({ aspect }),
                  styles: styles.all,
                  onStyle: restyle,
                  onSaveStyle: nameStyle,
                  onOnlySound: selected && (() => openExport("sound")),
                  onPolish: selected && (() => void polish([selected.id])),
                  onPolishAll: () => void polish(),
                  onSuggestFraming: noFraming ? undefined : suggestFaceFraming,
                  onFollowFaces: onFollowAll,
                  director: noDirecting
                    ? undefined
                    : {
                        name: directorName(projectForClip(project, selected)),
                        onDirect: () => {
                          directIn(selected && [selected]);
                          showTool("frame", "frame.scenes");
                        },
                        onDirectAll,
                      },
                  onBackground: canShowPeople(project)
                    ? (behindPeople) => {
                        updateAppearance({ behindPeople });
                        showTool("effects", "effects.behind");
                      }
                    : undefined,
                  onLettersBehind:
                    selected && canShowPeople(project)
                      ? () => texts.add(undefined, true)
                      : undefined,
                  onEvenLoudness: () => {
                    updateAppearance({ evenLoudness: true });
                    showTool("sound", "sound.voices");
                  },
                  onRemoveNoise: () => {
                    updateAppearance({ noise: "remove" });
                    showTool("sound", "sound.voices");
                  },
                  onBleep: () => {
                    // Whoever hides all of them already keeps that.
                    if (!visualProject?.bleep || visualProject.bleep === "keep")
                      updateAppearance({ bleep: "strong" });
                    goToSection("sound.bleeps");
                  },
                  onSound: effects.add,
                  onSoundsByThemselves: () => {
                    updateAppearance({ soundFor: [...HAPPENINGS] });
                    showTool("sound", "sound.effects");
                  },
                  onSpeed:
                    selected &&
                    ((speed) => {
                      updateClip({ speed: withSpeed(selected, speed).speed });
                      showTool("tighten", "tighten.speed");
                    }),
                  onClip: selectClip,
                  onTranscriptTab: showTranscript,
                  onLanguages: (changes) => {
                    updateAppearance(changes);
                    showTool("captions", "captions.languages");
                  },
                  onLatin: project.cues.some(({ text }) =>
                    hasHindiLetters(text),
                  )
                    ? () => void writeLatin()
                    : undefined,
                  onSpeakers: showSpeakers,
                  onBackup: backupProject,
                  onHome: goHome,
                  theme,
                })
              : dashboardCommands({
                  projects,
                  open: openDialog,
                  onOpen: openSaved,
                  onDemo: openSample,
                  onShortcuts: () => setModal("shortcuts"),
                  theme,
                })
          }
          searchCaptions={
            project
              ? (query) => captionCommands(project, query, seek)
              : undefined
          }
          onClose={() => setModal(null)}
        />
      )}
      {modal === "help" && (
        <HelpDialog
          onSearch={project ? () => setModal("palette") : undefined}
          onShortcuts={() => setModal("shortcuts")}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "shortcuts" && (
        <ShortcutsDialog onClose={() => setModal(null)} />
      )}
      {deleteId && (
        <Dialog title="Delete this project?" onClose={() => setDeleteId(null)}>
          <p className="muted">
            This removes the project and its saved video from this browser. Your
            original file is unaffected.
          </p>
          <div className="dialog-actions">
            <button
              className="button secondary"
              onClick={() => setDeleteId(null)}
            >
              Keep project
            </button>
            <button
              className="button destructive"
              onClick={async () => {
                try {
                  await deleteProject(deleteId, deleteRevision);
                  void deleteProjectBrollImages(deleteId).catch(() => {});
                  const remaining = await listProjects();
                  void keepCovers(remaining.map(({ id }) => id)).catch(
                    () => {},
                  );
                  setProjects(remaining);
                  setDeleteId(null);
                  notify("Project deleted.");
                } catch (error) {
                  setDeleteId(null);
                  setProjects(await listProjects().catch(() => []));
                  notify(
                    error instanceof ProjectConflictError
                      ? "This project changed after you opened the delete dialog. Review it before deleting."
                      : "Could not delete this project.",
                  );
                }
              }}
            >
              Delete project
            </button>
          </div>
        </Dialog>
      )}
      {dropping && !modal && (
        <div className="drop-overlay">
          <Upload size={38} />
          <strong>{project ? "Drop it in" : "Drop to start a project"}</strong>
          <p>
            {!project
              ? "A video starts a new project. A project backup picks up where you left off."
              : takesCutaways
                ? "Pictures and videos are shown over this clip, from the playhead on. Music and captions (SRT or VTT) go into this project."
                : takesVideos
                  ? "Videos, music, pictures and captions (SRT or VTT) go into this project. A project backup opens as a new one."
                  : "Captions (SRT or VTT) and music go into this project. A video or a project backup opens as a new one."}
          </p>
        </div>
      )}
      {toast && (
        <Toast
          notice={toast}
          covered={modal !== null || deleteId !== null}
          onUndo={() => {
            setToast(null);
            undo();
          }}
          onDismiss={dismissToast}
        />
      )}
    </div>
  );
}
