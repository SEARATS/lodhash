export interface EncodeOptions {
  /** Optional triangle indices. Without these, each nine coordinates form a triangle. */
  indices?: ArrayLike<number>;
  /** Grid cells along the longest axis, from 1 to 64. Defaults to 16. */
  resolution?: number;
  /** Never embed original geometry, even when smaller than the preview. */
  previewOnly?: boolean;
}

/** Encode XYZ triangles into a URL-safe preview or smaller lossless mesh. */
export function encode(positions: ArrayLike<number>, options?: EncodeOptions): Promise<string>;

/** Previews are centered and unit-long. Embedded meshes retain source coordinates. */
export function decode(hash: string): Promise<{
  kind: "preview" | "mesh";
  positions: Float32Array | Float64Array;
  indices: Uint32Array;
}>;
