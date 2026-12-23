import { describe, expect, it } from "vitest";
import {
  findNames,
  NAME_LIMITS,
  namesOf,
  withSpellings,
  type KnownNames,
  type Spelling,
} from "@/lib/names";
import { wordsOf } from "@/lib/sentences";

const isName = (said: string, name: string): Spelling => ({
  said,
  name,
  isName: true,
});
const isOther = (said: string, name: string): Spelling => ({
  said,
  name,
  isName: false,
});
/** A list of names with all that was decided about them, in that order. */
const know = (names: string[], ...spellings: Spelling[]): KnownNames =>
  withSpellings({ names, spellings: [] }, spellings);
/**
 * What is found in something that was said. What is only a question has a
 * question mark, and what somebody has decided before an exclamation mark.
 * Ordinary words that were a name before have a tilde.
 */
function find(text: string, names: string[], ...spellings: Spelling[]) {
  return findNames(wordsOf(text), know(names, ...spellings)).map(
    ({ said, written, same, isKnown, isWord }) =>
      `${said} → ${written}${same ? "" : "?"}${isKnown ? "!" : ""}${isWord ? "~" : ""}`,
  );
}
/** The text with all the names that are found in it. */
function write(text: string, names: string[], ...spellings: Spelling[]) {
  const words = wordsOf(text);
  for (const reading of findNames(words, know(names, ...spellings)).reverse())
    words.splice(
      reading.from,
      reading.to - reading.from,
      reading.opening + reading.written + reading.closing,
    );
  return words.join(" ");
}

describe("a list of names", () => {
  it("has one on each line, or several with commas", () => {
    expect(
      namesOf("ClipRune\n\n  Anna   Kowalski \n- Next.js\nClipRune"),
    ).toEqual(["ClipRune", "Anna Kowalski", "Next.js"]);
    expect(namesOf("Anna, Ben; ClipRune")).toEqual(["Anna", "Ben", "ClipRune"]);
    // On lines, a comma is a part of the name.
    expect(namesOf("Tyler, the Creator\nAcme, Inc.")).toEqual([
      "Tyler, the Creator",
      "Acme, Inc.",
    ]);
    // Nothing is left of what has no letters that can be compared.
    expect(namesOf(" \n…\n剪辑\n")).toEqual([]);
  });

  it("does not grow without end", () => {
    const many = Array.from({ length: 600 }, (_, at) => `Name${at}`);
    expect(namesOf(many.join("\n"))).toHaveLength(NAME_LIMITS.names);
    expect(namesOf("x".repeat(500))[0]).toHaveLength(
      NAME_LIMITS.nameCharacters,
    );
  });
});

describe("names that were heard in another way", () => {
  it("are found by their sound", () => {
    const names = ["ClipRune", "Supabase", "Kubernetes", "Anthropic"];
    expect(
      find("We built clip room on super base and cooper netties.", names),
    ).toEqual([
      "clip room → ClipRune",
      "super base → Supabase?",
      "cooper netties → Kubernetes",
    ]);
    expect(find("That is and tropic, isn't it?", names)).toEqual([
      "and tropic → Anthropic?",
    ]);
    expect(find("we clip videos on a base", names)).toEqual([]);
    // Two words that meet in the same sound, and a name with a point in it.
    expect(find("types script with view js", ["TypeScript", "Vue.js"])).toEqual(
      ["types script → TypeScript", "view js → Vue.js?"],
    );
  });

  it("keep everything around them", () => {
    expect(
      write('I said: "clip rune!" Is clip rune\'s logo (clip runes)?', [
        "ClipRune",
      ]),
    ).toBe('I said: "ClipRune!" Is ClipRune\'s logo (ClipRunes)?');
    expect(write("engine x's logo and fig ma’s", ["nginx", "Figma"])).toBe(
      "nginx's logo and Figma’s",
    );
    // This name ends like that already.
    expect(write("Kuber netties, cooper netties's", ["Kubernetes"])).toBe(
      "Kubernetes, Kubernetes's",
    );
    // Other languages have other things around names.
    expect(write("l'open ai et d'Open AI", ["OpenAI"])).toBe(
      "l'OpenAI et d'OpenAI",
    );
    expect(write("Clip Run'un sesi", ["ClipRune"])).toBe("ClipRune'un sesi");
    expect(find("O'Reilly's book, o'reilly", ["O'Reilly"])).toEqual([
      "o'reilly → O'Reilly",
    ]);
  });

  it("are left alone where they are right", () => {
    const names = ["ClipRune", "Clip", "Anna Kowalski"];
    expect(
      find("The ClipRune team, ClipRune's app and Anna Kowalski.", names),
    ).toEqual([]);
    expect(find("a clip rune and a clip", names)).toEqual([
      "clip rune → ClipRune",
      "clip → Clip?",
    ]);
  });

  it("do not go on after a sentence or a pause", () => {
    expect(find("That is the clip. Room for more.", ["ClipRune"])).toEqual([]);
    expect(find("Take the clip, room for more.", ["ClipRune"])).toEqual([]);
    expect(find("the clip um room", ["ClipRune"])).toEqual([]);
    expect(find("that was um", ["WASM"])).toEqual([]);
    expect(find("we are open I'm sure", ["OpenAI"])).toEqual([]);
    // With a comma, it can be a name, but does not have to.
    expect(find("In the next, JS is easy", ["Next.js"])).toEqual([
      "next, JS → Next.js?",
    ]);
    expect(find("my clip, rune by rune", ["ClipRune"])).toEqual([
      "clip, rune → ClipRune?",
    ]);
  });

  it("are never guessed from small words", () => {
    const text =
      "who is with some of them then, who has been to me and the no in my home";
    const names = ["Vue", "Vite", "Zoom", "Ben", "Deno", "Tom", "Will", "Sam"];
    expect(find(text, names)).toEqual([]);
    expect(find("I will be there", ["Will"])).toEqual([]);
    expect(find("it is not in there", ["Notion"])).toEqual([]);
    // Others that are short have to look like names.
    expect(find("we ate white bread with Jon", ["Vite", "John"])).toEqual([
      "Jon → John?",
    ]);
    expect(find("Jon ate it", ["John"])).toEqual([]);
    expect(find("the Radius in June", ["Redis", "John"])).toEqual([]);
    expect(find("and Jan, Jane and Jean", ["John"])).toEqual([]);
    // Even the same letters can be two everyday words.
    expect(find("the red is a bit done", ["Redis", "Python"])).toEqual([
      "red is → Redis?",
      "bit done → Python?",
    ]);
  });

  it("are a question when an ordinary word sounds like them", () => {
    const names = ["Claude", "Descript", "Sara"];
    expect(
      find("I described the cloud to Sarah, and Sarah laughed", names),
    ).toEqual([
      "described → Descript?",
      "cloud → Claude?",
      "Sarah → Sara?",
      "Sarah → Sara?",
    ]);
  });

  it("get their capitals, unless it can be something else", () => {
    const names = ["YouTube", "Apple", "nginx", "JSON"];
    expect(find("youtube shows an apple, Nginx and json files", names)).toEqual(
      ["youtube → YouTube", "apple → Apple?", "json → JSON"],
    );
    // Terms in small letters are no names, and begin a sentence as usual.
    expect(write("Sour dough is alive. Sourdough!", ["sourdough"])).toBe(
      "Sourdough is alive. Sourdough!",
    );
    expect(write("my sour dough", ["sourdough"])).toBe("my sourdough");
  });

  it("can have numbers", () => {
    const names = ["Web3", "GPT-4"];
    expect(find("web 3 and gpt 4", names)).toEqual([
      "web 3 → Web3",
      "gpt 4 → GPT-4",
    ]);
    expect(find("web 2 and gpt 5", names)).toEqual([]);
  });

  it("can be the first or the last name of somebody", () => {
    const names = ["Anna Kowalski", "New York Times"];
    expect(
      find("I met anna kowalsky. Then Kowalsky said it was times", names),
    ).toEqual(["anna kowalsky → Anna Kowalski", "Kowalsky → Kowalski?"]);
    // Then nobody has to be called by both.
    expect(find("so Kowalski and Kowalski agree", names)).toEqual([]);
    // A split one can be meant as two words, even if the name cannot.
    expect(find("a black burn", ["Anna Blackburn"])).toEqual([
      "black burn → Blackburn?",
    ]);
    expect(find("a black burn", ["Blackburn"])).toEqual([
      "black burn → Blackburn",
    ]);
    // Short ones and those of companies are not looked for.
    expect(
      find("so Kym at the Akademy", ["Kim Bauer", "New York Film Academy"]),
    ).toEqual([]);
  });

  it("are found as a whole rather than in parts", () => {
    const names = ["Anna", "Next", "Kowalski", "Anna Kowalski", "Next.js"];
    expect(find("Anna Kowalska uses next jazz", names)).toEqual([
      "Anna Kowalska → Anna Kowalski",
      "next jazz → Next.js",
    ]);
    expect(find("Next we ask Anna", names)).toEqual([]);
    // Of several names, it is the one that sounds like it most.
    expect(find("clip run", ["Clipper One", "ClipRune"])).toEqual([
      "clip run → ClipRune",
    ]);
    expect(find("oh jon, Jon and John", ["John", "Jon"])).toEqual([
      "jon → Jon?",
    ]);
    // Only what belongs to the name is a part of it.
    expect(find("ein clip run e basta", ["ClipRune"])).toEqual([
      "clip run → ClipRune",
    ]);
  });

  it("are not told by capitals where every noun has one", () => {
    const german = `Also ich habe mir gestern eine neue Kamera gekauft, weil der
      Akku jetzt den ganzen Tag hält. Wenn du damit ein Video machst, drückst du
      nur auf den Knopf, und der Rest geht von allein. Das Licht im Zimmer ist
      wichtig, aber am Ende zählt die Geschichte. Meine Freunde haben im Garten
      ein Fest gefeiert, und das Wetter war gut. Dann kam der Hund von nebenan
      und hat die Torte vom Tisch geholt. Seitdem steht unser Kuchen immer oben
      auf dem Schrank, und jeder Besuch bekommt die Geschichte zu hören.`;
    const known = isName("Cloud", "Claude");
    expect(find("Das ist in der Cloud.", ["Claude"], known)).toEqual([
      "Cloud → Claude!",
    ]);
    expect(find(`${german} Das ist in der Cloud.`, ["Claude"], known)).toEqual([
      "Cloud → Claude!~",
    ]);
    // Ordinary words have to be more alike than those heard as a name.
    const text = "Wir nehmen Superbase.";
    expect(find(text, ["Supabase"])).toEqual(["Superbase → Supabase?"]);
    expect(find(`${german} ${text}`, ["Supabase"])).toEqual([]);
    // English has them where a sentence begins, and wherever somebody says I.
    const english = `Welcome. Today I'm glad. People ask. Nobody knows. Then
      I've seen it, and I'd say I'll take it. Maybe. Look at Superbase.`;
    expect(find(english, ["Supabase"])).toEqual(["Superbase → Supabase?"]);
  });

  it("can be in other alphabets", () => {
    expect(find("это клип рун", ["ClipRune"])).toEqual(["клип рун → ClipRune"]);
    expect(find("вот кубернетес", ["Кубернетис"])).toEqual([
      "кубернетес → Кубернетис?",
    ]);
    expect(find("我们用 clip rune 剪辑", ["ClipRune"])).toEqual([
      "clip rune → ClipRune",
    ]);
  });
});

describe("what somebody has decided about a name", () => {
  it("counts from then on, however it sounds", () => {
    expect(find("mister win is here", ["Nguyen"])).toEqual([]);
    expect(
      find("mister Win's here", ["Nguyen"], isName("win", "Nguyen")),
    ).toEqual(["Win → Nguyen!"]);
    expect(find("the cloud", ["Claude"], isName("Cloud", "Claude"))).toEqual([
      "cloud → Claude!~",
    ]);
    expect(
      find(
        "super bass, super base",
        ["Supabase"],
        isName("super base", "Supabase"),
      ),
    ).toEqual(["super bass → Supabase?", "super base → Supabase!"]);
  });

  it("counts for these words, and not for a part of another name", () => {
    const names = ["ClipRune", "Clip Runner"];
    expect(find("a clip run", names)).toEqual(["clip run → ClipRune"]);
    expect(
      find("a clip run", names, isName("clip run", "Clip Runner")),
    ).toEqual(["clip run → Clip Runner!"]);
    // Even if another name has the same letters.
    expect(
      find("so anna is here", ["Anna", "Ana"], isName("anna", "Ana")),
    ).toEqual(["anna → Ana!~"]);
    // The cloud was Claude once, but not in here.
    const others = ["Claude", "Cloudflare"];
    expect(find("on cloud flair", others, isName("cloud", "Claude"))).toEqual([
      "cloud flair → Cloudflare",
    ]);
  });

  it("does not turn every ordinary word into a name", () => {
    const names = ["Nguyen", "Ben", "YouTube", "Web3", "ClipRune"];
    const known = [
      isName("win", "Nguyen"),
      isName("has been", "Ben"),
      isName("youtube", "YouTube"),
      isName("3", "Web3"),
      isName("clip room", "ClipRune"),
    ];
    expect(
      find("Win! I win, has been a win, and Mister Win too", names, ...known),
    ).toEqual([
      // Every sentence begins with a capital.
      "Win → Nguyen!~",
      "win → Nguyen!~",
      "has been → Ben!~",
      "win → Nguyen!~",
      "Win → Nguyen!",
    ]);
    // These cannot be anything else.
    expect(find("on youtube 3 and in my clip room", names, ...known)).toEqual([
      "youtube → YouTube!",
      "3 → Web3!",
      "clip room → ClipRune!",
    ]);
  });

  it("can be that it is something else", () => {
    const text = "nel clip room e un clip rune";
    expect(find(text, ["ClipRune"], isOther("clip room", "ClipRune"))).toEqual([
      "clip room → ClipRune?!",
      "clip rune → ClipRune",
    ]);
    // One of its words can still be a name, and all of it another one.
    expect(
      find(text, ["ClipRune", "Clip"], isOther("clip room", "ClipRune")),
    ).toEqual(["clip → Clip?", "clip rune → ClipRune"]);
    const names = ["ClipRune", "ClipRoom"];
    expect(find(text, names, isOther("clip room", "ClipRune"))).toEqual([
      "clip room → ClipRoom",
      "clip rune → ClipRune",
    ]);
  });

  it("is forgotten together with the name, and can be changed", () => {
    expect(find("mister win", ["Anna"], isName("win", "Nguyen"))).toEqual([]);
    const [yes, no] = [isName("win", "Nguyen"), isOther("Win!", "Nguyen")];
    expect(know([], yes, no).spellings).toEqual([isOther("win", "Nguyen")]);
    expect(know([], no, yes).spellings).toEqual([yes]);
  });

  it("does not grow without end", () => {
    const many = Array.from({ length: 6_000 }, (_, at) =>
      isName(`word ${at}`, "Nguyen"),
    );
    // What was said again is as good as new.
    const { spellings } = know([], ...many, many[0], isName("…", "Nguyen"));
    expect(spellings).toHaveLength(NAME_LIMITS.spellings);
    expect(spellings.at(-1)).toEqual(many[0]);
  });
});
