// ─── vertex.glsl ────────────────────────────────────────────────────────────
// Vertex-stage helpers: projected pixel density and shader-integrated depth of field.
// DoF is applied per element (lines widen, sprites become bokeh discs, glyphs soften)
// because the scene is almost entirely additive light with no depth to post-blur.

/** Pixels per world unit at a given view depth in the current render target. */
float pxPerUnit(float depth) {
  float d = isOrthographic ? 1.0 : max(depth, 1e-3);
  return projectionMatrix[1][1] * 0.5 * uResolution.y / d;
}

/** Circle-of-confusion diameter in px of the current target. */
float cocPx(float depth) {
  if (uPass > 1.5) return 0.0;
  float c = uAperture * abs(depth - uFocusDist) / max(depth, 1e-3);
  return min(c, uMaxCoc) * uPixelScale;
}

/** Light reaching the floor falls off with the emitter's height (emission capture only). */
float captureAtten(float y) {
  return uPass > 1.5 ? 1.0 / (1.0 + 0.9 * y * y) : 1.0;
}

/** Collapse a vertex outside clip space (cheap instance culling). */
const vec4 CULLED = vec4(2.0, 2.0, 2.0, 1.0);
