"""
Script de aplicação e auditoria do schema isolado `demo_financeiro` no Supabase.
Executa `database/schema_and_seed.sql` em transação única e imprime métricas de conferência.
"""

from pathlib import Path
import os
from urllib.parse import quote_plus
from dotenv import load_dotenv
import psycopg2

ROOT_DIR = Path(__file__).resolve().parent.parent
SQL_PATH = ROOT_DIR / "database" / "schema_and_seed.sql"
ENV_PATH = ROOT_DIR / "backend" / ".env"

if not ENV_PATH.exists():
    raise FileNotFoundError(f"Arquivo .env não encontrado em {ENV_PATH}")

load_dotenv(ENV_PATH, override=True)

DB_HOST = os.getenv("DB_HOST", "")
DB_PORT = os.getenv("DB_PORT", "6543")
DB_NAME = os.getenv("DB_NAME", "postgres")
DB_USER = os.getenv("DB_USER", "postgres")
DB_PASSWORD = os.getenv("DB_PASSWORD", "")

if not DB_HOST or not DB_PASSWORD or DB_PASSWORD == "COLE_SUA_SENHA_AQUI":
    raise ValueError("Credenciais de banco inválidas ou não configuradas em backend/.env")

DATABASE_URL = f"postgresql://{DB_USER}:{quote_plus(DB_PASSWORD)}@{DB_HOST}:{DB_PORT}/{DB_NAME}?sslmode=require"


def main():
    sql_content = SQL_PATH.read_text(encoding="utf-8")
    print(f"Conectando ao PostgreSQL ({DB_HOST}:{DB_PORT}/{DB_NAME})...")

    conn = psycopg2.connect(DATABASE_URL)
    try:
        with conn.cursor() as cur:
            print("Executando database/schema_and_seed.sql...")
            cur.execute(sql_content)
        conn.commit()
        print("Schema demo_financeiro criado e populado com sucesso!\n")

        with conn.cursor() as cur:
            print("=== AUDITORIA DO SCHEMA demo_financeiro ===")
            cur.execute("""
                SELECT table_name, table_type
                FROM information_schema.tables
                WHERE table_schema = 'demo_financeiro'
                ORDER BY table_type, table_name;
            """)
            for name, ttype in cur.fetchall():
                print(f"  - [{ttype}] demo_financeiro.{name}")

            print("\n=== RLS ATIVO NAS TABELAS ===")
            cur.execute("""
                SELECT relname, relrowsecurity, relforcerowsecurity
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'demo_financeiro' AND c.relkind = 'r'
                ORDER BY relname;
            """)
            for rel, rls, force_rls in cur.fetchall():
                print(f"  - {rel}: RLS={rls}, FORCE={force_rls}")

            print("\n=== CONTAGENS ===")
            for tbl in ("contas_bancarias", "categorias_financeiras", "lancamentos_financeiros"):
                cur.execute(f"SELECT COUNT(*) FROM demo_financeiro.{tbl};")
                print(f"  - {tbl}: {cur.fetchone()[0]} registros")

            print("\n=== SALDOS BANCÁRIOS (vw_saldos_bancarios) ===")
            cur.execute("""
                SELECT codigo, nome, saldo_inicial, total_entradas_pagas, total_saidas_pagas,
                       saldo_atual, entradas_previstas, saidas_previstas, saldo_projetado
                FROM demo_financeiro.vw_saldos_bancarios;
            """)
            total_ini = total_atual = total_proj = 0.0
            for row in cur.fetchall():
                cod, nome, ini, ent, sai, atual, eprev, sprev, proj = row
                total_ini += float(ini)
                total_atual += float(atual)
                total_proj += float(proj)
                print(
                    f"  - {cod:10s} | Inicial: R$ {ini:>10,.2f} | Atual: R$ {atual:>10,.2f} | Projetado: R$ {proj:>10,.2f}"
                )
            print(
                f"  TOTAL CONSOLIDADO -> Inicial: R$ {total_ini:,.2f} | Atual: R$ {total_atual:,.2f} | Projetado: R$ {total_proj:,.2f}"
            )

            print("\n=== FLUXO MENSAL 2026 (vw_fluxo_mensal) ===")
            cur.execute("""
                SELECT ano_mes, receitas_pagas, despesas_pagas, impostos_pagos,
                       resultado_realizado, saldo_acumulado_realizado,
                       receitas_previstas, despesas_previstas, saldo_acumulado_projetado
                FROM demo_financeiro.vw_fluxo_mensal;
            """)
            for row in cur.fetchall():
                mes, rp, dp, ip, rr, sr, rprev, dprev, sp = row
                print(
                    f"  - {mes} | Rec Pagas: R$ {rp:>10,.2f} | Desp Pagas: R$ {dp:>10,.2f} "
                    f"| Res: R$ {rr:>9,.2f} | Saldo Real: R$ {sr:>10,.2f} "
                    f"| Prev (+{rprev:,.0f} / -{dprev:,.0f})"
                )

            print("\n=== RESUMO POR STATUS ===")
            cur.execute("""
                SELECT status, tipo, COUNT(*), SUM(valor)
                FROM demo_financeiro.lancamentos_financeiros
                GROUP BY status, tipo
                ORDER BY status, tipo;
            """)
            for st, tp, cnt, sm in cur.fetchall():
                print(f"  - {st:10s} | {tp:8s} | {cnt:3d} lanç. | R$ {sm:>12,.2f}")

    finally:
        conn.close()


if __name__ == "__main__":
    main()
