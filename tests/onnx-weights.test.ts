import { describe, expect, it } from "vitest";
import { withoutWeights } from "@/lib/onnx-weights";

/** Writes messages like `onnx.proto` describes them. */
const number = (value: number): number[] =>
  value < 128 ? [value] : [(value % 128) + 128, ...number(value >> 7)];
const field = (id: number, content: number[] | string): number[] => {
  const bytes =
    typeof content === "string"
      ? [...new TextEncoder().encode(content)]
      : content;
  return [...number(id * 8 + 2), ...number(bytes.length), ...bytes];
};
const tensor = (name: string, data: number[]) =>
  field(5, [
    ...[...number(1 << 3), ...number(data.length)],
    ...[...number(2 << 3), 3],
    ...field(8, name),
    ...field(9, data),
  ]);
const weights = Array.from({ length: 5000 }, (_, i) => i % 251);
const node = field(1, field(4, "MatMul"));
const model = (...tensors: number[][]) =>
  Uint8Array.from([
    ...[...number(1 << 3), 9],
    ...field(7, [...node, ...tensors.flat(), ...field(2, "a graph")]),
    ...field(8, [...number(2 << 3), 17]),
  ]);

describe("an ONNX model without its weights", () => {
  it("points at them in the file", () => {
    const small = tensor("shape", [1, 2, 3, 4]);
    const file = model(small, tensor("weights", weights));
    const at = file.findIndex((_, i) =>
      weights.slice(0, 300).every((byte, k) => file[i + k] === byte),
    );
    const entry = (key: string, value: string) =>
      field(13, [...field(1, key), ...field(2, value)]);
    const pointed = field(5, [
      ...[...number(1 << 3), ...number(weights.length)],
      ...[...number(2 << 3), 3],
      ...field(8, "weights"),
      ...entry("location", "beside.bin"),
      ...entry("offset", String(at)),
      ...entry("length", "5000"),
      ...[14 << 3, 1],
    ]);
    expect(withoutWeights(file, "beside.bin")).toEqual(model(small, pointed));
  });
  it("is the same as before when there are only small ones", () => {
    const file = model(tensor("shape", [1, 2, 3, 4]));
    expect(withoutWeights(file, "beside.bin")).toEqual(file);
  });
  it("cannot come from half of a file, or from another one", () => {
    const file = model(tensor("weights", weights));
    expect(() => withoutWeights(file.subarray(0, 3000), "x")).toThrow(
      "incomplete",
    );
    const page = new TextEncoder().encode("<!doctype html><title>404</title>");
    expect(() => withoutWeights(page, "x")).toThrow();
  });
});
