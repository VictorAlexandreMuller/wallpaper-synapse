// ─── Atmospheric glows (vertex) ─────────────────────────────────────────────
// Large, soft, low-intensity sprites approximating light scattering in the air around hot
// regions: the three focal points where channels burst into fibres, the nexus column,
// and the Quantum Resonance core. Intensity per instance is driven by uniforms.
#include <common>
#include <vertex>

attribute vec4 aGlow;   // xyz position, radius (world)
attribute vec4 aGlow2;  // family, base intensity, driver index, flatten (0 sphere-ish · 1 floor-hugging)

uniform float uDrivers[8];
uniform float uAtmosphere;

varying vec2 vQuad;
flat varying vec4 vSprite;
flat varying vec3 vColor;

void main() {
  vec3 P = aGlow.xyz;
  vec4 vp = viewMatrix * vec4(P, 1.0);
  float r = aGlow.w;
  vp.xy += position.xy * r * 1.0;
  gl_Position = projectionMatrix * vp;
  vQuad = position.xy * 4.0;     // sigma = r / 4
  int di = int(aGlow2.z + 0.5);
  float drive = uDrivers[di];
  vec3 col = aGlow2.x < -0.5 ? uPalWhite : famColor(aGlow2.x);
  vColor = col * aGlow2.y * drive * uAtmosphere * (uPass > 0.5 ? 0.6 : 1.0);
  vSprite = vec4(1.0, 0.0, 0.0, 1.0);
}
