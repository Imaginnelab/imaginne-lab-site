# Cupons no checkout e fotos nas mensagens (15/12/2026)

## Cupons

Fluxo: o comprador digita o código no resumo do checkout → `previewCoupon` mostra o desconto → ao pagar, `createCheckout` reserva um uso no banco (`reserve_coupon`), cria um cupom Stripe de uso único (`il-<id da reserva>`, valor fixo em centavos) e abre a sessão com `discounts`. O webhook só cumpre o pedido depois que `confirm_coupon` confere que o desconto aplicado pela Stripe é exatamente o reservado para aquela sessão; aí a reserva vira uso e `coupons.used_count` sobe. Sessão expirada ou com falha devolve a reserva (`release_reservation`).

Ameaças consideradas (pesquisa: OWASP/business logic, relatos HackerOne de cupons resgatados várias vezes por condição de corrida, CVE do Bagisto para cupom de uso único, TrustedSec/NCC sobre força bruta e empilhamento, documentação da Stripe):

| Ameaça | Controle |
|---|---|
| Força bruta / enumeração de códigos | Só conta logada; 10 tentativas por 10 min e 8 códigos errados por hora por conta, 200 errados por hora no total; evento `coupon_throttled` em Admin → Segurança; resposta genérica "inválido ou expirado" para código inexistente, inativo, vencido ou esgotado |
| Condição de corrida em `max_uses` | Linha do cupom travada (`for update`) durante a reserva; contagem = usos + reservas vivas |
| Mesmo comprador usando duas vezes (abas/sessões paralelas) | Índice único parcial `(coupon_id, user_id)` para reservas vivas e usos; uma reserva com sessão aberta é fechada na Stripe antes de passar para a nova; sessão já paga mantém o cupom |
| Empilhar cupons | Esquema aceita um único `coupon`; Stripe recebe um único `discounts`; `allow_promotion_codes` nunca é enviado; o webhook recusa sessão com mais de um desconto, com código promocional ou cupom que não seja `il-…` |
| Manipulação de preço/desconto no navegador | Desconto calculado no banco sobre o subtotal do servidor; o valor mostrado ao comprador só serve para detectar mudança (`couponChanged`) |
| Pedido grátis/negativo | Desconto limitado a subtotal − CA$0,50 (mínimo da Stripe); frete nunca é descontado |
| Chamada direta das funções pela API pública | Todas exigem o token do servidor (`login_gate_ok`); as do comprador exigem `auth.uid()` e não são executáveis por `anon`; tabela `coupon_redemptions` sem escrita pela API e leitura só para admin |
| Cupom vencido/desativado | Janela e `is_active` conferidos no banco com `now()` do banco no momento da reserva |
| Divergência de valor pago | `confirm_coupon` compara valor e cupom Stripe; divergência vira `payment_mismatch` e o pedido não é cumprido |

Limites conhecidos: várias contas da mesma pessoa conseguem um uso cada (depende da confirmação de e-mail do cadastro); um pagamento que conclua exatamente quando a reserva expirou ainda conta o uso e gera `coupon_overused`; reembolso não devolve o uso. A chave Stripe do site precisa poder criar e apagar cupons (chave restrita: permissão **Coupons: write**); sem ela, o checkout com cupom responde "indisponível" e o sem cupom segue normal.

## Fotos nas mensagens de contato

Até 4 fotos por mensagem. O navegador redesenha cada foto (máx. 2000 px, WebP/JPEG, ≤ 1 MB), o que também remove metadados como GPS. O servidor confere os bytes (assinatura JPEG/PNG/WebP; nome e tipo declarados são ignorados), pede ao banco um ticket de envio com o token do servidor (5 por remetente/hora, 300/dia) e grava em `contact-attachments/<ticket>/<0-3>.<ext>`. O bucket é privado (2 MB, só imagens); a política de upload só aceita esse formato de nome para um ticket vivo e não usado, então não dá para sobrescrever nem enviar mais de 4. `submit_contact_message` confere que os arquivos existem sob o ticket do mesmo remetente e consome o ticket. O admin vê as fotos por links assinados de 1 hora; apagar a mensagem apaga as fotos.

Limites conhecidos: se o envio falhar depois do upload (ex.: limite de mensagens atingido), as fotos ficam órfãs no bucket (limitadas pelos tickets); não há antivírus — as imagens só são exibidas como `<img>` a partir do bucket privado.

## Verificação

- `npm run typecheck`, `npm run lint` (0 erros), `npm test` (347 testes) e `npm run build` passaram.
- Migrations `20261219_coupon_redemption` e `20261219_contact_attachments` aplicadas na produção do Supabase; os cenários de SQL (reserva, corrida/uso por conta, confirmação, divergência, limite de tentativas, tickets de upload, permissões de `anon`) rodaram dentro de uma sub-transação desfeita — nada ficou gravado.
- Não houve pagamento real nem teste ponta a ponta com a Stripe.
