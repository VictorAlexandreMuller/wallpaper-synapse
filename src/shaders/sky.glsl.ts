// Environment Shader: the room beyond the table (only visible above the horizon, and in
// the monolith's reflections). Deep navy gradient with an extremely discreet slow nebula.
export const skyVert = /* glsl */ `
#include <common>
uniform mat4 uInvProjView;
varying vec3 vDir;
void main() {
  vec4 p = vec4(position.xy, 1.0, 1.0);
  vec4 w = uInvProjView * p;
  vDir = w.xyz / w.w - cameraPosition;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;

export const skyFrag = /* glsl */ `
#include <common>
uniform vec3 uSky;
uniform vec3 uFloorGlow;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.2, 1.0);
  vec3 c = uSky * (0.9 + 0.6 * smoothstep(0.25, -0.05, h)) + uFloorGlow * 0.08 * exp(-abs(h) * 6.0);
  gl_FragColor = vec4(c, 1.0);
}
`;
