"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  History,
  HardDrive,
  Layers,
  Download,
  Film,
  LayoutGrid,
  LoaderCircle,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
} from "lucide-react";
import {
  type Project,
  type AnalysisRun,
  type Clip,
  type Cue,
  type VisualSettings,
  createProject,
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
import {
  formatTime,
  speechChunksToCues,
  serializeSubtitles,
} from "@/lib/transcript";
import { download, inspectVideo, safeName } from "@/lib/media";
import { runTranscriptionJob } from "@/lib/transcription-job";
import { Dialog } from "./dialog";
import { ImportDialog } from "./import-dialog";
import { SettingsDialog, type Settings } from "./settings";
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_IMAGE_QUALITY,
  DEFAULT_TEXT_MODEL,
  MODEL_ID_PATTERN,
  getImageModel,
  getImageQuality,
} from "@/lib/ai-models";
import { TranscriptDialog } from "./transcript-dialog";
import {
  TranscriptionFailure,
  TranscriptionStatus,
} from "./transcription-status";
import {
  DEFAULT_TRANSCRIPTION_MODEL,
  getCloudSpeechModel,
  getSpeechModel,
  getTranscriptionModel,
  type TranscriptionModelId,
} from "@/lib/speech-models";
import { cutAt, retighten } from "@/lib/cuts";
import { MAX_CLOUD_BYTES as MAX_IMPORT_BYTES } from "@/lib/cloud-limits";
import { aiEmphasis, applyEmphasis, heuristicEmphasis } from "@/lib/emphasis";
import { TightenPanel } from "./tighten-panel";
import { BrollPanel } from "./broll-panel";
import { deleteProjectBrollImages, loadBrollImages } from "@/lib/broll-store";
import { ExportDialog } from "./export-dialog";
import { StorageDialog } from "./storage-dialog";
import { FramingControls } from "./framing-controls";
import { FaceFramingDialog } from "./face-framing-dialog";
import { useFaceFraming } from "./use-face-framing";
import { faceFramingUnavailableReason } from "@/lib/face-framing-target";
import { EditorTimeline } from "./editor-timeline";
import type { Waveform } from "@/lib/waveform";
import type { Word } from "@/lib/types";
import { Preview } from "./preview";
import { ClipPanel } from "./clip-panel";
import { Dashboard } from "./dashboard";
import { CaptionControls } from "./caption-controls";
import { projectForClip, applyAppearance } from "@/lib/appearance";
import {
  PROJECT_LIMITS,
  projectLimitError,
  transcriptLimitError,
} from "@/lib/project-limits";
import { BatchExportDialog } from "./batch-export-dialog";
import { TranslationDialog } from "./translation-dialog";
import { AnalysisHistory } from "./analysis-history";
export function Studio() {
  const [projects, setProjects] = useState<Project[]>([]),
    [project, setProject] = useState<Project | null>(null),
    [ready, setReady] = useState(false);
  const [modal, setModal] = useState<
      | "import"
      | "settings"
      | "transcript"
      | "analyze"
      | "export"
      | "help"
      | "history"
      | "batch"
      | "translate"
      | "storage"
      | "framing"
      | null
    >(null),
    [settings, setSettings] = useState<Settings>({
      key: "",
      model: DEFAULT_TEXT_MODEL,
      imageModel: DEFAULT_IMAGE_MODEL,
      imageQuality: DEFAULT_IMAGE_QUALITY,
    });
  const [toast, setToast] = useState(""),
    [busy, setBusy] = useState(false),
    [sourceUrl, setSourceUrl] = useState<string>(),
    [media, setMedia] = useState<Blob>();
  const [selectedId, setSelectedId] = useState<string | null>(null),
    [time, setTime] = useState(0),
    [playing, setPlaying] = useState(false),
    [tab, setTab] = useState<"clips" | "transcript">("clips"),
    [inspector, setInspector] = useState<
      "captions" | "frame" | "tighten" | "broll"
    >("captions"),
    // Phones show one editor pane at a time; wider screens ignore this.
    [mobilePane, setMobilePane] = useState<"clips" | "preview" | "style">(
      "preview",
    );
  const [styleScope, setStyleScope] = useState<"all" | "clip">("all");
  const [activeAnalysisId, setActiveAnalysisId] = useState<string>();
  const [conflictId, setConflictId] = useState<string>();
  const [deleteRevision, setDeleteRevision] = useState<number>();
  const editorEpoch = useRef(0);
  const [editorVersion, setEditorVersion] = useState(0);
  const [mediaFrame, setMediaFrame] = useState(0);
  const [waveformBusy, setWaveformBusy] = useState(false);
  const [saveState, setSaveState] = useState("Saved on this device"),
    [deleteId, setDeleteId] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false),
    [transcribeStatus, setTranscribeStatus] = useState(""),
    [transcribeError, setTranscribeError] = useState(""),
    [speechLanguage, setSpeechLanguage] = useState("english"),
    [speechModel, setSpeechModel] = useState<TranscriptionModelId>(
      DEFAULT_TRANSCRIPTION_MODEL,
    ),
    [analyzing, setAnalyzing] = useState(false),
    [analysisError, setAnalysisError] = useState("");
  const [minDuration, setMinDuration] = useState(15),
    [maxDuration, setMaxDuration] = useState(60),
    [clipCount, setClipCount] = useState(5),
    [focus, setFocus] = useState("");
  const [history, setHistory] = useState<Project[]>([]),
    [future, setFuture] = useState<Project[]>([]);
  const videoRef = useRef<HTMLVideoElement>(null),
    analysisController = useRef<AbortController | null>(null),
    relinkRef = useRef<HTMLInputElement>(null);
  const transcriptionController = useRef<AbortController | null>(null);
  const projectRef = useRef<Project | null>(null),
    transcriptionRun = useRef(0);
  const generationReservations = useRef(new Map<string, number>());
  const pendingMedia = useRef<Promise<void> | null>(null);
  const mediaRef = useRef<Blob | undefined>(undefined);
  const mediaNeedsSave = useRef(false);
  const navigationVersion = useRef(0);
  const setSourceMedia = useCallback((blob: Blob | undefined) => {
    if (mediaRef.current !== blob) setTranscribeError("");
    mediaRef.current = blob;
    setMedia(blob);
  }, []);
  const replaceProject = useCallback((next: Project | null) => {
    projectRef.current = next;
    setProject(next);
  }, []);
  const unsaved = useRef(false);
  const selected = project?.clips.find((c) => c.id === selectedId);
  const [emphasisBusy, setEmphasisBusy] = useState(false);
  const [linkProgress, setLinkProgress] = useState<{
    loaded: number;
    total?: number;
  } | null>(null);
  const linkController = useRef<AbortController | null>(null);
  const brollProjectId = project?.id;
  const brollItems = project?.broll;
  useEffect(() => {
    if (!brollProjectId || !brollItems?.length) return;
    let current = true;
    void loadBrollImages(brollProjectId, brollItems)
      .then(() => current && setMediaFrame((frame) => frame + 1))
      .catch(() => {});
    return () => {
      current = false;
    };
    // Reload only when a project opens or its list of cutaways changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brollProjectId, brollItems?.length]);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const visualProject = project ? projectForClip(project, selected) : null;
  const notify = useCallback((message: string) => setToast(message), []);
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
              setSelectedId(stored.project.clips[0]?.id ?? null);
              setTime(stored.project.clips[0]?.start ?? 0);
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
  }, [notify, replaceProject, setSourceMedia]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 6500);
    return () => clearTimeout(timer);
  }, [toast]);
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
      saveProject({ ...project, updatedAt: Date.now() }, source)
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
  useEffect(
    () => () => {
      transcriptionRun.current++;
      transcriptionController.current?.abort();
      transcriptionController.current = null;
      analysisController.current?.abort();
    },
    [],
  );
  const update = useCallback(
    (changes: Partial<Project>) => {
      const current = projectRef.current;
      if (!current) return false;
      const next = { ...current, ...changes, updatedAt: Date.now() };
      const error = mutationError(next);
      if (error) {
        notify(error);
        return false;
      }
      setHistory((h) => [...h.slice(-39), current]);
      setFuture([]);
      unsaved.current = true;
      setSaveState("Saving…");
      replaceProject(next);
      return true;
    },
    [replaceProject, notify, mutationError],
  );
  const dismissFraming = useCallback(() => {
    setModal((current) => (current === "framing" ? null : current));
  }, []);
  const faceFraming = useFaceFraming({
    project,
    sourceBlob: media,
    selectedId,
    projectRef,
    sourceRef: mediaRef,
    editorEpoch,
    onDismiss: dismissFraming,
    onNotice: notify,
    onApply: (target, points) => {
      const current = projectRef.current;
      if (!current)
        throw new Error("Open the source project before applying framing.");
      getProjectSession(current.id).assertWritable();
      const next = applyAppearance(
        current,
        { cropKeyframes: points },
        target.clip.id,
      );
      const error = mutationError(next);
      if (error) throw new Error(error);
      if (!update({ clips: next.clips }))
        throw new Error("Could not apply the proposed focus points.");
      setStyleScope("clip");
      setInspector("frame");
      notify(
        `Applied ${points.length} focus points to this clip. Undo restores its previous framing.`,
      );
    },
  });
  function suggestFaceFraming() {
    const current = projectRef.current;
    if (!current) return;
    const clip = current.clips.find((entry) => entry.id === selectedId);
    const reason = faceFramingUnavailableReason(
      current,
      clip,
      mediaRef.current,
    );
    if (reason) return notify(reason);
    if (transcriptionController.current || waveformBusy || pendingMedia.current)
      return notify(
        "Wait for the current audio or source operation to finish before suggesting framing.",
      );
    setPlaying(false);
    videoRef.current?.pause();
    setModal("framing");
    void faceFraming.start();
  }
  const undo = () => {
    const previous = history.at(-1);
    if (previous && project) {
      const next = {
        ...previous,
        // Editing history does not replace the currently attached media.
        width: project.width,
        height: project.height,
        fileName: project.fileName,
        duration: project.duration,
        demo: project.demo,
        analyses: project.analyses,
        translations: project.translations,
        waveform: project.waveform,
        updatedAt: Date.now(),
      };
      const error = mutationError(next);
      if (error) {
        notify(error);
        return;
      }
      unsaved.current = true;
      setSaveState("Saving…");
      setFuture((f) => [project, ...f]);
      setHistory((h) => h.slice(0, -1));
      replaceProject(next);
    }
  };
  const redo = () => {
    const next = future[0];
    if (next && project) {
      const restored = {
        ...next,
        width: project.width,
        height: project.height,
        fileName: project.fileName,
        duration: project.duration,
        demo: project.demo,
        analyses: project.analyses,
        translations: project.translations,
        waveform: project.waveform,
        updatedAt: Date.now(),
      };
      const error = mutationError(restored);
      if (error) {
        notify(error);
        return;
      }
      unsaved.current = true;
      setSaveState("Saving…");
      setHistory((h) => [...h, project]);
      setFuture((f) => f.slice(1));
      replaceProject(restored);
    }
  };
  const seek = useCallback((value: number) => {
    setPlaying(false);
    videoRef.current?.pause();
    const duration = projectRef.current?.duration ?? 0;
    const next = Math.min(Math.max(0, value), duration);
    setTime(next);
    if (videoRef.current) videoRef.current.currentTime = next;
  }, []);
  const togglePlayback = useCallback(() => {
    if (playing) {
      const pausedTime = videoRef.current?.currentTime;
      videoRef.current?.pause();
      setPlaying(false);
      if (pausedTime !== undefined && Number.isFinite(pausedTime))
        setTime(
          Math.min(project?.duration ?? pausedTime, Math.max(0, pausedTime)),
        );
    } else {
      const end = selected?.end ?? project?.duration ?? 0;
      if (time >= end - 0.05) seek(selected?.start ?? 0);
      if (videoRef.current)
        videoRef.current
          .play()
          .then(() => setPlaying(true))
          .catch(() =>
            notify(
              "Playback could not start. Check that the video is attached.",
            ),
          );
      else if (project?.demo) setPlaying(true);
    }
  }, [playing, selected, project, time, seek, notify]);
  useEffect(() => {
    if (!playing || !project) return;
    let frame = 0;
    let last = performance.now();
    let lastUiUpdate = last;
    let localTime = time;
    const tick = (now: number) => {
      localTime = videoRef.current
        ? videoRef.current.currentTime
        : localTime + (now - last) / 1000;
      last = now;
      // Playing a tightened clip jumps over its removed ranges.
      const cut = selectedRef.current && cutAt(selectedRef.current, localTime);
      if (cut) {
        localTime = cut.end;
        if (videoRef.current) videoRef.current.currentTime = cut.end;
      }
      const end = selected?.end ?? project.duration;
      if (localTime >= end) {
        videoRef.current?.pause();
        setPlaying(false);
        setTime(end);
        return;
      }
      // The canvas paints at display cadence; text and controls only need 10 Hz.
      if (now - lastUiUpdate >= 100) {
        setTime(localTime);
        lastUiUpdate = now;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () =>
      cancelAnimationFrame(
        frame,
      ); /* time intentionally seeds each playback session */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, project?.id, selected?.end]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        modal ||
        !project ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLButtonElement
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlayback();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        seek(time + 1);
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        seek(time - 1);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, project, togglePlayback, seek, time]);
  function stopWork() {
    generationReservations.current.clear();
    setActiveAnalysisId(undefined);
    setPlaying(false);
    videoRef.current?.pause();
    stopTranscription();
    faceFraming.stop();
    analysisController.current?.abort();
    setAnalyzing(false);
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
    setStyleScope("all");
    replaceProject(p);
    setSaveState("Saved on this device");
    setProjects((previous) => [
      p,
      ...previous.filter((item) => item.id !== p.id),
    ]);
    setSelectedId(p.clips[0]?.id ?? null);
    setTime(p.clips[0]?.start ?? 0);
    setSourceMedia(blob);
    setSourceUrl(blob ? URL.createObjectURL(blob) : undefined);
    setModal(null);
    setTab(p.clips.length ? "clips" : "transcript");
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
      await importVideo(file);
    } catch (error) {
      if (!controller.signal.aborted)
        notify(
          error instanceof Error
            ? error.message
            : "Could not import that link.",
        );
    } finally {
      if (linkController.current === controller) linkController.current = null;
      setLinkProgress(null);
    }
  }
  async function importVideo(file: File) {
    if (file.size > MAX_IMPORT_BYTES) {
      notify("Choose a video under 8 GB.");
      return;
    }
    setBusy(true);
    try {
      const info = await inspectVideo(file);
      if (info.duration > 86400)
        throw new Error("Please use a video shorter than 24 hours.");
      const p = createProject(
        file.name.replace(/\.[^.]+$/, ""),
        info.duration,
        file.name,
        info.width,
        info.height,
      );
      let saved = true;
      try {
        await saveProject(p, file);
      } catch {
        saved = false;
      }
      await open(p, file);
      if (!saved && projectRef.current?.id === p.id) {
        mediaNeedsSave.current = true;
        unsaved.current = true;
        setSaveState("Save failed");
        notify(
          "Video could not be saved to browser storage. You can still edit it; download a project backup before leaving.",
        );
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not import this video.");
    } finally {
      setBusy(false);
    }
  }
  async function restore(file: File) {
    try {
      const data = await parseProjectBackup(file);
      // Called only by the file-input event, never during render.
      const p = { ...data, id: uid(), updatedAt: Date.now() };
      const error = projectBackupError(p);
      if (error) throw new Error(error);
      await saveProject(p);
      await open(p);
      notify(
        "Project restored. Reattach its source video to preview and export.",
      );
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : "This is not a valid ClipRune project file.",
      );
    }
  }
  async function goHome() {
    const request = ++navigationVersion.current;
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
    replaceProject(null);
    setSourceMedia(undefined);
    setSourceUrl(undefined);
    setProjects(await listProjects().catch(() => []));
  }
  function relink(file: File) {
    if (pendingMedia.current) return;
    const operation = attachSource(file);
    pendingMedia.current = operation;
    void operation.finally(() => {
      if (pendingMedia.current === operation) pendingMedia.current = null;
    });
  }
  async function attachSource(file: File) {
    if (!project) return;
    if (file.size > MAX_IMPORT_BYTES) {
      notify("Choose a video under 8 GB.");
      return;
    }
    const reservationId = `media:${uid()}`;
    try {
      const info = await inspectVideo(file);
      if (Math.abs(info.duration - project.duration) > 1)
        throw new Error(
          "This video has a different duration. Reattach the original source video.",
        );
      if (projectRef.current?.id !== project.id) return;
      const details = {
        width: info.width,
        height: info.height,
        fileName: file.name,
      };
      const before = projectRef.current;
      const proposed = {
        ...before,
        ...details,
        demo: false,
        waveform: undefined,
        updatedAt: Date.now(),
      };
      const preflightError = mutationError(proposed);
      if (preflightError) throw new Error(preflightError);
      const growth = Math.max(
        0,
        encodedProjectBytes(proposed) - encodedProjectBytes(before),
      );
      reserveGeneration(reservationId, growth + 64);
      await attachProjectMedia(project.id, file, details);
      const current = projectRef.current;
      if (current?.id !== project.id) return;
      unsaved.current = true;
      setSaveState("Saving…");
      const next = {
        ...current,
        width: info.width,
        height: info.height,
        fileName: file.name,
        demo: false,
        waveform: undefined,
        updatedAt: Date.now(),
      };
      const error = mutationError(next, reservationId);
      if (error) throw new Error(error);
      replaceProject(next);
      if (transcriptionController.current) cancelTranscription();
      setSourceMedia(file);
      mediaNeedsSave.current = false;
      setSourceUrl(URL.createObjectURL(file));
      notify("Source video attached.");
    } catch (e) {
      reportStorageError(
        e,
        project.id,
        e instanceof Error ? e.message : "Could not attach video.",
      );
    } finally {
      releaseGeneration(reservationId);
    }
  }
  function selectClip(clip: Clip) {
    setPlaying(false);
    videoRef.current?.pause();
    setSelectedId(clip.id);
    seek(clip.start);
  }
  function newClip() {
    if (!project) return;
    const start = Math.min(time, Math.max(0, project.duration - 1));
    const clip = {
      id: uid(),
      title: `Clip ${project.clips.length + 1}`,
      start,
      end: Math.min(start + 30, project.duration),
    };
    if (!update({ clips: [...project.clips, clip] })) return;
    setSelectedId(clip.id);
    setTab("clips");
    seek(start);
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
    const next = {
      ...current,
      [kind]: current[kind]?.filter((run) => run.id !== id),
      updatedAt: Date.now(),
    };
    const error = mutationError(next);
    if (error) throw new Error(error);
    unsaved.current = true;
    setSaveState("Saving…");
    replaceProject(next);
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
  function updateAppearance(changes: Partial<VisualSettings>) {
    const current = projectRef.current;
    if (!current) return;
    update(
      applyAppearance(
        current,
        changes,
        styleScope === "clip" ? selected?.id : undefined,
      ),
    );
  }
  /** Captions that overlap the selected clip, or every caption with no clip. */
  const emphasisScope = (cue: Cue) =>
    !selected || (cue.end > selected.start && cue.start < selected.end);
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
      } else picked = heuristicEmphasis(scoped);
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
    if (!project || !selected) return;
    update({
      clips: project.clips.map((c) => {
        if (c.id !== selected.id) return c;
        const next = { ...c, ...changes };
        // Moving a clip's edges re-runs its automatic filler and pause cuts.
        if (
          ("start" in changes || "end" in changes) &&
          !("cuts" in changes) &&
          next.tighten
        )
          next.cuts = retighten(next, project.words);
        return next;
      }),
    });
  }
  function importCues(cues: Cue[], words?: Word[]) {
    // Transcription can finish after the user has made other edits.
    const current = projectRef.current;
    if (!current) return false;
    const next = {
      ...current,
      cues,
      ...(words ? { words } : {}),
      updatedAt: Date.now(),
    };
    const error = transcriptLimitError(cues) ?? mutationError(next);
    if (error) {
      notify(error);
      return false;
    }
    setTranscribeError("");
    setHistory((previous) => [...previous.slice(-39), current]);
    setFuture([]);
    unsaved.current = true;
    setSaveState("Saving…");
    replaceProject(next);
    setModal((currentModal) =>
      currentModal === "transcript" ? null : currentModal,
    );
    setTab("transcript");
    notify(
      `Added ${cues.length} caption segments. Review the timing before exporting.`,
    );
    return true;
  }
  function storeWaveform(waveform: Waveform, source?: Blob) {
    const current = projectRef.current;
    if (
      !current ||
      current.id !== project?.id ||
      (source && source !== mediaRef.current)
    )
      return;
    const next = { ...current, waveform, updatedAt: Date.now() };
    const error = mutationError(next);
    if (error) {
      notify(error);
      return;
    }
    unsaved.current = true;
    setSaveState("Saving…");
    replaceProject(next);
  }
  async function transcribe(language: string, model: TranscriptionModelId) {
    const source = mediaRef.current;
    const sourceProject = projectRef.current;
    if (!source || !sourceProject || transcriptionController.current) return;
    if (faceFraming.session?.busy || waveformBusy) {
      notify(
        "Wait for the current framing or waveform operation to finish before transcribing.",
      );
      return;
    }
    const controller = new AbortController();
    transcriptionController.current = controller;
    const run = ++transcriptionRun.current;
    const generation = editorEpoch.current;
    const originalCues = sourceProject.cues;
    const active = () =>
      run === transcriptionRun.current &&
      generation === editorEpoch.current &&
      projectRef.current?.id === sourceProject.id &&
      !controller.signal.aborted;
    const finish = () => {
      if (transcriptionController.current === controller) {
        transcriptionController.current = null;
        setTranscribing(false);
      }
    };
    setTranscribing(true);
    setTranscribeError("");
    setTranscribeStatus("Preparing audio…");
    try {
      const job = {
        source,
        duration: sourceProject.duration,
        language,
        signal: controller.signal,
        onStatus: (message: string) => {
          if (active()) setTranscribeStatus(message);
        },
        onWaveform: (waveform: Waveform) => {
          if (active() && source === mediaRef.current)
            storeWaveform(waveform, source);
        },
      };
      const cloudModel = getCloudSpeechModel(model);
      const output = cloudModel
        ? await (
            await import("@/lib/cloud-transcription")
          ).runCloudTranscription({
            ...job,
            key: settings.key,
            model: cloudModel,
          })
        : await runTranscriptionJob({
            ...job,
            model: getSpeechModel(model).id,
          });
      if (!active()) return;
      const cues = speechChunksToCues(
        output.chunks ?? [],
        sourceProject.duration,
      ).map((cue) => ({ ...cue, id: uid() }));
      if (cues.length) {
        const changed =
          projectRef.current?.cues !== originalCues ||
          mediaRef.current !== source;
        if (changed || !importCues(cues, output.words)) {
          download(
            new Blob([serializeSubtitles(cues)], {
              type: "application/x-subrip",
            }),
            `${safeName(sourceProject.name)}-generated.srt`,
          );
          notify(
            changed
              ? "Your captions or source changed during transcription. Downloaded the generated SRT without replacing your edits."
              : "Generated captions exceed this project's limits. Downloaded the SRT so you can keep the transcript.",
          );
        }
      } else notify("No speech detected. Try importing a transcript.");
    } catch (error) {
      if (active())
        setTranscribeError(
          error instanceof Error
            ? error.message
            : "Could not prepare audio for transcription.",
        );
    } finally {
      finish();
    }
  }
  function stopTranscription() {
    transcriptionRun.current++;
    transcriptionController.current?.abort();
    transcriptionController.current = null;
    setTranscribing(false);
    setTranscribeError("");
  }
  function cancelTranscription() {
    stopTranscription();
    notify("Transcription cancelled.");
  }
  async function analyze() {
    if (
      !project ||
      analyzing ||
      (analysisController.current && !analysisController.current.signal.aborted)
    )
      return;
    if (!settings.key) {
      setModal("settings");
      notify("Add your OpenRouter key, then choose Find clips.");
      return;
    }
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
      count: clipCount,
      clips: [],
    };
    const pending = {
      ...project,
      analyses: [...(project.analyses ?? []), run],
    };
    const limitError =
      projectLimitError(pending) ??
      projectBackupError(pending, reservedBytes() + 256 * 1024);
    if (limitError || project.clips.length + clipCount > PROJECT_LIMITS.clips) {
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
    replaceProject(pending);
    unsaved.current = true;
    setSaveState("Saving…");
    try {
      await saveProject(pending);
      controller.signal.throwIfAborted();
      if (
        projectRef.current?.id !== project.id ||
        editorEpoch.current !== generation
      )
        throw new DOMException("Analysis cancelled", "AbortError");
      const response = await fetch("/api/analyze", {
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
          count: clipCount,
          focus,
        }),
      });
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
      const updated = {
        ...base,
        clips: [...base.clips, ...addedClips],
        analyses: (base.analyses ?? [run]).map((r) =>
          r.id === run.id ? completed : r,
        ),
        updatedAt: Date.now(),
      };
      const budgetError = mutationError(updated, run.id);
      if (budgetError) throw new Error(budgetError);
      unsaved.current = true;
      setSaveState("Saving…");
      replaceProject(updated);
      if (addedClips.length) {
        setSelectedId(addedClips[0].id);
        seek(addedClips[0].start);
      }
      setTab("clips");
      setModal((current) => (current === "analyze" ? null : current));
      try {
        await persistAnalysisRun(project.id, completed, addedClips);
        if (projectRef.current?.id === project.id)
          notify(
            addedClips.length
              ? `Found ${clips.length} new moments. Results and usage saved to your AI notebook.`
              : "Suggestions saved to your AI notebook. Remove some clips before restoring them; this project has reached its clip limit.",
          );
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
        unsaved.current = true;
        setSaveState("Saving…");
        replaceProject({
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
        if (!cancelled) setAnalysisError(message);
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
      <aside className="sidebar">
        <button className="brand" onClick={goHome} aria-label="ClipRune home">
          <span className="brand-mark">
            <i />
            <i />
            <i />
          </span>
          <span>
            cliprune<span className="brand-dot">.</span>
          </span>
        </button>
        <div className="workspace-label">
          YOUR WORKSPACE <ChevronDown size={12} />
        </div>
        <nav>
          <button
            className={!project ? "nav-item active" : "nav-item"}
            onClick={goHome}
          >
            <LayoutGrid size={18} /> All projects{" "}
            <span className="nav-count">{projects.length}</span>
          </button>
          <button className="nav-item" onClick={() => setModal("import")}>
            <Plus size={18} /> New project
          </button>
          <button className="nav-item" onClick={() => setModal("settings")}>
            <Settings2 size={18} /> AI settings
          </button>
          <button className="nav-item" onClick={() => setModal("storage")}>
            <HardDrive size={18} />
            Device storage
          </button>
        </nav>
        <div className="sidebar-bottom">
          <div className="local-card">
            <span className="status-dot" /> YOUR CONTENT. YOURS.
            <p>
              Local-first. Open-source.
              <br />
              Made for your next idea.
            </p>
            <a
              href="https://github.com/zynoxprince/ClipRune"
              target="_blank"
              rel="noreferrer"
            >
              Explore the source <ArrowUpRight size={13} />
            </a>
          </div>
          <button className="profile" onClick={() => setModal("help")}>
            <span className="avatar">Y</span>
            <span>
              Your personal studio<small>No account needed</small>
            </span>
            <MoreHorizontal size={17} />
          </button>
        </div>
      </aside>
      <main id="main" className="main">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>Workspace</span>
            <span>/</span>
            <strong>{project ? "Editor" : "All projects"}</strong>
          </div>
          <div className="top-actions">
            <span className="local-badge">
              <ShieldCheck size={13} /> On your device
            </span>
            <button
              className="icon-button mobile-settings"
              onClick={() => setModal("settings")}
              aria-label="AI settings"
            >
              <Settings2 size={18} />
            </button>
            <a
              className="github-link"
              href="https://github.com/zynoxprince/ClipRune"
              target="_blank"
              rel="noreferrer"
            >
              Star on GitHub <ArrowUpRight size={14} />
            </a>
          </div>
        </header>
        {!project ? (
          <Dashboard
            projects={projects}
            ready={ready}
            onImport={() => setModal("import")}
            onHelp={() => setModal("help")}
            onDemo={async () => {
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
            }}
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
            <div className="editor-heading">
              <div className="editor-title">
                <button
                  className="icon-button"
                  onClick={goHome}
                  aria-label="Back to projects"
                >
                  <ArrowLeft size={19} />
                </button>
                <div>
                  <input
                    className="title-input"
                    aria-label="Project name"
                    value={project.name}
                    maxLength={300}
                    onChange={(e) => update({ name: e.target.value })}
                  />
                  <span className="save-status">
                    <span
                      className={`status-dot ${saveState === "Save failed" || conflictId === project.id ? "danger" : ""}`}
                    />
                    {conflictId === project.id
                      ? "Changes in another tab"
                      : saveState}
                  </span>
                </div>
              </div>
              <div className="button-row">
                <button
                  className="icon-button"
                  disabled={!history.length}
                  onClick={undo}
                  aria-label="Undo"
                >
                  <RotateCcw size={16} />
                </button>
                <button
                  className="icon-button"
                  disabled={!future.length}
                  onClick={redo}
                  aria-label="Redo"
                >
                  <RotateCw size={16} />
                </button>
                <button
                  className="icon-button"
                  aria-label="Analysis history"
                  onClick={() => setModal("history")}
                >
                  <History size={16} />
                </button>
                <button
                  className="button secondary compact"
                  onClick={backupProject}
                  aria-label="Backup"
                >
                  <Download size={15} />
                  <span>Backup</span>
                </button>
                <button
                  className="icon-button"
                  aria-label="Batch export"
                  title="Batch export"
                  disabled={!project.clips.length}
                  onClick={() => {
                    setPlaying(false);
                    videoRef.current?.pause();
                    setModal("batch");
                  }}
                >
                  <Layers size={17} />
                </button>
                <button
                  className="button primary compact"
                  disabled={!selected}
                  onClick={() => {
                    setPlaying(false);
                    videoRef.current?.pause();
                    setModal("export");
                  }}
                >
                  <ArrowUpRight size={16} /> Export clip
                </button>
              </div>
            </div>
            {transcribing && modal !== "transcript" && (
              <TranscriptionStatus
                message={transcribeStatus}
                onCancel={cancelTranscription}
              />
            )}
            {transcribeError && !transcribing && modal !== "transcript" && (
              <TranscriptionFailure
                message={transcribeError}
                onReview={() => setModal("transcript")}
                onDismiss={() => setTranscribeError("")}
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
                <Film size={17} />
                <span>
                  Attach <strong>{project.fileName}</strong> to preview and
                  export this project.
                </span>
                <button
                  className="text-link"
                  onClick={() => relinkRef.current?.click()}
                >
                  Attach video
                </button>
              </div>
            )}
            <input
              ref={relinkRef}
              className="sr-only"
              type="file"
              accept="video/*"
              aria-label="Reattach source video"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) relink(f);
              }}
            />
            <div className="editor-grid" data-pane={mobilePane}>
              <ClipPanel
                key={project.id}
                project={project}
                time={time}
                selectedId={selectedId}
                tab={tab}
                setTab={setTab}
                selectClip={(clip) => {
                  selectClip(clip);
                  setMobilePane("preview");
                }}
                newClip={newClip}
                onCreateClip={clipFromTranscript}
                seek={seek}
                update={update}
                onAnalyze={() => setModal("analyze")}
                onTranscript={() => setModal("transcript")}
                onTranslate={() => setModal("translate")}
              />
              <section className="preview-panel">
                <div className="preview-top">
                  <span>
                    <span className="status-dot" /> LIVE PREVIEW
                  </span>
                  <span>
                    {(visualProject ?? project).aspect}{" "}
                    <ChevronDown size={12} />
                  </span>
                </div>
                <div className="preview-stage">
                  <Preview
                    project={visualProject ?? project}
                    time={time}
                    videoRef={videoRef}
                    playing={playing}
                    mediaFrame={mediaFrame}
                  />
                  {project.demo && (
                    <span className="sample-badge">
                      Animated sample · no audio
                    </span>
                  )}
                </div>
                {sourceUrl && (
                  <video
                    ref={videoRef}
                    src={sourceUrl}
                    className="source-video"
                    playsInline
                    preload="auto"
                    onLoadedData={() => {
                      if (videoRef.current) videoRef.current.currentTime = time;
                      setMediaFrame((frame) => frame + 1);
                    }}
                    onSeeked={() => {
                      setTime(videoRef.current?.currentTime ?? 0);
                      setMediaFrame((frame) => frame + 1);
                    }}
                    onEnded={() => setPlaying(false)}
                    onError={() =>
                      notify(
                        "The source video could not be decoded by this browser.",
                      )
                    }
                  />
                )}
                <div className="playback-controls">
                  <span>{formatTime(time, true)}</span>
                  <button
                    className="play-button"
                    onClick={togglePlayback}
                    aria-label={playing ? "Pause" : "Play"}
                    disabled={!sourceUrl && !project.demo}
                  >
                    {playing ? (
                      <Pause size={18} fill="currentColor" />
                    ) : (
                      <Play size={18} fill="currentColor" />
                    )}
                  </button>
                  <span>{formatTime(project.duration, true)}</span>
                </div>
                <EditorTimeline
                  key={`${project.id}:${sourceUrl ?? "demo"}`}
                  project={project}
                  selected={selected}
                  time={time}
                  seek={seek}
                  media={media}
                  onWaveform={storeWaveform}
                  onBusyChange={setWaveformBusy}
                  blocked={transcribing || !!faceFraming.session?.busy}
                />
                {selected && (
                  <div className="trim-controls">
                    <label>
                      IN{" "}
                      <input
                        aria-label="Clip start seconds"
                        type="number"
                        min={0}
                        max={selected.end - 0.1}
                        step={0.1}
                        value={Number(selected.start.toFixed(2))}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          if (n >= 0 && n < selected.end)
                            updateClip({ start: n });
                        }}
                      />
                    </label>
                    <button
                      className="text-link"
                      onClick={() => {
                        if (time < selected.end) updateClip({ start: time });
                      }}
                    >
                      Set in
                    </button>
                    <span className="trim-divider" />
                    <button
                      className="text-link"
                      onClick={() => {
                        if (time > selected.start) updateClip({ end: time });
                      }}
                    >
                      Set out
                    </button>
                    <label>
                      OUT{" "}
                      <input
                        aria-label="Clip end seconds"
                        type="number"
                        min={selected.start + 0.1}
                        max={project.duration}
                        step={0.1}
                        value={Number(selected.end.toFixed(2))}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          if (n > selected.start && n <= project.duration)
                            updateClip({ end: n });
                        }}
                      />
                    </label>
                  </div>
                )}
              </section>
              <section className="inspector">
                <div className="panel-tabs">
                  <button
                    className={inspector === "captions" ? "active" : ""}
                    aria-pressed={inspector === "captions"}
                    onClick={() => setInspector("captions")}
                  >
                    Captions
                  </button>
                  <button
                    className={inspector === "frame" ? "active" : ""}
                    aria-pressed={inspector === "frame"}
                    onClick={() => setInspector("frame")}
                  >
                    Layout
                  </button>
                  <button
                    className={inspector === "tighten" ? "active" : ""}
                    aria-pressed={inspector === "tighten"}
                    onClick={() => setInspector("tighten")}
                  >
                    Tighten
                  </button>
                  <button
                    className={inspector === "broll" ? "active" : ""}
                    aria-pressed={inspector === "broll"}
                    onClick={() => setInspector("broll")}
                  >
                    B-roll
                  </button>
                </div>
                <div className="inspector-body">
                  {inspector === "tighten" ? (
                    <TightenPanel
                      project={project}
                      clip={selected}
                      onChange={updateClip}
                      onTranscribe={() => setModal("transcript")}
                    />
                  ) : inspector === "broll" ? (
                    <BrollPanel
                      project={project}
                      clip={selected}
                      settings={settings}
                      notify={notify}
                      onChange={(broll) => update({ broll })}
                    />
                  ) : (
                    <>
                      <div className="style-scope">
                        <span className="field-label">
                          Apply style changes to
                        </span>
                        <div className="segmented wide">
                          <button
                            className={
                              !selected || styleScope === "all" ? "active" : ""
                            }
                            aria-pressed={!selected || styleScope === "all"}
                            onClick={() => setStyleScope("all")}
                          >
                            All clips
                          </button>
                          <button
                            disabled={!selected}
                            className={
                              selected && styleScope === "clip" ? "active" : ""
                            }
                            aria-pressed={!!selected && styleScope === "clip"}
                            onClick={() => setStyleScope("clip")}
                          >
                            This clip
                          </button>
                        </div>
                        <p className="hint">
                          {selected && styleScope === "clip"
                            ? "Changes affect this clip only."
                            : "Changes apply to every clip."}
                        </p>
                        {selected?.appearance && (
                          <button
                            className="text-link"
                            onClick={() =>
                              updateClip({ appearance: undefined })
                            }
                          >
                            Use project defaults for this clip
                          </button>
                        )}
                      </div>
                      {inspector === "captions" ? (
                        <CaptionControls
                          project={visualProject ?? project}
                          update={updateAppearance}
                          notify={notify}
                          emphasis={{
                            keywordCount: project.cues.filter(
                              (cue) =>
                                emphasisScope(cue) && !!cue.keywords?.length,
                            ).length,
                            emojiCount: project.cues.filter(
                              (cue) => emphasisScope(cue) && !!cue.emoji,
                            ).length,
                            busy: emphasisBusy,
                            canUseAi: !!settings.key.trim(),
                            onQuick: () => void pickEmphasis("quick"),
                            onAi: () => void pickEmphasis("ai"),
                          }}
                        />
                      ) : (
                        <>
                          <FramingControls
                            project={
                              styleScope === "clip" && selected
                                ? (visualProject ?? project)
                                : project
                            }
                            update={updateAppearance}
                            time={time}
                            playing={playing}
                            seek={seek}
                          />
                          <div className="divider" />
                          <h4>Face framing</h4>
                          <p className="hint">
                            Preview a moving crop for the selected clip, then
                            apply its focus points. Analysis stays on this
                            device.
                          </p>
                          <button
                            className="button secondary full"
                            disabled={
                              !!faceFramingUnavailableReason(
                                project,
                                selected,
                                media,
                              ) ||
                              transcribing ||
                              waveformBusy
                            }
                            onClick={suggestFaceFraming}
                          >
                            <Sparkles size={15} /> Suggest face framing
                          </button>
                          <p className="hint">
                            {faceFramingUnavailableReason(
                              project,
                              selected,
                              media,
                            ) ??
                              (transcribing || waveformBusy
                                ? "Wait for audio processing to finish."
                                : "This clip only · up to 90 seconds · MP4 sources up to 100 MiB.")}
                          </p>
                        </>
                      )}
                      {selected && (
                        <>
                          <div className="divider" />
                          <label className="field-label" htmlFor="clip-title">
                            Clip title
                          </label>
                          <input
                            id="clip-title"
                            value={selected.title}
                            maxLength={150}
                            onChange={(e) =>
                              updateClip({ title: e.target.value })
                            }
                          />
                          {selected.hook && (
                            <div className="hook-card">
                              <span>
                                <Sparkles size={12} /> SUGGESTED POST HOOK
                              </span>
                              <p>{selected.hook}</p>
                              <button
                                className="text-link"
                                onClick={() =>
                                  navigator.clipboard
                                    .writeText(selected.hook!)
                                    .then(() => notify("Hook copied."))
                                    .catch(() =>
                                      notify(
                                        "Clipboard is unavailable. Select and copy the hook text.",
                                      ),
                                    )
                                }
                              >
                                Copy hook
                              </button>
                            </div>
                          )}
                          <button
                            className="text-link danger-link"
                            onClick={() => {
                              update({
                                clips: project.clips.filter(
                                  (c) => c.id !== selected.id,
                                ),
                              });
                              setSelectedId(
                                project.clips.find((c) => c.id !== selected.id)
                                  ?.id ?? null,
                              );
                            }}
                          >
                            <Trash2 size={13} /> Delete clip
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              </section>
            </div>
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
        )}
      </main>
      {modal === "storage" && (
        <StorageDialog
          activeProject={project}
          onClose={() => setModal(null)}
          onSaveError={(error, id) =>
            reportStorageError(error, id, "Could not remove the stored video.")
          }
          onRemoved={(id) => {
            if (projectRef.current?.id === id) {
              stopTranscription();
              setPlaying(false);
              videoRef.current?.pause();
              setSourceMedia(undefined);
              mediaNeedsSave.current = false;
              setSourceUrl(undefined);
            }
          }}
        />
      )}
      {modal === "import" && (
        <ImportDialog
          busy={busy}
          onClose={() => {
            linkController.current?.abort();
            setModal(null);
          }}
          onFile={importVideo}
          onRestore={restore}
          onLink={importLink}
          onCancelLink={() => linkController.current?.abort()}
          linkProgress={linkProgress}
        />
      )}
      {modal === "settings" && (
        <SettingsDialog
          settings={settings}
          onClose={() => setModal(null)}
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
            setModal(null);
            notify("AI settings saved for this tab.");
          }}
        />
      )}
      {modal === "framing" && faceFraming.session && (
        <FaceFramingDialog
          project={faceFraming.session.target.project}
          clip={faceFraming.session.target.clip}
          sourceBlob={faceFraming.session.target.sourceBlob}
          progress={faceFraming.session.progress}
          result={faceFraming.session.result}
          error={faceFraming.session.error}
          busy={faceFraming.session.busy}
          onClose={faceFraming.stop}
          onApply={faceFraming.apply}
          onRetry={() => void faceFraming.start()}
        />
      )}
      {modal === "transcript" && project && (
        <TranscriptDialog
          duration={project.duration}
          hasMedia={!!media}
          mediaBytes={media?.size}
          onClose={() => setModal(null)}
          onImport={(cues) => {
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
            importCues(cues);
          }}
          onTranscribe={() => transcribe(speechLanguage, speechModel)}
          language={speechLanguage}
          onLanguageChange={setSpeechLanguage}
          model={speechModel}
          hasKey={!!settings.key.trim()}
          onModelChange={(next) => {
            setSpeechModel(next);
            try {
              localStorage.setItem("cliprune:speech-model", next);
            } catch {
              /* Preference is optional when storage is unavailable. */
            }
          }}
          transcriptionError={transcribeError}
          onDismissError={() => setTranscribeError("")}
          busy={transcribing}
          status={transcribeStatus}
          onCancel={cancelTranscription}
        />
      )}
      {modal === "translate" && project && (
        <TranslationDialog
          project={project}
          initialRunId={
            typeof window !== "undefined"
              ? (new URL(window.location.href).searchParams.get(
                  "translation",
                ) ?? undefined)
              : undefined
          }
          apiKey={settings.key}
          model={settings.model}
          onReserve={reserveGeneration}
          onRelease={releaseGeneration}
          onDelete={(id) => deleteSavedResult("translations", id)}
          onClose={() => setModal(null)}
          onSettings={() => setModal("settings")}
          onApply={(cues) => {
            if (update({ cues }))
              notify("Captions updated. You can undo this change.");
          }}
          onSave={async (run) => {
            const current = projectRef.current;
            if (
              !current ||
              current.id !== project.id ||
              editorEpoch.current !== editorVersion
            )
              throw new Error(
                "Project changed. Open the original project to resume.",
              );
            const translations = current.translations ?? [];
            const next = {
              ...current,
              updatedAt: Date.now(),
              translations: (translations.some((r) => r.id === run.id)
                ? translations.map((r) => (r.id === run.id ? run : r))
                : [...translations, run]
              ).slice(-10),
            };
            const error = mutationError(next, run.id);
            if (error) throw new Error(error);
            unsaved.current = true;
            setSaveState("Saving…");
            replaceProject(next);
            try {
              await saveProject(next);
            } catch (error) {
              reportStorageError(
                error,
                next.id,
                "Could not save the translation. Download its result JSON before closing.",
              );
              throw error;
            }
          }}
        />
      )}
      {modal === "batch" && project && (
        <BatchExportDialog
          project={project}
          sourceUrl={sourceUrl}
          sourceBlob={media}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "export" && project && selected && (
        <ExportDialog
          project={projectForClip(project, selected)}
          clip={selected}
          sourceUrl={sourceUrl}
          sourceBlob={media}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "analyze" && project && (
        <Dialog
          title="Find the moments that matter"
          onClose={() => {
            analysisController.current?.abort();
            setModal(null);
          }}
        >
          <p className="muted">
            AI reads your transcript to find self-contained stories with a
            strong hook and a natural ending.
          </p>
          <div className="two-columns">
            <div>
              <label className="field-label" htmlFor="min-duration">
                Minimum length (seconds)
              </label>
              <input
                id="min-duration"
                type="number"
                min={5}
                max={120}
                value={minDuration}
                onChange={(e) => setMinDuration(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="max-duration">
                Maximum length (seconds)
              </label>
              <input
                id="max-duration"
                type="number"
                min={10}
                max={180}
                value={maxDuration}
                onChange={(e) => setMaxDuration(Number(e.target.value))}
              />
            </div>
          </div>
          <label className="field-label" htmlFor="clip-count">
            Number of suggestions
          </label>
          <select
            id="clip-count"
            value={clipCount}
            onChange={(e) => setClipCount(Number(e.target.value))}
          >
            {[3, 5, 8, 10].map((n) => (
              <option key={n} value={n}>
                Up to {n} clips
              </option>
            ))}
          </select>
          <label className="field-label" htmlFor="focus">
            What are you looking for? <span className="muted">Optional</span>
          </label>
          <textarea
            id="focus"
            rows={3}
            maxLength={1000}
            value={focus}
            onChange={(e) => setFocus(e.target.value)}
            placeholder="Practical advice for first-time founders, surprising takes, funny moments…"
          />
          <p className="hint">
            Using {settings.model}. Your transcript is sent to OpenRouter. New
            suggestions are added to your existing clips.
          </p>
          {minDuration > project.duration && (
            <p className="error-text">
              This source is only {Math.floor(project.duration)} seconds long.
              Choose a shorter minimum, or create a clip manually.
            </p>
          )}
          {analysisError && (
            <p role="alert" className="error-text">
              {analysisError}
            </p>
          )}
          <button
            className="button primary full"
            disabled={
              analyzing ||
              minDuration > maxDuration ||
              minDuration < 5 ||
              minDuration > 120 ||
              maxDuration < 10 ||
              maxDuration > 180 ||
              minDuration > project.duration
            }
            onClick={analyze}
          >
            {analyzing ? (
              <LoaderCircle size={17} className="spin" />
            ) : (
              <Sparkles size={17} />
            )}{" "}
            {analyzing ? "Looking for your best moments…" : "Find my clips"}
          </button>
        </Dialog>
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
            setSelectedId(restored[0]?.id ?? null);
            seek(restored[0]?.start ?? 0);
            setModal(null);
            setTab("clips");
            notify("Saved suggestions restored. No new AI request was made.");
          }}
        />
      )}
      {modal === "help" && (
        <Dialog title="Your creative shortcut" onClose={() => setModal(null)}>
          <div className="help-steps">
            <div>
              <span>1</span>
              <section>
                <h3>Bring your video</h3>
                <p>
                  Import a browser-compatible video up to 500 MB. Files and
                  edits are saved in this browser’s storage.
                </p>
              </section>
            </div>
            <div>
              <span>2</span>
              <section>
                <h3>Find your story</h3>
                <p>
                  Import SRT/VTT captions, paste a transcript, or run Whisper on
                  your device. Connect your OpenRouter key for AI clip
                  suggestions.
                </p>
              </section>
            </div>
            <div>
              <span>3</span>
              <section>
                <h3>Make it yours</h3>
                <p>
                  Adjust clip timing, edit words, choose captions and reframe.
                  Space plays or pauses; arrow keys seek one second.
                </p>
              </section>
            </div>
            <div>
              <span>4</span>
              <section>
                <h3>Take it anywhere</h3>
                <p>
                  Export captioned video or subtitle files. Download a project
                  backup to move edits between devices; reattach the original
                  video on the other device.
                </p>
              </section>
            </div>
          </div>
          <div className="notice">
            <ShieldCheck size={20} />
            <p>
              Clearing browser data deletes local projects. Keep your original
              videos and download project backups for anything important.
            </p>
          </div>
        </Dialog>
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
                  setProjects(await listProjects());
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
      {toast && (
        <div className="toast" role="status">
          <span>{toast}</span>
          <button
            aria-label="Dismiss notification"
            className="icon-button"
            onClick={() => setToast("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
