// Sweep the boundaries between adjacent slices. A signed cell records which
// way its exposed face points. Merge adjacent faces before emitting triangles.
export function surface(cells, dims) {
  const scale = Math.max(...dims);
  const stride = [1, dims[0], dims[0] * dims[1]];
  const positions = [],
    indices = [];
  const mask = new Int8Array(scale * scale);

  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3,
      v = (axis + 2) % 3;
    const w = dims[u],
      h = dims[v];
    const point = [0, 0, 0];
    function vertex(x, y) {
      point[u] = (x - w / 2) / scale;
      point[v] = (y - h / 2) / scale;
      positions.push(...point);
    }

    for (let k = 0; k <= dims[axis]; k++) {
      point[axis] = (k - dims[axis] / 2) / scale;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const at = k * stride[axis] + x * stride[u] + y * stride[v];
          const before = k > 0 ? cells[at - stride[axis]] : 0;
          const after = k < dims[axis] ? cells[at] : 0;
          mask[y * w + x] = before - after;
        }
      }

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const side = mask[y * w + x];
          if (!side) continue;
          let right = x + 1;
          while (right < w && mask[y * w + right] === side) right++;
          let bottom = y;
          rows: while (bottom < h) {
            for (let i = x; i < right; i++) {
              if (mask[bottom * w + i] !== side) break rows;
            }
            mask.fill(0, bottom * w + x, bottom * w + right);
            bottom++;
          }

          const n = positions.length / 3;
          vertex(x, y);
          vertex(right, y);
          vertex(right, bottom);
          vertex(x, bottom);
          if (side > 0) indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
          else indices.push(n, n + 2, n + 1, n, n + 3, n + 2);
        }
      }
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}
