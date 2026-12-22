import {
  FaceDetector,
  FaceLandmarker,
  FilesetResolver,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import { missingTool } from "./connection";
import assets from "./face-framing-assets.json";
import type { FaceSearch } from "./face-scan";

/** Points of a face, by their number in the model. */
const UPPER_LIP = 13;
const LOWER_LIP = 14;
const FOREHEAD = 10;
const CHIN = 152;

/**
 * Loads what finds faces and mouths. Everything comes from where this app is
 * hosted, and no picture ever leaves the worker.
 */
export async function loadFaceSearch(signal: AbortSignal) {
  const asModule = isModuleWorker();
  if (!(await FilesetResolver.isSimdSupported(asModule)))
    throw new Error(
      "This browser cannot look for faces. Move the crop by hand instead.",
    );
  keepRuntime();
  const [faceModel, mouthModel] = await Promise.all([
    loadModel("blaze_face_short_range.tflite", signal),
    loadModel("face_landmarker.task", signal),
  ]);
  const runtime = await FilesetResolver.forVisionTasks(
    assets.publicPath,
    asModule,
  );
  signal.throwIfAborted();
  const detector = await FaceDetector.createFromOptions(runtime, {
    baseOptions: { modelAssetBuffer: faceModel, delegate: "CPU" },
    runningMode: "IMAGE",
    minDetectionConfidence: 0.6,
    minSuppressionThreshold: 0.3,
  });
  const landmarker = await FaceLandmarker.createFromOptions(runtime, {
    baseOptions: { modelAssetBuffer: mouthModel, delegate: "CPU" },
    runningMode: "IMAGE",
    numFaces: 1,
    minFaceDetectionConfidence: 0.4,
    minFacePresenceConfidence: 0.4,
  });
  const search: FaceSearch = {
    faces: (image) =>
      detector
        .detect(image)
        .detections.flatMap(({ boundingBox, categories }) =>
          boundingBox
            ? [
                {
                  box: {
                    x: boundingBox.originX,
                    y: boundingBox.originY,
                    w: boundingBox.width,
                    h: boundingBox.height,
                  },
                  confidence: categories[0]?.score ?? 0,
                },
              ]
            : [],
        ),
    mouth(image) {
      const [points] = landmarker.detect(image).faceLandmarks;
      return (
        points &&
        apart(points[UPPER_LIP], points[LOWER_LIP]) /
          apart(points[FOREHEAD], points[CHIN])
      );
    },
  };
  return {
    search,
    close() {
      detector.close();
      landmarker.close();
    },
  };
}
const apart = (a: NormalizedLandmark, b: NormalizedLandmark) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

async function loadModel(name: string, signal: AbortSignal) {
  const model = assets.assets.find((asset) => asset.name === name)!;
  const response = await fetch(`${assets.publicPath}/${name}`, {
    signal,
  }).catch((error) => {
    signal.throwIfAborted();
    throw new Error(missingTool("What finds faces"), { cause: error });
  });
  if (!response.ok)
    throw new Error(
      "This installation cannot look for faces. You can still move the crop by hand.",
    );
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== model.bytes)
    throw new Error("The face model did not load completely. Try again.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0"));
  if (hash.join("") !== model.sha256)
    throw new Error("The face model could not be verified. Try again.");
  return bytes;
}

/**
 * A bundler can start a classic worker where a module was asked for, and they
 * need different runtimes. Importing nothing only fails in a module.
 */
function isModuleWorker() {
  const { importScripts } = self as unknown as { importScripts: () => void };
  try {
    importScripts();
    return false;
  } catch (error) {
    if (error instanceof TypeError) return true;
    throw error;
  }
}

/**
 * The runtime forgets how to make itself after its first model. A module only
 * runs once, so there would be no second model.
 */
function keepRuntime() {
  let factory: unknown;
  Object.defineProperty(self, "ModuleFactory", {
    configurable: true,
    get: () => factory,
    set: (made: unknown) => (factory = made ?? factory),
  });
}
