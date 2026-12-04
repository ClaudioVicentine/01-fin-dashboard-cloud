/**
 * Configurações de Ambiente do Frontend — Vértice Financeiro
 * Para conectar ao backend HTTPS na Oracle Cloud / Cloudflare Tunnel em produção,
 * preencha `PROD_API_URL` abaixo (ex.: "https://api-vertice.seudominio.com/api/v1")
 * ou defina `window.VERTICE_API_URL` antes do carregamento deste arquivo.
 * Se permanecer vazio em produção, o sistema inicia diretamente em Modo Demo Offline.
 */
(function () {
  const PROD_API_URL = "https://pirates-mission-brussels-stages.trycloudflare.com/api/v1";
  const host = window.location.hostname;
  const isLocal = host === "localhost" || host === "127.0.0.1" || window.location.protocol === "file:";

  window.VERTICE_CONFIG = {
    API_BASE_URL: window.VERTICE_API_URL || (isLocal ? "http://127.0.0.1:8002/api/v1" : PROD_API_URL),
    FALLBACK_JSON_URL: "data/fallback_2026.json",
    REQUEST_TIMEOUT_MS: 3500,
    DEFAULT_THEME: "corporate-blue",
    DEFAULT_LANG: "pt",
  };
})();
