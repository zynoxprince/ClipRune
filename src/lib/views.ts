import { cropFocusAtTime, halfFocusAtTime } from "./crop-motion";
import { frameRect } from "./framing";
import {
  ownView,
  zoomOf,
  type PlacedView,
  type Size,
  type UsualView,
} from "./own-view";
import { CARD_CORNERS, croppedPictures, pictureArea } from "./picture-area";
import type { Pictures } from "./pictures";
import { sceneAt, scenesOf } from "./scenes";
import { isLone, splitPlaces, usualView, type OwnScene } from "./split-view";
import type { Project, Scene } from "./types";

/** What the video has of the frame: all of it, or a half beside a picture. */
export type Room = Size & { half?: boolean };
/** A view, and what says which picture it shows of a video with two of them. */
export type SeenView = PlacedView & { pictures: Pictures };

/** What a clip shows of its video in any layout, and where in the frame. */
export function viewsAt(
  project: Project,
  time: number,
  room: Room,
  {
    scene = sceneAt(scenesOf(project), time),
    video = project,
  }: { scene?: Scene; video?: Size } = {},
): SeenView[] {
  if (project.frameMode === "split")
    return splitPlaces(project, time, room.width, room.height, scene).map(
      (view) => ({ ...view, pictures: project }),
    );
  const usual = onlyView(project, time, room, video);
  const { place, focus, zoom } = isLone(scene)
    ? ownView(video, usual, room, scene, time)
    : usual;
  return [{ place, focus, zoom, pictures: usual.pictures }];
}

/** How close the view is that a scene decides about, and as usual. */
export function ownZoom(project: Project, scene: OwnScene, frame: Size) {
  const { time, zoom } = scene;
  const usual =
    project.frameMode === "split"
      ? usualView(project, scene, time, frame)
      : onlyView(project, time, frame);
  return zoomOf(project, usual, frame, zoom);
}

/** The view that all layouts but the split screen have, as usual. */
function onlyView(
  project: Project,
  time: number,
  { width, height, half }: Room,
  video: Size = project,
): UsualView {
  const { audioOnly, frameMode, cropZoom = 100 } = project;
  if (frameMode === "fit") {
    const all = frameRect(video.width, video.height, width, height, "fit");
    return {
      place: { x: all.dx, y: all.dy, width: all.dw, height: all.dh },
      focus: { x: 50, y: 50 },
      zoom: 1,
      pictures: {},
      whole: true,
      stays: false,
      // Screens are wide, and tall videos are of people.
      person: !audioOnly && video.height > video.width,
    };
  }
  // Beside a picture there is no room for a card and what is around it.
  const card =
    frameMode === "card" && !half
      ? pictureArea(project, width, height)
      : undefined;
  return {
    place: card
      ? { ...card, radius: Math.min(card.width, card.height) * CARD_CORNERS }
      : { x: 0, y: 0, width, height },
    focus: (half ? halfFocusAtTime : cropFocusAtTime)(project, time),
    zoom: cropZoom / 100,
    pictures: croppedPictures(project, half),
    whole: false,
    stays: !!card,
    person: !audioOnly,
  };
}
