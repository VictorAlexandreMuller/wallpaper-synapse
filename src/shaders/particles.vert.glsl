// ─── Particles (vertex) ─────────────────────────────────────────────────────
// Stateless GPU particles — zero CPU cost, positions are pure functions of time.
//   AMBIENT     : suspended energy motes drifting on slow Lissajous paths through the room,
//                 twinkling, softly repelled/attracted around the cursor ("Photon Attraction").
//   DISSIPATION : data leaving the matrix (Region E): born at the ragged far end of a row,
//                 drifting away and up while fading into the dark.
// Lifetimes / frequencies are quantized to divisors of PERIOD (seamless wrapped clock).
#include <common>
#include <vertex>

attribute vec4 aSeed; // 4 random numbers per particle

uniform float uKind;          // 0 ambient · 1 dissipation
uniform float uGain;
uniform vec3 uBoxMin;
uniform vec3 uBoxSize;
uniform vec4 uCursor;         // world xyz, strength
uniform vec4 uMatrix;         // x0, colPitch, rowZ0, rowPitch
uniform float uCols;
uniform float uLayerY0;
uniform float uRows;

varying vec2 vQuad;
flat varying vec4 vSprite;
flat varying vec3 vColor;

float qf(float hz) { return floor(hz * PERIOD + 0.5) / PERIOD; }

void main() {
  vec3 P;
  float inten;
  float sizeW;
  vec3 col;
  if (uKind < 0.5) {
    vec3 base = uBoxMin + aSeed.xyz * uBoxSize;
    vec3 f = vec3(qf(mix(0.004, 0.016, aSeed.w)), qf(mix(0.005, 0.02, fract(aSeed.w * 7.3))), qf(mix(0.004, 0.015, fract(aSeed.w * 13.1))));
    vec3 ph = vec3(aSeed.x, aSeed.y, aSeed.z) * 37.0;
    vec3 amp = vec3(2.2, 0.35, 1.6);
    P = base + amp * sin(TAU * f * uTime + ph);
    P.y = max(P.y, 0.15);
    // cursor interaction: gentle swirl around the pointer
    vec3 d = P - uCursor.xyz;
    float r2 = dot(d, d);
    float infl = uCursor.w * exp(-r2 / 6.0);
    P += normalize(vec3(-d.z, 0.0, d.x) + 1e-4) * infl * 0.9 + normalize(d + 1e-4) * infl * 0.35;
    float tw = qf(mix(0.08, 0.3, fract(aSeed.w * 3.7)));
    float twinkle = 0.55 + 0.45 * sin(TAU * tw * uTime + aSeed.x * 50.0);
    inten = mix(0.04, 0.22, aSeed.y * aSeed.y) * twinkle * (1.0 + uAudio.z * 1.2 + infl * 2.0);
    sizeW = mix(0.012, 0.03, aSeed.z);
    float h = fract(aSeed.w * 91.7);
    col = h < 0.7 ? mix(famColor(0.0), famColor(1.0), aSeed.x) : (h < 0.82 ? famColor(3.0) : (h < 0.92 ? famColor(2.0) : uPalWhite));
  } else {
    float n = floor(mix(PERIOD / 9.0, PERIOD / 4.5, aSeed.w));     // cycles per PERIOD
    float L = PERIOD / n;                                           // lifetime 4.5–9 s
    float ph = uTime / L + aSeed.x;
    float cycle = mod(floor(ph), n);
    float a = fract(ph);
    float h1 = hash3i(int(aSeed.y * 65536.0), int(cycle), 3);
    float h2 = hash3i(int(aSeed.y * 65536.0), int(cycle), 5);
    float h3 = hash3i(int(aSeed.y * 65536.0), int(cycle), 7);
    float row = floor(h1 * uRows);
    // same row-length law as the glyph shader (layer 0)
    float rowH = hash3i(int(row), 7, 0);
    float rowLen = mix(0.4, 1.0, pow(rowH, 0.75)) * uCols;
    float startCol = rowLen * mix(0.62, 1.02, h2);
    P = vec3(uMatrix.x + startCol * uMatrix.y, uLayerY0, uMatrix.z + row * uMatrix.w);
    float sw = qf(0.21);
    P.x += a * mix(0.6, 2.2, h3);
    P.y += a * a * mix(0.25, 1.1, h2) ;
    P.z += sin(TAU * sw * uTime + h1 * 30.0) * 0.12 * a;
    float env = smoothstep(0.0, 0.15, a) * (1.0 - smoothstep(0.45, 1.0, a));
    inten = env * mix(0.15, 0.6, h3) * (1.0 + uResonance * 1.5);
    sizeW = mix(0.012, 0.026, h2) * (1.0 + a * 0.6);
    float hc = fract(h1 * 13.0);
    col = hc < 0.75 ? mix(famColor(0.0), famColor(5.0), h2) : (hc < 0.88 ? famColor(3.0) : famColor(2.0));
  }

  vec4 vp = viewMatrix * vec4(P, 1.0);
  float depth = -vp.z;
  float ppu = pxPerUnit(depth);
  float coc = cocPx(depth);
  float minPx = uPass > 1.5 ? 1.0 : 0.8 * max(uPixelScale, 0.5);
  float sigmaPx = max(sizeW * ppu * 0.5, minPx);
  float sigmaW = sigmaPx / ppu;
  float bokehR = coc * 0.5 / sigmaPx;
  float haloScale = 2.0;
  float quad = max(3.6 * sqrt(1.0 + bokehR * bokehR * 0.25), bokehR * 1.05);
  quad = max(quad, haloScale * 3.0);
  vp.xy += position.xy * quad * sigmaW;
  gl_Position = projectionMatrix * vp;
  vQuad = position.xy * quad;
  vColor = col * inten * uGain * captureAtten(P.y);
  vSprite = vec4(1.0, 0.06, bokehR, haloScale);
}
