import { test } from "node:test";
import assert from "node:assert/strict";
import { encode, encodePreview, decode, decodePreview, pack, unpack } from "../index.js";
import { jet } from "../demo/models.js";

test("implicit placement precision matches four bits", () => {
  const parts = [{ type: "box" }, { type: "sphere", center: [1, 0, 0] }];
  assert.equal(pack(parts), pack(parts, { precision: 4 }));
  assert.equal(pack(parts).length, 13);
  assert.equal(pack(Array(10).fill({ type: "box" })).length, 53);
  const source = jet();
  for (const strategy of ["primitives", "hybrid"]) {
    assert.equal(
      encodePreview(source, { strategy }),
      encodePreview(source, { strategy, precision: 4 })
    );
  }
});

test("combined fits decode synchronously and respect the total part limit", async () => {
  const source = jet();
  const options = { strategy: "hybrid", maxParts: 4 };
  const h = encodePreview(source, options);
  const parts = unpack(h);
  assert.ok(parts.length >= 2 && parts.length <= 4);
  const profiles = parts.filter((p) => p.type === "inline");
  assert.equal(profiles.length, 1);
  assert.equal(decodePreview(profiles[0].hash).kind, "spectrum");
  assert.equal(h.length, 3 + 5 * parts.length + profiles[0].hash.length - 1);
  assert.equal(await encode(source, options), h);
  const preview = decodePreview(h);
  assert.deepEqual(await decode(h), preview);
  assert.equal(preview.ranges.length, parts.length);
  assert.ok(preview.positions.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.500001));
  assert.ok(preview.indices.every((i) => i < preview.positions.length / 3));
  assert.ok(decodePreview(h, { detail: 8 }).indices.length < preview.indices.length);
  assert.equal(encodePreview(source, { ...options, maxParts: 1 }), encodePreview(source));
});

test("combined fits keep projected UVs at the largest band count", async () => {
  const source = jet(),
    uvs = Array.from(source).filter((_, i) => i % 3 !== 1);
  const h = encodePreview(source, {
    strategy: "hybrid",
    bands: 16,
    maxParts: 4,
    precision: 6,
    uvs,
  });
  assert.ok(h.length > 79);
  const m = await decode(h);
  assert.equal(m.uvMode, "projected");
  assert.equal(m.uvs.length, (m.positions.length / 3) * 2);
  assert.ok(m.uvs.every(Number.isFinite));
  assert.throws(() => decodePreview(h.slice(0, -1)));
});
