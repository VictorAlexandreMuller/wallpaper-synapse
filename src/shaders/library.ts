/**
 * Shader library: GLSL sources imported as raw strings and a tiny `#include <name>`
 * resolver for the shared chunks. Keeps every shader readable as a standalone .glsl file.
 */
import common from './chunks/common.glsl?raw';
import vertex from './chunks/vertex.glsl?raw';
import path from './chunks/path.glsl?raw';
import sprite from './chunks/sprite.glsl?raw';

import fiberVert from './fiber.vert.glsl?raw';
import fiberFrag from './fiber.frag.glsl?raw';
import photonTrailVert from './photon_trail.vert.glsl?raw';
import photonTrailFrag from './photon_trail.frag.glsl?raw';
import photonHeadVert from './photon_head.vert.glsl?raw';
import spriteFrag from './sprite.frag.glsl?raw';
import nodeVert from './node.vert.glsl?raw';
import glyphVert from './glyph.vert.glsl?raw';
import glyphFrag from './glyph.frag.glsl?raw';
import particlesVert from './particles.vert.glsl?raw';
import glowVert from './glow.vert.glsl?raw';
import floorVert from './floor.vert.glsl?raw';
import floorFrag from './floor.frag.glsl?raw';
import monolithVert from './monolith.vert.glsl?raw';
import monolithFrag from './monolith.frag.glsl?raw';
import { skyFrag, skyVert } from './sky.glsl';

const CHUNKS: Record<string, string> = { common, vertex, path, sprite };

export function resolveIncludes(src: string, seen = new Set<string>()): string {
  return src.replace(/^[ \t]*#include\s+<([\w-]+)>/gm, (_m, name: string) => {
    const chunk = CHUNKS[name];
    if (chunk === undefined) throw new Error(`Unknown shader chunk <${name}>`);
    if (seen.has(name)) return `// <${name}> already included`;
    seen.add(name);
    return resolveIncludes(chunk, seen);
  });
}

/** three.js declares no fragment output for GLSL3 materials: declare one and keep gl_FragColor syntax. */
export const FRAG_OUT = `layout(location = 0) out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
`;

function program(vert: string, frag: string) {
  return { vertexShader: resolveIncludes(vert), fragmentShader: FRAG_OUT + resolveIncludes(frag) };
}

export const SHADERS = {
  fiber: program(fiberVert, fiberFrag),
  photonTrail: program(photonTrailVert, photonTrailFrag),
  photonHead: program(photonHeadVert, spriteFrag),
  node: program(nodeVert, spriteFrag),
  glyph: program(glyphVert, glyphFrag),
  particles: program(particlesVert, spriteFrag),
  glow: program(glowVert, spriteFrag),
  floor: program(floorVert, floorFrag),
  monolith: program(monolithVert, monolithFrag),
  sky: program(skyVert, skyFrag),
};
