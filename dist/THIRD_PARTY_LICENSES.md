# Third-party licences — SYNAPSE

The production wallpaper (`dist/`) bundles exactly one third-party library. Everything else
(shaders, glyph SDFs, simulation, post-processing, layout) is original code of this project.
No fonts, images, textures, audio files or 3-D models are shipped: every visual element is
generated procedurally at run time.

## three.js — r187 (npm `three@0.187.0`)

Bundled (minified) inside `assets/synapse.js`. https://threejs.org

```
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Development-only tools (not redistributed)

Used to build, capture and test; none of them is present in `dist/`:

| Tool | Licence | Use |
| --- | --- | --- |
| Vite 8 | MIT | dev server, production bundling |
| TypeScript 7 | Apache-2.0 | type checking |
| @types/three | MIT | type definitions |
| puppeteer-core 26 | Apache-2.0 | real-GPU captures, benchmark and tests through the locally installed Chrome (no browser download) |

## Reference images

`references/` holds the two art-direction references supplied by the project owner. They
were used only for visual comparison; they are **not** part of the build and are never
redistributed. No pixel of them is used by the wallpaper.
