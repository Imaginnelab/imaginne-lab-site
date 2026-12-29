# Opções de compra: foto do cliente, cores de vários tons e cores personalizadas

Implementado em 29/12/2026, na branch `fix/galeria-3d` (PR #50), junto com a galeria que abre no 3D.

## O que o admin faz

No formulário de produto:

- **Cores de vários tons.** Uma cor pode combinar até 4 tons (ex.: "Azul e branco"). Use **Adicionar tom** antes de **Adicionar**. A bolinha aparece dividida entre os tons, no admin e na loja. O primeiro tom fica em `cor.hex` e os demais em `cor.extra_hexes`. As cores de pt/en/fr são casadas pelo conjunto de tons ("chave de tons", ex.: `#0000FF+#FFFFFF`), como antes eram casadas só pelo HEX.
- **Fotos por cor.** Embaixo de cada foto aparecem as cores do produto (uma vez cada, com o nome no idioma aberto). Marcar uma cor liga a foto a ela. Salvo em `products.photo_colors` (caminho da foto → chaves de tons). O banco recusa ligações a fotos que não são do produto ou a tons fora do formato. A action recusa tons que não existem entre as cores.
- **Opções de compra.** Duas caixas: **Feito a partir da foto do cliente** (`customer_photo`) e **Aceita cores personalizadas** (`custom_colors`).

## O que o cliente vê

- **Página do produto:** ao escolher uma cor, a galeria mostra só as fotos ligadas a ela (ou todas, se nenhuma foto estiver ligada a essa cor). Sem cor escolhida, todas aparecem. O 3D continua primeiro.
- **Cores personalizadas:** se o produto aceitar, aparece a opção com bolinha de arco-íris e um campo de texto (até 120 caracteres). O texto vira uma linha própria no carrinho e vai para o pedido como "Cores personalizadas: …" (`custom_colors` nos metadados da Stripe). Não é possível mandar cor da lista e texto ao mesmo tempo.
- **Foto do cliente:** a página do produto e o carrinho avisam que a foto é enviada na finalização. Em **Finalizar compra**, cada peça desse tipo tem o bloco **Suas fotos**, com o mini tutorial (formato, tamanho, luz, foco, enquadramento, sem filtros) e de 1 a 4 fotos. O pagamento fica bloqueado até haver uma foto, e enquanto alguma está sendo enviada (botão com spinner).
- **Pedido:** o cliente e o admin veem as fotos enviadas no detalhe do pedido, por links assinados de 10 minutos.

## Segurança

- Bucket **privado** `order-photos` (8 MB; JPEG/PNG/WebP). O navegador primeiro redesenha a foto em JPEG (até 4096 px, no máximo 4 MB, sem EXIF/GPS). O servidor confere os bytes reais (`sniffImage`), pega um ticket de uso único e grava em `<id do usuário>/<ticket>.<ext>`. O ticket fica só no servidor.
- Os tickets usam o mesmo token de servidor do contato (`CONTACT_SUBMIT_TOKEN`), valem 15 minutos e servem um único arquivo. O limite é de 40 por hora por pessoa e 3000 por dia no total.
- Storage: só o dono lê a própria pasta e o admin lê tudo. Ninguém sobrescreve, e só o admin apaga.
- No pagamento, o servidor confere que cada foto está na pasta do comprador e ainda existe (`order_photos_owned`, que conta só os arquivos do próprio usuário). Caso contrário, recusa com `photosMissing`. Os metadados da Stripe recebem caminhos, nunca URLs.
- Todos os preços e opções continuam vindo do banco. O navegador manda só IDs, quantidades, o texto das cores e os caminhos das fotos.

## Banco: `supabase/migrations/20261229_product_options.sql`

A migração **não foi aplicada** ao Supabase real. Ela precisa ser aplicada antes de promover para produção.

Antes dela, o site funciona sem as opções. As leituras repetem sem as colunas novas. No salvamento do admin, um produto que não usa as opções é salvo no formato antigo. Um produto que usa alguma opção é recusado com a mensagem de banco desatualizado, para não perder a opção calado.

A migração foi verificada em PGlite isolado (`node tests-store/check-product-options-migration.mjs <prefixo do pglite>`). A verificação cobre:

- idempotência e valores padrão;
- salvamento com as opções;
- chamada antiga preservando as opções;
- limpeza das ligações ao remover fotos;
- recusas;
- bloqueio de anônimo e de não-admin;
- fluxo do ticket (token, pasta, ticket gasto, expiração, limite);
- contagem de fotos próprias;
- leitura e exclusão pelo admin;
- atributos das funções.

## Verificação

- Unitários: `npx vitest run` (executar a partir de `C:\Desenvolvimento\Imaginnelab`, com C maiúsculo).
- E2E isolado: `tests-store/product-options.spec.ts` cobre:
  - filtro de fotos por cor e bolinha dividida;
  - cores personalizadas;
  - envio da foto, metadados da Stripe e fotos no pedido;
  - recusa de foto alheia ou inexistente.
- `tests-store/product-admin.spec.ts` cobre tons, ligação de fotos e opções no admin.

## Limites conhecidos

- Fotos enviadas e não usadas (compra abandonada) não são apagadas automaticamente. Não há rotina de limpeza.
- A loja aceita HEIC só quando o navegador consegue abrir o arquivo (Safari/iPhone). Em outros navegadores, o cliente precisa enviar JPG ou PNG.
- O e-mail e o recibo em PDF mostram as cores personalizadas no nome da linha, mas não incluem as fotos.
