// ─── Binary Matrix Shader (fragment) ────────────────────────────────────────
// Glyphs are exact signed distance fields evaluated per pixel — true vector type, sharp at
// 1080p, 4K or 8K with no atlas and no font dependency. "0" is a stadium ring, "1" a stem
// with a flag; vMorph blends the two distance fields so a bit flip is a fluid morph.
// Defocus widens the AA band (soft bokeh-like glyphs) with energy normalisation.
#include <common>

varying vec2 vLocal;
flat varying vec3 vColor;
flat varying float vMorph;
flat varying vec3 vShape;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

const float STROKE = 0.06; // half stroke, glyph-height units

float glyphZero(vec2 q) {
  return abs(sdRoundBox(q, vec2(0.215, 0.4), 0.2)) - STROKE;
}

float glyphOne(vec2 q) {
  float d = sdSegment(q, vec2(0.035, -0.41), vec2(0.035, 0.41));
  d = min(d, sdSegment(q, vec2(0.035, 0.41), vec2(-0.12, 0.29)));
  return d - STROKE;
}

void main() {
  float d = mix(glyphZero(vLocal), glyphOne(vLocal), vMorph);
  float aa = vShape.x * 0.8;
  float blur = sqrt(aa * aa + 0.3 * vShape.y * vShape.y);
  float fill = 1.0 - smoothstep(-blur, blur, d);
  float norm = (2.0 * STROKE) / (2.0 * STROKE + 1.5 * vShape.y);
  float halo = exp(-max(d, 0.0) / (0.055 + 0.5 * vShape.y)) * vShape.z;
  gl_FragColor = vec4(vColor * (fill + halo) * norm, 1.0);
}
