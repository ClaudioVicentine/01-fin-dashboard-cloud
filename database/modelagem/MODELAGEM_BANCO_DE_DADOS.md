# Modelagem Visual & Dicionário de Dados — Vértice Financeiro (`demo_financeiro`)

Documentação arquitetural do banco de dados **PostgreSQL 17 (Supabase)** da empresa demonstrativa **Vértice Consultoria & Analytics Ltda.** (exercício fictício de 2026), hospedado no schema isolado `demo_financeiro`.

> [!NOTE]
> Para explorar o diagrama interativamente (com arraste de tabelas, zoom, inspetor de colunas e exportação em `.svg`), abra [visualizador_erd_vertice.html](file:///D:/02Portfolio_2027/01_fin_dashboard_cloud/database/modelagem/visualizador_erd_vertice.html) no navegador ou [Vertice_Financeiro_V01.erd.json](file:///D:/02Portfolio_2027/01_fin_dashboard_cloud/database/modelagem/Vertice_Financeiro_V01.erd.json) na extensão **ERD Editor** do VS Code.

---

## 1. Diagrama Entidade-Relacionamento (ERD)

```mermaid
erDiagram
    CONTAS_BANCARIAS {
        bigint id PK "Identity (Auto)"
        varchar_20 codigo UK "ITAU-MOV | BTG-RES | INTER-REC"
        varchar_100 nome "Nome amigável da conta"
        varchar_80 instituicao "Instituição financeira"
        varchar_30 tipo_conta "CORRENTE | INVESTIMENTO | PAGAMENTOS"
        varchar_20 agencia "Nullable"
        varchar_30 numero_conta "Nullable"
        char_3 moeda "Default BRL"
        numeric_14_2 saldo_inicial "Abertura em 01/01/2026"
        date data_saldo_inicial "Default 2026-01-01"
        varchar_7 cor_hex "Cor UI"
        boolean ativo "Default TRUE"
        timestamptz created_at "UTC"
    }

    CATEGORIAS_FINANCEIRAS {
        bigint id PK "Identity (Auto)"
        varchar_20 codigo UK "Ex: REC-RET, IMP-ISS, DES-PES"
        varchar_100 nome "Nome da categoria"
        varchar_15 tipo "RECEITA | DESPESA"
        varchar_40 grupo_dre "Grupo estrutural DRE"
        varchar_15 classificacao_custo "RECEITA | FIXO | VARIAVEL | TRIBUTARIO | FINANCEIRO"
        varchar_7 cor_hex "Cor UI"
        smallint ordem_dre "Ordenação DRE"
        boolean ativo "Default TRUE"
        timestamptz created_at "UTC"
    }

    LANCAMENTOS_FINANCEIROS {
        bigint id PK "Identity (Auto)"
        bigint conta_id FK "ON DELETE RESTRICT"
        bigint categoria_id FK "ON DELETE RESTRICT"
        varchar_15 tipo "Validado por Trigger vs Categoria"
        varchar_180 descricao "Histórico do lançamento"
        varchar_120 contraparte "Cliente / Fornecedor / Órgão"
        varchar_60 centro_custo "Área / Unidade de Negócio"
        date competencia "YYYY-MM-01"
        date data_vencimento "Data prevista"
        date data_pagamento "NULL se PENDENTE ou ATRASADO"
        numeric_14_2 valor "CHECK valor > 0"
        varchar_15 status "PAGO | PENDENTE | ATRASADO"
        varchar_25 forma_pagamento "PIX | TED | BOLETO | DEBITO_AUTO | CARTAO_CORP | RENDIMENTO"
        varchar_40 documento_ref "NF / DARF / Comprovante"
        text observacao "Nullable"
        timestamptz created_at "UTC"
    }

    CONTAS_BANCARIAS ||--o{ LANCAMENTOS_FINANCEIROS : "conta_id (1:N)"
    CATEGORIAS_FINANCEIRAS ||--o{ LANCAMENTOS_FINANCEIROS : "categoria_id (1:N)"
```

---

## 2. Fluxo de Dados: Tabelas → Views Analíticas → API FastAPI

```mermaid
flowchart LR
    subgraph DB["PostgreSQL 17 • Schema demo_financeiro"]
        direction TB
        T1["contas_bancarias (3)"]
        T2["categorias_financeiras (14)"]
        T3["lancamentos_financeiros (238)\n+ Trigger trg_validar_tipo_lancamento\n+ 7 Índices"]
        T1 -->|"1:N (RESTRICT)"| T3
        T2 -->|"1:N (RESTRICT)"| T3

        V1["vw_saldos_bancarios\n(security_invoker)"]
        V2["vw_fluxo_mensal\n(security_invoker)"]
        V3["vw_dre_gerencial\n(security_invoker)"]

        T1 -.-> V1
        T3 -.-> V1
        T1 -.-> V2
        T2 -.-> V2
        T3 -.-> V2
        T2 -.-> V3
        T3 -.-> V3
    end

    subgraph API["Backend FastAPI (Zero-Trust / Somente Leitura)"]
        direction TB
        E1["GET /api/v1/contas"]
        E2["GET /api/v1/dashboard/fluxo-mensal"]
        E3["GET /api/v1/dashboard/dre"]
        E4["GET /api/v1/dashboard/resumo"]
        E5["GET /api/v1/dashboard/categorias"]
        E6["GET /api/v1/lancamentos"]
    end

    V1 --> E1
    V1 --> E4
    V2 --> E2
    V3 --> E3
    T3 --> E4
    T3 --> E5
    T3 --> E6
```

---

## 3. Dicionário de Dados

### 3.1 `demo_financeiro.contas_bancarias` (3 registros)
Armazena as instituições financeiras e o saldo inicial de abertura do exercício (`01/01/2026`), permitindo reconciliação exata entre saldo inicial, fluxo realizado e saldo projetado.

| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `GENERATED ALWAYS AS IDENTITY` | Identificador único autoincremental |
| `codigo` | `VARCHAR(20)` | `UNIQUE`, `NOT NULL` | Código curto (`ITAU-MOV`, `BTG-RES`, `INTER-REC`) |
| `nome` | `VARCHAR(100)` | `NOT NULL` | Nome amigável da conta bancária |
| `instituicao` | `VARCHAR(80)` | `NOT NULL` | Banco ou instituição financeira |
| `tipo_conta` | `VARCHAR(30)` | `NOT NULL`, `CHECK` | `CORRENTE`, `INVESTIMENTO` ou `PAGAMENTOS` |
| `agencia` | `VARCHAR(20)` | `NULL` | Número da agência |
| `numero_conta` | `VARCHAR(30)` | `NULL` | Número da conta com dígito |
| `moeda` | `CHAR(3)` | `NOT NULL`, `DEFAULT 'BRL'` | Código ISO da moeda |
| `saldo_inicial` | `NUMERIC(14,2)` | `NOT NULL`, `DEFAULT 0.00` | Saldo de abertura em `01/01/2026` |
| `data_saldo_inicial` | `DATE` | `NOT NULL`, `DEFAULT '2026-01-01'` | Data-base do saldo inicial |
| `cor_hex` | `VARCHAR(7)` | `NOT NULL`, `DEFAULT '#38BDF8'` | Cor hexadecimal para gráficos e cards |
| `ativo` | `BOOLEAN` | `NOT NULL`, `DEFAULT TRUE` | Indica se a conta está ativa |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT UTC NOW()` | Data/hora de criação do registro |

---

### 3.2 `demo_financeiro.categorias_financeiras` (14 registros)
Plano de contas gerencial com vínculo direto aos blocos da Demonstração do Resultado do Exercício (DRE).

| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `GENERATED ALWAYS AS IDENTITY` | Identificador único autoincremental |
| `codigo` | `VARCHAR(20)` | `UNIQUE`, `NOT NULL` | Código do plano de contas (ex.: `REC-RET`, `IMP-ISS`) |
| `nome` | `VARCHAR(100)` | `NOT NULL` | Nome da categoria financeira |
| `tipo` | `VARCHAR(15)` | `NOT NULL`, `CHECK` | `RECEITA` ou `DESPESA` |
| `grupo_dre` | `VARCHAR(40)` | `NOT NULL`, `CHECK` | `RECEITA_OPERACIONAL`, `IMPOSTOS_SOBRE_RECEITA`, `CUSTO_DIRETO`, `DESPESA_OPERACIONAL` ou `RESULTADO_FINANCEIRO` |
| `classificacao_custo` | `VARCHAR(15)` | `NOT NULL`, `CHECK` | `RECEITA`, `FIXO`, `VARIAVEL`, `TRIBUTARIO` ou `FINANCEIRO` |
| `cor_hex` | `VARCHAR(7)` | `NOT NULL`, `DEFAULT '#6366F1'` | Cor hexadecimal para gráficos |
| `ordem_dre` | `SMALLINT` | `NOT NULL`, `DEFAULT 10` | Ordem de exibição vertical na DRE |
| `ativo` | `BOOLEAN` | `NOT NULL`, `DEFAULT TRUE` | Indica se a categoria está ativa |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT UTC NOW()` | Data/hora de criação do registro |

---

### 3.3 `demo_financeiro.lancamentos_financeiros` (238 registros)
Tabela fato central contendo 12 meses de movimentações de 2026 (data de referência `02/12/2026`).

| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `GENERATED ALWAYS AS IDENTITY` | Identificador único autoincremental |
| `conta_id` | `BIGINT` | `FK → contas_bancarias(id)`, `NOT NULL` | Conta bancária vinculada (`ON DELETE RESTRICT`) |
| `categoria_id` | `BIGINT` | `FK → categorias_financeiras(id)`, `NOT NULL` | Categoria gerencial vinculada (`ON DELETE RESTRICT`) |
| `tipo` | `VARCHAR(15)` | `NOT NULL`, `CHECK`, `TRIGGER` | `RECEITA` ou `DESPESA` (validado contra a categoria) |
| `descricao` | `VARCHAR(180)` | `NOT NULL` | Descrição detalhada da movimentação |
| `contraparte` | `VARCHAR(120)` | `NOT NULL` | Cliente, fornecedor ou órgão público (fictícios) |
| `centro_custo` | `VARCHAR(60)` | `NOT NULL`, `DEFAULT 'Corporativo'` | Área de negócio responsável |
| `competencia` | `DATE` | `NOT NULL` | Mês de competência contábil (`YYYY-MM-01`) |
| `data_vencimento` | `DATE` | `NOT NULL` | Data prevista para liquidação |
| `data_pagamento` | `DATE` | `NULL` | Data efetiva do pagamento/recebimento (`NULL` se aberto) |
| `valor` | `NUMERIC(14,2)` | `NOT NULL`, `CHECK (valor > 0)` | Valor financeiro estritamente positivo |
| `status` | `VARCHAR(15)` | `NOT NULL`, `CHECK` | `PAGO`, `PENDENTE` ou `ATRASADO` |
| `forma_pagamento` | `VARCHAR(25)` | `NOT NULL`, `CHECK` | `PIX`, `TED`, `BOLETO`, `DEBITO_AUTO`, `CARTAO_CORP` ou `RENDIMENTO` |
| `documento_ref` | `VARCHAR(40)` | `NULL` | Número de NF, DARF ou referência bancária |
| `observacao` | `TEXT` | `NULL` | Observações livres |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT UTC NOW()` | Data/hora de criação do registro |

---

## 4. Views Analíticas (`WITH (security_invoker = true)`)

1. **`demo_financeiro.vw_saldos_bancarios`**: agrega por conta bancária `saldo_inicial`, `total_entradas_pagas`, `total_saidas_pagas`, `saldo_atual`, `entradas_previstas`, `saidas_previstas` e `saldo_projetado`.
2. **`demo_financeiro.vw_fluxo_mensal`**: gera os 12 meses de 2026 via `generate_series` e calcula `receitas_pagas`, `despesas_pagas`, `impostos_pagos`, `resultado_realizado`, `saldo_acumulado_realizado`, `receitas_previstas`, `despesas_previstas`, `resultado_projetado` e `saldo_acumulado_projetado` usando `SUM(...) OVER (ORDER BY competencia)`.
3. **`demo_financeiro.vw_dre_gerencial`**: consolida os lançamentos por competência e categoria em duas métricas paralelas (`valor_realizado` para Caixa e `valor_competencia` para Competência).

---

## 5. Integridade, Índices e Segurança

- **Integridade Lógica por Trigger e Constraint:**
  - `ck_lancamento_pagamento_status`: garante que todo lançamento `PAGO` tenha `data_pagamento` preenchida e todo `PENDENTE`/`ATRASADO` tenha `data_pagamento IS NULL`.
  - `trg_validar_tipo_lancamento` (`fn_validar_tipo_lancamento()`): impede inserir ou atualizar um lançamento com `tipo` diferente do `tipo` definido na categoria referenciada.
- **7 Índices B-Tree dedicados em `lancamentos_financeiros`:**
  - `idx_lanc_competencia`, `idx_lanc_conta_status`, `idx_lanc_categoria`, `idx_lanc_tipo_status`, `idx_lanc_data_venc`, `idx_lanc_data_pag`, `idx_lanc_centro_custo`.
- **Blindagem RLS (Row-Level Security):**
  - `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY` ativados nas 3 tabelas.
  - Políticas `FOR SELECT` liberadas para `anon` e `authenticated` apenas para fins de demonstração, com `REVOKE INSERT, UPDATE, DELETE, TRUNCATE` explícito.
  - Em produção no portfólio, o Frontend conversa exclusivamente com o Backend FastAPI (Oracle Cloud), mantendo credenciais PostgreSQL 100% isoladas fora do cliente.
