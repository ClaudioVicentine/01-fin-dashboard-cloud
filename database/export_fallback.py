"""
Exporta snapshot completo do schema `demo_financeiro` (Supabase) para fallback offline do Frontend:
  - frontend/data/fallback_2026.json
  - frontend/js/fallback_data.js (suporte a abertura direta via file:// sem erros de CORS)
"""

from datetime import date, datetime
from decimal import Decimal
import json
import os
from pathlib import Path
from urllib.parse import quote_plus
from dotenv import load_dotenv
import psycopg2
from psycopg2.extras import RealDictCursor

ROOT_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = ROOT_DIR / "backend" / ".env"
JSON_OUT = ROOT_DIR / "frontend" / "data" / "fallback_2026.json"
JS_OUT = ROOT_DIR / "frontend" / "js" / "fallback_data.js"

load_dotenv(ENV_PATH, override=True)

DB_HOST = os.getenv("DB_HOST", "")
DB_PORT = os.getenv("DB_PORT", "6543")
DB_NAME = os.getenv("DB_NAME", "postgres")
DB_USER = os.getenv("DB_USER", "postgres")
DB_PASSWORD = os.getenv("DB_PASSWORD", "")
DB_SCHEMA = os.getenv("DB_SCHEMA", "demo_financeiro")

DATABASE_URL = f"postgresql://{DB_USER}:{quote_plus(DB_PASSWORD)}@{DB_HOST}:{DB_PORT}/{DB_NAME}?sslmode=require"


def _json_default(obj):
    if isinstance(obj, (date, datetime)):
        return obj.isoformat()
    if isinstance(obj, Decimal):
        return round(float(obj), 2)
    raise TypeError(f"Tipo não serializável: {type(obj)}")


def main():
    conn = psycopg2.connect(DATABASE_URL)
    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(f"SELECT * FROM {DB_SCHEMA}.vw_saldos_bancarios WHERE ativo = TRUE ORDER BY id;")
            contas = [dict(r) for r in cur.fetchall()]

            cur.execute(
                f"""
                SELECT
                    cat.id, cat.codigo, cat.nome, cat.tipo, cat.grupo_dre,
                    cat.classificacao_custo, cat.cor_hex, cat.ordem_dre, cat.ativo,
                    COUNT(l.id)::INTEGER AS qtd_lancamentos,
                    COALESCE(SUM(CASE WHEN l.status = 'PAGO' THEN l.valor ELSE 0 END), 0)::NUMERIC(14,2) AS valor_caixa,
                    COALESCE(SUM(l.valor), 0)::NUMERIC(14,2) AS valor_competencia
                FROM {DB_SCHEMA}.categorias_financeiras cat
                LEFT JOIN {DB_SCHEMA}.lancamentos_financeiros l ON l.categoria_id = cat.id
                WHERE cat.ativo = TRUE
                GROUP BY cat.id, cat.codigo, cat.nome, cat.tipo, cat.grupo_dre,
                         cat.classificacao_custo, cat.cor_hex, cat.ordem_dre, cat.ativo
                ORDER BY cat.ordem_dre, cat.id;
                """
            )
            categorias = [dict(r) for r in cur.fetchall()]

            cur.execute(
                f"""
                SELECT
                    l.id, l.conta_id, cb.codigo AS conta_codigo, cb.nome AS conta_nome,
                    l.categoria_id, cat.codigo AS categoria_codigo, cat.nome AS categoria_nome,
                    cat.grupo_dre, cat.classificacao_custo, l.tipo, l.descricao, l.contraparte,
                    l.centro_custo, l.competencia, l.data_vencimento, l.data_pagamento,
                    l.valor, l.status, l.forma_pagamento, l.documento_ref, l.observacao
                FROM {DB_SCHEMA}.lancamentos_financeiros l
                INNER JOIN {DB_SCHEMA}.contas_bancarias cb ON cb.id = l.conta_id
                INNER JOIN {DB_SCHEMA}.categorias_financeiras cat ON cat.id = l.categoria_id
                ORDER BY l.data_vencimento DESC, l.id DESC;
                """
            )
            lancamentos = [dict(r) for r in cur.fetchall()]

            cur.execute(f"SELECT * FROM {DB_SCHEMA}.vw_fluxo_mensal ORDER BY competencia;")
            fluxo_mensal = [dict(r) for r in cur.fetchall()]

            cur.execute(
                f"""
                SELECT DISTINCT TO_CHAR(DATE_TRUNC('month', competencia), 'YYYY-MM') AS ano_mes
                FROM {DB_SCHEMA}.lancamentos_financeiros ORDER BY ano_mes;
                """
            )
            competencias = [r["ano_mes"] for r in cur.fetchall()]

            cur.execute(f"SELECT DISTINCT centro_custo FROM {DB_SCHEMA}.lancamentos_financeiros ORDER BY centro_custo;")
            centros_custo = [r["centro_custo"] for r in cur.fetchall()]

        payload = {
            "generated_at_utc": datetime.utcnow().isoformat() + "Z",
            "empresa": {
                "nome_fantasia": "Vértice Consultoria & Analytics",
                "razao_social": "Vértice Consultoria & Analytics Ltda. (Demo)",
                "segmento": "Consultoria de Gestão, Tecnologia & Dados B2B",
                "exercicio": 2026,
                "data_referencia": "2026-12-02",
                "moeda": "BRL",
            },
            "competencias": competencias,
            "centros_custo": centros_custo,
            "contas_resumo": {
                "total_saldo_inicial": round(sum(float(c["saldo_inicial"]) for c in contas), 2),
                "total_saldo_atual": round(sum(float(c["saldo_atual"]) for c in contas), 2),
                "total_saldo_projetado": round(sum(float(c["saldo_projetado"]) for c in contas), 2),
                "contas": contas,
            },
            "categorias": categorias,
            "lancamentos": lancamentos,
            "fluxo_mensal": fluxo_mensal,
        }

        JSON_OUT.parent.mkdir(parents=True, exist_ok=True)
        JS_OUT.parent.mkdir(parents=True, exist_ok=True)

        json_text = json.dumps(payload, indent=2, ensure_ascii=False, default=_json_default)
        JSON_OUT.write_text(json_text, encoding="utf-8")

        compact_json = json.dumps(payload, separators=(",", ":"), ensure_ascii=False, default=_json_default)
        JS_OUT.write_text(
            "// Snapshot offline gerado automaticamente a partir do Supabase (demo_financeiro)\n"
            f"window.VERTICE_FALLBACK_DATA = {compact_json};\n",
            encoding="utf-8",
        )

        print(
            f"Exportado com sucesso: {len(contas)} contas, {len(categorias)} categorias, "
            f"{len(lancamentos)} lancamentos, {len(fluxo_mensal)} meses."
        )
    finally:
        conn.close()


if __name__ == "__main__":
    main()
