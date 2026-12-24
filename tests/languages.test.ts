import { describe, expect, it } from "vitest";
import {
  languageCode,
  languageLabel,
  languageOf,
  LANGUAGES,
} from "../src/lib/languages";

const said = (...texts: string[]) => texts.map((text) => ({ text }));

describe("languages", () => {
  it("is in the order of the alphabet, with a code for each of them", () => {
    expect([...LANGUAGES].sort()).toEqual(LANGUAGES);
    const codes = LANGUAGES.map(languageCode);
    expect(new Set(codes).size).toBe(LANGUAGES.length);
    // These are what browsers understand.
    expect(Intl.getCanonicalLocales(codes)).toEqual(codes);
    expect(languageCode("Chinese (Traditional)")).toBe("zh-Hant");
  });

  it("has every language that older projects may have been translated to", () => {
    expect(LANGUAGES).toEqual(
      expect.arrayContaining([
        ...["English", "Spanish", "French", "German", "Hindi", "Hinglish"],
        ...["Portuguese", "Italian", "Japanese", "Chinese", "Arabic"],
        ...["Russian", "Korean", "Dutch"],
      ]),
    );
  });

  it("says what Hinglish is", () => {
    expect(languageLabel("Hinglish")).toBe("Hinglish (Hindi in Latin letters)");
    expect(languageLabel("Spanish")).toBe("Spanish");
  });

  it.each([
    ["Hindi", "मेरी सबसे बड़ी गलती"],
    ["Marathi", "मला हे खूप आवडले आहे"],
    ["Japanese", "これは大きな間違いです"],
    ["Chinese", "我最大的错误"],
    ["Korean", "내 가장 큰 실수"],
    ["Arabic", "هذا أكبر خطأ"],
    ["Persian", "این بزرگترین اشتباه من چیست"],
    ["Urdu", "یہ میری سب سے بڑی غلطی ہے"],
    ["Hebrew", "הטעות הכי גדולה שלי"],
    ["Russian", "Моя самая большая ошибка"],
    ["Ukrainian", "Моя найбільша помилка"],
    ["Greek", "Το μεγαλύτερο λάθος μου"],
    ["Thai", "ความผิดพลาดครั้งใหญ่"],
    ["Bengali", "আমার সবচেয়ে বড় ভুল"],
    ["Tamil", "என் மிகப்பெரிய தவறு"],
    ["Telugu", "నా అతిపెద్ద తప్పు"],
    ["Kannada", "ನನ್ನ ದೊಡ್ಡ ತಪ್ಪು"],
    ["Malayalam", "എന്റെ ഏറ്റവും വലിയ തെറ്റ്"],
    ["Gujarati", "મારી સૌથી મોટી ભૂલ"],
    ["Punjabi", "ਮੇਰੀ ਸਭ ਤੋਂ ਵੱਡੀ ਗਲਤੀ"],
  ])("tells %s by its letters", (language, text) => {
    expect(languageOf(said(text))).toBe(language);
    // Names and terms often have Latin letters.
    expect(languageOf(said(text, "ClipRune, OK"))).toBe(language);
  });

  it("listens to more than the beginning, however long it takes", () => {
    const long = Array.from({ length: 900 }, () => "मेरी सबसे बड़ी गलती");
    expect(languageOf(said("2024", "[Music]", ...long))).toBe("Hindi");
    expect(languageOf(said("2024", "मेरी सबसे बड़ी गलती"))).toBe("Hindi");
  });

  it("tells languages with Latin letters by their words", () => {
    const many = (text: string) => said(...Array<string>(12).fill(text));
    expect(
      languageOf(many("The biggest mistake was that we did not have a plan")),
    ).toBe("English");
    expect(
      languageOf(many("El mayor error fue que no teníamos un plan para eso")),
    ).toBe("Spanish");
    expect(
      languageOf(many("Meri sabse badi galti yeh thi ki koi plan nahi tha")),
    ).toBe("Hinglish");
  });

  it("says nothing where nobody can tell", () => {
    expect(languageOf([])).toBeUndefined();
    expect(languageOf(said("123", "…"))).toBeUndefined();
    expect(languageOf(said("Hello"))).toBeUndefined();
  });

  it("does not take a single word for a language", () => {
    expect(languageOf(said("This is what we have done, да"))).toBe("English");
  });

  it("does not read all of a long transcript", () => {
    let reads = 0;
    const cues = Array.from({ length: 20_000 }, () => ({
      get text() {
        reads++;
        return "Моя самая большая ошибка";
      },
    }));
    expect(languageOf(cues)).toBe("Russian");
    expect(reads).toBeLessThan(1_000);
  });
});
