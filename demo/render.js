// Orthographic software renderer for the demo. Both panels use the same camera.
export function render(mesh, width, height, yaw, pitch, color) {
  const { positions, indices, uvs } = mesh;
  const min = [Infinity, Infinity, Infinity],
    max = min.map(() => -Infinity);
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3], positions[i]);
    max[i % 3] = Math.max(max[i % 3], positions[i]);
  }
  const center = min.map((v, i) => (v + max[i]) / 2);
  const scale =
    ((mesh.kind === "assembly" ? 0.63 : 0.77) * Math.min(width, height)) /
    Math.max(...max.map((v, i) => v - min[i]));
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw);
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  const screen = [];
  for (let i = 0; i < positions.length; i += 3) {
    const x = (positions[i] - center[0]) * scale;
    const y = (positions[i + 1] - center[1]) * scale;
    const z = (positions[i + 2] - center[2]) * scale;
    const depth = z * cy - x * sy;
    screen.push([
      width / 2 + x * cy + z * sy,
      height / 2 - y * cp + depth * sp,
      y * sp + depth * cp,
    ]);
  }

  const pixels = new Uint8ClampedArray(width * height * 4);
  const depth = new Float32Array(width * height).fill(-Infinity);
  for (let i = 0; i < (indices?.length ?? screen.length); i += 3) {
    const ids = [0, 1, 2].map((j) => (indices ? indices[i + j] : i + j));
    const [a, b, c] = ids.map((j) => screen[j]);
    const [ia, ib, ic] = ids.map((j) => j * 2);
    const [ux, uy, uz] = b.map((q, k) => q - a[k]);
    const [vx, vy, vz] = c.map((q, k) => q - a[k]);
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    if (Math.abs(nz) < 1e-8) continue;
    const sun = (Math.sign(nz) * (-0.36 * nx - 0.78 * ny + 0.5 * nz)) / Math.hypot(nx, ny, nz);
    const light = 0.47 + 0.58 * Math.max(0, sun);
    const rgb = color.map((ch) => ch * light + 21 * light ** 8);
    const x1 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const x2 = Math.min(width, Math.ceil(Math.max(a[0], b[0], c[0])));
    const y1 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const y2 = Math.min(height, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = y1; y < y2; y++)
      for (let x = x1; x < x2; x++) {
        const dx = x + 0.5 - a[0],
          dy = y + 0.5 - a[1];
        const s = (dx * vy - dy * vx) / nz,
          t = (dy * ux - dx * uy) / nz;
        if (s < -1e-8 || t < -1e-8 || s + t > 1.00000001) continue;
        const at = y * width + x;
        const d = a[2] + s * uz + t * vz;
        if (d <= depth[at]) continue;
        depth[at] = d;
        let shade = 1;
        if (uvs) {
          const u = uvs[ia] * (1 - s - t) + uvs[ib] * s + uvs[ic] * t;
          const v = uvs[ia + 1] * (1 - s - t) + uvs[ib + 1] * s + uvs[ic + 1] * t;
          if ((Math.floor(10 * u + 1e-6) + Math.floor(10 * v + 1e-6)) & 1) shade = 0.48;
        }
        pixels[4 * at] = rgb[0] * shade;
        pixels[4 * at + 1] = rgb[1] * shade;
        pixels[4 * at + 2] = rgb[2] * shade;
        pixels[4 * at + 3] = 255;
      }
  }
  return pixels;
}
