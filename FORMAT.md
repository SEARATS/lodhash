# LodHash v1

Each string begins with `lh1_` followed by unpadded base64url. Byte counts below refer to the decoded binary payload. A valid string is at most 2,056 characters. Multi-byte values are little-endian.

## Dispatch

Inspect the first byte before allocating any grid. Zero ends the preview path immediately and selects an embedded mesh. Every other valid first byte encodes the X dimension and a compression flag.

## Silhouettes

The first three bytes hold X, Y and Z dimensions. Each is in 1…64. The high bit of the X byte selects run-length encoding. The longest dimension is the requested resolution. Each other dimension is the nearest integer proportional to its source extent, with ties rounded up and a minimum of one cell.

The encoder uses the bounding box of referenced vertices. It projects each triangle into grid coordinates and fills the span intersecting each row. Flat axes use the center of their single cell. Masks are concatenated without alignment gaps.

| Plane | Bit count | Offset within mask |
| --- | ---: | --- |
| XY | X × Y | y × X + x |
| YZ | Y × Z | z × Y + y |
| ZX | Z × X | x × Z + z |

A set bit means covered. Literal bytes store the earliest bit in the least significant position, with zero padding at the end. Run bytes use the high bit for the value and the remaining seven bits for length minus one. Split long runs at 128 bits. Choose runs only if strictly shorter.

A cell belongs to the visual hull when all three corresponding bits are set. Map a grid corner on axis A to `(corner - A / 2) / max(X, Y, Z)`. Exterior faces have counterclockwise winding when viewed from outside.

## Embedded mesh

Byte zero is zero. Byte one holds these flags.

| Bits | Meaning |
| --- | --- |
| 0–1 | Coordinate type. 0 = signed byte, 1 = binary32, 2 = binary64. 3 is reserved. |
| 2–3 | Index type. 0 = implicit triangle list, 1 = uint8, 2 = uint16, 3 = uint32. |
| 4–6 | Reserved, must be zero |
| 7 | Remaining bytes form one zlib-wrapped DEFLATE stream |

For implicit triangles the body contains only XYZ triples, nine numbers per triangle. An indexed body begins with a uint32 vertex count, followed by that many XYZ triples. The rest is a list of index triples. All indices must be in range.

Choose the narrowest exact coordinate type and an index type that covers the vertex table. Preserve vertex order. The encoder considers bodies up to 1 MiB, and decoders must bound expansion at that size. Prefer the raw body on a compression tie. The complete packet, including both header bytes, must beat the preview to be selected automatically.

Different compressors may produce different valid bytes. Compare geometry independently when exact identity matters.
