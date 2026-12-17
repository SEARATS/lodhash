import { alphabet, header, version } from "./format.js";
import { grid } from "./spectrum.js";
import { loft } from "./surface.js";

const types = ["box", "ellipsoid", "cylinder", "cone", "torus"];
const axes = ["x", "y", "z"];

function shapeId({ type, axis = "y", flip = false }) {
  const a = axes.indexOf(axis);
  if (a < 0) throw new RangeError("Expected x, y or z axis");
  if (type === "box") return 0;
  if (type === "sphere" || type === "ellipsoid") return 1;
  if (type === "cylinder") return 2 + a;
  if (type === "cone") return 5 + a + (flip ? 3 : 0);
  if (type === "torus") return 11 + a;
  throw new RangeError("Unknown primitive");
}

function describe(id) {
  if (!Number.isInteger(id) || id < 0 || id > 13) throw new RangeError("Invalid primitive");
  if (id < 2) return { type: types[id] };
  const axis = axes[(id - 2) % 3];
  if (id < 5) return { type: "cylinder", axis };
  if (id < 11) return { type: "cone", axis, flip: id >= 8 };
  return { type: "torus", axis };
}

function vector(v, positive) {
  if (
    !v ||
    v.length !== 3 ||
    !Array.from(v).every((x) => Number.isFinite(x) && (!positive || x > 0))
  )
    throw new RangeError("Invalid primitive dimensions");
  return Array.from(v);
}

export function encodePrimitives(parts) {
  if (!Array.isArray(parts) || !parts.length || parts.length > 10)
    throw new RangeError("Expected 1 to 10 primitives");
  const shapes = parts.map((p) => ({
    id: shapeId(p),
    center: vector(p.center ?? [0, 0, 0], false),
    size: vector(p.size ?? [1, 1, 1], true),
  }));
  if (shapes.length === 1) return header(6 + shapes[0].id, shapes[0].size);

  const mins = [0, 1, 2].map((a) => Math.min(...shapes.map((p) => p.center[a] - p.size[a] / 2)));
  const maxs = [0, 1, 2].map((a) => Math.max(...shapes.map((p) => p.center[a] + p.size[a] / 2)));
  const span = Math.max(...maxs.map((v, a) => v - mins[a]));
  if (!Number.isFinite(span) || !span) throw new RangeError("Invalid assembly bounds");
  const center = mins.map((v, a) => v + (maxs[a] - v) / 2);
  return (
    version +
    "_" +
    shapes
      .map((p) => {
        const coords = p.center.map((v, a) =>
          Math.max(0, Math.min(62, Math.round(31 + 62 * ((v - center[a]) / span))))
        );
        const sizes = p.size.map((v) => Math.max(1, Math.round(63 * (v / span))));
        return [p.id, ...coords, ...sizes].map((i) => alphabet[i]).join("");
      })
      .sort()
      .join("")
  );
}

export function unpackParts(data) {
  if (!data.parts) return [{ ...describe(data.shape), center: [0, 0, 0], size: data.size }];
  const parts = [];
  for (let i = 0; i < data.parts.length; i += 7) {
    const center = data.parts.slice(i + 1, i + 4).map((x) => (x - 31) / 62);
    const size = data.parts.slice(i + 4, i + 7).map((x) => x / 63);
    if (center.some((x) => x > 0.5) || size.includes(0))
      throw new RangeError("Invalid part dimensions");
    parts.push({ ...describe(data.parts[i]), center, size });
  }
  return parts;
}

export function primitiveMesh(parts, n) {
  const positions = [],
    indices = [];
  for (const { type, axis, flip, size, center } of parts) {
    const a = axis ? axes.indexOf(axis) : 1;
    const round = type === "ellipsoid" || type === "torus";
    const segments = type === "box" ? 4 : n;
    const mesh = loft(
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
