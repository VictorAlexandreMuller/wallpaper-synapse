// ─── Monolith (fragment) ────────────────────────────────────────────────────
// Polished black glass slab the input channels emerge from (reference 2, left).
// Very dark base, Fresnel reflection of a dim studio environment, hairline bevel
// highlights on the edges and three emissive exit slots — one per channel.
#include <common>

uniform vec3 uHalf;          // half extents (local)
uniform vec4 uSlots[3];      // local y, local z, half width (z), family
uniform float uSlotGain;
uniform vec3 uSky;

varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vLocal;

vec3 env(vec3 R) {
  float up = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 c = mix(uSky * 0.6, vec3(0.05, 0.08, 0.16), smoothstep(0.45, 1.0, up));
  // two studio panels
  float p1 = smoothstep(0.82, 0.98, dot(R, normalize(vec3(-0.3, 0.45, -0.85))));
  float p2 = smoothstep(0.86, 0.99, dot(R, normalize(vec3(0.5, 0.4, -0.75))));
  return c + vec3(0.35, 0.5, 0.9) * (p1 + 0.7 * p2) * 0.5;
}

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float NoV = clamp(abs(dot(N, V)), 0.0, 1.0);
  float F = 0.04 + 0.96 * pow(1.0 - NoV, 5.0);
  vec3 R = reflect(-V, N);
  vec3 col = vec3(0.0015, 0.0025, 0.006) + env(R) * F * 0.9;

  // bevel highlights: where two local coordinates approach the extents
  vec3 a = abs(vLocal) / uHalf;
  float e1 = smoothstep(0.985, 1.0, min(a.x, a.y));
  float e2 = smoothstep(0.985, 1.0, min(a.y, a.z));
  float e3 = smoothstep(0.99, 1.0, min(a.x, a.z));
  float edge = max(max(e1, e2), e3);
  col += vec3(0.12, 0.2, 0.42) * edge * (0.35 + F);

  // exit slots on the +X face (the face the data flows out of)
  if (vLocal.x > uHalf.x * 0.98) {
    for (int i = 0; i < 3; i++) {
      vec4 s = uSlots[i];
      float dy = (vLocal.y - s.x) / 0.035;
      float dz = (abs(vLocal.z - s.y) - s.z) / 0.03;
      float slot = exp(-dy * dy) * (1.0 - smoothstep(0.0, 1.0, dz));
      float glow = exp(-dy * dy * 0.08) * exp(-max(dz, 0.0) * 0.12) * 0.12;
      col += famColor(s.w) * (slot * 2.2 + glow) * uSlotGain;
    }
  }
  gl_FragColor = vec4(col, 1.0);
}
