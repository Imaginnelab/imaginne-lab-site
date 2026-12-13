# Auditoria de segurança da loja, 12/12/2026 (SEC-001 a SEC-142)

Branch `fix/order-now-produtos` (PR #17). Complementa `docs/security-audit-2026-12-12.md`, cujos
achados internos SEC-101 a SEC-104 usam outra numeração e aparecem aqui como R-101 a R-104.

> **Atualização de 13/12/2026:** a seção "Revalidação de 13/12" no fim deste documento substitui
> os itens "Pendente" da matriz e as seções "Riscos residuais" e "Resumo final". Ali cada item NI
> e C tem o teste automático que o mantém.

Esta auditoria não prova ausência de falhas. Ela registra o que foi lido, testado e corrigido, e
o que depende de acesso ou decisão que não houve.

## Limites de acesso e cobertura

- **Testado ativamente só em ambiente isolado.** Isso cobre o servidor local com backend sintético
  (`tests-store`, ZAP ativo) e o build de produção local contra o Supabase real, usando uma conta
  admin temporária que já foi apagada. O Stripe ficou em modo teste e o Canada Post no app de teste.
- **Em produção, só leituras.** Foram feitas requisições GET/HEAD/POST sem credencial, o ZAP
  passivo, consultas somente leitura ao banco e a leitura da configuração de Auth. Não houve
  varredura ativa, carga, conta real nem cobrança.
- **Sem acesso:** painel do Stripe (Radar, chaves restritas, logs), registrador e Cloudflare do
  domínio, conta Gmail de contato, painel de billing e equipe do Vercel, e configuração de backups
  do Supabase.
- **Ferramentas usadas:**
  - Gitleaks 8.30.1 (histórico e diretório);
  - ZAP 2.17.1 (ativo local, passivo em produção);
  - CodeQL 2.27.6 (`javascript-security-extended` e `actions-security-extended`);
  - Semgrep (revisão anterior), `npm audit` e Supabase Security Advisor;
  - PGlite para as migrações;
  - Vitest, Playwright `tests-store` e Playwright `tests-e2e`.

## Inventário e superfície exposta

| Componente | Exposição | Controle principal |
|---|---|---|
| Next.js 16.4.6 / React 19.3.1 no Vercel (`www.imaginnelab.com`) | Público | Proxy com locale, CSP com nonce e headers de segurança; modo manutenção ligado |
| Server Actions: login/cadastro, checkout, cotação de frete, contato, ações admin, status de pedido | Público, POST com Origin checado pelo Next | Zod estrito, RLS, limites por conta/IP |
| `POST /api/stripe/webhook` | Público | Assinatura `whsec_`, só eventos de teste, limite de 256 KB |
| `GET /api/orders/[id]/receipt` | Exige sessão | Titularidade via `client_reference_id` |
| Supabase (PostgREST, Auth e Storage) do projeto `xdinubduvlxattlpjrvu` | Público com chave publicável | RLS em todas as tabelas `public`, grants por coluna, RPCs security definer com `search_path=''` |
| Buckets `product-images` e `product-models` | Leitura pública; escrita só admin | Lista de MIME, limite de tamanho, validação GLB no servidor |
| Stripe Checkout (teste) | Hospedado pelo Stripe | Preço montado no servidor; status lido do Stripe |
| Canada Post Rating | Saída do servidor | Host fixo, OAuth, timeout |
| GitHub Actions (`ci.yml`, `deploy.yml`) | Repositório público | Actions fixadas por SHA, `permissions` mínimas |

## Matriz

Legenda de status: **C** confirmado, **NI** não identificado, **NA** não aplicável, **NV** não
verificável. A severidade só se aplica a C ou NV. "Pendente" quer dizer que depende de
confirmação ou acesso do dono.

### Autenticação e sessão (SEC-001 a SEC-010)

| ID | Status | Sev. | Evidência | Correção ou ação | Teste e resultado |
|---|---|---|---|---|---|
| SEC-001 Brute force | C | Média | `signIn` não tinha limite próprio, só o limite global do Auth por IP | Corrigido em código: `src/lib/auth/throttle.ts` com no máximo 5 falhas por e-mail+IP e 30 por IP em 15 min, guardando só hashes com salt. A trava por e-mail+IP evita bloqueio abusivo da conta. Migração `20261212_login_limits.sql` **pendente de aplicação** | `src/lib/auth/actions.test.ts` (7 testes) e bloco PGlite em `check-contact-french-migrations.mjs`: passa |
| SEC-002 Credential stuffing | C | Média | Auth com `password_hibp_enabled=false`, sem MFA e sem captcha | Limite do SEC-001. **Pendente:** ativar a proteção contra senhas vazadas, que pode exigir plano Pro, e decidir sobre MFA (SEC-008) | Leitura de `v1GetAuthServiceConfig` |
| SEC-003 Enumeração de contas | NI | | Login inválido e e-mail malformado têm a mesma resposta; cadastro repetido responde como novo (`isExistingAccount`); não existe fluxo de recuperação | — | Testes de `src/lib/auth/rules` e `actions`: passam |
| SEC-004 Reset poisoning | NA | | O app não tem recuperação de senha. Observação: `site_url` do Auth é `http://localhost:3000` e `uri_allow_list` está vazio | **Pendente:** trocar para `https://www.imaginnelab.com` antes de qualquer e-mail do Auth | Leitura da config |
| SEC-005 Session hijacking | C | Baixa | Cookies de sessão sem `Secure` (padrão do `@supabase/ssr`) e sem `HttpOnly`, porque o cliente do navegador os lê | Corrigido: `Secure` em produção nos três clientes (`src/lib/supabase/cookies.ts`). Sem HttpOnly é risco aceito, mitigado pela CSP com nonce. Rotação de refresh token já está ativa | `cookies.test.ts` e `clients.test.ts` (4 testes) falham no código antigo e passam no novo; o e2e `session-cookie.admin.spec.ts` passa num login real |
| SEC-006 Session fixation | NI | | A sessão é emitida pelo Supabase no login; não existe sessão anônima prévia que seja promovida | — | Revisão |
| SEC-007 Validação de JWT | NI | | `getClaims()` valida assinatura e expiração no proxy; o PostgREST valida de novo em cada consulta (RLS) | — | Revisão; e2e de admin 25/25 |
| SEC-008 Bypass de MFA | C | Média | MFA não existe no app, nem para admin | **Pendente (decisão de produto):** TOTP obrigatório para admins (`aal2` nas políticas admin) | — |
| SEC-009 Replay de refresh token | NI | | `refresh_token_rotation_enabled=true`, intervalo de reuso de 10 s | — | Leitura da config |
| SEC-010 OAuth | NA | | Só e-mail e senha estão ativos | — | Leitura da config |

### Pagamento, pedido e regras de negócio (SEC-011 a SEC-026)

| ID | Status | Sev. | Evidência | Correção ou ação | Teste e resultado |
|---|---|---|---|---|---|
| SEC-011 Preço adulterado | NI | | `createCheckout` relê preço e estoque no banco; os campos do cliente aceitos são só id, cor e quantidade (`.strict()`) | Testes negativos adicionados para cupom, desconto, `amountCents`, `priceCents` e moeda forjados | `checkout/actions.test.ts`: passa; `tests-store` "forged browser prices": passa |
| SEC-012 Bypass de pagamento | NI | | O status vem de `payment_status` da sessão Stripe (`checkout/status.ts`); a página de sucesso não muda nada | **Antes do lançamento:** fulfillment idempotente pelo webhook | `webhook.test.ts` e `status` tests: passam |
| SEC-013 Quantidade | NI | | Inteiro de 1 a 99, soma de cores limitada pelo estoque | Testes negativos para negativa, fracionária e 100 | `checkout/actions.test.ts`: passa |
| SEC-014 Abuso de cupom | NA | | Cupons existem só no admin; o checkout nunca envia `discounts` nem `allow_promotion_codes`; anon não lê `coupons` (grants e RLS verificados) | Teste garantindo isso | `checkout/actions.test.ts`: passa |
| SEC-015 Acúmulo de cupons | NA | | Mesmo motivo do SEC-014 | — | idem |
| SEC-016 Condição de corrida | C | Baixa | `withOrderLock` é em memória por instância; a mudança de status usa revisão e idempotency key no Stripe | Aceito para o modo teste; a revisão impede gravação cega | `orders/actions.test.ts`: passa |
| SEC-017 Abuso de reembolso | NA | | O app não faz reembolso; só pelo painel Stripe | NV no painel: quem tem acesso | — |
| SEC-018 Frete | NI | | Frete recotado no servidor e comparado com a opção escolhida; limite de 40 cotações por 10 min por conta | Limite novo (`take_action_slot`) | `shipping/actions.test.ts`: passa |
| SEC-019 Moeda | NI | | CAD fixo no servidor; moeda enviada pelo cliente é rejeitada | Teste negativo | `checkout/actions.test.ts`: passa |
| SEC-020 Webhook forjado | NI | | `constructEvent` com `whsec_`; POST sem assinatura em produção devolve 400 | — | `webhook.test.ts`: passa; sonda em produção: 400 |
| SEC-021 Replay de webhook | NI | | O webhook só confirma recebimento, sem efeito colateral | **Antes do lançamento:** deduplicar por `event.id` | `webhook.test.ts`: passa |
| SEC-022 Carrinho | NI | | Carrinho local só guarda id, cor e quantidade (`parseCart`); o servidor recalcula tudo | — | `cart.test.ts`; `tests-store`: passa |
| SEC-023 Gift card | NA | | Não existe | — | — |
| SEC-024 Estoque | C | Média (no lançamento) | Sem reserva nem decremento após o pagamento | **Pendente antes de vendas reais:** decremento atômico no fulfillment | — |
| SEC-025 Pontos de fidelidade | NA | | Não existe | — | — |
| SEC-026 Card testing | C | Média | Checkout sem limite por conta | Corrigido: 20 checkouts por 10 min por conta, falhando fechado. **NV:** Radar no painel Stripe | `rate-limit.test.ts`, `checkout/actions.test.ts`: passam; função conferida em produção (md5) |

### Injeção e execução (SEC-027 a SEC-041)

| ID | Status | Sev. | Evidência | Correção ou ação | Teste e resultado |
|---|---|---|---|---|---|
| SEC-027 SQL injection | NI | | Acesso via supabase-js (PostgREST parametrizado); as RPCs usam parâmetros tipados; a busca passa por `filters.ts` com escape | — | `filters.test.ts`: passa; ZAP ativo sem alerta |
| SEC-028 NoSQL injection | NA | | Sem banco NoSQL; filtros PostgREST montados com valores escapados | — | idem |
| SEC-029 XSS armazenado | NI | | React escapa a saída; não há HTML vindo do usuário; o único `dangerouslySetInnerHTML` é JSON-LD com `<` escapado | — | Semgrep e CodeQL; ZAP sem alerta |
| SEC-030 XSS refletido | NI | | Busca `?q=` renderizada como texto | — | ZAP ativo sem alerta |
| SEC-031 DOM XSS | NI | | Nenhum `innerHTML`, `eval` ou `document.write` no código do app | — | grep e CodeQL |
| SEC-032 CSRF | NI | | Server Actions checam Origin contra Host; cookies `SameSite=Lax` | Teste novo de replay com Origin forjado | `tests-store/feedback.spec.ts` "CSRF": passa (≥400, nada gravado) |
| SEC-033 SSRF | NI | | Saídas para host fixo (Canada Post) ou URL montada a partir de `SUPABASE_URL` e caminho validado | — | `admin/storage.test.ts`: passa |
| SEC-034 RCE | C | Baixa | O Zod usava `Function()` (JIT); o otimizador 3D do admin usa `Function()` via ndarray | Corrigido: Zod em modo `jitless` (`src/lib/zod.ts`); `unsafe-eval` só em `/admin` | `csp.test.ts`, `proxy.test.ts`: passam; build de produção sem violação de CSP |
| SEC-035 Command injection | NA | | Nenhum `child_process` no app | — | grep |
| SEC-036 Path traversal | NI | | Caminhos de storage validados por regex no schema admin; sem acesso a arquivos locais | — | `admin/schemas.test.ts`: passa |
| SEC-037 Desserialização | NI | | Só `JSON.parse` com schema Zod; cursor AES-GCM autenticado | — | `cursor.test.ts`: passa |
| SEC-038 SSTI | NA | | Sem motor de template | — | — |
| SEC-039 XXE | NA | | Sem XML; o Canada Post é usado via JSON | — | — |
| SEC-040 LDAP | NA | | Sem LDAP | — | — |
| SEC-041 Prototype pollution | NI | | Sem merge profundo de dados externos; Zod `.strict()` descarta chaves desconhecidas | — | CodeQL |

### Autorização e API (SEC-042 a SEC-053)

| ID | Status | Sev. | Evidência | Correção ou ação | Teste e resultado |
|---|---|---|---|---|---|
| SEC-042 IDOR | NI | | O recibo e a lista de pedidos filtram por `client_reference_id = user.id` | — | `receipt.test.ts`, `queries.test.ts`: passam; recibo sem sessão em produção: 401 |
| SEC-043 BOLA | NI | | RLS por objeto em todas as tabelas; nenhuma tabela `public` sem RLS (consulta em produção) | — | Advisor e consulta |
| SEC-044 BFLA | NI | | Ações admin checam `is_admin` no servidor; a RLS repete a checagem | — | `admin/actions.test.ts`; e2e admin 25/25 |
| SEC-045 BOPLA | NI | | Grants por coluna: `users.is_admin` não é atualizável; `contact_messages.sender_hash` não é legível | — | consulta `has_column_privilege` em produção |
| SEC-046 Mass assignment | NI | | Schemas Zod estritos e grants de insert/update só nas colunas permitidas | — | `admin/schemas.test.ts`: passa |
| SEC-047 Escalada de privilégio | NI | | `is_admin` sem grant de update; funções internas executáveis por anon | Corrigido na migração `login_limits`: revoga execute de `rls_auto_enable` e `imaginelab_sync_auth_user` (**pendente de aplicação**) | Bloco PGlite: passa |
| SEC-048 Exposição de dados | NI | | O catálogo usa colunas públicas; o admin não lê o hash do remetente (R-103) | — | testes de queries |
| SEC-049 Falta de rate limit | C | Média | Checkout, frete e login sem limite por conta | Corrigido (SEC-001, SEC-018, SEC-026); o contato já tinha limite (R-101) | testes citados |
| SEC-050 Shadow APIs | NI | | Inventário acima; `public/assets/js/auth-config.js` é legado e só traz a chave publicável | Recomendado: remover o legado | Gitleaks |
| SEC-051 Versionamento de API | NA | | Sem API versionada | — | — |
| SEC-052 Exaustão GraphQL | NA | | `pg_graphql` não é usado pelo app | NV se está ativo no projeto | — |
| SEC-053 Autorização GraphQL | NA | | Se ativo, a mesma RLS vale | — | — |

### Infraestrutura e configuração (SEC-054 a SEC-073)

| ID | Status | Sev. | Evidência | Correção ou ação | Teste e resultado |
|---|---|---|---|---|---|
| SEC-054 Banco público | NI | | Banco gerenciado; o acesso público é só PostgREST com RLS | NV: restrição de rede do Postgres direto | Advisor |
| SEC-055 Portas expostas | NV | | Hospedagem gerenciada (Vercel e Supabase); sem varredura externa, por regra | — | — |
| SEC-056 Credenciais padrão | NI | | Sem usuário padrão; admins individuais (2) | — | consulta |
| SEC-057 Servidores desatualizados | NI | | Next 16.4.6 tem as correções de nov/2026 (≥16.4.5); `npm audit`: 0 | — | `npm audit` |
| SEC-058 Buckets públicos | NI | | Os buckets públicos só têm fotos e modelos de produto, conteúdo público por natureza; escrita só admin | — | consulta das policies |
| SEC-059 `.env` exposto | NI | | `/.env` e `/.env.local` dão 404 em produção; `.env*` no `.gitignore` | — | sondas e Gitleaks |
| SEC-060 `.git` exposto | NI | | `/.git/config` redireciona e dá 404 | — | sonda |
| SEC-061 Backups públicos | NV | | Backups gerenciados pelo Supabase; sem acesso ao painel | Confirmar o plano e o PITR | — |
| SEC-062 Ambiente de dev exposto | NI | | Previews do Vercel; produção com manutenção | NV: proteção de deploy de preview | — |
| SEC-063 Debug em produção | NI | | Build de produção; os erros são mensagens genéricas traduzidas | — | ZAP |
| SEC-064 CORS | NI | | Sem `Access-Control-Allow-Origin` para Origin estranha em `/` e no recibo | — | sonda |
| SEC-065 HTTPS | NI | | HTTP → 308 HTTPS; HSTS de 2 anos | — | sonda |
| SEC-066 TLS | NI | | TLS do Vercel (gerenciado) | — | — |
| SEC-067 IAM cloud | NV | | Sem acesso à equipe do Vercel nem aos membros do Supabase | Revisar membros e tokens | — |
| SEC-068 DNS takeover | NV | | NS do Porkbun e Cloudflare; sem acesso à conta | Confirmar 2FA no registrador | `nslookup` |
| SEC-069 Subdomain takeover | NI | | `www` aponta para o Vercel ativo; sem outros registros visíveis | — | `nslookup` |
| SEC-070 Container escape | NA | | Sem containers próprios | — | — |
| SEC-071 Docker/K8s | NA | | idem | — | — |
| SEC-072 Segmentação | NI | | Admin separado por papel e RLS; sem rede própria | — | — |
| SEC-073 DDoS | NV | | Borda do Vercel; firewall não lido em detalhe | Confirmar o Attack Challenge Mode no painel | — |

### Front-end e navegador (SEC-074 a SEC-088)

| ID | Status | Sev. | Evidência | Correção ou ação | Teste e resultado |
|---|---|---|---|---|---|
| SEC-074 Segredos no JS | NI | | Só a chave publicável no cliente; Stripe e Canada Post são `server-only` | — | Gitleaks: só falsos positivos |
| SEC-075 Validação só no front | NI | | Toda ação revalida com Zod no servidor | — | testes de ação |
| SEC-076 Cookies inseguros | C | Baixa | Mesmo do SEC-005 | Corrigido (`Secure` em produção) | `clients.test.ts`: passa |
| SEC-077 Sem CSP | C | Média | `script-src` aceitava inline | Corrigido: nonce por requisição e `strict` fora do admin | `csp.test.ts`, `proxy.test.ts`, `feedback.spec.ts` (script injetado não roda): passam |
| SEC-078 Clickjacking | NI | | `frame-ancestors 'none'` e `X-Frame-Options: DENY` | — | sonda |
| SEC-079 Open redirect | NI | | Sem parâmetro de retorno; os redirecionamentos são internos (`localePath`) | — | grep |
| SEC-080 DOM clobbering | NI | | Sem leitura de globais derivadas de id | — | revisão |
| SEC-081 XS-Leaks | NI | | `Cache-Control: private, no-store`; `frame-ancestors 'none'` | — | sonda |
| SEC-082 Source maps | NI | | Chunks sem `sourceMappingURL`; `.map` dá 403 | — | sonda |
| SEC-083 postMessage | NA | | Não é usado | — | grep |
| SEC-084 Web Storage | NI | | Só tema, carrinho (ids) e flags de UI | — | grep |
| SEC-085 Service worker | NA | | Não existe | — | — |
| SEC-086 Dependências maliciosas | NI | | Lockfile fixado; `npm audit`: 0 | — | `npm audit` |
| SEC-087 E-skimming | NI | | O cartão é digitado na página do Stripe; não há script de terceiro | — | CSP |
| SEC-088 Scripts de terceiros | NI | | Nenhum; a CSP bloqueia origens externas | — | `feedback.spec.ts` |

### Upload e arquivos (SEC-089 a SEC-099)

| ID | Status | Sev. | Evidência | Correção ou ação | Teste e resultado |
|---|---|---|---|---|---|
| SEC-089 Executáveis | NI | | O bucket só aceita `image/jpeg`, `png`, `webp` e `model/gltf-binary` | — | consulta dos buckets |
| SEC-090 Extensões | NI | | Lista positiva nos schemas admin | — | `admin/schemas.test.ts` |
| SEC-091 MIME incorreto | NI | | O servidor confere o `content-type` real e o cabeçalho GLB (`isGlb`) | — | `admin/storage.test.ts` |
| SEC-092 Diretório executável | NI | | Storage separado do app | — | — |
| SEC-093 SVG malicioso | NI | | SVG não é aceito | — | consulta |
| SEC-094 Poliglotas | NI | | O GLB tem a estrutura validada; as fotos são redesenhadas em canvas e regravadas em WebP no navegador do admin; o servidor confere o tipo servido | — | `admin/storage.test.ts`, `format.test.ts` |
| SEC-095 Zip slip | NA | | Sem extração de arquivos | — | — |
| SEC-096 Zip bomb | NI | | Sem descompactação; JSON do GLB limitado a 4 MB | — | idem |
| SEC-097 Processamento de imagem | NI | | O processamento roda no navegador do admin; o servidor não decodifica imagens | — | — |
| SEC-098 Metadados de imagem | C | Baixa | `chooseUpload` mantinha a foto original, com EXIF e possível GPS, sempre que a WebP regravada não ficava menor | Corrigido: a WebP regravada é usada sempre que existe e cabe em 5 MB; o original só fica quando o navegador não gera WebP | `format.test.ts` falha no código antigo e passa no novo |
| SEC-099 Limites | NI | | 5 MB por imagem e 15 MB por modelo, no bucket e no schema | — | consulta |

### HTTP e lógica de baixo nível (SEC-100 a SEC-121)

| ID | Status | Sev. | Evidência | Correção ou ação | Teste e resultado |
|---|---|---|---|---|---|
| SEC-100 Request smuggling | NV | | Borda gerenciada do Vercel | — | — |
| SEC-101 Response splitting | NI | | Os headers são definidos por APIs que rejeitam CR/LF | — | — |
| SEC-102 Cache poisoning | NI | | Páginas com `private, no-store`; o locale vem do caminho | — | sonda |
| SEC-103 Cache deception | NI | | Recibo e páginas autenticadas com `no-store` | — | sonda |
| SEC-104 Host header | NI | | URLs canônicas vêm da configuração, não do Host | — | revisão |
| SEC-105 DNS rebinding | NA | | Sem servidor local exposto | — | — |
| SEC-106 CRLF | NI | | Igual ao SEC-101 | — | — |
| SEC-107 Parameter pollution | NI | | Só `?q=` é lido, com `get` (primeiro valor) | — | revisão |
| SEC-108 HTTP/2 desync | NV | | Borda gerenciada | — | — |
| SEC-109 ReDoS | NI | | Regex simples e ancoradas; entradas limitadas por Zod antes | — | CodeQL `security-extended` |
| SEC-110 TOCTOU | C | Baixa | Estoque lido antes do pagamento, sem reserva (ver SEC-024); status com revisão | Pendente com o SEC-024 | — |
| SEC-111 Timing | NI | | Token do contato comparado por hash no banco; assinatura via SDK do Stripe | — | — |
| SEC-112 Unicode | NI | | E-mail normalizado (`trim`, `lower`) antes de hash e limite | — | `throttle` tests |
| SEC-113 Cache key | NI | | Sem cache compartilhado de conteúdo autenticado | — | — |
| SEC-114 SQL de segunda ordem | NI | | As RPCs usam variáveis, não SQL dinâmico | — | revisão das migrações |
| SEC-115 WebSocket | NA | | Realtime não é usado | — | — |
| SEC-116 Padding oracle | NI | | AES-GCM com tag de 16 bytes (R-102) e erro uniforme | — | `cursor.test.ts` |
| SEC-117 Dependency confusion | NI | | Sem escopos privados; só o registry público | — | — |
| SEC-118 Supply chain | NI | | Lockfile e Actions fixadas por SHA | — | — |
| SEC-119 Pipeline poisoning | NI | | Sem `pull_request_target`; o segredo `VERCEL_TOKEN` só existe no deploy de `main` | NV: proteção da branch no GitHub | leitura dos workflows |
| SEC-120 Integer overflow | NI | | Centavos limitados por `MAX_CHECKOUT_CENTS`; colunas com `check` | — | testes de checkout |
| SEC-121 Type confusion | NI | | Zod estrito em toda entrada | — | testes |

### Dados, segredos e pessoas (SEC-122 a SEC-142)

| ID | Status | Sev. | Evidência | Correção ou ação | Teste e resultado |
|---|---|---|---|---|---|
| SEC-122 Hash de senha | NI | | Senhas no Supabase Auth (bcrypt); `password_min_length=6` no Auth, 8 no app | **Pendente:** subir para 8 no Auth, porque a API direta aceita 6 | leitura da config |
| SEC-123 Dados pessoais | NI | | O contato guarda só o necessário; leitura só admin; hashes com salt | — | testes RLS PGlite |
| SEC-124 Dados sensíveis em logs | NI | | Não há log de credenciais ou dados de cartão; o throttle não grava e-mail nem IP | — | revisão |
| SEC-125 Erros informativos | NI | | Códigos de erro genéricos e traduzidos | — | ZAP |
| SEC-126 CPF, endereço e telefone | NI | | Endereço fica no Stripe; telefone do contato só para admin | — | consulta de grants |
| SEC-127 Cartão armazenado | NI | | O cartão é tratado só pelo Stripe Checkout | — | — |
| SEC-128 Notas fiscais | NI | | Recibo só para o dono (401 sem sessão) | — | `receipt.test.ts` |
| SEC-129 Links privados | NI | | Não há links privados; buckets públicos por natureza | — | — |
| SEC-130 Backups | NV | | Ver SEC-061 | — | — |
| SEC-131 Chaves hardcoded | NI | | Gitleaks: só placeholders de teste e a chave publicável | — | Gitleaks |
| SEC-132 Rotação | NV | | Sem acesso aos painéis | Definir o processo; os segredos do contato foram gerados agora | — |
| SEC-133 Tokens em URL | C | Baixa | Formulário enviado antes da hidratação fazia GET com a senha na URL (ZAP) | Corrigido: `method="post"` em todos os formulários | `feedback.spec.ts` "every form posts": passa |
| SEC-134 Phishing de admin | C | Média | Sem MFA para admin | Ver SEC-008 | — |
| SEC-135 E-mail comprometido | C | Baixa | `imaginnelab.com` sem SPF e DMARC, o que permite falsificar o remetente | **Pendente (DNS):** `v=spf1 -all` e `_dmarc` com `p=reject` enquanto o domínio não enviar e-mail | `nslookup` |
| SEC-136 Fraude no suporte | NV | | Processo humano | Orientar a verificação de identidade | — |
| SEC-137 Contas admin compartilhadas | NV | | 2 admins; não é possível saber se são pessoas distintas | Confirmar | consulta |
| SEC-138 Permissões excessivas | NV | | Revisão periódica é processo | — | — |
| SEC-139 Auditoria | C | Baixa | A mudança de status grava a data no Stripe, mas não o admin que fez | Recomendado: gravar `order_by_<status>` | — |
| SEC-140 Alertas | C | Baixa | Nenhum alerta configurado no app | **Pendente:** alertas do Stripe e do Vercel | — |
| SEC-141 Fornecedores | NV | | Stripe, Canada Post, Supabase e Vercel; sem acesso aos painéis | Revisar tokens e membros | — |
| SEC-142 Dados bancários | NA | | O app não altera dados bancários; só o painel do Stripe | — | — |

## Resultados das verificações automáticas

| Verificação | Resultado |
|---|---|
| `tsc --noEmit` | Sem erros |
| ESLint | 0 erros e 11 avisos, já existentes |
| Vitest | 38 arquivos e 195 testes passam |
| `tests-store` (Playwright, backend sintético) | 51/51 |
| `tests-e2e` (build de produção com Supabase real e admin temporário, apagado depois de cada rodada) | 25/25 antes da correção dos cookies e 25/25 depois. O teste novo `session-cookie.admin.spec.ts` confirmou num login real o cookie `secure=true` e `sameSite=Lax` |
| PGlite (`check-contact-french-migrations.mjs`) | Passa, incluindo `action_limits` e `login_limits` |
| `npm audit` (com e sem dev) | 0 vulnerabilidades |
| Gitleaks (histórico de 132 commits e diretório) | 4 e 30 ocorrências, todas falsos positivos ou arquivos ignorados |
| ZAP ativo local | Nenhum alto. Médios: `style-src 'unsafe-inline'` (aceito) e SRI ausente em scripts da mesma origem. Informativo de token em URL corrigido |
| ZAP passivo em produção | Achados de CSP, corrigidos nesta branch (ainda não publicada) |
| CodeQL | 0 achados reais em `src`; 3 falsos positivos verificados (ver a seção "CodeQL" abaixo) |
| Supabase Security Advisor | Ver os itens SEC-002, SEC-047 e SEC-122 |

## CodeQL

Suíte `javascript-security-extended` (CodeQL 2.27.6), com 109 resultados no total:

- **106 estão fora do código do app.** Saem de pastas de build ignoradas pelo git (`.next`,
  `.next-store`), de bibliotecas (Next, Stripe, three.js) e de um script de dev num worktree
  ignorado (`.claude/worktrees/`). Nenhum deles vai para produção como código do app.
- **3 estão em `src`, e todos são falsos positivos verificados:**
  - `js/double-escaping` em `src/lib/search.ts:18`: são duas camadas intencionais, a do `LIKE` e
    a das aspas do PostgREST, cobertas por `search.test.ts` (`'100%_*'`);
  - `js/insufficient-password-hash` em `src/lib/shipping/canada-post.ts:38`: o SHA-256 é só a
    chave do cache do token OAuth, não guarda senha;
  - `js/remote-property-injection` em `src/lib/admin/actions.ts:74`: as chaves vêm de
    `productColumns()`, um objeto montado no servidor com chaves fixas, e não da entrada do usuário.

A suíte `actions-security-extended` não rodou, porque o banco foi criado só para JS/TS. Os dois
workflows foram revisados à mão (SEC-119).

## Riscos residuais e ações manuais

1. **Confirmação necessária (não foi feito):**
   - aplicar `20261212_login_limits.sql` em produção;
   - fazer merge e promover o deploy.
2. **Supabase Auth:**
   - `password_min_length=8`;
   - proteção contra senhas vazadas;
   - `site_url` com o domínio real;
   - `uri_allow_list`;
   - confirmação de e-mail, que exige SMTP.
3. **MFA obrigatório para admins** (SEC-008 e SEC-134).
4. **Antes de vendas reais:**
   - fulfillment idempotente no webhook, com deduplicação por `event.id`;
   - conciliação de valor, moeda e ambiente;
   - decremento atômico de estoque;
   - tratamento de reembolso parcial.
5. **DNS:** SPF e DMARC no domínio, e 2FA no registrador.
6. **Painéis sem acesso:**
   - Stripe Radar e membros;
   - equipe do Vercel e proteção de previews;
   - backups e PITR do Supabase;
   - proteção da branch `main`.
7. **`action_limits` já está aplicada em produção.** Foi aplicada antes da regra de confirmação; é
   aditiva e só passa a valer quando este código for publicado.

## Resumo final

Os 142 itens foram classificados:

| Classificação | Itens |
|---|---|
| Confirmados (C) | 18 |
| Não identificados (NI) | 88 |
| Não aplicáveis (NA) | 23 |
| Não verificáveis (NV) | 13 |

**Corrigidos nesta branch, com teste que falha antes e passa depois, ou teste novo de regressão (9):**
SEC-001, SEC-005, SEC-026, SEC-034, SEC-049, SEC-076, SEC-077, SEC-098 e SEC-133. No SEC-001 o
código está pronto, mas a migração `login_limits` ainda precisa ser aplicada. Até lá o login falha
aberto e continua funcionando.

**Confirmados que ficam pendentes de decisão, acesso ou lançamento (9):**

- SEC-002: proteção contra senhas vazadas no Auth;
- SEC-008 e SEC-134: MFA para admins;
- SEC-016: trava em memória por instância, aceita no modo teste;
- SEC-024 e SEC-110: estoque sem reserva nem decremento;
- SEC-135: SPF e DMARC no DNS;
- SEC-139: falta registrar o admin que muda o status;
- SEC-140: sem alertas configurados.

## Revalidação de 13/12 (branch `feat/seguranca-pendencias`)

Pedido do dono: corrigir os 9 confirmados pendentes, executar as ações que dependiam de acesso e
dar a cada item NI um teste automático. Nenhum item fica só com "revisão". Isso não prova ausência
de falhas: prova que cada controle listado tem um teste que quebra se o controle sumir.

### Onde estão os testes

| Suíte | O que cobre | Como rodar |
|---|---|---|
| `src/security/invariants.test.ts` (Vitest, roda no CI) | Invariantes do repositório inteiro: HTML injetado, eval, postMessage, Web Storage, segredos no cliente, `server-only`, Server Actions só com `unknown`/`FormData` e schema, redirects, `fetch` só para hosts fixos, console, headers, CSP, `.env`, chaves vazadas, lockfile, workflows, SQL dinâmico e `search_path` | `npm test` |
| `src/security/behaviour.test.ts` (Vitest) | Prototype pollution, overflow de valores, Unicode em e-mail, CR/LF, ReDoS | `npm test` |
| `src/lib/**` (Vitest) | Testes por módulo: auth, MFA, HIBP, checkout, fulfillment, estoque, reembolso, pedidos, admin, contato, auditoria e eventos | `npm test` |
| `tests-store/*.spec.ts` (Playwright, backend sintético) | Fluxos no navegador e superfície HTTP: MFA, página de Segurança, reserva e webhook assinado, CORS, `.env`/`.git`, traversal, redirect aberto, XSS refletido, cache, CR/LF | `npx playwright test -c playwright.store.config.ts` |
| `tests-e2e/security-surface.spec.ts` (build de produção com Supabase real) | Cookie de sessão forjado (alg none, assinatura falsa), páginas de erro sem detalhes internos, bundles sem source map nem segredo | `npx playwright test --project=chromium` |
| `tests-e2e/auth.setup.ts` | Login real do admin temporário com cadastro e verificação TOTP (RFC 6238; gerador testado com os vetores do RFC) | `npx playwright test` com `.env.e2e.local` |
| `tests-store/check-store-integrity-migration.mjs` (PGlite) | `is_admin()` com `aal2`, eventos, auditoria só de inserção, reservas, fulfillment, oversell, reembolsos e lease de pedido, com mutações que precisam falhar | `node tests-store/check-store-integrity-migration.mjs <prefixo pglite>` |
| `tests-store/check-store-integrity-concurrency.mjs` (PostgreSQL real, embedded) | 20 reservas paralelas da última unidade, 20 vendas contra estoque 5, 10 entregas do mesmo evento e 10 leases simultâneos | `node tests-store/check-store-integrity-concurrency.mjs <prefixo embedded-postgres>` |
| `tests-store/check-production-catalog.sql` | Invariantes do banco em produção: RLS em toda tabela, grants por coluna, funções internas, `search_path`, buckets e políticas de storage, `is_admin()` com `aal2`. Só leitura: cada linha devolvida é uma violação | Editor SQL do Supabase ou API de query com `read_only` |
| `scripts/security/probe-production.mjs` | Sondas só de leitura no site ao vivo: HTTPS/HSTS, headers, CSP, `.env`/`.git`, legado, CORS, recibo, webhook sem assinatura, redirects, bundles, SPF/DMARC | `node scripts/security/probe-production.mjs` |

### Os 9 confirmados que estavam pendentes

| Item | Correção | Evidência |
|---|---|---|
| SEC-002 Credential stuffing | O cadastro recusa senhas vazadas pela API de faixa do Have I Been Pwned. Só os 5 primeiros caracteres do SHA-1 saem do servidor, com padding; se a API cair, o cadastro segue (falha aberta). A opção do Auth exige o plano Pro (a API respondeu 402). Mínimo de 8 caracteres no Auth aplicado e testado ao vivo (422 `weak_password` com 7) | `pwned.test.ts`, `signup.test.ts`. Mutações: sem a checagem, ou contando o padding, os testes falham |
| SEC-008 e SEC-134 MFA de admin | TOTP **opcional por padrão**, exigido quando um admin liga a chave em Admin → Segurança (decisão de produto de 13/12). Com a chave ligada, `getAdmin()` exige `aal2`, as páginas admin mandam o admin em `aal1` para `/admin-verify` e no banco `is_admin()` exige `aal2`, fechando políticas, storage e RPCs admin. Desligada, o admin entra com senha e pode cadastrar o autenticador quando quiser. A chave só muda pela RPC `set_admin_mfa_required` (ligar exige sessão `aal2`, quem liga nunca fica trancado), cada mudança vai para `admin_audit`, e sem a linha de configuração tudo falha fechado (exigido). Verificação limitada a 10 tentativas em 10 min por conta | `mfa.test.ts`, `mfa-policy-actions.test.ts`, `admin-mfa.spec.ts` (5, nos dois modos), PGlite `check-admin-mfa-optional-migration.mjs` (matriz e mutações), `check-production-catalog.sql`, e2e com TOTP real |
| SEC-016 Condição de corrida | Trava em memória trocada por lease no banco (`take_order_lock`, 30 s, só admin) | `orders/actions.test.ts`, PGlite, concorrência (1 de 10 leases) |
| SEC-024 e SEC-110 Estoque | A sessão de checkout reserva o estoque no banco antes de ir ao Stripe (`reserve_stock`, com `for update`). Sem reserva, a sessão é expirada na hora e o comprador vê "estoque". A reserva acaba com a sessão; o fulfillment baixa o estoque e marca oversell | `inventory.test.ts`, `checkout/actions.test.ts`, `checkout.spec.ts` (reserva e esgotado), PGlite, concorrência (1 de 20 reservas, estoque nunca negativo) |
| SEC-135 SPF e DMARC | **Feito em 13/12** (ver "Ainda manual"); antes: **Ainda pendente.** O DNS é da Porkbun e a chave de API não foi fornecida (pedido expirou). Registros prontos: `TXT @ "v=spf1 -all"` e `TXT _dmarc "v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s"`. O domínio não envia e-mail (Auth sem SMTP próprio) | `probe-production.mjs` checa e hoje falha nesses 2 itens |
| SEC-139 Auditoria | Tabela `admin_audit` só de inserção, gravada por `log_admin_action` com o ator vindo da sessão; as 13 ações admin gravam. O status do pedido grava também `order_by_<status>` no Stripe. Página `/admin/security` lista as últimas 50 | `records.test.ts`, `admin/actions.test.ts`, `orders/actions.test.ts`, `admin-log.test.ts`, `admin-security.spec.ts`, PGlite (sem update/delete) |
| SEC-140 Alertas | Tabela `security_events`: login bloqueado, webhook recusado, pagamento divergente, oversell, reembolso, checkout sem estoque e autenticador novo. Contador de 24 h no painel e lista em `/admin/security`. Alertas do Stripe e do Vercel continuam nos painéis | Mesmos testes do SEC-139, `webhook.test.ts`, `fulfillment.test.ts` |

Também corrigidos nesta rodada: o fulfillment no webhook (SEC-012, SEC-021) agora relê a sessão no
Stripe, concilia valor, moeda, ambiente e itens e grava uma vez por sessão (`fulfill_checkout`); os
reembolsos parciais (SEC-017) são registrados de forma monotônica e aparecem no pedido e no recibo.
Um bug real apareceu nos testes de navegador e foi corrigido: as chamadas de estoque perdiam o
`this` do cliente Supabase e todo checkout falhava. O teste unitário agora usa um cliente que
depende do `this`, e a mutação volta a falhar.

### Itens NI e o teste que mantém cada um

| Itens | Teste |
|---|---|
| SEC-003 enumeração | `auth/actions.test.ts`, `rules.test.ts` |
| SEC-006 fixation, SEC-007 JWT, SEC-044 BFLA | `tests-e2e/security-surface.spec.ts` (cookie forjado contra o Auth real), `admin-mfa.spec.ts`, `admin/actions.test.ts` |
| SEC-009 replay de refresh | Config lida pela API de gestão: `refresh_token_rotation_enabled=true` (sem teste automático possível no app; é do Auth) |
| SEC-011, 013, 019, 120 preço, quantidade, moeda, overflow | `checkout/actions.test.ts`, `behaviour.test.ts` |
| SEC-012, 021 pagamento e replay de webhook | `fulfillment.test.ts`, `webhook.test.ts`, `checkout.spec.ts` (webhook assinado entregue 2 vezes; assinatura adulterada dá 400), concorrência (1 de 10) |
| SEC-018 frete | `shipping/actions.test.ts`, `checkout.spec.ts` |
| SEC-020 webhook forjado | `webhook.test.ts`, `checkout.spec.ts`, `probe-production.mjs` |
| SEC-022 carrinho | `cart.test.ts`, `state.test.ts`, `behaviour.test.ts` |
| SEC-027, 114 SQL | `filters`/`search.test.ts`, `invariants.test.ts` (sem SQL dinâmico em funções, `format` só com `%I`/`%L`) |
| SEC-029, 030, 031, 080 XSS e DOM | `invariants.test.ts`, `security-surface.spec.ts` (payload em `?q=`), `admin-security.spec.ts` (texto salvo aparece como texto) |
| SEC-032 CSRF | `feedback.spec.ts` "CSRF" |
| SEC-033 SSRF | `invariants.test.ts` (`fetch` só nos módulos com host fixo), `admin/storage.test.ts`, `pwned.test.ts` |
| SEC-036 traversal | `security-surface.spec.ts`, `admin/schemas.test.ts` |
| SEC-037, 116 desserialização e padding oracle | `cursor.test.ts` |
| SEC-041 prototype pollution | `behaviour.test.ts`, `invariants.test.ts` |
| SEC-042, 128 IDOR e notas | `receipt.test.ts`, `queries.test.ts`, `security-surface.spec.ts` (e2e), `probe-production.mjs` |
| SEC-043, 045, 046, 047, 048, 054, 056, 058, 089, 093, 099, 123, 126 dados e banco | `check-production-catalog.sql` (rodado em produção: só a violação SEC-008 antes da migração; ver abaixo), testes PGlite |
| SEC-050 shadow API | `public/assets/js/auth.js` (legado sem uso) removido; `security-surface.spec.ts` e `probe-production.mjs` exigem 404 |
| SEC-057, 086, 117, 118 dependências e cadeia | `invariants.test.ts` (lockfile só do registry com `sha512`, sem registry alternativo), `npm audit` |
| SEC-059, 060 `.env` e `.git` | `invariants.test.ts`, `security-surface.spec.ts`, `probe-production.mjs` |
| SEC-062 preview | API do Vercel: `ssoProtection = all_except_custom_domains` (previews exigem login do Vercel) |
| SEC-063, 125 debug e erros | `tests-e2e/security-surface.spec.ts` (páginas de erro sem stack), `invariants.test.ts` (sem console) |
| SEC-064 CORS | `security-surface.spec.ts`, `probe-production.mjs` |
| SEC-065, 066 HTTPS e TLS | `probe-production.mjs` (308 para HTTPS, HSTS ≥ 1 ano) |
| SEC-069 subdomain takeover | `probe-production.mjs` lê o DNS; só `www` (Vercel) e o apex existem |
| SEC-072 segmentação | `admin-mfa.spec.ts`, `admin-security.spec.ts`, PGlite (RLS por papel e `aal`) |
| SEC-074, 131 segredos | `invariants.test.ts` (variáveis públicas só do Supabase, chaves no repositório), `tests-e2e/security-surface.spec.ts` (bundles) |
| SEC-075, 121 validação | `invariants.test.ts` (toda Server Action recebe `unknown`/`FormData` e passa por schema) |
| SEC-078, 081, 087, 088 headers e terceiros | `invariants.test.ts`, `security-surface.spec.ts`, `probe-production.mjs`, `csp.test.ts` |
| SEC-079 open redirect | `invariants.test.ts`, `security-surface.spec.ts`, `probe-production.mjs` |
| SEC-082 source maps | `invariants.test.ts`, `tests-e2e/security-surface.spec.ts`, `probe-production.mjs` |
| SEC-084 Web Storage | `invariants.test.ts` (lista fechada de chaves) |
| SEC-090, 091, 092, 094, 096, 097 upload | `admin/schemas.test.ts`, `admin/storage.test.ts`, `format.test.ts`, catálogo SQL (tipos e tamanho dos buckets) |
| SEC-101, 106 CRLF | `behaviour.test.ts`, `security-surface.spec.ts` |
| SEC-102, 103, 113 cache | `security-surface.spec.ts`, `probe-production.mjs` |
| SEC-104 Host header | `security-surface.spec.ts` (X-Forwarded-Host forjado não aparece), `uri_allow_list` do Auth com o domínio real |
| SEC-107 parameter pollution | `security-surface.spec.ts`, `invariants.test.ts` (sem `getAll`) |
| SEC-109 ReDoS | `behaviour.test.ts` (entradas de 100 mil caracteres em menos de 1 s) |
| SEC-111 timing | `invariants.test.ts` (segredos nunca comparados com `===` no código) |
| SEC-112 Unicode | `behaviour.test.ts` |
| SEC-119 pipeline | `invariants.test.ts` (`permissions` só leitura, Actions por SHA, sem `pull_request_target`, segredos só no deploy da `main`); ruleset do GitHub lido pela API: sem deleção, sem force push, PR e check "Checks" obrigatórios |
| SEC-122 hash de senha | Auth com mínimo 8 (testado ao vivo), `pwned.test.ts` |
| SEC-124 logs | `invariants.test.ts` (sem console no app); eventos guardam só ids e valores |
| SEC-127, 129 cartão e links | O cartão só é digitado no Stripe; `invariants.test.ts` (CSP sem script externo) |

### Itens NV verificados pela API nesta rodada

- **Vercel (SEC-062, 067, 073):**
  - a equipe tem 1 membro, dono, com 2FA;
  - previews estão protegidos por login;
  - existe 1 token de bypass de proteção, que deve ser revisado;
  - não há configuração de firewall própria (API devolve 404);
  - a mitigação automática do Vercel desafiou as sondas em rajada (403 com `X-Vercel-Mitigated: challenge`), então a borda já reage a rajadas.
- **GitHub (SEC-119):**
  - o ruleset "main: só via PR com checks" está ativo;
  - alertas do Dependabot e secret scanning **não puderam ser ligados**: a conta usada não é admin da organização (404).
- **Supabase (SEC-061, 130):**
  - a API lista **0 backups** e PITR desligado; no plano atual não há backup diário restaurável;
  - **risco aberto:** decidir entre o plano Pro ou um `pg_dump` agendado com segredo próprio.
- **Stripe (SEC-026, 141):**
  - a conta conectada ao executor (`acct_1UZav…`, "Área restrita de Imaginne Lab") não tem webhooks nem sessões, então não é a conta de teste usada pelo site;
  - a chave restrita do site não lê webhooks (403);
  - **confirmar no painel:** o endpoint `https://www.imaginnelab.com/api/stripe/webhook/` assinando `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` e `charge.refunded`;
  - sem `charge.refunded` o reembolso não é registrado;
  - sem `expired` a reserva acaba pelo horário mesmo assim.

### Em produção (13/12)

1. **Merge e deploy.** O PR #18 foi mergeado; o deploy `dpl_2oP7ufgVu5VquikoemYsrRME1zxE` foi
   promovido logo depois da migração `20261213_store_integrity`. Antes de aplicar, a definição
   anterior de `is_admin()` foi guardada para um rollback rápido.
2. **Catálogo de produção** (`check-production-catalog.sql`): antes da migração havia 1 violação
   (SEC-008); depois, **0**. As 10 funções novas estão presentes e a constraint inclui `mfa_verify`.
3. **Chamadas diretas com a chave publicável:**
   - `reserve_stock`, `fulfill_checkout` e `note_security_event` dão 401 "Server token required";
   - `log_admin_action`, `take_order_lock` e `store_items` dão 401 por falta de permissão;
   - as 5 tabelas novas dão 401.
4. **`probe-production.mjs`:** 31 de 33 passam. Os 2 que falham são SPF e DMARC (SEC-135,
   pendente). `/assets/js/auth.js` agora dá 404.
5. **`tests-e2e`:** 18 de 18 de visitante e 12 de 12 de admin (em série), com um admin temporário
   que cadastrou e verificou TOTP real.
   - Criar, editar e apagar produto e cupom funcionou com `is_admin()` exigindo `aal2`.
   - A trilha `admin_audit` registrou ao vivo cada ação (`product_*`, `coupon_*` e `mfa_enrolled`).
   - Em paralelo, a busca de produtos falhou 1 vez porque outro teste criou um produto ao mesmo
     tempo; em série, passou.
   - A conta temporária foi apagada junto com seus fatores. Sobraram 0 contas, 0 produtos e
     0 cupons de teste, e há 2 admins.
   - O build local não tem o token do servidor, então não grava `security_events` (o banco
     recusa, como deve). Produção tem o token configurado.

### MFA opcional em produção (13/12)

1. O PR #20 foi mergeado. A migração `20261214_admin_mfa_optional` foi aplicada antes da
   promoção, e o deploy `dpl_FmGqkbUZUZDFoQc3VEpRK64WMzxa` (commit `19b2bf5`) foi promovido.
2. `check-production-catalog.sql`, já com as 3 checagens novas do SEC-008, deu **0** violações.
   `admin_mfa_required` está `false` (opcional). `authenticated` só pode atualizar
   `site_settings.maintenance_mode`.
3. Com a chave publicável, `set_admin_mfa_required` dá 401 e a coluna pode ser lida (`false`).
4. `probe-production.mjs`: 31 de 33 passam. Os mesmos 2 de antes falham: SPF e DMARC.
5. Vercel: existe 1 token `automation-bypass`, criado em 04/12 e sem nota. O repositório e o CI
   não o usam, e ele só abre os deploys de preview protegidos (o domínio próprio é público).
   Não foi removido: fica a decisão de revogá-lo em Settings → Deployment Protection se nenhuma
   ferramenta externa precisar dele.

### Ainda manual

1. ~~**DNS (SEC-135, SEC-068).**~~ **Feito (13/12)** pela API da Porkbun, depois de confirmar que o
   domínio não tem MX nem remetente no código: `TXT @ "v=spf1 -all"` e
   `TXT _dmarc "v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s"`. Eles aparecem no servidor
   autoritativo e no 8.8.8.8. `probe-production.mjs`: **33 de 33**. A chave de API pode ser apagada.
   Se um dia o domínio passar a enviar e-mail, ajuste os 2 registros antes. Ainda falta confirmar
   o 2FA da conta Porkbun.
2. **Stripe.** ~~Eventos do webhook~~ **feito (13/12):** o endpoint de teste
   `we_1Ua3x7RpQS0XuT85LDZ3pl98` tinha 4 dos 5 eventos; `charge.refunded` foi adicionado e ele
   segue `enabled`. Falta só conferir o Radar no painel.
3. **Backups do Supabase.** Precisa de decisão de plano.
4. ~~**GitHub.**~~ **Feito (13/12).** Os alertas do Dependabot, o secret scanning, a push protection e o
   private vulnerability reporting estão ativos, confirmados no painel pelo dono da conta. `npm audit`:
   0 vulnerabilidades. A política de segurança está em `SECURITY.md`. Code scanning (CodeQL) é opcional.
5. **Os 2 admins reais.** Com o MFA opcional (migração `20261214_admin_mfa_optional`), o painel
   abre só com a senha. Recomendado: cada um cadastra o autenticador em `/admin-verify` e, quando
   os dois tiverem, um deles liga a exigência em Admin → Segurança.
