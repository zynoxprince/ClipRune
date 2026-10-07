"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { runFaceFramingJob } from "@/lib/face-framing-job";
import {
  captureFaceFramingTarget,
  faceFramingTargetIsCurrent,
  type FaceFramingTarget,
} from "@/lib/face-framing-target";
import type { CropKeyframe, Project } from "@/lib/types";
import type {
  FaceFramingProgress,
  FaceFramingResult,
} from "@/lib/face-framing-protocol";

type FramingSession = {
  target: FaceFramingTarget;
  busy: boolean;
  progress: FaceFramingProgress;
  result?: FaceFramingResult;
  error?: string;
};

export function useFaceFraming({
  project,
  sourceBlob,
  selectedId,
  projectRef,
  sourceRef,
  editorEpoch,
  onDismiss,
  onNotice,
  onApply,
}: {
  project: Project | null;
  sourceBlob?: Blob;
  selectedId: string | null;
  projectRef: RefObject<Project | null>;
  sourceRef: RefObject<Blob | undefined>;
  editorEpoch: RefObject<number>;
  onDismiss: () => void;
  onNotice: (message: string) => void;
  onApply: (target: FaceFramingTarget, points: CropKeyframe[]) => void;
}) {
  const [session, setSession] = useState<FramingSession>();
  const targetRef = useRef<FaceFramingTarget | undefined>(undefined);
  const controller = useRef<AbortController | null>(null);
  const stop = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    targetRef.current = undefined;
    setSession(undefined);
    onDismiss();
  }, [onDismiss]);

  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
      targetRef.current = undefined;
    },
    [],
  );

  useEffect(() => {
    const target = targetRef.current;
    if (
      !target ||
      faceFramingTargetIsCurrent(
        target,
        project,
        sourceBlob,
        editorEpoch.current,
        selectedId,
      )
    )
      return;
    // This effect terminates an external worker and its proposal when the
    // editor changes ownership; the proposal is not derived editor state.
    stop();
    onNotice(
      "The source, selected clip, or framing changed. Suggest framing again to use the latest settings.",
    );
  }, [project, sourceBlob, selectedId, editorEpoch, onNotice, stop]);

  async function start() {
    if (controller.current) return;
    const current = projectRef.current;
    const source = sourceRef.current;
    const clip = current?.clips.find((entry) => entry.id === selectedId);
    if (!current || !source || !clip) return;
    let target: FaceFramingTarget;
    try {
      target = captureFaceFramingTarget(
        current,
        clip,
        source,
        editorEpoch.current,
      );
    } catch (error) {
      onNotice(
        error instanceof Error
          ? error.message
          : "Could not prepare face framing.",
      );
      return;
    }
    const operation = new AbortController();
    controller.current = operation;
    targetRef.current = target;
    setSession({
      target,
      busy: true,
      progress: { stage: "preflight", completed: 0, total: 0 },
    });
    const active = () =>
      controller.current === operation &&
      !operation.signal.aborted &&
      targetRef.current === target &&
      faceFramingTargetIsCurrent(
        target,
        projectRef.current,
        sourceRef.current,
        editorEpoch.current,
      );
    try {
      const result = await runFaceFramingJob({
        ...target.input,
        signal: operation.signal,
        onProgress: (progress) => {
          if (active())
            setSession((value) =>
              value?.target === target ? { ...value, progress } : value,
            );
        },
      });
      if (active())
        setSession((value) =>
          value?.target === target
            ? { ...value, result, error: undefined }
            : value,
        );
    } catch (error) {
      if (active())
        setSession((value) =>
          value?.target === target
            ? {
                ...value,
                error:
                  error instanceof Error
                    ? error.message
                    : "Could not suggest face framing. Try another clip.",
              }
            : value,
        );
    } finally {
      if (controller.current === operation) {
        controller.current = null;
        setSession((value) =>
          value?.target === target ? { ...value, busy: false } : value,
        );
      }
    }
  }

  function apply() {
    if (!session || session.busy || session.result?.status !== "proposal")
      return;
    if (
      !faceFramingTargetIsCurrent(
        session.target,
        projectRef.current,
        sourceRef.current,
        editorEpoch.current,
        selectedId,
      )
    ) {
      stop();
      onNotice(
        "The source, clip, or framing changed. Suggest framing again before applying it.",
      );
      return;
    }
    try {
      onApply(session.target, session.result.points);
      stop();
    } catch (error) {
      setSession({
        ...session,
        error:
          error instanceof Error
            ? error.message
            : "Could not apply these focus points.",
      });
    }
  }

  return { session, start, stop, apply };
}
