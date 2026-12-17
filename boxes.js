import { grid, spectrum } from "./spectrum.js";
import { pack, unpack } from "./records.js";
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

// Resample the main region to a unit cube. The outer record already
// carries all three extents, so the profile may run along any axis.
function localViews(cells, { lo, hi }) {
  const masks = axes.map(() => new Uint8Array(grid * grid));
  const map = axes.map((a) =>
    Array.from({ length: grid }, (_, i) => lo[a] + Math.floor(((i + 0.5) * (hi[a] - lo[a])) / grid))
  );
  for (let z = 0; z < grid; z++)
    for (let y = 0; y < grid; y++)
      for (let x = 0; x < grid; x++) {
        if (!cells[offset(map[0][x], map[1][y], map[2][z])]) continue;
        masks[0][y * grid + x] = masks[1][z * grid + y] = masks[2][x * grid + z] = 1;
      }
  return masks;
}

function hybridCandidates(cells, regions, size, precision, { bands, score }, best) {
  const main = regions.reduce((a, b) => (volume(a) >= volume(b) ? a : b));
  const parts = regions.map((r) => (r.part ??= chooseShape(cells, r, size)));
  const views = localViews(cells, main);
  for (const axis of axes) {
    const hash = spectrum(views, [1, 1, 1], bands, axis);
    const body = { type: "inline", hash, center: main.part.center, size: main.part.size };
    const candidate = pack(
      parts.map((p) => (p === main.part ? body : p)),
      { precision }
    );
    const error = score(candidate);
    if (
      !best ||
      error < best.error ||
      (error === best.error && candidate.length < best.hash.length)
    )
      best = { error, hash: candidate };
  }
  return best;
}

// Refine the chosen assembly on the placement grid. Each trial includes
// the other parts, so we can extend a shape into a visible gap.
function refine(best, precision, score) {
  const parts = unpack(best.hash);
  const step = 1 / (2 ** precision - 1);
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].type === "inline") continue;
    function consider(part) {
      const trial = parts.slice();
      trial[i] = part;
      const hash = pack(trial, { precision });
      const error = score(hash);
      if (error < best.error) {
        best = { hash, error };
        parts[i] = part;
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let id = 0; id < 14; id++) {
        consider({ ...describe(id), center: parts[i].center, size: parts[i].size });
      }
      for (const a of axes)
        for (const end of [-1, 1]) {
          const before = parts[i];
          for (const delta of [-step, step]) {
            const center = before.center.slice(),
              size = before.size.slice();
            center[a] += (end * delta) / 2;
            size[a] += delta;
            if (size[a] >= step * 0.99 && Math.abs(center[a]) + size[a] / 2 <= 0.500001)
              consider({ ...before, center, size });
          }
        }
    }
  }
  return best.hash;
}

export function fitRegions(masks, size, limit, precision, hybrid) {
  let winner;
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
    if (hybrid) winner = hybridCandidates(cells, regions, size, precision, hybrid, winner);
  }
  if (hybrid)
    return winner ? refine(winner, precision, hybrid.score) : spectrum(masks, size, hybrid.bands);
  return pack(
    regions.map((r) => chooseShape(cells, r, size)),
    { precision }
  );
}
