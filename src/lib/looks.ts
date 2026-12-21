import type { LookId, VisualSettings } from "./types";

type StepName = "brightness" | "contrast" | "saturate" | "sepia" | "grayscale";
export type LookStep = readonly [StepName, number];
export type LookTint = {
  color: string;
  alpha: number;
  mode: "soft-light" | "overlay" | "multiply" | "screen";
};
export type Look = {
  id: LookId;
  name: string;
  steps: readonly LookStep[];
  tints?: readonly LookTint[];
};
export const LOOKS: readonly Look[] = [
  { id: "none", name: "Original", steps: [] },
  {
    id: "vivid",
    name: "Vivid",
    steps: [
      ["contrast", 1.08],
      ["saturate", 1.4],
    ],
  },
  {
    id: "bright",
    name: "Bright",
    steps: [
      ["brightness", 1.12],
      ["saturate", 1.08],
    ],
  },
  {
    id: "golden",
    name: "Golden",
    steps: [
      ["sepia", 0.18],
      ["saturate", 1.22],
    ],
    tints: [{ color: "#ffb347", alpha: 0.2, mode: "soft-light" }],
  },
  {
    id: "cool",
    name: "Cool",
    steps: [["contrast", 1.05]],
    tints: [{ color: "#3b7fd4", alpha: 0.3, mode: "soft-light" }],
  },
  {
    id: "cinema",
    name: "Cinematic",
    steps: [
      ["contrast", 1.16],
      ["saturate", 0.84],
      ["brightness", 0.95],
    ],
    tints: [{ color: "#1d6f78", alpha: 0.24, mode: "soft-light" }],
  },
  {
    id: "vintage",
    name: "Vintage",
    steps: [
      ["sepia", 0.42],
      ["contrast", 0.92],
      ["brightness", 1.05],
    ],
    tints: [{ color: "#7a3d6b", alpha: 0.1, mode: "screen" }],
  },
  {
    id: "mono",
    name: "Mono",
    steps: [
      ["grayscale", 1],
      ["contrast", 1.08],
    ],
  },
  {
    id: "noir",
    name: "Noir",
    steps: [
      ["grayscale", 1],
      ["contrast", 1.42],
      ["brightness", 0.9],
    ],
  },
];

type LookSettings = Pick<
  VisualSettings,
  "look" | "brightness" | "contrast" | "saturation"
>;
/** The selected look followed by the user's own adjustments. */
export function lookSteps(settings: LookSettings): readonly LookStep[] {
  const preset =
    LOOKS.find((look) => look.id === settings.look)?.steps ?? LOOKS[0].steps;
  const adjust: LookStep[] = [];
  const add = (name: StepName, value: number | undefined) => {
    if (value !== undefined && value !== 100) adjust.push([name, value / 100]);
  };
  add("brightness", settings.brightness);
  add("contrast", settings.contrast);
  add("saturate", settings.saturation);
  return adjust.length ? [...preset, ...adjust] : preset;
}
export function lookTints(
  settings: Pick<VisualSettings, "look">,
): readonly LookTint[] {
  return LOOKS.find((look) => look.id === settings.look)?.tints ?? [];
}
/** Canvas/CSS filter string; "none" leaves the picture unchanged. */
export function lookFilter(steps: readonly LookStep[]): string {
  return (
    steps
      .map(([name, value]) => `${name}(${Number(value.toFixed(4))})`)
      .join(" ") || "none"
  );
}

/** Rows of [r, g, b, offset] on a 0–1 scale. */
type ColorMatrix = [
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
];
const IDENTITY: ColorMatrix = [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
];
/** Linear forms published in the CSS Filter Effects specification. */
function stepMatrix([name, value]: LookStep): ColorMatrix {
  switch (name) {
    case "brightness":
      return [
        [value, 0, 0, 0],
        [0, value, 0, 0],
        [0, 0, value, 0],
      ];
    case "contrast": {
      const offset = 0.5 - 0.5 * value;
      return [
        [value, 0, 0, offset],
        [0, value, 0, offset],
        [0, 0, value, offset],
      ];
    }
    case "saturate":
      return mix(
        [
          [0.213, 0.715, 0.072, 0],
          [0.213, 0.715, 0.072, 0],
          [0.213, 0.715, 0.072, 0],
        ],
        1 - value,
      );
    case "grayscale":
      return mix(
        [
          [0.2126, 0.7152, 0.0722, 0],
          [0.2126, 0.7152, 0.0722, 0],
          [0.2126, 0.7152, 0.0722, 0],
        ],
        Math.min(1, value),
      );
    case "sepia":
      return mix(
        [
          [0.393, 0.769, 0.189, 0],
          [0.349, 0.686, 0.168, 0],
          [0.272, 0.534, 0.131, 0],
        ],
        Math.min(1, value),
      );
  }
}
function mix(target: ColorMatrix, amount: number): ColorMatrix {
  return target.map((row, r) =>
    row.map((cell, c) => IDENTITY[r][c] * (1 - amount) + cell * amount),
  ) as ColorMatrix;
}
function multiply(after: ColorMatrix, before: ColorMatrix): ColorMatrix {
  return after.map((row) =>
    [0, 1, 2, 3].map(
      (c) =>
        row[0] * before[0][c] +
        row[1] * before[1][c] +
        row[2] * before[2][c] +
        (c === 3 ? row[3] : 0),
    ),
  ) as ColorMatrix;
}
export function lookMatrix(steps: readonly LookStep[]): ColorMatrix {
  return steps.reduce<ColorMatrix>(
    (matrix, step) => multiply(stepMatrix(step), matrix),
    IDENTITY,
  );
}
/** Apply a look to RGBA bytes in place, for browsers without canvas filters. */
export function applyLookToPixels(
  data: Uint8ClampedArray,
  steps: readonly LookStep[],
) {
  const [r, g, b] = lookMatrix(steps);
  const ro = r[3] * 255,
    go = g[3] * 255,
    bo = b[3] * 255;
  for (let i = 0; i < data.length; i += 4) {
    const red = data[i],
      green = data[i + 1],
      blue = data[i + 2];
    // Uint8ClampedArray rounds and clamps each result.
    data[i] = red * r[0] + green * r[1] + blue * r[2] + ro;
    data[i + 1] = red * g[0] + green * g[1] + blue * g[2] + go;
    data[i + 2] = red * b[0] + green * b[1] + blue * b[2] + bo;
  }
}

/**
 * Safari ships `CanvasRenderingContext2D.filter` turned off, so assigning it
 * there has no effect. Check the context instead of assuming support.
 */
export function supportsCanvasFilter(ctx: CanvasRenderingContext2D): boolean {
  return typeof ctx.filter === "string";
}
