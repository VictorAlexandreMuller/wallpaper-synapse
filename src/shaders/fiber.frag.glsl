// ─── Optical Fiber Shader (fragment) ────────────────────────────────────────
// Analytic cross-section: gaussian light core (anti-aliased by construction, energy
// preserving under defocus) + soft exponential glow that reads as light diffusing out of
// the fibre cladding. Output is linear HDR radiance, blended additively.
#include <common>

varying float vSide;
varying float vHalfPx;
varying float vSigma;
varying float vPeak;
varying float vGlowPx;
varying vec3 vColor;

void main() {
  float d = abs(vSide) * vHalfPx;
  float core = exp(-0.5 * d * d / (vSigma * vSigma)) * vPeak;
  float glow = exp(-d / vGlowPx) * 0.075 * vPeak;
  float edge = 1.0 - smoothstep(vHalfPx * 0.8, vHalfPx, d);
  gl_FragColor = vec4(vColor * (core + glow) * edge, 1.0);
}
