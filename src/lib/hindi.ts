/**
 * Hindi has letters of its own, but in chats and in captions many people write
 * it with Latin ones. This is what is known about that without loading how
 * every word is spelled.
 */

const HINDI = /[\u0900-\u0963\u0970-\u097f]/;
export const hasHindiLetters = (text: string) => HINDI.test(text);

/** Small words with spellings that have little in common, also in chats. */
const SMALL: readonly [spellings: RegExp, sound: string][] = [
  [/^h(?:n|en?|ain?)?$/, "he"],
  [/^h(?:u+|oo)n?$/, "hu"],
  [/^ha+n?$/, "ha"],
  [/^k$/, "ke"],
  [/^m(?:ain?|ei?[nm]?)?$/, "me"],
  [/^y(?:eh?|ah)$/, "ye"],
  [/^[vw](?:[eo]h?|ah)$/, "vo"],
  [/^[vw]a?$/, "va"],
  [/^na?$/, "na"],
  [/^h[au]m$/, "hum"],
  [/^[ae]va?[mn]$/, "evam"],
  [/^b[ao]?h[ou]?t$/, "bahut"],
  [/^b[ae]?h[ae]n$/, "behen"],
  [/^ga+(?:n?[vw]|[ou]n?)$/, "gaon"],
];
/** What people write for one sound, and a sign for it. */
const SOUNDS: readonly [written: RegExp, sound: string][] = [
  [/c+h*(?:ch+)?/g, "c"],
  [/z/g, "j"],
  [/q/g, "k"],
  [/x/g, "ks"],
  [/w/g, "v"],
  [/([^aeiou])\1+/g, "$1"],
  [/ee|ii/g, "i"],
  [/oo|uu/g, "u"],
  [/aa+/g, "a"],
  // The letter for both of them is the same one, with a dot below.
  [/(?<=[aeiou])d(?=.)/g, "r"],
  // Between two vowels, a "y" or a "v" can be there or not.
  [/(?<=[aeiou])y(?=[ei])|(?<=i)y(?=[aou])|(?<=u)v(?=[aeiou])/g, ""],
  // The last one is often said through the nose, and not everybody writes that.
  [/(?<=[aeiou].*[aeiou])[nm]$|(?<=ky[ou])n/g, ""],
  [/(?<=ky)o/g, "u"],
  [/(?<=[aeiou])h$/, ""],
  [/a[iy](?![aeiou])|ae(?=[^aeiou])|e[iy](?![aeiou])/g, "e"],
  [/a[uv](?![aeiou])|ou/g, "o"],
  [/(?<=.)[ae](?=h)|(?<=.)a(?=[^aeiou])/g, ""],
  [/([^aeiou])\1+/g, "$1"],
  [/ph/g, "f"],
];
/**
 * There is no rule for how to write Hindi with Latin letters. This is what is
 * the same in most of the ways: "mein" and "me", "zyada" and "jyaada".
 */
export function latinHindiSound(word: string): string {
  if (!/^[a-z]+$/.test(word)) return word;
  const small = SMALL.find(([spellings]) => spellings.test(word));
  return small
    ? small[1]
    : SOUNDS.reduce(
        (text, [written, sound]) => text.replace(written, sound),
        word,
      );
}

const KEY = "cliprune:latin-hindi";
/** Whether somebody wants to have Hindi in Latin letters, on this device. */
export function wantsLatinHindi(): boolean {
  try {
    return localStorage.getItem(KEY) === "yes";
  } catch {
    return false;
  }
}
export function keepLatinHindi(wanted: boolean) {
  try {
    if (wanted) localStorage.setItem(KEY, "yes");
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage it is forgotten with the tab, like everything else.
  }
}
