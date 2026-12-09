# Checkpoints e decisões — SYNAPSE

Registro persistente para retomada segura. Mais recente no topo.

## Aplicativo Windows independente — 2026-12-08 · v1.0.0

- `exe/publish/SynapseWallpaper.exe` (C# / .NET 10 / WinForms + WebView2, autocontido, arquivo único,
  ~48 MB) roda o mesmo `dist/` atrás dos ícones, sem Wallpaper Engine. Tudo em `exe/`.
- Validado no desktop real com o autoteste embutido (relatórios em `exe/test-results/`, resumo em
  `exe/docs/TEST_REPORT.md`); o que não foi executado está em `exe/docs/LIMITATIONS.md`.
- O build web continua determinístico: após `exe/scripts/build.ps1`, `dist/` permaneceu idêntico (SHA-256)
  à cópia instalada no Wallpaper Engine.
- Decisões: `exe/docs/DECISIONS.md`. Retomada: `exe/BUILD.md` e `exe/CLAUDE.md`.

## Estado do wallpaper web — 2026-12-08 · v1.0.0

- Todas as fases 01–09 executadas; `npm run build` gera `dist/` validado (5 arquivos, ≈ 765 KB).
- Suíte automatizada: 12/12 grupos, 122 verificações (resultado em `tests/results/latest.json`).
- Benchmark: `tests/results/bench.json` (RTX 2070 SUPER, 4K WC ≈ 7 ms/quadro).
- Capturas reais 4K das 8 perspectivas, 8 modos, 4 eventos, imagem de apresentação, preview do
  WE, filmstrip de movimento e vídeo 4K (40 s, H.264) em `screenshots/`.
- 2026-12-08: `dist/` copiado (com permissão) para
  `wallpaper_engine/projects/myprojects/synapse`, verificado por SHA-256. Ao reconstruir, copie
  de novo para atualizar a instalação.
- **Pendente:** abrir e observar o wallpaper dentro do Wallpaper Engine (o controle da interface
  do WE foi recusado; ver `LIMITATIONS.md`).

## Decisões importantes

| Decisão | Motivo |
| --- | --- |
| Arquitetura deitada no plano XZ | uma só cena atende à referência 1 (vista de cima) e à referência 2 (vista oblíqua sobre a mesa) |
| Bundle IIFE clássico + `<script defer>` | módulos ES falham por CORS em `file://` (como o WE carrega wallpapers web) |
| `properties.json` como fonte única | o mesmo arquivo gera o `project.json` e alimenta o mapeamento em runtime e os testes |
| Relógio de shader com período 4096 s e frequências quantizadas | sem perda de precisão e sem descontinuidade em execuções de dias |
| Atlas de Béziers em textura float | fibras, fótons e sinapses compartilham a mesma curva → fótons sempre sobre a fibra que respira |
| DoF integrado por elemento | a cena é aditiva; DoF de pós em aditivos gera halos e custa mais |
| Glifos SDF procedurais | nitidez vetorial em qualquer resolução, morph 0↔1, sem fontes de terceiros |
| World Championship sem resolução adaptativa | exigência do prompt ("não reduza silenciosamente…") |
| Softboxes em espaço de direção | destaques coerentes em vistas rasantes, ausentes na vista de cima |
| Teste de determinismo de imagem em preset sem MSAA | MSAA no ANGLE/D3D11 não é bit a bit reprodutível |
| Não importar no WE automaticamente | escrever fora do diretório autorizado requer permissão (concedida em 2026-12-08 só para copiar `dist/` para `myprojects/synapse`) |

## Histórico

1. Pesquisa: análise das referências, extração de paleta, validação da API de wallpapers web do
   WE (documentação + exemplos instalados + versão do CEF).
2. Núcleo: Vite/TS, RNG semeado, relógio, layout, settings/presets/modos, App com passes.
3. Óptica: atlas de caminhos, fibras, fótons.
4. Computação: nexo, registradores da matriz, ondas, glifos SDF.
5. VFX: piso de vidro com reflexo planar, monólito, brilhos, partículas, bloom/streak/ACES.
6. Eventos: diretor causal, cascata, reconstrução, ressonância; câmera cinematográfica.
7. WE: bridge de propriedades, FPS, pausa, áudio.
8. Refinamento artístico: 9 iterações comparando capturas reais com as referências
   (ver `ART_DIRECTION.md`).
9. QA: build de produção, testes automatizados, benchmark, capturas 4K, vídeo, documentação.

## Como retomar

```powershell
npm install
npm run dev                      # http://localhost:5173/?debug=1&seed=7
npm test                         # precisa de dist/ (npm run build)
npm run capture -- --set review  # capturas rápidas 1080p para comparar com as referências
```
