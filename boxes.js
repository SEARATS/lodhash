import { grid } from "./spectrum.js";
import { pack } from "./records.js";
import { describe } from "./primitives.js";

const axes = [0, 1, 2];
const offset = (x, y, z) => x + grid * (y + grid * z);
const empty = () => ({ lo: [grid, grid, grid], hi: [0, 0, 0] });
const volume = ({ lo, hi }) => (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]);

function include(bounds, lo, hi) {
  for (let i = 0; i < 3; i++) {
    bounds.lo[i] = Math.min(bounds.lo[i], lo[i]);
    bounds.hi[i] = Math.max(bounds.hi[i], hi[i]);
  }
}

// Prefix and suffix boxes give the volume saved by each possible cut
// without revisiting the occupied cells for every candidate.
function bestSplit(cells, region) {
  const { lo, hi } = region;
  const slices = axes.map(() => Array.from({ length: grid }, empty));
  const p = [0, 0, 0],
    q = [0, 0, 0];
  for (let z = lo[2]; z < hi[2]; z++)
    for (let y = lo[1]; y < hi[1]; y++)
      for (let x = lo[0]; x < hi[0]; x++) {
        if (!cells[offset(x, y, z)]) continue;
        p[0] = x;
        p[1] = y;
        p[2] = z;
        q[0] = x + 1;
        q[1] = y + 1;
        q[2] = z + 1;
        for (let a = 0; a < 3; a++) include(slices[a][p[a]], p, q);
      }
  let best;
  for (const a of axes) {
    const left = empty(),
      suffix = [];
    let right = empty();
    for (let i = hi[a] - 1; i >= lo[a]; i--) {
      const slice = slices[a][i];
      right = { lo: right.lo.slice(), hi: right.hi.slice() };
      include(right, slice.lo, slice.hi);
      suffix[i] = right;
    }
    for (let i = lo[a]; i < hi[a] - 1; i++) {
      const slice = slices[a][i];
      include(left, slice.lo, slice.hi);
      const gain = volume(region) - volume(left) - volume(suffix[i + 1]);
      if (gain > (best?.gain ?? 0))
        best = { gain, left: { lo: left.lo.slice(), hi: left.hi.slice() }, right: suffix[i + 1] };
    }
  }
  return best;
}

// Minimize the number of cells in the symmetric difference between
// the visual hull and each analytic solid. Scores follow primitive IDs.
function chooseShape(cells, { lo, hi }, size) {
  const center = axes.map((a) => (size[a] * ((hi[a] + lo[a]) / grid - 1)) / 2);
  const extent = axes.map((a) => (size[a] * (hi[a] - lo[a])) / grid);
  const scores = new Int32Array(14);
  const coord = axes.map((a) =>
    Array.from({ length: grid }, (_, i) => (2 * i + 1 - hi[a] - lo[a]) / (hi[a] - lo[a]))
  );
  const p = [0, 0, 0];
  for (let z = lo[2]; z < hi[2]; z++)
    for (let y = lo[1]; y < hi[1]; y++)
      for (let x = lo[0]; x < hi[0]; x++) {
        p[0] = coord[0][x];
        p[1] = coord[1][y];
        p[2] = coord[2][z];
        const hit = !!cells[offset(x, y, z)];
        const r2 = p[0] ** 2 + p[1] ** 2 + p[2] ** 2;
        scores[0] += Number(!hit);
        scores[1] += Number(r2 <= 1 !== hit);
        for (let a = 0; a < 3; a++) {
          const t = p[a],
            d2 = Math.max(0, r2 - t * t);
          scores[2 + a] += Number(d2 <= 1 !== hit);
          scores[5 + a] += Number(4 * d2 <= (1 - t) ** 2 !== hit);
          scores[8 + a] += Number(4 * d2 <= (1 + t) ** 2 !== hit);
          scores[11 + a] += Number(t * t + (4 * Math.sqrt(d2) - 3) ** 2 <= 1 !== hit);
        }
      }
  return { ...describe(scores.indexOf(Math.min(...scores))), center, size: extent };
}

export function fitRegions(masks, size, limit, precision) {
  // Intersect three extruded silhouettes. The scratch grid stays local to the encoder.
  const cells = new Uint8Array(grid ** 3);
  const root = empty();
  for (let z = 0; z < grid; z++)
    for (let y = 0; y < grid; y++)
      for (let x = 0; x < grid; x++) {
        if (!masks[0][y * grid + x] || !masks[1][z * grid + y] || !masks[2][x * grid + z]) continue;
        cells[offset(x, y, z)] = 1;
        include(root, [x, y, z], [x + 1, y + 1, z + 1]);
      }
  if (root.hi[0] === 0) return pack([{ type: "box", size }]);
  const regions = [root];
  while (regions.length < limit) {
    let best;
    for (const region of regions) {
      if (!("split" in region)) region.split = bestSplit(cells, region);
      if (region.split && region.split.gain > (best?.gain ?? volume(root) * 0.01))
        best = { region, ...region.split };
    }
    if (!best) break;
    regions.splice(regions.indexOf(best.region), 1, best.left, best.right);
  }
  return pack(
    regions.map((r) => chooseShape(cells, r, size)),
    { precision }
  );
}
