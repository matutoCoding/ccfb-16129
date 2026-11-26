// 迭代 radix-2 FFT（原地，复数交错存储 [re, im, ...]）
// 长度必须是 2 的幂。GPU/CPU 互相关共用同一套数学约定。

export function fft(re: Float64Array | Float32Array, im: Float64Array | Float32Array): void {
  const n = re.length;
  if ((n & (n - 1)) !== 0) throw new Error(`FFT 长度必须是 2 的幂，收到 ${n}`);

  // 位反转置换
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let curR = 1;
      let curI = 0;
      for (let k = 0; k < half; k++) {
        const even = i + k;
        const odd = even + half;
        const tr = curR * re[odd] - curI * im[odd];
        const ti = curR * im[odd] + curI * re[odd];
        re[odd] = re[even] - tr;
        im[odd] = im[even] - ti;
        re[even] += tr;
        im[even] += ti;
        const nr = curR * wr - curI * wi;
        curI = curR * wi + curI * wr;
        curR = nr;
      }
    }
  }
}

export function ifft(re: Float64Array | Float32Array, im: Float64Array | Float32Array): void {
  for (let i = 0; i < re.length; i++) im[i] = -im[i];
  fft(re, im);
  const n = re.length;
  for (let i = 0; i < n; i++) {
    re[i] /= n;
    im[i] = -im[i] / n;
  }
}

/** 实数序列的循环互相关 R = IFFT(FFT(a) · conj(FFT(b)))，返回实部 */
export function circularCrossCorrelation(a: ArrayLike<number>, b: ArrayLike<number>): Float32Array {
  const n = a.length;
  const reA = Float64Array.from(a);
  const imA = new Float64Array(n);
  const reB = Float64Array.from(b);
  const imB = new Float64Array(n);
  fft(reA, imA);
  fft(reB, imB);
  const reR = new Float64Array(n);
  const imR = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    // A * conj(B)
    reR[i] = reA[i] * reB[i] + imA[i] * imB[i];
    imR[i] = imA[i] * reB[i] - reA[i] * imB[i];
  }
  ifft(reR, imR);
  return Float32Array.from(reR);
}

/** 二维循环互相关（边长 ws，行优先），零填充由调用方完成 */
export function crossCorrelate2D(
  winA: Float32Array,
  winB: Float32Array,
  ws: number,
): Float32Array {
  const n = ws * ws;
  const reA = Float64Array.from(winA);
  const imA = new Float64Array(n);
  const reB = Float64Array.from(winB);
  const imB = new Float64Array(n);
  fft2(reA, imA, ws);
  fft2(reB, imB, ws);
  const reR = new Float64Array(n);
  const imR = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    reR[i] = reA[i] * reB[i] + imA[i] * imB[i];
    imR[i] = imA[i] * reB[i] - reA[i] * imB[i];
  }
  ifft2(reR, imR, ws);
  return Float32Array.from(reR);
}

export function fft2(re: Float64Array | Float32Array, im: Float64Array | Float32Array, ws: number): void {
  const rowRe = new Float64Array(ws);
  const rowIm = new Float64Array(ws);
  // 行变换
  for (let r = 0; r < ws; r++) {
    const off = r * ws;
    for (let c = 0; c < ws; c++) {
      rowRe[c] = re[off + c];
      rowIm[c] = im[off + c];
    }
    fft(rowRe, rowIm);
    for (let c = 0; c < ws; c++) {
      re[off + c] = rowRe[c];
      im[off + c] = rowIm[c];
    }
  }
  // 列变换
  for (let c = 0; c < ws; c++) {
    for (let r = 0; r < ws; r++) {
      rowRe[r] = re[r * ws + c];
      rowIm[r] = im[r * ws + c];
    }
    fft(rowRe, rowIm);
    for (let r = 0; r < ws; r++) {
      re[r * ws + c] = rowRe[r];
      im[r * ws + c] = rowIm[r];
    }
  }
}

export function ifft2(re: Float64Array | Float32Array, im: Float64Array | Float32Array, ws: number): void {
  for (let i = 0; i < re.length; i++) im[i] = -im[i];
  fft2(re, im, ws);
  const n = re.length;
  for (let i = 0; i < n; i++) {
    re[i] /= n;
    im[i] = -im[i] / n;
  }
}
