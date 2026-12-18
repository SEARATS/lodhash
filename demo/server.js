import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const files = new Set([
  "/index.js",
  "/boxes.js",
  "/uv.js",
  "/records.js",
  "/format.js",
  "/packed.js",
  "/surface.js",
  "/spectrum.js",
  "/primitives.js",
  "/demo/index.html",
  "/demo/compare.html",
  "/demo/models.js",
  "/demo/render.js",
]);
const port = Number(process.env.PORT ?? 4173);
createServer(async (req, res) => {
  const path = req.url === "/" ? "/demo/compare.html" : req.url;
  if (!files.has(path)) return res.writeHead(404).end();
  try {
    const data = await readFile(new URL(".." + path, import.meta.url));
    res.setHeader("Content-Type", path.endsWith(".js") ? "text/javascript" : "text/html");
    res.end(data);
  } catch {
    res.writeHead(500).end();
  }
}).listen(port, "127.0.0.1", () => console.log("http://127.0.0.1:" + port));
