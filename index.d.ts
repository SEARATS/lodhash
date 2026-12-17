export type Topology =
  | "points"
  | "lines"
  | "line-strip"
  | "line-loop"
  | "triangles"
  | "triangle-strip"
  | "triangle-fan"
  | "quads";
export interface EncodeOptions {
  indices?: ArrayLike<number>;
  topology?: Topology;
  /** Cosine terms per curve, 3–16. Defaults to 6. */
  bands?: number;
  previewOnly?: boolean;
}
type Vec3 = [number, number, number];
export interface Primitive {
  type: "box" | "sphere" | "ellipsoid" | "cylinder" | "cone" | "torus";
  center?: Vec3;
  /** Full XYZ extents, not radii. */
  size?: Vec3;
  axis?: "x" | "y" | "z";
  /** Cone points toward the negative end of its axis. */
  flip?: boolean;
}
export function encode(positions: ArrayLike<number>, options?: EncodeOptions): Promise<string>;
export function encodePreview(positions: ArrayLike<number>, options?: EncodeOptions): string;
export function encodePrimitives(parts: readonly Primitive[]): string;
export type Preview = { topology: "triangles"; positions: Float32Array; indices: Uint32Array } & (
  | { kind: "spectrum" }
  | { kind: "primitives"; parts: Primitive[] }
);
export function decodePreview(hash: string, options?: { detail?: number }): Preview;
export function decode(
  hash: string,
  options?: { detail?: number }
): Promise<
  | Preview
  | {
      kind: "mesh";
      topology: Topology;
      positions: Float32Array | Float64Array;
      indices: Uint32Array;
    }
>;
