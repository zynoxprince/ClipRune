import { ImageSegmenter } from "@mediapipe/tasks-vision";
import type { Size } from "./cutout-mask";
import { loadVision } from "./vision-models";

/** What each model was made for, and how big the pictures are that it takes. */
const WIDE = {
  name: "selfie_segmenter_landscape.tflite",
  size: { width: 256, height: 144 },
} as const;
const SQUARE = {
  name: "selfie_segmenter.tflite",
  size: { width: 256, height: 256 },
} as const;
/**
 * Pictures that are wider than this are for the wide one. With drawn people, it
 * was better at 4:3 already, and lost small ones in squares and upright ones.
 */
const RATHER_WIDE = 1.2;

export type PeopleSearch = {
  size: Size;
  /** How much of each point is a person, from 0 to 1. */
  find: (image: ImageData) => Float32Array;
};

/** Loads what tells people from their background. */
export async function loadPeopleSearch(signal: AbortSignal) {
  const { runtime, models } = await loadVision(
    [WIDE.name, SQUARE.name],
    {
      unsupported:
        "This browser cannot tell people from what is behind them. Try a current one.",
      tool: "What finds people in a picture",
      missing: "This installation cannot tell people from what is behind them.",
      about: "people",
    },
    signal,
  );
  const open = async ({ name, size }: typeof WIDE | typeof SQUARE) => {
    const segmenter = await ImageSegmenter.createFromOptions(runtime, {
      baseOptions: { modelAssetBuffer: models[name], delegate: "CPU" },
      runningMode: "IMAGE",
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
    return {
      size,
      find(image: ImageData) {
        let shares = new Float32Array();
        // What it hands over is gone as soon as this is through.
        segmenter.segment(image, ({ confidenceMasks }) => {
          shares = confidenceMasks![0].getAsFloat32Array().slice();
        });
        return shares;
      },
    };
  };
  const opened = new Map<typeof WIDE | typeof SQUARE, Promise<PeopleSearch>>();
  /** The right one for pictures of this shape. */
  return ({ width, height }: Size): Promise<PeopleSearch> => {
    const model = width / height > RATHER_WIDE ? WIDE : SQUARE;
    const search = opened.get(model) ?? open(model);
    opened.set(model, search);
    return search;
  };
}
