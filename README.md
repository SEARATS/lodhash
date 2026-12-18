# LodHash

A short string that decodes into a rotatable 3D placeholder. Show a shape while the real mesh loads, then swap in the asset when it arrives.

![A procedural jet followed by previews decoded from 24 and 36 characters](https://raw.githubusercontent.com/SEARATS/sp-media/main/lodhash/demo/comparison.png)

The middle jet is **24 characters**.

```text
L2DS6A1ShScZyQRrnSNUrTij
```

Pack a preview from shapes and locally available meshes, or let the encoder fit one. Most single shapes fit in five characters. Curved surfaces can also use compact cosine profiles inspired by [BlurHash](https://blurha.sh/).

**Small meshes can be embedded losslessly.** The encoder compares the final string lengths of the preview, packed geometry and compressed geometry. It embeds the mesh only when strictly shorter. Set `previewOnly: true` to keep original vertices and indices local.

## Try it

Clone the repository and run `node demo/server.js`. Open [the comparison viewer](http://127.0.0.1:4173) to see the original, the cosine profile and the best single primitive. Drag any model to rotate all three. **Cosine bands** controls the hash size. **Detail** changes tessellation without changing the hash. [Manual controls](http://127.0.0.1:4173/demo/index.html) include the assembly, local loader and UV examples.

The library and demo have no dependencies. Run `node --test` for the tests. Developed with Node.js 24.

## Pack a preview from parts

A packet can combine built-in shapes, local assets and other individual LodHashes. The viewer supplies local assets by numeric ID. Only the ID and placement go into the packet. The same ID loads once per decode, even when placed several times.

![Three boxes, a projected checkerboard, and two instances of a local jet on a platform](https://raw.githubusercontent.com/SEARATS/sp-media/main/lodhash/demo/packing.png)

```js
import { pack, unpack, decode } from "./index.js";
import { jet } from "./demo/models.js";

const hash = pack([
  { type: "box", size: [1.9, 0.12, 2.1] },
  { type: "ref", id: 1, center: [0, 0.4, -0.55], size: [1, 0.27, 0.88] },
  { type: "ref", id: 1, center: [0, 0.4,  0.55], size: [1, 0.27, 0.88] },
]);

console.log(hash.length); // 18
console.log(unpack(hash)); // placements only
const mesh = await decode(hash, {
  load(id) {
    if (id === 1) return { positions: jet() };
    throw new Error("Unknown local ID");
  },
});
```

Local IDs run from 0 to 47. Both ends need the same ID mapping. A loader may return a triangle mesh or a promise for one. Mixed packets return `ranges` with the starting index and count for each part in decoded order. Use `{ type: "inline", hash, center, size }` to carry an individual triangle mesh or preview instead. Nested assemblies are unsupported.

Select **Local parts** in the manual viewer to try the loader. For arbitrary input geometry, `encodePreview(positions, { strategy: "primitives", maxParts: 3 })` fits up to three shapes without storing cosine coefficients. The fitter checks for recognizable shapes and separated parts. For a more complex mesh, it intersects three silhouettes, divides the occupied space along any of the three axes and scores boxes, ellipsoids, cylinders, cones and tori against each region. The temporary grid stays in the encoder.

## Choose a precision

Select **Primitives** in the viewer and change **Precision** to trade placement accuracy for a shorter string. Select **Shape set** to compare nine built-in shapes at once. The decoder reads the precision from the hash.

```js
import { encodePreview } from "./index.js";

const hash = encodePreview(positions, {
  indices,
  strategy: "primitives",
  maxParts: 10,
  precision: 4,
});
```

The same option works with `pack(parts, { precision: 4 })` and `encodePrimitives`. For two or more built-in shapes, the length is `3 + parts × (1 + precision)`. Each part takes one shape symbol and six coordinates packed into the remaining symbols.

| Bits per coordinate | 3 parts | 10 parts |
| ---: | ---: | ---: |
| 2 | 12 | 33 |
| 3 | 15 | 43 |
| 4 (default) | 18 | 53 |
| 5 | 21 | 63 |
| 6 | 24 | 73 |

Four bits is the default for placements. At two or three bits, thin features can thicken and nearby parts can overlap. Six bits preserves the original placement format for the original shapes. The setting only affects assemblies. UV charts, inline data and some local references cost extra. The fitter can stop below the requested part limit.

## Combine profiles and primitives

Select **Combined** in the manual viewer to fit one curved body and a few simpler parts. The **Parts** slider includes the body. To try this in code, use the following options with `encodePreview` or `encode`.

```js
const hash = encodePreview(positions, {
  indices,
  strategy: "hybrid",
  maxParts: 4,
  bands: 6,
});
```

The encoder tests a cosine profile on each axis of the largest region. It compares the decoded silhouettes with the source views and adjusts the smaller parts on the placement grid. A simple shape can still use a single primitive. If there is no useful split, the encoder keeps one profile.

With four-bit placements, a six-band profile and three primitives take 40, 46 or 52 characters depending on the symmetry flags. The coefficients retain six bits each. The result can capture a rounded body with distinct attachments, but the parts can overlap or float apart. The encoder does extra work to compare candidates. Decoding only needs the chosen parts.

## UVs

Pass `uvs` alongside `indices`, with one U,V pair per position. Select **UV grid** to inspect the mapping. The decoder returns `uvs` and `uvMode` when UVs are present.

| Mode | What survives |
| --- | --- |
| `exact` | Embedded geometry preserves the submitted UV pairs. The size comparison includes their bytes. |
| `projected` | A six-character chart stores the projection axes, orientation and UV bounds. It approximates one planar region. Separate islands, seams and arbitrary rotations are lost. |
| `per-part` | Assemblies use the UVs supplied by each loaded mesh. If any part has UVs, untextured parts get a planar mapping along their two largest axes. |

## Encode a mesh

```js
import { encode, decode } from "./index.js";
import { jet } from "./demo/models.js";

const hash = await encode(jet(), { bands: 6 });
const { positions, indices, kind, topology } = await decode(hash, { detail: 24 });
```

Pass flat XYZ coordinates, optionally with `{ indices }`. The default topology is `triangles`. The other options are `points`, `lines`, `line-strip`, `line-loop`, `triangle-strip`, `triangle-fan` and `quads`.

When `kind` is `mesh`, the decoder returns the original coordinates and topology. For `spectrum` and `primitives`, it generates normalized indexed triangles. All paths return typed arrays. The synchronous `encodePreview` and `decodePreview` functions handle self-contained previews. Use asynchronous `decode` for local references and embedded geometry.

Select **Triangle** in the manual viewer to try the shortcut. At six bands it fits in 17 characters instead of the 30-character cosine preview. Toggle **Preview only** to compare.

| Encoding | Characters |
| --- | ---: |
| Single primitive | 5 (6 for an icosphere) |
| Two primitives | 13 |
| Three primitives | 18 |
| Cosine curves at the default six bands | 18, 24 or 30 |

Use 3–16 bands per curve and a decode detail of 8–64. More bands can capture finer changes in width and height. Higher detail makes a smoother surface without increasing the hash size.

## Compose a preview

```js
import { encodePrimitives, decode } from "./index.js";

const hash = encodePrimitives([
  { type: "cylinder", size: [2, 1, 2], center: [0, -0.5, 0] },
  { type: "sphere", size: [1.3, 1.3, 1.3], center: [0, 0.5, 0] },
  { type: "cone", size: [1, 1, 1], center: [0, 1.45, 0] },
]);
const { parts, positions, indices } = await decode(hash);
```

Combine up to ten shapes. Use `box` or `cube`, `ellipsoid` or its aliases `sphere` and `uv-sphere`, `icosphere`, `cylinder`, `cone`, `torus`, `plane`, `grid` and `circle`. Sizes are full XYZ extents. Cylinders, cones and tori accept an `axis` of `"x"`, `"y"` or `"z"` (default Y). Set `flip: true` to reverse a cone.

For a plane, grid or filled circle, the axis is the normal and its extent is zero. Detail controls grid subdivisions and icosphere refinement. The automatic fitter can recognize a planar rectangle or disc in primitive mode. Specify a grid or icosphere explicitly to choose its tessellation. Use a local reference for a custom mesh such as Suzanne.

Automatic previews choose a cosine profile unless one primitive scores strictly higher. The score is the intersection over union of the silhouettes across three normalized 48 × 48 orthographic views at detail 24. This measures outline agreement. Internal structure and hidden surfaces can differ even at a perfect score. Multi-part and hybrid fitting remain explicit options.

```js
import { comparePreview } from "./index.js";

const result = comparePreview(positions, { indices, bands: 6 });
console.log(result.cosine.overlap, result.primitive.overlap);
const hash = result[result.winner].hash;
```

## Where it loses detail

Previews use normalized bounds. Keep the source transform and scale separately. Profiles can join disconnected pieces and fill holes. Small features, such as the jet's engines, may disappear. A room can collapse to its exterior box. Materials, textures and animation stay outside the hash. Keep a separate digest for exact identity because different shapes can have the same preview.

## Test models

The optional [downloader](scripts/models.js) covers the [common 3D test model list](https://en.wikipedia.org/wiki/List_of_common_3D_test_models). It verifies SHA-256 checksums and keeps downloads under the Git-ignored `models/` directory. Source URLs are pinned in the [manifest](scripts/sources.js). Some files are reduced or converted versions.

```sh
node scripts/models.js --list
node scripts/models.js bunny teapot
node scripts/models.js
node scripts/check-models.js
```

Run the last command after the full download. It checks each local mesh and prints lengths without saving any preview hashes. Twelve models download automatically. The [Digital Michelangelo Project](https://graphics.stanford.edu/projects/mich/3Darchive.html) handles access to David. The [Phlegmatic Dragon](https://www.dcgi.fel.cvut.cz/eg07/index.php?page=dragon) has no verified download in the manifest. Check each source's usage terms before sharing assets.

See the [experimental L2 format](FORMAT.md) for implementation details.
