"""
Configurações seguras do Backend FastAPI — Vértice Consultoria & Analytics Ltda.
Carrega parâmetros de ambiente (.env) com isolamento de segredos e validação de schema.
"""

import os
import re
from pathlib import Path
from urllib.parse import quote_plus
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"

if ENV_PATH.exists():
    load_dotenv(ENV_PATH, override=True)
else:
    load_dotenv(BASE_DIR / ".env.example")

DB_HOST = os.getenv("DB_HOST", "localhost")
DB_PORT = os.getenv("DB_PORT", "6543")
DB_NAME = os.getenv("DB_NAME", "postgres")
DB_USER = os.getenv("DB_USER", "postgres")
DB_PASSWORD = os.getenv("DB_PASSWORD", "")

DB_SCHEMA = os.getenv("DB_SCHEMA", "demo_financeiro").strip()
if not re.fullmatch(r"[a-z_][a-z0-9_]*", DB_SCHEMA):
    raise ValueError(f"Nome de schema inválido em DB_SCHEMA: {DB_SCHEMA!r}")

if DB_PASSWORD and DB_PASSWORD != "COLE_SUA_SENHA_AQUI":
    DATABASE_URL = (
        f"postgresql://{DB_USER}:{quote_plus(DB_PASSWORD)}"
        f"@{DB_HOST}:{DB_PORT}/{DB_NAME}?sslmode=require"
    )
else:
    DATABASE_URL = os.getenv("DATABASE_URL", "")

API_HOST = os.getenv("API_HOST", "0.0.0.0")
API_PORT = int(os.getenv("API_PORT", "8002"))

_raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:5500,http://127.0.0.1:5500")
CORS_ORIGINS = [origin.strip() for origin in _raw_origins.split(",") if origin.strip()]

RATE_LIMIT_PER_MIN = int(os.getenv("RATE_LIMIT_PER_MIN", "120"))
