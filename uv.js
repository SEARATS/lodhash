import { isContour } from "./contour.js";
import { isDecimated } from "./decimate.js";
import { alphabet, isAssembly } from "./format.js";

export const uvMarker = "L2-";
const planes = [
  [0, 1],
  [1, 0],
  [0, 2],
  [2, 0],
  [1, 2],
  [2, 1],
];

// Fit one axis-aligned chart, including swaps, flips and atlas bounds.
// Correlation chooses the projection independently of the mesh proportions.
export function chart(hash, positions, indices, uvs) {
  if (uvs?.length !== (positions.length / 3) * 2)
    throw new RangeError("Expected one UV per vertex");
  const count = indices?.length ?? positions.length / 3;
  const means = [0, 0, 0, 0, 0],
    variance = [0, 0, 0, 0, 0];
  const cov = [0, 0, 0, 0, 0, 0];
  const low = [Infinity, Infinity],
    high = [-Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    const j = indices ? indices[i] : i;
    const values = [
      positions[3 * j],
      positions[3 * j + 1],
      positions[3 * j + 2],
      uvs[2 * j],
      uvs[2 * j + 1],
    ];
    for (let c = 0; c < 2; c++) {
      const value = values[3 + c];
      if (!Number.isFinite(value)) throw new RangeError("Invalid UV");
      low[c] = Math.min(low[c], value);
      high[c] = Math.max(high[c], value);
    }
    const delta = values.map((v, k) => v - means[k]);
    for (let k = 0; k < 5; k++) {
      means[k] += delta[k] / (i + 1);
      variance[k] += delta[k] * (values[k] - means[k]);
    }
    for (let a = 0; a < 3; a++)
      for (let c = 0; c < 2; c++) cov[2 * a + c] += delta[a] * (values[3 + c] - means[3 + c]);
  }
  let best = -1,
    plane = 0;
  for (let i = 0; i < planes.length; i++) {
    const score = planes[i].reduce((sum, a, c) => {
      const scale = Math.sqrt(variance[a]) * Math.sqrt(variance[3 + c]);
      return sum + (scale ? Math.abs(cov[2 * a + c]) / scale : 0);
    }, 0);
    if (score > best) {
      best = score;
      plane = i;
    }
  }
  const tiled = low.some((v) => v < 0) || high.some((v) => v > 1);
  const quantize = (x) =>
    alphabet[Math.max(0, Math.min(63, Math.round(tiled ? x * 4 + 32 : x * 63)))];
  let code = alphabet[plane + (tiled ? 6 : 0)];
  for (let c = 0; c < 2; c++) {
    const flip = cov[2 * planes[plane][c] + c] < 0;
    code += quantize(flip ? high[c] : low[c]) + quantize(flip ? low[c] : high[c]);
  }
  return uvMarker + code + hash.slice(2);
}

export function readChart(hash) {
  const base = "L2" + hash.slice(8);
  const limit = isAssembly(base) ? 262 : isContour(base) ? 256 : isDecimated(base) ? 128 : 79;
  if (
    hash.length < 11 ||
    hash.length > limit ||
    !/^L2-[\w-]+$/.test(hash)
  )
    throw new RangeError("Invalid UV chart");
  const [tag, ...coords] = Array.from(hash.slice(3, 8), (c) => alphabet.indexOf(c));
  if (tag >= 12 || hash[8] === "-") throw new RangeError("Invalid UV chart");
  const bounds = coords.map((v) => (tag >= 6 ? (v - 32) / 4 : v / 63));
  return { base, axes: planes[tag % 6], bounds };
}

export function projectUVs(positions, { axes, bounds }) {
  const uvs = new Float32Array((positions.length / 3) * 2);
  for (let c = 0; c < 2; c++) {
    let lo = Infinity,
      hi = -Infinity;
    for (let i = axes[c]; i < positions.length; i += 3) {
      lo = Math.min(lo, positions[i]);
      hi = Math.max(hi, positions[i]);
    }
    for (let i = 0; i < positions.length / 3; i++) {
      const t = hi === lo ? 0.5 : (positions[3 * i + axes[c]] - lo) / (hi - lo);
      uvs[2 * i + c] = bounds[2 * c] * (1 - t) + bounds[2 * c + 1] * t;
    }
  }
  return uvs;
}
