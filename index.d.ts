export type Topology =
  | "points"
  | "lines"
  | "line-strip"
  | "line-loop"
  | "triangles"
  | "triangle-strip"
  | "triangle-fan"
  | "quads";
export interface PackOptions {
  /** Bits per assembly bound. Defaults to 4. */
  precision?: 2 | 3 | 4 | 5 | 6;
}
export interface EncodeOptions extends PackOptions {
  indices?: ArrayLike<number>;
  topology?: Topology;
  /** Cosine terms per curve, 3–16. Defaults to 6. */
  bands?: number;
  /** Try decimated contours under this total character cap (64–256, auto only). */
  maxChars?: number;
  /** Try mirrored contours for approximately symmetric triangles. Default true. */
  symmetry?: boolean;
  /** Re-rank budgeted 3D triangle finalists. Highest finite value wins. Hash excludes UVs. */
  rankPreview?: (fit: { hash: string; overlap: number; score: number }) => number;
  previewOnly?: boolean;
  /** One UV pair per position. Previews approximate a single chart. */
  uvs?: ArrayLike<number>;
  /** Auto compares cosine and primitive fits, plus contours when budgeted. */
  strategy?: "auto" | "primitives" | "hybrid";
  /** Upper bound for automatic primitive fitting, 1–10. */
  maxParts?: number;
}
type Vec3 = [number, number, number];
export interface Primitive {
  type:
    | "cube"
    | "plane"
    | "grid"
    | "circle"
    | "icosphere"
    | "uv-sphere"
    | "box"
    | "sphere"
    | "ellipsoid"
    | "cylinder"
    | "cone"
    | "torus";
  center?: Vec3;
  /** Full XYZ extents, not radii. */
  size?: Vec3;
  axis?: "x" | "y" | "z";
  /** Cone points toward the negative end of its axis. */
  flip?: boolean;
}
export interface PreviewComparison {
  cosine: { hash: string; overlap: number; score?: number };
  primitive: { hash: string; overlap: number; score?: number };
  decimated?: { hash: string; overlap: number; score?: number; symmetry?: number };
  winner: "cosine" | "primitive" | "decimated";
}
export function comparePreview(
  positions: ArrayLike<number>,
  options?: Pick<EncodeOptions, "indices" | "topology" | "bands" | "uvs" | "maxChars" | "symmetry" | "rankPreview">
): PreviewComparison;
export function encode(positions: ArrayLike<number>, options?: EncodeOptions): Promise<string>;
export function encodePreview(positions: ArrayLike<number>, options?: EncodeOptions): string;
export function encodePrimitives(parts: readonly Primitive[], options?: PackOptions): string;
type Placement = { center?: Vec3; size?: Vec3 };
export type Part =
  | Primitive
  | (Placement & ({ type: "ref"; id: number } | { type: "inline"; hash: string }));
export type PlacedPart = Part & Required<Placement>;
export function pack(parts: readonly Part[], options?: PackOptions): string;
export function unpack(hash: string): PlacedPart[];
export interface LocalMesh {
  positions: ArrayLike<number>;
  indices?: ArrayLike<number>;
  uvs?: ArrayLike<number>;
  topology?: "triangles";
}
export interface DecodeOptions {
  detail?: number;
  load?: (id: number) => LocalMesh | Promise<LocalMesh>;
}
interface Triangles {
  topology: "triangles";
  positions: Float32Array;
  indices: Uint32Array;
  uvs?: Float32Array;
}
export type Preview =
  | Assembly
  | (Triangles & { uvMode?: "projected" } & (
        | { kind: "spectrum" }
        | { kind: "decimated"; symmetry?: number }
        | { kind: "primitives"; parts: Primitive[] }
      ));
export type Assembly = Triangles & {
  kind: "assembly";
  uvMode?: "per-part" | "projected";
  parts: PlacedPart[];
  ranges: { start: number; count: number }[];
};
export type EmbeddedMesh = {
  kind: "mesh";
  topology: Topology;
  positions: Float32Array | Float64Array;
  indices: Uint32Array;
  uvs?: Float32Array | Float64Array;
  uvMode?: "exact";
};
export function decodePreview(hash: string, options?: { detail?: number }): Preview;
export function decode(hash: string, options?: DecodeOptions): Promise<Preview | EmbeddedMesh>;
