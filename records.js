import { alphabet, header, parse, version } from "./format.js";
import { describe, shapeId, primitiveMesh } from "./primitives.js";
import { readChart, uvMarker, projectUVs } from "./uv.js";

function vector(v, positive) {
  if (
    !v ||
    v.length !== 3 ||
    !Array.from(v).every((x) => Number.isFinite(x) && (!positive || x > 0))
  )
    throw new RangeError("Invalid placement");
  return Array.from(v);
}

function inline(hash) {
  if (typeof hash !== "string" || hash.length > 79 || !/^L2[\w-]{3,}$/.test(hash))
    throw new RangeError("Invalid inline hash");
  const base = hash.startsWith(uvMarker) ? readChart(hash).base : hash;
  if (base.startsWith("L2_") || base.startsWith(uvMarker))
    throw new RangeError("Nested assemblies are not supported");
  return hash.slice(2);
}

function record(part) {
  const center = vector(part.center ?? [0, 0, 0], false);
  const size = vector(part.size ?? [1, 1, 1], true);
  if (part.type === "ref") {
    if (!Number.isInteger(part.id) || part.id < 0 || part.id > 47)
      throw new RangeError("Expected local ID 0–47");
    return { tag: 16 + part.id, center, size };
  }
  if (part.type === "inline") {
    const payload = inline(part.hash);
    return {
      tag: 14 + (payload.length >> 6),
      center,
      size,
      extra: alphabet[payload.length & 63] + payload,
    };
  }
  return { tag: shapeId(part), center, size };
}

export function pack(parts) {
  if (!Array.isArray(parts) || !parts.length || parts.length > 10)
    throw new RangeError("Expected 1 to 10 parts");
  const shapes = parts.map(record);
  if (shapes.length === 1 && shapes[0].tag < 14) return header(6 + shapes[0].tag, shapes[0].size);
  const mins = [0, 1, 2].map((a) => Math.min(...shapes.map((p) => p.center[a] - p.size[a] / 2)));
  const maxs = [0, 1, 2].map((a) => Math.max(...shapes.map((p) => p.center[a] + p.size[a] / 2)));
  const span = Math.max(...maxs.map((v, a) => v - mins[a]));
  if (!Number.isFinite(span) || span <= 0) throw new RangeError("Invalid assembly bounds");
  const center = mins.map((v, a) => v + (maxs[a] - v) / 2);
  const records = shapes.map((p) => {
    const coords = p.center.map((v, a) =>
      Math.max(0, Math.min(62, Math.round(31 + 62 * ((v - center[a]) / span))))
    );
    const sizes = p.size.map((v) => Math.min(63, Math.max(1, Math.round(63 * (v / span)))));
    return [p.tag, ...coords, ...sizes].map((i) => alphabet[i]).join("") + (p.extra ?? "");
  });
  const hash = version + "_" + records.sort().join("");
  if (hash.length > 256) throw new RangeError("Assembly exceeds 256 characters");
  return hash;
}

export function unpack(hash) {
  const data = parse(hash);
  if (!data.parts) {
    if (data.weights) throw new RangeError("Expected a part or assembly");
    return [{ ...describe(data.shape), center: [0, 0, 0], size: data.size }];
  }
  const bytes = data.parts;
  const parts = [];
  let at = 0;
  while (at < bytes.length) {
    if (at + 7 > bytes.length || parts.length >= 10) throw new RangeError("Invalid record");
    const tag = bytes[at++];
    const center = bytes.slice(at, at + 3).map((x) => (x - 31) / 62);
    const size = bytes.slice(at + 3, at + 6).map((x) => x / 63);
    at += 6;
    if (center.some((x) => x > 0.5) || size.includes(0)) throw new RangeError("Invalid placement");
    let part;
    if (tag < 14) part = describe(tag);
    else if (tag >= 16) part = { type: "ref", id: tag - 16 };
    else {
      const length = (tag - 14) * 64 + bytes[at++];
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
    parts.push({ ...part, center, size });
  }
  return parts;
}

// Local IDs have no network or filesystem semantics. Resolve each ID at most
// once per assembly, even if it is placed many times.
export async function assemble(parts, { detail = 24, load }, decode) {
  const cache = new Map();
  const placed = [];
  let coordinates = 0,
    indexCount = 0;
  for (const part of parts) {
    let mesh;
    if (part.type === "ref") {
      if (!cache.has(part.id)) {
        if (!load) throw new RangeError("Missing loader for part " + part.id);
        cache.set(part.id, await load(part.id));
      }
      mesh = cache.get(part.id);
    } else if (part.type === "inline") {
      if (!cache.has(part.hash)) cache.set(part.hash, await decode(part.hash, { detail }));
      mesh = cache.get(part.hash);
    } else mesh = primitiveMesh([{ ...part, center: [0, 0, 0], size: [1, 1, 1] }], detail);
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
