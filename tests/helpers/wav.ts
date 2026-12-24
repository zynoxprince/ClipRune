/** A WAV file that keeps every value as it is, with one plane for each side. */
export function wavOf(planes: readonly Float32Array[], rate: number): Blob {
  const text = (value: string) => new TextEncoder().encode(value);
  const long = (value: number) => new Uint32Array([value]);
  const sides = planes.length;
  const values = new Float32Array(planes[0].length * sides);
  for (const [side, plane] of planes.entries())
    for (const [at, value] of plane.entries())
      values[at * sides + side] = value;
  return new Blob(
    [
      ...[text("RIFF"), long(36 + values.byteLength), text("WAVEfmt ")],
      // Numbers with a point, of 32 bits each
      ...[long(16), new Uint16Array([3, sides]), long(rate)],
      ...[long(rate * sides * 4), new Uint16Array([sides * 4, 32])],
      ...[text("data"), long(values.byteLength), values],
    ],
    { type: "audio/wav" },
  );
}
