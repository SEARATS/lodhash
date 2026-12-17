import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { models } from "./sources.js";

const directory = fileURLToPath(new URL("../models/", import.meta.url));
const args = process.argv.slice(2);
const list = args.includes("--list");
const selected = args.filter((x) => x !== "--list");
for (const id of selected)
  if (!Object.hasOwn(models, id)) throw new Error("Unknown model " + id + " (use --list)");

async function digest(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function download(id, { url, sha256 }) {
  const file = join(directory, id + "." + url.split(".").pop().toLowerCase());
  const exists = await stat(file).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (exists) {
    if ((await digest(file)) !== sha256)
      throw new Error("Different local file already exists at " + file);
    return "cached";
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error("HTTP " + response.status);
  const temp = file + "." + randomUUID() + ".part";
  try {
    await pipeline(
      response.body,
      async function* (source) {
        let total = 0;
        for await (const chunk of source) {
          total += chunk.length;
          if (total > 100 * 1024 * 1024) throw new Error("Over 100 MiB");
          yield chunk;
        }
      },
      createWriteStream(temp, { flags: "wx" })
    );
    const hash = await digest(temp);
    if (hash !== sha256) throw new Error("Checksum mismatch");
    await rename(temp, file);
    return hash;
  } finally {
    await rm(temp, { force: true });
  }
}
if (!list) await mkdir(directory, { recursive: true });
for (const id of selected.length ? selected : Object.keys(models)) {
  const entry = models[id];
  if (list || !entry.url) {
    console.log(id, entry.url ?? entry.note + " " + entry.info);
    continue;
  }
  try {
    console.log(id, await download(id, entry));
  } catch (e) {
    console.error(id, e.message, e.cause?.code ?? "");
    process.exitCode = 1;
  }
}
