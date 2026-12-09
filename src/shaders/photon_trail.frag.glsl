// ─── Photon Trail Shader (fragment) ─────────────────────────────────────────
#include <common>

varying float vSide;
varying float vHalfPx;
varying float vSigma;
varying vec3 vColor;

void main() {
  float d = abs(vSide) * vHalfPx;
  float core = exp(-0.5 * d * d / (vSigma * vSigma));
  gl_FragColor = vec4(vColor * core, 1.0);
}
