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

// A tapered hull with a raised bridge, two stacks and a forward turret.
export function ship() {
  const out = [];
  function build(stations) {
    let prev;
    for (const [x, base, top, width, keel = width] of stations) {
      const ring = [
        [x, base, -keel],
        [x, base, keel],
        [x, top, width],
        [x, top, -width],
      ];
      if (prev) {
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          out.push(...prev[i], ...ring[i], ...ring[j], ...prev[i], ...ring[j], ...prev[j]);
        }
      } else out.push(...ring[0], ...ring[1], ...ring[2], ...ring[0], ...ring[2], ...ring[3]);
      prev = ring;
    }
    out.push(...prev[2], ...prev[1], ...prev[0], ...prev[3], ...prev[2], ...prev[0]);
  }
  build([
    [-6, 0.53, 0.74, 0.02, 0.01],
    [-5, -0.28, 0.71, 0.58, 0.19],
    [-3, -0.58, 0.58, 1, 0.58],
    [1, -0.64, 0.55, 1.1, 0.72],
    [4, -0.57, 0.55, 0.92, 0.6],
    [6, -0.18, 0.55, 0.72, 0.46],
  ]);
  build([
    [-2.4, 0.55, 1.02, 0.78],
    [-1.95, 0.55, 1.25, 0.83],
    [2.7, 0.55, 1.25, 0.77],
    [3.3, 0.55, 0.92, 0.7],
  ]);
  build([
    [-1.95, 1.08, 1.78, 0.64],
    [-1.65, 1.12, 2.17, 0.69],
    [-0.64, 1.11, 2.17, 0.69],
    [-0.44, 1.11, 1.78, 0.64],
  ]);
  for (const x of [0.1, 1.42])
    build([
      [x, 1.21, 1.95, 0.34],
      [x + 0.62, 1.21, 1.95, 0.34],
    ]);
  build([
    [-4.2, 0.59, 0.92, 0.4],
    [-3.94, 0.59, 1.07, 0.41],
    [-3.34, 0.59, 1.07, 0.4],
  ]);
  build([
    [-5.3, 0.94, 1.03, 0.05],
    [-3.9, 0.94, 1.03, 0.05],
  ]);
  return out;
}

export function floats() {
  const out = [];
  for (const z of [-3.6, 3.6]) {
    const point = (i, j) => {
      const t = i / 36,
        theta = (j * Math.PI) / 10;
      const r = 0.84 - 0.25 * Math.cos(Math.PI * t) - 0.48 * Math.cos(2 * Math.PI * t);
      return [8 * t - 4, r * 0.72 * Math.cos(theta), z + r * Math.sin(theta)];
    };
    for (let i = 0; i < 36; i++)
      for (let j = 0; j < 20; j++) {
        const a = point(i, j),
          b = point(i, j + 1),
          c = point(i + 1, j + 1),
          d = point(i + 1, j);
        out.push(...a, ...b, ...c, ...a, ...c, ...d);
      }
    for (let j = 0; j < 20; j++)
      out.push(
        -4,
        0,
        z,
        ...point(0, j + 1),
        ...point(0, j),
        4,
        0,
        z,
        ...point(36, j),
        ...point(36, j + 1)
      );
  }
  return out;
}
export const models = {
  Ship: ship,
  "Twin floats": floats,
  Jet: jet,
  Ring: ring,
  Triangle: () => [0, 0, 0, 1, 0, 0, 0, 1, 1],
};
