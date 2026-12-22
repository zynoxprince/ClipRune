import { expect, type Page } from "@playwright/test";
import type {
  FaceFramingInput,
  FaceFramingRequest,
  FaceFramingResponse,
} from "../../src/lib/face-framing-protocol";

type FaceWorker = {
  onmessage: ((event: { data: FaceFramingResponse }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessageerror: ((event: unknown) => void) | null;
  /** Still delivers messages after the page has let go of the worker. */
  deliver?: (event: { data: FaceFramingResponse }) => void;
  input?: FaceFramingInput;
  commands: string[];
  terminated: boolean;
  postMessage: (request: FaceFramingRequest) => void;
  terminate: () => void;
};
type FaceWindow = Window & { __faceWorkers: FaceWorker[] };

/** Somebody in the picture, as far as a test cares. */
export type Somebody = {
  /**
   * When the middle of the face is where, in pixels of the video. It moves in
   * a straight line in between, and nobody is there before or after.
   */
  path: readonly (readonly [time: number, x: number])[];
  /** When the mouth moves. */
  talks?: readonly (readonly [from: number, to: number])[];
};

/** Searches for faces are answered by the test instead of a real worker. */
export async function fakeFaceWorkers(page: Page) {
  await page.addInitScript(() => {
    const state = window as unknown as FaceWindow;
    state.__faceWorkers = [];
    const NativeWorker = window.Worker;
    window.Worker = function (url: string | URL, options?: WorkerOptions) {
      if (options?.name !== "cliprune-face-framing")
        return new NativeWorker(url, options);
      const worker: FaceWorker = {
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        commands: [],
        terminated: false,
        postMessage(request) {
          worker.commands.push(request.type);
          if (request.type !== "look") return;
          worker.input = request.input;
          worker.deliver = worker.onmessage ?? undefined;
        },
        terminate() {
          worker.terminated = true;
        },
      };
      state.__faceWorkers.push(worker);
      return worker;
    } as unknown as typeof Worker;
  });
}

export const faceWorkers = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as FaceWindow).__faceWorkers.map(
      ({ commands, terminated, input }) => ({
        commands,
        terminated,
        stretches: input?.stretches,
      }),
    ),
  );

/** Waits until a worker was asked to look, and returns what it is to look at. */
export async function asked(page: Page, index: number) {
  await expect
    .poll(async () => (await faceWorkers(page))[index]?.commands)
    .toEqual(["look"]);
  return (await faceWorkers(page))[index].stretches!;
}

/** Waits until nobody needs a worker anymore. */
export const letGo = (page: Page, index: number) =>
  expect
    .poll(async () => (await faceWorkers(page))[index]?.terminated)
    .toBe(true);

/** Sends whatever a worker could send. */
export const tell = (
  page: Page,
  index: number,
  ...messages: FaceFramingResponse[]
) =>
  page.evaluate(
    ({ index, messages }) => {
      const { __faceWorkers } = window as unknown as FaceWindow;
      for (const data of messages) __faceWorkers[index].deliver!({ data });
    },
    { index, messages },
  );

/** Answers a whole search: these people are there, and nobody else. */
export const showPeople = (
  page: Page,
  index: number,
  people: readonly Somebody[] = [],
) =>
  page.evaluate(
    ({ index, people }) => {
      const worker = (window as unknown as FaceWindow).__faceWorkers[index];
      const { height, stretches } = worker.input!;
      const send = (data: FaceFramingResponse) => worker.deliver!({ data });
      const size = height / 5;
      const facesAt = (time: number, look: number) =>
        people.flatMap(({ path, talks }) => {
          const next = path.findIndex(([when]) => when >= time - 1e-6);
          if (next < 0 || (!next && path[0][0] > time + 1e-6)) return [];
          const [to, x1] = path[next];
          const [from, x0] = path[Math.max(0, next - 1)];
          const x =
            to > from ? x0 + ((time - from) / (to - from)) * (x1 - x0) : x1;
          const talking = talks?.some(([a, b]) => time >= a && time < b);
          return [
            {
              x: x - size / 2,
              y: height * 0.45 - size / 2,
              width: size,
              height: size,
              confidence: 0.9,
              mouth: talking && look % 2 ? 0.09 : 0.01,
            },
          ];
        });
      send({ type: "ready" });
      for (const { first, last } of stretches) {
        const looks = [];
        for (let look = first; look <= last; look++) {
          const time = look / 5;
          looks.push({ time, faces: facesAt(time, look) });
          send({ type: "looked" });
        }
        send({ type: "seen", stretch: { first, last, looks, cuts: [] } });
      }
      send({ type: "done" });
    },
    { index, people },
  );
