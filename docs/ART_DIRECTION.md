# Direção de arte — SYNAPSE

## Referências (preservadas em `references/`, fora do build)

| | Referência 1 (`ed9291ec-….webp`, 7680 × 4320) | Referência 2 (`adobestock_879243148.avif`, 1584 × 792) |
| --- | --- | --- |
| Vista | diagrama visto de cima, plano, simétrico | a mesma arquitetura deitada sobre uma mesa de vidro escuro, vista oblíqua baixa |
| Fundo | azul-marinho rico, mais claro atrás da matriz (≈ sRGB 12,38,110 no centro → 5,15,60 nas bordas) | mesa preto-azulada brilhante, softboxes refletidos ao fundo, cintilações |
| Fluxos | três linhas de texto binário ciano / magenta / dourado | saem de um monólito de vidro preto à esquerda |
| Fibras | leque fino e nítido, cores separadas, cruzando-se até a coluna de nós | arcos que descem do monólito até a mesa, refletidos no vidro |
| Nexo | 4–5 colunas de pontos coloridos (dourado, magenta, ciano, azul, branco) | pontos laranja/magenta brilhantes |
| Matriz | campo denso de "0" e "1" azul-celeste, poucos acentos | glifos grandes azul-branco, bokeh forte à frente e ao fundo |

## Interpretação 3D

A cena é **uma única arquitetura 3D** que reproduz a referência 1 vista de cima (modo FRONTAL)
e a referência 2 vista de forma oblíqua (modo PERSPECTIVE); os demais planos (BALANCED,
ELEVATED, LATERAL, PANORAMIC, INTERMEDIATE, LOW) ficam entre as duas. O modo CINEMATIC viaja
lentamente entre eles. O monólito, as alturas dos canais e a mesa reflexiva vêm da referência 2;
a geometria, a paleta e a densidade do diagrama vêm da referência 1.

## Paleta (extraída das referências com `scripts/extract-palette.mjs`)

| Papel | sRGB |
| --- | --- |
| Azul da matriz | `#1668e8` (misturado com ciano 45 % → azul-celeste dominante) |
| Ciano | `#19c8ff` |
| Magenta | `#ff3ba8` |
| Dourado | `#ffb648` |
| Branco quente-frio | `#e5f6ff` |
| Acento ciano | `#22f2ff` |
| Base do vidro | `#041650` · brilho `#1846c8` · céu `#020c30` |

Distribuição de cores dos glifos (calibrada contra a referência 1): 52 % azul-celeste, 22 % azul,
14 % azul-ciano, 3 % acento, 3 % dourado, 3 % magenta, 3 % branco. Pacotes recém-chegados entram
na cor do canal e se acomodam no campo azul em ~5 s.

## Iterações de refinamento (capturas reais comparadas às referências)

| # | Problema observado | Correção |
| --- | --- | --- |
| 1 | mancha branca enorme sobre o nexo (luz difusa ~30× forte demais + bloom) | coeficientes de emissão no vidro reduzidos, bloom 0.11 |
| 2 | matriz escura e colorida demais vs. ref. 1 (campo azul) | distribuição de cores refeita, brilho base 0.5–1.0, decaimento da cor dos pacotes |
| 3 | fundo quase preto vs. azul-marinho da ref. 1 | base/brilho do vidro recalibrados, halo largo da matriz restaurado |
| 4 | brilho rosado onde as fibras convergem (captura de emissão inflada pela largura mínima das fibras) | contribuição das fibras na captura reduzida ao valor físico |
| 5 | vista oblíqua distante, reflexos "líquidos" | plano PERSPECTIVE mais próximo (limites de close-up), micro-normais mais suaves, reflexo mais forte |
| 6 | softbox como bloco cinza flutuante | softboxes em espaço de direção (no infinito), faixa fina perto do horizonte, normal suavizada |
| 7 | pico da Quantum Resonance estourando em branco | brilho central, flash dos nós e ganho das fibras reduzidos → 0.05 % de pixels perto do branco |
| 8 | fótons pequenos demais para ler como pulsos | cabeça 1.6×, rastro 1.6×, ganho 1.3× (verificado em filmstrip de quadros consecutivos) |
| 9 | planos PERSPECTIVE/LATERAL altos demais no quadro | alvos recentrados (teste de enquadramento: pior canto a 0.89 da borda) |

## Diferenças conscientes em relação às referências

- A referência 2 mostra glifos muito maiores e menos numerosos; mantivemos a densidade da
  referência 1 (≈ 3 600 glifos visíveis, estimativa analítica) para que as duas vistas sejam a mesma arquitetura.
- O "1" tem bandeira (legível em qualquer escala); na referência 1 ele é quase uma barra.
- A mesa da referência 2 tem borda visível; aqui o vidro se estende até o horizonte para que a
  câmera possa se mover livremente sem revelar um limite de cenário.

Capturas: `screenshots/contact-perspectives.jpg`, `contact-modes.jpg`, `contact-events.jpg`,
`synapse-4k-*.png`, `filmstrip-flow.jpg`, `synapse-4k-showcase.mp4`.
