import { grid } from "./spectrum.js";
import { loft } from "./surface.js";

const types = ["box", "ellipsoid"];
const flatTypes = ["plane", "grid", "circle"];
const axes = ["x", "y", "z"];

export function shapeId({ type, axis = "y", flip = false }) {
  const a = axes.indexOf(axis);
  if (a < 0) throw new RangeError("Expected x, y or z axis");
  if (type === "box" || type === "cube") return 0;
  if (type === "uv-sphere" || type === "sphere" || type === "ellipsoid") return 1;
  if (type === "cylinder") return 2 + a;
  if (type === "cone") return 5 + a + (flip ? 3 : 0);
  if (type === "torus") return 11 + a;
  if (type === "icosphere") return 14;
  if (flatTypes.includes(type)) return 15 + 3 * flatTypes.indexOf(type) + a;
  throw new RangeError("Unknown primitive");
}

export function describe(id) {
  if (!Number.isInteger(id) || id < 0 || id > 23) throw new RangeError("Invalid primitive");
  if (id < 2) return { type: types[id] };
  if (id === 14) return { type: "icosphere" };
  if (id >= 15) return { type: flatTypes[Math.floor((id - 15) / 3)], axis: axes[(id - 15) % 3] };
  const axis = axes[(id - 2) % 3];
  if (id < 5) return { type: "cylinder", axis };
  if (id < 11) return { type: "cone", axis, flip: id >= 8 };
  return { type: "torus", axis };
}

function planar(type, a, n) {
  const positions = [],
    indices = [];
  function point(x, y) {
    const p = [0, 0, 0];
    p[(a + 1) % 3] = x;
    p[(a + 2) % 3] = y;
    positions.push(...p);
  }
  if (type === "circle") {
    point(0, 0);
    for (let i = 0; i < n; i++) {
      const angle = (2 * Math.PI * i) / n;
      point(Math.cos(angle) / 2, Math.sin(angle) / 2);
      indices.push(0, i + 1, 1 + ((i + 1) % n));
    }
  } else {
    const cells = type === "grid" ? n : 1;
    for (let j = 0; j <= cells; j++)
      for (let i = 0; i <= cells; i++) {
        point(i / cells - 0.5, j / cells - 0.5);
        if (i && j) {
          const b = j * (cells + 1) + i;
          indices.push(b - cells - 2, b - cells - 1, b, b - cells - 2, b, b - 1);
        }
      }
  }
  return { positions, indices };
}

// Twelve vertices on three golden rectangles. Split every edge once per level.
function icosphere(n) {
  const phi = (1 + Math.sqrt(5)) / 2;
  const points = [
    [-1, phi, 0],
    [1, phi, 0],
    [-1, -phi, 0],
    [1, -phi, 0],
    [0, -1, phi],
    [0, 1, phi],
    [0, -1, -phi],
    [0, 1, -phi],
    [phi, 0, -1],
    [phi, 0, 1],
    [-phi, 0, -1],
    [-phi, 0, 1],
  ];
  const unit = (p) => p.map((x) => x / Math.hypot(...p));
  const vertices = points.map(unit);
  let indices = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1,
    8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ];
  for (let step = 8; step < n; step *= 2) {
    const edges = new Map(),
      next = [];
    function midpoint(a, b) {
      const key = Math.min(a, b) * 65536 + Math.max(a, b);
      if (!edges.has(key)) {
        edges.set(key, vertices.length);
        vertices.push(unit(vertices[a].map((x, i) => x + vertices[b][i])));
      }
      return edges.get(key);
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2];
      const u = midpoint(a, b),
        v = midpoint(b, c),
        w = midpoint(c, a);
      next.push(a, u, w, b, v, u, c, w, v, u, v, w);
    }
    indices = next;
  }
  const diameter = 2 * Math.max(...vertices.map((p) => p[0]));
  return { positions: vertices.flat().map((v) => v / diameter), indices };
}

export function fitFlat(mask) {
  let empty = 0,
    error = 0;
  for (let y = 0; y < grid; y++)
    for (let x = 0; x < grid; x++) {
      const hit = mask[y * grid + x];
      empty += 1 - hit;
      error += Math.abs(hit - Number(Math.hypot(2 * x + 1 - grid, 2 * y + 1 - grid) <= grid));
    }
  if (empty < grid * grid * 0.01) return "plane";
  if (error < grid * grid * 0.07) return "circle";
}

// Keep unit meshes private. Every output receives its own transformed arrays.
const templates = new Map();
function template({ type, axis, flip }, n) {
  if (type === "plane" || type === "box") n = 8;
  const key = [type, axis, flip, n].join("/");
  if (templates.has(key)) return templates.get(key);
  const mesh = buildTemplate(type, axis, flip, n);
  if (templates.size >= 32) templates.delete(templates.keys().next().value);
  templates.set(key, mesh);
  return mesh;
}
function buildTemplate(type, axis, flip, n) {
  const a = axis ? axes.indexOf(axis) : 1;
  const round = type === "ellipsoid" || type === "torus";
  const segments = type === "box" ? 4 : n;
  return type === "icosphere"
    ? icosphere(n)
    : flatTypes.includes(type)
    ? planar(type, a, n)
    : loft(
        a,
        segments,
        round ? Math.ceil(n / 2) : 1,
        (t, angle) => {
          if (type === "box") {
            return [
              t - 0.5,
              Math.sign(Math.cos(angle + Math.PI / 4)) * 0.5,
              Math.sign(Math.sin(angle + Math.PI / 4)) * 0.5,
            ];
          }
          let h = t - 0.5,
            r = 0.5;
          if (type === "ellipsoid") {
            h = -Math.cos(Math.PI * t) * 0.5;
            r = Math.sin(Math.PI * t) * 0.5;
          }
          if (type === "torus") {
            h = Math.sin(2 * Math.PI * t) * 0.5;
            r = 0.375 + 0.125 * Math.cos(2 * Math.PI * t);
          }
          if (type === "cone") r = (flip ? t : 1 - t) * 0.5;
          return [h, r * Math.cos(angle), r * Math.sin(angle)];
        },
        type === "torus"
      );
}
export function primitiveMesh(parts, n) {
  const positions = [],
    indices = [];
  for (const part of parts) {
    const { center, size } = part;
    const mesh = template(part, n);
    const base = positions.length / 3;
    mesh.positions.forEach((v, i) => positions.push(v * size[i % 3] + center[i % 3]));
    for (const i of mesh.indices) indices.push(i + base);
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

// Compare projected coverage, not source vertex counts or topology.
export function fit(masks) {
  const circle = [],
    solid = [],
    ring = [];
  for (let i = 0; i < 3; i++) {
    let disk = 0,
      box = 0,
      hole = 0;
    for (let y = 0; y < grid; y++)
      for (let x = 0; x < grid; x++) {
        const r = Math.hypot(2 * x + 1 - grid, 2 * y + 1 - grid) / grid;
        const hit = masks[i][y * grid + x];
        box += 1 - hit;
        disk += Math.abs(hit - Number(r <= 1));
        hole += Math.abs(hit - Number(r >= 0.5 && r <= 1));
      }
    circle.push(disk / (grid * grid));
    solid.push(box / (grid * grid));
    ring.push(hole / (grid * grid));
  }
  if (solid.every((x) => x < 0.01)) return 0;
  if (circle.every((x) => x < 0.07)) return 1;
  for (let i = 0; i < 3; i++) {
    const a = (i + 2) % 3;
    if (solid[(i + 1) % 3] < 0.01 && solid[(i + 2) % 3] < 0.01 && circle[i] < 0.07) return 2 + a;
    if (ring[i] < 0.09 && solid[(i + 1) % 3] < 0.14 && solid[(i + 2) % 3] < 0.14) return 11 + a;
    if (circle[i] >= 0.07) continue;
    for (const flip of [false, true]) {
      let errors = 0;
      for (let y = 0; y < grid; y++)
        for (let x = 0; x < grid; x++) {
          const radius = flip ? y + 1 : grid - y;
          const hit = Number(Math.abs(2 * x + 1 - grid) <= radius);
          errors += Math.abs(masks[(i + 1) % 3][y * grid + x] - hit);
          errors += Math.abs(masks[(i + 2) % 3][x * grid + y] - hit);
        }
      if (errors < 0.12 * grid * grid) return (flip ? 8 : 5) + a;
    }
  }
}
