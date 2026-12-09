# SYNAPSE para Windows (aplicativo independente)

`publish/SynapseWallpaper.exe` roda o wallpaper SYNAPSE — a mesma cena 3D procedural em tempo real
do projeto para Wallpaper Engine — **diretamente atrás dos ícones da área de trabalho**, sem Wallpaper
Engine, Steam, Lively, navegador externo, Node.js ou servidor. Não é vídeo, GIF nem imagem: é o
WebGL 2 renderizado pela GPU a cada quadro, com todos os presets, modos visuais, efeitos e eventos.

## Requisitos

| | |
| --- | --- |
| Sistema | Windows 10 ou 11, 64 bits |
| Runtime | Microsoft Edge **WebView2 Runtime** (já vem no Windows 11 e no Windows 10 atualizado). Se faltar, o app avisa e oferece a página oficial de download. |
| GPU | Com WebGL 2 (qualquer GPU dedicada ou integrada recente com driver atualizado) |
| .NET | **Não precisa instalar**: o executável é autocontido |
| Permissões | Usuário comum (não pede administrador) |

## Instalação

Execute **`SYNAPSE_Setup.exe`** (gerado em `installer/windows/`; publicado nas *Releases* do GitHub) e
siga o assistente:

| Etapa / opção | Padrão | O que faz |
| --- | --- | --- |
| Pasta | `%LOCALAPPDATA%\Programs\SYNAPSE` | Instalação **só para o seu usuário**: não pede administrador (UAC) |
| Iniciar automaticamente com o Windows | **ligada** | Grava `HKCU\…\Run` › `SYNAPSE Wallpaper`; muda depois em Configurações › Sistema ou no menu da bandeja |
| Criar atalho na área de trabalho | desligada | `SYNAPSE.lnk` na área de trabalho (o atalho do menu Iniciar é sempre criado) |
| Executar o SYNAPSE ao concluir | **ligada** | Abre o wallpaper assim que o assistente termina |

- O **WebView2 Runtime** já vem no Windows 11 e no Windows 10 atualizado; se faltar, o instalador roda o
  instalador oficial da Microsoft que vai embutido nele (o próprio runtime precisa de internet para baixar).
- O SYNAPSE aparece em **Configurações › Aplicativos › Aplicativos instalados** (com ícone, versão e
  desinstalador).
- **Atualizar**: rode o `SYNAPSE_Setup.exe` da versão nova por cima. O SYNAPSE aberto é fechado pelo
  próprio instalador, os arquivos são trocados e **as suas configurações ficam como estavam**. As opções
  do assistente já vêm marcadas conforme o estado atual (por exemplo, se você desligou a inicialização
  automática pelo app, ela continua desligada).
- Instância única: abrir o SYNAPSE de novo enquanto ele roda só abre as Configurações.
- Instalação silenciosa (TI/scripts): `SYNAPSE_Setup.exe /VERYSILENT /SUPPRESSMSGBOXES` (opções padrão)
  ou com `/TASKS="autostart,desktopicon"`; `/ALLUSERS` instala para todos os usuários em
  `C:\Program Files\SYNAPSE` (pede administrador). Numa atualização silenciosa sem `/TASKS` as opções
  atuais do usuário são mantidas.
- Uso portátil (sem instalador) continua possível: copie `publish/SynapseWallpaper.exe` para uma pasta
  permanente e dê dois cliques.

O wallpaper aparece atrás dos ícones e o ícone do SYNAPSE fica na bandeja (perto do relógio — pode estar
em “Mostrar ícones ocultos”). O Windows pode mostrar o aviso do SmartScreen (“Editor desconhecido”) ao
abrir o instalador baixado da internet, porque ele não tem assinatura digital: *Mais informações ›
Executar assim mesmo*.

Na **primeira** execução o app prepara o WebView2 e o cache de shaders da GPU (cerca de 8 s); nas
seguintes o wallpaper aparece em 1–4 s.

## Bandeja do sistema

Clique (ou duplo clique) no ícone abre as **Configurações**. Clique direito abre o menu:

| Item | O que faz |
| --- | --- |
| Ativar wallpaper | Liga/desliga. Desligado, a área de trabalho volta ao papel de parede do Windows e os recursos são liberados. |
| Pausar wallpaper | Congela a animação (o quadro atual continua visível; CPU/GPU ≈ 0). |
| Reiniciar wallpaper | Recria o wallpaper do zero (útil após trocar drivers ou monitores). |
| Configurações… | Abre a janela de configurações. |
| Selecionar monitor | Todos os monitores ou um específico. |
| Qualidade gráfica | ECO · BALANCED · ULTRA · WORLD CHAMPIONSHIP. |
| Limite de FPS | 15 · 30 · 60 · 120 · 144. |
| Economia de energia | Modo leve do wallpaper (até 30 FPS, resolução interna 75 %, efeitos mais leves). No WORLD CHAMPIONSHIP só limita a 30 FPS. |
| Iniciar automaticamente com o Windows | Liga/desliga a inicialização automática. |
| Sair | Fecha o app e devolve a área de trabalho ao normal. |

O app **não aparece na barra de tarefas nem no Alt+Tab** (só a janela de Configurações, enquanto
aberta). O wallpaper nunca recebe cliques: ícones, seleção, menu de contexto e atalhos do Windows
funcionam normalmente.

## Configurações

Janela com o visual do próprio wallpaper. Tudo é aplicado na hora e salvo automaticamente.

- **Visual** — preset gráfico, os 8 modos visuais (com miniaturas), modo e amplitude da câmera.
- **Fluxo de informação · Cor · Efeitos cinematográficos · Eventos especiais · Interação e áudio** —
  todas as propriedades do projeto para Wallpaper Engine (velocidade, pulsos, fibras, matriz binária,
  canais de cor, brilho, contraste, reflexos, bloom, atmosfera, profundidade de campo, partículas,
  Quantum Resonance / Neural Cascade / Data Reconstruction, micro-paralaxe, clique, áudio…). Botões
  para disparar cada evento especial. Duplo clique num controle deslizante volta ao valor padrão.
- **Desempenho** — limite de FPS, FPS em segundo plano, resolução de renderização (nativa ou 4K),
  economia de energia, política de bateria, pausas automáticas e uma tabela ao vivo (FPS, resolução de
  saída e interna, preset, fótons) por monitor.
- **Sistema** — ativar, monitor, inicialização com o Windows, reiniciar, restaurar padrões, pastas de
  logs e configurações, informações (versão, WebView2, GPU, camada da área de trabalho).
- **Sobre** — versão, licenças e atribuições.

### Resolução e 4K

- **Nativa do monitor** (padrão): renderiza na resolução física de cada monitor.
- **4K · 3840 px**: renderiza internamente com 3840 px no lado maior e reduz para a tela
  (supersampling). Em um monitor 4K é idêntico ao nativo; em monitores menores dá a nitidez do 4K a
  um custo de GPU bem maior.
- **WORLD CHAMPIONSHIP nunca reduz a resolução interna**: nem por desempenho, nem na bateria, nem com
  “Economia de energia” ligada (nesses casos só o FPS é limitado a 30). Em um monitor abaixo de 4K, combine-o com “4K · 3840 px” para renderizar em 4K.

## Pausas automáticas e energia

| Situação | Comportamento padrão |
| --- | --- |
| Jogo/app em **tela cheia** num monitor | Pausa profunda naquele monitor (página oculta e suspensa, GPU liberada); os outros continuam |
| Janela **maximizada** num monitor | Pausa (quadro congelado) naquele monitor |
| **Sessão bloqueada**, tela desligada, suspensão | Pausa profunda em todos |
| **Bateria** ou Economia de energia do Windows | “Economizar”: até 30 FPS + modo leve (exceto WORLD CHAMPIONSHIP, que só limita o FPS). Opções: “Nada muda” / “Pausar” |
| Outro app em foco | Opcional: limitar a 30 ou 15 FPS (“FPS em segundo plano”) |

Tudo isso é ajustável em **Configurações › Desempenho**.

## Inicialização automática com o Windows

O instalador já deixa ligada (opção padrão do assistente). **Ativar / desativar depois:** menu da
bandeja › *Iniciar automaticamente com o Windows*, ou Configurações › Sistema.

O app grava, só para o seu usuário, o valor `SYNAPSE Wallpaper` em
`HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run` com o comando
`"<caminho do exe>" --autostart`. No logon ele inicia **silenciosamente na bandeja**, sem abrir
janela, espera o Explorer ficar pronto e restaura as últimas configurações.

**Desativar:** desmarque a mesma opção — o valor é removido do registro. Também pode ser desativado
no Gerenciador de Tarefas › Aplicativos de inicialização; o SYNAPSE respeita essa escolha e mostra um
aviso em Configurações › Sistema. Nada exige administrador e nenhuma proteção do Windows é alterada.

Se você mover o `.exe` de pasta, abra-o uma vez pelo novo local: o caminho registrado é atualizado.

## Vários monitores

Cada monitor selecionado recebe um wallpaper independente na sua resolução e escala. Conectar,
desconectar ou mudar a resolução de um monitor é detectado e o wallpaper se ajusta sozinho.

## Recuperação automática

- **Explorer reiniciado/travado:** o wallpaper é recriado sozinho atrás dos ícones (em ~2–4 s).
- **Suspensão/hibernação:** pausa ao suspender e confere/recarrega a página ao voltar.
- **Falha do processo de GPU ou da página:** a página é recarregada; falhas repetidas recriam tudo.

## Wallpaper Engine aberto ao mesmo tempo

Os dois usam a mesma camada atrás dos ícones; o SYNAPSE fica por cima enquanto estiver ativo. Para
usar só o SYNAPSE, feche o Wallpaper Engine (ou desative a inicialização dele). O projeto para Wallpaper
Engine continua funcionando normalmente e não foi alterado.

## Linha de comando

| Opção | Efeito |
| --- | --- |
| *(nenhuma)* | Inicia; se já estiver rodando, abre as Configurações da instância existente |
| `--settings` | Inicia e abre as Configurações |
| `--autostart` | Modo de logon: silencioso, espera o Explorer; se já estiver rodando, não faz nada |
| `--exit` | Fecha a instância em execução |
| `--monitor all\|primary\|<n>\|\\.\DISPLAYn` | Monitor desta execução (não é salvo) |
| `--preset eco\|balanced\|ultra\|championship` | Define o preset (salvo) |
| `--force4k` | Resolução de renderização 4K (salva) |
| `--data <pasta>` | Usa outra pasta para configurações, logs e dados do WebView2 (modo portátil/testes) |
| `--selftest <pasta> [--seconds N] [--check-all]` | Autoteste no desktop real — ver `BUILD.md` |

Códigos de saída: 0 ok · 1 autoteste falhou · 2 outra instância já estava rodando (o comando foi
entregue a ela) · 3 não foi possível iniciar (ex.: WebView2 ausente) · 4 autoteste recusado (app já
aberto).

## Arquivos

| O quê | Onde |
| --- | --- |
| Configurações | `%APPDATA%\SYNAPSE\settings.json` (um arquivo inválido é preservado como `.bad` e os padrões são usados) |
| Logs (7 dias) | `%LOCALAPPDATA%\SYNAPSE\logs\` |
| Dados do WebView2 (cache de shaders etc.) | `%LOCALAPPDATA%\SYNAPSE\WebView2\` |
| Inicialização automática | `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` › `SYNAPSE Wallpaper` |

## Desinstalar

**Configurações do Windows › Aplicativos › Aplicativos instalados › SYNAPSE › Desinstalar** (ou
*Desinstalar SYNAPSE* no menu Iniciar). O desinstalador fecha o SYNAPSE se estiver aberto e remove o
programa, os atalhos, a inicialização automática, os logs e o cache do WebView2
(`%LOCALAPPDATA%\SYNAPSE`). No fim ele pergunta se também deve apagar as suas configurações
(`%APPDATA%\SYNAPSE`) — o padrão é **mantê-las**, para uma reinstalação futura.

Uso portátil: desative *Iniciar automaticamente com o Windows*, clique em *Sair* e apague o `.exe` e,
se quiser, as pastas `%APPDATA%\SYNAPSE` e `%LOCALAPPDATA%\SYNAPSE`.

## Problemas comuns

| Sintoma | O que fazer |
| --- | --- |
| Aviso “WebView2 Runtime necessário” | Instale o *Evergreen Runtime* pela página oficial que o app abre |
| Aviso “sem aceleração de GPU” | WebGL caiu para renderização por software: atualize o driver de vídeo |
| Wallpaper não aparece | Bandeja › *Reiniciar wallpaper*; veja o log (Configurações › Sistema › Abrir pasta de logs) |
| Wallpaper Engine cobre/é coberto | Feche um dos dois |
| Ícone não aparece na bandeja | Configurações do Windows › Personalização › Barra de tarefas › Outros ícones da bandeja |

Mais detalhes: [`docs/DECISIONS.md`](docs/DECISIONS.md) (arquitetura),
[`docs/LIMITATIONS.md`](docs/LIMITATIONS.md) (limitações) e
[`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) (testes executados).
