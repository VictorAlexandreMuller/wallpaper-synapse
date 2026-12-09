# Avaliação interna — SYNAPSE

Matriz da seção 31 do prompt. As notas são uma **autoavaliação** baseada em capturas reais,
medições e testes executados — não em intenção. Onde algo não foi verificado, a nota cai.

| Critério | Peso | Nota (0–10) | Pontos | Evidência | O que falta para 10 |
| --- | ---: | ---: | ---: | --- | --- |
| Direção artística | 15 | 8.7 | 13.05 | paleta extraída das referências; composição coerente nas 8 perspectivas e 8 modos (`contact-*.jpg`); glow controlado | monólito ainda simples (caixa de vidro); a vista oblíqua tem uma neblina azul sobre a matriz que dilui o contraste |
| Fidelidade às referências | 15 | 8.3 | 12.45 | FRONTAL reproduz estrutura, paleta e densidade da ref. 1; PERSPECTIVE traz monólito, mesa reflexiva, reflexos das fibras e DoF da ref. 2 | ref. 2 tem glifos maiores, mesa mais clara com softboxes nítidos e borda da mesa |
| Qualidade dos VFX | 15 | 8.7 | 13.05 | reflexo planar real + Fresnel, DoF por elemento, bloom de mips, streaks, glifos SDF nítidos em 4K (recortes 4K), ressonância sem estouro (0.05 % brancos) | cáusticas/brilho na mesa sob a matriz poderiam ser mais ricos; softbox analítico |
| Qualidade das animações | 15 | 8.0 | 12.00 | grafo causal completo, fibras que respiram, registradores, ondas, 3 eventos raros; filmstrip e vídeo 4K | movimento avaliado por quadros e vídeo verificado, não assistido em tempo real durante o desenvolvimento |
| Originalidade | 10 | 8.5 | 8.50 | arquitetura computacional causal (pacotes escrevem a matriz), reconstrução 3D, ressonância convergente | — |
| Profundidade tridimensional | 10 | 8.5 | 8.50 | cena 3D real, 3 camadas de matriz, alturas dos canais, reflexos, DoF, câmera em órbita | camadas superiores da matriz pouco legíveis nas vistas oblíquas |
| Performance e estabilidade | 10 | 9.2 | 9.20 | WC 4K 7.7 ms (p99 8.9 ms) na RTX 2070 SUPER; 12/12 testes; 72 min simulados; perda de contexto; sem vazamentos | sessão real de horas e outras GPUs não medidas |
| Nitidez 4K | 5 | 9.6 | 4.80 | glifos SDF vetoriais, linhas com AA analítico, resolução interna nativa no WC (testado) | — |
| Integração com Wallpaper Engine | 5 | 7.0 | 3.50 | `project.json` gerado, 33 propriedades, FPS, pausa, áudio — exercitados pela mesma API no Chrome | instalado em `myprojects/synapse` (verificado por hash), mas não aberto/observado dentro do WE |
| **Total** | **100** | | **85.05** | | |

**Resultado: 85 / 100 — abaixo da meta interna de 95.** Não arredondamos para cima.

## Caminho para 95

1. Abrir e observar dentro do Wallpaper Engine (já instalado) e corrigir o que aparecer → +1.5.
2. Assistir a uma sessão longa em tempo real e ajustar ritmo/densidade dos eventos → +1.5.
3. Monólito mais rico (bisel, reflexos internos, fendas com dispersão) e mesa da vista oblíqua
   mais próxima da ref. 2 (softboxes nítidos, tom azul-acinzentado) → +3.
4. Legibilidade das camadas superiores da matriz e redução da neblina azul nas vistas oblíquas
   → +2.
5. Medir em GPU integrada e ajustar ECO/BALANCED → +1.
