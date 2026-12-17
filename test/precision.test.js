import { test } from "node:test";
import assert from "node:assert/strict";
import { pack, unpack, encodePreview, decodePreview, decode } from "../index.js";
import { jet } from "../demo/models.js";

const bits = [2, 3, 4, 5, 6];
const shapes = [
  "cube",
  "uv-sphere",
  "icosphere",
  "cylinder",
  "cone",
  "torus",
  "plane",
  "grid",
  "circle",
  "box",
];
const parts = shapes.map((type, i) => ({ type, center: [i, 0, 0], size: [1, 1, 0.001] }));

test("ten shapes cost 33 to 73 characters, in canonical order", () => {
  for (const precision of bits) {
    const h = pack(parts, { precision });
    assert.equal(h.length, 3 + 10 * (precision + 1));
    assert.equal(h, pack(parts.slice().reverse(), { precision }));
    const mesh = decodePreview(h);
    assert.equal(mesh.parts.length, 10);
    assert.ok(mesh.positions.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.500001));
    assert.ok(mesh.indices.every((i) => i < mesh.positions.length / 3));
    for (const part of mesh.parts) assert.ok(part.size[2] > 0);
    assert.deepEqual(
      mesh.parts.map((p) => p.type).sort(),
      ["box", "ellipsoid", ...shapes.slice(2)].sort()
    );
  }
  const old = [
    { type: "box", center: [-2, 0, 0] },
    { type: "sphere", center: [2, 0, 0] },
  ];
  assert.equal(pack(old, { precision: 6 }), "L2_AGffNNNB4ffNNN");
  assert.equal(unpack("L2_AGffNNNB4ffNNN").length, 2);
});

test("shared edges snap together and thin solids survive", () => {
  for (const precision of bits.slice(0, 4)) {
    const pair = [
      { type: "box", center: [-1, 0, 0], size: [2, 1, 0.0001] },
      { type: "box", center: [0.5, 0, 0], size: [1, 1, 0.0001] },
    ];
    const [l, r] = unpack(pack(pair, { precision })).sort((a, b) => a.center[0] - b.center[0]);
    assert.ok(Math.abs(l.center[0] + l.size[0] / 2 - r.center[0] + r.size[0] / 2) < 1e-12);
    assert.equal(l.size[2], 1 / (2 ** precision - 1));
  }
});

test("automatic mixed fits honor precision and projected UVs", () => {
  const p = jet();
  const uvs = Array.from(p).filter((_, i) => i % 3 !== 1);
  for (const precision of bits) {
    const options = { strategy: "primitives", maxParts: 10, precision };
    const base = encodePreview(p, options);
    const result = decodePreview(base);
    assert.ok(new Set(result.parts.map((p) => p.type)).size > 1);
    assert.equal(base.length, 3 + result.parts.length * (1 + precision));
    const chart = encodePreview(p, { ...options, uvs });
    assert.equal(chart.length, base.length + 6);
    assert.equal(decodePreview(chart).uvMode, "projected");
  }
});

test("flat shapes have zero normal extent on each axis, with controllable detail", () => {
  for (const axis of "xyz")
    for (const type of ["plane", "grid", "circle"])
      for (const size of [
        [1, 2, 3],
        [3, 2, 1],
      ]) {
        const h = pack([{ type, axis, size }]);
        assert.equal(h.length, 5);
        const mesh = decodePreview(h, { detail: 8 });
        const [p] = mesh.parts;
        assert.equal(p.type, type);
        assert.equal(p.axis, axis);
        const a = "xyz".indexOf(axis);
        assert.equal(p.size[a], 0);
        assert.ok(mesh.positions.every((v, i) => i % 3 !== a || v === 0));
        assert.equal(mesh.indices.length, { plane: 6, grid: 384, circle: 24 }[type]);
        assert.equal(pack([p]), h);
        const fit = encodePreview(mesh.positions, {
          indices: mesh.indices,
          strategy: "primitives",
        });
        assert.equal(unpack(fit)[0].type, type === "grid" ? "plane" : type);
      }
});

test("icosphere subdivisions share vertices and preserve extents", () => {
  for (const size of [
    [3, 2, 1],
    [2, 3, 1],
    [1, 2, 3],
  ]) {
    const h = pack([{ type: "icosphere", size }]);
    assert.equal(pack(unpack(h)), h);
    for (const [detail, faces] of [
      [8, 20],
      [16, 80],
      [32, 320],
      [64, 1280],
    ]) {
      const { positions, indices } = decodePreview(h, { detail });
      assert.equal(indices.length, faces * 3);
      assert.equal(positions.length, 3 * (faces / 2 + 2));
      assert.equal(Math.max(...positions), 0.5);
    }
  }
});

test("compact assemblies load inline and local shapes without nesting", async () => {
  for (const precision of bits) {
    const h = pack(
      [
        { type: "circle" },
        { type: "ref", id: 36 },
        { type: "ref", id: 47 },
        { type: "inline", hash: pack([{ type: "grid" }]) },
      ],
      { precision }
    );
    const m = await decode(h, { load: () => ({ positions: jet() }) });
    assert.equal(m.ranges.length, 4);
    assert.deepEqual(
      m.parts
        .filter((p) => p.type === "ref")
        .map((p) => p.id)
        .sort(),
      [36, 47]
    );
    assert.throws(() => pack([{ type: "inline", hash: h }]));
  }
});

test("reject invalid bounds, shapes, precision and truncated records", () => {
  for (const precision of [1, 7, 4.5, "3", null]) {
    assert.throws(() => pack(parts, { precision }));
    assert.throws(() => encodePreview(jet(), { precision }));
  }
  for (const hash of [
    "L2MAAA",
    "L2QAAAAAAA",
    "L2RA_",
    "L2R_A",
    "L2RDA",
    "L2M_z_",
    "L2MA__",
    "L2MAv",
  ])
    assert.throws(() => unpack(hash), hash);
  for (const precision of bits)
    assert.throws(() => unpack(pack(parts, { precision }).slice(0, -1)));
});
