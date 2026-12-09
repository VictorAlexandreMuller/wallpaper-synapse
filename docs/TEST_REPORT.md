# Relatório de testes — SYNAPSE

Resultado bruto: `tests/results/latest.json` · comando: `npm test` (após `npm run build`).

**Resultado: 12 / 12 grupos aprovados, 122 verificações, 0 falhas** — build de produção
carregado por `file://` (como no Wallpaper Engine), GPU real (RTX 2070 SUPER, ANGLE/D3D11),
Chrome local via puppeteer-core. Todo grupo também verifica **zero erros/avisos no console** e
**zero requisições remotas**.

| # | Grupo | Verificações principais (valores medidos) |
| --- | --- | --- |
| 1 | Carga offline + primeiro quadro | quadro não preto (luminância média 0.118), nada estourado (0.00 % de pixels brancos), fótons em voo após 20 s (23), 9 929 instâncias de glifo, 192 fibras |
| 2 | Propriedades do Wallpaper Engine | as 32 propriedades mapeadas com o valor padrão do `project.json` chegam idênticas às configurações; slider com escala (150 % → 1.5); combo (modo GOLDEN); reconstrução estrutural (96 fibras); bool |
| 3 | Limite de FPS + pausa | `applyGeneralProperties({fps:30})` → 30.0 FPS; simulação em tempo real (0.997); `setPaused(true)` congela (0.0000); retomada sem salto (0.970) |
| 4 | Resoluções, proporções e enquadramento | 1920×1080, 2560×1440, 3840×2160, 1920×1200, 3440×1440, 5120×1440, 7680×4320, 1080×1920: renderiza na resolução nativa e a composição essencial (pontos focais → fibras → nexo → matriz) fica dentro do quadro nos 8 planos de câmera; pior canto a 0.894 da borda (NDC) |
| 5 | Presets | ECO 0.60× (96 fibras), BALANCED 0.80× (144), ULTRA 1.00× (192), WORLD CHAMPIONSHIP 3840×2160 interno nativo (240) |
| 6 | Modos visuais | 8 modos visíveis e sem estouro (máx. 0.01 % de pixels brancos); troca de modo gradual (1.0/255 de mudança média no primeiro quadro) |
| 7 | Eventos | Quantum Resonance registrada; pico com 0.05 % de pixels perto do branco e luminância média 1.54× (sem flash agressivo); cascata gera fótons (38); cascata e reconstrução registradas |
| 8 | Perda de contexto WebGL | eventos lost/restored recebidos; volta a renderizar com a mesma luminância (0.121 → 0.120) |
| 9 | Longa duração | 72 min simulados atravessando o período de 4096 s do relógio, em passos de 0.1 s: pool de fótons limitado (máx. 71), fila de eventos limitada (máx. 71), ondas ≤ 16, recursos de GPU constantes (12 geometrias / 26 texturas), fluxo continua após o período, renderiza ao final |
| 10 | Determinismo | mesma semente → estado idêntico e imagem idêntica bit a bit (preset sem MSAA; ver limitações) |
| 11 | Reatividade ao áudio | listener do WE registrado; graves reagem (0.80); decai quando o áudio para (0.038) |
| 12 | Vazamentos de GPU | 6 reconstruções do mundo: geometrias 12 → 12, texturas 26 → 26, programas 15 → 15 |

## Outras verificações executadas

| Verificação | Resultado |
| --- | --- |
| `tsc --noEmit` (strict, noUnused*) | sem erros |
| `vite build` + empacotamento | `dist/` validado: só 5 arquivos permitidos, sem source map, sem URL remota |
| Shaders | compilação sem erros nem avisos (o aviso de indexação dinâmica de vetores foi eliminado) |
| Benchmark | ver [PERFORMANCE.md](PERFORMANCE.md) |
| QA visual | 9 iterações de comparação entre capturas reais e as referências ([ART_DIRECTION.md](ART_DIRECTION.md)); capturas 4K das 8 perspectivas, 8 modos e 4 eventos |
| QA de movimento | filmstrip de quadros consecutivos (`screenshots/filmstrip-flow.jpg`): texto dos canais rolando, pacotes chegando aos pontos focais, fótons avançando nas fibras, flips e deslocamentos na matriz |
| Vídeo 4K | `screenshots/synapse-4k-showcase.mp4`: 3840×2160, 39.96 s, 1 160 quadros decodificados na verificação |

## Não testado

Ver [LIMITATIONS.md](LIMITATIONS.md) — principalmente a importação dentro do próprio Wallpaper
Engine, o áudio real do WE e outras GPUs.
