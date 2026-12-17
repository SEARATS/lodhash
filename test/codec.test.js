import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { encode, decode } from "../index.js";
import { pack, stringify, unpack } from "../format.js";
import { models } from "../demo/models.js";

const triangle = models.Triangle();
const options = { previewOnly: true };
const bytes = (h) => Buffer.from(h.slice(4), "base64url");

test("small mesh terminates before any silhouette data", async () => {
  const hash = await encode(triangle);
  assert.equal(hash, "lh1_AAAAAAABAAAAAQE");
  assert.ok(hash.length < (await encode(triangle, options)).length);
  const result = await decode(hash);
  assert.equal(result.kind, "mesh");
  assert.deepEqual([...result.positions], triangle);
  assert.deepEqual([...result.indices], [0, 1, 2]);
});

test("compressed mesh preserves original coordinates and topology", async () => {
  for (const positions of [triangle, triangle.map((x) => x + 0.25), triangle.map((x) => x + 0.1)]) {
    const indices = new Uint16Array(600).map((_, i) => i % 3);
    const hash = await encode(positions, { indices, resolution: 64 });
    assert.equal(bytes(hash)[0], 0);
    assert.ok(bytes(hash)[1] & 128);
    const mesh = await decode(hash);
    assert.deepEqual([...mesh.positions], positions);
    assert.deepEqual([...mesh.indices], [...indices]);
  }
});

test("smaller previews win and previewOnly disables original geometry", async () => {
  const tiny = await encode(triangle, { resolution: 1 });
  assert.equal(tiny, await encode(triangle, { ...options, resolution: 1 }));
  assert.equal((await decode(tiny)).kind, "preview");
  assert.equal((await decode(await encode(triangle, options))).kind, "preview");
});

test("an eleven-byte preview beats an eleven-byte raw mesh on a tie", async () => {
  const p = [0, 0, 0, 6, 0, 0, 0, 4, 4];
  const hash = await encode(p, { resolution: 6 });
  assert.equal(hash, "lh1_BgQE_3cMIYT_NxM");
  assert.equal((await decode(hash)).kind, "preview");
});

test("the published jet example decodes without the source geometry", async () => {
  const hash = "lh1_EAUP_v____7_MPAA4EKIMcb5Z4whhAAEAAeAA8AB4ABwAHyA_-D__P___8dx4AD4AP6A_wA";
  assert.equal(await encode(models.Jet(), options), hash);
  assert.equal((await decode(hash)).indices.length, 204 * 3);
});

test("equivalent projections ignore vertex numbering, winding and unused points", async () => {
  const expected = await encode(triangle, options);
  const positions = [...triangle.map((x) => x * 4 - 7), 90, 0, 1];
  assert.equal(await encode(positions, { ...options, indices: [2, 1, 0] }), expected);
  assert.equal(await encode([...triangle, ...triangle], options), expected);
});

test("one-cell view yields six outward-facing quads", async () => {
  const { positions, indices } = await decode(await encode(triangle, { resolution: 1 }));
  assert.equal(indices.length, 36);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = Array.from(indices.slice(i, i + 3), (j) => positions.slice(3 * j, 3 * j + 3));
    const u = b.map((x, j) => x - a[j]),
      v = c.map((x, j) => x - a[j]);
    const dot = a.reduce(
      (sum, x, j) => sum + x * (u[(j + 1) % 3] * v[(j + 2) % 3] - u[(j + 2) % 3] * v[(j + 1) % 3]),
      0
    );
    assert.equal(dot, 0.5);
  }
});

test("flat meshes retain one cell of thickness in each orientation", async () => {
  for (let axis = 0; axis < 3; axis++) {
    const p = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    p[3 + ((axis + 1) % 3)] = 1;
    p[6 + ((axis + 2) % 3)] = 1;
    const hash = await encode(p, options);
    assert.equal(unpack(hash).dims[axis], 1);
    const { positions } = await decode(hash);
    assert.ok(positions.every((x, i) => i % 3 !== axis || Math.abs(x) === 1 / 32));
  }
});

test("actual preview meshes are bounded, URL-safe and have valid triangles", async () => {
  for (const make of [models.Jet, models.Ring]) {
    const source = make();
    for (const resolution of [8, 16, 32, 64]) {
      const hash = await encode(source, { resolution });
      assert.match(hash, /^lh1_[\w-]+$/);
      assert.ok(hash.length <= 8 + Math.ceil((3 * resolution ** 2) / 6));
      const { kind, positions, indices } = await decode(hash);
      assert.equal(kind, "preview");
      assert.ok(positions.every((v) => Math.abs(v) <= 0.5));
      assert.ok(indices.length && indices.length % 3 === 0);
      assert.ok(indices.every((i) => i < positions.length / 3));
    }
  }
});

test("both bitstream representations round trip, including partial bytes", () => {
  for (const dims of [
    [1, 1, 1],
    [5, 7, 3],
    [64, 64, 64],
  ]) {
    const [x, y, z] = dims;
    const bits = new Uint8Array(x * y + y * z + z * x);
    for (const pattern of [(i) => i % 2, () => 1, (i) => +(i % 171 < 140)]) {
      const input = bits.map((_, i) => pattern(i));
      assert.deepEqual(unpack(stringify(pack(dims, input))), { dims, bits: input });
    }
  }
});

test("invalid triangles and malformed, oversized or truncated strings fail", async () => {
  for (const p of [[], [1, 2, 3], triangle.map(() => 0), [...triangle.slice(0, 8), NaN]]) {
    await assert.rejects(encode(p), RangeError);
  }
  for (const indices of [
    [0, 1, 9],
    [1, 2],
    [1, 0, 0.5],
    [-1, 1, 0],
  ]) {
    await assert.rejects(encode(triangle, { indices }), RangeError);
  }
  for (const resolution of [-1, 0, 1.5, 65]) await assert.rejects(encode(triangle, { resolution }));
  const hash = await encode(triangle, options);
  for (const bad of [
    null,
    "",
    "lh2_AAAA",
    hash.slice(0, -1),
    hash + "=",
    "lh1_" + "A".repeat(3000),
    stringify([65, 1, 1, 7]),
    stringify([1, 1, 1, 0]),
    stringify([0, 3, 0, 0]),
    stringify([0, 4, 255, 255, 255, 255]),
    stringify([0, 128, 1, 1, 1]),
  ]) {
    await assert.rejects(decode(bad));
  }
});

test("decompression budget is enforced on the expanded stream", async () => {
  const bomb = deflateSync(Buffer.alloc((1 << 20) + 1));
  await assert.rejects(decode(stringify([0, 128, ...bomb])), /exceeds size limit/);
});
