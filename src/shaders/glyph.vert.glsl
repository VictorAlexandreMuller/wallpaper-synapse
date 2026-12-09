// ─── Binary Matrix Shader (vertex) ──────────────────────────────────────────
// Every glyph of the Quantum Matrix (3 depth layers) and of the three input channels is one
// instance of a camera-facing quad. All behaviour is evaluated here, per instance:
//   · shift-register data flow  — each row is clocked by the CPU (rowTex texel 0); a glyph's
//     LOGICAL index (col − shift) carries its data, so values travel right with the clock
//   · asynchronous bit flips     — per-glyph quantized clocks, morphing 0↔1 via SDF blend
//   · packets                    — data injected by arriving photons, tinted, flowing right
//   · processing waves           — row / column / radial / block waves from the event system
//   · Data Reconstruction        — a block lifts and flips 180° in 3-D, landing re-written
//   · positional dissipation     — density and brightness fall off toward the far end
#include <common>
#include <vertex>

attribute vec4 aCell;  // row (stream index), col, layer, kind (0 matrix · 1 input stream)

uniform highp sampler2D uRowTex; // 6 texels × rows
uniform vec4 uMatrix;            // x0, colPitch, rowZ0, rowPitch
uniform vec4 uGlyph;             // glyphH, glyphW, cols (layer 0), streamPitch
uniform vec3 uLayerY;
uniform vec3 uLayerX;
uniform vec3 uLayerDensity;
uniform vec4 uStreamA[3];        // x0, focalX, y, z
uniform vec4 uStreamPk[12];      // 4 packets per stream: t0, duration, intensity, -
uniform vec4 uWaveA[16];         // originCol, originRow, t0, type (+4 = epoch switch)
uniform vec4 uWaveB[16];         // speed (cells/s), width (cells), strength, family (-1 chromatic)
uniform int uWaveCount;
uniform vec4 uReconA;            // row0, col0, rows, cols
uniform vec4 uReconB;            // t0, duration, seed, active
uniform float uDensity;
uniform float uDataEpoch;
uniform float uPrevEpoch;
uniform float uMatrixGain;
uniform float uStreamGain;

varying vec2 vLocal;
flat varying vec3 vColor;
flat varying float vMorph;
flat varying vec3 vShape;  // x glyph-units per px, y defocus (glyph units), z halo

int imod(int a, int m) { int r = a % m; return r < 0 ? r + m : r; }

// constant-index vector access (dynamic vector indexing is emulated slowly on some drivers)
float pick3(vec3 v, int i) { return i == 0 ? v.x : (i == 1 ? v.y : v.z); }

float bitOf(int L, int row, int salt) { return step(0.5, hash3i(L, row, salt)); }

vec3 chromatic(float x) {
  // cyan → magenta → gold across a wave crest (never a full rainbow)
  float t = clamp(x * 0.5 + 0.5, 0.0, 1.0);
  vec3 a = mix(famColor(1.0), famColor(2.0), smoothstep(0.0, 0.5, t));
  return mix(a, famColor(3.0), smoothstep(0.5, 1.0, t));
}

void main() {
  int kind = int(aCell.w + 0.5);
  vec3 wp;
  vec3 col;
  float bright;
  float vis;
  float morph;
  float halo = 0.16;

  if (kind == 1) {
    // ═════ INPUT CHANNEL ═════
    int s = int(aCell.x + 0.5);
    int c = int(aCell.y + 0.5);
    vec4 SA = uStreamA[s];
    float pitch = uGlyph.w;
    float len = (SA.y - SA.x) / pitch;
    float scroll = uFlowClock * (6400.0 / PERIOD);    // 1.5625 cells per flow-second (seamless)
    float sc = floor(scroll);
    float xc = float(c) + (scroll - sc);
    int L = imod(c - int(sc), 4096);
    float u = xc / len;
    wp = vec3(SA.x + xc * pitch, SA.z, SA.w);
    vis = smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.955, 1.0, u));
    vis *= step(hash3i(L, s, 3), 0.86);
    bright = mix(0.12, 1.0, pow(clamp(u, 0.0, 1.0), 1.7)) * mix(0.55, 1.0, hash3i(L, s, 5));
    float fam = s == 0 ? 1.0 : (s == 1 ? 2.0 : 3.0);
    col = famColor(fam);
    if (s == 0) col = mix(col, famColor(0.0), 0.35 * hash3i(L, s, 9));
    if (hash3i(L, s, 7) > 0.93) col = mix(col, uPalWhite * length(col), 0.5);
    morph = bitOf(L, s, 13 + int(uDataEpoch));
    // input packets: a bright run travelling faster than the text into the focal point
    for (int k = 0; k < 4; k++) {
      vec4 pk = uStreamPk[s * 4 + k];
      if (pk.y <= 0.0) continue;
      float pu = wrapDiff(uTime - pk.x) / pk.y;
      if (pu < 0.0 || pu > 1.25) continue;
      float d = (u - pu) * len;                          // cells relative to packet head
      float trailK = d < 0.0 ? exp(d / 4.5) : exp(-d * d * 1.5);
      float boost = trailK * pk.z * (1.0 - smoothstep(1.0, 1.25, pu));
      bright += boost * 2.4;
      vis = max(vis, min(boost * 3.0, 1.0) * smoothstep(0.0, 0.05, u) * (1.0 - smoothstep(0.97, 1.0, u)));
    }
    bright *= uStreamGain * (1.0 + uResonance * 0.8);
  } else {
    // ═════ QUANTUM MATRIX ═════
    int row = int(aCell.x + 0.5);
    int c = int(aCell.y + 0.5);
    int layer = int(aCell.z + 0.5);
    vec4 r0 = texelFetch(uRowTex, ivec2(0, row), 0);   // shift, tick time, tick duration, energy
    vec4 r1 = texelFetch(uRowTex, ivec2(1, row), 0);   // energy family, -, -, -
    float slide = clamp(wrapDiff(uTime - r0.y) / max(r0.z, 1e-3), 0.0, 1.0);
    slide = slide * slide * (3.0 - 2.0 * slide);
    int shift = int(r0.x + 0.5);
    int L = imod(c - shift, 4096);
    float xCol = float(c) - 1.0 + slide;
    int salt = row * 3 + layer;

    float rowH = hash3i(row, 7, layer);
    float rowLen = mix(0.4, 1.0, pow(rowH, 0.75)) * uGlyph.z;
    float fade = 1.0 - smoothstep(rowLen * 0.42, rowLen * 1.02, xCol);
    float dens = pick3(uLayerDensity, layer) * uDensity * (0.08 + 0.84 * fade);
    float hv = hash3i(L, salt, 11);
    vis = smoothstep(hv - 0.05, hv + 0.05, dens);
    vis *= smoothstep(-1.0, 0.0, xCol);                 // slide in from the nexus side
    vis *= 1.0 - smoothstep(uGlyph.z - 1.5, uGlyph.z - 0.5, xCol);

    float hb = hash3i(L, salt, 23);
    bright = mix(0.5, 1.0, hb);
    bright *= mix(0.42, 1.0, exp(-max(xCol, 0.0) / (rowLen * 0.6)));
    bright *= layer == 0 ? 1.0 : (layer == 1 ? 0.5 : 0.36);

    float hf = hash3i(L, salt, 31);
    // reference 1: an azure field (blue → light cyan-blue) with rare gold / magenta / white bits
    vec3 azure = mix(famColor(0.0), famColor(1.0), 0.45);
    if (hf < 0.52) col = azure * mix(0.85, 1.15, hb);
    else if (hf < 0.74) col = famColor(0.0);
    else if (hf < 0.88) col = mix(famColor(0.0), famColor(1.0), 0.68);
    else if (hf < 0.91) col = famColor(5.0);
    else if (hf < 0.94) col = famColor(3.0);
    else if (hf < 0.97) col = famColor(2.0);
    else col = uPalWhite * 0.85;

    // asynchronous flips (≈38 % of glyphs carry their own quantized clock)
    float epochSel = uDataEpoch;
    float rate = 0.0;
    if (hash3i(L, salt, 41) < 0.38) rate = floor(mix(0.035, 0.45, hash3i(L, salt, 43)) * PERIOD + 0.5) / PERIOD;

    // waves first: they decide which data epoch this glyph shows
    float crest = 0.0;
    vec3 waveCol = vec3(0.0);
    float scramble = 0.0;
    float passedNew = 1.0;
    float fr = float(row);
    for (int i = 0; i < 16; i++) {
      if (i >= uWaveCount) break;
      vec4 A = uWaveA[i];
      vec4 B = uWaveB[i];
      float age = wrapDiff(uTime - A.z);
      if (age < 0.0) { if (A.w >= 3.5) passedNew = 0.0; continue; }
      float type = mod(A.w, 4.0);
      bool epochWave = A.w >= 3.5;
      float d;
      float w = 1.0;
      if (type < 0.5) {                       // row wave
        d = abs(xCol - A.x);
        w = exp(-(fr - A.y) * (fr - A.y) * 1.2);
      } else if (type < 1.5) {                // column sweep
        d = abs(fr - A.y);
        w = exp(-(xCol - A.x) * (xCol - A.x) * 0.6);
      } else {                                // radial / block ripple
        d = length(vec2(xCol - A.x, (fr - A.y) * 1.35));
      }
      float front = age * B.x;
      float x = (d - front) / B.y;
      float life = 1.0 - smoothstep(0.7, 1.0, front / 140.0);
      float k = exp(-x * x) * B.z * w * life;
      crest += k;
      waveCol += (B.w < -0.5 ? chromatic(x) : famColor(B.w)) * k;
      scramble = max(scramble, smoothstep(0.35, 0.8, k));
      if (epochWave && d > front) passedNew = 0.0;
    }
    if (passedNew < 0.5) epochSel = uPrevEpoch;

    int eS = int(epochSel);
    float base = bitOf(L, salt, 101 + eS * 7);
    morph = base;
    if (rate > 0.0) {
      float e = uGlyphClock * rate + hash3i(L, salt, 47);
      float ep = floor(e);
      float N = rate * PERIOD;
      float bCur = bitOf(L ^ int(mod(ep, N)) * 977, salt, 131 + eS * 7);
      float bPrev = bitOf(L ^ int(mod(ep - 1.0, N)) * 977, salt, 131 + eS * 7);
      float since = fract(e) / rate;
      morph = mix(bPrev, bCur, smoothstep(0.0, 0.16, since));
    }
    if (scramble > 0.0) {
      float sb = bitOf(L, salt, 151 + int(uTime * 14.0));
      morph = mix(morph, sb, scramble);
    }

    // packets injected by photons (layer 0 only)
    float pkBoost = 0.0;
    if (layer == 0) {
      for (int k = 0; k < 4; k++) {
        vec4 pk = texelFetch(uRowTex, ivec2(2 + k, row), 0);  // start, len, family, birth
        if (pk.y <= 0.0) continue;
        int rel = imod(L - int(pk.x + 0.5), 4096);
        if (float(rel) < pk.y) {
          float age = max(wrapDiff(uTime - pk.w), 0.0);
          // a packet arrives in its channel colour, then settles into the blue field
          float kk = exp(-age / 5.0);
          vec3 pc = famColor(pk.z) * 1.3;
          col = mix(col, pc, 0.12 + 0.88 * kk);
          pkBoost = 0.25 + 2.0 * kk + (rel == int(pk.y + 0.5) - 1 ? 1.6 * kk : 0.0);
          morph = bitOf(rel, row, int(mod(pk.w * 37.0, 65536.0)));
          vis = max(vis, step(xCol, rowLen * 1.06) * smoothstep(-1.0, 0.0, xCol));
        }
      }
    }
    bright = max(bright, pkBoost > 0.0 ? 0.7 : 0.0) * (1.0 + pkBoost);

    // row energy (arrivals / cascades): a glow that runs through the leading cells
    float e = r0.w;
    bright *= 1.0 + e * 1.4 * exp(-max(xCol, 0.0) / 14.0);
    col = mix(col, famColor(r1.x), clamp(e * 0.6, 0.0, 0.6) * exp(-max(xCol, 0.0) / 10.0));

    // waves: brighten and tint
    if (crest > 0.0) {
      col = mix(col, waveCol / max(crest, 1e-4), clamp(crest * 0.75, 0.0, 0.85));
      bright *= 1.0 + crest * 2.4;
      vis = max(vis, min(crest, 1.0) * fade * smoothstep(-1.0, 0.0, xCol) * step(hv, pick3(uLayerDensity, layer) * 1.15));
    }

    wp = vec3(uMatrix.x + pick3(uLayerX, layer) + xCol * uMatrix.y, pick3(uLayerY, layer), uMatrix.z + fr * uMatrix.w);

    // Data Reconstruction: block lifts, flips 180° about its long axis, lands re-written
    if (uReconB.w > 0.5 && layer == 0) {
      float lr = fr - uReconA.x;
      float lc = float(c) - uReconA.y;
      if (lr >= 0.0 && lr < uReconA.z && lc >= 0.0 && lc < uReconA.w) {
        float age = wrapDiff(uTime - uReconB.x);
        float dur = uReconB.y;
        float stagger = (lc / max(uReconA.w - 1.0, 1.0)) * 0.38 * dur;
        float p = clamp((age - stagger) / (0.52 * dur), 0.0, 1.0);
        float pe = p * p * p * (p * (p * 6.0 - 15.0) + 10.0);
        float ang = PI * pe;
        float zc = uMatrix.z + (uReconA.x + (uReconA.z - 1.0) * 0.5) * uMatrix.w;
        float yc = uLayerY.x;
        float dz = wp.z - zc;
        float dy = wp.y - yc;
        wp.z = zc + dz * cos(ang) - dy * sin(ang);
        wp.y = yc + dz * sin(ang) + dy * cos(ang) + sin(PI * pe) * (0.3 + 0.32 * uReconA.z * uMatrix.w);
        float mirrorRow = uReconA.x + (uReconA.z - 1.0) - lr;
        float nb = bitOf(int(lc + 0.5), int(mirrorRow + 0.5), int(mod(uReconB.z * 37.0, 65536.0)));
        morph = mix(morph, nb, smoothstep(0.42, 0.58, pe));
        float glow = sin(PI * pe);
        // converge on the exact look of the packet the CPU writes when the event ends
        bright = mix(bright, max(bright, 0.7) * 2.55, pe) * (1.0 + 2.6 * glow);
        col = mix(col, famColor(0.0) * 1.3, pe);
        col = mix(col, mix(famColor(5.0), uPalWhite, 0.5), 0.55 * glow);
        vis = max(vis, max(glow, pe));
        halo += 0.25 * glow;
      }
    }
    bright *= uMatrixGain * (1.0 + uResonance * 0.35 + uAudio.y * 0.25);
  }

  if (vis * bright < 0.002) { gl_Position = CULLED; return; }

  vec4 vp = viewMatrix * vec4(wp, 1.0);
  float depth = -vp.z;
  float ppu = pxPerUnit(depth);
  float coc = cocPx(depth);
  float H = uGlyph.x;
  float cocW = coc / ppu;
  vec2 halfSize = vec2(uGlyph.y * 0.5, H * 0.5) + vec2(cocW * 0.62 + H * 0.3);
  vp.xy += position.xy * halfSize;
  gl_Position = projectionMatrix * vp;
  vLocal = position.xy * halfSize / H;
  vMorph = morph;
  vShape = vec3(1.0 / max(ppu * H, 1e-3), cocW / H, halo);
  vColor = col * bright * vis * captureAtten(wp.y) * (uPass > 1.5 ? 1.4 : 1.0);
}
