# Como compilar o SYNAPSE para Windows

O executável é gerado em dois estágios: (1) o build web do wallpaper (o mesmo `dist/` do projeto
para Wallpaper Engine) e (2) o app .NET que o embute e o executa no WebView2.

## Pré-requisitos (só para compilar)

| Ferramenta | Versão usada | Para quê |
| --- | --- | --- |
| .NET SDK | 10.0.4xx (`winget install Microsoft.DotNet.SDK.10`) **ou** Docker Desktop | compilar e publicar o app (sem SDK, `build.ps1` usa o contêiner oficial `mcr.microsoft.com/dotnet/sdk:10.0` — resultado equivalente) |
| Node.js + npm | Node 24 (≥ 20) | build web (`npm run build` na raiz) |
| Inno Setup | 6.4 ou mais novo (usado: 6.7.4, `winget install JRSoftware.InnoSetup`) | gerar o instalador `SYNAPSE_Setup.exe` |
| Windows 10/11 x64 | — | WinForms/WebView2 |

A versão do app e do instalador vem de um único arquivo: **`exe/VERSION`** (lido pelo `.csproj` e pelo
script do Inno Setup).

Quem só **usa** o `.exe` não precisa de nada disso (ver `README.md`).

## Build completo

Na raiz do repositório:

```powershell
powershell -ExecutionPolicy Bypass -File exe\scripts\build.ps1
```

O script:

1. roda `npm ci` (se faltar `node_modules`) e `npm run build` → `dist/` (tsc → Vite → empacotamento e
   validação do projeto Wallpaper Engine; o build é determinístico);
2. roda `dotnet publish -c Release` (x64, autocontido, arquivo único, comprimido, símbolos embutidos)
   numa pasta temporária e só então substitui `exe/publish/` (um build com erro não apaga o `.exe`
   anterior); sem .NET SDK local (ou com `-Docker`) o publish roda no contêiner oficial do SDK;
3. lista o resultado com SHA-256.

Resultado: **`exe/publish/SynapseWallpaper.exe`** (~48 MB, arquivo único; inclui o runtime .NET 10, o
WinForms, o `WebView2Loader.dll` nativo e todo o conteúdo web).

`-SkipWeb` reaproveita o `dist/` existente (só recompila o app).

## Instalador (`SYNAPSE_Setup.exe`)

```powershell
powershell -ExecutionPolicy Bypass -File exe\packaging\windows\build-installer.ps1            # app + instalador
powershell -ExecutionPolicy Bypass -File exe\packaging\windows\build-installer.ps1 -SkipApp   # reaproveita exe\publish
```

O script confere que a versão do `.exe` é a de `exe/VERSION`, gera a arte do assistente se faltar
(`make-wizard-art.ps1`), baixa e valida (assinatura Microsoft) o instalador do WebView2 Runtime para
`exe/packaging/.cache/`, encontra o `ISCC.exe` (`-Iscc`, `%ISCC%`, Program Files ou
`%LOCALAPPDATA%\Programs\Inno Setup 6`) e compila `exe/packaging/windows/synapse.iss`.

Resultado: **`exe/installer/windows/SYNAPSE_Setup.exe`** (~47 MB) + `SYNAPSE_Setup.exe.sha256`.

Conteúdo do instalador: só `SynapseWallpaper.exe` (que já embute o `dist/`, as Configurações e o runtime
.NET), `THIRD_PARTY_LICENSES.md` e o bootstrapper do WebView2 (extraído só se o runtime faltar). Nada de
código-fonte, testes, capturas, referências, documentação interna, configurações do Claude Code ou
ferramentas de build.

### Publicar no GitHub Releases

```powershell
gh release create v1.1.0 exe\installer\windows\SYNAPSE_Setup.exe exe\installer\windows\SYNAPSE_Setup.exe.sha256 --title "SYNAPSE 1.1.0" --notes-file <notas.md>
```

`exe/installer/` fica fora do Git (`.gitignore`): o instalador é publicado como anexo da *release*.

## Passo a passo manual

```powershell
npm run build
dotnet publish exe\src\SynapseWallpaper\SynapseWallpaper.csproj -c Release -o exe\publish
```

O `.csproj` falha com mensagem clara se `dist/assets/synapse.js` não existir.

## O que vai dentro do executável

Recursos embutidos (servidos em `https://synapse.example/…` pelo próprio app — nenhuma requisição
sai da máquina):

| Recurso | Origem |
| --- | --- |
| `web/wallpaper/index.html`, `web/wallpaper/assets/synapse.js` | `dist/` (build web, inalterado) |
| `web/settings/properties.json` | `src/wallpaper-engine/properties.json` (gera os controles das Configurações) |
| `web/settings/THIRD_PARTY_LICENSES.md` | `dist/` |
| `web/host-bridge.js` | `exe/src/SynapseWallpaper/Web/` (emula a API do Wallpaper Engine) |
| `web/settings/*` | `exe/src/SynapseWallpaper/Web/settings/` + imagens de `exe/assets/ui/` e ícone |
| `app/synapse.ico` | `exe/assets/synapse.ico` |

Dependência NuGet única: `Microsoft.Web.WebView2` 1.0.4370.26 (a referência WPF do pacote é removida
no `.csproj`; o app é WinForms).

## Autoteste (validação no desktop real)

```powershell
exe\publish\SynapseWallpaper.exe --selftest exe\test-results\minha-execucao --seconds 20 --check-all
```

Roda o app de verdade atrás dos ícones, com configurações isoladas em `<pasta>\data`, e grava
`selftest-report.json`, um PNG por monitor (o que o WebView2 renderiza) e capturas de cada seção das
Configurações. Código de saída 0 = todas as verificações passaram.

| Opção | Acrescenta |
| --- | --- |
| `--seconds N` | duração da fase de execução (com amostras de FPS e memória: um N grande vira teste de estabilidade) |
| `--force4k --preset championship` | testa 4K / WORLD CHAMPIONSHIP |
| `--check-autostart` | grava e remove o valor `Run` do HKCU (o estado anterior é restaurado) |
| `--check-fullscreen` | abre por alguns segundos uma janela sem borda cobrindo um monitor (simula jogo em tela cheia) |
| `--check-settings` | abre a janela de Configurações, captura todas as seções e altera o FPS pela interface |
| `--check-all` | as três acima |

Verificações sempre feitas: janela dentro do WorkerW abaixo do `SHELLDLL_DefView` (ícones), WebGL 2
na GPU física, resolução de saída/interna, animação ativa, limite de FPS, sem erros de console,
pausa/retomada, pausa profunda, partida pausada (primeiro quadro desenhado), recuperação após a janela
ser destruída (como num travamento do Explorer), política de bateria, offline (0 requisições
bloqueadas), persistência das configurações, recursos (CPU/memória) rodando/pausado/pausa profunda.

O autoteste é recusado (código 4) se o SYNAPSE já estiver aberto: feche-o antes (`--exit`).

## Estrutura

```
exe/
  README.md  BUILD.md  CLAUDE.md  VERSION
  publish/SynapseWallpaper.exe          ← executável final
  installer/windows/SYNAPSE_Setup.exe   ← instalador (gerado; fora do Git)
  scripts/build.ps1                     ← build completo
  packaging/windows/                    ← synapse.iss (Inno Setup), build-installer.ps1, arte do assistente
  packaging/.cache/                     ← downloads e área temporária do build (fora do Git)
  scripts/make-icon.mjs                 ← regenera assets/synapse.ico e PNGs (Chrome local)
  assets/                               ← ícone + miniaturas das Configurações
  docs/DECISIONS.md  LIMITATIONS.md  TEST_REPORT.md
  test-results/                         ← relatórios e capturas dos autotestes
  src/SynapseWallpaper/
    Program.cs                 instância única, IPC, verificação do WebView2
    SynapseApplication.cs      orquestração: superfícies, estados, pausas, recuperação, protocolo das Configurações
    SelfTest.cs                autoteste
    Core/        caminhos, log, linha de comando, monitores, configurações, conteúdo embutido
    Desktop/     localização da camada atrás dos ícones (Progman/WorkerW) e anexação
    Wallpaper/   uma superfície WebView2 por monitor
    System/      janela de controle (Explorer, energia, sessão, telas), atividade (tela cheia/maximizado), autostart
    Media/       áudio (WASAPI loopback + FFT) e entrada (cursor, cliques na área vazia)
    UI/          bandeja e janela de Configurações
    Native/      P/Invoke Win32
    Web/         host-bridge.js e a interface das Configurações (HTML/CSS/JS)
```

## Ícone

```powershell
node exe\scripts\make-icon.mjs
```

Renderiza o SVG com o Chrome instalado localmente (o mesmo usado pelos testes do projeto web) e
gera `exe/assets/synapse.ico` (16–256 px) e os PNGs.
