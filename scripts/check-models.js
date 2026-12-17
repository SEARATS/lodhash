// Smoke-test local downloads without publishing data or writing model hashes.
import { readFile } from "node:fs/promises";
import { encode, decode } from "../index.js";
import { models } from "./sources.js";

function readSTL(data) {
  const n = data.readUInt32LE(80);
  if (data.length !== 84 + 50 * n) throw new Error("Expected a binary STL");
  const positions = new Float32Array(n * 9);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 9; j++) positions[i * 9 + j] = data.readFloatLE(96 + i * 50 + j * 4);
  return { positions };
}

function readText(text, off) {
  const positions = [],
    indices = [];
  let remaining = -1;
  for (const line of text.split("\n")) {
    const clean = line.split("#")[0].trim();
    if (!clean || clean === "OFF") continue;
    if (off && remaining === -1) {
      remaining = parseInt(clean, 10);
      continue;
    }
    if (off ? remaining > 0 : clean.startsWith("v ")) {
      const values = clean.split(/\s+/);
      if (off) remaining--;
      else values.shift();
      positions.push(...values.slice(0, 3).map(Number));
    } else if (off || clean.startsWith("f ")) {
      const polygon = clean
        .split(/\s+/)
        .slice(1)
        .map((s) => {
          const i = parseInt(s, 10);
          return off ? i : i < 0 ? positions.length / 3 + i : i - 1;
        });
      for (let i = 2; i < polygon.length; i++) indices.push(polygon[0], polygon[i - 1], polygon[i]);
    }
  }
  return { positions, indices };
}

for (const [id, { url }] of Object.entries(models)) {
  if (!url) continue;
  const ext = url.split(".").pop();
  try {
    const data = await readFile(new URL("../models/" + id + "." + ext, import.meta.url));
    const { positions, indices } =
      ext === "stl" ? readSTL(data) : readText(data.toString(), ext === "off");
    const hash = await encode(positions, { indices });
    const mesh = await decode(hash);
    if (!mesh.indices.length || !mesh.positions.every(Number.isFinite))
      throw new Error("Invalid preview");
    console.log(
      id,
      (indices?.length ?? positions.length / 3) / 3,
      "triangles",
      hash.length,
      "characters",
      mesh.kind
    );
  } catch (err) {
    console.error(id, err.message);
    process.exitCode = 1;
  }
}
