# Canada Post — cálculo de frete em teste

O checkout local consulta a API Rating 4.0.0 do novo portal (JSON e OAuth2), apresenta serviços domésticos em CAD e exige endereço e seleção de serviço antes do pagamento. O aplicativo precisa ser do tipo **Test**, com **Rating** habilitada em **Produtos de API**. Os dados de Test são simulados e não representam preços comerciais reais.

## Configuração

As variáveis estão documentadas em `.env.example`. Preencha somente `.env.local`, ignorado pelo Git: `CANADA_POST_ENABLED=true`, `CANADA_POST_APP_TYPE=test`, `CANADA_POST_API_KEY`, `CANADA_POST_API_SECRET`, `CANADA_POST_CUSTOMER_NUMBER` e `CANADA_POST_ORIGIN_POSTAL_CODE`. `CANADA_POST_CONTRACT_ID` é opcional e deve ficar vazio para Solutions for Small Business. Reinicie o servidor após alterar o ambiente.

Só aplicativos do tipo Test habilitam o provedor, localmente e na Vercel (desde 04/12/2026), porque a loja inteira ainda roda em modo teste da Stripe. Aplicativos Production continuam recusados. Quando Canada Post está explicitamente habilitada, configuração inválida ou falha de consulta bloqueia o pagamento; não há substituição silenciosa por frete grátis. Com Canada Post desabilitada, o frete fixo simulado anterior continua disponível.

## Fluxo e controles

- Endereço canadense validado com Zod; código postal normalizado e conferido com a província/território. A validação de formato não comprova que o endereço existe.
- A Server Action exige usuário autenticado e relê produtos ativos com o Supabase da sessão, mantendo RLS. Preços, estoque agregado por cor, pesos e medidas vêm do catálogo.
- A embalagem é uma estimativa por caixas envolventes: organiza todas as unidades, soma o peso e acrescenta proteção de cada lado e peso de embalagem. Os padrões são 2 cm de proteção por lado e 100 g de embalagem, ajustáveis por ambiente. Medidas ausentes impedem a cotação. A seleção da embalagem física e a conferência das medidas permanecem necessárias antes de vendas reais.
- Credenciais OAuth ficam no servidor; token reutilizado até a expiração, requisições com timeout, redirecionamentos recusados e tamanho de resposta limitado. Valores monetários são convertidos para centavos inteiros, serviços não suportados são descartados.
- Alterar carrinho ou endereço invalida a seleção. O servidor consulta novamente a transportadora na criação da sessão Stripe e exige o mesmo serviço e valor confirmado. Valor alterado exige nova cotação e aceite.
- O valor `priceDetails.due` retornado pela transportadora é o custo completo de frete exibido. Não há coleta adicional de imposto pela loja (`automatic_tax=false`).
- O endereço cotado é passado para `payment_intent_data.shipping` e registrado como snapshot nos metadados da sessão, junto do serviço. O Checkout hospedado coleta o endereço de cobrança; não permite substituir o destino usado na cotação. Cliente e administrador veem o endereço e o serviço nos detalhes do pedido. O recibo usa o frete efetivamente pago.
- Nenhuma etiqueta, postagem, coleta ou reserva de estoque é criada. Rastreamento continua informado manualmente pelo administrador. A etapa de envio real requer API Shipping, credenciais Production, pedidos duráveis e fulfillment idempotente por webhook, além da revisão das regras de embalagem e produção.

## Validação em 29/11/2026

Testes unitários e navegador usam somente dados e servidores sintéticos, sem escrever no Supabase ou na Stripe da empresa. Passaram **152 testes unitários em 30 arquivos**, **41 cenários de navegador no Chrome**, typecheck e build com backend isolado. Lint sem erros, com os mesmos 11 avisos preexistentes. As capturas móvel e desktop da revisão com endereço e serviços selecionáveis foram inspecionadas. `git diff --check` passou.

A autenticação oficial inicialmente retornou **401 `unauthorized_client`**, inclusive com as chaves novas e com a ordem invertida solicitada pelo usuário. A inspeção do portal confirmou que o aplicativo Test não tinha nenhum produto de API associado. Foi adicionada **Rating / Tarification 4.0.0**, no plano padrão do aplicativo Test. O portal confirmou “Produto API adicionado”. Com as credenciais na ordem original, o OAuth retornou **200** e a consulta Rating retornou **200**, com um serviço doméstico e preço de teste. Não foi necessário alterar ou inverter o `.env.local`. Esta verificação não criou remessa, etiqueta nem pagamento. Nenhum segredo ou endereço de cliente é registrado neste documento.

Em 04/12/2026 a integração foi levada para a `main` (PR #14) e as variáveis `CANADA_POST_*` foram cadastradas na Vercel (Production). Aplicativos Test usam dados simulados e não geram faturamento, conforme o guia oficial. Custos e condições da operação real ainda precisam ser conferidos antes da ativação de Production.

Os caminhos pessoais obrigatórios de React/segurança e Dev Brain em `C:/Users/gabri/…` e `docs/maestri/Guia.md` não estão disponíveis neste computador. Foram consultadas as instruções do Next instaladas, as referências de pagamentos/segurança da skill Stripe e a documentação oficial da Canada Post. O aviso de segurança preexistente do Next 16.4.3 continua pendente; nenhuma atualização de dependências faz parte desta integração.

Referências: [Rating](https://developer-developpeur.canadapost-postescanada.ca/devportal-portaildesdeveloppeurs/api/overview/rating), [autenticação](https://developer-developpeur.canadapost-postescanada.ca/devportal-portaildesdeveloppeurs/authentication-guide), [configuração do aplicativo](https://developer-developpeur.canadapost-postescanada.ca/devportal-portaildesdeveloppeurs/developer-guide).
