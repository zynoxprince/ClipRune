import { describe, expect, it } from "vitest";
import { isCorrection, readAlong } from "@/lib/follow-script";
import { latinHindiSound } from "@/lib/hindi";
import { inLatinLetters } from "@/lib/hinglish";
import { wordsOf } from "@/lib/sentences";

/** Whether these are ways to write the same word. */
const isOne = (...words: string[]) =>
  new Set(words.map(latinHindiSound)).size === 1;

describe("a Hindi word in Latin letters", () => {
  it("is the same one in all the ways people write it", () => {
    for (const words of [
      "main mai mein me m",
      "hai hain he h hn",
      "nahi nahin nahee nhi",
      "kyun kyu kyon kyo",
      "kyunki kyonki kyuki kyoki",
      "bahut bahot bohot bhot bht",
      "woh wo vo wah vah veh",
      "yeh ye yah",
      "hum ham",
      "hoon hun hu",
      "accha achha acha",
      "bachcha baccha bacha",
      "zyada jyada zyaada",
      "zindagi jindagi",
      "phir fir",
      "pehle pahle pahale phle",
      "kehte kahte kahate",
      "behen bahan behan bhen",
      "gaye gae",
      "gayi gai",
      "huye hue",
      "liye lie",
      "kiya kia",
      "huwa hua",
      "matlab mtlb",
      "karna krna karana",
      "doston dosto",
      "yahan yaha yahaan",
      "hamein hame",
      "gaon gaanv ganv",
      "ladka larka",
      "padhna parhna",
      "waqt vaqt wakt",
      "aap ap",
      "do doh",
    ])
      expect(words.split(" ").map(latinHindiSound), words).toEqual(
        words.split(" ").map(() => latinHindiSound(words.split(" ")[0])),
      );
  });
  it("is another one if it only looks like that", () => {
    for (const [one, other] of [
      ["ka", "ki"],
      ["ki", "ke"],
      ["ka", "ko"],
      ["ye", "ya"],
      ["ne", "na"],
      ["se", "sa"],
      ["tha", "thi"],
      ["gaya", "gayi"],
      ["gayi", "gaye"],
      ["kya", "kiya"],
      ["kaha", "kahi"],
      ["din", "di"],
      ["dost", "doston"],
      ["log", "logon"],
      ["mera", "meri"],
      ["ek", "ekta"],
      ["karna", "kaaran"],
      ["ab", "aap"],
      ["jab", "jawab"],
      ["ki", "kavi"],
      ["hai", "hawai"],
      ["liye", "live"],
      ["kal", "kalam"],
      ["baad", "baar"],
      ["paanch", "pachaas"],
    ])
      expect(isOne(one, other), `${one} ${other}`).toBe(false);
  });
  it("says nothing about other letters, and about numbers", () => {
    expect(latinHindiSound("मैं")).toBe("मैं");
    expect(latinHindiSound("50")).toBe("50");
    expect(isOne("50", "15")).toBe(false);
    expect(latinHindiSound("")).toBe("");
  });
});

describe("a script in Hindi with Latin letters", () => {
  /** What was heard, in the words of the script where they are the same. */
  function follow(heard: string, script: string) {
    const words = wordsOf(inLatinLetters(heard));
    const texts: (string | undefined)[] = [...words];
    const others: string[] = [];
    for (const reading of readAlong(words, script)) {
      const { from, to, opening, written, closing, same, said } = reading;
      if (!same) {
        others.push(`${said} → ${written}`);
        continue;
      }
      texts.fill(undefined, from, to);
      texts[from] = opening + written + closing;
    }
    return { text: texts.filter(Boolean).join(" "), others };
  }
  const HEARD =
    "नमस्ते दोस्तों आज मैं आपको बताऊंगा कि पैसे कैसे बचाए जाते हैं। ये बहुत आसान है और सबसे अच्छी बात ये है कि कोई भी कर सकता है। क्योंकि इसमें किसी को गाँव या शहर जाने की जरूरत नहीं है।";
  it("keeps the spelling of whoever wrote it", () => {
    for (const script of [
      "Namaste dosto! Aaj main aapko bataunga ki paise kaise bachaye jaate hain. Yeh bahot aasaan hai, aur sabse achchi baat yeh hai ki koi bhi kar sakta hai. Kyonki isme kisi ko gaon ya shahar jaane ki zaroorat nahin hai.",
      "Namaste dosto! Aj m apko btaunga ki paise kese bachaye jate h. Ye bht asan h, aur sbse achi bat ye h ki koi bhi kr skta h. Kyuki isme kisi ko ganv ya shehar jane ki jarurat nhi h.",
      "Namastey doston! Aaj mai aap ko bataaoonga ke paisay kaisay bachaaye jaatay hain. Ye bohot aasan hai, aur sab se achi baat ye hai ke koi bhi kar sakta hai. Kyun ke is mein kisi ko gaaon ya sheher jaane ki zarurat nahi hai.",
    ])
      expect(follow(HEARD, script)).toEqual({ text: script, others: [] });
  });
  it("does not say what nobody said", () => {
    const { text, others } = follow(
      "नमस्ते दोस्तों आज मैं आपको दिखाऊंगा कि पैसे कैसे बचाए जाते हैं।",
      "Namaste dosto! Aaj main aapko bataunga ki paise kaise bachaye jate hain.",
    );
    expect(text).toBe(
      "Namaste dosto! Aaj main aapko dikhaunga ki paise kaise bachaye jate hain.",
    );
    expect(others).toEqual(["dikhaunga → bataunga"]);
  });
  it("is only compared like that where Hindi is spoken", () => {
    const corrected = (heard: string, script: string) =>
      readAlong(wordsOf(heard), script)
        .filter((reading) => reading.same && isCorrection(reading))
        .map(({ said, written }) => `${said} → ${written}`);
    // "me" and "main" are one word in Hindi, and two of them in English.
    expect(
      corrected(
        "this is the main reason that they are here with us",
        "This is the me reason that they are here with us.",
      ),
    ).toEqual([]);
    expect(
      corrected(
        "yeh kya hai aur main ghar par nahi tha",
        "Ye kya hai aur me ghar par nahi tha.",
      ),
    ).toEqual(["Yeh → Ye", "main → me"]);
  });
});
