import { describe, expect, it } from "vitest";
import { heuristicEmphasis } from "@/lib/emphasis";
import { inLatinLetters } from "@/lib/hinglish";
import { idiomOf } from "@/lib/idiom";
import { suggestClips } from "@/lib/local-suggestions";
import { wordsOf } from "@/lib/sentences";
import { draftPost } from "@/lib/social-post";
import { languagesIn } from "@/lib/spoken-language";
import { createProject, type Cue, type Project } from "@/lib/types";
import { TALKS } from "./fixtures/talks";

const WORD = 0.4;
/** What a speech model makes of it: captions of up to six words. */
function heard(text: string): Project {
  const cues: Cue[] = [];
  let time = 0;
  for (const sentence of text.split(/(?<=[.?!।])\s+/u)) {
    const words = wordsOf(sentence);
    for (let at = 0; at < words.length; at += 6) {
      const some = words.slice(at, at + 6);
      const [start, end] = [time, time + some.length * WORD];
      cues.push({ id: `${cues.length}`, start, end, text: some.join(" ") });
      time = end;
    }
    time += 0.25;
  }
  const project = createProject("Talk", time + 1, "talk.mp4", 1080, 1920);
  return { ...project, cues };
}

type Expected = {
  /** How the best two clips begin. */
  titles: string[];
  /** Some of the hashtags of both. */
  tags: string[];
  /** Some of the words that are highlighted. */
  words: string[];
};
const EXPECTED: Record<string, Expected> = {
  es: {
    titles: ["Nadie te cuenta esto, pero", "¿Cómo empezaste con"],
    tags: ["negocio", "vecinos", "panadería"],
    words: ["mil", "desastre", "nadie", "confianza"],
  },
  pt: {
    titles: ["Hoje eu vou contar como", "Ninguém te fala isso, mas"],
    tags: ["dívida", "banco", "cartão"],
    words: ["quarenta", "dinheiro", "ninguém"],
  },
  fr: {
    titles: ["Pourquoi tu as quitté", "Personne ne vous le dit"],
    tags: ["pain", "farine", "argent"],
    words: ["mille", "perdu", "personne", "bonheur"],
  },
  de: {
    titles: ["Warum kneten so viele Leute", "Fast alle machen dabei"],
    tags: ["Teig", "Kruste", "Mehl", "Wasser"],
    words: ["fehler", "fünfhundert", "geheimnis"],
  },
  it: {
    titles: ["Perché tutti sbagliano la carbonara?"],
    tags: ["carbonara", "uova", "fuoco"],
    words: ["cento", "sbagliano", "segreto"],
  },
  nl: {
    titles: ["Vandaag vertel ik hoe", "De grootste fout die"],
    tags: ["spaarrekening", "salaris"],
    words: ["grootste", "driehonderd", "geld"],
  },
  hi: {
    titles: ["सोचिए, एक छोटी सी गलती", "क्या आपको पता है कि"],
    tags: ["अंतरिक्ष", "धातु"],
    words: ["अंतरिक्ष", "गलती", "मेहनत"],
  },
  "hi in Latin letters": {
    titles: ["Sochiye, ek chhoti si galti", "Kya aapko pata hai ki"],
    tags: ["antariksh", "dhatu"],
    words: ["antariksh", "galti", "mehnat"],
  },
};

const talks = TALKS.flatMap(([language, text]) => [
  { name: language as string, language, text },
  ...(language === "hi"
    ? [
        {
          name: `${language} in Latin letters`,
          language,
          text: inLatinLetters(text),
        },
      ]
    : []),
]);
describe.each(talks)("a talk in $name", ({ name, language, text }) => {
  const project = heard(text);
  const idiom = idiomOf(project.cues);
  const clips = suggestClips(project, {
    minDuration: 10,
    maxDuration: 30,
    count: 2,
  });
  const posts = clips.map((clip, at) =>
    draftPost(project, { ...clip, id: `clip ${at}` }),
  );

  it("is told by its words", () => {
    expect(languagesIn(project.cues)[0]).toBe(language);
  });

  it("has clips that begin with the point", () => {
    const { titles } = EXPECTED[name];
    expect(clips.length).toBeGreaterThanOrEqual(titles.length);
    for (const [at, title] of titles.entries())
      expect(clips[at].title.slice(0, title.length)).toBe(title);
    for (const { title, hook = "" } of clips)
      for (const said of [title, hook])
        expect(idiom.isSmallTalk(said), said).toBe(false);
  });

  it("gets hashtags that name what it is about", () => {
    const tags = posts.flatMap(({ hashtags }) => hashtags);
    expect(tags).toEqual(expect.arrayContaining(EXPECTED[name].tags));
    for (const tag of tags)
      expect(idiom.saysNothing(tag, true), tag).toBe(false);
  });

  it("highlights words that say something", () => {
    const picked = [...heuristicEmphasis(project.cues).values()];
    const words = picked.flatMap(({ keywords }) => keywords);
    expect(words).toEqual(expect.arrayContaining(EXPECTED[name].words));
    expect(words.length).toBeGreaterThan(project.cues.length * 0.3);
    expect(words.length).toBeLessThan(project.cues.length * 0.9);
    // Everyday words are only highlighted if they are strong, too.
    for (const word of words)
      expect(!idiom.isSmall(word) || idiom.isStrong(word), word).toBe(true);
  });
});
