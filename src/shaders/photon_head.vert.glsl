// ─── Photon head (vertex) ───────────────────────────────────────────────────
// Camera-facing sprite at the photon's current position: white-hot core + coloured halo.
// Shares instance buffers with the trail strip (same photon, two draw calls).
#include <common>
#include <vertex>
#include <path>

attribute vec4 aP0;
attribute vec4 aP1;
attribute vec4 aP2;

uniform float uPhotonGain;

varying vec2 vQuad;
flat varying vec4 vSprite;
flat varying vec3 vColor;

void main() {
  float dur = aP0.z;
  float age = wrapDiff(uTime - aP0.y);
  float u = age / max(dur, 1e-3);
  if (dur <= 0.0 || age < 0.0 || u > 1.08) { gl_Position = CULLED; return; }

  float flags = aP0.w;
  bool reverse = mod(flags, 2.0) >= 1.0;
  bool easeOut = mod(flags, 4.0) >= 2.0;
  float uh = clamp(u, 0.0, 1.0);
  float head = easeOut ? 1.0 - (1.0 - uh) * (1.0 - uh) : uh;
  Path p = fetchPath(int(aP0.x));
  vec3 P = pathPos(p, reverse ? 1.0 - head : head);

  vec4 vp = viewMatrix * vec4(P, 1.0);
  float depth = -vp.z;
  float ppu = pxPerUnit(depth);
  float coc = cocPx(depth);
  float minPx = uPass > 1.5 ? 1.2 : 1.1 * max(uPixelScale, 0.5);
  float sizeW = aP1.y;
  float sigmaPx = max(sizeW * ppu * 0.5, minPx);
  float sigmaW = sigmaPx / ppu;
  float bokehR = coc * 0.5 / sigmaPx;                 // in core-sigma units
  float haloScale = 3.2;
  float quad = max(max(3.6 * sqrt(1.0 + bokehR * bokehR * 0.25), bokehR * 1.05), haloScale * 4.5);
  vp.xy += position.xy * quad * sigmaW;
  gl_Position = projectionMatrix * vp;
  vQuad = position.xy * quad;

  float fadeIn = smoothstep(0.0, 0.05, u);
  float fadeOut = 1.0 - smoothstep(0.97, 1.08, u);
  float shift = smoothstep(aP2.y, 1.0, u);
  vec3 col = mix(famColor(aP1.w), famColor(aP2.x), shift);
  // white-hot centre: blend toward white proportional to intensity
  col = mix(col, uPalWhite * max(luma(col), 0.2) * 1.4, 0.35);
  float inten = aP1.x * uPhotonGain * fadeIn * fadeOut * 1.6;
  inten *= captureAtten(P.y) * (uPass > 1.5 ? 2.0 : 1.0);
  vColor = col * inten * (1.0 + uAudio.y * 0.6);
  vSprite = vec4(1.0, 0.11, bokehR, haloScale);
}
