# Revisão de segurança, 12/12/2026

Alvo: branch `feat/ajustes-tailine-fr-seguranca` a partir de `main` em 8c12219. Escopo: o projeto inteiro, com foco nas mudanças da branch (formulário de contato público, caixa de mensagens no admin, troca de espanhol por francês, duas migrações novas). Ambiente: Windows local, backend sintético de `tests-store` e PostgreSQL em memória (PGlite). Nenhum teste ativo foi feito contra produção, Stripe live ou o Supabase real.

Esta revisão não declara o sistema livre de falhas. Ela registra o que foi verificado, o que foi corrigido e as lacunas que continuam abertas.

## Stack confirmada no lockfile

Next 16.4.6 (App Router, `src/proxy.ts`), React 19.3.1, @supabase/ssr 0.12.7, @supabase/supabase-js 2.119.2, stripe 23.2.0, zod 4.6.7.

A versão 16.4.6 já inclui as correções dos boletins de segurança de outubro e novembro de 2026 do Next.js (16.4.1 e 16.4.5). A versão 16.5.1 já está no npm. Não atualizei, porque a mudança de minor não traz correção de segurança listada e precisa ser avaliada à parte.

## Ferramentas executadas

| Ferramenta | Resultado |
|---|---|
| `npm audit` (completo e `--omit=dev`) | 0 vulnerabilidades |
| Semgrep 1.189.0, regras `p/typescript`, `p/react`, `p/nextjs`, `p/secrets` em `src`, `supabase` e `.github` | 3 resultados e 0 erros: dois `dangerouslySetInnerHTML` em JSON-LD, que é seguro porque escapa `<` em `organizationJsonLd`, e o SEC-102 |
| Busca de padrões de segredo no histórico do Git (`sk_`, `whsec_`, `sb_secret_`, JWTs, `service_role`) | Só placeholders de teste |
| Verificadores PGlite `check-product-migration`, `check-product-colors-migration` e o novo `check-contact-french-migrations` | Todos aprovados |
| Leitura manual | Todas as Server Actions, as duas rotas de API, o proxy, a DAL, as migrações e os workflows do GitHub |

Gitleaks, Trivy, CodeQL e ZAP não foram executados.

## Achados

### SEC-101: limite por remetente do formulário de contato podia ser contornado (corrigido)

- **Onde:** `supabase/migrations/20261212_contact_messages.sql`, função `submit_contact_message`.
- **Pré-condição:** a chave publicável do Supabase é pública por desenho.
- **Problema:** a função pode ser chamada direto pela API REST do Supabase, sem passar pelo site. Nesse caso o atacante escolhe o `p_sender_hash` a cada chamada e o limite de 5 mensagens por hora por remetente deixa de valer. Restava só o teto global de 300 mensagens por dia. Isso permitia lotar a caixa do admin e bloquear o formulário para clientes reais pelo resto do dia.
- **Correção:**
  - nova tabela `public.contact_gate`, sem grants e com RLS sem policies;
  - quando ela tem uma linha, a função exige `p_token`, cujo SHA-256 precisa bater com o valor gravado;
  - o servidor envia o token a partir de `CONTACT_SUBMIT_TOKEN`, uma variável só do servidor.
- **Reteste:**
  - no PGlite, sem token e com token errado a função responde 42501, e com o token certo a mensagem é aceita;
  - testes unitários confirmam que o token só sai quando está configurado e que a recusa vira "indisponível", sem detalhes.
- **Status:** corrigido no código. A proteção só passa a valer depois de configurar o token no Vercel e no banco (veja "Pendências").

### SEC-102: tag de autenticação AES-GCM sem tamanho fixo no cursor de pedidos (corrigido)

- **Onde:** `src/lib/orders/cursor.ts`.
- **Problema:** o código não fixava `authTagLength`. A regex de entrada já garantia 16 bytes, então não havia exploração prática. É reforço de defesa em profundidade.
- **Correção:** `authTagLength: 16` na cifra e na decifra.
- **Reteste:** `cursor.test.ts` aprovado.

### SEC-103: administradores conseguiam ler o hash do remetente (corrigido)

- **Problema:** `sender_hash` é o SHA-256 do IP com um salt. Se o salt padrão fosse usado, um IPv4 poderia ser recuperado por força bruta.
- **Correção:** o grant de SELECT agora é por coluna e deixa de fora `sender_hash`. O admin continua lendo o que precisa.
- **Reteste:** no PGlite, a leitura de `sender_hash` como admin responde 42501.
- **Recomendação:** definir `CONTACT_HASH_SALT` no Vercel.

### SEC-104: teste e2e acusava o título do admin no redirecionamento (falso positivo, teste ajustado)

- **Onde:** `tests-e2e/admin.spec.ts`. Já falhava em `main` para `/admin/`.
- **Causa:** "Admin dashboard" também é o rótulo público do menu da conta, que vai para todo visitante.
- **Ajuste:** o teste agora confere o `<title>` da resposta, que é o que não pode vazar.
- **Reteste:** 14 de 14 testes de visitante aprovados.

## Controles verificados sem achado novo

- **Server Actions:**
  - todas validam a entrada com Zod;
  - as de admin chamam `getAdmin()`, que usa `auth.getUser()` mais `users.is_admin`, nunca `user_metadata`;
  - as ações de conta não enumeram e-mails (SEC-003 anterior);
  - a RLS continua sendo a autorização real.
- **Checkout:**
  - preço, subtotal e frete são recalculados no servidor;
  - a cotação da Canada Post é conferida;
  - as chaves de idempotência estão ligadas ao usuário;
  - só sessões em modo teste são aceitas.
- **Webhook Stripe:** limite de 256 KB, assinatura verificada, eventos live recusados, sem efeito colateral.
- **Comprovante PDF:** dono ou admin, com `Cache-Control: private, no-store`.
- **Proxy:**
  - `/es/` faz redirecionamento 308 para a página em inglês;
  - respostas com cookie `sb-` ficam com `private, no-store`, sem cache compartilhado de sessão.
- **Formulário de contato:**
  - schema estrito, sem caracteres de controle;
  - honeypot;
  - o IP vem de `x-real-ip` ou `x-forwarded-for`, que o Vercel sobrescreve para impedir spoofing ([documentação](https://vercel.com/docs/headers/request-headers));
  - o IP nunca é guardado, só o hash;
  - erros do banco viram códigos curtos.
- **Caixa de mensagens:**
  - a página e as ações checam o admin;
  - o id é validado como UUID e a paginação é limitada;
  - o texto é renderizado como texto pelo React;
  - os links `mailto:` e `tel:` usam valores já validados pelo banco.
- **Migração do francês:**
  - aditiva, as colunas `_es` foram mantidas;
  - grants por coluna;
  - a RPC continua `security invoker`, aceita só chaves conhecidas e verifica o admin.
- **CI:**
  - permissões mínimas;
  - actions fixadas por SHA;
  - `persist-credentials: false`;
  - nenhum `pull_request_target`;
  - o deploy exige um PR mergeado com o check aprovado.

## Lacunas e pendências

1. **Aplicar as migrações no Supabase.** As duas migrações (`20261212_product_french.sql` e `20261212_contact_messages.sql`) precisam ser aplicadas antes de promover o deploy. Sem elas, o formulário de contato responde "indisponível" e o francês cai para o inglês. O resto do site continua funcionando, porque o código foi escrito para aguentar o esquema antigo.
2. **Ativar o portão do contato (SEC-101).**
   - Gerar um token aleatório.
   - Colocá-lo em `CONTACT_SUBMIT_TOKEN` no Vercel (Production).
   - Gravar o hash dele com o `insert` comentado na migração.
   - Definir também `CONTACT_HASH_SALT`.
3. **CSP `script-src` continua aberta.** É a pendência SEC-005 de outubro. Precisa de nonces, o que muda o cache e a renderização, e deve ser testada num deploy de preview.
4. **Testes e2e de admin contra o Supabase real não rodaram.** As credenciais de `.env.e2e.local` respondem `invalid_credentials`. Os fluxos de admin foram cobertos pelo backend sintético (`tests-store`).
5. **Sem varredura dinâmica (ZAP), sem Gitleaks e sem CodeQL.**
