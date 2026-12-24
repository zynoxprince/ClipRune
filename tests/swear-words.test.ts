import { describe, expect, it } from "vitest";
import { inLatinLetters } from "@/lib/hinglish";
import { languagesOf } from "@/lib/spoken-language";
import { placesIn, starred, type Rules } from "@/lib/swear-words";

const rules = (changes: Partial<Rules> = {}): Rules => ({
  swearing: "all",
  own: [],
  languages: ["en"],
  ...changes,
});
const found = (text: string, changes?: Partial<Rules>) =>
  placesIn(text, rules(changes)).map(({ from, to }) => text.slice(from, to));
/** The way it is used: with the languages of the text itself. */
const heard = (text: string, swearing: Rules["swearing"] = "all") =>
  found(text, { swearing, languages: languagesOf(text.split(/\s+/)) });
const hidden = (text: string, changes?: Partial<Rules>) =>
  starred(text, placesIn(text, rules(changes)));

describe("swear words", () => {
  it("are found whatever is around them", () => {
    expect(found("Fuck! What the FUCKING hell, you motherfucker?")).toEqual([
      "Fuck",
      "FUCKING",
      "hell",
      "motherfucker",
    ]);
    expect(found("“Shit,” she said. That’s bullshit… Bull-shit!")).toEqual([
      "Shit",
      "bullshit",
      "Bull-shit",
    ]);
    expect(found("unfuckingbelievable")).toEqual(["unfuckingbelievable"]);
    expect(found("Nothing of that kind is here.")).toEqual([]);
    expect(found("")).toEqual([]);
  });

  it("are no part of other words", () => {
    const harmless = `Scunthorpe cocktail peacock cockpit Hancock shiitake
      shitake class assassin assess bass Arsenal parse titles Titanic scrap
      scrape pistachio epistle therapist Dickens dickey hello shell Hellas
      Essex canal analysis swank twatter pussyfoot niggle snigger niggardly
      bastion pricked prickly cunning Kuntz damp dame condemn hellenic
      bitcoin Schitt whorl whoreson-free cumin document Uranus Penistone
      Muckefuck retarding faggio`;
    expect(found(harmless.replace("whoreson-free", ""))).toEqual([]);
  });

  it("are strong ones, or all of them", () => {
    const text = "Damn, this shit is crap as hell";
    expect(found(text, { swearing: "strong" })).toEqual(["shit"]);
    expect(found(text)).toEqual(["Damn", "shit", "crap", "hell"]);
    expect(found(text, { swearing: undefined })).toEqual([]);
  });

  it("are known in the languages that ClipRune can listen to", () => {
    const strong = {
      en: "you are such a bitch and that is it",
      es: "no me jodas, que mierda es esta con el perro",
      fr: "putain mais c'est quoi ce truc",
      de: "das ist doch Scheiße und du Arschloch weißt es",
      pt: "caralho, isso é muito bom com você",
      it: "che cazzo dici, non è questo il punto",
      nl: "godverdomme, wat een kut dag is het van ons",
      hi: "यह क्या है चूतिया",
      hinglish: "kya hai yeh bhai, tum chutiya ho",
      ru: "что за хуйня, блядь",
      ar: "يا ابن الشرموطة شرموطة",
      ko: "씨발 뭐야",
      ja: "このクソゲーやめろ",
      zh: "你他妈的在干什么",
      pl: "co to kurwa jest i nie wiem",
    };
    for (const [language, text] of Object.entries(strong))
      expect(heard(text, "strong"), language).not.toEqual([]);
    expect(heard(strong.de)).toEqual(["Scheiße", "Arschloch"]);
    expect(heard(strong.es)).toEqual(["jodas", "mierda"]);
    expect(heard(strong.ru)).toEqual(["хуйня", "блядь"]);
    // There are no spaces to go by, so only the word itself is found.
    expect(heard(strong.ja)).toEqual(["クソ"]);
    expect(heard(strong.zh)).toEqual(["他妈的"]);
  });

  it("are not taken from another language", () => {
    expect(heard("Hier ist es hell, und der Schnee ist dick.")).toEqual([]);
    expect(heard("What the hell is that about?")).toEqual(["hell"]);
    expect(heard("Il est en retard, et elle aussi, avec une douche.")).toEqual(
      [],
    );
    expect(heard("That is so retard, you know", "strong")).toEqual(["retard"]);
    expect(
      heard("Wij huren het huis van de buren en dat is niet duur"),
    ).toEqual([]);
    expect(heard("Er ist mit den Huren auf und ab")).toEqual(["Huren"]);
    expect(heard("El gato come con el perro y una vaca")).toEqual([]);
    expect(heard("Quel con, il est dans la rue avec elle")).toEqual(["con"]);
    expect(heard("Der Wank ist ein Berg, und das ist gut")).toEqual([]);
    expect(heard("Ela fica em casa e não vai com você")).toEqual([]);
    // English ones are used everywhere.
    expect(heard("Das ist doch Bullshit und nicht wahr")).toEqual(["Bullshit"]);
  });

  it("can be somebody's name", () => {
    expect(
      found("Dick Cheney met Randi in Lund", { languages: ["en", "hi"] }),
    ).toEqual([]);
    expect(found("Don't be a dick. DICK!")).toEqual(["dick", "DICK"]);
    // In Hindi, a capital letter says nothing where a sentence begins.
    const hindi = { languages: ["hi" as const] };
    expect(found("Lund. “Randi” kya, Lund", hindi)).toEqual(["Lund", "Randi"]);
    expect(found("Kya randi hai Randi Berg", hindi)).toEqual(["randi"]);
    expect(found("Dick hai", { languages: ["en", "hi"] })).toEqual([]);
  });

  it("are the same ones in Hindi and in Latin letters", () => {
    const words = {
      strong: `चूत चूतिया चुतिया चुतिये चूतियापा चूतियों चूतड़ मादरचोद मादरचोदों बहनचोद
        भेनचोद भैनचोद भैंचोद भैंचो भोसड़ा भोसड़ी भोसडी भोसड़ीके गांडू गाँडू गांड गाँड गांड़ गाण्ड
        गांडुओं लंड लण्ड लौड़ा लौड़े लौडे लवड़े लोडे रंडी रण्डी रंडियां रंडीबाज चोदना चोदने
        चोदू चोद चोदा चोदी चोदो चुदाई झांट झाँट झांटू भड़वा भड़वे भड़वों`,
      all: `हरामी हरामियों हरामजादा हरामज़ादे हरामजादी हरामखोर कमीना कमीने कमीनी कमीनो
        कमीनों कुतिया`,
    };
    // Every one of these reads like another one of them, or nearly.
    const others = `चुड़ैल चुटिया चोटी चोटियों चोटियां कुटिया चूजे छोड़ छोड़ो छोड़ना छोड़ने लंदन लौटा
      लौटे लोड लोडेड गंदा गंदी गाड़ी गाड़ियों रानी रंग रंगीन भड़क बहनों भैंस भाई हराना हराम
      कमी कमीज कामिनी झंडा चूना चूड़ी चुनाव बोसा मदर बहन अंडा ठंडा ठंड`;
    const hindi = { languages: ["hi" as const] };
    for (const swearing of ["strong", "all"] as const)
      for (const word of words[swearing].split(/\s+/)) {
        const latin = inLatinLetters(word);
        expect(found(word, { ...hindi, swearing }), word).toEqual([word]);
        expect(found(latin, { ...hindi, swearing }), latin).toEqual([latin]);
        // A letter and the dot below it can also be a single sign.
        const composed = word
          .replaceAll("ड\u093c", "\u095c")
          .replaceAll("ज\u093c", "\u095b");
        expect(found(composed, { ...hindi, swearing })).toEqual([composed]);
      }
    for (const word of others.split(/\s+/))
      for (const text of [word, inLatinLetters(word)])
        expect(found(text, hindi), text).toEqual([]);
  });

  it("are found where a transcript puts spaces that nobody writes", () => {
    const chinese = { languages: ["zh" as const] };
    expect(found("我 说 他 妈 的 好", chinese)).toEqual(["他 妈 的"]);
    expect(hidden("我 说 他 妈 的 好", chinese)).toBe("我 说 他 * * 好");
    expect(found("今日 は ク ソ 暑い", { languages: ["ja"] })).toEqual([
      "ク ソ",
    ]);
    // Between other words, a space is never without a meaning.
    expect(found("sh it", { languages: ["zh"] })).toEqual([]);
  });

  it("may have been left out before", () => {
    const text = "What the f***, this [ __ ] is f*cking s**t **** [bleep]";
    expect(found(text, { swearing: "strong" })).toEqual([
      "f***",
      "[ __ ]",
      "f*cking",
      "s**t",
      "****",
      "[bleep]",
    ]);
    expect(hidden(text)).toBe(text);
    expect(found("5*** hotels, M*A*S*H, *really*, **bold**, note*")).toEqual(
      [],
    );
  });
});

describe("words of somebody's own", () => {
  const own = (...own: string[]) => ({ swearing: undefined, own });

  it("are found as a whole, also with several words", () => {
    expect(found("John Smith and Johnny", own("john"))).toEqual(["John"]);
    expect(found("I met John\nSmith, John-Smith.", own("John Smith"))).toEqual([
      "John\nSmith",
      "John-Smith",
    ]);
    expect(found("Acme, Acmes and ACME's", own("acme"))).toEqual([
      "Acme",
      "ACME",
    ]);
    expect(found("Acme, Acmes and Acmeland", own("acme*"))).toEqual([
      "Acme",
      "Acmes",
      "Acmeland",
    ]);
    expect(found("call 555 1234 now", own("555-1234"))).toEqual(["555 1234"]);
    expect(found("José met O’Brien", own("jose", "O'Brien"))).toEqual([
      "José",
      "O’Brien",
    ]);
  });

  it("can hold any sign, or nothing at all", () => {
    expect(
      found("C++ (a+b) [x]", own("c++", "(a+b)", "x|y", "", " * ")),
    ).toEqual(["C++", "(a+b)"]);
    expect(found("abc", own(".", "*", "_", "\\"))).toEqual([]);
  });

  it("are found where no spaces are between words", () => {
    expect(found("昨日田中さんが来た", own("田中"))).toEqual(["田中"]);
  });
});

describe("stars", () => {
  it("leave the first letter of a swear word", () => {
    expect(hidden("Fuck! What the fucking hell?")).toBe(
      "F***! What the f****** h***?",
    );
    expect(hidden("Bull-shit, it's fuck's sake")).toBe(
      "B***-****, it's f***'s sake",
    );
  });
  it("leave nothing of a name", () => {
    expect(hidden("Ask John Smith’s dog", { own: ["John Smith"] })).toBe(
      "Ask **** *****’s dog",
    );
    // What is both stays as unknown as a name.
    expect(hidden("Shitty Records", { own: ["shitty records"] })).toBe(
      "****** *******",
    );
  });
  it("cover everything of two that overlap, and leave nothing of a name", () => {
    const text = "that shit storm again";
    expect(hidden(text)).toBe("that s*** storm again");
    expect(hidden(text, { own: ["shit storm"] })).toBe("that **** ***** again");
    expect(hidden(text, { own: ["that shit"] })).toBe("**** **** storm again");
    const name = "that mother fucker Jones";
    expect(found(name)).toEqual(["mother fucker"]);
    expect(hidden(name, { own: ["fucker Jones"] })).toBe(
      "that ****** ****** *****",
    );
  });

  it("are found after letters that are longer when they are small", () => {
    expect(found("İİİ 😀 fuck")).toEqual(["fuck"]);
  });
  it("count letters the way people do", () => {
    expect(hidden("씨발")).toBe("씨*");
    expect(hidden("चूतिया है", { languages: ["hi"] })).toBe("चू** है");
    expect(hidden("このクソゲー")).toBe("このク*ゲー");
  });
});
