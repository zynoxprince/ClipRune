import { createCutoutMaker } from "../lib/cutout-maker";
import type { CutoutAnswer, CutoutRequest } from "../lib/cutout-protocol";
import { loadPeopleSearch } from "../lib/people-search";

// Its owner terminates it, so nothing here has to be called off or closed.
const post = (answer: CutoutAnswer, transfer: Transferable[] = []) =>
  self.postMessage(answer, { transfer });
const fail = (error: unknown) =>
  post({
    type: "failed",
    message:
      error instanceof Error
        ? error.message
        : "Telling people from their background failed. Try again.",
  });

const opening = loadPeopleSearch(new AbortController().signal);
const cut = createCutoutMaker(async (size) => (await opening)(size));

async function answer({ id, picture, ...wishes }: CutoutRequest) {
  const parts = await cut(picture, wishes);
  picture.close();
  const { mask, behind, rim } = parts;
  post(
    { type: "cut", id, ...parts },
    [mask, behind, rim].filter((part) => part !== undefined),
  );
}

// One after the other, as each picture can go by the one before.
let last = opening.then(() => post({ type: "ready" }), fail);
self.onmessage = ({ data }: MessageEvent<CutoutRequest>) => {
  last = last.then(() => answer(data)).catch(fail);
};
