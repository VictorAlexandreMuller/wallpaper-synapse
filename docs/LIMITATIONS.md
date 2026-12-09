# Registro de limitações e itens não verificados

Tudo o que está abaixo foi **deliberadamente não declarado como testado/aprovado**.

## Não verificado

| Item | Situação | Motivo / como verificar |
| --- | --- | --- |
| Execução **dentro do Wallpaper Engine** | instalado, não observado | em 2026-12-08, com permissão do usuário, `dist/` foi copiado para `wallpaper_engine/projects/myprojects/synapse` (5 arquivos, SHA-256 idênticos ao `dist/`; o WE estava em execução). O wallpaper não foi aberto nem observado dentro do WE: o acesso de controle da interface do WE foi recusado. O formato do `project.json`, o script clássico `defer`, `wallpaperPropertyListener`, `applyGeneralProperties.fps`, `setPaused` e o listener de áudio seguem a documentação de wallpapers web e o layout de outro projeto web já instalado na máquina, e foram exercitados chamando a mesma API no Chrome. Verificar: no WE, abrir o projeto "SYNAPSE" na lista de instalados, aplicá-lo e conferir o painel de propriedades ([INSTALL.md](INSTALL.md)). |
| Áudio real do Wallpaper Engine | simulado | o teste injeta 128 amostras sintéticas por `wallpaperRegisterAudioListener` falso. O formato (64 L + 64 R, 0–1) segue a documentação; o comportamento com música real não foi observado. |
| Chromium/CEF exato do WE | parcialmente | o projeto é testado no Chrome local (ANGLE/D3D11). Não usa recursos recentes além de WebGL 2, ES2022 e `MediaRecorder` (este só nos scripts de vídeo). |
| Outras GPUs (AMD, Intel integrada, notebooks) | não medido | todas as medições são de uma RTX 2070 SUPER. Os presets ECO/BALANCED e a escala adaptativa existem para GPUs mais fracas, mas não foram medidos nelas. |
| Monitores 120/144 Hz reais | não medido | o custo por quadro (média 7.7 ms, p95 8.7 ms em 4K WC) fica no limite de 120 Hz (8.3 ms) em 4K e com folga em 1440p; o limitador foi testado a 30 FPS. |
| Vários monitores com wallpapers diferentes | não testado | cada instância do WE é independente; o custo escala com o número de instâncias. |
| Sessões reais de horas | simuladas | o teste de longa duração avança 72 min de simulação (atravessando o período de 4096 s do relógio) em passos grandes; não houve uma sessão real de várias horas com o loop de quadros. |
| Contagem de glifos **visíveis** | estimada | ≈ 3 600 é uma estimativa analítica a partir da lei de densidade por camada; o número de instâncias (até 10 529) é medido. |
| Qualidade do movimento | por amostragem | avaliada por quadros consecutivos (filmstrip) e pelo vídeo 4K gravado; o vídeo não pôde ser assistido diretamente durante o desenvolvimento, só verificado (duração, resolução, quadros decodificados, quadro central). |
| Regras da competição | não disponíveis | o prompt pede para consultá-las "caso estejam disponíveis"; nenhuma regra foi fornecida. |

## Limitações conhecidas

| Limitação | Detalhe |
| --- | --- |
| MSAA não é bit a bit determinístico neste driver | com MSAA (ULTRA/WC), dois renders do mesmo quadro diferem em ~0.02 % dos bytes (resolução de multisample no ANGLE/D3D11). O estado da simulação e as imagens sem MSAA são idênticos bit a bit. Sem impacto visual. |
| Vídeo 4K | gravado com o `MediaRecorder` do Chrome (H.264, ≈ 6.8 Mbit/s real — o codificador não atingiu os 60 Mbit/s pedidos), 30 FPS. Cerca de 3 % dos quadros não aparecem na decodificação de verificação (1 160 de 1 200). Para um master de qualidade máxima seria necessário um codificador dedicado (ffmpeg não está disponível nesta máquina). |
| Softboxes | são analíticos (no infinito), não refletem a geometria real de uma sala. |
| Profundidade de campo | integrada por elemento (sem DoF de pós): elementos opacos (monólito) não recebem desfoque. |
| Recuperação de contexto WebGL | funciona e é testada; se o mundo for reconstruído depois de uma perda (troca de preset), o Three.js registra avisos ao descartar objetos do contexto antigo (inofensivos). |
| Tela de fallback | sem WebGL 2 aparece apenas uma mensagem discreta. |
| Economia de energia ligada com o wallpaper rodando | `applySettings()` só refaz o dimensionamento quando o preset muda: ao ligar `powerSaving` em tempo real, o limite de 30 FPS vale na hora, mas a redução de resolução interna (75 %), reflexos (80 %) e streaks só entram no próximo redimensionamento da janela. Encontrado pelo autoteste do aplicativo Windows (2026-12-08), que contorna no próprio host; o build web não foi alterado. Correção sugerida: marcar `pendingResize` quando `powerSaving` mudar. |
| `powerSaving` no World Championship | a escala de 75 % do `powerSaving` vale para qualquer preset, inclusive o World Championship: com a propriedade “Power saving” ligada pelo usuário no WE, a resolução interna do WC cai para 75 %. É uma escolha explícita do usuário, mas contraria a regra “WC nunca reduz a resolução interna”. O aplicativo Windows trata isso no host (no WC, só limita a 30 FPS); o build web não foi alterado. |
