# Orcafacil MVP

MVP tecnico de um SaaS de orcamentacao para construcao civil focado em licitacoes publicas.

## Stack

- Next.js 16 + App Router
- TypeScript
- Tailwind CSS
- shadcn/ui style components
- Supabase Auth + Storage
- PostgreSQL com migrations SQL

## Escopo entregue

- autenticacao com e-mail e senha
- dashboard inicial
- CRUD de obras
- CRUD de itens orcamentarios
- tela de composicoes de custo
- calculo basico de subtotal, BDI e total
- curva ABC simples
- upload simples de PDF do edital

## Arquitetura

- `src/app`: rotas, layouts e server actions
- `src/components`: shell da aplicacao e componentes de UI
- `src/lib`: helpers de Supabase, formatacao, calculos e queries
- `src/types`: tipos de dominio
- `supabase/migrations`: schema inicial do banco

## Banco de dados

A migration inicial cria:

- `profiles`
- `works`
- `budget_items`
- `cost_compositions`
- `composition_inputs`
- `suppliers`
- `supplier_quotes`
- `bid_documents`
- bucket de storage `bid-documents`
- RLS e policies basicas por usuario autenticado

## Setup local

### 1. Variaveis de ambiente

Crie `frontend/.env.local` com base em `frontend/.env.example`.

Exemplo:

```env
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

### 2. Supabase local

Com a CLI do Supabase instalada:

```bash
supabase start
supabase db reset
```

Se preferir usar um projeto remoto, aplique a migration com:

```bash
supabase db push
```

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

A aplicacao ficara disponivel em `http://localhost:3000`.

## Validacao feita

```bash
npm run lint
npm run build
```

## Fluxo principal do MVP

1. criar conta ou entrar
2. cadastrar uma obra
3. configurar percentuais de BDI
4. adicionar itens orcamentarios
5. montar composicoes de custo e vincular aos itens
6. consultar subtotal, BDI, total e curva ABC
7. enviar PDF do edital

## Observacoes

- o upload do edital salva o PDF no Supabase Storage
- a extracao avancada do PDF ainda nao foi implementada
- fornecedores e cotacoes ja existem no schema para a proxima etapa, mas ainda nao possuem tela dedicada neste MVP
