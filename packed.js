// A zero first dimension terminates preview decoding. The rest of the string
// carries the source mesh, either verbatim or as a zlib stream.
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

export async function tryPacked(positions, indices, budget) {
  const vertices = positions.length / 3;
  const indexType = !indices ? 0 : vertices <= 256 ? 1 : vertices <= 65536 ? 2 : 3;
  const indexSize = indexBytes[indexType];
  const overhead = indices ? 4 + indices.length * indexSize : 0;
  if (budget < 11 || positions.length + overhead > maxBytes) return null;

  // Use the narrowest exact coordinate type. No quantization in this branch.
  let type = 0;
  for (let i = 0; i < positions.length; i++) {
    const value = positions[i];
    if (!Number.isFinite(value)) throw new RangeError("Invalid coordinate");
    if (Math.fround(value) !== value) type = 2;
    else if (
      type === 0 &&
      (!Number.isInteger(value) || value < -128 || value > 127 || Object.is(value, -0))
    )
      type = 1;
  }

  const size = positions.length * xyzBytes[type] + overhead;
  if (size > maxBytes) return null;
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  if (indices) view.setUint32(0, vertices, true);
  let offset = indices ? 4 : 0;
  for (let i = 0; i < positions.length; i++) {
    if (type === 0) view.setInt8(offset, positions[i]);
    if (type === 1) view.setFloat32(offset, positions[i], true);
    if (type === 2) view.setFloat64(offset, positions[i], true);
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
    new CompressionStream("deflate"),
    Math.min(budget - 2, bytes.length - 1)
  );
  if (!compressed && bytes.length + 2 > budget) return null;
  const flags = type | (indexType << 2) | (compressed ? 128 : 0);
  return new Uint8Array([0, flags, ...(compressed ?? bytes)]);
}

export async function readPacked(packet) {
  const flags = packet[1];
  const type = flags & 3;
  const step = xyzBytes[type];
  const indexSize = indexBytes[(flags >> 2) & 3];
  if (!step || flags & 0x70) throw new RangeError("Invalid mesh flags");
  let data = packet.subarray(2);
  if (flags & 128) {
    data = await transform(data, new DecompressionStream("deflate"), maxBytes);
    if (!data) throw new RangeError("Packed mesh exceeds size limit");
  }
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  const vertices = indexSize ? view.getUint32(0, true) : data.length / (3 * step);
  let offset = indexSize ? 4 : 0;
  const indexStart = offset + vertices * 3 * step;
  const count = indexSize ? (data.length - indexStart) / indexSize : vertices;
  if (
    !Number.isInteger(vertices) ||
    vertices < 1 ||
    !Number.isInteger(count) ||
    count < 3 ||
    count % 3
  )
    throw new RangeError("Invalid triangle data");

  const positions = type === 2 ? new Float64Array(3 * vertices) : new Float32Array(3 * vertices);
  for (let i = 0; i < positions.length; i++) {
    if (type === 0) positions[i] = view.getInt8(offset);
    if (type === 1) positions[i] = view.getFloat32(offset, true);
    if (type === 2) positions[i] = view.getFloat64(offset, true);
    if (!Number.isFinite(positions[i])) throw new RangeError("Invalid coordinate");
    offset += step;
  }
  const indices = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    if (indexSize === 0) indices[i] = i;
    if (indexSize === 1) indices[i] = view.getUint8(offset);
    if (indexSize === 2) indices[i] = view.getUint16(offset, true);
    if (indexSize === 4) indices[i] = view.getUint32(offset, true);
    if (indices[i] >= vertices) throw new RangeError("Invalid vertex index");
    offset += indexSize;
  }
  return { kind: "mesh", positions, indices };
}
