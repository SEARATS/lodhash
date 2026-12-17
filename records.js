import { alphabet, single, precisionOf, isAssembly, parse, version } from "./format.js";
import { describe, shapeId, primitiveMesh } from "./primitives.js";
import { readChart, uvMarker, projectUVs } from "./uv.js";

function vector(v) {
  if (!v || v.length !== 3 || !Array.from(v).every((x) => Number.isFinite(x)))
    throw new RangeError("Invalid placement");
  return Array.from(v);
}

function inline(hash) {
  if (typeof hash !== "string" || hash.length > 79 || !/^L2[\w-]{3,}$/.test(hash))
    throw new RangeError("Invalid inline hash");
  const base = hash.startsWith(uvMarker) ? readChart(hash).base : hash;
  if (isAssembly(base) || base.startsWith(uvMarker))
    throw new RangeError("Nested assemblies are not supported");
  return hash.slice(2);
}

function record(part) {
  const center = vector(part.center ?? [0, 0, 0]);
  const tag = part.type === "ref" || part.type === "inline" ? undefined : shapeId(part);
  const size = vector(part.size ?? [1, 1, 1]);
  const normal = tag >= 15 ? (tag - 15) % 3 : -1;
  if (size.some((s, i) => s < 0 || (s === 0 && i !== normal)))
    throw new RangeError("Invalid extent");
  if (normal >= 0) size[normal] = 0;
  if (part.type === "ref") {
    if (!Number.isInteger(part.id) || part.id < 0 || part.id > 47)
      throw new RangeError("Expected local ID 0–47");
    return { id: part.id, center, size };
  }
  if (part.type === "inline") return { payload: inline(part.hash), center, size };
  return { tag, center, size };
}

// Snap both ends to the same lattice so adjacent parts share boundaries.
// If rounding consumes a narrow span, keep the nearest whole cell.
function boundsCode(part, center, span, bits) {
  const levels = 2 ** bits - 1;
  let word = 0;
  for (let i = 0; i < 3; i++) {
    const mid = ((part.center[i] - center[i]) / span + 0.5) * levels;
    const radius = ((part.size[i] / span) * levels) / 2;
    let lo = Math.max(0, Math.round(mid - radius)),
      hi = Math.min(levels, Math.round(mid + radius));
    if (part.size[i] > 0 && hi === lo) {
      lo = Math.max(0, Math.min(levels - 1, Math.floor(mid)));
      hi = lo + 1;
    }
    word = (word * (levels + 1) + lo) * (levels + 1) + hi;
  }
  // At most 36 bits. Arithmetic avoids JS's 32-bit shift truncation.
  let code = "";
  for (let i = 0; i < bits; i++) {
    code = alphabet[word % 64] + code;
    word = Math.floor(word / 64);
  }
  return code;
}

function readBounds(symbols, bits, tag) {
  const levels = 2 ** bits - 1;
  let word = symbols.reduce((n, s) => n * 64 + s, 0);
  const center = [],
    size = [];
  const normal = tag >= 15 && tag <= 23 ? (tag - 15) % 3 : -1;
  for (let i = 2; i >= 0; i--) {
    const hi = word % (levels + 1);
    word = Math.floor(word / (levels + 1));
    const lo = word % (levels + 1);
    word = Math.floor(word / (levels + 1));
    if (i === normal ? hi !== lo : hi <= lo) throw new RangeError("Invalid bounds");
    center[i] = (lo + hi) / (2 * levels) - 0.5;
    size[i] = (hi - lo) / levels;
  }
  return { center, size };
}

export function pack(parts, options = {}) {
  const precision = precisionOf(options.precision);
  if (!Array.isArray(parts) || !parts.length || parts.length > 10)
    throw new RangeError("Expected 1 to 10 parts");
  const shapes = parts.map(record);
  if (shapes.length === 1 && shapes[0].tag !== undefined)
    return single(shapes[0].tag, shapes[0].size);
  const mins = [0, 1, 2].map((a) => Math.min(...shapes.map((p) => p.center[a] - p.size[a] / 2)));
  const maxs = [0, 1, 2].map((a) => Math.max(...shapes.map((p) => p.center[a] + p.size[a] / 2)));
  const span = Math.max(...maxs.map((v, a) => v - mins[a]));
  if (!Number.isFinite(span) || span <= 0) throw new RangeError("Invalid assembly bounds");
  const center = mins.map((v, a) => v + (maxs[a] - v) / 2);
  // Preserve existing hashes for assemblies in the original vocabulary.
  const legacy = precision === 6 && !shapes.some((p) => p.tag >= 14);
  const records = shapes.map((p) => {
    if (legacy) {
      const coords = p.center.map((v, a) =>
        Math.max(0, Math.min(62, Math.round(31 + 62 * ((v - center[a]) / span))))
      );
      const sizes = p.size.map((v) => Math.min(63, Math.max(1, Math.round(63 * (v / span)))));
      const tag = p.payload ? 14 + (p.payload.length >> 6) : p.tag ?? 16 + p.id;
      return (
        [tag, ...coords, ...sizes].map((s) => alphabet[s]).join("") +
        (p.payload ? alphabet[p.payload.length & 63] + p.payload : "")
      );
    }
    const code = boundsCode(p, center, span, precision);
    if (p.payload)
      return (
        alphabet[24 + (p.payload.length >> 6)] + code + alphabet[p.payload.length & 63] + p.payload
      );
    if (p.id !== undefined)
      return p.id < 37 ? alphabet[26 + p.id] + code : "_" + code + alphabet[p.id];
    return alphabet[p.tag] + code;
  });
  const hash = version + (legacy ? "_" : alphabet[10 + precision]) + records.sort().join("");
  if (hash.length > 256) throw new RangeError("Assembly exceeds 256 characters");
  return hash;
}

function legacyBounds(symbols) {
  const center = symbols.slice(0, 3).map((x) => (x - 31) / 62);
  const size = symbols.slice(3).map((x) => x / 63);
  if (center.some((x) => x > 0.5) || size.includes(0)) throw new RangeError("Invalid placement");
  return { center, size };
}

export function unpack(hash) {
  const data = parse(hash);
  if (!data.parts) {
    if (data.weights) throw new RangeError("Expected a part or assembly");
    return [{ ...describe(data.shape), center: [0, 0, 0], size: data.size }];
  }
  const bytes = data.parts;
  const width = data.precision ?? 6;
  const inlineTag = data.precision ? 24 : 14;
  const parts = [];
  let at = 0;
  while (at < bytes.length) {
    if (at + 1 + width > bytes.length || parts.length >= 10) throw new RangeError("Invalid record");
    const tag = bytes[at++];
    const symbols = bytes.slice(at, at + width);
    at += width;
    const placement = data.precision ? readBounds(symbols, width, tag) : legacyBounds(symbols);
    let part;
    if (tag < inlineTag) part = describe(tag);
    else if (data.precision && tag === 63) {
      const id = bytes[at++];
      if (!(id >= 37 && id <= 47)) throw new RangeError("Invalid local ID");
      part = { type: "ref", id };
    } else if (tag >= inlineTag + 2) part = { type: "ref", id: tag - inlineTag - 2 };
    else {
      const length = (tag - inlineTag) * 64 + bytes[at++];
      if (!length || at + length > bytes.length) throw new RangeError("Truncated inline record");
      const hash =
        version +
        bytes
          .slice(at, at + length)
          .map((x) => alphabet[x])
          .join("");
      inline(hash);
      part = { type: "inline", hash };
      at += length;
    }
    parts.push({ ...part, ...placement });
  }
  return parts;
}

// Local IDs have no network or filesystem semantics. Resolve each ID at most
// once per assembly, even if it is placed many times.
export async function assemble(parts, { detail = 24, load }, decode) {
  const cache = new Map();
  for (const part of parts) {
    if (part.type === "ref") {
      if (!cache.has(part.id)) {
        if (!load) throw new RangeError("Missing loader for part " + part.id);
        cache.set(part.id, await load(part.id));
      }
    } else if (part.type === "inline") {
      if (!cache.has(part.hash)) cache.set(part.hash, await decode(part.hash, { detail }));
    }
  }
  return place(parts, detail, cache);
}

// Self-contained cosine profiles can use the same placement path synchronously.
export function place(parts, detail, cache) {
  const placed = [];
  let coordinates = 0,
    indexCount = 0;
  for (const part of parts) {
    const mesh =
      part.type === "ref"
        ? cache.get(part.id)
        : part.type === "inline"
        ? cache.get(part.hash)
        : primitiveMesh([{ ...part, center: [0, 0, 0], size: [1, 1, 1] }], detail);
    const length = mesh?.positions?.length;
    const count = mesh?.indices?.length ?? length / 3;
    if (
      (mesh?.topology ?? "triangles") !== "triangles" ||
      !Number.isSafeInteger(length) ||
      length < 9 ||
      length % 3 ||
      !Number.isSafeInteger(count) ||
      count < 3 ||
      count % 3 ||
      (mesh.uvs && mesh.uvs.length !== (length / 3) * 2)
    )
      throw new RangeError("Expected a triangle mesh for each part");
    coordinates += length;
    indexCount += count;
    if (coordinates > 3000000 || indexCount > 6000000)
      throw new RangeError("Assembly is too large");
    placed.push({ mesh, part, count });
  }
  const positions = new Float32Array(coordinates);
  const indices = new Uint32Array(indexCount);
  const textured = placed.filter((p) => p.mesh.uvs);
  const uvs = textured.length ? new Float32Array((coordinates / 3) * 2) : undefined;
  const ranges = [];
  let base = 0,
    at = 0;
  for (const { mesh, part, count } of placed) {
    const p = mesh.positions;
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i++) {
      const a = i % 3;
      if (!Number.isFinite(p[i])) throw new RangeError("Invalid vertex");
      lo[a] = Math.min(lo[a], p[i]);
      hi[a] = Math.max(hi[a], p[i]);
    }
    for (let i = 0; i < p.length; i++) {
      const a = i % 3;
      const t = lo[a] === hi[a] ? 0 : (p[i] - lo[a]) / (hi[a] - lo[a]) - 0.5;
      positions[base * 3 + i] = part.center[a] + t * part.size[a];
    }
    if (uvs) {
      const spans = part.size.map((s, i) => (hi[i] === lo[i] ? 0 : s));
      const axes = [0, 1, 2].sort((a, b) => spans[b] - spans[a]);
      const uv = mesh.uvs ?? projectUVs(p, { axes, bounds: [0, 1, 0, 1] });
      uvs.set(uv, base * 2);
    }
    ranges.push({ start: at, count });
    for (let i = 0; i < count; i++) {
      const j = mesh.indices ? mesh.indices[i] : i;
      if (!Number.isInteger(j) || j < 0 || j >= p.length / 3)
        throw new RangeError("Invalid part index");
      indices[at++] = base + j;
    }
    base += p.length / 3;
  }
  if (uvs && !uvs.every(Number.isFinite)) throw new RangeError("Invalid part UVs");
  return {
    kind: "assembly",
    topology: "triangles",
    parts,
    ranges,
    positions,
    indices,
    ...(uvs ? { uvs, uvMode: "per-part" } : {}),
  };
}
