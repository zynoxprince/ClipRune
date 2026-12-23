"use client";
import { useState } from "react";
import { keepNames, readNames } from "@/lib/known-names";
import { NAME_LIMITS, namesOf } from "@/lib/names";

/** More than all names could ever need. */
export const NAME_LIST_CHARACTERS =
  NAME_LIMITS.names * NAME_LIMITS.nameCharacters;

/** The names as somebody types them. Every change is remembered at once. */
export function useNameList() {
  const [text, setText] = useState(() => readNames().names.join("\n"));
  return {
    text,
    change(next: string) {
      setText(next);
      keepNames((known) => ({ ...known, names: namesOf(next) }));
    },
  };
}
