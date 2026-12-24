import { describe, expect, it } from "vitest";
import { detectCuts } from "@/lib/cuts";
import { exampleSounds, hesitationsIn } from "@/lib/hesitations";
import { languagesOf } from "@/lib/spoken-language";
import { spoken } from "./helpers/said";

/** The hesitations of a text, by the language that it shows. */
function found(text: string) {
  const words = text.split(" ");
  const hesitates = hesitationsIn(languagesOf(words));
  return words.filter((word, index) => hesitates(word, words[index - 1]));
}

describe("words that sound like a hesitation", () => {
  it.each([
    ["German", "Um acht Uhr war er da, und er hat nicht um Hilfe gebeten."],
    ["German, a few words", "Um drei Uhr kommt er."],
    [
      "German",
      "Das ist eh nicht so wichtig, sagt er, und um ihn ist es still.",
    ],
    [
      "Portuguese",
      "Um dia eu comprei um carro, e isso foi um erro muito caro.",
    ],
    ["Dutch", "Er is niet veel tijd, maar er zijn ook nog wel dingen te doen."],
    ["Danish", "Han er ikke her, men det er godt, at de er på vej hjem nu."],
    ["Danish, a few words", "Det er mig."],
    ["French", "Eh bien, on y va, et c'est pas fini."],
    [
      "Hindi in Latin letters",
      "Hum log yeh kar rahe hain aur hum nahi rukenge.",
    ],
    ["Hindi", "ऊं नमः शिवाय, हम यह नहीं करते और हूं भी नहीं।"],
    ["Arabic", "هذه كأس أمم أفريقيا التي كان من بين الأمم"],
    ["Portuguese", "Há muito tempo eu não vou lá, mas à noite é bom."],
    ["Italian", "Non è per te, ma er core de Roma è della gente."],
    ["English", "He was taken to the ER with a 5 mm cut, and they hum along."],
    ["Russian", "Это не так, а 5 мм и это всё, что есть."],
    ["Japanese", "うん 、 ええ 、 ううん 、 あの 人 は そう です"],
    ["Korean", "그 음악 은 정말 좋아요"],
  ])("are kept: %s", (_, text) => {
    expect(found(text)).toEqual([]);
  });

  it("mean something if somebody asks or calls", () => {
    expect(found("Eso es lo que hay, ¿eh? Y no es muy caro.")).toEqual([]);
    expect(found("¡Eh! Eso es lo que hay, y es muy bien.")).toEqual([]);
    expect(found("Hm? What is it that you have there?")).toEqual([]);
  });
});

describe("hesitations", () => {
  it.each([
    [
      "English",
      "So, um, this is uh the er thing. Erm… hmm, uhm, that is, mm, it.",
      ["um,", "uh", "er", "Erm…", "hmm,", "uhm,", "mm,"],
    ],
    [
      "German",
      "Das ist, äh, nicht ähm so einfach, öh, und öhm, ehm, hm, ich weiß es.",
      ["äh,", "ähm", "öh,", "öhm,", "ehm,", "hm,"],
    ],
    [
      "French",
      "C'est, euh, pas grave, heu, et euhm, hum, on est dans la rue.",
      ["euh,", "heu,", "euhm,", "hum,"],
    ],
    [
      "Spanish",
      "Eso es, eh, lo que hay, ehm, pero mmm muy bien, uh, y ya.",
      ["eh,", "ehm,", "mmm", "uh,"],
    ],
    [
      "Portuguese",
      "Isso é, hã, muito bom, ahn, mas não, hum, com ele, éh, foi mais.",
      ["hã,", "ahn,", "hum,", "éh,"],
    ],
    [
      "Italian",
      "Questo è, ehm, per te, eh, ma non sono qui, uhm, tutto bene.",
      ["ehm,", "eh,", "uhm,"],
    ],
    [
      "Dutch",
      "Het is, eh, niet zo, ehm, dat ik euh, uh, niet wil, uhm, maar ja.",
      ["eh,", "ehm,", "euh,", "uh,", "uhm,"],
    ],
    [
      "Danish",
      "Det er øh ikke her, men øhm, det er, æh, godt.",
      ["øh", "øhm,", "æh,"],
    ],
    [
      "Hindi",
      "यह, उम्म, नहीं है, अम्म, और हम्म, अं, मुझे नहीं पता, अह, क्या करें।",
      ["उम्म,", "अम्म,", "हम्म,", "अं,", "अह,"],
    ],
    [
      "Russian",
      "Это, э, не так, эээ, и эм, ммм, как это, гм, хм, они есть.",
      ["э,", "эээ,", "эм,", "ммм,", "гм,", "хм,"],
    ],
    [
      "Polish",
      "To jest, yyy, nie tak, eee, i yy ale jak to jest, hmm, tak.",
      ["yyy,", "eee,", "yy", "hmm,"],
    ],
    ["Arabic", "هذا اممم ما كان في ممم البيت", ["اممم", "ممم"]],
    [
      "Japanese",
      "えーと 、 これ は えっと あのー 、 うーん 、 んー えー 本 です",
      ["えーと", "えっと", "あのー", "うーん", "んー", "えー"],
    ],
    ["Korean", "음 저는 으음 학생 음, 입니다", ["음", "으음", "음,"]],
    ["Chinese", "今天 呃 天气 呃， 很 好", ["呃", "呃，"]],
  ])("are found: %s", (_, text, sounds) => {
    expect(found(text)).toEqual(sounds);
  });

  it("have to be followed by a pause where the language is only guessed", () => {
    expect(found("Um, hello everyone!")).toEqual(["Um,"]);
    expect(found("Hello um everyone!")).toEqual([]);
    expect(found("Hello, er, everyone!")).toEqual([]);
    expect(found("Hello uh everyone!")).toEqual(["uh"]);
  });

  it("are nothing that somebody says in one of two languages", () => {
    const both =
      "das ist nicht so einfach und ich weiß es um this is what you get when they know it um";
    expect(found(both)).toEqual([]);
    expect(found(`${both} uh`)).toEqual(["uh"]);
  });
});

describe("the examples that people see", () => {
  it.each(["en", "es", "fr", "de", "pt", "it", "nl", "ru", "ko", "ja", "zh"])(
    "are really cut out in %s",
    (language) => {
      const spoken = [language] as Parameters<typeof hesitationsIn>[0];
      const sounds = exampleSounds(spoken).split(", ");
      expect(sounds.filter((sound) => !hesitationsIn(spoken)(sound))).toEqual(
        [],
      );
    },
  );

  it("are known everywhere where the language is not", () => {
    const sounds = exampleSounds([]).split(", ");
    expect(sounds).toHaveLength(2);
    for (const sound of sounds) expect(hesitationsIn([])(sound)).toBe(true);
  });

  it("belong to the first language that has some", () => {
    expect(exampleSounds(["hi", "en"])).toBe("um, uh");
    expect(exampleSounds(["de", "en"])).toBe("äh, ähm");
  });
});

it("cuts out no word of another language", () => {
  const german = spoken(
    "Ich habe das gemacht, um Geld zu sparen, und äh er hat ähm gelacht.",
  );
  const cuts = detectCuts(
    german,
    { start: 0, end: 20 },
    { fillers: true, pauses: false },
  );
  expect(cuts).toHaveLength(2);
  const lost = german.filter(({ start, end }) =>
    cuts.some((cut) => cut.start < end && cut.end > start),
  );
  expect(lost.map(({ text }) => text)).toEqual(["äh", "ähm"]);
});
