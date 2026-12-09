// ─── common.glsl ────────────────────────────────────────────────────────────
// Globals shared by every SYNAPSE material (one uniform object, many programs),
// integer hashing, palette lookup. Included in vertex and fragment stages.
precision highp float;
precision highp int;

#define PERIOD 4096.0
#define PI 3.14159265359
#define TAU 6.28318530718

uniform float uTime;        // wrapped seconds (see src/core/time.ts)
uniform float uFlowClock;   // wrapped, integrated flow speed
uniform float uGlyphClock;  // wrapped, integrated glyph update rate
uniform vec2  uResolution;  // size of the current render target, px
uniform float uPixelScale;  // uResolution.y / 2160 → widths authored at 4K
uniform float uPass;        // 0 main · 1 planar reflection · 2 floor emission capture
uniform float uFocusDist;   // world units
uniform float uAperture;    // CoC (px @2160p) per unit of relative defocus
uniform float uMaxCoc;      // px @2160p
uniform vec3  uPalBlue;
uniform vec3  uPalCyan;
uniform vec3  uPalMagenta;
uniform vec3  uPalGold;
uniform vec3  uPalWhite;
uniform vec3  uPalAccent;
uniform vec3  uChannelGain; // user intensity: cyan, magenta, gold
uniform float uResonance;   // 0..1 Quantum Resonance envelope
uniform vec4  uAudio;       // bass, mid, high, level (all 0 when disabled)

// PCG-style integer hash → stable across GPUs, no sin() precision issues.
uint pcgHash(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
float hashU(uint v) { return float(pcgHash(v)) * (1.0 / 4294967296.0); }
float hash3i(int a, int b, int c) {
  return hashU(uint(a) * 0x8da6b343u ^ uint(b) * 0xd8163841u ^ uint(c) * 0xcb1ab31fu);
}
float hash1f(float x) { return hashU(floatBitsToUint(x)); }

/** Wrapped clock difference in (−PERIOD/2, PERIOD/2]. */
float wrapDiff(float d) {
  return d < -0.5 * PERIOD ? d + PERIOD : (d > 0.5 * PERIOD ? d - PERIOD : d);
}

/** Family index: 0 matrix blue · 1 cyan · 2 magenta · 3 gold · 4 white · 5 accent cyan. */
vec3 famColor(float f) {
  int i = int(f + 0.5);
  if (i == 0) return uPalBlue * uChannelGain.x;
  if (i == 1) return uPalCyan * uChannelGain.x;
  if (i == 2) return uPalMagenta * uChannelGain.y;
  if (i == 3) return uPalGold * uChannelGain.z;
  if (i == 4) return uPalWhite;
  return uPalAccent * uChannelGain.x;
}

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
