// ─── sprite.glsl ────────────────────────────────────────────────────────────
// Shared emissive sprite model (photon heads, nexus nodes, particles, glows).
// A sprite = gaussian core + exponential halo. When defocused it morphs into a
// bokeh disc with a slightly brighter rim, keeping its total energy constant.
//
// Vertex side writes:
//   vQuad  : position inside the quad, in core-radius units
//   vSprite: x = core sigma (=1), y = halo amount, z = bokeh radius (core units), w = halo scale
//   vColor : emitted radiance

vec3 spriteRadiance(vec2 q, vec4 shape, vec3 color) {
  float r = length(q);
  float bokehR = shape.z;
  // gaussian core, widened by defocus with 2-D energy normalisation
  float s2 = 1.0 + bokehR * bokehR * 0.25;
  float core = exp(-0.5 * r * r / s2) / s2;
  // bokeh disc (only when the circle of confusion dominates the core)
  float bk = 0.0;
  if (bokehR > 1.2) {
    float e = r / bokehR;
    float disc = smoothstep(1.0, 0.86, e) * (0.78 + 0.22 * smoothstep(0.55, 0.98, e));
    bk = disc * 2.0 / (bokehR * bokehR);
  }
  float blurMix = smoothstep(1.2, 4.0, bokehR);
  float halo = shape.y * exp(-r / (shape.w + bokehR * 0.5)) / (1.0 + bokehR * 0.35);
  return color * (mix(core, bk, blurMix) + halo);
}
