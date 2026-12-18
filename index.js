import { decimate, isDecimated, readDecimated } from "./decimate.js";
import { agreement, depthViews } from "./depth.js";
import { contour, isContour, peaks, readContour, sections } from "./contour.js";
import { fitRegions } from "./boxes.js";
import { marker, uvPacket, readPacked, tryPacked } from "./packed.js";
import { parse, header, single, precisionOf, isAssembly } from "./format.js";
import { grid, spectrum, reconstruct } from "./spectrum.js";
import { fit, fitFlat, primitiveMesh } from "./primitives.js";
import { assemble, place, pack, unpack } from "./records.js";
import { chart, readChart, projectUVs, uvMarker } from "./uv.js";
export { pack, unpack, pack as encodePrimitives };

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

function projectMesh({ positions, indices }, size) {
  const views = Array.from({ length: 3 }, () => new Uint8Array(grid * grid));
  const p = new Float64Array(9);
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 9; j++) {
      const a = j % 3;
      const x = positions[indices[i + Math.floor(j / 3)] * 3 + a];
      p[j] = grid * Math.max(0, Math.min(1, x / size[a] + 0.5));
    }
    for (let a = 0; a < 3; a++) project(p, a, (a + 1) % 3, grid, grid, views[a], 0);
  }
  return views;
}

// Compare at a fixed detail so changing tessellation in the viewer cannot
// change the selected hash. The source masks already use a unit box.
const unit = [1, 1, 1];
const primitiveViews = new Map();
const solidIds = Array.from({ length: 15 }, (_, i) => i);

function overlap(masks, views) {
  let intersection = 0,
    union = 0;
  for (let a = 0; a < 3; a++) {
    const source = masks[a],
      candidate = views[a];
    for (let i = 0; i < source.length; i++) {
      intersection += source[i] & candidate[i];
      union += source[i] | candidate[i];
    }
  }
  return union ? intersection / union : 0;
}

function compareFits(masks, size, bands, flatAxis) {
  const hash = spectrum(masks, size, bands);
  const profile = parse(hash);
  const cosine = {
    hash,
    overlap: overlap(masks, projectMesh(reconstruct({ ...profile, size: unit }, 24), unit)),
  };
  let primitive;
  // Axis and flip are part of the ID. A grid has the same outline as a plane.
  const candidates = flatAxis === -1 ? solidIds : [15 + flatAxis, 21 + flatAxis];
  for (const id of candidates) {
    if (!primitiveViews.has(id)) {
      const dimensions = unit.map((v, i) => (i === flatAxis ? 0 : v));
      const mesh = decodePreview(single(id, dimensions));
      primitiveViews.set(id, projectMesh(mesh, unit));
    }
    const score = overlap(masks, primitiveViews.get(id));
    if (!primitive || score > primitive.overlap)
      primitive = { hash: single(id, size), overlap: score };
  }
  const winner = primitive.overlap > cosine.overlap ? "primitive" : "cosine";
  return { cosine, primitive, winner };
}

// Evaluate the actual decoded geometry in the input coordinate frame. Depth
// views retain front and back distances as well as silhouette coverage.
function fitSurfaces(result, source, size, budget, allowMirror, rankPreview) {
  const views = depthViews(source, size);
  const score = hash => agreement(views, depthViews(decodePreview(hash), size));
  for (const fit of [result.cosine, result.primitive]) Object.assign(fit, score(fit.hash));
  result.winner = result.primitive.score > result.cosine.score ? "primitive" : "cosine";
  if (!rankPreview && result[result.winner].score === 1) return;

  let flags = 0;
  if (allowMirror) {
    for (let i = 0; i < 3; i++)
      if (agreement(views, views, i).score >= 0.88) flags |= 1 << i;
  }
  // A small size preference breaks near ties without forcing approximate
  // symmetry onto a mesh whose asymmetric details matter.
  const extras = [undefined, ...peaks(views)];
  const seen = new Set();
  const rank = fit => fit.score - fit.hash.length * 0.00008;
  const contours = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const trim of [0, 0.08]) {
      const rows = sections(views, axis, trim);
      for (const mask of flags ? [0, flags] : [0]) {
        for (const peak of extras) {
          for (const hash of contour(rows, size, axis, mask, budget, peak)) {
            if (seen.has(hash)) continue;
            seen.add(hash);
            const fit = { hash, ...score(hash), symmetry: mask };
            contours.push(fit);
          }
        }
      }
    }
  }
  // Only run expensive caller-supplied metrics on the best few contours.
  // A custom rank replaces the size preference as well as the depth score.
  contours.sort((a, b) => rank(b) - rank(a));
  if (!rankPreview) {
    result.decimated = contours[0];
    if (rank(result.decimated) > rank(result[result.winner])) result.winner = "decimated";
    return;
  }
  function evaluate({ hash, overlap, score }) {
    const value = rankPreview({ hash, overlap, score });
    if (!Number.isFinite(value)) throw new RangeError("Expected a finite preview rank");
    return value;
  }
  const cosine = evaluate(result.cosine), primitive = evaluate(result.primitive);
  result.winner = primitive > cosine ? "primitive" : "cosine";
  let best = -Infinity;
  for (const fit of contours.slice(0, 4)) {
    const value = evaluate(fit);
    if (value > best) {
      best = value;
      result.decimated = fit;
    }
  }
  if (best > Math.max(cosine, primitive)) result.winner = "decimated";
}

// All candidates are self-contained previews, including the optional UV chart.
export function comparePreview(positions, options = {}) {
  const result = encodeInput(positions, { ...options, strategy: "auto" }, true, true);
  if (options.uvs !== undefined)
    for (const candidate of [result.cosine, result.primitive, result.decimated].filter(Boolean))
      candidate.hash = chart(candidate.hash, positions, options.indices, options.uvs);
  return result;
}

// Score the actual quantized placements in three views. Trials often move
// a single part, so rasterize each distinct placement just once per fit.
function silhouetteScore(masks, size) {
  const cache = new Map();
  function coverage(part) {
    const key = JSON.stringify(part);
    if (cache.has(key)) return cache.get(key);
    const profiles = new Map();
    if (part.type === "inline") profiles.set(part.hash, reconstruct(parse(part.hash), 12));
    const { positions, indices } = place([part], 12, profiles);
    const views = projectMesh({ positions, indices }, size);
    cache.set(key, views);
    return views;
  }
  return (hash) => {
    const parts = unpack(hash).map(coverage);
    let error = 0;
    for (let a = 0; a < 3; a++) {
      for (let i = 0; i < grid * grid; i++) {
        let hit = 0;
        for (const views of parts) hit |= views[a][i];
        error += hit ^ masks[a][i];
      }
    }
    return error;
  };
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
function fitParts(mask, axis, positions, indices, count, origin, length, budget, precision) {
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
  if (groups.length < 2 || groups.length > 10 || 3 + (1 + precision) * groups.length >= budget)
    return;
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
    if (!hash) return;
    const [primitive] = unpack(hash);
    parts.push({ ...primitive, center: b.min.map((v, i) => v + b.span[i] / 2), size: b.span });
  }
  return pack(parts, { precision });
}

export async function encode(positions, options = {}) {
  const preview = encodePreview(positions, options);
  if (options.previewOnly || preview.length === 5) return preview;
  const packed = await tryPacked(positions, options, preview.length);
  return packed && packed.length < preview.length ? packed : preview;
}

export function encodePreview(positions, options = {}) {
  const hash = encodeInput(positions, options, true);
  return options.uvs === undefined ? hash : chart(hash, positions, options.indices, options.uvs);
}

function encodeInput(
  positions,
  { indices, topology = "triangles", bands = 6, strategy = "auto", maxParts = 3, precision: bits, maxChars, uvs, symmetry = true, rankPreview },
  split,
  compare = false
) {
  const precision = precisionOf(bits);
  if (maxChars !== undefined && (strategy !== "auto" || !Number.isInteger(maxChars) || maxChars < 64 || maxChars > 256))
    throw new RangeError("Expected an automatic preview budget of 64 to 256 characters");
  if (
    !["auto", "primitives", "hybrid"].includes(strategy) ||
    !Number.isInteger(maxParts) ||
    maxParts < 1 ||
    maxParts > 10
  )
    throw new RangeError("Expected auto, hybrid or primitives with 1 to 10 parts");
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
  const triangles = maxChars && arity >= 3 ? [] : undefined;
  function draw(i, j = i, k = j) {
    if (triangles) triangles.push(indices ? indices[i] : i, indices ? indices[j] : j, indices ? indices[k] : k);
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
  if (strategy === "auto" && split) {
    const flatAxis = span.filter((x) => x === 0).length === 1 ? span.indexOf(0) : -1;
    const budget = maxChars === undefined ? undefined : maxChars - (uvs === undefined ? 0 : 6);
    const result = compareFits(masks, size, budget ? Math.min(bands, Math.floor((budget - 6) / 4)) : bands, flatAxis);
    if (triangles && flatAxis === -1) {
      const centered = Float32Array.from(positions, (x, i) =>
        (x - min[i % 3] - span[i % 3] / 2) / longest);
      fitSurfaces(result, { positions: centered, indices: triangles }, size, budget, symmetry, rankPreview);
    } else if (budget && flatAxis === -1 && (compare || result[result.winner].overlap < 1)) {
      for (let axis = 0; axis < 3; axis++) {
        const hash = decimate(masks, size, axis, Math.min(budget, uvs === undefined ? 128 : 122));
        const score = overlap(masks, projectMesh(readDecimated(hash, true), unit));
        const best = result.decimated;
        if (!best || score > best.overlap || (score === best.overlap && hash.length < best.hash.length))
          result.decimated = { hash, overlap: score };
      }
      if (result.decimated.overlap > result[result.winner].overlap) result.winner = "decimated";
    }
    return compare ? result : result[result.winner].hash;
  }
  if (strategy !== "auto" && span.filter((x) => x === 0).length === 1) {
    const normal = span.indexOf(0);
    const flat = fitFlat(masks[(normal + 1) % 3]);
    if (flat) return pack([{ type: flat, axis: "xyz"[normal], size }]);
  }
  const shape = fit(masks);
  if (shape !== undefined) return header(6 + shape, size);
  if (!split) return;
  if (strategy === "hybrid")
    return fitRegions(masks, size, maxParts, precision, {
      bands,
      score: silhouetteScore(masks, size),
    });
  const hash = fitRegions(masks, size, maxParts, precision);
  if (topology === "triangles" && size.includes(1)) {
    const axis = size.indexOf(1);
    return (
      fitParts(
        masks[axis],
        axis,
        positions,
        indices,
        count,
        min[axis],
        longest,
        4 + (1 + precision) * maxParts,
        precision
      ) ?? hash
    );
  }
  return hash;
}

function detailOf({ detail = 24 }) {
  if (!Number.isInteger(detail) || detail < 8 || detail > 64)
    throw new RangeError("Expected detail from 8 to 64");
  return detail;
}

export async function decode(hash, options = {}) {
  const detail = detailOf(options);
  if (typeof hash === "string") {
    if (hash.startsWith(marker) || hash.startsWith(uvPacket)) return readPacked(hash, layouts);
    if (isAssembly(hash)) {
      const parts = unpack(hash);
      if (parts.some((p) => p.type === "ref" || p.type === "inline"))
        return assemble(parts, options, decode);
      return { kind: "primitives", topology: "triangles", parts, ...primitiveMesh(parts, detail) };
    }
  }
  return decodePreview(hash, options);
}

export function decodePreview(hash, options = {}) {
  const detail = detailOf(options);
  if (typeof hash === "string" && hash.startsWith(uvMarker)) {
    const map = readChart(hash);
    const mesh = decodePreview(map.base, options);
    return { ...mesh, uvs: projectUVs(mesh.positions, map), uvMode: "projected" };
  }
  if (isContour(hash))
    return { kind: "decimated", topology: "triangles", ...readContour(hash) };
  if (isDecimated(hash))
    return { kind: "decimated", topology: "triangles", ...readDecimated(hash) };
  const data = parse(hash);
  if (data.weights)
    return { kind: "spectrum", topology: "triangles", ...reconstruct(data, detail) };
  const parts = unpack(hash);
  if (parts.some((p) => p.type === "ref")) throw new RangeError("Use decode for local parts");
  const profiles = new Map();
  for (const part of parts) {
    if (part.type !== "inline" || profiles.has(part.hash)) continue;
    const profile = parse(part.hash);
    if (!profile.weights) throw new RangeError("Use decode for mixed assemblies");
    profiles.set(part.hash, reconstruct(profile, detail));
  }
  if (profiles.size) return place(parts, detail, profiles);
  return { kind: "primitives", topology: "triangles", parts, ...primitiveMesh(parts, detail) };
}
