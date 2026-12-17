// A dedicated header terminates preview decoding before aspect or curve data.
export const marker = "L28";
export const uvPacket = "L29";
const topologies = [
  "triangles",
  "triangle-strip",
  "triangle-fan",
  "quads",
  "points",
  "lines",
  "line-strip",
  "line-loop",
];
function stringify(bytes, prefix = marker) {
  return (
    prefix +
    btoa(String.fromCharCode(...bytes))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "")
  );
}
const maxBytes = 1 << 20;
const xyzBytes = [1, 4, 8];
const indexBytes = [0, 1, 2, 4];

async function transform(bytes, stream, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

export async function tryPacked(positions, { indices, uvs, topology = "triangles" }, length) {
  // The header, flags and base64 expansion all count toward the strict limit.
  const budget = Math.floor(((length - marker.length - 1) * 3) / 4) - 1;
  const vertices = positions.length / 3;
  const elements = positions.length + (uvs?.length ?? 0);
  const indexType = !indices ? 0 : vertices <= 256 ? 1 : vertices <= 65536 ? 2 : 3;
  const indexSize = indexBytes[indexType];
  const overhead = indices ? 4 + indices.length * indexSize : 0;
  if (budget < 3 || elements + overhead > maxBytes) return null;

  // Use the narrowest exact coordinate type. No quantization in this branch.
  let type = 0;
  const channels = uvs ? [positions, uvs] : [positions];
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const value = channel[i];
      if (!Number.isFinite(value)) throw new RangeError("Invalid coordinate");
      if (Math.fround(value) !== value) type = 2;
      else if (
        type === 0 &&
        (!Number.isInteger(value) || value < -128 || value > 127 || Object.is(value, -0))
      )
        type = 1;
    }
  }
  const size = elements * xyzBytes[type] + overhead;
  if (size > maxBytes) return null;
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  if (indices) view.setUint32(0, vertices, true);
  let offset = indices ? 4 : 0;
  for (const channel of channels)
    for (let i = 0; i < channel.length; i++) {
      if (type === 0) view.setInt8(offset, channel[i]);
      if (type === 1) view.setFloat32(offset, channel[i], true);
      if (type === 2) view.setFloat64(offset, channel[i], true);
      offset += xyzBytes[type];
    }
  if (indices) {
    for (let i = 0; i < indices.length; i++) {
      if (indexSize === 1) view.setUint8(offset, indices[i]);
      if (indexSize === 2) view.setUint16(offset, indices[i], true);
      if (indexSize === 4) view.setUint32(offset, indices[i], true);
      offset += indexSize;
    }
  }

  const compressed = await transform(
    bytes,
    new CompressionStream("deflate-raw"),
    Math.min(budget, bytes.length - 1)
  );
  if (!compressed && bytes.length > budget) return null;
  const flags =
    type | (indexType << 2) | (topologies.indexOf(topology) << 4) | (compressed ? 128 : 0);
  return stringify([flags, ...(compressed ?? bytes)], uvs ? uvPacket : marker);
}

export async function readPacked(hash, layouts) {
  const withUV = hash.startsWith(uvPacket);
  const components = withUV ? 5 : 3;
  if (hash.length > (withUV ? 78 : 72) || !/^L2[89][\w-]+$/.test(hash))
    throw new RangeError("Invalid packet");
  const text = hash.slice(marker.length).replaceAll("-", "+").replaceAll("_", "/");
  const packet = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  if (stringify(packet, hash.slice(0, 3)) !== hash) throw new RangeError("Invalid packed encoding");
  const flags = packet[0];
  const topology = topologies[(flags >> 4) & 7];
  const [arity, stride] = layouts[topology];
  const type = flags & 3;
  const step = xyzBytes[type];
  const indexSize = indexBytes[(flags >> 2) & 3];
  if (!step) throw new RangeError("Invalid mesh flags");
  let data = packet.subarray(1);
  if (flags & 128) {
    data = await transform(data, new DecompressionStream("deflate-raw"), maxBytes);
    if (!data) throw new RangeError("Packed mesh exceeds size limit");
  }
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  const vertices = indexSize ? view.getUint32(0, true) : data.length / (components * step);
  let offset = indexSize ? 4 : 0;
  const indexStart = offset + vertices * components * step;
  const count = indexSize ? (data.length - indexStart) / indexSize : vertices;
  if (
    !Number.isInteger(vertices) ||
    vertices < 1 ||
    !Number.isInteger(count) ||
    count < arity ||
    (count - arity) % stride
  )
    throw new RangeError("Invalid mesh data");

  const values =
    type === 2 ? new Float64Array(components * vertices) : new Float32Array(components * vertices);
  for (let i = 0; i < values.length; i++) {
    if (type === 0) values[i] = view.getInt8(offset);
    if (type === 1) values[i] = view.getFloat32(offset, true);
    if (type === 2) values[i] = view.getFloat64(offset, true);
    if (!Number.isFinite(values[i])) throw new RangeError("Invalid coordinate");
    offset += step;
  }
  const positions = values.subarray(0, vertices * 3);
  const indices = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    if (indexSize === 0) indices[i] = i;
    if (indexSize === 1) indices[i] = view.getUint8(offset);
    if (indexSize === 2) indices[i] = view.getUint16(offset, true);
    if (indexSize === 4) indices[i] = view.getUint32(offset, true);
    if (indices[i] >= vertices) throw new RangeError("Invalid vertex index");
    offset += indexSize;
  }
  return {
    kind: "mesh",
    topology,
    positions,
    indices,
    ...(withUV ? { uvs: values.subarray(vertices * 3), uvMode: "exact" } : {}),
  };
}
