// Procedural examples. All dimensions use Y up.
export function jet() {
  const positions = [];
  const triangle = (a, b, c) => positions.push(...a, ...b, ...c);
  function strip(a, b) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      triangle(a[i], a[j], b[j]);
      triangle(a[i], b[j], b[i]);
    }
  }
  function body(sections, side = 0) {
    let last;
    for (const [x, y, width, height] of sections) {
      const ring = Array.from({ length: 28 }, (_, i) => {
        const a = (i * Math.PI) / 14;
        return [x, y + height * Math.cos(a), side + width * Math.sin(a)];
      });
      if (last) strip(last, ring);
      last = ring;
    }
  }
  function panel(outline, axis, thickness) {
    const layer = (s) => outline.map((p) => p.map((v, i) => (i === axis ? v + s : v)));
    const top = layer(thickness),
      bottom = layer(-thickness);
    strip(top, bottom);
    for (let j = 2; j < top.length; j++) {
      triangle(top[0], top[j - 1], top[j]);
      triangle(bottom[0], bottom[j], bottom[j - 1]);
    }
  }
  body([
    [-5, 0, 0, 0],
    [-3.5, 0, 0.46, 0.46],
    [-2, 0, 0.58, 0.58],
    [2, 0, 0.57, 0.5],
    [4.5, 0, 0.36, 0.36],
    [4.5, 0, 0, 0],
  ]);
  body([
    [-3.2, 0.3, 0, 0],
    [-2.45, 0.55, 0.38, 0.38],
    [-1.6, 0.55, 0.32, 0.33],
    [-0.6, 0.4, 0, 0],
  ]);
  panel(
    [
      [2, 0, 0],
      [3.55, 1.96, 0],
      [4.1, 1.96, 0],
      [4.45, 0, 0],
    ],
    2,
    0.09
  );
  for (const s of [-1, 1]) {
    panel(
      [
        [-1.85, 0, 0],
        [1.25, 0, 4.35 * s],
        [1.79, 0, 4.35 * s],
        [1.08, 0, 0],
      ],
      1,
      0.09
    );
    panel(
      [
        [2.35, 0.08, 0],
        [4, 0.08, 2.1 * s],
        [4.45, 0.08, 2.1 * s],
        [4, 0.08, 0],
      ],
      1,
      0.07
    );
    body(
      [
        [-0.54, -0.38, 0, 0],
        [-0.54, -0.38, 0.34, 0.34],
        [0.55, -0.38, 0.37, 0.37],
        [1.48, -0.38, 0.21, 0.21],
        [1.48, -0.38, 0, 0],
      ],
      1.77 * s
    );
  }
  return positions;
}

export function ring() {
  const positions = [];
  function point(i, j) {
    const a = (i * Math.PI) / 32,
      b = (j * Math.PI) / 12;
    const r = 3 + Math.cos(b);
    return [r * Math.cos(a), Math.sin(b), r * Math.sin(a)];
  }
  for (let i = 0; i < 64; i++)
    for (let j = 0; j < 24; j++) {
      const a = point(i, j),
        b = point(i, j + 1),
        c = point(i + 1, j + 1),
        d = point(i + 1, j);
      positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  return positions;
}

export const models = { Jet: jet, Ring: ring, Triangle: () => [0, 0, 0, 1, 0, 0, 0, 1, 1] };
