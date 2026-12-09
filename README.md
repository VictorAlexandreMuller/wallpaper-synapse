# SYNAPSE — The Architecture of Intelligence

Web Wallpaper procedural em tempo real para **Wallpaper Engine**, renderizado nativamente em
**3840 × 2160** com TypeScript, Three.js (WebGL 2) e GLSL próprio. Três fluxos binários (ciano,
magenta, dourado) se dividem em fibras ópticas que respiram; fótons atravessam um nexo
computacional e escrevem uma matriz quântica viva de milhares de caracteres 0/1 sobre um vidro
escuro e reflexivo. Nada é vídeo: não existe loop, tudo é calculado a cada quadro e de forma
causal.

![Apresentação](screenshots/synapse-presentation.preview.jpg)

## Destaques

| | |
| --- | --- |
| Regiões | A Data Input · B Neural Expansion · C Computational Nexus · D Quantum Matrix · E Data Dissipation |
| Fibras | 96–240 Béziers cúbicas que respiram (1 draw call, faixa em espaço de tela, núcleo gaussiano) |
| Matriz | 3 camadas, ~10 500 instâncias de glifos SDF vetoriais (≈3 600 visíveis — estimativa analítica pela lei de densidade), registradores de deslocamento por linha, flips assíncronos, ondas |
| Eventos | Neural Cascade (20–90 s), Data Reconstruction (1–3 min), Quantum Resonance (3–6 min) — todos causais e semeados |
| Superfície | Vidro escuro: reflexo planar real (câmera espelhada), Fresnel, rugosidade, luz difusa emitida pela própria arquitetura, softboxes, cintilações |
| Câmera | CINEMATIC · STATIC · FRONTAL · PERSPECTIVE · INTERACTIVE · SHOWCASE, enquadramento em forma fechada para qualquer proporção de tela |
| Modos visuais | ORIGINAL · OPTICAL · QUANTUM · DEEP SPACE · CYAN · GOLDEN · MAGENTA · WORLD CHAMPIONSHIP (transições suaves) |
| Presets | ECO · BALANCED · ULTRA · WORLD CHAMPIONSHIP (4K nativo, sem redução silenciosa de resolução) |
| Desempenho medido | 4K World Championship: 7.7 ms/quadro em média (p99 8.9 ms) na RTX 2070 SUPER ([relatório](docs/PERFORMANCE.md)) |
| Testes | 12 grupos / 122 verificações automatizadas em GPU real ([relatório](docs/TEST_REPORT.md)) |
| Pacote final | `dist/` com 5 arquivos, ≈ 765 KB, 100 % offline |

## Aplicativo para Windows (sem Wallpaper Engine)

O mesmo wallpaper roda sozinho no **Windows 10 e 11 (64 bits)**, atrás dos ícones da área de trabalho,
com todos os presets, modos visuais, efeitos e eventos, 100 % offline:

1. Baixe **`SYNAPSE_Setup.exe`** nas *Releases* do GitHub (ou gere com
   `exe\packaging\windows\build-installer.ps1`, ver [exe/BUILD.md](exe/BUILD.md)).
2. Execute e siga o assistente: instala só para o seu usuário (sem pedir administrador), com
   *Iniciar automaticamente com o Windows* ligado e *Atalho na área de trabalho* desligado por padrão.
3. Ajuste tudo em **Configurações** (ícone na bandeja). Desinstale por *Aplicativos instalados*.

Detalhes, linha de comando e solução de problemas: [exe/README.md](exe/README.md). Linux e macOS não
são suportados.

## Uso rápido

```powershell
npm install
npm run dev          # http://localhost:5173/?debug=1
npm run build        # typecheck + bundle + dist/ pronto para o Wallpaper Engine
npm test             # suíte automatizada (GPU real, via Chrome local)
npm run bench        # benchmark por preset e resolução
npm run capture -- --set release   # screenshots 4K das perspectivas
```

Instalação no Wallpaper Engine: [docs/INSTALL.md](docs/INSTALL.md).

Parâmetros de URL para desenvolvimento: `quality`, `mode`, `camera`, `seed`, `shot`
(`frontal|perspective|balanced|elevated|lateral|panoramic|intermediate|low`), `debug=1`,
`capture=1`, `size=3840x2160`, `warmup=<s>` e qualquer configuração numérica/booleana
(`flowSpeed=1.5`, `audio=1` …). Teclas no modo dev: `r` ressonância, `c` cascata,
`d` reconstrução, `s` estatísticas; duplo clique = ressonância (se a interatividade estiver ligada).

## Documentação

| Documento | Conteúdo |
| --- | --- |
| [docs/INSTALL.md](docs/INSTALL.md) | instalação, propriedades do usuário, requisitos, solução de problemas |
| [docs/TECHNICAL.md](docs/TECHNICAL.md) | arquitetura, passes de renderização, sistemas, modelo de tempo, integração WE |
| [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md) | leitura das referências, paleta, interpretação 3D, comparação com capturas reais |
| [docs/PERFORMANCE.md](docs/PERFORMANCE.md) | metodologia e resultados medidos |
| [docs/TEST_REPORT.md](docs/TEST_REPORT.md) | resultados da suíte automatizada e da QA visual |
| [docs/EVALUATION.md](docs/EVALUATION.md) | matriz de avaliação interna com evidências |
| [docs/LIMITATIONS.md](docs/LIMITATIONS.md) | o que não foi verificado e por quê |
| [docs/CHECKPOINTS.md](docs/CHECKPOINTS.md) | estado do projeto e decisões (retomada segura) |
| [exe/README.md](exe/README.md) · [exe/BUILD.md](exe/BUILD.md) | aplicativo e instalador para Windows: uso, build, distribuição |
| [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) | licenças e atribuições |

## Estrutura

```
src/
  core/           App (loop, passes, settings), random (sfc32 semeado), time (relógio 4096 s)
  config/         settings, presets, modos visuais, parâmetros de URL
  layout/         geometria do mundo (regiões A–E)
  optical-fibers/ PathAtlas (Béziers em textura RGBA32F) + Fibers
  photon-system/  Photons (pool instanciado, vida analítica)
  computational-nexus/  Nexus (5 colunas × 50 nós)
  binary-matrix/  RowState (registradores), Waves, BinaryMatrix
  events/         Scheduler (min-heap) + Director (grafo causal e eventos raros)
  environment/    céu, piso de vidro, monólito, brilhos volumétricos
  particles/      partículas ambiente + dissipação (sem estado, GPU)
  camera/         CameraRig (planos, enquadramento, deriva, paralaxe)
  renderer/       PostFX (bloom, streaks, composição ACES), uniforms globais
  shaders/        GLSL (chunks + por sistema)
  wallpaper-engine/ WEBridge + properties.json (fonte única das propriedades)
  audio/ performance/
scripts/   build/packaging, captura 4K, vídeo, benchmark, contact sheets, filmstrip
tests/     suíte automatizada (puppeteer-core + Chrome local)
screenshots/  capturas reais 4K, modos, eventos, vídeo 4K
references/   referências originais (preservadas, fora do build)
dist/      pasta final pronta para o Wallpaper Engine
```
