# Guia de Deploy em Nuvem & Publicação — Vértice Financeiro

Este roteiro descreve passo a passo como colocar toda a arquitetura 3 camadas em produção usando camadas gratuitas (**Supabase** + **Oracle Cloud Always Free** + **Cloudflare Pages**) e publicar o repositório no **GitHub** sem expor credenciais.

```mermaid
flowchart LR
    U["Usuário / Recrutador\n(HTTPS)"] --> CF["Cloudflare Pages\n(frontend/ Zero-Build)"]
    CF -->|"GET JSON / Fallback Offline"| TUN["Cloudflare Tunnel ou Nginx HTTPS"]
    TUN -->|"127.0.0.1:8002"| API["Oracle Cloud VM (Ubuntu)\nFastAPI + Uvicorn (systemd)"]
    API -->|"TLS Porta 6543 (Pooler)"| DB["Supabase PostgreSQL 17\nSchema demo_financeiro"]
```

---

## Etapa 1 — Banco de Dados no Supabase (`demo_financeiro`)

O banco roda em um **schema isolado** chamado `demo_financeiro`, sem alterar absolutamente nada no schema `public`.

### Opção A — Via Script Python (Local ou na VM)
1. Configure `backend/.env` a partir de [`backend/.env.example`](../backend/.env.example) com o host do **Supavisor Transaction Pooler** (porta `6543`, `sslmode=require`), usuário `postgres.<SEU_PROJECT_REF>` e sua senha.
2. Execute:
   ```bash
   python database/apply_schema.py
   ```
   O script cria o schema, as 3 tabelas (`contas_bancarias`, `categorias_financeiras`, `lancamentos_financeiros`), o trigger, as 3 views (`security_invoker`), as políticas RLS somente leitura e popula os 238 lançamentos fictícios de 2026 em transação única.

### Opção B — Via SQL Editor do Supabase
1. Acesse **Supabase Dashboard → SQL Editor → New query**.
2. Cole o conteúdo completo de [`database/schema_and_seed.sql`](../database/schema_and_seed.sql) e clique em **Run**.

### Atualizando o Snapshot Offline (Sempre que alterar os dados)
```bash
python database/export_fallback.py
```
Isso atualiza [`frontend/data/fallback_2026.json`](../frontend/data/fallback_2026.json) e [`frontend/js/fallback_data.js`](../frontend/js/fallback_data.js) mantendo paridade exata com o PostgreSQL.

> [!NOTE]
> Como o **Supavisor Transaction Pooler** (porta `6543`) reutiliza conexões entre transações, todas as consultas em [`backend/database.py`](../backend/database.py) e [`backend/main.py`](../backend/main.py) qualificam explicitamente os objetos com `demo_financeiro.<nome>`.

---

## Etapa 2 — Backend FastAPI na Oracle Cloud (OCI Always Free VM — Ubuntu)

Conecte-se à sua VM Ubuntu na Oracle Cloud via SSH e prepare o ambiente em `/opt/vertice-financeiro`:

```bash
sudo apt update && sudo apt install -y python3-venv python3-pip git curl
sudo mkdir -p /opt/vertice-financeiro
sudo chown -R ubuntu:ubuntu /opt/vertice-financeiro

git clone https://github.com/ClaudioVicentine/01-fin-dashboard-cloud.git /opt/vertice-financeiro
cd /opt/vertice-financeiro/backend

python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
```

### Configurar variáveis de ambiente (`.env`)
```bash
cp /opt/vertice-financeiro/backend/.env.example /opt/vertice-financeiro/backend/.env
nano /opt/vertice-financeiro/backend/.env
chmod 600 /opt/vertice-financeiro/backend/.env
```
Preencha no `.env`:
- `DB_HOST`, `DB_PORT=6543`, `DB_NAME=postgres`, `DB_USER`, `DB_PASSWORD`, `DB_SCHEMA=demo_financeiro`
- `API_HOST=127.0.0.1` e `API_PORT=8002` (mantendo o Uvicorn escutando apenas em loopback atrás do túnel/proxy)
- `CORS_ORIGINS=https://SEU_PROJETO.pages.dev,https://seu-dominio-custom.com`

### Instalar e iniciar o serviço `systemd`
*(O arquivo já vem configurado com `--workers 1`, ideal para VMs **AMD Micro de 1 GB RAM**; em VMs ARM com mais memória você pode subir para `--workers 2`.)*
```bash
sudo cp /opt/vertice-financeiro/deploy/vertice-financeiro-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now vertice-financeiro-api
sudo systemctl status vertice-financeiro-api
```

### Verificar saúde local na VM
```bash
curl -s http://127.0.0.1:8002/api/v1/health
```
Resposta esperada: `{"status":"ok","database":"connected","schema":"demo_financeiro"}` (HTTP 200).

Para acompanhar logs em tempo real:
```bash
sudo journalctl -u vertice-financeiro-api -f
```

---

## Etapa 3 — Exposição HTTPS Segura da API

Nunca exponha a porta `8002` diretamente em HTTP puro na internet. Escolha uma das duas opções abaixo:

### Opção A (Recomendada) — Cloudflare Tunnel (`cloudflared`)
Não exige abrir portas (`80`/`443`/`8002`) no Security List/Firewall da Oracle Cloud e entrega HTTPS automático com proteção DDoS na borda da Cloudflare:

```bash
# Instalar cloudflared (Ubuntu ARM64/AMD64)
curl -L --output cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$(dpkg --print-architecture).deb
sudo dpkg -i cloudflared.deb

# Autenticar e criar túnel
cloudflared tunnel login
cloudflared tunnel create vertice-api
```
Crie `/etc/cloudflared/config.yml`:
```yaml
tunnel: <UUID_DO_TUNEL>
credentials-file: /root/.cloudflared/<UUID_DO_TUNEL>.json

ingress:
  - hostname: api-vertice.seudominio.com
    service: http://127.0.0.1:8002
  - service: http_status:404
```
Registre o DNS e ative o serviço:
```bash
cloudflared tunnel route dns vertice-api api-vertice.seudominio.com
sudo cloudflared service install
sudo systemctl enable --now cloudflared
```

### Opção B — Nginx + Certbot (Let's Encrypt)
Caso utilize DNS próprio apontado para o IP público da VM Oracle (com portas `80` e `443` liberadas na VCN e no `ufw`/`iptables`):

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
sudo cp /opt/vertice-financeiro/deploy/nginx_vertice_api.conf.example /etc/nginx/sites-available/vertice-api
sudo nano /etc/nginx/sites-available/vertice-api   # substitua api-vertice.seudominio.com
sudo ln -s /etc/nginx/sites-available/vertice-api /etc/nginx/sites-enabled/
sudo certbot --nginx -d api-vertice.seudominio.com
sudo nginx -t && sudo systemctl reload nginx
```

---

## Etapa 4 — Frontend na Cloudflare Pages (Zero-Build)

O frontend é 100% estático (HTML5, CSS3, JavaScript vanilla + bibliotecas `Chart.js` e `ExcelJS` empacotadas em `frontend/js/vendor/`), portanto **não requer Node.js nem etapa de build**.

1. Antes de enviar ao GitHub, edite [`frontend/js/config.js`](../frontend/js/config.js) e preencha `PROD_API_URL`:
   ```js
   const PROD_API_URL = "https://api-vertice.seudominio.com/api/v1";
   ```
   *(Se deixar `""`, o frontend publicado subirá diretamente no **Modo Demo Offline**, funcionando 100% sem backend).*
2. No painel da Cloudflare: **Workers & Pages → Create → Pages → Connect to Git**.
3. Selecione seu repositório GitHub e configure:
   - **Production branch**: `main`
   - **Framework preset**: `None`
   - **Build command**: *(deixe em branco)*
   - **Build output directory**: `frontend`
4. Clique em **Save and Deploy**.
5. Assim que receber a URL `https://seu-projeto.pages.dev`, adicione-a ao `CORS_ORIGINS` do arquivo `/opt/vertice-financeiro/backend/.env` na VM Oracle e reinicie o serviço:
   ```bash
   sudo systemctl restart vertice-financeiro-api
   ```

> [!TIP]
> **Resiliência contra pausa do Free Tier:** No plano gratuito do Supabase, projetos sem tráfego por 7 dias podem ser pausados. Mesmo nesse cenário, ao abrir a URL na Cloudflare Pages, o frontend aguarda até `3,5s` (`REQUEST_TIMEOUT_MS`), alterna automaticamente para **`Modo Demo Offline`** usando o snapshot local e mantém planilhas, filtros, gráficos Chart.js, DRE e exportação `.xlsx` 100% operacionais.

---

## Etapa 5 — Publicação Segura no GitHub

Antes do primeiro commit, confirme que nenhum arquivo sensível será rastreado (o [`.gitignore`](../.gitignore) já bloqueia `backend/.env`, `.venv/`, `__pycache__/`, `*.pem`, `*.key` e `*.log`):

```bash
cd /caminho/para/01_fin_dashboard_cloud
git init
git branch -M main
git status
```

**Checklist obrigatório antes de `git add` / `git commit`:**
- [ ] `backend/.env` **NÃO** aparece em `git status`
- [ ] Apenas `backend/.env.example` aparece (contendo placeholders `SEU_PROJECT_REF` e `COLE_SUA_SENHA_AQUI`)
- [ ] Nenhuma pasta `__pycache__/` ou `.venv/` está listada

Em seguida, faça o push:
```bash
git add .
git commit -m "feat: sistema ERP financeiro cloud Vertice (PostgreSQL + FastAPI + Dashboards + XLSX)"
git remote add origin https://github.com/ClaudioVicentine/01-fin-dashboard-cloud.git
git pull --rebase origin main --allow-unrelated-histories
git push -u origin main
```
