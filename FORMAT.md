# LodHash L2

The literal prefix `L2` introduces a sequence of six-bit symbols from the alphabet `ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_`. There is no padding. This experimental format supersedes the initial `lh1_` prototype. The decoder rejects the earlier raw geometry mode.

## Header

Read the first symbol after the prefix as an integer H. If H equals 60, read a packed mesh immediately. If H equals 63, read an assembly immediately. Values 61 and 62 are reserved. Otherwise the longest axis A is H modulo 3, with X, Y and Z numbered 0–2. Its extent is 1. The next two symbols are the extents along U = (A + 1) modulo 3 and V = (A + 2) modulo 3, in units of 1/63. Both must be positive.

The mode is floor(H / 3).

| Mode | Meaning |
| --- | --- |
| 0–3 | Cosine profiles with two flag bits |
| 4–5 | Reserved |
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

A torus has major radius 0.375 and radial tube radius 0.125 before stretching to fit its box. A single primitive is centered at the origin.

## Assemblies

After `L2_`, consume two to ten records of seven symbols each. Each contains a primitive ID, three center coordinates and three extents, in XYZ order. Decode each center coordinate as (s − 31) / 62 with s ≤ 62. Decode each extent as s / 63 with s ≥ 1. Normalize the combined bounding box before quantizing and sort the encoded records lexicographically by ASCII value. Generate each part separately, translate it to its center and concatenate the triangles. Overlapping surfaces remain separate.

## Embedded mesh

The marker `L28` is followed by unpadded base64url bytes. Read the first byte as flags.

| Bits | Field |
| --- | --- |
| 0–1 | XYZ element type. 0 = signed byte, 1 = float32, 2 = float64, 3 = reserved |
| 2–3 | Index type. 0 = implicit, 1 = uint8, 2 = uint16, 3 = uint32 |
| 4–6 | Topology in order from 0 to 7. Triangles, triangle strip, triangle fan, quads, points, lines, line strip, line loop |
| 7 | Raw DEFLATE compression of the remaining bytes |

The body uses little-endian values. With implicit indices the body consists of XYZ triples. With explicit indices it holds a uint32 vertex count followed by XYZ triples and then the indices. Each index must be in range. Expanded bodies are limited to 1 MiB.

Use the narrowest lossless coordinate type and index width for the vertex table. Compression must strictly shorten the body. Include all header and encoding overhead when comparing the final lengths. Ties keep the preview. The general encoder and decoder use native compression streams. The synchronous preview functions never write or accept these packets.
