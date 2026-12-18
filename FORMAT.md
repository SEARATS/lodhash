# LodHash L2

The literal prefix `L2` introduces a sequence of six-bit symbols from the alphabet `ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_`. There is no padding. This experimental format supersedes the initial `lh1_` prototype. The decoder rejects the earlier raw geometry mode.

## Header

Read the first symbol after the prefix as an integer H. H = 60 or 61 selects packed geometry without or with UVs, respectively. H = 62 selects a projected UV chart. H = 63 selects an assembly. These four codes and H = 12–17 dispatch immediately. H = 12–16 selects a variable-precision assembly and H = 17 selects an extended single primitive. Otherwise the longest axis A is H modulo 3, with X, Y and Z numbered 0–2. Its extent is 1. The next two symbols are the extents along U = (A + 1) modulo 3 and V = (A + 2) modulo 3, in units of 1/63. Both must be positive.

The mode is floor(H / 3).

| Mode | Meaning |
| --- | --- |
| 0–3 | Cosine profiles with two flag bits |
| 4–5 | Assembly or extended primitive dispatch |
| 6–19 | Single primitive with ID = mode − 6. Stop after the five-character header. |
| 20 | Packet dispatch as described above |

## Cosine profiles

The encoder rasterizes three orthographic views on 48 × 48 grids normalized independently along each axis. For each slice along A it measures the first and last covered cells along U and V. In normalized coordinates from −1 to 1, these determine a center and a radius. Symmetric profiles can omit the center curve. Empty slices contribute zero.

One additional symbol selects a cross-section. The normalized boundary coordinates x and y satisfy the corresponding equation.

| Symbol value | Boundary |
| --- | --- |
| 0 | x² + y² + 36x²y² = 1 |
| 1 | abs(x) + abs(y) = 1 |
| 2 | x² + y² = 1 |
| 3 | x⁶ + y⁶ = 1 |

The remaining symbols contain equal-length series for radius U, radius V, then center U if bit 0 is set, then center V if bit 1 is set. Omitted centers are zero. Infer the number of bands from the remaining length divided by the number of curves. Each curve carries 3 to 16 coefficients.

For N input samples, coefficient k is the average of `value[i] × cos(π × (i + 0.5) × k / N)`, doubled for k > 0. Encode c as `31 + sign(c) × min(31, round(31 × sqrt(abs(c))))`. Symbol 63 is reserved in coefficient data.

For each symbol s, let q = (s − 31) / 31. Recover c = q × abs(q). Evaluate each series at t in [0,1] by summing `c[k] × cos(π × k × t)`. Clamp the radius to [1/48,1] and the center to [radius − 1,1 − radius]. Scale each cross-section by its two radii, add its center, then multiply by half the corresponding extent. The axial position is t − 0.5. Connect adjacent rings and cap both ends.

## Primitive IDs

| ID | Shape |
| --- | --- |
| 0 | Box |
| 1 | Ellipsoid, including spheres |
| 2–4 | Cylinder along X, Y or Z |
| 5–7 | Cone pointing along positive X, Y or Z |
| 8–10 | Cone pointing along negative X, Y or Z |
| 11–13 | Torus around X, Y or Z |
| 14 | Icosphere |
| 15–17 | Plane normal to X, Y or Z |
| 18–20 | Grid normal to X, Y or Z |
| 21–23 | Filled circle normal to X, Y or Z |

After `L2R`, read selector S. For S = 0–2, generate an icosphere with major axis S and read two positive extent ratios in ascending order of the remaining axes. For S = 3–20, the shape ID is 15 + floor((S − 3) / 2). Its normal extent is zero. Of the two other axes in ascending order, (S − 3) modulo 2 selects the major axis. Read one positive ratio for the remaining extent. All ratios are in units of 1/63 and the major extent is 1. Reject trailing data.

A torus has major radius 0.375 and radial tube radius 0.125 before stretching to fit its box. A single primitive is centered at the origin.

## Variable-precision assemblies

`L2M` through `L2Q` select P = H − 10 bits per coordinate (2–6). Read one to ten records to the end of the string. Each starts with one tag followed by P symbols. Read those symbols as a big-endian integer of 6P bits. From most to least significant, extract six P-bit values for X low, X high, Y low, Y high, Z low and Z high. With N = 2ᴾ − 1, each decoded bound is value / N − 0.5.

Normalize the assembly about its bounding box center using its longest span. Round each endpoint to the nearest grid line, breaking ties toward the higher value. If both ends of a positive extent coincide after rounding, use the cell containing the midpoint. The bounds must increase strictly except along the normal of a planar primitive, where they must coincide.

| Tag | Meaning |
| --- | --- |
| 0–23 | Primitive ID |
| 24–25 | Inline hash with length 64 × (tag − 24) plus the next symbol |
| 26–62 | Local reference with ID = tag − 26 |
| 63 | Local reference with ID 37–47 in one additional symbol |

The default placement precision is four bits. The same inline payload, sorting and length rules as the original layout apply. At six bits the encoder retains the original layout whenever all built-in shapes have IDs below 14.

## Original assemblies

After `L2_`, consume one to ten records, with a maximum total length of 256 characters. Each starts with seven symbols for a tag, three center coordinates and three extents, in XYZ order. Tags 0–13 are primitive IDs, and tags 16–63 are local references with ID = tag − 16.

Tags 14 and 15 introduce an inline hash. Read a length symbol after the seven placement symbols. The payload length is 64 × (tag − 14) plus that symbol. Read exactly that many symbols and prepend `L2` to recover the hash. Only individual triangle meshes and previews are supported. Nested assemblies are rejected. Records are sorted before concatenation. Local references need a shared loader, and their data is never in the string.

Decode each center coordinate as (s − 31) / 62 with s ≤ 62. Decode each extent as s / 63 with s ≥ 1. Normalize the combined bounding box before quantizing and sort the encoded records lexicographically by ASCII value. Generate each part separately, translate it to its center and concatenate the triangles. Overlapping surfaces remain separate.

## Hybrid previews

The hybrid strategy uses an ordinary assembly containing one inline cosine profile and one or more primitives. The profile has unit extents and can use any major axis. Normalize the decoded profile to its own bounds before applying its placement, as for any inline part. A profile of length L contributes L − 1 symbols beyond the normal record cost, including the length symbol and omitting the two-character prefix. A self-contained assembly can carry a projected UV chart.

## Projected UV chart

After `L2-`, read one projection symbol and four ordered endpoints U0, U1, V0, V1. The projection symbol modulo six selects XY, YX, XZ, ZX, YZ or ZY. Symbols 0–5 use endpoints divided by 63. Symbols 6–11 represent tiled UVs as (endpoint − 32) / 4, clamped on encoding to [−8, 7.75]. Other symbols are reserved. Prepend `L2` to the rest to recover a self-contained preview. Linearly map each projected axis from the decoded bounds to its corresponding endpoints.

## Embedded mesh

The marker `L28` (XYZ) or `L29` (XYZ with UVs) is followed by unpadded base64url bytes. Read the first byte as flags.

| Bits | Field |
| --- | --- |
| 0–1 | XYZ element type. 0 = signed byte, 1 = float32, 2 = float64, 3 = reserved |
| 2–3 | Index type. 0 = implicit, 1 = uint8, 2 = uint16, 3 = uint32 |
| 4–6 | Topology in order from 0 to 7. Triangles, triangle strip, triangle fan, quads, points, lines, line strip, line loop |
| 7 | Raw DEFLATE compression of the remaining bytes |

The body uses little-endian values. The body contains XYZ triples followed in UV mode by a separate array of UV pairs in the same numeric type. With explicit indices, prefix the body with a uint32 vertex count and append the indices after all attributes. Each index must be in range. Expanded bodies are limited to 1 MiB.

Use the narrowest lossless coordinate type and index width for the vertex table. Compression must strictly shorten the body. Include all header and encoding overhead when comparing the final lengths. Ties keep the preview. The general encoder and decoder use native compression streams. The synchronous preview functions never write or accept these packets.

## Budgeted contours

Pass `maxChars` from 64 through 256 to `encodePreview` in automatic mode. This limit includes the optional six-symbol UV chart. A simple shape may finish early. Omitting the budget keeps the original primitive and cosine selection.

For triangle surfaces with three nonzero extents, the encoder samples nearest and farthest depths on three orthogonal 96 × 96 grids. Each occupied ray in the union contributes one possible point. A ray missing on either mesh scores zero. A shared ray scores one minus the sum of the two endpoint errors in grid units divided by 96, with each error capped at 24. The `score` field averages these values. The separate `overlap` field measures silhouette IoU. A penalty of 0.00008 per character favors shorter contours in close calls. These measures can miss interiors and subpixel features.

For budgeted 3D triangles, an optional synchronous `rankPreview` callback can re-rank the cosine, primitive and up to four highest-ranked contour fits. It receives a geometry-only `hash`, silhouette `overlap` and depth `score` for each. The highest finite return value wins, including any size preference the caller wants. The encoder attaches the optional chart afterwards. This affects selection only and leaves the packet and reported depth scores unchanged.

A reflection score of at least 0.88 makes an axis eligible for folding. The encoder tests both full and folded contours. Set `symmetry: false` to disable folding. Decoded contours expose a `symmetry` mask where X, Y and Z use bits 1, 2 and 4 respectively. This is a rendering approximation, never an identity test.

### 96-cell packets

Extended codes 30 through 38 after `L2R` use the same section and axis convention as below, subtracting 30. After the three extent symbols come two symbols for flags and station count. The low three flag bits are the reflection mask. The high three bits select a single optional tapered protrusion (0 absent, 1–3 positive X/Y/Z, 4–6 negative X/Y/Z).

Pack consecutive fields most significant bit first into six-bit symbols, padding the last symbol on the right with zeroes. Station indices use seven bits from 0 through 95 or six bits from 0 through 47 for a folded sweep. Both endpoints are required and indices strictly increase. Each transverse interval uses two seven-bit coordinates in [0,96]. A reflected interval uses a single six-bit radius about 48. Reflect longitudinal records in reverse order around 47.5 before joining the rings.

A protrusion adds nine symbols after the padded stream. These give its base height from the opposite face and two rectangles of four bounds each (base and tip), all in units of 1/63. This lets a narrow feature extend beyond the main contour without stretching the entire cross section.

### 48-cell packets

Extended codes 21 through 29 after `L2R` represent decimated contours. Subtract 21, then divide by three. The quotient selects a diamond, octagonal or rectangular cross section. The remainder selects its axis. Three symbols give the X, Y and Z extents in units of 1/63. The largest is 63.

Each subsequent five-symbol record gives a station index from 0 to 47 and two inclusive lower and exclusive upper bounds on the other axes, in cyclic order on a 48-cell grid. The first station is 0, the last is 47 and indices strictly increase. Keep splitting the segment with the largest linear interpolation error until the error is at most one cell or the next station would exceed the budget. The decoder joins successive rings and caps both ends. The resulting mesh can bridge gaps between disconnected components. No source vertices or triangle indices are stored.
