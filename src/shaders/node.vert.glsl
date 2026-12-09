// ─── Neural Node Shader (vertex) ────────────────────────────────────────────
// Computational Nexus: ~250 nodes in five dot columns. Each node holds a decaying
// activation state written by the CPU event graph (time, strength, family, white flash).
// Idle nodes shimmer softly; activated nodes swell, take the incoming colour and decay.
#include <common>
#include <vertex>

attribute vec3 aPos;
attribute vec4 aBase; // family, size (world), intensity, seed
attribute vec4 aAct;  // t activation (wrapped), strength, family, white flash

uniform float uNodeGain;
uniform highp sampler2D uRowTex;
uniform float uRows;

varying vec2 vQuad;
flat varying vec4 vSprite;
flat varying vec3 vColor;

void main() {
  float seed = aBase.w;
  float age = wrapDiff(uTime - aAct.x);
  float k = age >= 0.0 ? aAct.y * exp(-age / 0.42) : 0.0;
  float flash = age >= 0.0 ? aAct.w * exp(-age / 0.14) : 0.0;

  // idle shimmer — quantized frequency keeps the wrapped clock seamless
  float f = (floor(mix(18.0, 60.0, fract(seed * 7.13)) + 0.5)) / PERIOD * 4.0;
  float shimmer = 0.82 + 0.18 * sin(TAU * f * uTime + seed * 40.0);

  int row = int(mod(float(gl_InstanceID), uRows));
  float e = texelFetch(uRowTex, ivec2(0, row), 0).w;

  vec3 P = aPos;
  P.y += k * 0.02;
  vec4 vp = viewMatrix * vec4(P, 1.0);
  float depth = -vp.z;
  float ppu = pxPerUnit(depth);
  float coc = cocPx(depth);
  float minPx = uPass > 1.5 ? 1.2 : 0.9 * max(uPixelScale, 0.5);
  float sizeW = aBase.y * (1.0 + 0.55 * min(k, 2.0) + 0.6 * flash + 0.25 * uResonance);
  float sigmaPx = max(sizeW * ppu * 0.5, minPx);
  float sigmaW = sigmaPx / ppu;
  float bokehR = coc * 0.5 / sigmaPx;
  float haloScale = 2.4;
  float quad = max(max(3.6 * sqrt(1.0 + bokehR * bokehR * 0.25), bokehR * 1.05), haloScale * 4.0);
  vp.xy += position.xy * quad * sigmaW;
  gl_Position = projectionMatrix * vp;
  vQuad = position.xy * quad;

  vec3 base = famColor(aBase.x) * aBase.z * shimmer;
  vec3 act = famColor(aAct.z);
  vec3 col = mix(base, act * max(aBase.z, 0.7), clamp(k, 0.0, 1.0)) * (1.0 + 1.8 * k + 0.6 * e);
  col += uPalWhite * (flash * 3.0 + uResonance * 0.45 * aBase.z);
  col *= uNodeGain * (1.0 + uAudio.x * 0.4);
  col *= captureAtten(P.y) * (uPass > 1.5 ? 1.5 : 1.0);
  vColor = col;
  vSprite = vec4(1.0, 0.09 + 0.1 * k, bokehR, haloScale);
}
