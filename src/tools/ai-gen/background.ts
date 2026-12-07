// AI 出图去背：取四角颜色，从边缘做容差洪水填充。只依赖 {width,height,data}，可在 node 里自测。

export interface Px {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** 去背：取四角颜色作背景色，从边缘开始做容差洪水填充，连通的背景像素变透明。tol 为 RGB 欧氏距离（0–255）。 */
export function removeBackground(img: Px, tol: number): Px {
  const { width: w, height: h } = img;
  const data = new Uint8ClampedArray(img.data);
  const corners: [number, number, number][] = [];
  for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) {
    const i = (y * w + x) * 4;
    if (data[i + 3] < 128) continue;
    const c: [number, number, number] = [data[i], data[i + 1], data[i + 2]];
    if (!corners.some((k) => k[0] === c[0] && k[1] === c[1] && k[2] === c[2])) corners.push(c);
  }
  if (!corners.length) return { width: w, height: h, data };
  const t2 = tol * tol;
  const isBg = (p: number) => {
    const i = p * 4;
    if (data[i + 3] < 128) return true;
    for (const c of corners) {
      const dr = data[i] - c[0], dg = data[i + 1] - c[1], db = data[i + 2] - c[2];
      if (dr * dr + dg * dg + db * db <= t2) return true;
    }
    return false;
  };
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (p: number) => { if (!seen[p] && isBg(p)) { seen[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop()!;
    data[p * 4 + 3] = 0;
    const x = p % w, y = (p - x) / w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }
  return { width: w, height: h, data };
}
