# LodHash

Show a rotatable 3D preview before the full asset arrives. LodHash turns a triangle mesh into a short URL-safe string. A viewer can reconstruct positions and triangle indices from that string alone.

![A procedural jet and two decoded previews. The 16-cell preview uses 75 characters and the 32-cell preview uses 199.](demo/comparison.png)

The 16-cell jet above fits in this string.

```text
lh1_EAUP_v____7_MPAA4EKIMcb5Z4whhAAEAAeAA8AB4ABwAHyA_-D__P___8dx4AD4AP6A_wA
```

## Try it

Run `node demo/server.js` from a checkout and open [the local viewer](http://127.0.0.1:4173). Drag either model to rotate both. Change the grid resolution, or switch to **Triangle** and toggle **Preview only** to see the size decision.

Run `node --test` for the tests. The library and demo use native JavaScript modules and browser compression streams. No install step is needed. Tested on Node.js 24.

## Encode and decode

```js
import { encode, decode } from "./index.js";

const positions = new Float32Array([0, 0, 0,  1, 0, 0,  0, 1, 1]);
const hash = await encode(positions, { resolution: 16 });
const result = await decode(hash);

console.log(hash);        // lh1_AAAAAAABAAAAAQE
console.log(result.kind); // mesh
```

Pass flat XYZ coordinates. For indexed meshes, pass `{ indices, resolution }` as the second argument. Otherwise every three vertices form one triangle. Resolution sets the longest grid dimension, from 1 to 64 cells, and defaults to 16.

| Decoded kind | What the viewer receives |
| --- | --- |
| `preview` | An approximate surface centered at the origin, with its longest dimension scaled to one unit |
| `mesh` | Original coordinate values and triangle order, in source space |

Both paths return typed arrays named `positions` and `indices`. Keep the original transform and bounds separately if the preview has to line up with other objects.

**By default a hash can contain the original geometry.** Set `previewOnly: true` when the source geometry must stay local. Neither path includes materials, UVs, textures, normals or animation.

## How it works

1. Project the triangles onto the XY, YZ and ZX planes. Store the three silhouettes as packed bits or runs, whichever fits in fewer bytes.
2. Compare that preview against the original coordinates and indices packed losslessly, with and without DEFLATE. Count the headers too. If the mesh is strictly smaller, a zero marker tells the decoder to read it directly. Ties keep the preview.
3. For a preview, keep the grid cells visible in all three silhouettes. Merge neighboring exposed faces into rectangles and return triangles for rendering.

A larger grid sharpens edges. It cannot recover cavities hidden in every view. Thin surfaces gain thickness, and separate parts can appear joined. Two meshes can share the same preview, so keep a separate content digest for exact cache identity.

The [version 1 format](FORMAT.md) is experimental. All examples are generated from [procedural geometry](demo/models.js).
