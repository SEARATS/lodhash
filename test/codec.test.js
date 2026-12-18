import { test } from "node:test";
import assert from "node:assert/strict";
import {
  comparePreview,
  encodePreview as encode,
  decodePreview as decode,
  encodePrimitives,
} from "../index.js";
import { models } from "../demo/models.js";

function check(mesh) {
  const { positions: p, indices: t } = mesh;
  assert.ok(p.length > 0 && t.length > 0 && p.length % 3 === 0 && t.length % 3 === 0);
  assert.ok(p.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.52));
  assert.ok(t.every((i) => i < p.length / 3));
  let volume = 0;
  const edges = new Map();
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3,
      b = t[i + 1] * 3,
      c = t[i + 2] * 3;
    for (let j = 0; j < 3; j++) {
      const u = t[i + j],
        v = t[i + ((j + 1) % 3)],
        key = Math.min(u, v) + "/" + Math.max(u, v);
      edges.set(key, (edges.get(key) ?? 0) + (u < v ? 1 : -1));
    }
    const cross = [0, 1, 2].map((j) => {
      const k = (j + 1) % 3,
        l = (j + 2) % 3;
      return (
        (p[b + k] - p[a + k]) * (p[c + l] - p[a + l]) -
        (p[b + l] - p[a + l]) * (p[c + k] - p[a + k])
      );
    });
    assert.ok(Math.hypot(...cross) > 0);
    volume += cross.reduce((sum, x, j) => sum + x * p[a + j], 0);
  }
  assert.ok([...edges.values()].every((x) => x === 0));
  assert.ok(volume > 0);
}

test("stable short jet hash decodes without source buffers", () => {
  const h = "L2DS6A1ShScZyQRrnSNUrTij";
  assert.equal(encode(models.Jet()), h);
  assert.equal(h.length, 24);
  check(decode(h));
});

test("detail changes tessellation independently of spectral budget", () => {
  const source = models.Jet();
  for (const bands of [3, 6, 10, 16]) {
    const hash = encode(source, { bands });
    assert.match(hash, /^L2[\w-]+$/);
    assert.equal(hash.length, 6 + 3 * bands);
    const low = decode(hash, { detail: 8 }),
      high = decode(hash, { detail: 32 });
    assert.ok(low.indices.length < high.indices.length);
    check(low);
    check(high);
  }
});

test("preview-only mode never includes raw data", () => {
  const p = models.Triangle();
  const h = encode(p);
  assert.equal(decode(h).kind, "spectrum");
  assert.equal(h, encode([...p.map((v) => v * 8 + 2), 50, 50, 50], { indices: [2, 1, 0] }));
  assert.equal(h, encode([...p, ...p]));
  assert.throws(() => decode("lh1_AAAAAAABAAAAAQE"));
});

test("single primitives auto-fit from indexed geometry", () => {
  for (const type of ["box", "sphere", "ellipsoid", "cylinder", "cone", "torus"]) {
    for (const axis of ["x", "y", "z"]) {
      const h = encodePrimitives([
        { type, axis, size: type === "ellipsoid" ? [2, 3, 1] : [1, 1, 1] },
      ]);
      const mesh = decode(h);
      assert.equal(h.length, 5);
      check(mesh);
      const candidate = comparePreview(mesh.positions, { indices: mesh.indices });
      assert.equal(candidate.primitive.hash, h);
      assert.equal(
        encode(mesh.positions, { indices: mesh.indices }),
        candidate[candidate.winner].hash
      );
    }
  }
});

test("multiple parts are canonical and preserve relative placement", () => {
  const parts = [
    { type: "box", center: [-2, 0, 0] },
    { type: "sphere", center: [2, 0, 0] },
  ];
  const h = encodePrimitives(parts);
  assert.equal(h.length, 13);
  assert.equal(encodePrimitives(parts.slice().reverse()), h);
  const mesh = decode(h);
  assert.equal(mesh.parts.length, 2);
  assert.equal(encode(mesh.positions, { indices: mesh.indices, strategy: "primitives" }), h);
  const automatic = decode(encode(mesh.positions, { indices: mesh.indices }));
  assert.ok(automatic.kind === "spectrum" || automatic.parts.length === 1);
  check(mesh);
  const compound = encodePrimitives([...parts, { type: "cone", flip: true, axis: "z" }]);
  assert.equal(compound.length, 18);
  check(decode(compound));
});

test("all input topologies accept indexed and sequential geometry", () => {
  const p = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0];
  for (const topology of [
    "points",
    "lines",
    "line-loop",
    "line-strip",
    "triangles",
    "triangle-strip",
    "triangle-fan",
    "quads",
  ]) {
    const list = topology === "triangles" ? p.slice(0, 9) : p;
    const indices = Array.from({ length: list.length / 3 }, (_, i) => i);
    const h = encode(list, { topology });
    assert.equal(encode(p, { topology, indices }), h);
    const mesh = decode(h, { detail: 8 });
    if (mesh.parts?.[0].type === "plane") {
      assert.equal(mesh.parts[0].axis, "z");
      assert.equal(mesh.indices.length, 6);
      assert.ok(mesh.positions.every((v, i) => i % 3 !== 2 || v === 0));
    } else check(mesh);
  }
  assert.equal(encode(p, { topology: "quads" }), encode(p, { indices: [0, 1, 2, 0, 2, 3] }));
});

test("invalid inputs and invalid packets are rejected", () => {
  for (const p of [[], [1, 2, 3], [NaN, 0, 1, 2, 3, 4, 5, 6, 7]]) assert.throws(() => encode(p));
  for (const indices of [
    [-1, 1, 2],
    [0, 1, 3],
    [0, 1, 0.5],
  ])
    assert.throws(() => encode(models.Triangle(), { indices }));
  for (const bands of [2, 17, 3.5]) assert.throws(() => encode(models.Triangle(), { bands }));
  for (const h of [
    null,
    "",
    "L2",
    "L2___",
    "L2S__A",
    "L2AA_",
    "L2S_!",
    "L2A__D_________",
    "L2" + "Z".repeat(120),
  ])
    assert.throws(() => decode(h));
  assert.throws(() => encodePrimitives([]));
  assert.throws(() => encodePrimitives(Array(11).fill({ type: "box" })));
  assert.throws(() => encodePrimitives([{ type: "bogus" }]));
  assert.throws(() => decode("L2S__", { detail: 65 }));
});
