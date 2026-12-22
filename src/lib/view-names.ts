import { pictureAt } from "./pictures";
import { cornerView } from "./reframe";
import { standingView } from "./split-view";
import { isWide, type Project } from "./types";

export type ViewName = {
  /** On a button. */
  name: string;
  /** In a sentence. */
  phrase: string;
};

/** What the views of a split screen are called, by where people see them. */
export function placeNames(project: Project): [ViewName, ViewName] {
  const small = cornerView(project);
  if (small !== undefined) {
    const large = { name: "Large view", phrase: "the large view" };
    const little = { name: "Small view", phrase: "the small view" };
    return small ? [large, little] : [little, large];
  }
  return isWide(project.aspect)
    ? [
        { name: "Left", phrase: "the left view" },
        { name: "Right", phrase: "the right view" },
      ]
    : [
        { name: "Top", phrase: "the top view" },
        { name: "Bottom", phrase: "the bottom view" },
      ];
}

const PICTURES = {
  screen: { name: "Screen", phrase: "the screen" },
  camera: { name: "Camera", phrase: "the camera" },
};
/** What they are called by what they show, where that is known. */
export function viewNames(project: Project): [ViewName, ViewName] {
  if (project.cameraAt === undefined) return placeNames(project);
  const [first, second] = standingView(project).map(({ x }) => pictureAt(x));
  return first === second
    ? placeNames(project)
    : [PICTURES[first], PICTURES[second]];
}
