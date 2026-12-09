// ─── Optical Fiber Shader (vertex) ──────────────────────────────────────────
// One instanced ribbon strip for ALL fibres (single draw call). Each instance looks up its
// Bézier in the path atlas, evaluates position + tangent and extrudes a screen-space ribbon
// wide enough for core, glow and defocus. Width is authored in world units, clamped to a
// minimum pixel width so fibres stay crisp at 1080p and razor thin at 4K/8K.
#include <common>
#include <vertex>
#include <path>

attribute float aPath;
attribute vec4 aStyle;   // x widthWorld, y intensity, z family, w target row
attribute vec4 aStyle2;  // x seed, y source-dim weight, z stream index, w unused

uniform highp sampler2D uRowTex;
uniform float uFiberGain;
uniform float uFiberCountNorm; // 144 / fibreCount (keeps total light stable)

varying float vSide;
varying float vHalfPx;
varying float vSigma;
varying float vPeak;
varying float vGlowPx;
varying vec3 vColor;

void main() {
  Path p = fetchPath(int(aPath));
  float t = position.x;
  float dt = 1.0 / 300.0;
  vec3 P = pathPos(p, t);
  vec3 Pa = pathPos(p, max(t - dt, 0.0));
  vec3 Pb = pathPos(p, min(t + dt, 1.0));

  mat4 VP = projectionMatrix * viewMatrix;
  vec4 c = VP * vec4(P, 1.0);
  vec4 ca = VP * vec4(Pa, 1.0);
  vec4 cb = VP * vec4(Pb, 1.0);
  vec2 sa = ca.xy / ca.w * uResolution;
  vec2 sb = cb.xy / cb.w * uResolution;
  vec2 dir = sb - sa;
  float L = length(dir);
  dir = L > 1e-6 ? dir / L : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);

  float depth = c.w;
  float ppu = pxPerUnit(depth);
  float minPx = uPass > 1.5 ? 1.25 : 0.85 * max(uPixelScale, 0.5);
  float corePx = max(aStyle.x * ppu, minPx);
  float coc = cocPx(depth);

  float sigma0 = corePx * 0.5;
  float sigma = max(sqrt(sigma0 * sigma0 + 0.09 * coc * coc), 0.55);
  vPeak = sigma0 / sigma;
  vSigma = sigma;
  vGlowPx = corePx * 2.2 + coc * 0.5 + 1.0;
  float halfPx = max(sigma * 3.2, vGlowPx * 3.0) + 1.0;
  vHalfPx = halfPx;
  vSide = position.y;
  c.xy += nrm * position.y * halfPx * 2.0 / uResolution * c.w;
  gl_Position = c;

  // ── colour & intensity along the fibre ──
  vec3 col = famColor(aStyle.z);
  float inten = aStyle.y * uFiberGain;
  // source concentration: dozens of fibres overlap here, so each is dimmed and whitened
  float src = 1.0 - smoothstep(0.0, 0.2, t);
  col = mix(col, uPalWhite * length(col) * 0.62, src * 0.32);
  inten *= mix(1.0, aStyle2.y, src);
  // gentle brightening toward arrival (crisp ends at the nexus, as in the reference)
  inten *= 0.82 + 0.38 * smoothstep(0.55, 1.0, t);
  // row energy (arrivals, neural cascades) lights up the second half of the fibre
  float e = texelFetch(uRowTex, ivec2(0, int(aStyle.w + 0.5)), 0).w;
  inten *= 1.0 + e * 2.2 * smoothstep(0.3, 1.0, t);
  // Quantum Resonance + audio
  inten *= 1.0 + uResonance * 0.5 + uAudio.x * 0.35;
  col = mix(col, uPalWhite * length(col) * 0.7, uResonance * 0.22);
  // (capture pass: fibres are min-width there, so their light is scaled back to physical)
  inten *= captureAtten(P.y) * (uPass > 1.5 ? 0.3 : 1.0);
  vColor = col * inten * uFiberCountNorm;
}
