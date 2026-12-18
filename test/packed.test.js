import { test } from "node:test";
import assert from "node:assert/strict";
import { encode, decode, encodePreview, decodePreview } from "../index.js";
import { models } from "../demo/models.js";
import { tryPacked } from "../packed.js";

test("a smaller mesh ends the preview path before its first coefficient", async () => {
  const p = models.Triangle();
  const hash = await encode(p);
  assert.equal(hash, "L28AAAAAAEAAAABAQ");
  const decoded = await decode(hash);
  assert.equal(decoded.kind, "mesh");
  assert.equal(decoded.topology, "triangles");
  assert.deepEqual([...decoded.positions], p);
  assert.deepEqual([...decoded.indices], [0, 1, 2]);
  const preview = await encode(p, { previewOnly: true });
  assert.equal(preview, encodePreview(p));
  assert.ok(hash.length < preview.length);
  assert.equal((await decode(preview)).kind, "spectrum");
  assert.throws(() => decodePreview(hash));
});

test("compare final character counts including flags and base64, keeping the preview on ties", async () => {
  const p = models.Triangle();
  const hash = await encode(p);
  assert.equal(await tryPacked(p, {}, hash.length), null);
  assert.equal(await tryPacked(p, {}, hash.length + 1), hash);
  const flat = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  assert.equal(await encode(flat, { bands: 3 }), encodePreview(flat, { bands: 3 }));
});

test("lossless DEFLATE preserves indices, float32, float64, and signed byte positions", async () => {
  const indices = Uint16Array.from({ length: 600 }, (_, i) => i % 3);
  for (const offset of [0, 0.25, 0.1]) {
    const p = models.Triangle().map((v) => v + offset);
    const hash = await encode(p, { indices, bands: 16 });
    assert.ok(hash.length < encodePreview(p, { indices, bands: 16 }).length);
    assert.ok(Buffer.from(hash.slice(3), "base64url")[0] & 128);
    const result = await decode(hash);
    assert.equal(result.kind, "mesh");
    assert.deepEqual([...result.positions], p);
    assert.deepEqual([...result.indices], [...indices]);
  }
});

test("baked inputs preserve topology", async () => {
  for (const topology of [
    "points",
    "lines",
    "line-loop",
    "line-strip",
    "triangle-strip",
    "triangle-fan",
    "quads",
  ]) {
    // Irregular points avoid an accidental five-character primitive match.
    const p = [0, 0, 0, 5, 1, 2, 2, 6, 2, 1, 1, 5];
    const h = await encode(p, { topology, bands: 16 });
    const m = await decode(h);
    assert.equal(m.kind, "mesh");
    assert.equal(m.topology, topology);
    assert.deepEqual([...m.positions], p);
  }
});

test("malformed packed meshes cannot force arbitrary output allocations", async () => {
  for (const bytes of [
    [0, 1],
    [3, 1, 2, 3],
    [4, 255, 255, 255, 255, 0],
    [128, 255, 255, 255],
    [4, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1],
  ]) {
    await assert.rejects(decode("L28" + Buffer.from(bytes).toString("base64url")));
  }
  await assert.rejects(decode("L28" + "A".repeat(77)));
});
