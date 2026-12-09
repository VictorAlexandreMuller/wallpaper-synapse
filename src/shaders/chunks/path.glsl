// ─── path.glsl ──────────────────────────────────────────────────────────────
// Path atlas: every optical fibre, input channel and nexus synapse is a cubic Bézier
// stored as 4 RGBA32F texels. Fibres and photons evaluate the SAME function, so a
// photon always sits exactly on its (breathing) fibre.
//   texel0 = P0.xyz, kind      texel1 = P1.xyz, breathing amplitude
//   texel2 = P2.xyz, freq(Hz)  texel3 = P3.xyz, phase
uniform highp sampler2D uPathTex;
uniform float uFiberMotion;

struct Path {
  vec3 p0; vec3 p1; vec3 p2; vec3 p3;
  float kind; float amp; float freq; float phase;
};

Path fetchPath(int i) {
  vec4 a = texelFetch(uPathTex, ivec2(0, i), 0);
  vec4 b = texelFetch(uPathTex, ivec2(1, i), 0);
  vec4 c = texelFetch(uPathTex, ivec2(2, i), 0);
  vec4 d = texelFetch(uPathTex, ivec2(3, i), 0);
  Path p;
  p.p0 = a.xyz; p.kind = a.w;
  p.p1 = b.xyz; p.amp = b.w;
  p.p2 = c.xyz; p.freq = c.w;
  p.p3 = d.xyz; p.phase = d.w;
  return p;
}

vec3 bezier(Path p, float t) {
  float u = 1.0 - t;
  return u * u * u * p.p0 + 3.0 * u * u * t * p.p1 + 3.0 * u * t * t * p.p2 + t * t * t * p.p3;
}

/**
 * Organic fibre breathing: two octaves of phase-modulated sines whose phase travels along
 * the fibre (a cheap domain warp). Envelope is zero at both ends so endpoints stay fixed.
 * Frequencies are quantized on the CPU (k / PERIOD) so the wrapped clock is seamless.
 */
vec3 pathPos(Path p, float t) {
  vec3 x = bezier(p, t);
  float env = sin(PI * t);
  env *= env;
  float w = TAU * p.freq * uTime + p.phase;
  float a = sin(w + t * 2.6) + 0.45 * sin(2.0 * w + t * 5.3 + 1.7);
  float b = sin(w + 1.9 + t * 3.1) + 0.40 * sin(3.0 * w + t * 4.1 + 0.6);
  float amp = p.amp * uFiberMotion * env;
  x.y += amp * a * 0.5;
  x.z += amp * b;
  return x;
}
