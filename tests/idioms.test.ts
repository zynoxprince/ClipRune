import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  idiomFor,
  knownLanguages,
  PHRASES,
  phrasesIn,
  type Phrases,
} from "@/lib/idiom";
import { listed, type Language } from "@/lib/spoken-language";

const EMOJI = /^\p{Extended_Pictographic}/u;
/** An entry as it can be said, with some ending if any of them will do. */
const said = (entry: string) => entry.replaceAll("*", "");
const twice = (entries: readonly string[]) =>
  entries.filter((entry, at) => entries.indexOf(entry) < at);

it("asks every language that there is a file for", () => {
  const files = readdirSync("src/lib/idioms").map((name) => name.slice(0, -3));
  expect(Object.keys(PHRASES).sort()).toEqual(files.sort());
  expect(knownLanguages()).toBe(
    "Dutch, English, French, German, Hindi, Italian, Portuguese, and Spanish",
  );
});

it("says whether anything is known about a language", () => {
  expect(idiomFor(["de"]).isKnown).toBe(true);
  expect(idiomFor(["hi", "en"]).isKnown).toBe(true);
  expect(idiomFor(["ru"]).isKnown).toBe(false);
  expect(idiomFor([]).isKnown).toBe(false);
});

const languages = Object.entries(PHRASES) as [Language, Phrases][];
describe.each(languages)("what is known about %s", (language, phrases) => {
  const idiom = idiomFor([language]);

  it.each([
    ["openings", idiom.opensStrongly],
    ["dangling", idiom.pointsBack],
    ["takeaways", idiom.isTakeaway],
    ["smallTalk", idiom.isSmallTalk],
    ["numbers", idiom.hasNumber],
    ["you", idiom.addresses],
    ["turns", idiom.changesTopic],
    ["steps", idiom.stepIn],
  ] as const)("finds each of the %s", (list, finds) => {
    const missed = phrasesIn(phrases[list]).filter((one) => !finds(said(one)));
    expect(missed).toEqual([]);
  });

  it("knows what somebody is about to talk about", () => {
    const missed = phrasesIn(phrases.about).filter(
      (one) => idiom.topicOf(said(one).replace("_", "xyzzy")) !== "xyzzy",
    );
    expect(missed).toEqual([]);
  });

  it.each(["leadIns", "pausedLeadIns"] as const)(
    "leaves out all of the %s",
    (list) => {
      const left = phrasesIn(phrases[list]).filter(
        (one) => idiom.tidy(`${said(one)}, xyzzy.`) !== "Xyzzy.",
      );
      expect(left).toEqual([]);
    },
  );

  it.each([
    ["small", idiom.isSmall],
    ["vague", idiom.saysNothing],
    ["strong", idiom.isStrong],
  ] as const)("knows each of the %s words", (list, knows) => {
    const words = listed(phrases[list]);
    expect(words.filter((word) => !knows(said(word)))).toEqual([]);
    expect(twice(words)).toEqual([]);
  });

  it("does not list a word as vague that is small already", () => {
    const words = listed(phrases.vague).map(said);
    expect(words.filter((word) => idiom.isSmall(word))).toEqual([]);
  });

  it("has one emoji for a word", () => {
    let emoji = "";
    const words: string[] = [];
    for (const entry of listed(phrases.emoji)) {
      if (EMOJI.test(entry)) {
        emoji = entry;
        continue;
      }
      words.push(entry);
      const word = entry.replace("*", "zz");
      expect(idiom.emojiOf(word), entry).toBe(emoji);
    }
    expect(twice(words)).toEqual([]);
    expect(words.length).toBeGreaterThan(50);
  });
});

/** Common words that begin or sound like something that they are not. */
describe("words that mean something else", () => {
  it.each<[Language, string]>([
    ["de", "Schauspieler Schenkel Spargel Freund Hörner Karte Gericht"],
    ["es", "falleció corrupción correo papá alto mal célebre"],
    ["fr", "courage cours courrier rationnel ration souris été vol"],
    ["it", "guardia Vincenzo comprendere corruzione imparziale ora carta"],
    ["nl", "vier vierkant stem stempel kaart"],
    ["pt", "grávida grave gravidade investigação corrupção lanche avô"],
  ])("puts no emoji on them in %s", (language, words) => {
    const { emojiOf } = idiomFor([language]);
    for (const word of words.split(" "))
      expect(emojiOf(word), word).toBe(undefined);
  });

  it.each<[Language, string]>([
    ["de", "Wir haben die Werbung und das Abo getestet. Die Glocke läutet."],
    ["es", "Mi hermana comparte piso. La suscripción cuesta diez euros."],
    ["fr", "J'ai payé un abonnement de sport pendant deux ans."],
    ["it", "Volevo iscrivermi all'università. Condividere la casa è dura."],
    ["nl", "Ik heb al mijn abonnementen opgezegd. Het was een aangenaam huis."],
    ["pt", "Ele falou que fui obrigado a vender. A inscrição custa cem reais."],
  ])("does not take them for small talk in %s", (language, text) => {
    expect(idiomFor([language]).isSmallTalk(text)).toBe(false);
  });

  it.each<[Language, string]>([
    ["it", "Il vento e il Trentino, dopo la quarantena"],
    ["nl", "Zullen we het vieren"],
  ])("does not take them for numbers in %s", (language, text) => {
    expect(idiomFor([language]).hasNumber(text)).toBe(false);
  });
});
