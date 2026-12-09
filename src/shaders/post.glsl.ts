// ─── Post-processing shaders ────────────────────────────────────────────────
// HDR pipeline: physically-motivated mip-chain bloom (13-tap downsample with Karis average
// against fireflies, 9-tap tent upsample), optional anamorphic light streaks, then a filmic
// composite: ACES fit tone mapping, grading, micro chromatic aberration, vignette, dither.

export const fullscreenVert = /* glsl */ `
precision highp float;
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const bloomDownFrag = /* glsl */ `
precision highp float;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uPrefilter;
uniform vec3 uThreshold; // threshold, knee, clamp
varying vec2 vUv;

vec3 S(vec2 o) { return texture(tSrc, vUv + o * uTexel).rgb; }
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 karis(vec3 c) { return c / (1.0 + lum(c)); }

void main() {
  vec3 a = S(vec2(-2.0, 2.0)), b = S(vec2(0.0, 2.0)), c = S(vec2(2.0, 2.0));
  vec3 d = S(vec2(-2.0, 0.0)), e = S(vec2(0.0, 0.0)), f = S(vec2(2.0, 0.0));
  vec3 g = S(vec2(-2.0, -2.0)), h = S(vec2(0.0, -2.0)), i = S(vec2(2.0, -2.0));
  vec3 j = S(vec2(-1.0, 1.0)), k = S(vec2(1.0, 1.0)), l = S(vec2(-1.0, -1.0)), m = S(vec2(1.0, -1.0));
  vec3 col;
  if (uPrefilter > 0.5) {
    vec3 g0 = (a + b + d + e) * 0.25, g1 = (b + c + e + f) * 0.25, g2 = (d + e + g + h) * 0.25;
    vec3 g3 = (e + f + h + i) * 0.25, g4 = (j + k + l + m) * 0.25;
    float w0 = 0.125 / (1.0 + lum(g0)), w1 = 0.125 / (1.0 + lum(g1)), w2 = 0.125 / (1.0 + lum(g2));
    float w3 = 0.125 / (1.0 + lum(g3)), w4 = 0.5 / (1.0 + lum(g4));
    col = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
    col = min(col, vec3(uThreshold.z));
    float br = max(col.r, max(col.g, col.b));
    float knee = uThreshold.y;
    float rq = clamp(br - uThreshold.x + knee, 0.0, 2.0 * knee);
    rq = rq * rq / (4.0 * knee + 1e-4);
    col *= max(rq, br - uThreshold.x) / max(br, 1e-4);
  } else {
    col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export const bloomUpFrag = /* glsl */ `
precision highp float;
uniform sampler2D tLow;
uniform sampler2D tHigh;
uniform vec2 uTexel;    // texel of tLow
uniform float uRadius;
uniform float uHighWeight;
varying vec2 vUv;
vec3 S(vec2 o) { return texture(tLow, vUv + o * uTexel * uRadius).rgb; }
void main() {
  vec3 up = (S(vec2(-1.0, 1.0)) + 2.0 * S(vec2(0.0, 1.0)) + S(vec2(1.0, 1.0))
           + 2.0 * S(vec2(-1.0, 0.0)) + 4.0 * S(vec2(0.0)) + 2.0 * S(vec2(1.0, 0.0))
           + S(vec2(-1.0, -1.0)) + 2.0 * S(vec2(0.0, -1.0)) + S(vec2(1.0, -1.0))) / 16.0;
  gl_FragColor = vec4(texture(tHigh, vUv).rgb * uHighWeight + up, 1.0);
}
`;

/** Separable gaussian blur with configurable direction & spread (reflections, emission map, streaks). */
export const blurFrag = /* glsl */ `
precision highp float;
uniform sampler2D tSrc;
uniform vec2 uDir;      // texel step * spread
uniform float uGain;
varying vec2 vUv;
void main() {
  vec3 c = texture(tSrc, vUv).rgb * 0.1964825501511404;
  c += texture(tSrc, vUv + uDir * 1.411764705882353).rgb * 0.2969069646728344;
  c += texture(tSrc, vUv - uDir * 1.411764705882353).rgb * 0.2969069646728344;
  c += texture(tSrc, vUv + uDir * 3.2941176470588234).rgb * 0.09447039785044732;
  c += texture(tSrc, vUv - uDir * 3.2941176470588234).rgb * 0.09447039785044732;
  c += texture(tSrc, vUv + uDir * 5.176470588235294).rgb * 0.010381362401148057;
  c += texture(tSrc, vUv - uDir * 5.176470588235294).rgb * 0.010381362401148057;
  gl_FragColor = vec4(c * uGain, 1.0);
}
`;

export const copyFrag = /* glsl */ `
precision highp float;
uniform sampler2D tSrc;
uniform float uGain;
varying vec2 vUv;
void main() { gl_FragColor = vec4(texture(tSrc, vUv).rgb * uGain, 1.0); }
`;

export const compositeFrag = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tStreak;
uniform float uBloom;
uniform float uStreak;
uniform vec3 uStreakTint;
uniform float uExposure;
uniform float uContrast;
uniform float uSaturation;
uniform float uCA;
uniform float uVignette;
uniform vec3 uLift;
uniform float uTime;
uniform vec2 uResolution;
varying vec2 vUv;

// ACES filmic fit (Stephen Hill), same matrices as three.js
const mat3 ACESIn = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
const mat3 ACESOut = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
vec3 rrtOdt(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 aces(vec3 c) { return clamp(ACESOut * rrtOdt(ACESIn * c), 0.0, 1.0); }

vec3 toSRGB(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

void main() {
  vec2 cuv = vUv - 0.5;
  float r2 = dot(cuv, cuv);
  vec2 ca = cuv * r2 * uCA;
  vec3 hdr;
  hdr.r = texture(tScene, vUv - ca).r;
  hdr.g = texture(tScene, vUv).g;
  hdr.b = texture(tScene, vUv + ca).b;
  vec3 bloom = texture(tBloom, vUv).rgb;
  vec3 streak = texture(tStreak, vUv).rgb;
  vec3 c = hdr + bloom * uBloom + streak * uStreak * uStreakTint;
  c *= uExposure;
  c *= mix(1.0, smoothstep(0.95, 0.15, r2 * 1.6), uVignette);
  c = aces(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, uSaturation), 0.0);
  c = min(0.18 * pow(c / 0.18, vec3(uContrast)), vec3(1.0)); // log-space contrast, never clips blacks
  c = c + uLift * (1.0 - c);
  c = toSRGB(c);
  // blue-noise-ish dither (interleaved gradient noise) kills banding in the navy gradients
  float n = ign(gl_FragCoord.xy + fract(uTime * 7.0) * 113.0) - 0.5;
  c += n / 255.0;
  gl_FragColor = vec4(c, 1.0);
}
`;
