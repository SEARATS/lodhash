import { loft } from "./surface.js";
import { alphabet, header } from "./format.js";

export const grid = 48;

// The two projections sharing the longest axis give center and radius
// along each transverse axis. An empty slice has radius zero.
export function envelope(mask, transpose) {
  const center = new Float64Array(grid),
    radius = new Float64Array(grid);
  for (let i = 0; i < grid; i++) {
    let first = grid,
      last = -1;
    for (let j = 0; j < grid; j++) {
      if (mask[transpose ? i * grid + j : j * grid + i]) {
        first = Math.min(j, first);
        last = j;
      }
    }
    if (last >= first) {
      center[i] = (first + last + 1) / grid - 1;
      radius[i] = (last - first + 1) / grid;
    }
  }
  return { center, radius };
}

function symmetric(values) {
  return values.every((x) => Math.abs(x) <= 1 / grid);
}

// Only the fixed sample grid and decoder detail sizes 8–64 are used.
const basis = (n, offset) =>
  Array.from({ length: 16 }, (_, k) =>
    Float64Array.from({ length: n + 1 }, (_, i) => Math.cos((Math.PI * (i + offset) * k) / n))
  );
const forward = basis(grid, 0.5);
const inverse = new Map();

// DCT-II over equally spaced slices, followed by signed square-root
// quantization to give more precision to small shape changes.
function compress(values, bands) {
  let result = "";
  for (let k = 0; k < bands; k++) {
    let sum = 0;
    for (let i = 0; i < grid; i++) sum += values[i] * forward[k][i];
    const c = (sum * (k ? 2 : 1)) / grid;
    result += alphabet[31 + Math.sign(c) * Math.min(31, Math.round(31 * Math.sqrt(Math.abs(c))))];
  }
  return result;
}

export function spectrum(masks, size, bands, a = size.indexOf(Math.max(...size))) {
  const u = envelope(masks[a], false),
    v = envelope(masks[(a + 2) % 3], true);
  const flags = Number(!symmetric(u.center)) + 2 * Number(!symmetric(v.center));
  const coverage = masks[(a + 1) % 3].reduce((a, b) => a + b, 0) / (grid * grid);
  const section = coverage < 0.48 ? 0 : coverage < 0.71 ? 1 : coverage < 0.92 ? 2 : 3;
  let hash = header(flags, size, a) + alphabet[section];
  for (const values of [u.radius, v.radius]) hash += compress(values, bands);
  if (flags & 1) hash += compress(u.center, bands);
  if (flags & 2) hash += compress(v.center, bands);
  return hash;
}

export function reconstruct({ a, flags, size, weights, section }, n) {
  const bands = weights.length / (2 + (flags & 1) + (flags >> 1));
  if (!Number.isInteger(bands) || bands < 3 || bands > 16 || weights.includes(63) || section > 3)
    throw new RangeError("Invalid spectrum");
  if (!inverse.has(n)) inverse.set(n, basis(n, 0));
  const table = inverse.get(n);
  let next = 0;
  function curve() {
    const values = new Float64Array(n + 1);
    for (let k = 0; k < bands; k++) {
      const q = (weights[next++] - 31) / 31;
      for (let i = 0; i <= n; i++) values[i] += q * Math.abs(q) * table[k][i];
    }
    return values;
  }
  const ru = curve(),
    rv = curve(),
    cu = flags & 1 ? curve() : null,
    cv = flags & 2 ? curve() : null;
  const u = (a + 1) % 3,
    v = (a + 2) % 3;
  function offset(radius, center, i, t) {
    const r = Math.min(1, Math.max(1 / grid, radius[i]));
    const c = Math.min(1 - r, Math.max(r - 1, center ? center[i] : 0));
    return c + r * t;
  }
  // Cross-sectional coverage selects a pinched, diamond, elliptical or
  // rounded rectangular profile. All four interpolate the same curves.
  return loft(a, n, n, (t, theta) => {
    const i = Math.round(t * n);
    const x = Math.cos(theta),
      y = Math.sin(theta);
    const scale =
      section === 0
        ? Math.sqrt(2 / (1 + Math.sqrt(1 + 144 * x * x * y * y)))
        : section === 1
        ? 1 / (Math.abs(x) + Math.abs(y))
        : section === 2
        ? 1
        : (x ** 6 + y ** 6) ** (-1 / 6);
    return [
      t - 0.5,
      (offset(ru, cu, i, x * scale) * size[u]) / 2,
      (offset(rv, cv, i, y * scale) * size[v]) / 2,
    ];
  });
}
