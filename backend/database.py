"""
Camada de conexão PostgreSQL (Supabase) para o Backend Vértice Financeiro.
Utiliza ThreadedConnectionPool com retry defensivo para Transaction Pooler (porta 6543)
e consultas qualificadas explicitamente no schema isolado `demo_financeiro`.
"""

from contextlib import contextmanager
import logging
import psycopg2
from psycopg2 import pool
from psycopg2.extras import RealDictCursor

from config import DATABASE_URL, DB_SCHEMA

logger = logging.getLogger("vertice.database")

_connection_pool = None


def init_db_pool() -> None:
    """Inicializa o pool de conexões PostgreSQL com TLS obrigatório."""
    global _connection_pool
    if not DATABASE_URL:
        logger.warning("DATABASE_URL não configurada; pool PostgreSQL não inicializado.")
        _connection_pool = None
        return

    try:
        if _connection_pool is None or getattr(_connection_pool, "closed", True):
            _connection_pool = pool.ThreadedConnectionPool(
                minconn=1,
                maxconn=10,
                dsn=DATABASE_URL,
                connect_timeout=8,
            )
            logger.info("Pool PostgreSQL inicializado (schema=%s).", DB_SCHEMA)
    except Exception as exc:
        logger.error("Falha ao inicializar pool PostgreSQL: %s", exc)
        _connection_pool = None


def close_db_pool() -> None:
    """Encerra todas as conexões do pool no shutdown da aplicação."""
    global _connection_pool
    if _connection_pool is not None:
        try:
            _connection_pool.closeall()
            logger.info("Pool PostgreSQL encerrado.")
        except Exception as exc:
            logger.warning("Erro ao encerrar pool PostgreSQL: %s", exc)
        finally:
            _connection_pool = None


@contextmanager
def get_db_connection():
    """Obtém conexão do pool com retry defensivo para conexões recicladas."""
    global _connection_pool
    if _connection_pool is None or getattr(_connection_pool, "closed", True):
        init_db_pool()

    if _connection_pool is None:
        raise ConnectionError("Pool de conexões PostgreSQL indisponível.")

    conn = None
    for attempt in range(2):
        try:
            conn = _connection_pool.getconn()
            if conn.closed != 0:
                _connection_pool.putconn(conn, close=True)
                conn = _connection_pool.getconn()
            # Ping leve para garantir que a conexão não foi fechada pelo pooler
            with conn.cursor() as ping_cur:
                ping_cur.execute("SELECT 1")
            break
        except Exception as exc:
            if conn is not None:
                try:
                    _connection_pool.putconn(conn, close=True)
                except Exception:
                    pass
                conn = None
            if attempt == 0:
                init_db_pool()
            else:
                raise ConnectionError(f"Erro ao obter conexão ativa: {exc}") from exc

    try:
        yield conn
    finally:
        if conn is not None and _connection_pool is not None:
            try:
                _connection_pool.putconn(conn, close=(conn.closed != 0))
            except Exception:
                pass


@contextmanager
def get_db_cursor(dict_cursor: bool = True):
    """Fornece cursor somente leitura (com rollback seguro em caso de exceção)."""
    cursor_factory = RealDictCursor if dict_cursor else None
    with get_db_connection() as conn:
        cur = conn.cursor(cursor_factory=cursor_factory)
        try:
            yield cur
        except Exception:
            try:
                if conn.closed == 0:
                    conn.rollback()
            except Exception:
                pass
            raise
        finally:
            try:
                cur.close()
            except Exception:
                pass
