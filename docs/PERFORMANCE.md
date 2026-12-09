# Relatório de performance — SYNAPSE

Dados brutos: `tests/results/bench.json` (gerado por `npm run bench`).

## Ambiente de medição

- GPU: **NVIDIA GeForce RTX 2070 SUPER** (ANGLE / Direct3D 11), Windows 11, Chrome local em modo
  headless com GPU real.
- Build de produção (`dist/`) carregado por `file://`, semente 7, câmera cinematográfica,
  25 s de simulação pré-rodada, 40 quadros de aquecimento, **240 quadros medidos**.

## Metodologia

Para cada quadro: `step(1/60)` + `render()` (todas as passagens: captura de emissão, reflexo,
passe principal, bloom, streak, composição) e depois um `readPixels` de 1 pixel, que obriga a
GPU a terminar. O tempo medido é portanto o custo **CPU + GPU completo, sem sobreposição**
entre CPU e GPU — um limite superior conservador do tempo de quadro real (no navegador a CPU
prepara o quadro seguinte enquanto a GPU desenha o atual). A escala adaptativa fica desligada
nesta medição, então cada preset é medido na resolução interna nominal.

## Resultados (ms por quadro)

| Saída | Preset | Interna | média | p95 | p99 | CPU (JS) | ≈ FPS possível | draw calls |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1920×1080 | ECO | 1152×648 | 1.79 | 2.20 | 2.60 | 0.41 | 560 | 50 |
| 1920×1080 | BALANCED | 1536×864 | 2.27 | 2.90 | 3.20 | 0.48 | 440 | 52 |
| 1920×1080 | ULTRA | 1920×1080 | 3.28 | 4.40 | 4.80 | 0.56 | 305 | 59 |
| 1920×1080 | WORLD CHAMPIONSHIP | 1920×1080 | 3.73 | 4.70 | 5.30 | 0.56 | 268 | 59 |
| 2560×1440 | ECO | 1536×864 | 2.23 | 2.90 | 3.10 | 0.49 | 449 | 50 |
| 2560×1440 | BALANCED | 2048×1152 | 3.02 | 3.90 | 4.30 | 0.63 | 331 | 52 |
| 2560×1440 | ULTRA | 2560×1440 | 4.13 | 4.90 | 5.30 | 0.56 | 242 | 59 |
| 2560×1440 | WORLD CHAMPIONSHIP | 2560×1440 | 5.59 | 6.40 | 6.90 | 0.70 | 179 | 59 |
| 3840×2160 | ECO | 2304×1296 | 2.84 | 3.80 | 4.30 | 0.50 | 352 | 50 |
| 3840×2160 | BALANCED | 3072×1728 | 3.68 | 4.30 | 4.40 | 0.48 | 272 | 52 |
| 3840×2160 | ULTRA | 3840×2160 | 6.55 | 7.30 | 7.50 | 0.54 | 153 | 59 |
| **3840×2160** | **WORLD CHAMPIONSHIP** | **3840×2160** | **7.68** | **8.70** | **8.90** | 0.55 | **130** | 59 |

## Leitura

- **Meta de 60 FPS em 4K nativo (16.7 ms): atingida com folga** em todos os presets; o pior p99
  (WC 4K, 8.9 ms) usa 53 % do orçamento. 120 Hz (8.3 ms) fica no limite no WC 4K (média
  7.7 ms, p95 8.7 ms) e com folga no ULTRA 1440p ou abaixo. 144 Hz (6.9 ms) é atingível em
  ULTRA/WC até 1440p.
- A CPU gasta ~0.5 ms por quadro (simulação + submissão de 50–59 draw calls): o custo é
  dominado pela GPU (taxa de preenchimento dos aditivos em 4K + MSAA 4×).
- Variação entre execuções: ±10–15 % (uma primeira rodada antes do último ajuste dos fótons
  mediu 7.03 ms no WC 4K).

## Memória e estabilidade

- Recursos de GPU constantes: 12 geometrias, 26 texturas, 15 programas — idênticos após 72 min
  simulados e após 6 reconstruções do mundo (teste de vazamento).
- Pools limitados: fótons ≤ capacidade do preset (256–1024, sem crescimento), fila de eventos
  < 100 entradas em regime (máx. observado 71), 16 slots de onda.
- Nenhuma alocação por quadro nos caminhos quentes (buffers instanciados reutilizados, upload só
  dos intervalos modificados).

## Comportamento adaptativo

- ECO/BALANCED/ULTRA: se o intervalo médio de apresentação ficar > 122 % do orçamento por 4 s,
  a resolução interna cai 10 % (mínimo 55 %); volta +10 % após 12 s abaixo de 104 %.
- **WORLD CHAMPIONSHIP nunca reduz a resolução interna** (testado: 3840×2160 interno em saída 4K).
- Power saving: ≤ 30 FPS, resolução interna 75 %, reflexo 80 %, sem streaks, DoF 60 %,
  partículas 50 %.
- Limitador de FPS do WE testado: limite 30 → 30.4 FPS medidos, simulação em tempo real
  (fator 0.994).
