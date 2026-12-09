# Instalação — SYNAPSE no Wallpaper Engine

## Requisitos

- Wallpaper Engine (Steam), Windows 10/11.
- GPU com WebGL 2 (qualquer GPU dedicada ou integrada recente). O preset padrão é ULTRA; em
  GPUs integradas use BALANCED ou ECO.
- Nenhuma conexão de rede: o wallpaper não faz nenhuma requisição externa (verificado pela
  suíte de testes).

## Conteúdo da pasta `dist/`

| Arquivo | Função |
| --- | --- |
| `index.html` | página do wallpaper (script clássico `defer`, compatível com `file://`) |
| `assets/synapse.js` | todo o código (Three.js incluso), um único bundle IIFE minificado |
| `project.json` | projeto WE tipo `web`, 33 propriedades de usuário + `schemecolor`, áudio habilitado |
| `preview.jpg` | miniatura 1280 × 720 (captura real) |
| `THIRD_PARTY_LICENSES.md` | licença MIT do Three.js |

Para gerar novamente: `npm install` e `npm run build`.

## Opção A — copiar para a pasta de projetos do Wallpaper Engine

1. Copie a pasta `dist` inteira para
   `…\Steam\steamapps\common\wallpaper_engine\projects\myprojects\` e renomeie-a, por exemplo,
   para `synapse`.
2. Abra o Wallpaper Engine; o projeto aparece em **Instalados** (lista de projetos próprios).
3. Selecione-o e ajuste as propriedades no painel à direita.

## Opção B — abrir pelo próprio Wallpaper Engine

1. Wallpaper Engine → **Abrir wallpaper** → **Abrir do arquivo**.
2. Selecione `dist/index.html` (ou `dist/project.json`).

> As duas opções seguem o formato documentado de wallpapers web e o mesmo layout de outro
> projeto web já instalado nesta máquina, mas a importação **não foi executada dentro do
> Wallpaper Engine** durante o desenvolvimento (ver [LIMITATIONS.md](LIMITATIONS.md)).

## Recomendações no Wallpaper Engine

- **Configurações → Desempenho → FPS**: 60 (o wallpaper respeita o limite enviado pelo WE via
  `applyGeneralProperties`; 120/144 também funcionam).
- **Reprodução**: deixe o WE pausar o wallpaper quando houver aplicativos em tela cheia — o
  SYNAPSE congela a simulação sem saltos de tempo ao retomar.
- **Áudio**: a reatividade fica desligada por padrão; ligue "Audio reactivity" nas propriedades.

## Propriedades do usuário

| Propriedade | Efeito |
| --- | --- |
| Graphics preset | ECO / BALANCED / ULTRA / WORLD CHAMPIONSHIP (4K nativo, sem resolução adaptativa) |
| Visual mode | 8 modos com transição suave de ~2 s |
| Camera mode / amplitude | 6 modos de câmera; amplitude 0–200 % (padrão reduzido) |
| Flow speed, Pulse intensity, Pulse frequency | dinâmica do fluxo de informação |
| Optical fibres | seguir o preset ou 96 / 144 / 192 / 240 |
| Fibre breathing | amplitude da respiração das fibras |
| Binary matrix density, Character update speed | matriz quântica |
| Cyan / Magenta / Gold intensity | ganho de cada canal |
| Brightness, Contrast | tom geral |
| Reflections, Bloom, Atmosphere, Depth of field | efeitos cinematográficos |
| Ambient particles | quantidade de partículas |
| Quantum Resonance, Neural Cascade, Data Reconstruction, Event frequency | eventos especiais |
| Micro-parallax, Interactivity | paralaxe do cursor; clique = pulso / onda local, duplo clique = ressonância |
| Audio reactivity / sensitivity | reatividade ao áudio do sistema (via WE) |
| Power saving | ≤ 30 FPS, resolução interna 75 %, efeitos mais leves |
| Seed | 0 = aleatório a cada carga; 1–9999 = composição reproduzível |
| Show performance stats | painel de FPS / tempo de quadro / contadores |

## Solução de problemas

| Sintoma | Ação |
| --- | --- |
| Mensagem "SYNAPSE requires WebGL 2.0" | atualize o driver de vídeo; verifique se o WE não está em modo de compatibilidade de software |
| Quedas de FPS | use BALANCED/ECO ou ative Power saving; ULTRA/BALANCED/ECO ajustam a resolução interna automaticamente sob carga |
| Tela preta após troca de driver / suspensão | o wallpaper se recupera da perda de contexto WebGL automaticamente (testado); se persistir, recarregue o wallpaper no WE |
| Visual "pulando" para outra composição | a semente está em 0 (aleatória); fixe um valor em Seed |
