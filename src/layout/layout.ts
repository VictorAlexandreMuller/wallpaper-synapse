/**
 * Composition geometry, in world units, derived from the references.
 *
 * Reference 1 is read as a top-down view of the architecture lying on a dark table:
 * its x axis maps to world X, its y axis maps to world Z (top of the image = far = −Z).
 * Reference 2 is the same architecture seen obliquely, with height (Y) and reflections.
 * Pixel measurements were taken on the 7680×4320 reference (scaled to 2576×1449):
 *   world = (px − centre) · 18 / 1449.
 */
export const LAYOUT = {
  /** Matrix rows == fibre target rows (≈50 rows in the reference). */
  rows: 50,
  rowZ0: -5.34,
  rowPitch: 10.68 / 49,

  /** Three input channels: cyan (far), magenta, gold (near). */
  streamZ: [-2.68, 0.0, 2.68] as const,
  /** Source heights (reference 2 shows them stacked on the monolith face). */
  streamY: [2.3, 1.72, 1.14] as const,
  streamX0: -15.15,
  focalX: -8.8,
  streamPitch: 0.152,

  /** Black glass monolith the data emerges from (reference 2, left). */
  monolith: { x: -15.62, halfX: 0.17, height: 3.25, halfZ: 3.95 },

  fiberEndX: -0.82,
  fiberEndY: 0.24,

  /** Computational Nexus: five dot columns between the fibres and the matrix. */
  nodeCols: [-0.534, -0.248, 0.0, 0.273, 0.522] as const,
  nodeY: 0.24,

  /** Binary matrix. */
  matrixX0: 0.78,
  colPitch: 0.162,
  glyphH: 0.172,
  glyphW: 0.104,
  layerY: [0.2, 0.64, 1.1] as const,
  layerXOffset: [0, 0.37, 0.71] as const,
  layerDensity: [1.0, 0.2, 0.09] as const,

  /** Bounds that framing must keep in view (core) and the full extent (all). */
  coreBounds: { min: [-15.4, 0.0, -5.75] as const, max: [13.0, 2.6, 5.75] as const },
  allBounds: { min: [-15.9, 0.0, -6.0] as const, max: [14.6, 3.3, 6.0] as const },
  /** Close-up framing (reference 2): the matrix and fibres fill the frame, the monolith may touch the edge. */
  closeBounds: { min: [-13.6, 0.0, -5.5] as const, max: [12.0, 2.3, 5.5] as const },
} as const;

export function rowZ(r: number): number {
  return LAYOUT.rowZ0 + r * LAYOUT.rowPitch;
}

export function matrixColX(c: number): number {
  return LAYOUT.matrixX0 + c * LAYOUT.colPitch;
}

/** Composition centre used for camera targets and the floor's ambient pool. */
export const CENTER = { x: -0.6, y: 0.4, z: 0.0 };
