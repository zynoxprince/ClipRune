import { describe, expect, it } from "vitest";
import { isCorrection, readAlong } from "@/lib/follow-script";
import { wordsOf } from "@/lib/sentences";

/**
 * What was heard, as it is written after a look at the script. Words said
 * without it are in ‹›, and words in place of others are in {}.
 */
function follow(heard: string, script: string) {
  const words = wordsOf(heard);
  const result: string[] = [];
  let at = 0;
  const alone = (to: number) =>
    result.push(...words.slice(at, to).map((word) => `‹${word}›`));
  for (const reading of readAlong(words, script)) {
    alone(reading.from);
    const { opening, said, written, closing, same } = reading;
    result.push(
      same
        ? opening + written + closing
        : `{${opening}${said}${closing} | ${written}}`,
    );
    at = reading.to;
  }
  alone(words.length);
  return result.join(" ");
}
/** The words that are written in another way than they were heard. */
const corrected = (heard: string, script: string) =>
  readAlong(wordsOf(heard), script)
    .filter((reading) => reading.same && isCorrection(reading))
    .map(({ said, written }) => `${said} → ${written}`);

const SCRIPT = `Welcome to ClipRune! Today I'll show you how to cut a podcast into short clips.
It runs in your browser, uses WebCodecs and FFmpeg, and nothing is uploaded.
First, drop your video. Then press "Find clips" and wait a moment.
If you like it, leave a comment — and don't forget to subscribe.`;

describe("reading along in a script", () => {
  it("writes names, terms and signs like the script", () => {
    expect(
      follow(
        "Welcome to clip rune. Today I'll show you how to cut a podcast into short clips it runs in your browser uses web codecs and FF MPEG and nothing is uploaded. First drop your video. Then press find clips and wait a moment. If you like it, leave a comment and don't forget to subscribe.",
        SCRIPT,
      ),
    ).toBe(SCRIPT.replace(/\n/g, " "));
  });
  it("leaves alone what was said without it", () => {
    expect(
      follow(
        "um so welcome to cliproom today I will show you how to cut a podcast into short clips you know the funny ones it runs in your browser uses web kodaks and nothing is uploaded and that is really cool",
        SCRIPT,
      ),
    ).toBe(
      "‹um› ‹so› welcome to ClipRune! Today {I will | I'll} show you how to cut a podcast into short clips ‹you› ‹know› ‹the› ‹funny› ‹ones› it runs in your browser, uses WebCodecs and nothing is uploaded ‹and› ‹that› ‹is› ‹really› ‹cool›",
    );
  });
  it("follows sentences that are said twice, and paragraphs that are left out", () => {
    expect(
      follow(
        "Welcome to clip rune. Today I'll show you how to. Today I'll show you how to cut a podcast into short clips. If you like it, leave a comment and don't forget to subscribe.",
        SCRIPT,
      ),
    ).toBe(
      "Welcome to ClipRune! Today I'll show you how to. Today I'll show you how to cut a podcast into short clips. If you like it, leave a comment — and don't forget to subscribe.",
    );
  });
  it("tells other words from misheard ones", () => {
    expect(
      follow(
        "Welcome to clip rune. Today I'll teach you how to split a podcast into tiny clips. It works in your browser.",
        SCRIPT,
      ),
    ).toBe(
      "Welcome to ClipRune! Today I'll {teach | show} you how to {split | cut} a podcast into {tiny | short} clips. It {works | runs} in your browser.",
    );
  });
  it("finds nothing in a text that nobody read", () => {
    const heard =
      "The weather is nice today and I will go to the park with my dog because he likes it there.";
    expect(readAlong(wordsOf(heard), SCRIPT)).toEqual([]);
    expect(readAlong(wordsOf(heard), "")).toEqual([]);
    expect(readAlong(wordsOf(heard), "  \n — \n")).toEqual([]);
    expect(readAlong([], SCRIPT)).toEqual([]);
    // Two words in common are an accident, and so are some small ones.
    expect(readAlong(wordsOf("your browser is old"), SCRIPT)).toEqual([]);
    expect(readAlong(wordsOf("so it is a cat"), "It is a house.")).toEqual([]);
  });
  it("never turns a sentence into its opposite", () => {
    expect(
      follow(
        "you can do this with fifteen people on Sunday and it is legal to import a million of them",
        "You can't do this with fifty people on Monday, and it is illegal to export a billion of them.",
      ),
    ).toBe(
      "You {can | can't} do this with {fifteen | fifty} people on {Sunday, | Monday} and it is {legal | illegal} to {import | export} a {million | billion} of them.",
    );
  });
  it("keeps numbers as they were said, in the script's way of writing", () => {
    expect(
      follow(
        "we have 15 percent more users and 2000 downloads in ten days with version 2.5",
        "We have 50% more users, and 2,000 downloads in 10 days with version 2.5.",
      ),
    ).toBe(
      "We have {15 percent | 50%} more users, and 2,000 downloads in {ten | 10} days with version 2.5.",
    );
  });
  it("does not take a word for the name of something else", () => {
    // A name that was heard as a name has to be closer than any other word.
    const script = "Then I showed our Twitter to everybody who was there.";
    expect(
      corrected(
        "then I showed our twitcher to everybody who was there",
        script,
      ),
    ).toEqual(["twitcher → Twitter"]);
    expect(
      follow("then I showed our Twitch to everybody who was there", script),
    ).toBe("Then I showed our {Twitch | Twitter} to everybody who was there.");
  });
  it("understands words that were cut in the wrong place", () => {
    expect(
      corrected(
        "we deploy it on cooper netties with super basis and next chase behind engine x",
        "We deploy it on Kubernetes with Supabase is and Next.js behind nginx.",
      ),
    ).toEqual([
      "cooper netties → Kubernetes",
      "super basis → Supabase is",
      "next chase → Next.js",
      "engine x → nginx",
    ]);
    expect(
      corrected(
        "you may be need a waveform every day of the week",
        "You maybe need a wave form everyday of the week.",
      ),
    ).toEqual([
      "may be → maybe",
      "waveform → wave form",
      "every day → everyday",
    ]);
  });
  it("corrects each word on its own where that is possible", () => {
    expect(
      corrected(
        "their dog likes clip rune to and there cat likes super base",
        "Their dog likes ClipRune, too, and their cat likes Supabase.",
      ),
    ).toEqual([
      "clip rune → ClipRune",
      "to → too",
      "there → their",
      "super base → Supabase",
    ]);
    // Next to a name, other words are still not that easy to mistake.
    expect(
      corrected(
        "this is how the word clip rune was found many years ago",
        "This is how the world ClipRune was found many years ago.",
      ),
    ).toEqual(["clip rune → ClipRune"]);
  });
  it("does not make hesitations a part of a word", () => {
    expect(
      follow(
        "we call it um clip rune and uh it is for everybody",
        "We call it ClipRune, and it is for everybody.",
      ),
    ).toBe("We call it ‹um› ClipRune, and ‹uh› it is for everybody.");
    expect(
      follow(
        "we call it um lovely and it is for everybody",
        "We call it beautiful, and it is for everybody.",
      ),
    ).toBe("We call it ‹um› {lovely, | beautiful} and it is for everybody.");
    expect(
      corrected("ask the um pire about it", "Ask the umpire about it."),
    ).toEqual(["um pire → umpire"]);
  });
  it("tells a remark from another wording", () => {
    const script = "We call it ClipRune, and it is for everybody.";
    expect(
      follow("we call it the best thing ever and it is for everybody", script),
    ).toBe("We call it ‹the› ‹best› ‹thing› ‹ever› and it is for everybody.");
    // What is said in a long one has nothing to do with the script.
    expect(
      corrected(
        "we call it oh sorry one moment please my phone rings in the clip room now where did we stop and it is for everybody",
        script,
      ),
    ).toEqual([]);
  });
  it("looks for the most alike of all words between two that are known", () => {
    expect(
      corrected(
        "in the end you see the clip room app for everybody here",
        "In the end you see ClipRune for everybody here.",
      ),
    ).toEqual(["clip room → ClipRune"]);
  });
  it("goes on in a stretch as long as it is clear", () => {
    // Before a remark, and after one: names are misheard there, too.
    expect(
      follow(
        "and this video was made with clip room so let me tell you something else about my weekend at the lake which was great by the way clip rune is free for everybody here",
        "And this video was made with ClipRune.\nClipRune is free for everybody here.",
      ),
    ).toBe(
      "And this video was made with ClipRune ‹so› ‹let› ‹me› ‹tell› ‹you› ‹something› ‹else› ‹about› ‹my› ‹weekend› ‹at› ‹the› ‹lake› ‹which› ‹was› ‹great› ‹by› ‹the› ‹way› ClipRune is free for everybody here.",
    );
  });
  it("compares everything where both begin and where both end", () => {
    expect(
      follow(
        "Hi everybody, this is the first video about the logiciel libre.",
        "Hello everyone, this is the first video about the logiciels libres!",
      ),
    ).toBe(
      "{Hi | Hello} {everybody, | everyone} this is the first video about the logiciels {libre! | libres}",
    );
  });
});

describe("signs and capitals", () => {
  it("follows the script where sentences begin and end", () => {
    expect(
      follow(
        "This is the app. But it is free. And TikTok likes it a lot. I do, too.",
        "This is the app, and it is free, and YouTube likes it a lot, I do, too.",
      ),
    ).toBe(
      "This is the app, {but | and} it is free, and {TikTok | YouTube} likes it a lot, I do, too.",
    );
    expect(
      follow(
        "we made it for you. it took three years, all of them were good",
        "We made it for you; it took three years. All of them were good.",
      ),
    ).toBe("We made it for you; it took three years. All of them were good.");
  });
  it("only takes over quotes and brackets as a pair", () => {
    const script =
      'Press "Find clips" now. Then you see "Find the best moments" (in green) here, and it works.';
    expect(
      follow(
        "press find clips now then you see find the best and it works",
        script,
      ),
    ).toBe('Press "Find clips" now. Then you see Find the best and it works.');
    expect(
      follow(
        "then you see find the best moments in green here and it works",
        script,
      ),
    ).toBe(
      'Then you see "Find the best moments" (in green) here, and it works.',
    );
  });
  it("begins a sentence like the script, but nothing else", () => {
    // After a remark, whatever was heard tells where a sentence begins.
    expect(
      follow(
        "well you know welcome to our show. Okay okay okay. And we have guests today",
        "Welcome to our show, and we have guests today.",
      ),
    ).toBe(
      "‹well› ‹you› ‹know› welcome to our show. ‹Okay› ‹okay› ‹okay.› And we have guests today.",
    );
  });
  it("adds no dash that nobody can hear, and takes out what is not written", () => {
    expect(
      follow(
        "Leave a comment - and don't forget to subscribe",
        "Leave a comment and don't forget to subscribe.",
      ),
    ).toBe("Leave a comment and don't forget to subscribe.");
  });
  it("leaves capitals to the speech model if the script has only those", () => {
    expect(
      follow(
        "Hello Anna, welcome to clip rune. We're glad you're here. It is great.",
        "HELLO ANNA, WELCOME TO CLIPRUNE. WE'RE GLAD YOU'RE HERE. IT IS GREAT.",
      ),
    ).toBe(
      "Hello Anna, welcome to cliprune. We're glad you're here. It is great.",
    );
  });
  it("leaves signs and capitals to it if the script has none", () => {
    const script =
      "hello anna welcome to cliprune we're glad you're here and today we talk about how to cut videos in the browser and what it takes to do that without a server and why that is good for you and for everybody else who makes videos";
    expect(
      follow(
        "Hello Anna, welcome to clip rune. We're glad you're here. And today, we talk about how to cut videos in the browser.",
        script,
      ),
    ).toBe(
      "Hello Anna, welcome to cliprune. We're glad you're here. And today, we talk about how to cut videos in the browser.",
    );
  });
  it("does not read out what is only for the reader", () => {
    expect(
      follow(
        "Hi I'm Anna. First drop your video. Then press find clips now",
        "# Welcome\n[smile] Hi, I'm **Anna**.\n\n- First, drop your [video](https://example.com).\n- Then press *Find clips* now!",
      ),
    ).toBe("Hi, I'm Anna. First, drop your video. Then press Find clips now!");
    expect(
      follow(
        "so this is it and now we begin",
        "So this is it [pause]. And now [look up]\n- we begin.",
      ),
    ).toBe("So this is it. And now we begin.");
  });
});

describe("other languages", () => {
  it.each([
    [
      "German",
      "Willkommen bei Klipp Run. Heute zeige ich euch die neuen Schnitt Werkzeuge. Damit seid ihr 50 % schneller.",
      "Willkommen bei ClipRune! Heute zeige ich euch die neuen Schnittwerkzeuge. Damit seid ihr 50 % schneller.",
    ],
    [
      "Spanish",
      "Hola a todos. Que es clip rún? Es una herramienta gratuita sin limites.",
      "¡Hola a todos! ¿Qué es ClipRune? Es una herramienta gratuita sin límites.",
    ],
    [
      "French",
      "Bonjour à tous, qu'est-ce que clip rune? Il répond bien sûr et c'est un outil libre.",
      "Bonjour à tous ! Qu'est-ce que ClipRune ? Il répond « bien sûr », et c'est un outil libre.",
    ],
    [
      "Russian",
      "Привет всем это клип рун редактор видео для всех",
      "Привет всем! Это ClipRune, редактор видео для всех.",
    ],
    [
      "Arabic",
      "مرحبا بكم في برنامجنا الجديد اليوم",
      "مرحبًا بكم في برنامجنا الجديد اليوم!",
    ],
  ])("works in %s", (_, heard, script) => {
    expect(follow(heard, script)).toBe(script);
  });
  it("has nothing to say about languages without spaces", () => {
    expect(
      readAlong(["今天我们来看一下", "剪辑工具"], "今天我们来看一下剪辑工具。"),
    ).toEqual([]);
  });
});

describe("long recordings", () => {
  /** Words that look like some, with a few of them all over the place. */
  function speech(count: number, seed: number) {
    let state = seed;
    const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
    const syllables = "ka to mi re su lo pa ne vi du go sha be fi".split(" ");
    const words = Array.from({ length: 1500 }, (_, at) =>
      Array.from(
        { length: at < 20 ? 1 : 2 + (at % 3) },
        () => syllables[Math.floor(random() * syllables.length)],
      ).join(""),
    );
    return Array.from({ length: count }, (_, at) => {
      const word = words[Math.floor(1500 ** random()) - 1];
      return at % 12 === 11 ? `${word}.` : word;
    });
  }
  it("follows an hour of speech from beginning to end", () => {
    const script = speech(9000, 5);
    // Every hundredth word is said twice, and every seventieth is left out.
    const heard = script.flatMap((word, at) =>
      at % 70 === 0 ? [] : at % 100 === 0 ? [word, word] : [word],
    );
    const readings = readAlong(heard, script.join(" "));
    const same = readings.filter((reading) => reading.same);
    expect(same.length).toBeGreaterThan(heard.length * 0.98);
    for (const { from, written } of same)
      expect(heard[from]).toContain(written.toLowerCase());
  });
  it("is not confused by a sentence that is all over the script", () => {
    const line = "and this is how we do it here every day.";
    const script = Array.from({ length: 300 }, () => line).join(" ");
    const heard = wordsOf(script.replace(/every day/g, "everyday"));
    const readings = readAlong(heard, script);
    expect(readings).toHaveLength(300 * 9);
    expect(readings.filter(isCorrection)).toHaveLength(300);
  });
});
