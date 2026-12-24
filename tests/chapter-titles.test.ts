import { describe, expect, it } from "vitest";
import { titlesFor } from "@/lib/chapter-titles";
import type { Cue } from "@/lib/types";
import { vocabularyOf } from "@/lib/vocabulary";
import { captionsOf } from "./helpers/lines";

/** The titles of chapters that have an empty line between them. */
function titles(text: string, options?: Parameters<typeof captionsOf>[1]) {
  const chapters: Cue[][] = [];
  let from = 0.5;
  for (const part of text.trim().split(/\n\s*\n/)) {
    const { cues, duration } = captionsOf(part, { ...options, from });
    chapters.push(cues.map((cue) => ({ ...cue, id: `${from} ${cue.id}` })));
    from = duration;
  }
  return titlesFor(chapters, vocabularyOf(chapters.flat()));
}
const only = (text: string) => titles(text).map(({ title }) => title);

describe("the title of a chapter", () => {
  it("is what somebody says that they will talk about", () => {
    const [bread, money] = titles(`
      Let's talk about sourdough bread.
      The dough needs a whole night in the fridge.
      Nobody has to knead it for hours.

      Okay, moving on to money.
      I had nothing left after the first year.
      The bank said no three times.`);
    expect(bread.title).toBe("Sourdough bread");
    expect(money.title).toBe("Money");
    // Whoever says so surely means it.
    expect(bread.value).toBeGreaterThan(1);
    expect(money.value).toBeGreaterThan(1);
  });

  it("is a question that somebody else answers", () => {
    expect(
      only(`
      0|Good to see you.
      0|Why did you leave the bank after nine years?
      1|I was bored, and my boss knew it.
      1|One morning I just did not go.

      0|What does a normal day look like for you?
      1|I get up at four and light the oven.
      1|At six the first people come in.`),
    ).toEqual([
      "Why did you leave the bank after nine years?",
      "What does a normal day look like for you?",
    ]);
  });

  it("is what comes up again and again", () => {
    expect(
      only(`
      It all started with the oven.
      My oven was from an old pizzeria, and the oven took six men to carry.
      We cleaned the oven for a week.
      An oven like that never cools down.

      Then there was the rent.
      The rent went up twice, and nobody told us about the rent.
      So I called the landlord about the rent.
      A lower rent would have saved us.`),
    ).toEqual(["Oven", "Rent"]);
  });

  it("has several words where they belong together", () => {
    expect(
      only(`
      The minimum wage was all over the news.
      People asked me about the minimum wage in every town.
      A higher minimum wage helps the shops, too.
      Nobody lives well on the minimum wage.

      I also fix bicycles.
      The bicycle in the window is blue, and nobody wants that bicycle.
      A good bicycle needs oil.
      Every bicycle has a number.`),
    ).toEqual(["Minimum wage", "Bicycle"]);
  });

  it("joins two things the way people do in this language", () => {
    expect(
      only(`
      Der Teig braucht Zeit, und das Wasser muss kalt sein.
      Nimm mehr Wasser, wenn der Teig zu fest ist.
      Kaltes Wasser macht den Teig besser.
      Der Teig kommt in den Kühlschrank, das Wasser nicht.

      Die Miete war hoch und der Vertrag schlecht.
      Lies den Vertrag, bevor du Miete zahlst.
      Im Vertrag stand nichts über die Miete im Winter.
      Wir haben den Vertrag gekündigt und die Miete gespart.`),
    ).toEqual(["Teig und Wasser", "Miete und Vertrag"]);
  });

  it("is a step of a list, even a short one", () => {
    expect(
      only(`
      Step one, the pot.
      A deep pot is best, because the roots go down.

      Step two, water.
      Never on the leaves, and only in the morning.`),
    ).toEqual(["Step one, the pot", "Step two, water"]);
  });

  it("leaves out how somebody begins to talk", () => {
    expect(
      only(`
      So, um, you know, nobody ever told me how lonely this job is.
      I worked at night for ten years.`),
    ).toEqual(["Nobody ever told me how lonely this job is"]);
  });

  it("has no article in front of what it is about", () => {
    const [{ title }] = titles(
      `Je suis né là-bas.
      ---
      Mon père a fondé l'entreprise, et ma mère a sauvé l'entreprise.
      Sans l'entreprise, je serais parti.
      On ne vend pas l'entreprise.`,
      { pause: 60 },
    );
    expect(title).toBe("Entreprise");
    expect(
      only("Let's talk about the oven.\nSix men had to carry it."),
    ).toEqual(["Oven"]);
  });

  it("begins with a capital letter and does not end like a sentence", () => {
    for (const { title } of titles(`
      0|…and then, well, my father closed the shop for good.
      1|He never talked about it.

      0|¿Y qué hiciste con el dinero que te quedaba?
      1|Compré una bicicleta y me fui.`)) {
      expect(title).toMatch(/^[¿¡]*\p{Lu}/u);
      expect(title).not.toMatch(/[.,;:…]$/);
    }
  });

  it("is never too long for a list", () => {
    const [{ title }] = titles(`
      The one thing I tell every single person who wants to open small shops in quiet mountain villages is wait.`);
    expect(title).toBe(
      "The one thing I tell every single person who wants to open small…",
    );
  });

  it("is something that was said, if nothing tells what it is about", () => {
    const [{ title, value }] = titles(`
      Yeah.
      Right.
      I think so too, honestly.`);
    expect(title).toBe("I think so too, honestly");
    expect(value).toBeLessThan(0.7);
    expect(only("Yeah.")).toEqual(["Yeah"]);
  });

  it("does not take whole sentences where nobody can tell them apart", () => {
    const [{ title }] = titles(
      `let's talk about the oven because that oven was from an old pizzeria
      it took six men to carry it and we cleaned it for a week
      an oven like that never cools down`,
      { words: 6 },
    );
    expect(title).toBe("Oven");
  });

  it("finds topics where words have no spaces between them", () => {
    const said = titles(
      `ラーメンのスープは一番大切です。
      スープには昆布を使います。
      スープが濁ったら、火が強すぎます。

      ピアノは毎日練習します。
      ピアノの練習は十五分でも十分です。
      毎日の練習で指が動くようになります。`,
      { hasSpaces: false },
    );
    expect(said[0].title).toMatch(/スープ/);
    expect(said[1].title).toMatch(/練習|ピアノ/);
  });

  it("is there for every chapter, in their order", () => {
    expect(titlesFor([], vocabularyOf([]))).toEqual([]);
    expect(titles("Bread is great.\n\nBikes are fun.")).toHaveLength(2);
  });
});
