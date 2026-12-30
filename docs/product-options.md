# Opções de compra: foto do cliente, cores de vários tons e cores personalizadas

Implementado em 29/12/2026, na branch `fix/galeria-3d` (PR #50), junto com a galeria que abre no 3D. Em 30/12/2026 (`feat/filamentos-3d-50mb`), as cores personalizadas passaram a ser escolhidas entre os **filamentos** cadastrados, e o modelo 3D passou a aceitar até 50 MB. Em 31/12/2026 (`feat/filamento-material`), cada filamento ganhou um **material** (PETG, MATTE ou PLA), com filtro por material na loja e no admin.

## O que o admin faz

No formulário de produto:

- **Cores de vários tons.** Uma cor pode combinar até 4 tons (ex.: "Azul e branco"). Use **Adicionar tom** antes de **Adicionar**. A bolinha aparece dividida entre os tons, no admin e na loja. O primeiro tom fica em `cor.hex` e os demais em `cor.extra_hexes`. As cores de pt/en/fr são casadas pelo conjunto de tons ("chave de tons", ex.: `#0000FF+#FFFFFF`), como antes eram casadas só pelo HEX.
- **Fotos por cor.** Embaixo de cada foto aparecem as cores do produto (uma vez cada, com o nome no idioma aberto). Marcar uma cor liga a foto a ela. Salvo em `products.photo_colors` (caminho da foto → chaves de tons). O banco recusa ligações a fotos que não são do produto ou a tons fora do formato. A action recusa tons que não existem entre as cores.
- **Opções de compra.** Duas caixas: **Feito a partir da foto do cliente** (`customer_photo`) e **Aceita cores personalizadas** (`custom_colors`).
- **Filamentos (aba própria).** Cada filamento tem nome em pt/en/fr (francês vazio mostra o inglês), uma cor (HEX), um **material** (PETG: rígido, de ótima qualidade; MATTE: cores foscas; PLA: cores comuns, menos resistente, mais opções de cor), ordem e se está visível para compradores. O mesmo nome pode existir em materiais diferentes (dois verdes, um PETG e um PLA), mas não duas vezes no mesmo material. A lista do admin vem agrupada por material e tem filtro **Todos / PETG / MATTE / PLA**. Valem para todos os produtos com cores personalizadas. Sem nenhum filamento ativo, a opção de cores personalizadas não aparece na loja. No máximo 200.
- **Modelo 3D até 50 MB.** Modelos de até 15 MB abrem sozinhos na página do produto. Os maiores mostram **Ver em 3D · NN MB** e só baixam quando o cliente toca.

## O que o cliente vê

- **Página do produto:** ao escolher uma cor, a galeria mostra só as fotos ligadas a ela (ou todas, se nenhuma foto estiver ligada a essa cor). Sem cor escolhida, todas aparecem. O 3D continua primeiro.
- **Cores personalizadas:** se o produto aceitar e houver filamentos ativos, aparece a opção com bolinha de arco-íris. Ela abre os filamentos como botões (bolinha + nome), agrupados por material (PETG, MATTE, PLA, cada grupo com a sua descrição), e um filtro **Todos / PETG / MATTE / PLA** (só com os materiais que têm filamento ativo; o que já foi escolhido em outro material continua escolhido). O cliente escolhe de 1 a 4, na ordem que quiser. Não há campo para digitar cor. **Adicionar observação** abre, como o cupom, um campo opcional de até 200 caracteres. A escolha vira uma linha própria no carrinho e vai para o pedido como "Cores personalizadas: Verde (PETG), Vermelho (PLA) (Observação: …)". Na Stripe, os metadados guardam `custom_filaments` (IDs), `custom_colors` (nome, material e HEX no momento da compra) e `custom_note`. Não é possível mandar cor da lista e filamentos ao mesmo tempo. Um filamento ocultado ou excluído depois de ir para o carrinho faz a linha pedir outra escolha.
- **Foto do cliente:** a página do produto e o carrinho avisam que a foto é enviada na finalização. Em **Finalizar compra**, cada peça desse tipo tem o bloco **Suas fotos**, com o mini tutorial (formato, tamanho, luz, foco, enquadramento, sem filtros) e de 1 a 4 fotos. O pagamento fica bloqueado até haver uma foto, e enquanto alguma está sendo enviada (botão com spinner).
- **Pedido:** o cliente e o admin veem as fotos enviadas no detalhe do pedido, por links assinados de 10 minutos.

## Segurança

- Bucket **privado** `order-photos` (8 MB; JPEG/PNG/WebP). O navegador primeiro redesenha a foto em JPEG (até 4096 px, no máximo 4 MB, sem EXIF/GPS). O servidor confere os bytes reais (`sniffImage`), pega um ticket de uso único e grava em `<id do usuário>/<ticket>.<ext>`. O ticket fica só no servidor.
- Os tickets usam o mesmo token de servidor do contato (`CONTACT_SUBMIT_TOKEN`), valem 15 minutos e servem um único arquivo. O limite é de 40 por hora por pessoa e 3000 por dia no total.
- Storage: só o dono lê a própria pasta e o admin lê tudo. Ninguém sobrescreve, e só o admin apaga.
- No pagamento, o servidor confere que cada foto está na pasta do comprador e ainda existe (`order_photos_owned`, que conta só os arquivos do próprio usuário). Caso contrário, recusa com `photosMissing`. Os metadados da Stripe recebem caminhos, nunca URLs.
- Todos os preços e opções continuam vindo do banco. O navegador manda só IDs (produto, cor ou filamentos), quantidades, a observação e os caminhos das fotos. O servidor confere cada filamento entre os ativos e monta os nomes a partir do banco.
- Filamentos: RLS deixa qualquer um ler só os ativos (e só as colunas públicas); só o admin cria, edita, oculta e exclui. Cada mudança vai para o registro de auditoria (`filament_*`).

## Banco: `supabase/migrations/20261229_product_options.sql`

Aplicada ao Supabase real em 29/12/2026.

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

## Banco: `supabase/migrations/20261230_filaments_models_50mb.sql`

Cria `public.filaments` (RLS, grants por coluna, nome em pt único sem diferenciar maiúsculas, HEX `#RRGGBB`, no máximo 200) e sobe o limite do modelo 3D para 50 MB (bucket `product-models` e `products_model_bytes_check`). O limite do projeto no Storage já é 50 MB por arquivo. Antes dela, a loja simplesmente não oferece cores personalizadas, e a aba Filamentos avisa que o banco não está pronto.

Verificada em PGlite isolado (`node tests-store/check-filaments-migration.mjs <prefixo do pglite>`): idempotência, 50 MB aceito e 50 MB + 1 recusado, escrita só de admin, recusas de nome/HEX/ordem/duplicado, leitura pública só dos ativos e sem colunas internas, datas protegidas e limite de 200.

## Banco: `supabase/migrations/20261231_filament_material.sql`

Acrescenta `filaments.material` (`PETG`, `MATTE` ou `PLA`, padrão `PLA`, com check), troca o nome único por nome único **dentro do material** (`filaments_name_pt_material_key`) e libera a coluna para leitura pública e escrita do admin (as políticas de RLS não mudam). Os filamentos já cadastrados ficam como PLA até o admin ajustar. É aditiva: o código anterior continua funcionando com ela aplicada. O mesmo script PGlite a verifica: filamentos antigos viram PLA, idempotência, mesmo nome em outro material aceito, repetido no mesmo material recusado (também ao mudar de material), material inválido ou vazio recusado, escrita só de admin e leitura pública da coluna.

## Verificação

- Unitários: `npx vitest run` (executar a partir de `C:\Desenvolvimento\Imaginnelab`, com C maiúsculo).
- E2E isolado: `tests-store/product-options.spec.ts` cobre:
  - filtro de fotos por cor e bolinha dividida;
  - cores personalizadas por filamentos (só ativos, até 4, observação opcional, filamento oculto recusado);
  - envio da foto, metadados da Stripe e fotos no pedido;
  - recusa de foto alheia ou inexistente.
- `tests-store/product-admin.spec.ts` cobre tons, ligação de fotos, opções e a aba Filamentos no admin.

## Limites conhecidos

- Fotos enviadas e não usadas (compra abandonada) não são apagadas automaticamente. Não há rotina de limpeza.
- A loja aceita HEIC só quando o navegador consegue abrir o arquivo (Safari/iPhone). Em outros navegadores, o cliente precisa enviar JPG ou PNG.
- O e-mail e o recibo em PDF mostram as cores personalizadas no nome da linha, mas não incluem as fotos.
