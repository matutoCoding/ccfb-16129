/** Radix-2 iterative FFT. All sizes used by PIV are powers of two. */
export function fft1d(re: Float64Array | Float32Array, im: Float64Array | Float32Array, inverse: boolean): void {
  const n = re.length;
  if ((n & (n - 1)) !== 0) throw new Error('FFT size must be a power of two');

  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const sign = inverse ? 1 : -1;
    const theta = sign * 2 * Math.PI / len;
    const wpr = Math.cos(theta);
    const wpi = Math.sin(theta);
    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const tr = wr * re[b] - wi * im[b];
        const ti = wr * im[b] + wi * re[b];
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const nwr = wr * wpr - wi * wpi;
        wi = wr * wpi + wi * wpr;
        wr = nwr;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/** In-place square 2D FFT on separate real/imag arrays. */
export function fft2dSquare(re: Float64Array, im: Float64Array, n: number, inverse: boolean): void {
  const rowR = new Float64Array(n);
  const rowI = new Float64Array(n);
  for (let y = 0; y < n; y++) {
    const off = y * n;
    for (let x = 0; x < n; x++) {
      rowR[x] = re[off + x];
      rowI[x] = im[off + x];
    }
    fft1d(rowR, rowI, inverse);
    for (let x = 0; x < n; x++) {
      re[off + x] = rowR[x];
      im[off + x] = rowI[x];
    }
  }
  const colR = new Float64Array(n);
  const colI = new Float64Array(n);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      colR[y] = re[y * n + x];
      colI[y] = im[y * n + x];
    }
    fft1d(colR, colI, inverse);
    for (let y = 0; y < n; y++) {
      re[y * n + x] = colR[y];
      im[y * n + x] = colI[y];
    }
  }
}

export function fftIndexToLag(index: number, n: number): number {
  return index > n / 2 ? index - n : index;
}
