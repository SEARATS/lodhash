import test from "node:test";
import assert from "node:assert/strict";
import { comparePreview, encodePreview, decodePreview, pack } from "../index.js";
import { models } from "../demo/models.js";

test("a perfect tie keeps the cosine profile even if the primitive is shorter", () => {
  const cylinder = pack([{ type: "cylinder", axis: "x" }]);
  const { positions, indices } = decodePreview(cylinder);
  const comparison = comparePreview(positions, { indices });
  assert.equal(comparison.primitive.hash, cylinder);
  assert.equal(comparison.cosine.overlap, 1);
  assert.equal(comparison.primitive.overlap, 1);
  assert.equal(comparison.winner, "cosine");
  assert.equal(encodePreview(positions, { indices }), comparison.cosine.hash);
});

test("automatic previews never select assemblies or prefer length over silhouette overlap", () => {
  for (const [name, make] of Object.entries(models)) {
    const p = make();
    for (const bands of [3, 6, 16]) {
      const { cosine, primitive, winner } = comparePreview(p, { bands });
      assert.ok(cosine.overlap >= 0 && cosine.overlap <= 1);
      assert.ok(primitive.overlap >= 0 && primitive.overlap <= 1);
      const expected = primitive.overlap > cosine.overlap ? "primitive" : "cosine";
      assert.equal(winner, expected);
      if (bands === 6 && name === "Ring") assert.equal(winner, "primitive");
      if (bands === 6 && name === "Ship") assert.equal(winner, "cosine");
      assert.equal(decodePreview(primitive.hash).parts.length, 1);
      assert.equal(decodePreview(cosine.hash).kind, "spectrum");
      const hash = encodePreview(p, { bands });
      assert.equal(hash, winner === "primitive" ? primitive.hash : cosine.hash);
      if (bands === 6) assert.ok(hash.length <= 32);
    }
  }
});

test("comparison carries the same UV chart as automatic selection", () => {
  for (const p of [models.Ring(), models.Ship()]) {
    const uvs = p.filter((_, i) => i % 3 !== 1);
    const options = { uvs };
    const result = comparePreview(p, options);
    assert.equal(result[result.winner].hash, encodePreview(p, options));
    for (const candidate of [result.primitive, result.cosine])
      assert.equal(decodePreview(candidate.hash).uvMode, "projected");
  }
});

test("mutating a decoded mesh cannot corrupt later comparisons or cached geometry", () => {
  const p = models.Ring();
  const expected = comparePreview(p);
  const mesh = decodePreview(expected.primitive.hash);
  mesh.positions.fill(0);
  mesh.indices.fill(0);
  assert.deepEqual(comparePreview(p), expected);
  assert.ok(decodePreview(expected.primitive.hash).positions.some((v) => v !== 0));
  assert.ok(decodePreview(expected.primitive.hash).indices.some((v) => v !== 0));
});

test("a flat rectangle selects a plane with a perfect silhouette", () => {
  const p = [0, 0, 0, 2, 0, 0, 2, 1, 0, 0, 1, 0];
  const result = comparePreview(p, { topology: "quads" });
  assert.equal(result.winner, "primitive");
  assert.equal(result.primitive.overlap, 1);
  assert.equal(decodePreview(result.primitive.hash).parts[0].type, "plane");
});
