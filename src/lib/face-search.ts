import {
  FaceDetector,
  FaceLandmarker,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import type { FaceSearch } from "./face-scan";
import { loadVision } from "./vision-models";

const FACES = "blaze_face_short_range.tflite";
const MOUTHS = "face_landmarker.task";

/** Points of a face, by their number in the model. */
const UPPER_LIP = 13;
const LOWER_LIP = 14;
const FOREHEAD = 10;
const CHIN = 152;

/** Loads what finds faces and mouths. No picture ever leaves the worker. */
export async function loadFaceSearch(signal: AbortSignal) {
  const { runtime, models } = await loadVision(
    [FACES, MOUTHS],
    {
      unsupported:
        "This browser cannot look for faces. Move the crop by hand instead.",
      tool: "What finds faces",
      missing:
        "This installation cannot look for faces. You can still move the crop by hand.",
      about: "face",
    },
    signal,
  );
  const detector = await FaceDetector.createFromOptions(runtime, {
    baseOptions: { modelAssetBuffer: models[FACES], delegate: "CPU" },
    runningMode: "IMAGE",
    minDetectionConfidence: 0.6,
    minSuppressionThreshold: 0.3,
  });
  const landmarker = await FaceLandmarker.createFromOptions(runtime, {
    baseOptions: { modelAssetBuffer: models[MOUTHS], delegate: "CPU" },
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
