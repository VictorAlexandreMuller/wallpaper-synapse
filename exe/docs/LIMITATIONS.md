# Limitações e itens não verificados — SYNAPSE para Windows

Estado em 2026-12-08 (instalador: 2026-12-09, ver TEST_REPORT §10), máquina de desenvolvimento: Windows 11 Pro build 26300 (camada 24H2+), RTX 2070
SUPER, monitor 1 1920×1080 @ 179 Hz (100 %), monitor 2 1280×1024 (100 %), WebView2 Runtime
158.0.4370.61. Resultados medidos em [`TEST_REPORT.md`](TEST_REPORT.md).

## Não executado (código existe, comportamento não observado)

| Item | Por quê | O que foi feito no lugar |
| --- | --- | --- |
| **Reinício real do Explorer** | Fecha as janelas do Explorer e a barra de tarefas do usuário; não fiz sem permissão | Simulado: a janela do wallpaper é destruída como num travamento do Explorer → recriada atrás dos ícones em 2,0–3,7 s (autoteste). O caminho real também usa `TaskbarCreated` + vigia (2 s), não exercitados. |
| **Suspensão / hibernação** | Suspenderia a máquina do usuário | Tratadores de `PBT_APMSUSPEND`/`PBT_APMRESUMEAUTOMATIC` implementados; a pausa profunda (mesmo caminho) foi testada; a verificação de “relógio parado → recarregar” após retomar não foi exercitada. |
| **Sessão bloqueada** | Bloquearia a tela do usuário | `WTS_SESSION_LOCK/UNLOCK` → pausa profunda; o caminho da pausa profunda foi testado. |
| **Tela desligada** (energia) | — | Notificação `GUID_CONSOLE_DISPLAY_STATE` registrada e observada (“display on” no log ao iniciar); “display off” não observado. |
| **Bateria / Economia de energia reais** | Desktop sem bateria | Política testada com estado de energia simulado: WORLD CHAMPIONSHIP manteve 3840×2160 internos e só limitou a 30 FPS; ULTRA entrou em economia. A leitura de `GetSystemPowerStatus` roda, mas sem bateria real. |
| **Conectar/desconectar monitor, mudar resolução/escala** | Exigiria mexer na configuração de vídeo do usuário | `WM_DISPLAYCHANGE` → reavaliação (1,2 s) e reconstrução/ajuste implementados. |
| **DPI ≠ 100 %** | — | **125 % verificado em 2026-12-09** (notebook 1920×1080: saída 1920×1080, página 1536×864 CSS @ dpr 1,25). 150/200 % não verificados. |
| **Monitor 4K físico** | Não disponível | 4K testado por supersampling (`--force4k`): saída e interna 3840×2160 / 3840×3072 a 60 FPS. |
| **Windows 10 e Windows 11 antes do 24H2** | Só há esta máquina | Os métodos de anexação legados (WorkerW irmão via `0x052C`; filho do `Progman`) estão implementados, mas só a variante 24H2+ foi exercitada. |
| **Login real com inicialização automática** | Exigiria encerrar a sessão | Testados: gravação/remoção do valor `Run` (restaurado ao estado anterior) e o modo `--autostart` iniciado manualmente (silencioso, sem janela, espera do shell, 2ª instância ignorada). |
| **Confirmação visual na tela** | Não capturo a tela do usuário | Verificado estruturalmente (árvore e z-order: dentro do WorkerW, abaixo do `SHELLDLL_DefView`) e pelo conteúdo renderizado pelo próprio WebView2 (PNGs). **Peça ao usuário para olhar a área de trabalho.** |
| **Reatividade ao áudio com som tocando** | — | Captura WASAPI implementada; não houve teste com áudio ligado (padrão desligado). |
| **Cliques na área vazia** (interatividade) | Exigiria clicar na área de trabalho do usuário | Hook passivo implementado; ligado/desligado conforme estado, visto no log. |

| **Instalador: WebView2 Runtime ausente** | O runtime está instalado nesta máquina (e não deve ser removido) | O instalador detecta o runtime (HKLM 32/64 e HKCU) e, se faltar, roda o bootstrapper oficial embutido (assinatura Microsoft verificada no build) — caminho não exercitado; o bootstrapper precisa de internet. |
| **Instalador: `/ALLUSERS` (Program Files, com UAC)** | Exigiria administrador | Só a instalação por usuário (padrão) foi validada. |
| **Instalador no Windows 10** | Só há Windows 11 disponível | `MinVersion=10.0.17763`; mesmo código. |
| **SmartScreen ao baixar o instalador da internet** | O teste usou o arquivo local | Sem assinatura digital, o Windows deve mostrar “Editor desconhecido” (*Mais informações › Executar assim mesmo*). |
| **Desempenho na tomada nesta máquina (Intel UHD)** | O notebook estava na bateria a 15 % | As 5 verificações de desempenho do autoteste falharam limitadas pela bateria (ver TEST_REPORT §10); repetir na tomada. |
| **Linux e macOS** | Fora do escopo por decisão do usuário (2026-12-09) | Nenhum pacote, host ou build para esses sistemas. |

## Limitações conhecidas

- **Camada não documentada.** `Progman`/`WorkerW` não é API pública; uma atualização do Windows pode
  mudá-la. O app tenta três variantes e recria a anexação pelo vigia, mas uma mudança futura pode exigir
  ajuste em `Desktop/DesktopHost.cs`.
- **Wallpaper Engine ao mesmo tempo.** Ambos usam o mesmo WorkerW; o SYNAPSE se coloca por cima. O
  app avisa (log e Configurações), mas não fecha nem pausa o WE.
- **Primeira execução ~8 s** até o wallpaper aparecer (criação do perfil WebView2 + aquecimento do
  cache de shaders das Configurações em paralelo). Execuções seguintes: 1–4 s. Após cada atualização do
  WebView2 Runtime, o aquecimento roda de novo uma vez (em paralelo, com o wallpaper oculto até o fim).
- **Primeira abertura das Configurações após atualização do driver de vídeo** pode recompilar shaders
  (o marcador de aquecimento é por versão do WebView2, não do driver) → travamento curto do wallpaper
  naquela abertura.
- **Pausa com janela maximizada** usa a geometria da janela; uma janela maximizada transparente
  também pausa o wallpaper.
- **Memória.** WebView2 = vários processos (navegador, GPU, um renderizador por monitor, utilitários):
  ~600 MB de working set para 2 monitores em ULTRA; em 4K WORLD CHAMPIONSHIP a memória privada do
  processo de GPU chega a ~2,4 GB (alocações espelhadas da GPU) e a VRAM dedicada a ~1,9 GB.
- **FPS acima da taxa do monitor** não é possível (o `requestAnimationFrame` segue o vsync); em um
  monitor de 60 Hz, 120/144 FPS equivalem a 60.
- **Tamanho do executável**: ~48 MB (runtime .NET + WinForms embutidos; WinForms não admite trimming).
- **Sem assinatura digital** (Authenticode) no `SynapseWallpaper.exe` e no `SYNAPSE_Setup.exe`: o SmartScreen
  pode avisar na primeira execução de um arquivo baixado. Não há certificado neste projeto; com um
  certificado, basta assinar os dois arquivos (`signtool`) antes de publicar.
- **Áudio**: só o dispositivo de saída padrão; troca de dispositivo é detectada e reconecta em ~2 s.
