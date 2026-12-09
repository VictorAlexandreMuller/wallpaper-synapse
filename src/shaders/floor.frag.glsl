// ─── Reflective Surface Shader (fragment) ───────────────────────────────────
// Dark technological glass (reference 2). Lighting terms:
//  1. Diffuse light cast by the architecture itself: a top-down capture of every emitter
//     (fibres, photons, nodes, glyphs) blurred at two radii, sampled by world XZ. This is
//     what turns the table navy-blue under the matrix (reference 1) and makes the surface
//     breathe with every pulse and wave.
//  2. Planar reflection: the scene rendered through a mirrored view matrix into a
//     half-res target; sharp + vertically-stretched blurred versions mixed by a noisy
//     roughness map, distorted by micro-normals, weighted by Schlick Fresnel.
//  3. Analytic softbox reflections (studio panels far behind the set).
//  4. Sparse micro-sparkles visible at grazing angles, contact shadow at the monolith,
//     an extremely discreet "digital nebula" in the ambient term, and distance fog.
#include <common>

uniform sampler2D uReflSharp;
uniform sampler2D uReflBlur;
uniform sampler2D uEmitNear;
uniform sampler2D uEmitWide;
uniform vec4 uEmitRect;      // minX, maxZ, 1/width, 1/depth
uniform vec2 uMainRes;
uniform vec3 uFloorBase;
uniform vec3 uFloorGlow;
uniform vec3 uSky;
uniform vec3 uCenter;
uniform vec4 uMono;          // x, z, halfX, halfZ
uniform float uReflect;
uniform float uFloorLight;
uniform float uAmbient;
uniform float uRoughness;
uniform float uSparkle;

varying vec3 vWorld;

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash3i(int(i.x), int(i.y), 17);
  float b = hash3i(int(i.x) + 1, int(i.y), 17);
  float c = hash3i(int(i.x), int(i.y) + 1, 17);
  float d = hash3i(int(i.x) + 1, int(i.y) + 1, 17);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.7);
    a *= 0.5;
  }
  return s;
}

float softRect(vec2 p, vec2 c, vec2 h, float soft) {
  vec2 d = abs(p - c) - h;
  float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  return 1.0 - smoothstep(-soft * 0.3, soft, dist);
}

// Studio softboxes at infinity (direction space: azimuth around −Z, elevation): they show
// up as broad highlights at grazing angles (reference 2) and never in top-down views.
vec3 softboxes(vec3 R) {
  if (R.y <= 0.0) return vec3(0.0);
  float el = degrees(asin(clamp(R.y, 0.0, 1.0)));
  float az = degrees(atan(R.x, -R.z));
  vec2 p = vec2(az, el);
  float b = softRect(p, vec2(36.0, 4.2), vec2(13.0, 1.5), 2.2);
  b += 0.6 * softRect(p, vec2(-26.0, 3.6), vec2(9.0, 1.2), 2.2);
  b += 0.3 * softRect(p, vec2(150.0, 6.0), vec2(16.0, 2.0), 4.0);
  return vec3(0.42, 0.58, 1.0) * b;
}

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float camDist = length(toCam);
  vec3 V = toCam / camDist;

  // micro-surface: broad undulation + fine grain → reflections are never a perfect mirror
  vec2 wq = vWorld.xz;
  float n1 = vnoise(wq * 0.45);
  float n2 = vnoise(wq * 0.45 + vec2(31.7, 11.3));
  float g1 = vnoise(wq * 6.0);
  float g2 = vnoise(wq * 6.0 + vec2(7.1, 3.3));
  vec2 slope = (vec2(n1, n2) - 0.5) * 0.014 + (vec2(g1, g2) - 0.5) * 0.006;
  vec3 N = normalize(vec3(slope.x, 1.0, slope.y));
  float NoV = clamp(dot(N, V), 0.0, 1.0);
  float F = 0.04 + 0.96 * pow(1.0 - NoV, 5.0);

  // 2 · planar reflection (screen-space lookup of the mirrored render)
  vec2 ruv = gl_FragCoord.xy / uMainRes;
  ruv += slope * vec2(0.35, 0.9) * (0.4 + 0.6 * NoV);
  float smudge = fbm(wq * 0.8 + 3.0);
  float rough = clamp(uRoughness + (smudge - 0.5) * 0.5, 0.0, 1.0);
  vec3 rs = texture(uReflSharp, ruv).rgb;
  vec3 rb = texture(uReflBlur, ruv).rgb;
  vec3 refl = mix(rs, rb, rough);

  // 1 · diffuse light from the architecture
  vec2 euv = vec2((vWorld.x - uEmitRect.x) * uEmitRect.z, (uEmitRect.y - vWorld.z) * uEmitRect.w);
  vec2 inside = step(vec2(0.0), euv) * step(euv, vec2(1.0));
  vec3 eNear = texture(uEmitNear, euv).rgb * inside.x * inside.y;
  vec3 eWide = texture(uEmitWide, clamp(euv, 0.0, 1.0)).rgb;
  float edgeFade = smoothstep(-0.25, 0.08, min(min(euv.x, 1.0 - euv.x), min(euv.y, 1.0 - euv.y)));
  eWide *= edgeFade;

  vec2 rel = (vWorld.xz - uCenter.xz) / vec2(20.0, 12.5);
  float pool = exp(-dot(rel, rel) * 1.25);
  float nebula = fbm(wq * 0.09 + vec2(uTime * 0.0012, -uTime * 0.0009) * 4.0);
  vec3 ambient = uFloorBase * (0.45 + 0.75 * pool) * (0.85 + 0.3 * nebula) + uFloorGlow * pool * pool * 0.25;
  // dark glass: low diffuse albedo; the wide capture gives the soft halo around the matrix,
  // the near capture only a faint tint right under the emitters
  vec3 diffuse = ambient * uAmbient + (eNear * 0.03 + eWide * 0.22) * uFloorLight;

  // contact shadow around the monolith
  vec2 md = abs(vWorld.xz - uMono.xy) - uMono.zw;
  float mDist = length(max(md, 0.0)) + min(max(md.x, md.y), 0.0);
  float ao = mix(0.35, 1.0, smoothstep(0.0, 1.1, mDist));

  // 3 · softboxes
  // softboxes see a gentler normal: broad glossy highlights, not rippled ones
  vec3 R = reflect(-V, normalize(vec3(slope * 0.35, 1.0).xzy));
  vec3 soft = softboxes(R) * 0.45;

  // 4 · sparse sparkles (grazing angles only, faded by pixel footprint)
  vec2 sq = wq * 7.0;
  vec2 cell = floor(sq);
  vec2 fc = fract(sq) - 0.5;
  float hs = hash3i(int(cell.x), int(cell.y), 91);
  vec2 off = vec2(hash3i(int(cell.x), int(cell.y), 92), hash3i(int(cell.x), int(cell.y), 93)) - 0.5;
  float footprint = fwidth(sq.x) + fwidth(sq.y);
  float sd = length(fc - off * 0.7);
  float sp = smoothstep(0.07 + footprint, 0.0, sd) * step(0.84, hs) / (1.0 + footprint * 18.0);
  float tw = 0.6 + 0.4 * sin(TAU * (floor(mix(40.0, 160.0, hs) + 0.5) / PERIOD) * uTime + hs * 60.0);
  vec3 sparkle = vec3(0.35, 0.55, 1.0) * sp * tw * (0.12 + 0.88 * pow(1.0 - NoV, 1.5)) * uSparkle;

  vec3 col = diffuse * ao * (1.0 - F) + refl * F * uReflect * ao + soft * F + sparkle * ao;

  // atmospheric distance fade toward the room colour
  float far = length(vWorld.xz - uCenter.xz);
  col = mix(col, uSky, smoothstep(40.0, 130.0, far));
  gl_FragColor = vec4(col, 1.0);
}
