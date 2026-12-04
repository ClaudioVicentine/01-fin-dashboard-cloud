-- ============================================================================
-- VÉRTICE CONSULTORIA & ANALYTICS LTDA. — DASHBOARD FINANCEIRO CLOUD
-- Script Idempotente de Schema Isolado, Segurança (RLS), Views e Seed (2026)
-- Banco: PostgreSQL 17 (Supabase) | Schema Dedicado: demo_financeiro
-- Aviso: Todos os dados, CNPJs, contas e contrapartes são 100% fictícios.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. CRIAÇÃO LIMPA E ISOLADA DO SCHEMA (SEM INTERFERIR NO SCHEMA public)
-- ----------------------------------------------------------------------------
DROP SCHEMA IF EXISTS demo_financeiro CASCADE;
CREATE SCHEMA demo_financeiro;

COMMENT ON SCHEMA demo_financeiro IS
    'Schema isolado de demonstração do portfólio financeiro (Vértice Consultoria & Analytics Ltda. - Exercício 2026).';

-- ----------------------------------------------------------------------------
-- 2. TABELA 1: CONTAS BANCÁRIAS
-- ----------------------------------------------------------------------------
CREATE TABLE demo_financeiro.contas_bancarias (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo             VARCHAR(20) NOT NULL UNIQUE,
    nome               VARCHAR(100) NOT NULL,
    instituicao        VARCHAR(80) NOT NULL,
    tipo_conta         VARCHAR(30) NOT NULL
                       CHECK (tipo_conta IN ('CORRENTE', 'INVESTIMENTO', 'PAGAMENTOS')),
    agencia            VARCHAR(20),
    numero_conta       VARCHAR(30),
    moeda              CHAR(3) NOT NULL DEFAULT 'BRL',
    saldo_inicial      NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    data_saldo_inicial DATE NOT NULL DEFAULT DATE '2026-01-01',
    cor_hex            VARCHAR(7) NOT NULL DEFAULT '#38BDF8',
    ativo              BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

COMMENT ON TABLE demo_financeiro.contas_bancarias IS
    'Contas bancárias corporativas e saldos iniciais de abertura do exercício de 2026.';

-- ----------------------------------------------------------------------------
-- 3. TABELA 2: CATEGORIAS FINANCEIRAS E ESTRUTURA DE DRE
-- ----------------------------------------------------------------------------
CREATE TABLE demo_financeiro.categorias_financeiras (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo              VARCHAR(20) NOT NULL UNIQUE,
    nome                VARCHAR(100) NOT NULL,
    tipo                VARCHAR(15) NOT NULL CHECK (tipo IN ('RECEITA', 'DESPESA')),
    grupo_dre           VARCHAR(40) NOT NULL
                        CHECK (grupo_dre IN (
                            'RECEITA_OPERACIONAL',
                            'IMPOSTOS_SOBRE_RECEITA',
                            'CUSTO_DIRETO',
                            'DESPESA_OPERACIONAL',
                            'RESULTADO_FINANCEIRO'
                        )),
    classificacao_custo VARCHAR(15) NOT NULL
                        CHECK (classificacao_custo IN ('RECEITA', 'FIXO', 'VARIAVEL', 'TRIBUTARIO', 'FINANCEIRO')),
    cor_hex             VARCHAR(7) NOT NULL DEFAULT '#6366F1',
    ordem_dre           SMALLINT NOT NULL DEFAULT 10,
    ativo               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

COMMENT ON TABLE demo_financeiro.categorias_financeiras IS
    'Plano de contas gerencial com mapeamento direto para os grupos da DRE.';

-- ----------------------------------------------------------------------------
-- 4. TABELA 3: LANÇAMENTOS FINANCEIROS
-- ----------------------------------------------------------------------------
CREATE TABLE demo_financeiro.lancamentos_financeiros (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    conta_id        BIGINT NOT NULL REFERENCES demo_financeiro.contas_bancarias(id) ON DELETE RESTRICT,
    categoria_id    BIGINT NOT NULL REFERENCES demo_financeiro.categorias_financeiras(id) ON DELETE RESTRICT,
    tipo            VARCHAR(15) NOT NULL CHECK (tipo IN ('RECEITA', 'DESPESA')),
    descricao       VARCHAR(180) NOT NULL,
    contraparte     VARCHAR(120) NOT NULL,
    centro_custo    VARCHAR(60) NOT NULL DEFAULT 'Corporativo',
    competencia     DATE NOT NULL,
    data_vencimento DATE NOT NULL,
    data_pagamento  DATE,
    valor           NUMERIC(14, 2) NOT NULL CHECK (valor > 0),
    status          VARCHAR(15) NOT NULL CHECK (status IN ('PAGO', 'PENDENTE', 'ATRASADO')),
    forma_pagamento VARCHAR(25) NOT NULL
                    CHECK (forma_pagamento IN ('PIX', 'TED', 'BOLETO', 'DEBITO_AUTO', 'CARTAO_CORP', 'RENDIMENTO')),
    documento_ref   VARCHAR(40),
    observacao      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    CONSTRAINT ck_lancamento_pagamento_status CHECK (
        (status = 'PAGO' AND data_pagamento IS NOT NULL)
        OR (status IN ('PENDENTE', 'ATRASADO') AND data_pagamento IS NULL)
    )
);

COMMENT ON TABLE demo_financeiro.lancamentos_financeiros IS
    'Movimentações financeiras (receitas, custos, impostos, despesas operacionais e rendimentos) de 2026.';

-- Índices de performance para consultas analíticas e paginação
CREATE INDEX idx_lanc_competencia ON demo_financeiro.lancamentos_financeiros (competencia);
CREATE INDEX idx_lanc_conta_status ON demo_financeiro.lancamentos_financeiros (conta_id, status);
CREATE INDEX idx_lanc_categoria ON demo_financeiro.lancamentos_financeiros (categoria_id);
CREATE INDEX idx_lanc_tipo_status ON demo_financeiro.lancamentos_financeiros (tipo, status);
CREATE INDEX idx_lanc_data_venc ON demo_financeiro.lancamentos_financeiros (data_vencimento);
CREATE INDEX idx_lanc_data_pag ON demo_financeiro.lancamentos_financeiros (data_pagamento);
CREATE INDEX idx_lanc_centro_custo ON demo_financeiro.lancamentos_financeiros (centro_custo);

-- Trigger de integridade garantindo que tipo do lançamento == tipo da categoria
CREATE OR REPLACE FUNCTION demo_financeiro.fn_validar_tipo_lancamento()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_tipo_categoria VARCHAR(15);
BEGIN
    SELECT c.tipo
      INTO v_tipo_categoria
      FROM demo_financeiro.categorias_financeiras c
     WHERE c.id = NEW.categoria_id;

    IF v_tipo_categoria IS NULL THEN
        RAISE EXCEPTION 'Categoria financeira % não encontrada.', NEW.categoria_id;
    END IF;

    IF NEW.tipo <> v_tipo_categoria THEN
        RAISE EXCEPTION 'Tipo do lançamento (%) diverge do tipo da categoria % (%).',
            NEW.tipo, NEW.categoria_id, v_tipo_categoria;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validar_tipo_lancamento
BEFORE INSERT OR UPDATE ON demo_financeiro.lancamentos_financeiros
FOR EACH ROW
EXECUTE FUNCTION demo_financeiro.fn_validar_tipo_lancamento();

-- ----------------------------------------------------------------------------
-- 5. VIEWS ANALÍTICAS (SECURITY INVOKER)
-- ----------------------------------------------------------------------------

-- View 1: Saldos atuais e projetados por conta bancária
CREATE OR REPLACE VIEW demo_financeiro.vw_saldos_bancarios
WITH (security_invoker = true) AS
SELECT
    c.id,
    c.codigo,
    c.nome,
    c.instituicao,
    c.tipo_conta,
    c.agencia,
    c.numero_conta,
    c.moeda,
    c.cor_hex,
    c.ativo,
    c.saldo_inicial::NUMERIC(14, 2) AS saldo_inicial,
    COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' AND l.status = 'PAGO' THEN l.valor ELSE 0 END), 0.00)::NUMERIC(14, 2) AS total_entradas_pagas,
    COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND l.status = 'PAGO' THEN l.valor ELSE 0 END), 0.00)::NUMERIC(14, 2) AS total_saidas_pagas,
    (
        c.saldo_inicial
        + COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' AND l.status = 'PAGO' THEN l.valor ELSE 0 END), 0.00)
        - COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND l.status = 'PAGO' THEN l.valor ELSE 0 END), 0.00)
    )::NUMERIC(14, 2) AS saldo_atual,
    COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' AND l.status IN ('PENDENTE', 'ATRASADO') THEN l.valor ELSE 0 END), 0.00)::NUMERIC(14, 2) AS entradas_previstas,
    COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND l.status IN ('PENDENTE', 'ATRASADO') THEN l.valor ELSE 0 END), 0.00)::NUMERIC(14, 2) AS saidas_previstas,
    (
        c.saldo_inicial
        + COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' THEN l.valor ELSE 0 END), 0.00)
        - COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' THEN l.valor ELSE 0 END), 0.00)
    )::NUMERIC(14, 2) AS saldo_projetado
FROM demo_financeiro.contas_bancarias c
LEFT JOIN demo_financeiro.lancamentos_financeiros l
       ON l.conta_id = c.id
GROUP BY
    c.id, c.codigo, c.nome, c.instituicao, c.tipo_conta,
    c.agencia, c.numero_conta, c.moeda, c.cor_hex, c.ativo, c.saldo_inicial
ORDER BY c.id;

-- View 2: Fluxo de Caixa Mensal (Realizado + Projetado + Saldo Acumulado)
CREATE OR REPLACE VIEW demo_financeiro.vw_fluxo_mensal
WITH (security_invoker = true) AS
WITH meses AS (
    SELECT gs::DATE AS competencia
    FROM generate_series(DATE '2026-01-01', DATE '2026-12-01', INTERVAL '1 month') AS gs
),
saldo_base AS (
    SELECT COALESCE(SUM(saldo_inicial), 0.00)::NUMERIC(14, 2) AS total_inicial
    FROM demo_financeiro.contas_bancarias
    WHERE ativo = TRUE
),
agregado AS (
    SELECT
        m.competencia,
        TO_CHAR(m.competencia, 'YYYY-MM') AS ano_mes,
        COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' AND l.status = 'PAGO' THEN l.valor ELSE 0 END), 0.00)::NUMERIC(14, 2) AS receitas_pagas,
        COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND l.status = 'PAGO' THEN l.valor ELSE 0 END), 0.00)::NUMERIC(14, 2) AS despesas_pagas,
        COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND l.status = 'PAGO' AND cat.grupo_dre = 'IMPOSTOS_SOBRE_RECEITA' THEN l.valor ELSE 0 END), 0.00)::NUMERIC(14, 2) AS impostos_pagos,
        COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' AND l.status IN ('PENDENTE', 'ATRASADO') THEN l.valor ELSE 0 END), 0.00)::NUMERIC(14, 2) AS receitas_previstas,
        COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND l.status IN ('PENDENTE', 'ATRASADO') THEN l.valor ELSE 0 END), 0.00)::NUMERIC(14, 2) AS despesas_previstas
    FROM meses m
    LEFT JOIN demo_financeiro.lancamentos_financeiros l
           ON DATE_TRUNC('month', l.competencia)::DATE = m.competencia
    LEFT JOIN demo_financeiro.categorias_financeiras cat
           ON cat.id = l.categoria_id
    GROUP BY m.competencia
)
SELECT
    a.competencia,
    a.ano_mes,
    a.receitas_pagas,
    a.despesas_pagas,
    a.impostos_pagos,
    (a.receitas_pagas - a.despesas_pagas)::NUMERIC(14, 2) AS resultado_realizado,
    (sb.total_inicial + SUM(a.receitas_pagas - a.despesas_pagas) OVER (ORDER BY a.competencia))::NUMERIC(14, 2) AS saldo_acumulado_realizado,
    a.receitas_previstas,
    a.despesas_previstas,
    ((a.receitas_pagas + a.receitas_previstas) - (a.despesas_pagas + a.despesas_previstas))::NUMERIC(14, 2) AS resultado_projetado,
    (sb.total_inicial + SUM((a.receitas_pagas + a.receitas_previstas) - (a.despesas_pagas + a.despesas_previstas)) OVER (ORDER BY a.competencia))::NUMERIC(14, 2) AS saldo_acumulado_projetado
FROM agregado a
CROSS JOIN saldo_base sb
ORDER BY a.competencia;

-- View 3: DRE Gerencial por Competência e Categoria
CREATE OR REPLACE VIEW demo_financeiro.vw_dre_gerencial
WITH (security_invoker = true) AS
SELECT
    DATE_TRUNC('month', l.competencia)::DATE AS competencia,
    TO_CHAR(DATE_TRUNC('month', l.competencia), 'YYYY-MM') AS ano_mes,
    cat.grupo_dre,
    cat.ordem_dre,
    cat.id AS categoria_id,
    cat.codigo AS categoria_codigo,
    cat.nome AS categoria_nome,
    cat.tipo,
    cat.classificacao_custo,
    cat.cor_hex,
    COALESCE(SUM(CASE WHEN l.status = 'PAGO' THEN l.valor ELSE 0 END), 0.00)::NUMERIC(14, 2) AS valor_realizado,
    COALESCE(SUM(l.valor), 0.00)::NUMERIC(14, 2) AS valor_competencia,
    COUNT(l.id)::INTEGER AS qtd_lancamentos
FROM demo_financeiro.lancamentos_financeiros l
INNER JOIN demo_financeiro.categorias_financeiras cat
        ON cat.id = l.categoria_id
GROUP BY
    DATE_TRUNC('month', l.competencia)::DATE,
    TO_CHAR(DATE_TRUNC('month', l.competencia), 'YYYY-MM'),
    cat.grupo_dre,
    cat.ordem_dre,
    cat.id,
    cat.codigo,
    cat.nome,
    cat.tipo,
    cat.classificacao_custo,
    cat.cor_hex
ORDER BY competencia, cat.ordem_dre;

-- ----------------------------------------------------------------------------
-- 6. SEED DE CONTAS BANCÁRIAS E PLANO DE CATEGORIAS
-- ----------------------------------------------------------------------------
INSERT INTO demo_financeiro.contas_bancarias
    (codigo, nome, instituicao, tipo_conta, agencia, numero_conta, moeda, saldo_inicial, data_saldo_inicial, cor_hex)
VALUES
    ('ITAU-MOV',  'Itaú Empresas — Movimento',       'Itaú Unibanco S.A.', 'CORRENTE',     '1492', '48291-7',   'BRL',  85000.00, DATE '2026-01-01', '#F97316'),
    ('BTG-RES',   'BTG Pactual — Reserva CDI',       'Banco BTG Pactual',  'INVESTIMENTO', '0001', '773104-2',  'BRL', 160000.00, DATE '2026-01-01', '#38BDF8'),
    ('INTER-REC', 'Banco Inter PJ — Recebimentos',   'Banco Inter S.A.',   'PAGAMENTOS',   '0001', '2918405-9', 'BRL',  28500.00, DATE '2026-01-01', '#10B981');

INSERT INTO demo_financeiro.categorias_financeiras
    (codigo, nome, tipo, grupo_dre, classificacao_custo, cor_hex, ordem_dre)
VALUES
    ('REC-RET', 'Contratos de Consultoria Recorrente',    'RECEITA', 'RECEITA_OPERACIONAL',    'RECEITA',    '#10B981', 10),
    ('REC-PRJ', 'Projetos de Implantação & Analytics',    'RECEITA', 'RECEITA_OPERACIONAL',    'RECEITA',    '#06B6D4', 11),
    ('REC-TRE', 'Treinamentos & Workshops Executivos',    'RECEITA', 'RECEITA_OPERACIONAL',    'RECEITA',    '#3B82F6', 12),
    ('IMP-ISS', 'ISS Municipal sobre Serviços',           'DESPESA', 'IMPOSTOS_SOBRE_RECEITA', 'TRIBUTARIO', '#F59E0B', 20),
    ('IMP-FED', 'Impostos Federais (PIS/COFINS/IR/CSLL)', 'DESPESA', 'IMPOSTOS_SOBRE_RECEITA', 'TRIBUTARIO', '#D97706', 21),
    ('CST-EXT', 'Consultores Associados & Especialistas', 'DESPESA', 'CUSTO_DIRETO',           'VARIAVEL',   '#EF4444', 30),
    ('CST-CLD', 'Infraestrutura Cloud & Licenças Dados',  'DESPESA', 'CUSTO_DIRETO',           'VARIAVEL',   '#FB7185', 31),
    ('DES-PES', 'Folha de Pagamento, Pró-labore & Enc.',  'DESPESA', 'DESPESA_OPERACIONAL',    'FIXO',       '#8B5CF6', 40),
    ('DES-ADM', 'Escritório, Coworking & Viagens',        'DESPESA', 'DESPESA_OPERACIONAL',    'FIXO',       '#A855F7', 41),
    ('DES-JUR', 'Contabilidade & Assessoria Jurídica',    'DESPESA', 'DESPESA_OPERACIONAL',    'FIXO',       '#C084FC', 42),
    ('DES-MKT', 'Marketing B2B, Eventos & Comercial',     'DESPESA', 'DESPESA_OPERACIONAL',    'VARIAVEL',   '#EC4899', 43),
    ('DES-SFT', 'Softwares Corporativos, CRM & Segurança','DESPESA', 'DESPESA_OPERACIONAL',    'FIXO',       '#64748B', 44),
    ('FIN-REN', 'Rendimentos de Aplicações (CDI)',        'RECEITA', 'RESULTADO_FINANCEIRO',   'FINANCEIRO', '#22C55E', 50),
    ('FIN-TAR', 'Tarifas Bancárias, IOF & Taxas',         'DESPESA', 'RESULTADO_FINANCEIRO',   'FINANCEIRO', '#94A3B8', 51);

-- ----------------------------------------------------------------------------
-- 7. SEED DE 12 MESES DE LANÇAMENTOS REALISTAS (EXERCÍCIO 2026)
--    Data de referência operacional da demo: 02/12/2026
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_itau  BIGINT;
    v_btg   BIGINT;
    v_inter BIGINT;

    c_rec_ret BIGINT; c_rec_prj BIGINT; c_rec_tre BIGINT;
    c_imp_iss BIGINT; c_imp_fed BIGINT;
    c_cst_ext BIGINT; c_cst_cld BIGINT;
    c_des_pes BIGINT; c_des_adm BIGINT; c_des_jur BIGINT; c_des_mkt BIGINT; c_des_sft BIGINT;
    c_fin_ren BIGINT; c_fin_tar BIGINT;

    v_mes         INT;
    v_comp        DATE;
    v_fator       NUMERIC(8,4);
    v_rec_bruta   NUMERIC(14,2);
    v_val         NUMERIC(14,2);
    v_venc        DATE;
    v_pag         DATE;
    v_status      VARCHAR(15);

    v_fatores NUMERIC(8,4)[] := ARRAY[
        0.84, 0.79, 0.88, 0.94, 0.98, 1.03,
        1.07, 1.12, 1.16, 1.22, 1.28, 1.33
    ];
    v_meses_pt TEXT[] := ARRAY[
        'Jan/2026', 'Fev/2026', 'Mar/2026', 'Abr/2026', 'Mai/2026', 'Jun/2026',
        'Jul/2026', 'Ago/2026', 'Set/2026', 'Out/2026', 'Nov/2026', 'Dez/2026'
    ];
BEGIN
    SELECT id INTO v_itau  FROM demo_financeiro.contas_bancarias WHERE codigo = 'ITAU-MOV';
    SELECT id INTO v_btg   FROM demo_financeiro.contas_bancarias WHERE codigo = 'BTG-RES';
    SELECT id INTO v_inter FROM demo_financeiro.contas_bancarias WHERE codigo = 'INTER-REC';

    SELECT id INTO c_rec_ret FROM demo_financeiro.categorias_financeiras WHERE codigo = 'REC-RET';
    SELECT id INTO c_rec_prj FROM demo_financeiro.categorias_financeiras WHERE codigo = 'REC-PRJ';
    SELECT id INTO c_rec_tre FROM demo_financeiro.categorias_financeiras WHERE codigo = 'REC-TRE';
    SELECT id INTO c_imp_iss FROM demo_financeiro.categorias_financeiras WHERE codigo = 'IMP-ISS';
    SELECT id INTO c_imp_fed FROM demo_financeiro.categorias_financeiras WHERE codigo = 'IMP-FED';
    SELECT id INTO c_cst_ext FROM demo_financeiro.categorias_financeiras WHERE codigo = 'CST-EXT';
    SELECT id INTO c_cst_cld FROM demo_financeiro.categorias_financeiras WHERE codigo = 'CST-CLD';
    SELECT id INTO c_des_pes FROM demo_financeiro.categorias_financeiras WHERE codigo = 'DES-PES';
    SELECT id INTO c_des_adm FROM demo_financeiro.categorias_financeiras WHERE codigo = 'DES-ADM';
    SELECT id INTO c_des_jur FROM demo_financeiro.categorias_financeiras WHERE codigo = 'DES-JUR';
    SELECT id INTO c_des_mkt FROM demo_financeiro.categorias_financeiras WHERE codigo = 'DES-MKT';
    SELECT id INTO c_des_sft FROM demo_financeiro.categorias_financeiras WHERE codigo = 'DES-SFT';
    SELECT id INTO c_fin_ren FROM demo_financeiro.categorias_financeiras WHERE codigo = 'FIN-REN';
    SELECT id INTO c_fin_tar FROM demo_financeiro.categorias_financeiras WHERE codigo = 'FIN-TAR';

    FOR v_mes IN 1..12 LOOP
        v_comp  := make_date(2026, v_mes, 1);
        v_fator := v_fatores[v_mes];
        v_rec_bruta := 0;

        -- 1) RECEITAS RECORRENTES (RETAINERS MENSAIS - vencimentos no início/meio do mês)
        -- Cliente 1: Grupo Horizonte Logística (venc dia 02 -> já pago inclusive em Dezembro)
        v_val  := ROUND(24500.00 * (0.95 + v_mes * 0.015), 2);
        v_venc := make_date(2026, v_mes, 2);
        v_rec_bruta := v_rec_bruta + v_val;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_itau, c_rec_ret, 'RECEITA', 'Consultoria Estratégica Mensal — ' || v_meses_pt[v_mes],
             'Grupo Horizonte Logística S.A.', 'Consultoria Estratégica', v_comp, v_venc, v_venc, v_val, 'PAGO', 'TED',
             'NF-2026-' || LPAD((v_mes * 10 + 1)::TEXT, 3, '0'));

        -- Cliente 2: Aurora Alimentos (venc dia 08 -> Pendente em Dezembro)
        v_val  := ROUND(19800.00 * (0.96 + v_mes * 0.012), 2);
        v_venc := make_date(2026, v_mes, 8);
        v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        v_rec_bruta := v_rec_bruta + v_val;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_itau, c_rec_ret, 'RECEITA', 'Analytics & Governança de Dados — ' || v_meses_pt[v_mes],
             'Aurora Alimentos S.A.', 'Dados & BI', v_comp, v_venc, v_pag, v_val, v_status, 'TED',
             'NF-2026-' || LPAD((v_mes * 10 + 2)::TEXT, 3, '0'));

        -- Cliente 3: Meridian Saúde Integrada (venc dia 12 -> Pendente em Dezembro)
        v_val  := ROUND(21200.00 * (0.94 + v_mes * 0.018), 2);
        v_venc := make_date(2026, v_mes, 12);
        v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        v_rec_bruta := v_rec_bruta + v_val;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_itau, c_rec_ret, 'RECEITA', 'PMO & Transformação Operacional — ' || v_meses_pt[v_mes],
             'Meridian Saúde Integrada Ltda.', 'Consultoria Estratégica', v_comp, v_venc, v_pag, v_val, v_status, 'TED',
             'NF-2026-' || LPAD((v_mes * 10 + 3)::TEXT, 3, '0'));

        -- Cliente 4: TechNova Indústria (venc dia 25 -> Atrasado em Nov/2026, Pendente em Dez/2026)
        v_val  := ROUND(16900.00 * (0.97 + v_mes * 0.010), 2);
        v_venc := make_date(2026, v_mes, 25);
        v_status := CASE WHEN v_mes = 11 THEN 'ATRASADO' WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        v_rec_bruta := v_rec_bruta + v_val;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_inter, c_rec_ret, 'RECEITA', 'Sustentação de Dashboards Executivos — ' || v_meses_pt[v_mes],
             'TechNova Indústria e Tecnologia Ltda.', 'Dados & BI', v_comp, v_venc, v_pag, v_val, v_status, 'BOLETO',
             'NF-2026-' || LPAD((v_mes * 10 + 4)::TEXT, 3, '0'));

        -- Expansão Cliente 5 (a partir de Abril): Solstice Energia
        IF v_mes >= 4 THEN
            v_val  := ROUND(17500.00 + (v_mes - 4) * 650.00, 2);
            v_venc := make_date(2026, v_mes, 18);
            v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
            v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
            v_rec_bruta := v_rec_bruta + v_val;
            INSERT INTO demo_financeiro.lancamentos_financeiros
                (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
            VALUES
                (v_itau, c_rec_ret, 'RECEITA', 'Retainer Engenharia de Dados — ' || v_meses_pt[v_mes],
                 'Solstice Energia Renovável S.A.', 'Dados & BI', v_comp, v_venc, v_pag, v_val, v_status, 'TED',
                 'NF-2026-' || LPAD((v_mes * 10 + 5)::TEXT, 3, '0'));
        END IF;

        -- Expansão Cliente 6 (a partir de Julho): Nexus Varejo Digital
        IF v_mes >= 7 THEN
            v_val  := ROUND(14800.00 + (v_mes - 7) * 500.00, 2);
            v_venc := make_date(2026, v_mes, 22);
            v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
            v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
            v_rec_bruta := v_rec_bruta + v_val;
            INSERT INTO demo_financeiro.lancamentos_financeiros
                (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
            VALUES
                (v_inter, c_rec_ret, 'RECEITA', 'Consultoria FP&A e Precificação — ' || v_meses_pt[v_mes],
                 'Nexus Varejo Digital S.A.', 'Consultoria Estratégica', v_comp, v_venc, v_pag, v_val, v_status, 'PIX',
                 'NF-2026-' || LPAD((v_mes * 10 + 6)::TEXT, 3, '0'));
        END IF;

        -- 2) PROJETOS PONTUAIS (2 entregas por mês)
        v_val  := ROUND(26400.00 * v_fator, 2);
        v_venc := make_date(2026, v_mes, 15);
        v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        v_rec_bruta := v_rec_bruta + v_val;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_itau, c_rec_prj, 'RECEITA', 'Implantação Data Warehouse Cloud — Fase ' || v_mes,
             CASE WHEN v_mes % 2 = 1 THEN 'Vanguard Capital Participações' ELSE 'Atlântico Pharma Brasil Ltda.' END,
             'Dados & BI', v_comp, v_venc, v_pag, v_val, v_status, 'TED',
             'PRJ-2026-' || LPAD(v_mes::TEXT, 2, '0') || 'A');

        v_val  := ROUND(18200.00 * v_fator, 2);
        v_venc := make_date(2026, v_mes, 28);
        v_status := CASE WHEN v_mes = 11 THEN 'ATRASADO' WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        v_rec_bruta := v_rec_bruta + v_val;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_inter, c_rec_prj, 'RECEITA', 'Diagnóstico Financeiro & Reestruturação — ' || v_meses_pt[v_mes],
             CASE WHEN v_mes % 3 = 0 THEN 'Kronos Manufatura S.A.' ELSE 'Construtora Alvorada Sul Ltda.' END,
             'Consultoria Estratégica', v_comp, v_venc, v_pag, v_val, v_status, 'BOLETO',
             'PRJ-2026-' || LPAD(v_mes::TEXT, 2, '0') || 'B');

        -- 3) TREINAMENTOS & WORKSHOPS (meses selecionados)
        IF v_mes IN (1, 3, 4, 5, 6, 8, 9, 10, 11, 12) THEN
            v_val  := ROUND(9600.00 + (v_mes * 350.00), 2);
            v_venc := make_date(2026, v_mes, 19);
            v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
            v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
            v_rec_bruta := v_rec_bruta + v_val;
            INSERT INTO demo_financeiro.lancamentos_financeiros
                (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
            VALUES
                (v_inter, c_rec_tre, 'RECEITA', 'Workshop In-Company Data-Driven Leadership — ' || v_meses_pt[v_mes],
                 CASE WHEN v_mes % 2 = 0 THEN 'Grupo Horizonte Logística S.A.' ELSE 'Meridian Saúde Integrada Ltda.' END,
                 'Education & Treinamentos', v_comp, v_venc, v_pag, v_val, v_status, 'PIX',
                 'TRN-2026-' || LPAD(v_mes::TEXT, 2, '0'));
        END IF;

        -- 4) RENDIMENTO FINANCEIRO CDI (BTG Pactual - creditado no último dia útil / dia 01 em Dez)
        v_val  := ROUND(1480.00 + (v_mes * 195.00), 2);
        v_venc := CASE WHEN v_mes = 12 THEN DATE '2026-12-01' ELSE make_date(2026, v_mes, 28) END;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_btg, c_fin_ren, 'RECEITA', 'Rendimento Líquido Fundo DI Liquidez — ' || v_meses_pt[v_mes],
             'Banco BTG Pactual S.A.', 'Corporativo', v_comp, v_venc, v_venc, v_val, 'PAGO', 'RENDIMENTO',
             'CDI-2026-' || LPAD(v_mes::TEXT, 2, '0'));

        -- 5) IMPOSTOS SOBRE RECEITA (ISS 3,00% + Federais 11,33%)
        v_val  := ROUND(v_rec_bruta * 0.0300, 2);
        v_venc := make_date(2026, v_mes, 10);
        v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_itau, c_imp_iss, 'DESPESA', 'Guia ISSQN Serviços Prestados — ' || v_meses_pt[v_mes],
             'Prefeitura Municipal (DAM ISS)', 'Tributário', v_comp, v_venc, v_pag, v_val, v_status, 'DEBITO_AUTO',
             'ISS-2026-' || LPAD(v_mes::TEXT, 2, '0'));

        v_val  := ROUND(v_rec_bruta * 0.1133, 2);
        v_venc := make_date(2026, v_mes, 20);
        v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_itau, c_imp_fed, 'DESPESA', 'DARF PIS / COFINS / IRPJ / CSLL — ' || v_meses_pt[v_mes],
             'Receita Federal do Brasil', 'Tributário', v_comp, v_venc, v_pag, v_val, v_status, 'DEBITO_AUTO',
             'DARF-2026-' || LPAD(v_mes::TEXT, 2, '0'));

        -- 6) CUSTOS DIRETOS DE ENTREGA
        v_val  := ROUND(14200.00 * v_fator, 2);
        v_venc := make_date(2026, v_mes, 16);
        v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_itau, c_cst_ext, 'DESPESA', 'Honorários Especialistas Associados — ' || v_meses_pt[v_mes],
             'Rede Parcerias & Consultores S/S', 'Dados & BI', v_comp, v_venc, v_pag, v_val, v_status, 'TED',
             'NFSE-EXT-' || LPAD(v_mes::TEXT, 2, '0'));

        v_val  := ROUND(4850.00 + (v_mes * 210.00), 2);
        v_venc := make_date(2026, v_mes, CASE WHEN v_mes = 2 THEN 28 ELSE 29 END);
        v_status := CASE WHEN v_mes = 11 THEN 'ATRASADO' WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_inter, c_cst_cld, 'DESPESA', 'Servidores Cloud, Data Lake & APIs — ' || v_meses_pt[v_mes],
             'Cúmulus Cloud Brasil Ltda.', 'Dados & BI', v_comp, v_venc, v_pag, v_val, v_status, 'CARTAO_CORP',
             'CLD-2026-' || LPAD(v_mes::TEXT, 2, '0'));

        -- 7) DESPESAS OPERACIONAIS
        -- Folha, Pró-labore & Encargos (vencimento dia 02 -> já pago em Dez/2026)
        v_val  := CASE WHEN v_mes <= 6 THEN 41500.00 ELSE 47800.00 END;
        v_venc := make_date(2026, v_mes, 2);
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_itau, c_des_pes, 'DESPESA', 'Folha Salarial, Pró-labore & Encargos — ' || v_meses_pt[v_mes],
             'Colaboradores & Sócios Vértice', 'Corporativo', v_comp, v_venc, v_venc, v_val, 'PAGO', 'TED',
             'FOL-2026-' || LPAD(v_mes::TEXT, 2, '0'));

        -- 13º Salário (1ª parcela Novembro, 2ª parcela Dezembro)
        IF v_mes IN (11, 12) THEN
            v_val  := 18900.00;
            v_venc := CASE WHEN v_mes = 11 THEN DATE '2026-11-27' ELSE DATE '2026-12-18' END;
            v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
            v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
            INSERT INTO demo_financeiro.lancamentos_financeiros
                (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
            VALUES
                (v_itau, c_des_pes, 'DESPESA',
                 CASE WHEN v_mes = 11 THEN '13º Salário — 1ª Parcela' ELSE '13º Salário — 2ª Parcela & Encargos' END,
                 'Colaboradores Vértice', 'Corporativo', v_comp, v_venc, v_pag, v_val, v_status, 'TED',
                 '13S-2026-' || LPAD(v_mes::TEXT, 2, '0'));
        END IF;

        -- Ocupação & Coworking (venc dia 01 -> pago em Dez/2026)
        v_val  := 6900.00;
        v_venc := make_date(2026, v_mes, 1);
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_itau, c_des_adm, 'DESPESA', 'Locação Hub Corporativo & Condomínio — ' || v_meses_pt[v_mes],
             'ConectaCowork Corporate Ltda.', 'Corporativo', v_comp, v_venc, v_venc, v_val, 'PAGO', 'BOLETO',
             'ADM-2026-' || LPAD(v_mes::TEXT, 2, '0'));

        -- Viagens e Deslocamentos a Clientes (meses com maior entrega)
        IF v_mes IN (2, 4, 6, 8, 9, 10, 11) THEN
            v_val  := ROUND(2450.00 + (v_mes * 140.00), 2);
            v_venc := make_date(2026, v_mes, 24);
            INSERT INTO demo_financeiro.lancamentos_financeiros
                (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
            VALUES
                (v_inter, c_des_adm, 'DESPESA', 'Passagens & Hospedagem Visitas Técnicas — ' || v_meses_pt[v_mes],
                 'Voar Corporativo Viagens S.A.', 'Consultoria Estratégica', v_comp, v_venc, v_venc, v_val, 'PAGO', 'CARTAO_CORP',
                 'VGM-2026-' || LPAD(v_mes::TEXT, 2, '0'));
        END IF;

        -- Contabilidade & Jurídico
        v_val  := 3650.00;
        v_venc := make_date(2026, v_mes, 10);
        v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_itau, c_des_jur, 'DESPESA', 'Assessoria Contábil, BPO Fiscal & Jurídico — ' || v_meses_pt[v_mes],
             'Silva & Mendonça Contabilidade Associada', 'Corporativo', v_comp, v_venc, v_pag, v_val, v_status, 'PIX',
             'CTB-2026-' || LPAD(v_mes::TEXT, 2, '0'));

        -- Marketing B2B & Comercial
        v_val  := ROUND((4200.00 + CASE WHEN v_mes IN (5, 9, 11) THEN 3200.00 ELSE 0.00 END) * (0.95 + v_mes * 0.01), 2);
        v_venc := make_date(2026, v_mes, 17);
        v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_inter, c_des_mkt, 'DESPESA', 'Campanhas B2B, LinkedIn Ads & Eventos — ' || v_meses_pt[v_mes],
             'Impulso Digital Mídia B2B Ltda.', 'Comercial & Marketing', v_comp, v_venc, v_pag, v_val, v_status, 'CARTAO_CORP',
             'MKT-2026-' || LPAD(v_mes::TEXT, 2, '0'));

        -- Softwares Corporativos & CRM
        v_val  := 2790.00;
        v_venc := make_date(2026, v_mes, 14);
        v_status := CASE WHEN v_mes = 12 THEN 'PENDENTE' ELSE 'PAGO' END;
        v_pag    := CASE WHEN v_status = 'PAGO' THEN v_venc ELSE NULL END;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_inter, c_des_sft, 'DESPESA', 'Licenças CRM, Workspace, BI & Segurança — ' || v_meses_pt[v_mes],
             'SuiteCorp SaaS Brasil Ltda.', 'Corporativo', v_comp, v_venc, v_pag, v_val, v_status, 'CARTAO_CORP',
             'SFT-2026-' || LPAD(v_mes::TEXT, 2, '0'));

        -- Tarifas Bancárias
        v_val  := ROUND(320.00 + (v_mes * 12.50), 2);
        v_venc := CASE WHEN v_mes = 12 THEN DATE '2026-12-01' ELSE make_date(2026, v_mes, 28) END;
        INSERT INTO demo_financeiro.lancamentos_financeiros
            (conta_id, categoria_id, tipo, descricao, contraparte, centro_custo, competencia, data_vencimento, data_pagamento, valor, status, forma_pagamento, documento_ref)
        VALUES
            (v_itau, c_fin_tar, 'DESPESA', 'Cesta de Tarifas Bancárias, TEDs & Boletos — ' || v_meses_pt[v_mes],
             'Itaú Unibanco S.A.', 'Corporativo', v_comp, v_venc, v_venc, v_val, 'PAGO', 'DEBITO_AUTO',
             'TAR-2026-' || LPAD(v_mes::TEXT, 2, '0'));
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 8. BLINDAGEM & ROW-LEVEL SECURITY (RLS SOMENTE LEITURA PÚBLICA)
-- ----------------------------------------------------------------------------
ALTER TABLE demo_financeiro.contas_bancarias ENABLE ROW LEVEL SECURITY;
ALTER TABLE demo_financeiro.contas_bancarias FORCE ROW LEVEL SECURITY;

ALTER TABLE demo_financeiro.categorias_financeiras ENABLE ROW LEVEL SECURITY;
ALTER TABLE demo_financeiro.categorias_financeiras FORCE ROW LEVEL SECURITY;

ALTER TABLE demo_financeiro.lancamentos_financeiros ENABLE ROW LEVEL SECURITY;
ALTER TABLE demo_financeiro.lancamentos_financeiros FORCE ROW LEVEL SECURITY;

-- Políticas estritamente SELECT para demonstração
CREATE POLICY p_demo_select_contas
    ON demo_financeiro.contas_bancarias
    FOR SELECT
    TO anon, authenticated
    USING (ativo = TRUE);

CREATE POLICY p_demo_select_categorias
    ON demo_financeiro.categorias_financeiras
    FOR SELECT
    TO anon, authenticated
    USING (ativo = TRUE);

CREATE POLICY p_demo_select_lancamentos
    ON demo_financeiro.lancamentos_financeiros
    FOR SELECT
    TO anon, authenticated
    USING (TRUE);

-- Privilégios mínimos: revoga escrita de anon/authenticated/PUBLIC e libera apenas leitura
REVOKE ALL ON SCHEMA demo_financeiro FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA demo_financeiro FROM PUBLIC;

GRANT USAGE ON SCHEMA demo_financeiro TO anon, authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA demo_financeiro TO anon, authenticated;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA demo_financeiro FROM PUBLIC, anon, authenticated;

COMMIT;
