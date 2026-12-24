import { describe, expect, it } from "vitest";
import { spellings } from "@/lib/hindi-spellings";
import { inLatinLetters } from "@/lib/hinglish";

const pairs = (lines: string) =>
  lines
    .trim()
    .split("\n")
    .map((line) => line.split("=").map((text) => text.trim()));

describe("Hindi with Latin letters", () => {
  it.each(
    pairs(`
      नमस्ते दोस्तों, आज की वीडियो में हम बात करेंगे। = namaste doston, aaj ki video mein hum baat karenge.
      क्या आपको पता है कि अंतरिक्ष में धातु के दो टुकड़े चिपक जाते हैं? = kya aapko pata hai ki antariksh mein dhatu ke do tukde chipak jate hain?
      अगर आपको ये वीडियो अच्छी लगी हो तो लाइक करो, शेयर करो और चैनल को सब्सक्राइब करना मत भूलना। = agar aapko ye video acchi lagi ho toh like karo, share karo aur channel ko subscribe karna mat bhulna.
      मैंने अपनी ज़िंदगी में इतनी बड़ी गलती कभी नहीं की। = maine apni zindagi mein itni badi galti kabhi nahi ki.
      उसने कहा कि मैं कल सुबह दिल्ली जाऊंगा। = usne kaha ki main kal subah Delhi jaunga.
      उसकी आँखों में आँसू थे। = uski aankhon mein aansu the.
      इंस्टाग्राम के फॉलोअर्स और यूट्यूब के व्यूज दोनों बढ़ गए। = Instagram ke followers aur YouTube ke views dono badh gaye.
      एआई की मदद से आप पाँच मिनट में वेबसाइट बना सकते हो। = AI ki madad se aap paanch minute mein website bana sakte ho.
    `),
  )("writes “%s” the way people do", (hindi, latin) => {
    expect(inLatinLetters(hindi)).toBe(latin);
  });

  it.each(
    pairs(`
      समझना = samajhna
      समझ = samajh
      कमल = kamal
      सड़क = sadak
      सड़कों = sadkon
      लड़का = ladka
      लड़कियों = ladkiyon
      अनुमति = anumati
      विधानसभा = vidhansabha
      उपकरणों = upkaranon
      पत्र = patra
      मित्र = mitra
      राज्य = rajya
      श्री = shri
      ज्ञान = gyaan
      विज्ञान = vigyan
      अनिल = anil
      परिवार = parivar
      इसलिए = isliye
      दिए = diye
      जाए = jaye
      जाओ = jao
      संबंध = sambandh
      मंत्र = mantra
      दुःख = dukh
    `),
  )("knows by its rules what nobody says in “%s”", (hindi, latin) => {
    expect(inLatinLetters(hindi)).toBe(latin);
  });

  it.each(
    pairs(`
      यूपीआई = UPI
      जीएसटी = GST
      आईएएस = IAS
      एचडीएफसी = HDFC
      बीबीसी = BBC
      ओटीपी = OTP
      बीवी = biwi
      ओए = oye
      सीटी = seeti
      पी = pi
    `),
  )("tells whether “%s” is an abbreviation", (hindi, latin) => {
    expect(inLatinLetters(hindi)).toBe(latin);
  });

  it("writes English words in English, with their endings", () => {
    const said = {
      "वीडियोज़ वीडियोस वीडियोज": "videos videos videos",
      "सब्सक्राइबर्स सब्सक्राइबरों": "subscribers subscriberon",
      "कंपनीज़ कंपनियों": "companies companiyon",
      "फ़ोन फोन": "phone phone",
      न्यूयॉर्क: "New York",
    };
    for (const [hindi, latin] of Object.entries(said))
      expect(inLatinLetters(hindi)).toBe(latin);
  });

  it("does not care how the letters are encoded", () => {
    for (const word of ["ज़रूरत", "लड़का", "फ़िल्म", "पढ़ाई", "ग़लत"])
      expect(inLatinLetters(word.normalize("NFD"))).toBe(
        inLatinLetters(
          // As one sign each, which Unicode does not recommend.
          word
            .replaceAll("ज़".normalize("NFD"), "\u095b")
            .replaceAll("ड़".normalize("NFD"), "\u095c")
            .replaceAll("ढ़".normalize("NFD"), "\u095d")
            .replaceAll("फ़".normalize("NFD"), "\u095e")
            .replaceAll("ग़".normalize("NFD"), "\u095a"),
        ),
      );
    expect(inLatinLetters("क्\u200dया")).toBe("kya");
    expect(inLatinLetters("क्या\u200c")).toBe("kya");
  });

  it("changes signs and digits, but nothing that is not Hindi", () => {
    expect(inLatinLetters("५० रुपये। ४.५ अरब॥")).toBe("50 rupaye. 4.5 arab.");
    expect(inLatinLetters("है ।")).toBe("hai.");
    expect(inLatinLetters("“सच”, (हाँ)!")).toBe("“sach”, (haan)!");
    expect(inLatinLetters("डॉ॰ शर्मा")).toBe("Dr. Sharma");
    const others = "This stays, wie es ist: déjà vu, 日本語, আমি বাংলা, 5 %…";
    expect(inLatinLetters(others)).toBe(others);
    // Not even what could be written with other signs.
    expect(inLatinLetters("cafe\u0301")).toBe("cafe\u0301");
    expect(inLatinLetters("ये experiment dangerous है")).toBe(
      "ye experiment dangerous hai",
    );
  });

  it("leaves no Hindi letter behind, whatever somebody writes", () => {
    const letters = Array.from({ length: 0x80 }, (_, at) =>
      String.fromCharCode(0x900 + at),
    );
    let seed = 7;
    const next = (below: number) =>
      (seed = (seed * 48271) % 2147483647) % below;
    for (let round = 0; round < 3000; round++) {
      const word = Array.from(
        { length: 1 + next(9) },
        () => letters[next(letters.length)],
      ).join("");
      // Some old letters and signs have no Latin ones, and are left out.
      expect(inLatinLetters(word)).toMatch(/^[ -~]*$/);
    }
  });
});

describe("the lists of words", () => {
  const all = [...spellings.hindi, ...spellings.foreign];
  it("have every word once", () => {
    const words = all.map(([word]) => word);
    expect(words.filter((word, at) => words.indexOf(word) !== at)).toEqual([]);
  });
  it("only have words in Hindi letters, with a spelling in Latin ones", () => {
    const odd = all.filter(
      ([word, spelling]) =>
        !/^[\u0900-\u0963\u0970-\u097f]+$/.test(word) ||
        !/^[A-Za-z0-9][A-Za-z0-9 .&'-]*$/.test(spelling),
    );
    expect(odd).toEqual([]);
  });
  it("say how their own words are spelled", () => {
    const other = all.filter(
      ([word, spelling]) => inLatinLetters(word) !== spelling,
    );
    expect(other).toEqual([]);
  });
});
