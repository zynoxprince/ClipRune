/**
 * An ONNX file describes in a few hundred kilobytes what a model does, and has
 * all of its weights in between. An engine that opens it copies them more than
 * once, and never gives that memory back. So this takes the description out of
 * a file, in which the weights are only pointed at. That is what ONNX calls
 * external data, and what bigger models do from the beginning.
 */

/** Fields of the messages in `onnx.proto` that matter here. */
const GRAPH = 7;
const INITIALIZER = 5;
const RAW_DATA = 9;
const EXTERNAL_DATA = 13;
const [KEY, VALUE] = [1, 2];
/** The field for where the data is, with the value for "somewhere else". */
const IS_EXTERNAL = Uint8Array.of(14 << 3, 1);

/** Small ones are often shapes, which the engine wants to know right away. */
const LEAST_BYTES = 1024;

/** One field of a message: where it is, and where its value is. */
type Field = { number: number; start: number; value: number; end: number };

function readNumber(file: Uint8Array, at: number): [number, number] {
  let result = 0;
  let unit = 1;
  while (at < file.length) {
    const byte = file[at++];
    result += (byte & 127) * unit;
    if (byte < 128) return [result, at];
    unit *= 128;
  }
  throw new Error("This model file is incomplete.");
}
function* fieldsOf(
  file: Uint8Array,
  from = 0,
  to = file.length,
): Generator<Field> {
  let at = from;
  while (at < to) {
    const start = at;
    let [tag, value] = readNumber(file, at);
    const number = Math.floor(tag / 8);
    tag %= 8;
    if (tag === 0) [, at] = readNumber(file, value);
    else if (tag === 1) at = value + 8;
    else if (tag === 5) at = value + 4;
    else if (tag === 2) {
      const [length, content] = readNumber(file, value);
      value = content;
      at = content + length;
    } else throw new Error("This is no ONNX model.");
    if (at > to) throw new Error("This model file is incomplete.");
    yield { number, start, value, end: at };
  }
}

function writeNumber(value: number): number[] {
  const bytes: number[] = [];
  for (; value > 127; value = Math.floor(value / 128))
    bytes.push((value % 128) + 128);
  return [...bytes, value];
}
/** A field that contains a message, a text or bytes. */
function writeField(number: number, content: Uint8Array[]): Uint8Array[] {
  const length = content.reduce((sum, part) => sum + part.length, 0);
  return [
    Uint8Array.from([...writeNumber(number * 8 + 2), ...writeNumber(length)]),
    ...content,
  ];
}
const text = new TextEncoder();
const writeEntry = (key: string, value: string | number) =>
  writeField(EXTERNAL_DATA, [
    ...writeField(KEY, [text.encode(key)]),
    ...writeField(VALUE, [text.encode(String(value))]),
  ]);

/** The description of a model, which finds its weights in the same file. */
export function withoutWeights(
  file: Uint8Array,
  /** What the engine is told that this file is called. */
  name: string,
): Uint8Array {
  const whole = ({ start, end }: Field) => file.subarray(start, end);
  const pointAt = (tensor: Field): Uint8Array[] => {
    const fields = [...fieldsOf(file, tensor.value, tensor.end)];
    const data = fields.find(({ number }) => number === RAW_DATA);
    if (!data || data.end - data.value < LEAST_BYTES) return [whole(tensor)];
    return writeField(INITIALIZER, [
      ...fields.filter((field) => field !== data).map(whole),
      ...writeEntry("location", name),
      ...writeEntry("offset", data.value),
      ...writeEntry("length", data.end - data.value),
      IS_EXTERNAL,
    ]);
  };
  const parts = [...fieldsOf(file)].flatMap((field) =>
    field.number === GRAPH
      ? writeField(
          GRAPH,
          [...fieldsOf(file, field.value, field.end)].flatMap((inside) =>
            inside.number === INITIALIZER ? pointAt(inside) : [whole(inside)],
          ),
        )
      : [whole(field)],
  );
  const description = new Uint8Array(
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  let at = 0;
  for (const part of parts) {
    description.set(part, at);
    at += part.length;
  }
  return description;
}
