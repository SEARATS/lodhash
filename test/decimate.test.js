import test from "node:test";
import assert from "node:assert/strict";
import { comparePreview, decodePreview, encodePreview, pack } from "../index.js";
import { contour } from "../contour.js";
import { agreement, depthViews } from "../depth.js";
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
  for (const maxChars of [64, 96, 128, 256]) {
    const options = { indices, uvs, maxChars };
    const result = comparePreview(positions, options);
    assert.equal(result.winner, "decimated");
    assert.equal(result.cosine.hash, baseline);
    assert.ok(result.decimated.score >= score);
    if (maxChars === 96) assert.ok(result.decimated.score > score);
    score = result.decimated.score;
    assert.equal(result.decimated.symmetry, 6);
    const full = comparePreview(positions, { ...options, symmetry: false });
    assert.equal(full.decimated.symmetry, 0);
    if (maxChars === 256) assert.ok(result.decimated.hash.length < full.decimated.hash.length);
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
  // Introduce a one-sided detail and verify that folding is still competitive.
  for (let i = 0; i < positions.length; i += 3)
    if (positions[i] < -0.41 && positions[i + 2] > 0) positions[i + 2] -= 0.01;
  const approx = comparePreview(positions, { indices, maxChars: 200 });
  const whole = comparePreview(positions, { indices, maxChars: 200, symmetry: false });
  assert.equal(approx.decimated.symmetry, 6);
  assert.ok(approx.decimated.hash.length < whole.decimated.hash.length);
  assert.ok(approx.decimated.score >= whole.decimated.score - 0.005);
  for (const maxChars of [63, 257, 70.5, NaN])
    assert.throws(() => encodePreview(positions, { indices, maxChars }));
});

test("a simple shape can terminate early without extra records", () => {
  const { positions, indices } = decodePreview(pack([{ type: "cube" }]));
  const before = encodePreview(positions, { indices });
  assert.equal(encodePreview(positions, { indices, maxChars: 128 }), before);
  assert.ok(before.length < 64);
});

test("reflected halves round-trip on all axes with canonical bit padding", () => {
  const rows = Array.from({ length: 96 }, (_, i) => {
    const d = Math.round(Math.abs(47.5 - i) / 4);
    return [d, 96 - d, 2 * d, 96 - 2 * d];
  });
  for (let axis = 0; axis < 3; axis++) {
    for (let flags = 0; flags < 8; flags++) {
      const hash = contour(rows, [1, 1, 1], axis, flags, 256)[0];
      const mesh = decodePreview(hash);
      assert.equal(mesh.symmetry, flags);
      assert.ok(hash.length <= 256);
      const keys = new Set(), points = [];
      for (let j = 0; j < mesh.positions.length; j += 3) {
        const point = Array.from(mesh.positions.slice(j, j + 3), x => Math.round(x * 1e5));
        points.push(point);
        keys.add(point.join());
      }
      for (let k = 0; k < 3; k++) if (flags & (1 << k)) {
        for (const p of points) assert.ok(keys.has(p.map((x, i) => i === k ? -x : x).join()));
      }
      assert.throws(() => decodePreview(hash.slice(0, -1)));
    }
  }
});

test("a depth mismatch is visible even with identical outlines", () => {
  const { positions, indices } = decodePreview(pack([{ type: "cube" }]));
  const source = depthViews({ positions, indices }, [1, 1, 1]);
  const other = depthViews({ positions, indices }, [1, 1, 1]);
  assert.equal(source[0].near.length, 96 * 96);
  assert.equal(agreement(source, other).score, 1);
  other[0].far.fill(72);
  assert.equal(agreement(source, other).overlap, 1);
  assert.ok(agreement(source, other).score < 1);
});

test("a narrow peak consumes nine symbols and stays within budget", () => {
  const rows = Array.from({ length: 96 }, () => [8, 80, 0, 96]);
  const peak = { axis: 1, sign: 1, cut: 62, base: [30, 66, 42, 54], tip: [32, 64, 44, 52] };
  const hash = contour(rows, [1, 1, 1], 0, 1, 64, peak)[2];
  assert.ok(hash.length <= 64);
  const mesh = decodePreview(hash);
  assert.equal(mesh.symmetry, 1);
  assert.ok(mesh.indices.every(i => i < mesh.positions.length / 3));
  assert.throws(() => decodePreview(hash.slice(0, -1)));
  assert.throws(() => decodePreview(hash.slice(0, -9) + "AAAAAAAAA"));
});

test("offline ranking sees a bounded shortlist before UVs are attached", () => {
  const { positions, indices } = decodePreview(pack([{ type: "cube" }]));
  const uvs = new Float32Array(positions.length / 3 * 2);
  const options = { indices, maxChars: 96, uvs };
  const visited = [];
  const rankPreview = ({ hash, score, overlap }) => {
    const mesh = decodePreview(hash);
    assert.ok(!mesh.uvs);
    assert.ok(score >= 0 && score <= overlap && overlap <= 1);
    visited.push(hash);
    return mesh.kind === "decimated" ? 1 : 0;
  };
  const result = comparePreview(positions, { ...options, rankPreview });
  assert.equal(result.winner, "decimated");
  assert.ok(visited.length >= 3 && visited.length <= 6);
  assert.equal(visited.length, new Set(visited).size);
  const hash = encodePreview(positions, { ...options, rankPreview });
  assert.equal(hash, result.decimated.hash);
  assert.ok(hash.length <= 96 && decodePreview(hash).uvs);
  assert.throws(() => encodePreview(positions, { ...options, rankPreview: () => NaN }), /finite/);
  assert.doesNotThrow(() => encodePreview(positions, { indices, rankPreview: assert.fail }));
});
