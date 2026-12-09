// ─── Generic emissive sprite (fragment) ─────────────────────────────────────
// Used by photon heads, nexus nodes, ambient/dissipation particles and atmospheric glows.
#include <common>
#include <sprite>

varying vec2 vQuad;
flat varying vec4 vSprite;
flat varying vec3 vColor;

void main() {
  vec3 c = spriteRadiance(vQuad, vSprite, vColor);
  gl_FragColor = vec4(c, 1.0);
}
