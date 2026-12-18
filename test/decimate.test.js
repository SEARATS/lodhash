import test from "node:test";
import assert from "node:assert/strict";
import { comparePreview, decodePreview, encodePreview, pack } from "../index.js";
import { simplify } from "../decimate.js";

test("nearly collinear runs collapse but a corner on any edge survives", () => {
  const rows = Array.from({ length: 48 }, (_, i) => [i, 48, i % 2, 40]);
  assert.deepEqual(simplify(rows, 20), [0, 47]);
  rows[12][3] = 21;
  assert.ok(simplify(rows, 4).includes(12));
  assert.equal(simplify(rows, 3).length, 3);
});

test("the cap includes the UV chart and extra stations preserve more steps", () => {
  const steps = Array.from({ length: 10 }, (_, i) => ({
    type: "cube", size: [0.1, i % 2 ? 0.25 : 1, 0.4], center: [(i + 0.5) / 10 - 0.5, 0, 0],
  }));
  const { positions, indices } = decodePreview(pack(steps, { precision: 6 }));
  const uvs = new Float32Array(positions.length / 3 * 2);
  const baseline = encodePreview(positions, { indices, uvs });
  let score = 0;
  for (const maxChars of [64, 96, 128]) {
    const options = { indices, uvs, maxChars };
    const result = comparePreview(positions, options);
    assert.equal(result.winner, "decimated");
    assert.equal(result.cosine.hash, baseline);
    assert.ok(result.decimated.overlap > score);
    score = result.decimated.overlap;
    const hash = encodePreview(positions, options);
    assert.equal(hash, result.decimated.hash);
    assert.ok(hash.length <= maxChars);
    const mesh = decodePreview(hash);
    assert.equal(mesh.kind, "decimated");
    assert.equal(mesh.uvs.length * 3, mesh.positions.length * 2);
    assert.ok(mesh.positions.every(Number.isFinite));
    assert.ok(mesh.indices.every(i => i < mesh.positions.length / 3));
    assert.throws(() => decodePreview(hash.slice(0, -1)));
    assert.throws(() => decodePreview(hash + hash.slice(-5)));
  }
  for (const maxChars of [63, 129, 70.5, NaN])
    assert.throws(() => encodePreview(positions, { indices, maxChars }));
});

test("a simple shape can terminate early without extra records", () => {
  const { positions, indices } = decodePreview(pack([{ type: "cube" }]));
  const before = encodePreview(positions, { indices });
  assert.equal(encodePreview(positions, { indices, maxChars: 128 }), before);
  assert.ok(before.length < 64);
});
