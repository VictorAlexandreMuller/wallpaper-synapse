# Relatório de testes — SYNAPSE para Windows

Data: 2026-12-08 · Executável: `exe/publish/SynapseWallpaper.exe` v1.0.0 (Release, x64, autocontido,
arquivo único, ~48 MB) · Máquina: Windows 11 Pro build 26300, AMD Ryzen 5 3600 (6 núcleos / 12 threads), RTX 2070 SUPER,
monitor 1 1920×1080 @ 179 Hz, monitor 2 1280×1024, WebView2 Runtime 158.0.4370.61, Wallpaper Engine
aberto ao mesmo tempo.

**Tudo abaixo foi executado de verdade no desktop real**, com o app anexado atrás dos ícones. O que
não foi executado está em [`LIMITATIONS.md`](LIMITATIONS.md). Relatórios completos (JSON), logs e
capturas: `exe/test-results/`.

## 1. Autoteste completo (`--selftest … --seconds 15 --check-all`, preset ULTRA, nativo)

Resultado: **36/36 verificações aprovadas** (código de saída 0) — com o binário anterior às duas últimas correções de economia de energia; **pendente:** repetir `--check-all` com o binário final.

| Verificação | Resultado medido |
| --- | --- |
| Janela de cada monitor dentro do `WorkerW` (filho do `Progman`), abaixo do `SHELLDLL_DefView` (ícones), visível, não “cloaked” | ✅ 2/2 monitores; ordem `SHELLDLL_DefView > WorkerW`; nossas janelas acima das do Wallpaper Engine no mesmo WorkerW |
| WebGL 2 na GPU física | ✅ ANGLE / NVIDIA GeForce RTX 2070 SUPER / Direct3D11 (sem SwiftShader) |
| Resolução de saída = monitor; interna = saída (ULTRA) | ✅ 1920×1080 e 1280×1024 |
| Animação ativa (fótons, 9 929 glifos, 192 fibras) e limite de FPS | ✅ 60,0 FPS nos dois monitores (limite 60) |
| Sem erros de console | ✅ 0 |
| Pausa congela; retomada sem salto de tempo | ✅ `now` idêntico durante a pausa; +2,0 s após 2 s de retomada |
| Pausa profunda (oculta + suspensa) e retomada | ✅ renderizadores suspensos; voltou a animar |
| Partida pausada desenha o 1º quadro e congela | ✅ `now` = 1/60 s parado, 9 % de pixels claros (cena real, não página vazia); retomou |
| Recuperação: janela do wallpaper destruída (como num travamento do Explorer) | ✅ recriado e reanexado atrás dos ícones em 2,0 s |
| Janela em tela cheia sobre o monitor 2 (simula jogo) | ✅ monitor 2 em pausa profunda (“app em tela cheia”), monitor 1 continuou animando; retomou ao fechar |
| Economia de energia (estado simulado) com ULTRA | ✅ ver seção 3 |
| Offline | ✅ 0 requisições bloqueadas (nenhum acesso fora do app) |
| Configurações persistidas em disco | ✅ |
| Janela de Configurações: abre, recebe o estado, todas as 9 seções renderizam, sem erros de script, fecha e é liberada | ✅ capturas `settings-*.png` |
| Configurações → FPS 30 pela interface chega ao wallpaper | ✅ 30,1 FPS medidos |
| Abrir as Configurações não trava o wallpaper | ✅ pior intervalo entre quadros na abertura 16,9 ms (0 quadros > 25 ms); estável aberto (máx. 16,9 ms em 240 quadros) |
| Autostart: valor `Run` gravado e removido (estado anterior restaurado) | ✅ |

## 2. 4K WORLD CHAMPIONSHIP (`--force4k --preset championship --check-autostart --seconds 20`)

Resultado: **30/30 verificações aprovadas** (código de saída 0).

| Medida | Monitor 1 | Monitor 2 |
| --- | --- | --- |
| Saída / interna | 3840×2160 / **3840×2160** | 3840×3072 / **3840×3072** |
| FPS (limite 60) | 59,9–60,0 durante 20 s | 60 |
| Fibras / glifos | 240 / 10 529 | 240 / 10 529 |
| Redução adaptativa | nenhuma (`adaptiveScale` = 1 em todas as amostras) | idem |

Medido por fora (contadores de GPU por processo, CIM), durante a execução: GPU 3D **~68 %** (máx. 70 %),
VRAM dedicada **1,9 GB**, CPU **6,5 %** da máquina, working set 622 MB (memória privada 2,4 GB, quase
toda do processo de GPU do WebView2).

## 3. Política de bateria / Economia de energia do Windows (“Economizar”, estado simulado)

| Preset | Resultado |
| --- | --- |
| WORLD CHAMPIONSHIP 4K | ✅ interna **mantida** em 3840×2160; só o FPS caiu para 30 |
| ULTRA nativo | ✅ 30 FPS e interna **1440×810** (75 % de 1920×1080). Na primeira execução do teste a resolução **não** mudava: bug do build web (ver seção 8), contornado no host |

## 4. Uso de recursos (2 monitores, nativo, ULTRA, 60 FPS)

| Estado | CPU (% da máquina) | GPU 3D | VRAM | Working set | Como |
| --- | --- | --- | --- | --- | --- |
| Animando | 6,3 % | ~16 % | 302 MB | ~616 MB | contadores externos, 8 s |
| Pausado por janelas maximizadas (uso real) — **antes** de estacionar o laço de quadros | 1,72 % | 0 % | 75 MB | 522 MB | externo, 10 s |
| Pausado por janelas maximizadas — **depois** (versão final) | **0,05 %** | 0 % | 75 MB | 507 MB | externo, 10 s |
| Pausa profunda (oculto + suspenso) | 0,16 % | — | — | 488 MB | autoteste |

## 5. Fluxos reais fora do autoteste (`--data` isolado)

| Teste | Resultado |
| --- | --- |
| Inicialização normal (1ª execução, cache frio) | ✅ pronto em 8,4 s; ambas as janelas no WorkerW acima do WE e abaixo dos ícones |
| Barra de tarefas / Alt+Tab | ✅ nenhuma janela de nível superior visível (só a de Configurações quando aberta) |
| Pausa automática real | ✅ log: `paused — janela maximizada` nos dois monitores; conferido: há janelas realmente maximizadas (pxgme no monitor 1; Chrome e Discord no monitor 2) |
| 2ª instância | ✅ código 2; a instância em execução abriu “SYNAPSE — Configurações” |
| `--exit` | ✅ código 2 (instância avisada); processo encerrado em 1,17 s; os 8 processos WebView2 encerrados em 1,25 s; camada da área de trabalho voltou exatamente ao estado anterior (só as janelas do WE) |
| `--autostart` (silencioso) | ✅ esperou o shell, nenhuma janela aberta, wallpaper pronto 3,6 s após iniciar (cache quente) |
| 2º `--autostart` | ✅ código 2, ignorado sem abrir nada |
| Registro após os testes de autostart | ✅ sem valor `SYNAPSE Wallpaper` (estado original) |

## 6. Estabilidade (`--seconds 600`, ULTRA nativo)

**26/26 verificações aprovadas** (binário com o contorno do `powersaving`). FPS 60,0–60,1 durante os 600 s (20 amostras).

| Processo (soma dos 2 monitores) | Privada aos 30 s | Privada aos 600 s |
| --- | --- | --- |
| Host (.NET) | 65 MB | 67 MB |
| Navegador WebView2 | 39 MB | 38 MB |
| GPU | 468 MB | 434 MB |
| **Renderizadores (páginas)** | **77 MB** | **169 MB** |

Heap JS (6–10 MB) e objetos Three.js (12 geometrias, 26 texturas) **estáveis**. Já a memória nativa dos
renderizadores cresceu ~9 MB/min, desacelerando no último minuto (165 → 167 → 171 → 169). **Não concluído:** se
ela se estabiliza (soak de 30 min em andamento) e se o mesmo ocorre no Chrome comum (comparação iniciada, mas o
script de medição só somou os processos do Chrome, sem separar os renderizadores, e precisa ser refeito).

## 7. Tempo até o wallpaper aparecer

| Situação | Tempo (início do processo → páginas prontas) |
| --- | --- |
| 1ª execução (perfil WebView2 novo + aquecimento das Configurações em paralelo) | 8,4–9,3 s |
| Execuções seguintes | 1,4 s (autoteste) · 3,6 s com `--autostart` (inclui 2,5 s de espera de acomodação do shell) |

## 8. Problemas encontrados e corrigidos durante a validação

| Problema (medido) | Correção |
| --- | --- |
| Abrir as Configurações congelava o wallpaper ~1,4 s (3 travamentos de 260–670 ms) na primeira vez | Diagnóstico por intervalos de quadro + linha do tempo: compilação de shaders da primeira pintura no processo de GPU compartilhado (cache quente: 28 ms). Aquecimento único fora da tela, em paralelo com o carregamento → 0 travamentos |
| Pausado, cada página acordava a 179 Hz (1,72 % de CPU parado) | `requestAnimationFrame` estacionado durante a pausa no `host-bridge.js` → 0,05 % |
| Partida pausada mostraria página vazia ao revelar | 1º quadro desenhado antes de congelar (verificado: 9 % de pixels claros) |
| Linhas de log perdidas com duas instâncias escrevendo ao mesmo tempo | Escrita compartilhada com nova tentativa |
| Referência WPF desnecessária do pacote WebView2 (aviso MSB3277) | Removida no `.csproj` |
| Detalhe do relatório serializado tarde (motivo vazio) | Materializado antes da retomada |
| Economia de energia ligada em tempo real limitava o FPS mas **não** reduzia a resolução interna (ULTRA ficou 1920×1080) | Causa no build web: `applySettings()` só redimensiona quando o preset muda. Contorno no `host-bridge.js` (evento `resize` sintético quando `powersaving` muda) → 1440×810. O build web não foi alterado; o mesmo comportamento existe no Wallpaper Engine (registrado em `docs/LIMITATIONS.md` da raiz) |

## 9. Integridade do projeto Wallpaper Engine

Após o build completo (`exe/scripts/build.ps1`, que roda `npm run build`), os 5 arquivos de `dist/`
continuam **idênticos (SHA-256)** à cópia instalada em `wallpaper_engine/projects/myprojects/synapse`.
Nenhum arquivo do projeto web foi alterado para o aplicativo.

## 10. Instalador `SYNAPSE_Setup.exe` 1.1.0 (2026-12-09)

Máquina: Windows 11 Pro build 26200, Intel UHD Graphics (iGPU), 1 monitor 1920×1080 a **125 %**,
**na bateria (15 %, descarregando)**, WebView2 Runtime 158.0.4370.61, Wallpaper Engine aberto. Estado antes
dos testes: nada instalado, sem configurações — e o mesmo estado foi restaurado no fim. Relatórios:
`exe/test-results/installer-1.1.0/` (`selftest-report.json`, `installer-lifecycle-report.json`).

**Assistente interativo** (percorrido pelo usuário com as opções padrão): instalado em
`%LOCALAPPDATA%\Programs\SYNAPSE` sem UAC, WebView2 detectado (não reinstalado), início automático
gravado, sem atalho na área de trabalho, SYNAPSE aberto ao concluir — wallpaper pronto em 2 s, WebGL 2
na GPU Intel (ANGLE/D3D11), atrás dos ícones (`ProgmanWorkerW`).

**Ciclo de vida (instalação silenciosa, 25/25):** instalação nova com padrões (Run ligado, sem atalho,
menu Iniciar, entrada em *Aplicativos instalados* com versão 1.1.0) · app inicia e fica pronto ·
atualização **com o SYNAPSE aberto** (fechado pelo IPC do próprio app antes da cópia) · configurações
preservadas (FPS 30, velocidade do fluxo 137, pausa em janela maximizada desligada) · início automático e
ausência de atalho mantidos · app atualizado inicia · segunda execução não cria outra instância (repassa
“abrir Configurações”, código 2) · `/TASKS="autostart,desktopicon"` cria `SYNAPSE.lnk` apontando para o
exe · `/TASKS=""` remove atalho e valor Run · `/MERGETASKS="autostart"` grava de novo · desinstalação
**com o app aberto**: fecha o app, remove pasta, entrada de *Aplicativos*, valor Run, atalho do menu
Iniciar, logs e cache do WebView2, e mantém `%APPDATA%\SYNAPSE` (resposta padrão “Não”).

Problema encontrado e corrigido: numa atualização, a sincronização das opções com o estado atual
(`CurPageChanged`) também roda no modo silencioso e anulava `/TASKS` explícito → agora só sincroniza
quando não há `/TASKS`/`/MERGETASKS`.

**Autoteste do exe instalado** (`--selftest … --seconds 20 --check-all`): 27/32. Passaram anexação
atrás dos ícones, WebGL 2 na GPU de hardware, saída 1920×1080 a 125 %, animação, captura, sem erros de
console, pausa/retomada, pausa profunda, política de energia, offline, gravação das configurações,
recuperação após destruir a janela, partida pausada, tela cheia, todas as seções das Configurações (com a
barra de rolagem corrigida), limite de FPS vindo da página, início automático (gravado, removido e
restaurado). **Falharam só as 5 verificações de desempenho** (FPS 18–22 em vez de 60; travamento de 430 ms
ao abrir as Configurações; restauração do preset após economia medida com FPS abaixo do alvo): a iGPU
estava na bateria a 15 % e é limitada pelo Windows. Na mesma bateria de testes em 2026-12-08 (desktop,
RTX 2070 SUPER, na tomada) essas verificações passaram (36/36). **Repetir com o notebook na tomada.**
