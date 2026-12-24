/**
 * Makes a Fourier transform for signals of one length, which has to be a power
 * of two. It works in place. With both parts of a signal swapped, it goes back
 * again, except that everything is `length` times as large then.
 */
export function createFourier(length: number) {
  const half = length / 2;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  for (let index = 0; index < half; index++) {
    const angle = (-2 * Math.PI * index) / length;
    cos[index] = Math.cos(angle);
    sin[index] = Math.sin(angle);
  }
  /** Where each value goes first: its number, with its bits read backwards. */
  const places = new Uint32Array(length);
  for (let index = 1; index < length; index++)
    places[index] = (places[index >> 1] >> 1) | (index & 1 ? half : 0);
  const swap = (values: Float64Array, a: number, b: number) => {
    const value = values[a];
    values[a] = values[b];
    values[b] = value;
  };

  return (real: Float64Array, imaginary: Float64Array) => {
    for (let index = 0; index < length; index++) {
      const other = places[index];
      if (index >= other) continue;
      swap(real, index, other);
      swap(imaginary, index, other);
    }
    for (let size = 1; size < length; size *= 2) {
      const step = half / size;
      for (let start = 0; start < length; start += 2 * size)
        for (let index = 0; index < size; index++) {
          const near = start + index;
          const far = near + size;
          const x = cos[index * step];
          const y = sin[index * step];
          const a = real[far] * x - imaginary[far] * y;
          const b = real[far] * y + imaginary[far] * x;
          real[far] = real[near] - a;
          imaginary[far] = imaginary[near] - b;
          real[near] += a;
          imaginary[near] += b;
        }
    }
  };
}
