import { test } from "node:test";
import assert from "node:assert/strict";
import { encode, encodePreview, decode, decodePreview, pack, unpack } from "../index.js";
import { jet, models } from "../demo/models.js";

const tri = models.Triangle();
const uvs = [0, 0, 1, 0, 0, 1];

test("primitive-only fitting can skip cosine encoding under a part budget", () => {
  for (const maxParts of [1, 2, 3, 6]) {
    const hash = encodePreview(jet(), { strategy: "primitives", maxParts });
    const result = decodePreview(hash);
    assert.equal(result.kind, "primitives");
    assert.ok(result.parts.length <= maxParts);
    assert.ok(hash.length <= 3 + 7 * maxParts);
    assert.deepEqual(unpack(hash), result.parts);
  }
  assert.equal(encodePreview(jet(), { strategy: "primitives" }).length, 24);
  assert.throws(() => encodePreview(jet(), { maxParts: 11 }));
});

test("packing local meshes needs only their IDs, and repeated parts load once", async () => {
  const parts = [
    { type: "ref", id: 47, center: [-2, 0, 0] },
    { type: "box" },
    { type: "ref", id: 47, center: [2, 0, 0] },
  ];
  const hash = pack(parts);
  assert.equal(hash.length, 24);
  assert.equal(hash, pack([...parts].reverse()));
  assert.equal(unpack(hash).filter((x) => x.id === 47).length, 2);
  let calls = 0;
  const result = await decode(hash, {
    load: async (id) => {
      assert.equal(id, 47);
      calls++;
      return { positions: tri, uvs };
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.kind, "assembly");
  assert.equal(result.ranges.length, 3);
  assert.ok(result.indices.every((i) => i < result.positions.length / 3));
  assert.equal(result.uvs.length, (result.positions.length / 3) * 2);
  const centers = [];
  result.parts.forEach((part, i) => {
    if (part.type !== "ref") return;
    const { start, count } = result.ranges[i];
    assert.equal(count, 3);
    const first = result.indices[start];
    assert.deepEqual([...result.uvs.slice(first * 2, first * 2 + 6)], uvs);
    centers.push(result.positions[first * 3]);
  });
  assert.notEqual(centers[0], centers[1]);
});

test("a single packet can mix built-ins, spectra and exact geometry", async () => {
  const hash = pack([
    { type: "cone" },
    { type: "inline", hash: encodePreview(jet(), { bands: 16 }) },
    { type: "inline", hash: await encode(tri, { uvs }) },
  ]);
  assert.equal(unpack(hash).length, 3);
  const mesh = await decode(hash);
  assert.equal(mesh.kind, "assembly");
  assert.equal(
    mesh.ranges.reduce((s, r) => s + r.count, 0),
    mesh.indices.length
  );
  assert.ok(mesh.positions.every(Number.isFinite));
  assert.throws(() => decodePreview(hash));
  assert.throws(() => pack([{ type: "inline", hash }]));
});

test("reject invalid IDs, unavailable parts, invalid meshes and truncated packets", async () => {
  for (const id of [-1, 1.2, 48]) assert.throws(() => pack([{ type: "ref", id }]));
  const hash = pack([{ type: "ref", id: 0 }]);
  await assert.rejects(decode(hash), /loader/);
  await assert.rejects(decode(hash, { load: () => ({ positions: tri, indices: [1, 2, 3] }) }));
  await assert.rejects(decode(hash, { load: () => ({ positions: tri, uvs: [0, 0] }) }));
  await assert.rejects(decode(hash, { load: () => ({ positions: tri, topology: "lines" }) }));
  const inline = pack([{ type: "inline", hash: encodePreview(jet()) }]);
  assert.throws(() => unpack(inline.slice(0, -1)));
  assert.throws(() => unpack(hash + "a"));
});

test("exact UV pairs round-trip with baked geometry and count toward the size", async () => {
  for (const values of [uvs, uvs.map((x) => x + 0.125), uvs.map((x) => x + 0.1)]) {
    const opts = { uvs: values, bands: 16, indices: [0, 1, 2] };
    const h = await encode(tri, opts);
    assert.ok(h.length < encodePreview(tri, opts).length);
    const mesh = await decode(h);
    assert.equal(mesh.kind, "mesh");
    assert.equal(mesh.uvMode, "exact");
    assert.deepEqual([...mesh.uvs], values);
    assert.deepEqual([...mesh.positions], tri);
    assert.deepEqual([...mesh.indices], [0, 1, 2]);
    assert.throws(() => decodePreview(h));
  }
});

test("chart preserves swapped and flipped axes and atlas bounds within quantization", async () => {
  const p = [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1];
  const opts = { topology: "quads", uvs: [0.25, 1, 0.25, 0, 0.75, 0, 0.75, 1], previewOnly: true };
  const h = await encode(p, opts);
  assert.equal(h.length, encodePreview(p, { topology: "quads" }).length + 6);
  const { positions, uvs, uvMode } = decodePreview(h);
  assert.equal(uvMode, "projected");
  for (let i = 0; i < positions.length / 3; i++) {
    assert.ok(Math.abs(uvs[2 * i] - (0.5 + 0.5 * positions[3 * i + 2])) < 1 / 63);
    assert.ok(Math.abs(uvs[2 * i + 1] - (0.5 - positions[3 * i])) < 1 / 63);
  }
  assert.throws(() => encodePreview(p, { ...opts, uvs: [1, 2] }));
  assert.throws(() => encodePreview(p, { ...opts, uvs: [...opts.uvs.slice(0, 7), NaN] }));
  assert.throws(() => decodePreview("L2-AAAAA-AAAAA"));
});
