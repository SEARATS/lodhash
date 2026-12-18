// For each axis pair, keep both ends of the perpendicular ray through
// every cell. This distinguishes surfaces with the same projected outline.
export const resolution = 96;
const n = resolution;
const cells = n * n;

export function depthViews({ positions, indices }, size) {
  const views = Array.from({ length: 3 }, () => ({
    near: new Uint8Array(cells).fill(n + 1),
    far: new Uint8Array(cells),
  }));
  const p = new Float64Array(9);
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 9; j++) {
      const axis = j % 3;
      const x = positions[3 * indices[i + Math.floor(j / 3)] + axis];
      p[j] = n * (size[axis] ? x / size[axis] + 0.5 : 0.5);
    }
    for (let u = 0; u < 3; u++)
      raster(p, u, (u + 1) % 3, (u + 2) % 3, views[u]);
  }
  return views;
}

function raster(p, u, v, w, { near, far }) {
  const x = p[u], y = p[v], z = p[w];
  const dx = p[u+3] - x, dy = p[v+3] - y, dz = p[w+3] - z;
  const ex = p[u+6] - x, ey = p[v+6] - y, ez = p[w+6] - z;
  const det = dx * ey - dy * ex;
  if (Math.abs(det) < 1e-10) return;
  const x0 = Math.max(0, Math.ceil(Math.min(x, p[u+3], p[u+6]) - 0.5));
  const y0 = Math.max(0, Math.ceil(Math.min(y, p[v+3], p[v+6]) - 0.5));
  const x1 = Math.min(n-1, Math.floor(Math.max(x, p[u+3], p[u+6]) - 0.5));
  const y1 = Math.min(n-1, Math.floor(Math.max(y, p[v+3], p[v+6]) - 0.5));
  for (let j = y0; j <= y1; j++) {
    for (let i = x0; i <= x1; i++) {
      const a = ((i + 0.5 - x) * ey - (j + 0.5 - y) * ex) / det;
      const b = ((j + 0.5 - y) * dx - (i + 0.5 - x) * dy) / det;
      if (a < -1e-7 || b < -1e-7 || a + b > 1.0000001) continue;
      const k = j * n + i;
      const d = Math.min(n, Math.max(0, Math.round(z + a * dz + b * ez)));
      near[k] = Math.min(near[k], d);
      far[k] = Math.max(far[k], d);
    }
  }
}

// A missing or extra occupied cell gets zero credit. A depth error of
// 1/4 of the axis span loses all depth credit for that side.
export function agreement(source, candidate, reflect = -1) {
  let hits = 0, union = 0, error = 0;
  for (let u = 0; u < 3; u++) {
    const a = source[u], b = candidate[u];
    const flipX = reflect === u, flipY = reflect === (u + 1) % 3;
    const flipZ = reflect === (u + 2) % 3;
    for (let i = 0; i < cells; i++) {
      const j = flipX ? i + n - 1 - 2 * (i % n)
        : flipY ? cells - n - i + 2 * (i % n) : i;
      const left = a.near[i] <= n, right = b.near[j] <= n;
      if (left || right) union++;
      if (!left || !right) continue;
      hits++;
      const low = flipZ ? n - b.far[j] : b.near[j];
      const high = flipZ ? n - b.near[j] : b.far[j];
      error += Math.min(n/4, Math.abs(a.near[i] - low)) + Math.min(n/4, Math.abs(a.far[i] - high));
    }
  }
  return { overlap: hits / (union || 1), score: (hits - error / n) / (union || 1) };
}
