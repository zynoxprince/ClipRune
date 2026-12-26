/** What a `tokenizer.json` says about the tokens of a speech model. */
export type TokenVocabulary = {
  model: { vocab: Record<string, number> };
  added_tokens: readonly { id: number; content: string }[];
};

/** Stands for a space, which most tokens at the beginning of a word have. */
const SPACE = /▁/g;
/** A letter that is not in the vocabulary comes as its bytes. */
const BYTE = /^<0x([\dA-F]{2})>$/;

export function createTokenReader({ model, added_tokens }: TokenVocabulary) {
  /** They tell a model something, and are nothing that anybody has said. */
  const signals = new Map(added_tokens.map(({ id, content }) => [content, id]));
  const ids = new Set(signals.values());
  const pieces: string[] = [];
  for (const [piece, id] of Object.entries(model.vocab)) pieces[id] = piece;
  const encoder = new TextEncoder();
  return {
    idOf(token: string): number {
      const id = signals.get(token) ?? model.vocab[token];
      if (id === undefined)
        throw new Error("The speech model does not know this language.");
      return id;
    },
    textOf(tokens: readonly number[]): string {
      const bytes = tokens.flatMap((token) => {
        const piece = ids.has(token) ? "" : (pieces[token] ?? "");
        const [, byte] = BYTE.exec(piece) ?? [];
        return byte
          ? [parseInt(byte, 16)]
          : [...encoder.encode(piece.replace(SPACE, " "))];
      });
      return new TextDecoder().decode(Uint8Array.from(bytes)).trim();
    },
  };
}
