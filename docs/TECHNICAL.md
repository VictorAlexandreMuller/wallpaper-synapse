# Documentação técnica — SYNAPSE

## 1. Stack e build

- **TypeScript 7 + Three.js r187 (WebGL 2) + GLSL ES 3.00 + Vite 8.** Sem WebGPU (não validado
  no CEF do Wallpaper Engine), sem dependências remotas, sem fontes, imagens ou modelos.
- `vite build` em modo biblioteca gera **um único IIFE** (`dist/assets/synapse.js`): scripts de
  módulo ES são bloqueados por CORS em `file://`, que é como o Wallpaper Engine carrega
  wallpapers web; um script clássico `defer` funciona em qualquer cenário.
- `scripts/package-wallpaper.mjs` escreve `index.html`, gera o `project.json` a partir de
  `src/wallpaper-engine/properties.json` (fonte única das propriedades), copia `preview.jpg` e a
  licença, e **valida** a pasta (lista branca de arquivos, sem source maps, sem URLs remotas).

## 2. Modelo de mundo

A arquitetura das referências fica deitada no plano XZ (x da referência → X, y → Z; o topo da
imagem é −Z) com alturas em Y — o que permite a vista de cima (referência 1) e a vista oblíqua
sobre a mesa de vidro (referência 2) com a mesma cena.

| Região | Implementação |
| --- | --- |
| A — Data Input | monólito de vidro (x ≈ −15.6) com três fendas emissivas; três canais de glifos que rolam até os pontos focais (x = −8.8) em alturas 2.3 / 1.72 / 1.14 |
| B — Neural Expansion | 96–240 fibras: Béziers cúbicas do ponto focal até cada linha do nexo, distribuídas por todas as linhas |
| C — Computational Nexus | 5 colunas × 50 nós; ligações sinápticas entre colunas (também Béziers do atlas) |
| D — Quantum Matrix | 50 linhas × até 88 colunas, 3 camadas de profundidade (y 0.2 / 0.64 / 1.1, densidades 1 / 0.2 / 0.09) |
| E — Data Dissipation | linhas de comprimento variável com densidade e brilho decrescentes + partículas que se desprendem e sobem |

`src/layout/layout.ts` contém todas as medidas; os limites `coreBounds`, `allBounds` e
`closeBounds` alimentam o enquadramento automático da câmera.

## 3. Tempo, aleatoriedade e ausência de loops

- **Relógio de shader com período de 4096 s.** `uTime = now mod 4096`; toda frequência usada nos
  shaders é quantizada para `k / 4096` (`quantizeHz`) e todo hash por época usa `mod(rate·4096)`,
  então a passagem pelo período é contínua — o wallpaper pode rodar por dias sem descontinuidade
  e sem perda de precisão de float. Testado em 72 min simulados atravessando o período.
- **RateClocks** (`flow`, `glyph`) integram velocidade × dt, para que mudar a velocidade não
  faça a animação saltar.
- **Aleatoriedade semeada** (`sfc32` + `splitmix32`, `src/core/random.ts`): com a mesma semente o
  estado da simulação é idêntico bit a bit (teste de determinismo). Seed 0 = semente nova a
  cada carga.
- **Sem loops visíveis**: o diretor de eventos é aperiódico (intervalos aleatórios), as linhas da
  matriz são registradores de deslocamento com relógios próprios na CPU, os glifos têm relógios
  quantizados distintos e as ondas/pacotes são causados por fótons.
- **Independência de taxa de quadros**: toda dinâmica usa `dt` (amortecimento exponencial
  `1 − e^(−dt/τ)`); vidas de fótons são analíticas (posição = f(t)), não integradas.

## 4. Sistemas

| Sistema | Arquivo | Técnica |
| --- | --- | --- |
| Atlas de caminhos | `optical-fibers/PathAtlas.ts` | cada fibra, canal de entrada e sinapse é uma Bézier cúbica em uma `DataTexture` RGBA32F (4 texels/caminho); fibras e fótons usam o mesmo `pathPos()` → os fótons seguem exatamente a fibra que respira |
| Fibras | `Fibers.ts`, `fiber.*.glsl` | uma faixa instanciada (220 segmentos, mais densos perto da origem) para todas as fibras = 1 draw call; extrusão em espaço de tela; seção gaussiana com preservação de energia (anti-aliasing analítico, nítida em 1080p e 8K); respiração de duas oitavas com envelope nulo nas pontas |
| Fótons | `Photons.ts`, `photon_*.glsl` | pool instanciado (256–1024); cada fóton = cabeça (sprite branco-quente + halo) + rastro de 28 segmentos com dreno; vida, posição e troca de cor analíticas; upload só do intervalo modificado |
| Nexo | `Nexus.ts`, `node.vert.glsl` | 250 nós instanciados com estado de ativação (tempo, força, família, flash branco) escrito pelo grafo de eventos |
| Matriz | `BinaryMatrix.ts`, `glyph.*.glsl`, `RowState.ts`, `Waves.ts` | glifos SDF procedurais ("0" anel estádio, "1" haste + bandeira) com morph SDF entre 0 e 1; cada linha é um registrador clocado pela CPU (textura 6 × 50): deslocamento suave, pacotes injetados por fótons, energia; 16 slots de ondas (linha, coluna, radial, troca de época cromática); flips assíncronos; Reconstrução com rotação 3D de 180° |
| Ambiente | `Environment.ts`, `floor.*.glsl`, `monolith.*.glsl` | piso de vidro (ver §5), monólito de vidro com bisel, céu em gradiente, brilhos volumétricos (sprites aditivos dirigidos por eventos) |
| Partículas | `Particles.ts` | sem estado: posições de Lissajous quantizadas (ambiente) e vidas quantizadas (dissipação), com redemoinho em torno do cursor |
| Câmera | `CameraRig.ts` | planos em espaço de órbita (yaw/pitch/fov/alvo), quaternion YXZ (horizonte sempre nivelado), distância de enquadramento em forma fechada a partir dos 8 cantos dos limites → nenhum corte em qualquer proporção (testado de 9:16 a 32:9 e 8K); segmentos smootherstep de 26–42 s + pausas de 30–70 s; deriva de baixa frequência; amortecimento crítico (sem cortes) |
| Eventos | `events/Director.ts`, `Scheduler.ts` | grafo causal em min-heap (§6) |
| Áudio | `audio/AudioReactivity.ts` | 128 amostras do WE → graves/médios/agudos com pico adaptativo, ataque 60 ms, liberação 450 ms; decai a zero se o WE parar de enviar |
| Desempenho | `performance/PerfMonitor.ts` | EMA + percentis; escala adaptativa (−10 % após 4 s acima de 122 % do orçamento, +10 % após 12 s abaixo de 104 %, 6 s de espera) — **desligada** no World Championship |

## 5. Pipeline de renderização (por quadro)

1. **Captura de emissão** — câmera ortográfica de cima renderiza só os emissores em 640 × 320
   (WC); desfoque estreito + largo → luz difusa que a própria arquitetura projeta no vidro.
2. **Reflexo planar** — a mesma câmera multiplicada por `scale(1, −1, 1)` renderiza monólito e
   emissores em um alvo de 40–60 % da resolução; versões nítida e borrada (alongada na vertical)
   são misturadas por um mapa de rugosidade, distorcidas por micro-normais, ponderadas por
   Fresnel de Schlick (F0 = 0.04) e amostradas em espaço de tela.
3. **Passe principal HDR (MSAA 0–4×)** — céu → piso → monólito → emissores aditivos (ordem de
   renderização fixa, sem escrita de profundidade para aditivos).
4. **Pós** — bloom em cadeia de mips (13 taps com média de Karis + limiar suave; upsample tenda),
   streak anamórfico, composição: aberração cromática mínima, exposição, vinheta, ACES (ajuste
   de Hill), contraste logarítmico, saturação, lift, sRGB e dither IGN.

**Profundidade de campo integrada nos shaders**: como tudo é aditivo, cada elemento calcula o
próprio círculo de confusão (linhas alargadas com energia preservada, sprites em bokeh, glifos
suavizados) — sem o custo e os artefatos de um DoF de pós-processamento sobre aditivos.

Draw calls por quadro (todas as passagens): 50 (ECO) a 59 (ULTRA / WC).

## 6. Grafo causal de eventos

```
pacote de entrada ─▶ divisão focal (2–6 fótons, "multiplicação paralela", flash focal)
   ─▶ fótons nas fibras (1.5–5 s) ─▶ chegada ao nexo col. 0
         └─ 18 %: transferência de canal (flash branco, nova cor)
   ─▶ saltos pelas 5 colunas via fótons sinápticos (70 ms)
   ─▶ pacote de 3–8 caracteres injetado na linha (registrador rápido) + 55 %: onda de linha
```

- **Neural Cascade** (20–90 s): busca em largura pelo grafo sináptico com orçamento de 46 nós,
  no máximo 2 simultâneas, fótons de retropropagação nas fibras.
- **Data Reconstruction** (1–3 min): bloco de 4–6 linhas × 6–10 colunas congela, sobe, gira 180°
  em 3D e pousa reescrito — com os mesmos bits que a CPU grava ao final.
- **Quantum Resonance** (3–6 min, 6–12 s): os três canais disparam juntos; 22–30 fótons por canal
  com durações resolvidas para convergir no nexo no instante tc = t0 + 4.2 s; varredura branca
  controlada pelo nexo; onda cromática radial que troca a "época" dos dados de toda a matriz.
  Pico medido: 0.05 % dos pixels perto do branco, luminância média 1.56× (sem flash agressivo).

## 7. Integração com o Wallpaper Engine

- `window.wallpaperPropertyListener` é instalado **sincronamente** no carregamento:
  `applyUserProperties` (mapeado por `properties.json`: sliders com escala, bools, combos),
  `applyGeneralProperties` (`fps` → limitador de quadros), `setPaused`.
- `window.wallpaperRegisterAudioListener` (se existir) + `"supportsaudioprocessing": true`.
- Propriedades que mudam a estrutura (preset, número de fibras, semente) reconstroem o mundo
  com descarte de todos os recursos de GPU (teste de vazamento: geometrias, texturas e programas
  estáveis).
- Pausa: a simulação congela e o próximo quadro não salta no tempo. Aba oculta também pausa.
- Perda de contexto WebGL: `preventDefault`, loop suspenso, Three.js recria os recursos no
  restore, simulação continua.
- DPR do WE: a resolução de saída segue `innerWidth × devicePixelRatio` (limitada a 7680 px de
  largura); a resolução interna = saída × escala do preset × escala adaptativa.

## 8. API de automação (desenvolvimento / testes)

`window.__synapse`: `advance(s, dt)`, `step(dt)`, `render()`, `stats()`, `set(patch)`,
`trigger('resonance'|'cascade'|'reconstruction')`, `loseContext()`, `restoreContext()`, `app`.
Com `?capture=1` não há loop de `requestAnimationFrame` e o canvas preserva o buffer, o que
permite capturas determinísticas em qualquer resolução (`size=3840x2160`).

## 9. Scripts

| Script | Função |
| --- | --- |
| `npm run build` | typecheck → bundle → `dist/` validado |
| `npm test` | suíte automatizada em GPU real (`tests/run-tests.mjs`) |
| `npm run bench` | benchmark por preset × resolução (`tests/results/bench.json`) |
| `npm run capture -- --set review\|release\|events\|modes\|preview` | capturas reais (PNG + JPEG) |
| `node scripts/record.mjs --seconds 40 --resonance 9` | vídeo em tempo real (MediaRecorder do Chrome, H.264) |
| `node scripts/probe-video.mjs <arquivo>` | verifica duração, resolução e quadros do vídeo |
| `node scripts/filmstrip.mjs <out.jpg>` | quadros consecutivos lado a lado (QA de movimento) |
| `node scripts/contact-sheet.mjs <out> <cols> <imgs…>` | folha de contato rotulada |

Todos os scripts usam o Chrome/Edge já instalado (`puppeteer-core`, nenhum navegador baixado;
caminho configurável por `SYNAPSE_BROWSER`).
