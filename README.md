# Vértice Financeiro Cloud • Sistema ERP & Dashboards Executivos (2026)

[![Demo Online](https://img.shields.io/badge/Demo_Online-Cloudflare_Pages-F38020?style=for-the-badge&logo=cloudflarepages&logoColor=white)](https://01-fin-dashboard-cloud.pages.dev)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17_Supabase-336791?style=for-the-badge&logo=postgresql&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Read--Only_API-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![Frontend](https://img.shields.io/badge/Frontend-HTML5_%7C_CSS3_%7C_Vanilla_JS-1E344D?style=for-the-badge)
![Chart.js](https://img.shields.io/badge/Chart.js-4.4.7-FF6384?style=for-the-badge&logo=chartdotjs&logoColor=white)
![ExcelJS](https://img.shields.io/badge/ExcelJS-4.4.0_.xlsx-217346?style=for-the-badge)
![Accessibilidade](https://img.shields.io/badge/WCAG_AA-%E2%89%A5_5.55%3A1-065F46?style=for-the-badge)
![Idiomas](https://img.shields.io/badge/i18n-PT_%7C_EN_%7C_ES_%7C_DE-26405E?style=for-the-badge)

> [!TIP]
> **Acesse a Aplicação ao Vivo (Produção):** [**https://01-fin-dashboard-cloud.pages.dev**](https://01-fin-dashboard-cloud.pages.dev)  
> Hospedada em **Cloudflare Pages** conectada ao vivo à API **FastAPI na Oracle Cloud** e ao **PostgreSQL 17 no Supabase** (com fallback automático para **Modo Demo Offline** em caso de indisponibilidade).

Plataforma demonstrativa completa de **Gestão Financeira Corporativa, Fluxo de Caixa e DRE Gerencial** construída para a empresa fictícia **Vértice Consultoria & Analytics Ltda.** (exercício fiscal de 2026, dados 100% sintéticos).

O projeto combina a ergonomia de um **ERP corporativo** (Ribbon em duas faixas, Modo Planilha + Modo Tela/Ficha sincronizados, filtros flutuantes) com **Dashboards Executivos em 4 telas focadas**, exportação nativa **OpenXML `.xlsx` estilizada**, **5 temas WCAG AA**, **4 idiomas** e **Modo Demo Offline automático**.

---

## Arquitetura 3 Camadas em Nuvem

```mermaid
flowchart LR
    subgraph CLIENT["Camada 1 • Frontend Estático (Cloudflare Pages)"]
        UI["ERP Ribbon + 4 Telas Dashboard\n5 Temas WCAG AA • PT/EN/ES/DE"]
        OFF["Fallback Offline Automático\nfallback_data.js + computeOfflineDashboard()"]
        XLSX["Exportação Nativa .xlsx\nExcelJS 4.4.0 (2 Abas DRE + Fórmulas)"]
    end

    subgraph API["Camada 2 • API REST Read-Only (Oracle Cloud)"]
        FAST["FastAPI + Uvicorn (systemd)\n8 Endpoints GET • Pydantic • Rate Limit"]
    end

    subgraph DB["Camada 3 • Banco Relacional (Supabase PostgreSQL 17)"]
        SCHEMA["Schema Isolado: demo_financeiro\n3 Tabelas • 3 Views (security_invoker)\nTrigger • 7 Índices • RLS Somente Leitura"]
    end

    UI -->|"GET JSON via HTTPS (timeout 3.5s)"| FAST
    UI -.->|"Fallback instantâneo se API offline / file://"| OFF
    UI --> XLSX
    FAST -->|"Supavisor Pooler TLS :6543"| SCHEMA
```

---

## Principais Funcionalidades

### 1. Interface ERP Produtiva (Estilo Desktop na Web)
- **Ribbon em 2 faixas com modo retrato/recolhível**: abas de módulos (`Início`, `Lançamentos`, `Contas Bancárias`, `Categorias & DRE`, `Dashboards`), botões de exibição, navegação de registros, ações rápidas e relógios internacionais configuráveis (`24H`/`12H` — Goiânia, Zurique, New York).
- **Modo Planilha + Modo Tela / Ficha sincronizados**:
  - Na **Planilha**, cabeçalho fixo (`sticky`), ordenação por qualquer coluna e clique direto em células de Status, Conta Bancária, Categoria ou Centro de Custo para filtrar instantaneamente;
  - Na **Tela / Ficha** (aberta por duplo clique, botão ou tecla `Enter`), cartões de diagnóstico detalhados com barra de navegação em linha única (`Primeiro`, `Anterior`, contador, `Próximo`, `Último`, seletor direto) e atalhos cruzados (*"Ver Lançamentos"*).
- **Janela Flutuante de Filtros Arrastável**: filtros avançados em popover móvel para maximizar a área útil da tabela e dos gráficos em notebooks (`1366×768`) e tablets, além de botão **Limpar Filtros** visível na barra principal.

### 2. Dashboards Executivos em 4 Telas Dinâmicas + Modo Apresentação
Dividido em subtelas intuitivas sem rolagem excessiva (navegáveis por clique ou teclas `1`–`4`), além do botão **Apresentação** que recolhe a Ribbon para tela cheia:
1. **Visão Geral (`1`)**: KPIs estratégicos (Receita Bruta, Despesas & Impostos, Lucro Líquido/EBITDA, Saldo Bancário Atual vs Projetado) e gráfico misto de **Fluxo de Caixa Mensal & Saldo Acumulado** (12 meses) com *drill-down* ao clicar em qualquer mês.
2. **Custos & Centros (`2`)**: KPIs de Custos Diretos, Despesas Operacionais e Carga Tributária + rosca de **Despesas por Categoria** + comparativo **Receitas vs Despesas por Centro de Custo**.
3. **Tesouraria & Pendências (`3`)**: Saldos bancários (Inicial `01/01`, Atual, Projetado) + painel interativo de **Títulos em Atraso & A Vencer** (clique para abrir a Ficha detalhada do lançamento).
4. **DRE Gerencial (`4`)**: Margens (Bruta, EBITDA, Líquida) e tabela hierárquica da DRE com grupos expansíveis/recolhíveis, barras de **Análise Vertical (`AV %`)** e auditoria por categoria com 1 clique.
- **Alternância instantânea de Regime Contábil**: **Regime de Caixa** (`status = 'PAGO'`) vs **Competência** (todos os títulos do período).

### 3. Exportação Profissional em Excel (`.xlsx`) e CSV
- Substituição completa de HTML `.xls` por **workbooks nativos OpenXML `.xlsx`** gerados localmente via **ExcelJS 4.4.0** (funciona tanto online quanto offline):
  - Banner institucional (`#1E344D`) e subtítulo com timestamp, total de registros e filtros/regime ativos;
  - Cabeçalho congelado (`ySplit: 4`), AutoFilter nativo e ajuste automático de largura das colunas;
  - Formatos reais do Excel: moeda BRL (`"R$ "#,##0.00`), inteiros, datas UTC e percentuais (`0.00%`);
  - Zebra alternada, cores semânticas por tipo/status e **fórmulas nativas** (`=SUM`, `=SUMIF`) nos blocos de totalização;
  - Na exportação da **DRE Gerencial**, gera workbook executivo em **2 abas** (`DRE Gerencial` + `Fluxo Mensal 2026`).

### 4. Acessibilidade, Multilinguismo e Resiliência Offline
- **5 Temas calibrados para contraste WCAG AA** (mínimo medido de `5.55:1` entre os temas concretos): *Azul Corporativo* (Safira & Névoa Nórdica), *Escuro Moderno*, *Claro Suave*, *Cinza Chumbo* e *Seguir Sistema*.
- **4 Idiomas completos em tempo real**: Português (`pt`), Inglês (`en`), Espanhol (`es`) e Alemão (`de`) com **277 chaves** e 100% de paridade entre textos, formatos regionais e tooltips explicativos.
- **Modo Demo Offline automático**: se a API FastAPI estiver indisponível ou o usuário abrir [`frontend/index.html`](frontend/index.html) direto do disco (`file://`), o sistema carrega o snapshot espelhado ([`frontend/js/fallback_data.js`](frontend/js/fallback_data.js) / [`frontend/data/fallback_2026.json`](frontend/data/fallback_2026.json)) e recalcula KPIs, fluxos, DRE e gráficos localmente com exatidão matemática.

---

## Modelagem do Banco de Dados (`demo_financeiro`)

Todos os objetos residem em um **schema isolado** (`demo_financeiro`), mantendo zero acoplamento com o schema `public`:

- **3 Tabelas Relacionais**: `contas_bancarias` (3 contas), `categorias_financeiras` (14 categorias mapeadas na DRE), `lancamentos_financeiros` (238 movimentações distribuídas ao longo dos 12 meses de 2026 — 219 `PAGO`, 16 `PENDENTE`, 3 `ATRASADO`).
- **Integridade no Banco**: `ON DELETE RESTRICT` nas FKs, `CHECK (valor > 0)`, **Trigger** `trg_validar_tipo_lancamento` impedindo divergência de tipo entre lançamento e categoria, e **7 índices** de performance.
- **3 Views Analíticas (`security_invoker = true`)**: `vw_saldos_bancarios`, `vw_fluxo_mensal`, `vw_dre_gerencial`.

Consulte a documentação detalhada da modelagem:
- [Dicionário de Dados & Diagramas Mermaid](database/modelagem/MODELAGEM_BANCO_DE_DADOS.md)
- [Visualizador Interativo ERD (HTML standalone)](database/modelagem/visualizador_erd_vertice.html)
- [Arquivo ERD Editor v3](database/modelagem/Vertice_Financeiro_V01.erd.json)

---

## Endpoints da API FastAPI (Somente Leitura)

Todos os endpoints são exclusivamente `GET`, validados com **Pydantic** e protegidos por consultas SQL parametrizadas:

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Status da API e conectividade ativa com `demo_financeiro` |
| `GET` | `/api/v1/meta` | Catálogos base (contas, categorias DRE e centros de custo) |
| `GET` | `/api/v1/contas` | Saldos iniciais, entradas/saídas pagas, saldo atual e projetado |
| `GET` | `/api/v1/lancamentos` | Listagem paginada e filtrável (período, tipo, status, conta, categoria, busca, ordenação) |
| `GET` | `/api/v1/dashboard/resumo` | KPIs consolidados, carga tributária, margens e títulos em aberto |
| `GET` | `/api/v1/dashboard/fluxo-mensal` | Série mensal de 12 meses com curva de saldo realizado e projetado |
| `GET` | `/api/v1/dashboard/dre` | DRE Gerencial hierárquica completa com Análise Vertical (`%`) |
| `GET` | `/api/v1/dashboard/categorias` | Totais agregados por categoria e por centro de custo |

---

## Segurança & Arquitetura Zero-Trust

- **Somente Leitura em Todas as Camadas**: a API não expõe rotas `POST`, `PUT`, `PATCH` ou `DELETE`.
- **RLS + `FORCE ROW LEVEL SECURITY`**: ativados nas 3 tabelas do schema `demo_financeiro`, com políticas exclusivas de `SELECT`.
- **Supavisor Pooler TLS (`:6543`)**: credenciais isoladas em `backend/.env` (bloqueado pelo `.gitignore`) e qualificação explícita `demo_financeiro.*` em todas as queries.
- **Endurecimento HTTP & Servico**: Rate limiting por IP (`120 req/min` configurável), cabeçalhos `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` e `Referrer-Policy`, CORS restrito por origem e template `systemd` com `NoNewPrivileges=true` e `ProtectSystem=strict`.

---

## Estrutura do Projeto

```text
01_fin_dashboard_cloud/
├── backend/
│   ├── .env.example                     # Modelo seguro de variáveis de ambiente
│   ├── config.py                        # Leitura de configuração DB/CORS/RateLimit
│   ├── database.py                      # ThreadedConnectionPool + health check
│   ├── main.py                          # Aplicação FastAPI + 8 endpoints GET + middleware
│   ├── schemas.py                       # Contratos Pydantic de resposta
│   └── requirements.txt                 # Dependências Python enxutas
├── database/
│   ├── schema_and_seed.sql              # DDL idempotente + RLS + Trigger + Views + Seed 2026
│   ├── apply_schema.py                  # Aplicador e auditor automático do schema
│   ├── export_fallback.py               # Gerador do snapshot offline (JSON + JS)
│   └── modelagem/                       # ERD JSON, visualizador HTML e dicionário MD
├── frontend/
│   ├── index.html                       # Interface ERP + 4 Telas de Dashboards
│   ├── css/                             # tokens.css (5 temas), app.css, dashboard.css
│   ├── data/fallback_2026.json          # Snapshot offline JSON
│   └── js/                              # config, i18n, excel-export, app, dashboard, vendor/
├── deploy/
│   ├── vertice-financeiro-api.service   # Unit systemd endurecido para Oracle Cloud VM
│   └── nginx_vertice_api.conf.example   # Proxy reverso HTTPS Nginx + Certbot
├── docs/
│   └── DEPLOY_CLOUD.md                  # Guia passo a passo (Supabase + Oracle + Cloudflare + GitHub)
├── iniciar_local.bat                    # Inicializador rápido Windows (API 8002 + Web 5500)
├── LICENSE                              # Licença MIT
└── README.md
```

---

## Execução Local em 3 Passos

### Pré-requisitos
- Python `3.10+` instalado (não requer Node.js nem build tools para o frontend).

### Passo a Passo
1. **Configure o ambiente Python do Backend**:
   ```bash
   cd backend
   python -m venv .venv
   # Linux/macOS: source .venv/bin/activate | Windows: .venv\Scripts\activate
   pip install -r requirements.txt
   cp .env.example .env   # preencha com seu PostgreSQL/Supabase (ou rode apenas o frontend em Modo Demo Offline)
   ```
2. **Aplique o schema e seed (opcional se já aplicou no Supabase)**:
   ```bash
   python database/apply_schema.py
   ```
3. **Inicie Backend + Frontend**:
   - **No Windows**: execute [`iniciar_local.bat`](iniciar_local.bat) (sobe FastAPI na porta `8002`, servidor estático na porta `5500` e abre `http://127.0.0.1:5500`).
   - **Manual (Linux/macOS/Windows)**:
     ```bash
     # Terminal 1 (Backend):
     cd backend && uvicorn main:app --host 127.0.0.1 --port 8002
     # Terminal 2 (Frontend):
     cd frontend && python -m http.server 5500 --bind 127.0.0.1
     ```

Para publicar em produção na nuvem gratuita (**Oracle Cloud + Cloudflare Pages + GitHub**), siga o guia completo em [`docs/DEPLOY_CLOUD.md`](docs/DEPLOY_CLOUD.md).

---

## Licença

Distribuído sob a licença **MIT**. Consulte [`LICENSE`](LICENSE) para mais detalhes.
