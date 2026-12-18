import { alphabet } from "./format.js";
import { grid } from "./spectrum.js";
import { loft } from "./surface.js";

// Decimate the four edges of a swept silhouette together. Keep the worst
// deviation until every omitted station is within one cell or we hit the cap.
// Straight runs cost just their endpoints regardless of the input tessellation.
export function simplify(rows, limit) {
  const kept = [0, rows.length - 1];
  while (kept.length < limit) {
    let worst = 1, at = -1, slot;
    for (let j = 1; j < kept.length; j++) {
      const a = kept[j - 1], b = kept[j];
      for (let i = a + 1; i < b; i++) {
        const t = (i - a) / (b - a);
        for (let c = 0; c < 4; c++) {
          const y = rows[a][c] + t * (rows[b][c] - rows[a][c]);
          const error = Math.abs(rows[i][c] - y);
          if (error > worst) {
            worst = error;
            at = i;
            slot = j;
          }
        }
      }
    }
    if (at < 0) break;
    kept.splice(slot, 0, at);
  }
  return kept;
}

function range(mask, row, transpose) {
  let lo = grid, hi = 0;
  for (let j = 0; j < grid; j++) {
    if (mask[transpose ? row * grid + j : j * grid + row]) {
      lo = Math.min(lo, j);
      hi = j + 1;
    }
  }
  return hi ? [lo, hi] : [grid / 2, grid / 2];
}

// L2R extended codes 21..29. Three extents, then groups of five symbols
// (longitudinal sample, min/max on each transverse axis). No triangle stream.
export function decimate(masks, size, axis, budget) {
  const rows = Array.from({ length: grid }, (_, i) => [
    ...range(masks[axis], i, false),
    ...range(masks[(axis + 2) % 3], i, true),
  ]);
  const stations = simplify(rows, Math.floor((budget - 7) / 5));
  const area = masks[(axis + 1) % 3].reduce((a, b) => a + b, 0) / (grid * grid);
  const section = area < 0.66 ? 0 : area < 0.91 ? 1 : 2;
  let hash = "L2R" + alphabet[21 + 3 * section + axis];
  for (const extent of size) hash += alphabet[Math.round(extent * 63)];
  for (const i of stations) {
    hash += alphabet[i];
    for (const edge of rows[i]) hash += alphabet[edge];
  }
  return hash;
}

export function isDecimated(hash) {
  return typeof hash === "string" && /^L2R[V-Za-d]/.test(hash);
}

export function readDecimated(hash, normalized = false) {
  if (hash.length < 17 || hash.length > 128 || (hash.length - 7) % 5 || !/^[\w-]+$/.test(hash))
    throw new RangeError("Invalid decimated preview");
  const values = Array.from(hash, c => alphabet.indexOf(c));
  const tag = values[3] - 21, axis = tag % 3, section = Math.floor(tag / 3);
  const size = values.slice(4, 7).map(x => x / 63);
  if (!size.includes(1) || size.includes(0)) throw new RangeError("Invalid extents");
  if (normalized) size.fill(1);
  const rows = [];
  let last = -1;
  for (let i = 7; i < values.length; i += 5) {
    const [x, a, b, c, d] = values.slice(i, i + 5);
    if (x <= last || x >= grid || a > b || c > d || b > grid || d > grid)
      throw new RangeError("Invalid contour");
    last = x;
    rows.push([x, a, b, c, d]);
  }
  if (rows[0][0] !== 0 || last !== grid - 1) throw new RangeError("Incomplete contour");
  return rings(rows, size, axis, section, grid);
}

export function rings(rows, size, axis, section, grid, end = grid - 1) {
  const steps = rows.length - 1;
  return loft(axis, section === 1 ? 8 : 4, steps, (t, theta) => {
    const [x, a, b, c, d] = rows[Math.round(t * steps)];
    const angle = section === 2 ? theta + Math.PI / 4 : theta;
    const scale = section === 2 ? Math.SQRT2 : 1;
    return [
      (x / end - 0.5) * size[axis],
      ((a + b + (b - a) * scale * Math.cos(angle)) / (2 * grid) - 0.5) * size[(axis + 1) % 3],
      ((c + d + (d - c) * scale * Math.sin(angle)) / (2 * grid) - 0.5) * size[(axis + 2) % 3],
    ];
  });
}
