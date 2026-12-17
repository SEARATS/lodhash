import { maskSize, pack, stringify, unpack } from "./format.js";
import { tryPacked, readPacked } from "./packed.js";
import { surface } from "./surface.js";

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
  if (!Number.isFinite(longest) || !longest) throw new RangeError("Invalid mesh extent");
  return { min, span, longest };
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

export async function encode(positions, { indices, resolution = 16, previewOnly = false } = {}) {
  if (!Number.isInteger(resolution) || resolution < 1 || resolution > 64) {
    throw new RangeError("Expected resolution from 1 to 64");
  }
  const count = indices === undefined ? positions?.length / 3 : indices?.length;
  if (
    !Number.isSafeInteger(positions?.length) ||
    positions.length <= 0 ||
    positions.length % 3 ||
    !Number.isSafeInteger(count) ||
    count <= 0 ||
    count % 3
  ) {
    throw new RangeError("Expected complete XYZ triangles");
  }

  const { min, span, longest } = bounds(positions, indices, count);
  const dims = span.map((s) => Math.max(1, Math.round((s / longest) * resolution)));
  const [x, y, z] = dims;
  const bits = new Uint8Array(maskSize(dims));
  const p = new Float64Array(9);
  for (let t = 0; t < count; t += 3) {
    for (let i = 0; i < 3; i++) {
      const vertex = indices ? indices[t + i] : t + i;
      for (let a = 0; a < 3; a++) {
        const value = positions[3 * vertex + a];
        p[3 * i + a] = span[a] ? ((value - min[a]) / span[a]) * dims[a] : 0.5;
      }
    }
    project(p, 0, 1, x, y, bits, 0);
    project(p, 1, 2, y, z, bits, x * y);
    project(p, 2, 0, z, x, bits, x * y + y * z);
  }
  const preview = pack(dims, bits);
  if (!previewOnly) {
    // Unpadded base64url grows strictly with byte count, so ties keep the preview.
    const mesh = await tryPacked(positions, indices, preview.length - 1);
    if (mesh) return stringify(mesh);
  }
  return stringify(preview);
}

export async function decode(hash) {
  const { packet, dims, bits } = unpack(hash);
  if (packet) return readPacked(packet);
  const [w, h, d] = dims;
  const cells = new Uint8Array(w * h * d);
  const yz = w * h;
  const zx = yz + h * d;
  for (let z = 0; z < d; z++) {
    for (let y = 0; y < h; y++) {
      if (!bits[yz + z * h + y]) continue;
      for (let x = 0; x < w; x++) {
        if (bits[y * w + x] && bits[zx + x * d + z]) {
          cells[(z * h + y) * w + x] = 1;
        }
      }
    }
  }
  if (!cells.includes(1)) throw new RangeError("Empty LodHash");
  return { kind: "preview", ...surface(cells, dims) };
}
