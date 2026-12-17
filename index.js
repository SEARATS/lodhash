import { marker, readPacked, tryPacked } from "./packed.js";
import { parse, header } from "./format.js";
import { grid, spectrum, reconstruct } from "./spectrum.js";
import { fit, primitiveMesh, unpackParts, encodePrimitives } from "./primitives.js";
export { encodePrimitives };

function bounds(positions, indices, count) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    const vertex = indices ? indices[i] : i;
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= positions.length / 3) {
      throw new RangeError("Invalid vertex index");
    }
    for (let axis = 0; axis < 3; axis++) {
      const v = positions[3 * vertex + axis];
      if (!Number.isFinite(v)) throw new RangeError("Expected finite XYZ coordinates");
      min[axis] = Math.min(min[axis], v);
      max[axis] = Math.max(max[axis], v);
    }
  }
  const span = max.map((v, axis) => v - min[axis]);
  const longest = Math.max(...span);
  if (!Number.isFinite(longest)) throw new RangeError("Invalid mesh extent");
  return { min, span, longest: longest || 1 };
}

// Clip the projected triangle to each row. Its intersection with a row is
// convex, so one contiguous fill covers it, even for edge-on triangles.
function project(p, u, v, width, height, bits, offset) {
  const low = Math.min(p[v], p[v + 3], p[v + 6]);
  const high = Math.max(p[v], p[v + 3], p[v + 6]);
  const first = Math.min(height - 1, Math.floor(low));
  const end = Math.max(first + 1, Math.ceil(high));
  for (let row = first; row < end; row++) {
    let left = Infinity;
    let right = -Infinity;
    for (let i = 0; i < 9; i += 3) {
      let a = i,
        b = (i + 3) % 9;
      // Always interpolate from the lower endpoint, regardless of winding.
      if (p[a + v] > p[b + v]) [a, b] = [b, a];
      const y0 = p[a + v],
        y1 = p[b + v];
      if (y1 < row || y0 > row + 1) continue;
      const x0 = p[a + u],
        x1 = p[b + u];
      const dx = x1 - x0,
        dy = y1 - y0;
      const enter = y0 >= row ? x0 : x0 + dx * ((row - y0) / dy);
      const exit = y1 <= row + 1 ? x1 : x0 + dx * ((row + 1 - y0) / dy);
      left = Math.min(left, enter, exit);
      right = Math.max(right, enter, exit);
    }
    const base = offset + row * width;
    const start = Math.min(width - 1, Math.max(0, Math.floor(left)));
    const stop = Math.min(width, Math.max(start + 1, Math.ceil(right)));
    bits.fill(1, base + start, base + stop);
  }
}

const layouts = {
  points: [1, 1],
  lines: [2, 2],
  "line-strip": [2, 1],
  "line-loop": [2, 1],
  triangles: [3, 3],
  "triangle-strip": [3, 1],
  "triangle-fan": [3, 1],
  quads: [4, 4],
};

// Try to split on empty slabs along the longest axis. Only use the
// assembly when every isolated part fits a primitive and the hash shrinks.
function fitParts(mask, axis, positions, indices, count, origin, length, budget) {
  const groups = [];
  let inPart = false;
  for (let x = 0; x < grid; x++) {
    let filled = false;
    for (let y = 0; y < grid; y++)
      if (mask[y * grid + x]) {
        filled = true;
        break;
      }
    if (filled && !inPart) groups.push({ start: x, indices: [] });
    inPart = filled;
  }
  if (groups.length < 2 || groups.length > 10 || 3 + 7 * groups.length >= budget) return;
  for (let i = 0; i < count; i++) {
    const vertex = indices ? indices[i] : i;
    const x = ((positions[3 * vertex + axis] - origin) / length) * grid;
    let j = groups.length - 1;
    while (j && groups[j].start > x) j--;
    groups[j].indices.push(vertex);
  }
  const parts = [];
  for (const group of groups) {
    if (!group.indices.length || group.indices.length % 3) return;
    const b = bounds(positions, group.indices, group.indices.length);
    if (b.span.some((s) => s === 0)) return;
    const hash = encodeInput(positions, { indices: group.indices }, false);
    const data = parse(hash);
    if (data.shape === undefined) return;
    const [primitive] = unpackParts(data);
    parts.push({ ...primitive, center: b.min.map((v, i) => v + b.span[i] / 2), size: b.span });
  }
  return encodePrimitives(parts);
}

export async function encode(positions, options = {}) {
  const preview = encodePreview(positions, options);
  if (options.previewOnly || preview.length === 5) return preview;
  const packed = await tryPacked(positions, options, preview.length);
  return packed && packed.length < preview.length ? packed : preview;
}

export function encodePreview(positions, options = {}) {
  return encodeInput(positions, options, true);
}

function encodeInput(positions, { indices, topology = "triangles", bands = 6 }, split) {
  if (!Number.isInteger(bands) || bands < 3 || bands > 16)
    throw new RangeError("Expected 3 to 16 bands");
  if (!Object.hasOwn(layouts, topology)) throw new RangeError("Invalid topology");
  const [arity, step] = layouts[topology];
  const count = indices === undefined ? positions?.length / 3 : indices?.length;
  if (
    !Number.isSafeInteger(positions?.length) ||
    positions.length <= 0 ||
    positions.length % 3 ||
    !Number.isSafeInteger(count) ||
    count < arity ||
    (count - arity) % step
  )
    throw new RangeError("Incomplete geometry");
  const { min, span, longest } = bounds(positions, indices, count);
  const size = span.map((x) => Math.max(1 / 63, x / longest));
  const masks = Array.from({ length: 3 }, () => new Uint8Array(grid * grid));
  const p = new Float64Array(9);
  function draw(i, j = i, k = j) {
    const order = [i, j, k];
    for (let t = 0; t < 3; t++) {
      const index = indices ? indices[order[t]] : order[t];
      for (let a = 0; a < 3; a++) {
        const value = positions[3 * index + a];
        p[3 * t + a] = span[a] ? ((value - min[a]) / span[a]) * grid : grid / 2;
      }
    }
    for (let a = 0; a < 3; a++) project(p, a, (a + 1) % 3, grid, grid, masks[a], 0);
  }
  for (let i = 0; i <= count - arity; i += step) {
    if (arity === 1) draw(i);
    else if (arity === 2) draw(i, i + 1);
    else {
      draw(topology === "triangle-fan" ? 0 : i, i + 1, i + 2);
      if (arity === 4) draw(i, i + 2, i + 3);
    }
  }
  if (topology === "line-loop") draw(count - 1, 0);
  const shape = fit(masks);
  if (shape !== undefined) return header(6 + shape, size);
  const hash = spectrum(masks, size, bands);
  if (split && topology === "triangles") {
    const axis = size.indexOf(1);
    return (
      fitParts(masks[axis], axis, positions, indices, count, min[axis], longest, hash.length) ??
      hash
    );
  }
  return hash;
}

export async function decode(hash, options = {}) {
  if (typeof hash === "string" && hash.startsWith(marker)) return readPacked(hash, layouts);
  return decodePreview(hash, options);
}

export function decodePreview(hash, { detail = 24 } = {}) {
  if (!Number.isInteger(detail) || detail < 8 || detail > 64)
    throw new RangeError("Expected detail from 8 to 64");
  const data = parse(hash);
  if (data.weights)
    return { kind: "spectrum", topology: "triangles", ...reconstruct(data, detail) };
  const parts = unpackParts(data);
  return { kind: "primitives", topology: "triangles", parts, ...primitiveMesh(parts, detail) };
}
