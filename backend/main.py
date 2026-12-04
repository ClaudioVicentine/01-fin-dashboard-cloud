"""
Vértice Financeiro API — Backend Corporativo FastAPI (Somente Leitura / Zero-Trust)
Atua como camada intermediária segura entre o Frontend (Cloudflare Pages) e o PostgreSQL (Supabase).
Todas as credenciais permanecem isoladas no servidor; o cliente não acessa o banco diretamente.
"""

from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import date
import logging
import time
from typing import Dict, List, Literal, Optional, Tuple

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from config import CORS_ORIGINS, DB_SCHEMA, RATE_LIMIT_PER_MIN
from database import close_db_pool, get_db_cursor, init_db_pool
from schemas import (
    CategoriaMeta,
    CategoriaRankingItem,
    CategoriasDashboardResponse,
    CentroCustoItem,
    ContaBancariaItem,
    ContaMeta,
    ContasResponse,
    DREGrupo,
    DRELinha,
    DREResponse,
    EmpresaInfo,
    FluxoMensalItem,
    FluxoMensalResponse,
    HealthResponse,
    LancamentoItem,
    LancamentosPaginadosResponse,
    MetaResponse,
    ResumoKPIsResponse,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("vertice.api")

MESES_ABREV = {
    1: "Jan", 2: "Fev", 3: "Mar", 4: "Abr", 5: "Mai", 6: "Jun",
    7: "Jul", 8: "Ago", 9: "Set", 10: "Out", 11: "Nov", 12: "Dez",
}

_RATE_BUCKETS: Dict[str, deque] = defaultdict(deque)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db_pool()
    yield
    close_db_pool()


app = FastAPI(
    title="Vértice Financeiro API — Cloud Portfolio",
    description=(
        "API RESTful em arquitetura Zero-Trust para o Dashboard Financeiro Executivo da "
        "**Vértice Consultoria & Analytics Ltda.** (dados 100% fictícios, exercício 2026). "
        "Consome o schema isolado `demo_financeiro` no PostgreSQL/Supabase."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["Accept", "Content-Type"],
)


@app.middleware("http")
async def security_and_rate_limit_middleware(request: Request, call_next):
    """Aplica rate limiting leve por IP e cabeçalhos HTTP de segurança."""
    client_ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    bucket = _RATE_BUCKETS[client_ip]

    while bucket and (now - bucket[0]) > 60.0:
        bucket.popleft()

    if len(bucket) >= RATE_LIMIT_PER_MIN:
        return JSONResponse(
            status_code=429,
            content={"detail": "Limite de requisições por minuto excedido. Tente novamente em instantes."},
        )
    bucket.append(now)

    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


def _to_float(val) -> float:
    return round(float(val or 0.0), 2)


def _pct(part: float, whole: float) -> float:
    if not whole:
        return 0.0
    return round((part / whole) * 100.0, 2)


def _validar_intervalo_meses(mes_inicio: int, mes_fim: int) -> Tuple[date, date]:
    if mes_inicio > mes_fim:
        raise HTTPException(
            status_code=400,
            detail=f"Intervalo de meses inválido: mes_inicio ({mes_inicio}) não pode ser maior que mes_fim ({mes_fim}).",
        )
    return date(2026, mes_inicio, 1), date(2026, mes_fim, 1)


def _build_lancamento_filters(
    comp_inicio: Optional[date] = None,
    comp_fim: Optional[date] = None,
    conta_id: Optional[int] = None,
    centro_custo: Optional[str] = None,
    regime: Optional[str] = None,
    tipo: Optional[str] = None,
    status: Optional[str] = None,
    categoria_id: Optional[int] = None,
    busca: Optional[str] = None,
) -> Tuple[str, List]:
    """Constrói cláusula WHERE parametrizada para consultas sobre lancamentos_financeiros (alias l)."""
    clauses = ["1=1"]
    params: List = []

    if comp_inicio is not None:
        clauses.append("DATE_TRUNC('month', l.competencia)::DATE >= %s")
        params.append(comp_inicio)
    if comp_fim is not None:
        clauses.append("DATE_TRUNC('month', l.competencia)::DATE <= %s")
        params.append(comp_fim)
    if conta_id is not None:
        clauses.append("l.conta_id = %s")
        params.append(conta_id)
    if centro_custo:
        clauses.append("l.centro_custo = %s")
        params.append(centro_custo.strip())
    if regime == "CAIXA":
        clauses.append("l.status = 'PAGO'")
    if tipo:
        clauses.append("l.tipo = %s")
        params.append(tipo)
    if status:
        clauses.append("l.status = %s")
        params.append(status)
    if categoria_id is not None:
        clauses.append("l.categoria_id = %s")
        params.append(categoria_id)
    if busca and busca.strip():
        like = f"%{busca.strip()}%"
        clauses.append("(l.descricao ILIKE %s OR l.contraparte ILIKE %s OR COALESCE(l.documento_ref, '') ILIKE %s)")
        params.extend([like, like, like])

    return " AND ".join(clauses), params


# ----------------------------------------------------------------------------
# 1. HEALTH CHECK
# ----------------------------------------------------------------------------
@app.get("/api/v1/health", response_model=HealthResponse, tags=["Infraestrutura"])
def health_check():
    """Verifica conectividade TLS com o PostgreSQL/Supabase e integridade do schema isolado."""
    try:
        with get_db_cursor() as cur:
            cur.execute(
                f"""
                SELECT
                    (SELECT COUNT(*) FROM {DB_SCHEMA}.contas_bancarias) AS total_contas,
                    (SELECT COUNT(*) FROM {DB_SCHEMA}.categorias_financeiras) AS total_categorias,
                    (SELECT COUNT(*) FROM {DB_SCHEMA}.lancamentos_financeiros) AS total_lancamentos
                """
            )
            row = cur.fetchone()
        return HealthResponse(
            status="ok",
            database_connected=True,
            schema_name=DB_SCHEMA,
            total_contas=int(row["total_contas"]),
            total_categorias=int(row["total_categorias"]),
            total_lancamentos=int(row["total_lancamentos"]),
        )
    except Exception as exc:
        logger.error("Erro no health check: %s", exc)
        raise HTTPException(status_code=503, detail="Banco de dados indisponível no momento.") from exc


# ----------------------------------------------------------------------------
# 2. METADADOS E FILTROS DISPONÍVEIS
# ----------------------------------------------------------------------------
@app.get("/api/v1/meta", response_model=MetaResponse, tags=["Catálogos"])
def get_meta():
    """Retorna informações da empresa fictícia, competências, centros de custo, contas e categorias."""
    with get_db_cursor() as cur:
        cur.execute(
            f"""
            SELECT id, codigo, nome, instituicao, tipo_conta, cor_hex
            FROM {DB_SCHEMA}.contas_bancarias
            WHERE ativo = TRUE
            ORDER BY id
            """
        )
        contas = [ContaMeta(**dict(r)) for r in cur.fetchall()]

        cur.execute(
            f"""
            SELECT id, codigo, nome, tipo, grupo_dre, classificacao_custo, cor_hex
            FROM {DB_SCHEMA}.categorias_financeiras
            WHERE ativo = TRUE
            ORDER BY ordem_dre, id
            """
        )
        categorias = [CategoriaMeta(**dict(r)) for r in cur.fetchall()]

        cur.execute(
            f"""
            SELECT DISTINCT TO_CHAR(DATE_TRUNC('month', competencia), 'YYYY-MM') AS ano_mes
            FROM {DB_SCHEMA}.lancamentos_financeiros
            ORDER BY ano_mes
            """
        )
        competencias = [r["ano_mes"] for r in cur.fetchall()]

        cur.execute(
            f"""
            SELECT DISTINCT centro_custo
            FROM {DB_SCHEMA}.lancamentos_financeiros
            ORDER BY centro_custo
            """
        )
        centros_custo = [r["centro_custo"] for r in cur.fetchall()]

    return MetaResponse(
        empresa=EmpresaInfo(
            nome_fantasia="Vértice Consultoria & Analytics",
            razao_social="Vértice Consultoria & Analytics Ltda. (Demo)",
            segmento="Consultoria de Gestão, Tecnologia & Dados B2B",
            exercicio=2026,
            data_referencia=date(2026, 12, 2),
            moeda="BRL",
            aviso_dados="Ambiente demonstrativo público com dados 100% fictícios para estudo de caso de portfólio.",
        ),
        competencias=competencias,
        centros_custo=centros_custo,
        contas=contas,
        categorias=categorias,
    )


# ----------------------------------------------------------------------------
# 3. RESUMO EXECUTIVO DE KPIS
# ----------------------------------------------------------------------------
@app.get("/api/v1/dashboard/resumo", response_model=ResumoKPIsResponse, tags=["Dashboard"])
def get_dashboard_resumo(
    mes_inicio: int = Query(1, ge=1, le=12, description="Mês inicial (1 a 12)"),
    mes_fim: int = Query(12, ge=1, le=12, description="Mês final (1 a 12)"),
    conta_id: Optional[int] = Query(None, ge=1, description="Filtrar por ID da conta bancária"),
    centro_custo: Optional[str] = Query(None, description="Filtrar por centro de custo"),
    regime: Literal["CAIXA", "COMPETENCIA"] = Query("CAIXA", description="Regime CAIXA (pagos) ou COMPETENCIA (todos)"),
):
    """Retorna KPIs financeiros consolidados, saldos bancários e pendências em aberto."""
    comp_inicio, comp_fim = _validar_intervalo_meses(mes_inicio, mes_fim)
    where_sql, params = _build_lancamento_filters(
        comp_inicio=comp_inicio,
        comp_fim=comp_fim,
        conta_id=conta_id,
        centro_custo=centro_custo,
        regime=regime,
    )

    # Filtro de pendências em aberto (sempre considera status PENDENTE/ATRASADO no período)
    where_aberto_sql, params_aberto = _build_lancamento_filters(
        comp_inicio=comp_inicio,
        comp_fim=comp_fim,
        conta_id=conta_id,
        centro_custo=centro_custo,
    )

    with get_db_cursor() as cur:
        cur.execute(
            f"""
            SELECT
                COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' AND cat.grupo_dre = 'RECEITA_OPERACIONAL' THEN l.valor ELSE 0 END), 0) AS receita_bruta,
                COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' AND cat.grupo_dre = 'RESULTADO_FINANCEIRO' THEN l.valor ELSE 0 END), 0) AS receita_financeira,
                COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND cat.grupo_dre = 'IMPOSTOS_SOBRE_RECEITA' THEN l.valor ELSE 0 END), 0) AS impostos,
                COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND cat.grupo_dre = 'CUSTO_DIRETO' THEN l.valor ELSE 0 END), 0) AS custos_diretos,
                COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND cat.grupo_dre = 'DESPESA_OPERACIONAL' THEN l.valor ELSE 0 END), 0) AS despesas_operacionais,
                COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND cat.grupo_dre = 'RESULTADO_FINANCEIRO' THEN l.valor ELSE 0 END), 0) AS despesas_financeiras,
                COUNT(l.id) AS qtd_lancamentos
            FROM {DB_SCHEMA}.lancamentos_financeiros l
            INNER JOIN {DB_SCHEMA}.categorias_financeiras cat ON cat.id = l.categoria_id
            WHERE {where_sql}
            """,
            params,
        )
        agg = cur.fetchone()

        cur.execute(
            f"""
            SELECT
                COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' AND l.status IN ('PENDENTE', 'ATRASADO') THEN l.valor ELSE 0 END), 0) AS a_receber_aberto,
                COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND l.status IN ('PENDENTE', 'ATRASADO') THEN l.valor ELSE 0 END), 0) AS a_pagar_aberto,
                COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' AND l.status = 'ATRASADO' THEN l.valor ELSE 0 END), 0) AS atrasado_receber,
                COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND l.status = 'ATRASADO' THEN l.valor ELSE 0 END), 0) AS atrasado_pagar,
                COALESCE(SUM(CASE WHEN l.status = 'ATRASADO' THEN 1 ELSE 0 END), 0) AS qtd_atrasados
            FROM {DB_SCHEMA}.lancamentos_financeiros l
            WHERE {where_aberto_sql}
            """,
            params_aberto,
        )
        aberto = cur.fetchone()

        if conta_id is not None:
            cur.execute(
                f"""
                SELECT COALESCE(SUM(saldo_atual), 0) AS saldo_atual,
                       COALESCE(SUM(saldo_projetado), 0) AS saldo_projetado
                FROM {DB_SCHEMA}.vw_saldos_bancarios
                WHERE id = %s
                """,
                [conta_id],
            )
        else:
            cur.execute(
                f"""
                SELECT COALESCE(SUM(saldo_atual), 0) AS saldo_atual,
                       COALESCE(SUM(saldo_projetado), 0) AS saldo_projetado
                FROM {DB_SCHEMA}.vw_saldos_bancarios
                WHERE ativo = TRUE
                """
            )
        saldos = cur.fetchone()

    receita_bruta = _to_float(agg["receita_bruta"])
    receita_financeira = _to_float(agg["receita_financeira"])
    receita_total = round(receita_bruta + receita_financeira, 2)
    impostos = _to_float(agg["impostos"])
    receita_liquida = round(receita_bruta - impostos, 2)
    custos_diretos = _to_float(agg["custos_diretos"])
    despesas_operacionais = _to_float(agg["despesas_operacionais"])
    despesas_financeiras = _to_float(agg["despesas_financeiras"])
    despesa_total = round(impostos + custos_diretos + despesas_operacionais + despesas_financeiras, 2)
    resultado_liquido = round(receita_total - despesa_total, 2)

    return ResumoKPIsResponse(
        regime=regime,
        mes_inicio=mes_inicio,
        mes_fim=mes_fim,
        receita_bruta=receita_bruta,
        receita_financeira=receita_financeira,
        receita_total=receita_total,
        impostos=impostos,
        receita_liquida=receita_liquida,
        custos_diretos=custos_diretos,
        despesas_operacionais=despesas_operacionais,
        despesas_financeiras=despesas_financeiras,
        despesa_total=despesa_total,
        resultado_liquido=resultado_liquido,
        margem_liquida_pct=_pct(resultado_liquido, receita_liquida),
        carga_tributaria_pct=_pct(impostos, receita_bruta),
        saldo_bancario_atual=_to_float(saldos["saldo_atual"]),
        saldo_bancario_projetado=_to_float(saldos["saldo_projetado"]),
        a_receber_aberto=_to_float(aberto["a_receber_aberto"]),
        a_pagar_aberto=_to_float(aberto["a_pagar_aberto"]),
        atrasado_receber=_to_float(aberto["atrasado_receber"]),
        atrasado_pagar=_to_float(aberto["atrasado_pagar"]),
        qtd_atrasados=int(aberto["qtd_atrasados"]),
        qtd_lancamentos=int(agg["qtd_lancamentos"]),
    )


# ----------------------------------------------------------------------------
# 4. FLUXO DE CAIXA MENSAL (EVOLUÇÃO 12 MESES)
# ----------------------------------------------------------------------------
@app.get("/api/v1/dashboard/fluxo-mensal", response_model=FluxoMensalResponse, tags=["Dashboard"])
def get_fluxo_mensal(
    conta_id: Optional[int] = Query(None, ge=1, description="Filtrar por ID da conta bancária"),
    centro_custo: Optional[str] = Query(None, description="Filtrar por centro de custo"),
):
    """Retorna a série mensal Jan–Dez/2026 com entradas, saídas, resultado e saldo acumulado."""
    with get_db_cursor() as cur:
        if conta_id is None and not centro_custo:
            cur.execute(
                f"SELECT COALESCE(SUM(saldo_inicial), 0) AS saldo_base FROM {DB_SCHEMA}.contas_bancarias WHERE ativo = TRUE"
            )
            saldo_base = _to_float(cur.fetchone()["saldo_base"])
            cur.execute(f"SELECT * FROM {DB_SCHEMA}.vw_fluxo_mensal ORDER BY competencia")
            rows = cur.fetchall()
        else:
            if conta_id is not None and not centro_custo:
                cur.execute(
                    f"SELECT COALESCE(saldo_inicial, 0) AS saldo_base FROM {DB_SCHEMA}.contas_bancarias WHERE id = %s",
                    [conta_id],
                )
                row_base = cur.fetchone()
                saldo_base = _to_float(row_base["saldo_base"]) if row_base else 0.0
            else:
                # Quando filtrado por centro de custo, saldo acumulado parte de 0 (fluxo gerado pelo centro)
                saldo_base = 0.0

            params: List = [saldo_base, saldo_base]
            # Primeiro definimos os placeholders do filtro no JOIN
            join_clauses = ["DATE_TRUNC('month', l.competencia)::DATE = m.competencia"]
            join_params: List = []
            if conta_id is not None:
                join_clauses.append("l.conta_id = %s")
                join_params.append(conta_id)
            if centro_custo:
                join_clauses.append("l.centro_custo = %s")
                join_params.append(centro_custo.strip())

            join_sql = " AND ".join(join_clauses)
            query = f"""
                WITH meses AS (
                    SELECT gs::DATE AS competencia
                    FROM generate_series(DATE '2026-01-01', DATE '2026-12-01', INTERVAL '1 month') AS gs
                ),
                agregado AS (
                    SELECT
                        m.competencia,
                        TO_CHAR(m.competencia, 'YYYY-MM') AS ano_mes,
                        COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' AND l.status = 'PAGO' THEN l.valor ELSE 0 END), 0)::NUMERIC(14,2) AS receitas_pagas,
                        COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND l.status = 'PAGO' THEN l.valor ELSE 0 END), 0)::NUMERIC(14,2) AS despesas_pagas,
                        COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND l.status = 'PAGO' AND cat.grupo_dre = 'IMPOSTOS_SOBRE_RECEITA' THEN l.valor ELSE 0 END), 0)::NUMERIC(14,2) AS impostos_pagos,
                        COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' AND l.status IN ('PENDENTE', 'ATRASADO') THEN l.valor ELSE 0 END), 0)::NUMERIC(14,2) AS receitas_previstas,
                        COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' AND l.status IN ('PENDENTE', 'ATRASADO') THEN l.valor ELSE 0 END), 0)::NUMERIC(14,2) AS despesas_previstas
                    FROM meses m
                    LEFT JOIN {DB_SCHEMA}.lancamentos_financeiros l ON {join_sql}
                    LEFT JOIN {DB_SCHEMA}.categorias_financeiras cat ON cat.id = l.categoria_id
                    GROUP BY m.competencia
                )
                SELECT
                    a.competencia,
                    a.ano_mes,
                    a.receitas_pagas,
                    a.despesas_pagas,
                    a.impostos_pagos,
                    (a.receitas_pagas - a.despesas_pagas)::NUMERIC(14,2) AS resultado_realizado,
                    (%s::NUMERIC(14,2) + SUM(a.receitas_pagas - a.despesas_pagas) OVER (ORDER BY a.competencia))::NUMERIC(14,2) AS saldo_acumulado_realizado,
                    a.receitas_previstas,
                    a.despesas_previstas,
                    ((a.receitas_pagas + a.receitas_previstas) - (a.despesas_pagas + a.despesas_previstas))::NUMERIC(14,2) AS resultado_projetado,
                    (%s::NUMERIC(14,2) + SUM((a.receitas_pagas + a.receitas_previstas) - (a.despesas_pagas + a.despesas_previstas)) OVER (ORDER BY a.competencia))::NUMERIC(14,2) AS saldo_acumulado_projetado
                FROM agregado a
                ORDER BY a.competencia
            """
            cur.execute(query, join_params + params)
            rows = cur.fetchall()

    itens = []
    for r in rows:
        comp: date = r["competencia"]
        mes_num = comp.month
        itens.append(
            FluxoMensalItem(
                competencia=comp,
                ano_mes=r["ano_mes"],
                mes_num=mes_num,
                mes_label=f"{MESES_ABREV[mes_num]}/26",
                receitas_pagas=_to_float(r["receitas_pagas"]),
                despesas_pagas=_to_float(r["despesas_pagas"]),
                impostos_pagos=_to_float(r["impostos_pagos"]),
                resultado_realizado=_to_float(r["resultado_realizado"]),
                saldo_acumulado_realizado=_to_float(r["saldo_acumulado_realizado"]),
                receitas_previstas=_to_float(r["receitas_previstas"]),
                despesas_previstas=_to_float(r["despesas_previstas"]),
                resultado_projetado=_to_float(r["resultado_projetado"]),
                saldo_acumulado_projetado=_to_float(r["saldo_acumulado_projetado"]),
            )
        )

    return FluxoMensalResponse(saldo_inicial_base=saldo_base, itens=itens)


# ----------------------------------------------------------------------------
# 5. DRE GERENCIAL ESTRUTURADA
# ----------------------------------------------------------------------------
@app.get("/api/v1/dashboard/dre", response_model=DREResponse, tags=["Dashboard"])
def get_dre_gerencial(
    mes_inicio: int = Query(1, ge=1, le=12),
    mes_fim: int = Query(12, ge=1, le=12),
    conta_id: Optional[int] = Query(None, ge=1),
    centro_custo: Optional[str] = Query(None),
    regime: Literal["CAIXA", "COMPETENCIA"] = Query("CAIXA"),
):
    """Retorna a Demonstração do Resultado do Exercício (DRE) estruturada por grupos e categorias."""
    comp_inicio, comp_fim = _validar_intervalo_meses(mes_inicio, mes_fim)
    where_sql, params = _build_lancamento_filters(
        comp_inicio=comp_inicio,
        comp_fim=comp_fim,
        conta_id=conta_id,
        centro_custo=centro_custo,
        regime=regime,
    )

    with get_db_cursor() as cur:
        cur.execute(
            f"""
            SELECT
                cat.id AS categoria_id,
                cat.codigo AS categoria_codigo,
                cat.nome AS categoria_nome,
                cat.tipo,
                cat.grupo_dre,
                cat.classificacao_custo,
                cat.cor_hex,
                cat.ordem_dre,
                COALESCE(SUM(l.valor), 0)::NUMERIC(14,2) AS valor,
                COUNT(l.id)::INTEGER AS qtd_lancamentos
            FROM {DB_SCHEMA}.lancamentos_financeiros l
            INNER JOIN {DB_SCHEMA}.categorias_financeiras cat ON cat.id = l.categoria_id
            WHERE {where_sql}
            GROUP BY
                cat.id, cat.codigo, cat.nome, cat.tipo,
                cat.grupo_dre, cat.classificacao_custo, cat.cor_hex, cat.ordem_dre
            ORDER BY cat.ordem_dre, cat.id
            """,
            params,
        )
        rows = cur.fetchall()

    por_grupo: Dict[str, List[dict]] = defaultdict(list)
    for r in rows:
        por_grupo[r["grupo_dre"]].append(dict(r))

    receita_bruta = round(sum(_to_float(r["valor"]) for r in por_grupo["RECEITA_OPERACIONAL"]), 2)
    impostos = round(sum(_to_float(r["valor"]) for r in por_grupo["IMPOSTOS_SOBRE_RECEITA"]), 2)
    receita_liquida = round(receita_bruta - impostos, 2)
    custos_diretos = round(sum(_to_float(r["valor"]) for r in por_grupo["CUSTO_DIRETO"]), 2)
    lucro_bruto = round(receita_liquida - custos_diretos, 2)
    despesas_operacionais = round(sum(_to_float(r["valor"]) for r in por_grupo["DESPESA_OPERACIONAL"]), 2)
    ebitda = round(lucro_bruto - despesas_operacionais, 2)

    rec_fin_rows = [r for r in por_grupo["RESULTADO_FINANCEIRO"] if r["tipo"] == "RECEITA"]
    des_fin_rows = [r for r in por_grupo["RESULTADO_FINANCEIRO"] if r["tipo"] == "DESPESA"]
    receitas_financeiras = round(sum(_to_float(r["valor"]) for r in rec_fin_rows), 2)
    despesas_financeiras = round(sum(_to_float(r["valor"]) for r in des_fin_rows), 2)
    resultado_financeiro = round(receitas_financeiras - despesas_financeiras, 2)
    lucro_liquido = round(ebitda + resultado_financeiro, 2)

    def _build_linhas(items: List[dict]) -> List[DRELinha]:
        return [
            DRELinha(
                categoria_id=int(i["categoria_id"]),
                categoria_codigo=i["categoria_codigo"],
                categoria_nome=i["categoria_nome"],
                classificacao_custo=i["classificacao_custo"],
                cor_hex=i["cor_hex"],
                valor=_to_float(i["valor"]),
                percentual_receita_liquida=_pct(_to_float(i["valor"]), receita_liquida),
                qtd_lancamentos=int(i["qtd_lancamentos"]),
            )
            for i in items
        ]

    grupos = [
        DREGrupo(
            codigo="RECEITA_OPERACIONAL",
            titulo="(+) Receita Operacional Bruta",
            sinal="+",
            subtotal=receita_bruta,
            percentual_receita_liquida=_pct(receita_bruta, receita_liquida),
            linhas=_build_linhas(por_grupo["RECEITA_OPERACIONAL"]),
        ),
        DREGrupo(
            codigo="IMPOSTOS_SOBRE_RECEITA",
            titulo="(-) Deduções e Impostos sobre Receita",
            sinal="-",
            subtotal=impostos,
            percentual_receita_liquida=_pct(impostos, receita_liquida),
            linhas=_build_linhas(por_grupo["IMPOSTOS_SOBRE_RECEITA"]),
        ),
        DREGrupo(
            codigo="CUSTO_DIRETO",
            titulo="(-) Custos Diretos dos Serviços",
            sinal="-",
            subtotal=custos_diretos,
            percentual_receita_liquida=_pct(custos_diretos, receita_liquida),
            linhas=_build_linhas(por_grupo["CUSTO_DIRETO"]),
        ),
        DREGrupo(
            codigo="DESPESA_OPERACIONAL",
            titulo="(-) Despesas Operacionais (SG&A)",
            sinal="-",
            subtotal=despesas_operacionais,
            percentual_receita_liquida=_pct(despesas_operacionais, receita_liquida),
            linhas=_build_linhas(por_grupo["DESPESA_OPERACIONAL"]),
        ),
        DREGrupo(
            codigo="RESULTADO_FINANCEIRO",
            titulo="(+/-) Resultado Financeiro Líquido",
            sinal="+/-",
            subtotal=resultado_financeiro,
            percentual_receita_liquida=_pct(resultado_financeiro, receita_liquida),
            linhas=_build_linhas(por_grupo["RESULTADO_FINANCEIRO"]),
        ),
    ]

    return DREResponse(
        regime=regime,
        mes_inicio=mes_inicio,
        mes_fim=mes_fim,
        receita_bruta=receita_bruta,
        impostos_sobre_receita=impostos,
        receita_liquida=receita_liquida,
        custos_diretos=custos_diretos,
        lucro_bruto=lucro_bruto,
        despesas_operacionais=despesas_operacionais,
        ebitda=ebitda,
        receitas_financeiras=receitas_financeiras,
        despesas_financeiras=despesas_financeiras,
        resultado_financeiro=resultado_financeiro,
        lucro_liquido=lucro_liquido,
        margem_bruta_pct=_pct(lucro_bruto, receita_liquida),
        margem_ebitda_pct=_pct(ebitda, receita_liquida),
        margem_liquida_pct=_pct(lucro_liquido, receita_liquida),
        grupos=grupos,
    )


# ----------------------------------------------------------------------------
# 6. RANKING POR CATEGORIA E CENTRO DE CUSTO
# ----------------------------------------------------------------------------
@app.get("/api/v1/dashboard/categorias", response_model=CategoriasDashboardResponse, tags=["Dashboard"])
def get_categorias_dashboard(
    mes_inicio: int = Query(1, ge=1, le=12),
    mes_fim: int = Query(12, ge=1, le=12),
    tipo: Optional[Literal["RECEITA", "DESPESA"]] = Query(None),
    conta_id: Optional[int] = Query(None, ge=1),
    regime: Literal["CAIXA", "COMPETENCIA"] = Query("CAIXA"),
):
    """Retorna ranking de categorias financeiras e resumo por centro de custo."""
    comp_inicio, comp_fim = _validar_intervalo_meses(mes_inicio, mes_fim)
    where_cat_sql, params_cat = _build_lancamento_filters(
        comp_inicio=comp_inicio,
        comp_fim=comp_fim,
        conta_id=conta_id,
        regime=regime,
        tipo=tipo,
    )
    where_cc_sql, params_cc = _build_lancamento_filters(
        comp_inicio=comp_inicio,
        comp_fim=comp_fim,
        conta_id=conta_id,
        regime=regime,
    )

    with get_db_cursor() as cur:
        cur.execute(
            f"""
            SELECT
                cat.id AS categoria_id,
                cat.codigo,
                cat.nome,
                cat.tipo,
                cat.grupo_dre,
                cat.classificacao_custo,
                cat.cor_hex,
                COALESCE(SUM(l.valor), 0)::NUMERIC(14,2) AS valor_total,
                COUNT(l.id)::INTEGER AS qtd_lancamentos
            FROM {DB_SCHEMA}.lancamentos_financeiros l
            INNER JOIN {DB_SCHEMA}.categorias_financeiras cat ON cat.id = l.categoria_id
            WHERE {where_cat_sql}
            GROUP BY cat.id, cat.codigo, cat.nome, cat.tipo, cat.grupo_dre, cat.classificacao_custo, cat.cor_hex
            ORDER BY valor_total DESC
            """,
            params_cat,
        )
        cat_rows = cur.fetchall()

        cur.execute(
            f"""
            SELECT
                l.centro_custo,
                COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' THEN l.valor ELSE 0 END), 0)::NUMERIC(14,2) AS receitas,
                COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' THEN l.valor ELSE 0 END), 0)::NUMERIC(14,2) AS despesas,
                COUNT(l.id)::INTEGER AS qtd_lancamentos
            FROM {DB_SCHEMA}.lancamentos_financeiros l
            WHERE {where_cc_sql}
            GROUP BY l.centro_custo
            ORDER BY receitas DESC, despesas DESC
            """,
            params_cc,
        )
        cc_rows = cur.fetchall()

    # Percentual calculado sobre o total do respectivo tipo (RECEITA ou DESPESA)
    totais_por_tipo = {
        "RECEITA": sum(_to_float(r["valor_total"]) for r in cat_rows if r["tipo"] == "RECEITA"),
        "DESPESA": sum(_to_float(r["valor_total"]) for r in cat_rows if r["tipo"] == "DESPESA"),
    }

    categorias = [
        CategoriaRankingItem(
            categoria_id=int(r["categoria_id"]),
            codigo=r["codigo"],
            nome=r["nome"],
            tipo=r["tipo"],
            grupo_dre=r["grupo_dre"],
            classificacao_custo=r["classificacao_custo"],
            cor_hex=r["cor_hex"],
            valor_total=_to_float(r["valor_total"]),
            percentual=_pct(_to_float(r["valor_total"]), totais_por_tipo[r["tipo"]]),
            qtd_lancamentos=int(r["qtd_lancamentos"]),
        )
        for r in cat_rows
    ]

    centros_custo = []
    for r in cc_rows:
        rec = _to_float(r["receitas"])
        desp = _to_float(r["despesas"])
        centros_custo.append(
            CentroCustoItem(
                centro_custo=r["centro_custo"],
                receitas=rec,
                despesas=desp,
                resultado=round(rec - desp, 2),
                qtd_lancamentos=int(r["qtd_lancamentos"]),
            )
        )

    return CategoriasDashboardResponse(
        regime=regime,
        mes_inicio=mes_inicio,
        mes_fim=mes_fim,
        categorias=categorias,
        centros_custo=centros_custo,
    )


# ----------------------------------------------------------------------------
# 7. SALDOS DAS CONTAS BANCÁRIAS
# ----------------------------------------------------------------------------
@app.get("/api/v1/contas", response_model=ContasResponse, tags=["Contas Bancárias"])
def get_contas_bancarias():
    """Retorna os saldos iniciais, atuais (pagos) e projetados de todas as contas ativas."""
    with get_db_cursor() as cur:
        cur.execute(f"SELECT * FROM {DB_SCHEMA}.vw_saldos_bancarios WHERE ativo = TRUE ORDER BY id")
        rows = cur.fetchall()

    contas = [
        ContaBancariaItem(
            id=int(r["id"]),
            codigo=r["codigo"],
            nome=r["nome"],
            instituicao=r["instituicao"],
            tipo_conta=r["tipo_conta"],
            agencia=r["agencia"],
            numero_conta=r["numero_conta"],
            moeda=r["moeda"],
            cor_hex=r["cor_hex"],
            saldo_inicial=_to_float(r["saldo_inicial"]),
            total_entradas_pagas=_to_float(r["total_entradas_pagas"]),
            total_saidas_pagas=_to_float(r["total_saidas_pagas"]),
            saldo_atual=_to_float(r["saldo_atual"]),
            entradas_previstas=_to_float(r["entradas_previstas"]),
            saidas_previstas=_to_float(r["saidas_previstas"]),
            saldo_projetado=_to_float(r["saldo_projetado"]),
        )
        for r in rows
    ]

    return ContasResponse(
        total_saldo_inicial=round(sum(c.saldo_inicial for c in contas), 2),
        total_saldo_atual=round(sum(c.saldo_atual for c in contas), 2),
        total_saldo_projetado=round(sum(c.saldo_projetado for c in contas), 2),
        contas=contas,
    )


# ----------------------------------------------------------------------------
# 8. LANÇAMENTOS PAGINADOS E FILTRÁVEIS
# ----------------------------------------------------------------------------
@app.get("/api/v1/lancamentos", response_model=LancamentosPaginadosResponse, tags=["Lançamentos"])
def get_lancamentos(
    mes_inicio: int = Query(1, ge=1, le=12),
    mes_fim: int = Query(12, ge=1, le=12),
    tipo: Optional[Literal["RECEITA", "DESPESA"]] = Query(None),
    status: Optional[Literal["PAGO", "PENDENTE", "ATRASADO"]] = Query(None),
    conta_id: Optional[int] = Query(None, ge=1),
    categoria_id: Optional[int] = Query(None, ge=1),
    centro_custo: Optional[str] = Query(None),
    busca: Optional[str] = Query(None, max_length=100, description="Busca em descrição, contraparte ou documento"),
    ordenar_por: Literal["data_vencimento", "competencia", "valor", "status", "id"] = Query("data_vencimento"),
    ordem: Literal["asc", "desc"] = Query("desc"),
    limit: int = Query(25, ge=1, le=250),
    offset: int = Query(0, ge=0),
):
    """Lista lançamentos financeiros com paginação, ordenação segura e filtros combinados."""
    comp_inicio, comp_fim = _validar_intervalo_meses(mes_inicio, mes_fim)
    where_sql, params = _build_lancamento_filters(
        comp_inicio=comp_inicio,
        comp_fim=comp_fim,
        conta_id=conta_id,
        centro_custo=centro_custo,
        tipo=tipo,
        status=status,
        categoria_id=categoria_id,
        busca=busca,
    )

    order_columns = {
        "data_vencimento": "l.data_vencimento",
        "competencia": "l.competencia",
        "valor": "l.valor",
        "status": "l.status",
        "id": "l.id",
    }
    order_col = order_columns[ordenar_por]
    order_dir = "ASC" if ordem == "asc" else "DESC"

    with get_db_cursor() as cur:
        cur.execute(
            f"""
            SELECT
                COUNT(l.id) AS total,
                COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' THEN l.valor ELSE 0 END), 0) AS soma_receitas,
                COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' THEN l.valor ELSE 0 END), 0) AS soma_despesas
            FROM {DB_SCHEMA}.lancamentos_financeiros l
            WHERE {where_sql}
            """,
            params,
        )
        totals = cur.fetchone()

        cur.execute(
            f"""
            SELECT
                l.id,
                l.conta_id,
                cb.codigo AS conta_codigo,
                cb.nome AS conta_nome,
                l.categoria_id,
                cat.codigo AS categoria_codigo,
                cat.nome AS categoria_nome,
                cat.grupo_dre,
                l.tipo,
                l.descricao,
                l.contraparte,
                l.centro_custo,
                l.competencia,
                l.data_vencimento,
                l.data_pagamento,
                l.valor,
                l.status,
                l.forma_pagamento,
                l.documento_ref
            FROM {DB_SCHEMA}.lancamentos_financeiros l
            INNER JOIN {DB_SCHEMA}.contas_bancarias cb ON cb.id = l.conta_id
            INNER JOIN {DB_SCHEMA}.categorias_financeiras cat ON cat.id = l.categoria_id
            WHERE {where_sql}
            ORDER BY {order_col} {order_dir}, l.id DESC
            LIMIT %s OFFSET %s
            """,
            params + [limit, offset],
        )
        rows = cur.fetchall()

    itens = [
        LancamentoItem(
            id=int(r["id"]),
            conta_id=int(r["conta_id"]),
            conta_codigo=r["conta_codigo"],
            conta_nome=r["conta_nome"],
            categoria_id=int(r["categoria_id"]),
            categoria_codigo=r["categoria_codigo"],
            categoria_nome=r["categoria_nome"],
            grupo_dre=r["grupo_dre"],
            tipo=r["tipo"],
            descricao=r["descricao"],
            contraparte=r["contraparte"],
            centro_custo=r["centro_custo"],
            competencia=r["competencia"],
            data_vencimento=r["data_vencimento"],
            data_pagamento=r["data_pagamento"],
            valor=_to_float(r["valor"]),
            status=r["status"],
            forma_pagamento=r["forma_pagamento"],
            documento_ref=r["documento_ref"],
        )
        for r in rows
    ]

    return LancamentosPaginadosResponse(
        total=int(totals["total"]),
        limit=limit,
        offset=offset,
        soma_receitas_filtradas=_to_float(totals["soma_receitas"]),
        soma_despesas_filtradas=_to_float(totals["soma_despesas"]),
        itens=itens,
    )
