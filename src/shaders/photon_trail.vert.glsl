// ─── Photon Trail Shader (vertex) ───────────────────────────────────────────
// A photon is a pulse of information riding a path from the atlas. Its lifetime is fully
// analytic: progress = (uTime − t0) / duration, so the CPU writes 12 floats once at spawn
// and never touches the photon again. The trail is a strip trailing the head along the
// same curve, tapering in width and intensity, draining into the endpoint after arrival.
#include <common>
#include <vertex>
#include <path>

attribute vec4 aP0; // path, t0 (wrapped), duration, flags (1 reverse · 2 ease-out)
attribute vec4 aP1; // intensity, head size (world), trail length (path param), family A
attribute vec4 aP2; // family B, colour-shift start, seed, base width (world)

uniform float uPhotonGain;

varying float vSide;
varying float vHalfPx;
varying float vSigma;
varying vec3 vColor;

void main() {
  float dur = aP0.z;
  float age = wrapDiff(uTime - aP0.y);
  float u = age / max(dur, 1e-3);
  float trail = aP1.z;
  float life = 1.0 + trail * 1.3;
  if (dur <= 0.0 || age < 0.0 || u > life) { gl_Position = CULLED; return; }

  float flags = aP0.w;
  bool reverse = mod(flags, 2.0) >= 1.0;
  float uh = clamp(u, 0.0, 1.0);
  bool easeOut = mod(flags, 4.0) >= 2.0;
  float head = easeOut ? 1.0 - (1.0 - uh) * (1.0 - uh) : uh;

  float s = position.x;
  float tt = head - trail * (1.0 - s);
  float segVis = smoothstep(-0.02, 0.0, tt);
  tt = clamp(tt, 0.0, 1.0);
  float drain = u > 1.0 ? 1.0 - smoothstep(1.0, life, u) : 1.0;

  Path p = fetchPath(int(aP0.x));
  float pt = reverse ? 1.0 - tt : tt;
  float dt = 1.0 / 300.0;
  vec3 P = pathPos(p, pt);
  vec3 Pa = pathPos(p, clamp(pt - dt, 0.0, 1.0));
  vec3 Pb = pathPos(p, clamp(pt + dt, 0.0, 1.0));

  mat4 VP = projectionMatrix * viewMatrix;
  vec4 c = VP * vec4(P, 1.0);
  vec4 ca = VP * vec4(Pa, 1.0);
  vec4 cb = VP * vec4(Pb, 1.0);
  vec2 dir = cb.xy / cb.w * uResolution - ca.xy / ca.w * uResolution;
  float L = length(dir);
  dir = L > 1e-6 ? dir / L : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);

  float depth = c.w;
  float ppu = pxPerUnit(depth);
  float coc = cocPx(depth);
  float minPx = uPass > 1.5 ? 1.4 : 0.9 * max(uPixelScale, 0.5);
  float wWorld = mix(aP2.w, aP1.y * 0.55, s * s);
  float corePx = max(wWorld * ppu, minPx);
  float sigma0 = corePx * 0.5;
  float sigma = max(sqrt(sigma0 * sigma0 + 0.09 * coc * coc), 0.55);
  vSigma = sigma;
  float halfPx = sigma * 3.4 + 1.0;
  vHalfPx = halfPx;
  vSide = position.y;
  c.xy += nrm * position.y * halfPx * 2.0 / uResolution * c.w;
  gl_Position = c;

  float fadeIn = smoothstep(0.0, 0.06, u);
  float shift = smoothstep(aP2.y, 1.0, u);
  vec3 col = mix(famColor(aP1.w), famColor(aP2.x), shift);
  float inten = aP1.x * uPhotonGain * pow(s, 2.2) * segVis * drain * fadeIn * (sigma0 / sigma);
  inten *= captureAtten(P.y) * (uPass > 1.5 ? 2.0 : 1.0);
  vColor = col * inten * (1.0 + uAudio.y * 0.5);
}
