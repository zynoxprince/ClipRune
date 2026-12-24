import { graphemes } from "./caption-layout";
import { DOT, folded, listed, type Language } from "./spoken-language";
import { hasUnspacedWords, WITHOUT_SPACES } from "./word-likeness";

/**
 * Finds swear words in what is said or written, in the languages ClipRune can
 * listen to. This is a filter and no dictionary: it knows what is common, and
 * people add what else they want to hide.
 *
 * In these lists a star stands for any letters, an underscore for what is
 * between two words, and letters without an accent for those with one. The rest
 * is a regular expression. Words count as a whole, so "Scunthorpe" is safe.
 */
type Words = {
  /** What most places do not want to hear. */
  strong: string;
  /** Not nice either, but heard on television. */
  mild?: string;
  /**
   * The same for words that are harmless elsewhere: "hell" is German for
   * bright, "retard" is French for late, and "huren" is Dutch for renting.
   */
  only?: { strong?: string; mild?: string };
};
const WORDS = {
  en: {
    strong: `(?!mucke)*fuck* mother_?f\\w* shit shits shitt(?:y|ier|iest|ing|ed|er|ers|in)
      shit(?:head|hole|show|storm|load|bag|face|post|less|faced)*
      bull_?shit* (?:horse|dog|bat|ape|dip|chicken|holy)shit* sonofabitch
      bitch bitche[sd] bitchy bitchin bitching bitchiness asshole* arsehole*
      ass_holes? asshat* cunts? cunty cock_?suck* dick_?heads? whor(?:e|es|ing)
      slutty twats? wanker* wanking pussy pussies
      ni[g]{2}(?:a|as|az|er|ers) fag{2}ots? retarded`,
    mild: `damn damned damnit dammit damned?est goddam* godamn* gotdamn*
      bullcrap crap craps crappy crapp(?:ier|iest|ed|ing) dumbass* badass*
      jackass* smartass* kickass piss pissed pisses pissing pissy pissin
      bastards? bollocks bugger bugger(?:s|ed|ing|y) douchebag* titties`,
    only: {
      strong: "slut sluts retards?",
      mild: `hell ass asses arses? dicks? cocks? pricks? tits douches? skanks?
        wank wanks`,
    },
  },
  es: {
    strong: `mierda* joder* jodid[oa]s? jodete jodiendo coño* put[oa]s? putadas?
      puton(?:a|as|es)? putisim* hijoput* hijueput* jueput* gilipoll* cabron*
      pendej* ching(?:a|as|an|ar|ue|uen|o|on|ones|aste|ad[oa]s?|adera|aderas)
      cojon(?:es|azo|ud[oa]s?) maricon(?:es|a|azo|adas?)? malparid* pelotud*`,
    mild: `carajo* huevon(?:es|a|as)? boludo* culer[oa]s? culiar* culead* cagad*
      cagar(?:la|se|me|te|on)? bastard[oa]s?`,
    only: {
      strong: `jod[ea]n? jod[ea]s vergas? pollas? folla(?:r|rse|rte|ndo|do|da|s)?`,
      mild: "culos? pinches? hostias? cag[oa] cagas marica",
    },
  },
  fr: {
    strong: `putain* putes? merdes? merd(?:ique|iques|eux|euse|ier|ouille)
      emmerd(?!ale)* demmerd* connard* connass* conneries? encul[eé]*
      salop(?:es?|ards?|eries?) niqu(?:er|ez|es) branl(?:er|eurs?|euse|ette)
      couill(?:es?|ons?) trou_du_cul trouduc* batarde?s?`,
    mild: "chiante?s? chier foutue?s? salauds? gueule",
    only: {
      strong: "bites? nique chatte foutre",
      mild: "cons? connes? culs? fous fout bordel",
    },
  },
  de: {
    strong: `*schei(?:ß|ss)* beschissen* geschissen ficke[nr]? fickt fickst fickte
      gefickt* verfickt* abgefickt* durchgefickt* fotze* arschl[oö]ch*
      wichs(?:er|ern|ers|en|t|te|erei)? hurens[oö]hn* nutten? schlampen?
      missgeburt* möse mösen spast spastis? schwuchtel* drecks[aä]u*`,
    mild: `arsch ärsche arsch(?:geige|kriecher|kalt|backe|karte|lecken)*
      verarsch* kacke kacken kackt verkackt* pisse pissen pisst verpiss*
      angepisst verdammt* titten drecksack* dreckskerl* bescheuert*`,
    only: { strong: "fick huren?", mild: "kack" },
  },
  pt: {
    strong: `caralh* fodeu fodam fodem fodendo fodid[oa]s? fodase fudeu fuder
      fudid[oa]s? puta_que_pariu buceta* cuza[o] cuzões viados? arrombad[oa]s?
      pqp`,
    mild: `caceter? cacetes bostas? babacas? babacao babaquice* desgracad[oa]s?`,
    only: {
      strong: "foder? foda porras? cus? fdp vsf",
      mild: "otari[oa]s?",
    },
  },
  it: {
    strong: `cazz(?:o|i|at[ae]|on[ei]|ut[oi]) *incazz* *vaffancul* affancul*
      fancul* stronz(?!io)* puttan(?!esc)* *coglion* minchi(?:[ae]|at[ae]|on[ei])
      froci[oi]? merda merde merdos[oaie] porco_?dio dio_?(?:cane|porco)
      porca_(?:madonna|troia|puttana) sborr*`,
    mild: "cagat[ae] cagare zoccol[ae] bastard[ei] porca_miseria",
    only: { strong: "troi[ae] fica", mild: "cul[oi] figa" },
  },
  nl: {
    strong: `kut(?:wijf|wijven|zooi|weer|ding|dingen|leven|land|dag|spel)
      klootzak* kloteweer klotezooi hoeren(?:zoon|zonen|loper*) neuk(?:t|te|ers?)?
      neuken geneukt* godverdom* gvd (?:kanker|tering|tyfus)lijer*`,
    mild: "verdomme* verdomd* schijt*",
    only: {
      strong: "kut kutten klote kloten hoer hoeren",
      mild: "lul lullen reet kont tering tyfus",
    },
  },
  hi: {
    strong: `चूत* चुत चुतिय* मादरचो* बहनचो* बहन_चो* भेनचो* भैनचो* भैंचो* भोसड*
      गा(?:[ंँ]|[णन]्)ड गा(?:[ंँ]|[णन]्)ड[ूु]* ल(?:[ंँ]|[णन]्)ड लौड[ाे]* लवड[ाे] लोडे
      र(?:[ंँ]|[णन]्)डी* र(?:[ंँ]|[णन]्)डिय* चोद(?:न[ाेी]|[ाीूेो])? चुदाई* चुदाइय*
      झा[ंँ]ट* भडव*
      ch(?:u+|oo+)ti(?:ya|ye|yo|yapa|yape|yapanti|yon)s? ma+da?r_?chod*
      bh?[ea]h?[aei]?n_?chod* bh[ea]h?[aei]?ncho bhosad* bhosd* gaa+nd(?:u|uon)? bsdk
      chudai(?:yan|yon)? jhaa?nt* bhad[vw][aeo]*`,
    mild: `हरामी* हरामिय* हरामज* हरामखोर* कमीन(?:ा|े|ी|ो|ों) कुतिया
      haramiy* haram(?:zad|jad|khor)*`,
    only: {
      strong: `gandu? ganduon chod(?:n[aei]|[aeiou])? choot chut chutad* lund
        lauda laude la[vw]d[ae] lode randi randiy* randiba*`,
      mild: "harami kamin[ae]y? kame+n(?:a|e|i|o|on) kutiya",
    },
  },
  ru: {
    strong: `ху(?:й|я|ю|и|е|ем|ям|ями) хуй(?:н|л)* ху[её](?:в|с|т|п|л)* хуя(?:р|ч|к)*
      (?:на|по|ни|до|за|с)ху(?:й|я|ю|яли) [оа]ху(?:е|и)* *пизд* бля бляд* блят*
      [её]б(?!ург)[аулниеотысё]* (?:за|на|вы|у|про|отъ?|разъ|въ|по|объ)[её]б*
      (?:подъ|съ|до|пере|недо|при|остое|долбо)[её]б* сук[аиуе] сукой суч[кий]
      сучк[аиуе] сучкой сучар* мудак* мудил* мудозвон* г[ао]ндон* залуп*
      пид[оа]р* шлюх*`,
    mild: `дерьм* г[оа]вн* говён* жоп[аыуе]? жопой срать насрать засран* обосра*
      посрать ссать хрен хрень хрени хренью хреново хренов(?:ый|ая|ое|ые|ую|ой)
      хер хера хером херн[яюией]* херов*`,
  },
  ar: {
    strong: `شرموط* قحبه قحاب كس كسم كسمك كس_?ام* متناك* منيوك* زبي عرص معرص احا`,
    mild: "طيز* خرا خراء اللعنه",
  },
  ko: {
    strong: `씨발* 씨팔* 시발 시발(?:놈|년)* 씹(?:새|할|년|놈)* 개새* 병신* 지랄* 좆*
      존나* 썅* 쌍(?:놈|년)* 미친(?:놈|년)*`,
    mild: "새끼(?:야|들|들아|가|는|를|도)? 젠장*",
  },
  ja: {
    strong: `(?<![ァ-ヿ])クソ くそ(?:った?れ|野郎|やろう) ファック(?!ス)
      マンコ(?!・) (?<![パガカ])チンコ(?![チロ]) 死ね(?![るばなずたてま]) ヤリマン キチガイ`,
    mild: "畜生(?!道) ちくしょう",
  },
  zh: {
    strong: `[操肏干](?:你|他|她)(?:妈|媽|娘|大爷) 我操(?![作场場控心纵縱练練劳勞办辦持]) 卧槽
      (?<!妈|媽)[他你妳][妈媽]的(?!妈|媽) 傻[逼屄比] 煞笔 鸡巴 雞巴 婊子 贱[人货]
      賤[人貨] 狗日的 狗娘养 王八蛋 操蛋`,
    mild: "混蛋 滚蛋 (?<![吉阿贝却])尼玛(?!县) 牛逼 装逼",
  },
  pl: {
    strong: `(?:s|w|po|za)?kurw(?!ü)* skurwysyn* chuj(?:a|u|em|e|ow[yaeio]*|nia)?
      (?:za|po|wy|pod|roz|prze|od|do|u|z|na|w)?jeb(?:a[ćcnłl]|an|i|n)*
      *pierdol* *pierdal* pizd[aąęyoz]* dziwk[aąęio]*`,
    mild: "gown[oaiy]* cholern*",
    only: { strong: "cip[aęy] huj", mild: "dup[aęy]" },
  },
} as const satisfies Record<Language, Words>;

/** Japanese and Chinese do not say where a word begins or ends. */
const UNSPACED: readonly Language[] = ["ja", "zh"];
const LETTER = "[\\p{L}\\p{M}\\p{N}]";
/** Words that are also names, which begin with a capital letter. */
const NAMES = new Set(["dick", "randi", "lund", "lauda"]);
/** Where Hindi is spoken they are hardly ever names, unless they look so. */
const RARE_NAMES = new Set(["randi", "lund", "lauda"]);
/** What is before the first word of a sentence. */
const BEFORE_SENTENCE = /(?:^|[.!?…।]["'”’»)\]]*\s)[^\p{L}\p{N}]*$/u;

/** Turns words of a list into a pattern for a text that is `folded`. */
function patternOf(words: readonly string[], isUnspaced = false) {
  const source = words
    .map(folded)
    .join("|")
    .replaceAll(DOT, "")
    .replace(/[कखगजडढफय]/g, `$&${DOT}?`)
    .replaceAll("*", "[\\p{L}\\p{M}]*")
    .replaceAll("_", "(?:[^\\p{L}\\p{N}]{1,3})");
  const [before, after] = isUnspaced
    ? ["", ""]
    : [`(?<!${LETTER})`, `(?!${LETTER})`];
  return new RegExp(`${before}(?:${source})${after}`, "gu");
}

/** Every list that counts where some languages are spoken. */
const swearPatterns = remembered((key) => {
  const [languages, mild] = key.split(":");
  const spoken = languages.split(",");
  const pick = (those: readonly [string, Words][]) =>
    those.flatMap(([language, { strong, mild: lighter, only = {} }]) => [
      ...listed(strong),
      ...(mild ? listed(lighter) : []),
      ...(spoken.includes(language) ? listed(only.strong) : []),
      ...(spoken.includes(language) && mild ? listed(only.mild) : []),
    ]);
  const all = Object.entries<Words>(WORDS);
  const isUnspaced = ([language]: [string, Words]) =>
    UNSPACED.includes(language as Language);
  return [
    patternOf(pick(all.filter((one) => !isUnspaced(one)))),
    patternOf(pick(all.filter(isUnspaced)), true),
  ];
});
/** In so many languages, a filter knows what is common. */
export const LANGUAGE_COUNT = Object.keys(WORDS).length;

/** Somebody's own words, with a star for any ending. */
const ownPatterns = remembered((key) => {
  const words = key.split("\n").flatMap((entry) => {
    const word = entry
      .replace(/[\\^$.|?+()[\]{}/]/g, "\\$&")
      .replace(/[\s_-]+/g, "_")
      .replace(/^_|_$/g, "");
    return /[\p{L}\p{N}]/u.test(word) ? [word] : [];
  });
  const [unspaced, spaced] = [true, false].map((wanted) =>
    words.filter((word) => hasUnspacedWords(word) === wanted),
  );
  return [
    ...(spaced.length ? [patternOf(spaced)] : []),
    ...(unspaced.length ? [patternOf(unspaced, true)] : []),
  ];
});
/**
 * What a speech model writes that does not want to say it: "f***", "f*ck" or
 * "[ __ ]". But "M*A*S*H" is a film.
 */
const UNSAID = new RegExp(
  [
    `(?<![*]|${LETTER})(?!\\p{L}[*]\\p{L}[*]\\p{L})` +
      `(?:\\p{L}+[*]+\\p{L}[\\p{L}*]*|\\p{L}*[*]{2,})(?![*]|${LETTER})`,
    "\\[\\s*_+\\s*\\]",
    "[[(](?:bleep(?:s|ed|ing)?|beeps?|censored|expletive)[\\])]",
  ].join("|"),
  "gu",
);

const SIGN = WITHOUT_SPACES.source;
const NEEDLESS = new RegExp(`(?<=${SIGN})\\s+(?=${SIGN})`, "gu");
/**
 * A text without spaces where its language has none, although a transcript can
 * put some there. Tells for every letter where it was.
 */
function closedUp(text: string): {
  text: string;
  at: (index: number) => number;
} {
  const spaces = [...text.matchAll(NEEDLESS)].map(({ 0: gap, index }) => ({
    index,
    length: gap.length,
  }));
  return {
    text: spaces.length ? text.replace(NEEDLESS, "") : text,
    at: (index) =>
      spaces.reduce(
        (place, gap) => (gap.index <= place ? place + gap.length : place),
        index,
      ),
  };
}

/** The patterns for a few settings, as they are needed again and again. */
function remembered(make: (key: string) => RegExp[]) {
  const made = new Map<string, RegExp[]>();
  return (key: string) => {
    let patterns = made.get(key);
    if (!patterns) {
      if (made.size > 50) made.clear();
      made.set(key, (patterns = make(key)));
    }
    return patterns;
  };
}

/** Something in a text that is not for everybody. */
export type Place = {
  from: number;
  to: number;
  /**
   * Of a swear word everybody may know which one it was. A name has to stay
   * unknown, and what nobody has written needs no hiding.
   */
  kind: "swear" | "own" | "unsaid";
};
export type Rules = {
  /** Which swear words count, if any. */
  swearing: "strong" | "all" | undefined;
  /** More words, such as names. */
  own: readonly string[];
  /** Languages that are spoken, as far as they are known. */
  languages: readonly Language[];
};

/** All places of a text where one of these words is, in order. */
export function placesIn(
  text: string,
  { swearing, own, languages }: Rules,
): Place[] {
  const { text: small, at } = closedUp(folded(text));
  const find = (patterns: readonly RegExp[], kind: Place["kind"]) =>
    patterns.flatMap((pattern) =>
      [...small.matchAll(pattern)].map(({ 0: word, index }): Place => ({
        from: at(index),
        to: at(index + word.length - 1) + 1,
        kind,
      })),
    );
  const places = own.length ? find(ownPatterns(own.join("\n")), "own") : [];
  if (swearing) {
    const key = `${languages.join()}:${swearing === "all" ? "mild" : ""}`;
    places.push(
      ...find(swearPatterns(key), "swear").filter(({ from, to }) => {
        const word = text.slice(from, to);
        const isName = NAMES.has(folded(word)) && /^\p{Lu}\p{Ll}/u.test(word);
        return (
          !isName ||
          // The first word of a sentence has a capital letter anyway.
          (RARE_NAMES.has(folded(word)) &&
            BEFORE_SENTENCE.test(text.slice(0, from)))
        );
      }),
      ...find([UNSAID], "unsaid"),
    );
  }
  return inOrder(places);
}
/** The same places, each of them once. */
export const inOrder = (places: readonly Place[]): Place[] =>
  [...places]
    .sort((a, b) => a.from - b.from || b.to - a.to)
    .reduce<Place[]>((all, place) => {
      const last = all.at(-1);
      if (last && place.from < last.to) {
        last.to = Math.max(last.to, place.to);
        if (place.kind === "own") last.kind = "own";
      } else all.push({ ...place });
      return all;
    }, []);

/** A text with stars for these places. */
export function starred(text: string, places: readonly Place[]): string {
  let shown = "";
  let at = 0;
  for (const { from, to, kind } of places) {
    shown += text.slice(at, from);
    let isKept = kind === "swear";
    for (const letter of graphemes(text.slice(from, to))) {
      const isLetter = /[\p{L}\p{N}]/u.test(letter);
      shown += kind === "unsaid" || !isLetter || isKept ? letter : "*";
      if (isLetter) isKept = false;
    }
    at = to;
  }
  return shown + text.slice(at);
}
