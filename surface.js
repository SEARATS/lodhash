// Join counterclockwise rings around an axis. At a pole all segments share
// one vertex so a cone tip or sphere pole has no zero-area triangles.
export function loft(axis, segments, steps, point, closed = false) {
  const positions = [],
    indices = [],
    rings = [];
  const u = (axis + 1) % 3,
    v = (axis + 2) % 3;
  function vertex([height, x, y]) {
    const p = [0, 0, 0];
    p[axis] = height;
    p[u] = x;
    p[v] = y;
    positions.push(...p);
    return positions.length / 3 - 1;
  }
  for (let i = 0; i < (closed ? steps : steps + 1); i++) {
    const t = i / steps;
    const [h, x, y] = point(t, 0),
      [, oppositeX, oppositeY] = point(t, Math.PI);
    const ring = [];
    if (Math.hypot(x - oppositeX, y - oppositeY) < 1e-10) {
      ring.push(vertex([h, 0, 0]));
    } else {
      for (let j = 0; j < segments; j++) ring.push(vertex(point(t, (j * 2 * Math.PI) / segments)));
    }
    rings.push(ring);
  }
  for (let i = 0; i < steps; i++) {
    const a = rings[i],
      b = rings[(i + 1) % rings.length];
    for (let j = 0; j < segments; j++) {
      const k = (j + 1) % segments;
      if (a.length > 1) indices.push(a[j], a[k], b[j % b.length]);
      if (b.length > 1) indices.push(a[k % a.length], b[k], b[j]);
    }
  }
  // The cross-sections are star-shaped around their midpoint.
  if (!closed)
    for (const end of [0, 1]) {
      const ring = rings[end * steps];
      if (ring.length === 1) continue;
      const [h, x, y] = point(end, 0),
        [, oppositeX, oppositeY] = point(end, Math.PI);
      const center = vertex([h, (x + oppositeX) / 2, (y + oppositeY) / 2]);
      for (let j = 0; j < segments; j++) {
        const a = ring[j],
          b = ring[(j + 1) % segments];
        if (end) indices.push(center, a, b);
        else indices.push(center, b, a);
      }
    }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}
