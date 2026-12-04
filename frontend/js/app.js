/**
 * Vértice Financeiro • Lógica Principal da Interface ERP
 * - 5 Temas WCAG AA + 4 Idiomas (PT / EN / ES / DE)
 * - Ribbon em 2 faixas com relógios mundiais
 * - Modo Planilha (cabeçalho fixo + clique interativo) e Modo Tela/Ficha sincronizados
 * - Integração FastAPI (Online) com fallback automático para snapshot local (Offline / file://)
 */
(function () {
  const { t, setLang, getLang, applyI18n, formatCurrency, formatDate, formatCompetence } = window.VERTICE_I18N;
  const CFG = window.VERTICE_CONFIG;

  const THEME_META = {
    "corporate-blue": { labelKey: "themeCorporate", dot: "#1E344D" },
    "modern-dark": { labelKey: "themeDark", dot: "#0F1A2B" },
    "soft-light": { labelKey: "themeLight", dot: "#FFFFFF" },
    "lead-gray": { labelKey: "themeLead", dot: "#282C34" },
    "system-auto": { labelKey: "themeSystem", dot: "linear-gradient(135deg, #0F1A2B 50%, #FFFFFF 50%)" },
  };

  const LANG_LABELS = {
    pt: "🇧🇷 Português",
    en: "🇺🇸 English",
    es: "🇪🇸 Español",
    de: "🇩🇪 Deutsch",
  };

  const state = {
    theme: localStorage.getItem("vertice_theme") || CFG.DEFAULT_THEME,
    ribbonCollapsed: localStorage.getItem("vertice_ribbon_collapsed") === "true",
    clock24h: localStorage.getItem("vertice_clock24") !== "false",
    filtersOpen: false,
    online: false,
    activeTab: "home", // home | entries | accounts | categories | dashboards
    modes: { entries: "sheet", accounts: "sheet", categories: "sheet" },
    selectedIndex: { entries: 0, accounts: 0, categories: 0 },
    sort: {
      entries: { col: "data_vencimento", dir: "desc" },
      accounts: { col: "id", dir: "asc" },
      categories: { col: "ordem_dre", dir: "asc" },
    },
    filters: {
      entries: {
        busca: "",
        mesInicio: "1",
        mesFim: "12",
        tipo: "",
        status: "",
        contaId: "",
        categoriaId: "",
        centroCusto: "",
      },
      accounts: { busca: "", tipoConta: "" },
      categories: { busca: "", tipo: "", grupoDre: "" },
    },
    data: {
      contas: [],
      categorias: [],
      lancamentos: [],
      centrosCusto: [],
    },
  };

  // =========================================================================
  // CARREGAMENTO DE DADOS (API FASTAPI -> FALLBACK JSON / JS)
  // =========================================================================
  async function fetchWithTimeout(url, ms) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      const resp = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadAllData() {
    let loadedOnline = false;

    if (CFG.API_BASE_URL) {
      try {
        const health = await fetchWithTimeout(`${CFG.API_BASE_URL}/health`, CFG.REQUEST_TIMEOUT_MS);
        if (health && health.status === "ok") {
          const [meta, contasResp, catCaixa, catComp, lancResp] = await Promise.all([
            fetchWithTimeout(`${CFG.API_BASE_URL}/meta`, CFG.REQUEST_TIMEOUT_MS),
            fetchWithTimeout(`${CFG.API_BASE_URL}/contas`, CFG.REQUEST_TIMEOUT_MS),
            fetchWithTimeout(`${CFG.API_BASE_URL}/dashboard/categorias?regime=CAIXA`, CFG.REQUEST_TIMEOUT_MS),
            fetchWithTimeout(`${CFG.API_BASE_URL}/dashboard/categorias?regime=COMPETENCIA`, CFG.REQUEST_TIMEOUT_MS),
            fetchWithTimeout(`${CFG.API_BASE_URL}/lancamentos?limit=250&offset=0`, CFG.REQUEST_TIMEOUT_MS),
          ]);

          const caixaMap = Object.fromEntries((catCaixa.categorias || []).map((c) => [c.categoria_id, c]));
          const compMap = Object.fromEntries((catComp.categorias || []).map((c) => [c.categoria_id, c]));

          state.data.contas = contasResp.contas || [];
          state.data.centrosCusto = meta.centros_custo || [];
          state.data.lancamentos = lancResp.itens || [];
          state.data.categorias = (meta.categorias || []).map((cat, idx) => {
            const cx = caixaMap[cat.id] || {};
            const cp = compMap[cat.id] || {};
            return {
              ...cat,
              ordem_dre: idx + 1,
              qtd_lancamentos: cp.qtd_lancamentos || 0,
              valor_caixa: cx.valor_total || 0,
              valor_competencia: cp.valor_total || 0,
            };
          });

          loadedOnline = true;
        }
      } catch (_err) {
        loadedOnline = false;
      }
    }

    if (!loadedOnline) {
      let fb = window.VERTICE_FALLBACK_DATA || null;
      if (!fb && window.location.protocol !== "file:") {
        try {
          fb = await fetchWithTimeout(CFG.FALLBACK_JSON_URL, CFG.REQUEST_TIMEOUT_MS);
        } catch (_e) {
          fb = null;
        }
      }
      if (fb) {
        state.data.contas = (fb.contas_resumo && fb.contas_resumo.contas) || [];
        state.data.categorias = fb.categorias || [];
        state.data.lancamentos = fb.lancamentos || [];
        state.data.centrosCusto = fb.centros_custo || [];
      }
    }

    state.online = loadedOnline;
    updateConnectionBadge();
    updateHomeStats();
    renderCurrentView();
  }

  function updateConnectionBadge() {
    const badge = document.getElementById("connBadge");
    const label = document.getElementById("connLabel");
    badge.className = `conn-badge ${state.online ? "online" : "offline"}`;
    label.setAttribute("data-i18n", state.online ? "statusOnline" : "statusOffline");
    label.textContent = t(state.online ? "statusOnline" : "statusOffline");
  }

  function updateHomeStats() {
    const contas = state.data.contas || [];
    const saldoTotal = contas.reduce((acc, c) => acc + Number(c.saldo_atual || 0), 0);
    document.getElementById("homeStatAccounts").textContent = String(contas.length);
    document.getElementById("homeStatCategories").textContent = String(state.data.categorias.length);
    document.getElementById("homeStatEntries").textContent = String(state.data.lancamentos.length);
    document.getElementById("homeStatBalance").textContent = formatCurrency(saldoTotal);
  }

  // =========================================================================
  // TEMAS, IDIOMA, RIBBON E RELÓGIOS
  // =========================================================================
  function applyTheme(theme) {
    state.theme = THEME_META[theme] ? theme : "corporate-blue";
    localStorage.setItem("vertice_theme", state.theme);

    let effective = state.theme;
    if (state.theme === "system-auto") {
      effective = window.matchMedia("(prefers-color-scheme: dark)").matches ? "modern-dark" : "soft-light";
    }
    document.documentElement.setAttribute("data-theme", effective);

    const meta = THEME_META[state.theme];
    const lbl = document.getElementById("currentThemeLabel");
    lbl.setAttribute("data-i18n", meta.labelKey);
    lbl.textContent = t(meta.labelKey);
    document.getElementById("currentThemeDot").style.background = meta.dot;

    document.querySelectorAll("#themeMenu .erp-dropdown-opt").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.theme === state.theme);
    });
  }

  function applyRibbonState() {
    const ribbon = document.getElementById("erpRibbon");
    const pinLbl = document.getElementById("pinLabel");
    ribbon.classList.toggle("collapsed", state.ribbonCollapsed);
    const key = state.ribbonCollapsed ? "pinExpand" : "pinCollapse";
    pinLbl.setAttribute("data-i18n", key);
    pinLbl.textContent = t(key);
  }

  function updateClocks() {
    const hour12 = !state.clock24h;
    const fmt = (tz) =>
      new Intl.DateTimeFormat("pt-BR", {
        timeZone: tz,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12,
      }).format(new Date());

    document.getElementById("clk-br").textContent = fmt("America/Sao_Paulo");
    document.getElementById("clk-ch").textContent = fmt("Europe/Zurich");
    document.getElementById("clk-us").textContent = fmt("America/New_York");

    const clkLbl = document.getElementById("clockFormatLabel");
    const key = state.clock24h ? "btnClock24" : "btnClock12";
    clkLbl.setAttribute("data-i18n", key);
    clkLbl.textContent = t(key);
  }

  // =========================================================================
  // FILTRAGEM E ORDENAÇÃO POR MÓDULO
  // =========================================================================
  function getFilteredRows(tab) {
    let rows = [];
    if (tab === "entries") {
      const f = state.filters.entries;
      const q = (f.busca || "").trim().toLowerCase();
      const mIni = parseInt(f.mesInicio || "1", 10);
      const mFim = parseInt(f.mesFim || "12", 10);

      rows = state.data.lancamentos.filter((r) => {
        const mes = parseInt(String(r.competencia).slice(5, 7), 10);
        if (mes < mIni || mes > mFim) return false;
        if (f.tipo && r.tipo !== f.tipo) return false;
        if (f.status && r.status !== f.status) return false;
        if (f.contaId && String(r.conta_id) !== String(f.contaId)) return false;
        if (f.categoriaId && String(r.categoria_id) !== String(f.categoriaId)) return false;
        if (f.centroCusto && r.centro_custo !== f.centroCusto) return false;
        if (q) {
          const hay = `${r.descricao} ${r.contraparte} ${r.documento_ref || ""} ${r.conta_codigo} ${r.categoria_nome}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    } else if (tab === "accounts") {
      const f = state.filters.accounts;
      const q = (f.busca || "").trim().toLowerCase();
      rows = state.data.contas.filter((r) => {
        if (f.tipoConta && r.tipo_conta !== f.tipoConta) return false;
        if (q && !`${r.codigo} ${r.nome} ${r.instituicao}`.toLowerCase().includes(q)) return false;
        return true;
      });
    } else if (tab === "categories") {
      const f = state.filters.categories;
      const q = (f.busca || "").trim().toLowerCase();
      rows = state.data.categorias.filter((r) => {
        if (f.tipo && r.tipo !== f.tipo) return false;
        if (f.grupoDre && r.grupo_dre !== f.grupoDre) return false;
        if (q && !`${r.codigo} ${r.nome}`.toLowerCase().includes(q)) return false;
        return true;
      });
    }

    const s = state.sort[tab];
    if (s && s.col) {
      const dir = s.dir === "asc" ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        const va = a[s.col];
        const vb = b[s.col];
        if (va === vb) return 0;
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        const na = Number(va), nb = Number(vb);
        if (!Number.isNaN(na) && !Number.isNaN(nb) && typeof va !== "boolean" && !String(va).includes("-")) {
          return (na - nb) * dir;
        }
        return String(va).localeCompare(String(vb), "pt-BR") * dir;
      });
    }

    return rows;
  }

  function clampSelectedIndex(tab, total) {
    if (total <= 0) {
      state.selectedIndex[tab] = 0;
      return -1;
    }
    if (state.selectedIndex[tab] >= total) state.selectedIndex[tab] = total - 1;
    if (state.selectedIndex[tab] < 0) state.selectedIndex[tab] = 0;
    return state.selectedIndex[tab];
  }

  // =========================================================================
  // RENDERIZAÇÃO DAS ABAS, FILTROS, PLANILHA E TELA/FICHA
  // =========================================================================
  function switchTab(tab) {
    state.activeTab = tab;
    if (tab !== "entries" && tab !== "accounts" && tab !== "categories") {
      closeFiltersPanel();
    }
    if (tab !== "dashboards" && window.verticeDashboard && window.verticeDashboard.closeFilters) {
      window.verticeDashboard.closeFilters();
    }
    document.querySelectorAll(".ribbon-tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    renderCurrentView();
  }

  function countActiveFilters(tab) {
    if (tab === "entries") {
      const f = state.filters.entries;
      let count = 0;
      if ((f.busca || "").trim()) count++;
      if (f.mesInicio !== "1") count++;
      if (f.mesFim !== "12") count++;
      if (f.tipo) count++;
      if (f.status) count++;
      if (f.contaId) count++;
      if (f.categoriaId) count++;
      if (f.centroCusto) count++;
      return count;
    }
    if (tab === "accounts") {
      const f = state.filters.accounts;
      return ((f.busca || "").trim() ? 1 : 0) + (f.tipoConta ? 1 : 0);
    }
    if (tab === "categories") {
      const f = state.filters.categories;
      return ((f.busca || "").trim() ? 1 : 0) + (f.tipo ? 1 : 0) + (f.grupoDre ? 1 : 0);
    }
    return 0;
  }

  function updateFiltersTriggerUI(totalRows) {
    const tab = state.activeTab;
    const count = countActiveFilters(tab);
    const btn = document.getElementById("btnToggleFilters");
    const btnClr = document.getElementById("btnHeaderClearFilters");
    const badge = document.getElementById("activeFiltersCount");
    const live = document.getElementById("fltLiveCount");

    if (btn) {
      btn.classList.toggle("is-open", state.filtersOpen);
      btn.classList.toggle("has-active", count > 0);
    }
    if (btnClr) {
      btnClr.classList.toggle("has-active", count > 0);
    }
    if (badge) {
      badge.textContent = String(count);
      badge.style.display = count > 0 ? "inline-flex" : "none";
    }
    if (live && typeof totalRows === "number") {
      live.textContent = `${totalRows} ${t("totRecords").toLowerCase()}`;
    }
  }

  function positionFiltersPanel() {
    const pop = document.getElementById("filtersPopover");
    const trigger = document.getElementById("btnToggleFilters");
    if (!pop || !trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popW = Math.min(700, window.innerWidth - 24);
    let left = rect.right - popW;
    if (left < 12) left = 12;
    if (left + popW > window.innerWidth - 12) left = window.innerWidth - popW - 12;
    let top = rect.bottom + 8;
    if (top + 320 > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - 360);
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function openFiltersPanel() {
    state.filtersOpen = true;
    const pop = document.getElementById("filtersPopover");
    pop.classList.add("open");
    positionFiltersPanel();
    updateFiltersTriggerUI();
  }

  function closeFiltersPanel() {
    state.filtersOpen = false;
    const pop = document.getElementById("filtersPopover");
    if (pop) pop.classList.remove("open");
    updateFiltersTriggerUI();
  }

  function toggleFiltersPanel() {
    if (state.filtersOpen) closeFiltersPanel();
    else openFiltersPanel();
  }

  function openModule(tab, mode) {
    if (mode && state.modes[tab]) state.modes[tab] = mode;
    switchTab(tab);
  }

  function setMode(mode) {
    const tab = state.activeTab;
    if (!state.modes[tab]) return;
    state.modes[tab] = mode;
    renderCurrentView();
  }

  function toggleRibbonCollapse() {
    state.ribbonCollapsed = !state.ribbonCollapsed;
    localStorage.setItem("vertice_ribbon_collapsed", String(state.ribbonCollapsed));
    applyRibbonState();
  }

  function openEntryById(entryId) {
    state.filters.entries = {
      busca: "",
      mesInicio: "1",
      mesFim: "12",
      tipo: "",
      status: "",
      contaId: "",
      categoriaId: "",
      centroCusto: "",
    };
    state.modes.entries = "form";
    state.activeTab = "entries";
    document.querySelectorAll(".ribbon-tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === "entries");
    });
    const rows = getFilteredRows("entries");
    const foundIdx = rows.findIndex((r) => Number(r.id) === Number(entryId));
    state.selectedIndex.entries = foundIdx >= 0 ? foundIdx : 0;
    renderCurrentView();
  }

  function drillDownEntries(filterPatch) {
    state.filters.entries = {
      busca: "",
      mesInicio: "1",
      mesFim: "12",
      tipo: "",
      status: "",
      contaId: "",
      categoriaId: "",
      centroCusto: "",
      ...(filterPatch || {}),
    };
    state.selectedIndex.entries = 0;
    openModule("entries", "sheet");
  }

  function renderCurrentView() {
    const tab = state.activeTab;
    const isTable = tab === "entries" || tab === "accounts" || tab === "categories";

    document.getElementById("view-home").classList.toggle("active", tab === "home");
    document.getElementById("view-table").classList.toggle("active", isTable);
    document.getElementById("view-dashboards").classList.toggle("active", tab === "dashboards");

    updateRibbonButtons(tab);
    updateStatusBar();

    if (tab === "dashboards") {
      if (window.verticeDashboard) window.verticeDashboard.render();
      return;
    }

    if (!isTable) return;

    const titleMap = {
      entries: ["modEntriesTitle", "modEntriesSub"],
      accounts: ["modAccountsTitle", "modAccountsSub"],
      categories: ["modCategoriesTitle", "modCategoriesSub"],
    };
    document.getElementById("modTitle").textContent = t(titleMap[tab][0]);
    document.getElementById("modSub").textContent = t(titleMap[tab][1]);

    const mode = state.modes[tab];
    document.getElementById("swBtnSheet").classList.toggle("active", mode === "sheet");
    document.getElementById("swBtnForm").classList.toggle("active", mode === "form");
    document.getElementById("ribBtnSheet").classList.toggle("active", mode === "sheet");
    document.getElementById("ribBtnForm").classList.toggle("active", mode === "form");

    document.getElementById("sheetPanel").style.display = mode === "sheet" ? "flex" : "none";
    document.getElementById("formPanel").style.display = mode === "form" ? "flex" : "none";

    renderFilters(tab);
    const rows = getFilteredRows(tab);
    const idx = clampSelectedIndex(tab, rows.length);
    updateFiltersTriggerUI(rows.length);

    if (mode === "sheet") {
      renderSheet(tab, rows, idx);
    } else {
      renderForm(tab, rows, idx);
    }
    updateStatusBar(rows.length, idx);
  }

  function updateRibbonButtons(tab) {
    const isTable = tab === "entries" || tab === "accounts" || tab === "categories";
    const isDash = tab === "dashboards";
    const tableOnly = ["ribBtnSheet", "ribBtnForm", "ribNavFirst", "ribNavPrev", "ribNavNext", "ribNavLast"];
    const dataActions = ["ribBtnClear", "ribBtnExcel", "ribBtnCsv", "ribBtnPrint"];

    tableOnly.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = !isTable;
    });
    dataActions.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = !(isTable || isDash);
    });
    if (!isTable) {
      document.getElementById("ribBtnSheet").classList.remove("active");
      document.getElementById("ribBtnForm").classList.remove("active");
    }
  }

  function updateStatusBar(total, idx) {
    const tabLabels = {
      home: t("tabHome"),
      entries: t("tabEntries"),
      accounts: t("tabAccounts"),
      categories: t("tabCategories"),
      dashboards: t("tabDashboards"),
    };
    document.getElementById("sbModuleVal").textContent = tabLabels[state.activeTab] || state.activeTab;
    if (typeof total === "number" && total > 0 && idx >= 0) {
      document.getElementById("sbSelectedVal").textContent = t("recCounter", { x: idx + 1, y: total });
    } else {
      document.getElementById("sbSelectedVal").textContent = "—";
    }
  }

  function renderFilters(tab) {
    const bar = document.getElementById("filtersBar");
    if (tab === "entries") {
      const f = state.filters.entries;
      const monthOpts = Array.from({ length: 12 }, (_, i) => i + 1)
        .map((m) => `<option value="${m}">${String(m).padStart(2, "0")}/2026</option>`)
        .join("");
      const contaOpts = state.data.contas
        .map((c) => `<option value="${c.id}" ${String(f.contaId) === String(c.id) ? "selected" : ""}>${c.codigo} — ${c.instituicao}</option>`)
        .join("");
      const catOpts = state.data.categorias
        .map((c) => `<option value="${c.id}" ${String(f.categoriaId) === String(c.id) ? "selected" : ""}>${c.codigo} — ${c.nome}</option>`)
        .join("");
      const ccOpts = state.data.centrosCusto
        .map((cc) => `<option value="${cc}" ${f.centroCusto === cc ? "selected" : ""}>${cc}</option>`)
        .join("");

      bar.innerHTML = `
        <div class="filter-field full-span">
          <label>${t("lblSearch")}</label>
          <input type="text" class="erp-input" id="fltBusca" value="${escapeHtml(f.busca)}" placeholder="${t("phSearch")}" />
        </div>
        <div class="filter-field">
          <label>${t("lblMonthStart")}</label>
          <select class="erp-select" id="fltMesIni">${monthOpts}</select>
        </div>
        <div class="filter-field">
          <label>${t("lblMonthEnd")}</label>
          <select class="erp-select" id="fltMesFim">${monthOpts}</select>
        </div>
        <div class="filter-field">
          <label>${t("lblType")}</label>
          <select class="erp-select" id="fltTipo">
            <option value="">${t("optAll")}</option>
            <option value="RECEITA" ${f.tipo === "RECEITA" ? "selected" : ""}>${t("enumRECEITA")}</option>
            <option value="DESPESA" ${f.tipo === "DESPESA" ? "selected" : ""}>${t("enumDESPESA")}</option>
          </select>
        </div>
        <div class="filter-field">
          <label>${t("lblStatus")}</label>
          <select class="erp-select" id="fltStatus">
            <option value="">${t("optAll")}</option>
            <option value="PAGO" ${f.status === "PAGO" ? "selected" : ""}>${t("enumPAGO")}</option>
            <option value="PENDENTE" ${f.status === "PENDENTE" ? "selected" : ""}>${t("enumPENDENTE")}</option>
            <option value="ATRASADO" ${f.status === "ATRASADO" ? "selected" : ""}>${t("enumATRASADO")}</option>
          </select>
        </div>
        <div class="filter-field">
          <label>${t("lblAccount")}</label>
          <select class="erp-select" id="fltConta">
            <option value="">${t("optAll")}</option>
            ${contaOpts}
          </select>
        </div>
        <div class="filter-field">
          <label>${t("lblCategory")}</label>
          <select class="erp-select" id="fltCat">
            <option value="">${t("optAll")}</option>
            ${catOpts}
          </select>
        </div>
        <div class="filter-field">
          <label>${t("lblCostCenter")}</label>
          <select class="erp-select" id="fltCC">
            <option value="">${t("optAll")}</option>
            ${ccOpts}
          </select>
        </div>
      `;

      document.getElementById("fltMesIni").value = f.mesInicio;
      document.getElementById("fltMesFim").value = f.mesFim;

      document.getElementById("fltBusca").addEventListener("input", (e) => {
        f.busca = e.target.value;
        state.selectedIndex.entries = 0;
        refreshTableOrFormOnly();
      });
      ["fltMesIni", "fltMesFim", "fltTipo", "fltStatus", "fltConta", "fltCat", "fltCC"].forEach((id) => {
        document.getElementById(id).addEventListener("change", () => {
          f.mesInicio = document.getElementById("fltMesIni").value;
          f.mesFim = document.getElementById("fltMesFim").value;
          if (Number(f.mesInicio) > Number(f.mesFim)) f.mesFim = f.mesInicio;
          f.tipo = document.getElementById("fltTipo").value;
          f.status = document.getElementById("fltStatus").value;
          f.contaId = document.getElementById("fltConta").value;
          f.categoriaId = document.getElementById("fltCat").value;
          f.centroCusto = document.getElementById("fltCC").value;
          state.selectedIndex.entries = 0;
          renderCurrentView();
        });
      });
    } else if (tab === "accounts") {
      const f = state.filters.accounts;
      bar.innerHTML = `
        <div class="filter-field full-span">
          <label>${t("lblSearch")}</label>
          <input type="text" class="erp-input" id="fltAccBusca" value="${escapeHtml(f.busca)}" placeholder="${t("phSearch")}" />
        </div>
        <div class="filter-field full-span">
          <label>${t("colAccountType")}</label>
          <select class="erp-select" id="fltAccTipo">
            <option value="">${t("optAll")}</option>
            <option value="CORRENTE" ${f.tipoConta === "CORRENTE" ? "selected" : ""}>${t("enumCORRENTE")}</option>
            <option value="INVESTIMENTO" ${f.tipoConta === "INVESTIMENTO" ? "selected" : ""}>${t("enumINVESTIMENTO")}</option>
            <option value="PAGAMENTOS" ${f.tipoConta === "PAGAMENTOS" ? "selected" : ""}>${t("enumPAGAMENTOS")}</option>
          </select>
        </div>
      `;
      document.getElementById("fltAccBusca").addEventListener("input", (e) => {
        f.busca = e.target.value;
        state.selectedIndex.accounts = 0;
        refreshTableOrFormOnly();
      });
      document.getElementById("fltAccTipo").addEventListener("change", (e) => {
        f.tipoConta = e.target.value;
        state.selectedIndex.accounts = 0;
        renderCurrentView();
      });
    } else if (tab === "categories") {
      const f = state.filters.categories;
      bar.innerHTML = `
        <div class="filter-field full-span">
          <label>${t("lblSearch")}</label>
          <input type="text" class="erp-input" id="fltCatBusca" value="${escapeHtml(f.busca)}" placeholder="${t("phSearch")}" />
        </div>
        <div class="filter-field">
          <label>${t("lblType")}</label>
          <select class="erp-select" id="fltCatTipo">
            <option value="">${t("optAll")}</option>
            <option value="RECEITA" ${f.tipo === "RECEITA" ? "selected" : ""}>${t("enumRECEITA")}</option>
            <option value="DESPESA" ${f.tipo === "DESPESA" ? "selected" : ""}>${t("enumDESPESA")}</option>
          </select>
        </div>
        <div class="filter-field">
          <label>${t("colDreGroup")}</label>
          <select class="erp-select" id="fltCatGrupo">
            <option value="">${t("optAll")}</option>
            <option value="RECEITA_OPERACIONAL" ${f.grupoDre === "RECEITA_OPERACIONAL" ? "selected" : ""}>${t("grpRECEITA_OPERACIONAL")}</option>
            <option value="IMPOSTOS_SOBRE_RECEITA" ${f.grupoDre === "IMPOSTOS_SOBRE_RECEITA" ? "selected" : ""}>${t("grpIMPOSTOS_SOBRE_RECEITA")}</option>
            <option value="CUSTO_DIRETO" ${f.grupoDre === "CUSTO_DIRETO" ? "selected" : ""}>${t("grpCUSTO_DIRETO")}</option>
            <option value="DESPESA_OPERACIONAL" ${f.grupoDre === "DESPESA_OPERACIONAL" ? "selected" : ""}>${t("grpDESPESA_OPERACIONAL")}</option>
            <option value="RESULTADO_FINANCEIRO" ${f.grupoDre === "RESULTADO_FINANCEIRO" ? "selected" : ""}>${t("grpRESULTADO_FINANCEIRO")}</option>
          </select>
        </div>
      `;
      document.getElementById("fltCatBusca").addEventListener("input", (e) => {
        f.busca = e.target.value;
        state.selectedIndex.categories = 0;
        refreshTableOrFormOnly();
      });
      document.getElementById("fltCatTipo").addEventListener("change", (e) => {
        f.tipo = e.target.value;
        state.selectedIndex.categories = 0;
        renderCurrentView();
      });
      document.getElementById("fltCatGrupo").addEventListener("change", (e) => {
        f.grupoDre = e.target.value;
        state.selectedIndex.categories = 0;
        renderCurrentView();
      });
    }
  }

  function refreshTableOrFormOnly() {
    const tab = state.activeTab;
    const rows = getFilteredRows(tab);
    const idx = clampSelectedIndex(tab, rows.length);
    updateFiltersTriggerUI(rows.length);
    if (state.modes[tab] === "sheet") {
      renderSheet(tab, rows, idx);
    } else {
      renderForm(tab, rows, idx);
    }
    updateStatusBar(rows.length, idx);
  }

  // =========================================================================
  // MODO PLANILHA (HEAD STICKY + CÉLULAS CLICÁVEIS)
  // =========================================================================
  function getColumnsSchema(tab) {
    if (tab === "entries") {
      return [
        { key: "id", label: t("colId"), num: true },
        { key: "competencia", label: t("colCompetence") },
        { key: "data_vencimento", label: t("colDueDate") },
        { key: "data_pagamento", label: t("colPayDate") },
        { key: "tipo", label: t("colType") },
        { key: "status", label: t("colStatus") },
        { key: "descricao", label: t("colDescription") },
        { key: "contraparte", label: t("colCounterparty") },
        { key: "categoria_nome", label: t("colCategory") },
        { key: "conta_codigo", label: t("colAccount") },
        { key: "centro_custo", label: t("colCostCenter") },
        { key: "valor", label: t("colValue"), num: true },
        { key: "_action", label: t("colActions"), sortable: false },
      ];
    }
    if (tab === "accounts") {
      return [
        { key: "id", label: t("colId"), num: true },
        { key: "codigo", label: t("colCode") },
        { key: "nome", label: t("colAccount") },
        { key: "instituicao", label: t("colBank") },
        { key: "tipo_conta", label: t("colAccountType") },
        { key: "saldo_inicial", label: t("colInitialBal"), num: true },
        { key: "total_entradas_pagas", label: t("colInflows"), num: true },
        { key: "total_saidas_pagas", label: t("colOutflows"), num: true },
        { key: "saldo_atual", label: t("colCurrentBal"), num: true },
        { key: "saldo_projetado", label: t("colProjectedBal"), num: true },
        { key: "_action", label: t("colActions"), sortable: false },
      ];
    }
    return [
      { key: "ordem_dre", label: t("colDreOrder"), num: true },
      { key: "codigo", label: t("colCode") },
      { key: "nome", label: t("colCategory") },
      { key: "tipo", label: t("colType") },
      { key: "grupo_dre", label: t("colDreGroup") },
      { key: "classificacao_custo", label: t("colCostClass") },
      { key: "qtd_lancamentos", label: t("colCount"), num: true },
      { key: "valor_caixa", label: t("colCashTotal"), num: true },
      { key: "valor_competencia", label: t("colAccrualTotal"), num: true },
      { key: "_action", label: t("colActions"), sortable: false },
    ];
  }

  function renderSheet(tab, rows, selectedIdx) {
    const cols = getColumnsSchema(tab);
    const sortState = state.sort[tab];

    const thead = document.getElementById("erpTableHead");
    thead.innerHTML = `<tr>${cols
      .map((c) => {
        const isSort = c.sortable !== false;
        const activeSort = sortState.col === c.key;
        const arrow = activeSort ? (sortState.dir === "asc" ? "▲" : "▼") : "⇅";
        return `<th class="${c.num ? "num" : ""} ${isSort ? "sortable" : ""}" data-col="${c.key}" ${isSort ? 'data-tooltip-key="tipSortHeader"' : ""}>
          ${escapeHtml(c.label)}${isSort ? `<span class="sort-indicator">${arrow}</span>` : ""}
        </th>`;
      })
      .join("")}</tr>`;

    thead.querySelectorAll("th.sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const col = th.dataset.col;
        if (sortState.col === col) {
          sortState.dir = sortState.dir === "asc" ? "desc" : "asc";
        } else {
          sortState.col = col;
          sortState.dir = "asc";
        }
        renderCurrentView();
      });
    });

    const tbody = document.getElementById("erpTableBody");
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${cols.length}" style="text-align:center;padding:2rem;color:var(--text-muted);">${t("noRecordsFound")}</td></tr>`;
    } else {
      tbody.innerHTML = rows.map((r, i) => buildSheetRow(tab, r, i, i === selectedIdx)).join("");

      tbody.querySelectorAll("tr").forEach((tr) => {
        const idx = Number(tr.dataset.idx);
        tr.addEventListener("click", () => {
          state.selectedIndex[tab] = idx;
          tbody.querySelectorAll("tr.selected").forEach((el) => el.classList.remove("selected"));
          tr.classList.add("selected");
          updateStatusBar(rows.length, idx);
        });
        tr.addEventListener("dblclick", () => {
          state.selectedIndex[tab] = idx;
          setMode("form");
        });
      });

      // Cliques interativos em células/chips
      tbody.querySelectorAll("[data-filter-action]").forEach((el) => {
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          const act = el.dataset.filterAction;
          const val = el.dataset.filterValue;
          if (act === "status") {
            state.filters.entries.status = state.filters.entries.status === val ? "" : val;
            state.selectedIndex.entries = 0;
            renderCurrentView();
          } else if (act === "conta") {
            if (tab === "accounts") {
              state.filters.entries.contaId = String(val);
            } else {
              state.filters.entries.contaId = String(state.filters.entries.contaId) === String(val) ? "" : String(val);
            }
            state.selectedIndex.entries = 0;
            openModule("entries", "sheet");
          } else if (act === "categoria") {
            if (tab === "categories") {
              state.filters.entries.categoriaId = String(val);
            } else {
              state.filters.entries.categoriaId = String(state.filters.entries.categoriaId) === String(val) ? "" : String(val);
            }
            state.selectedIndex.entries = 0;
            openModule("entries", "sheet");
          } else if (act === "cc") {
            state.filters.entries.centroCusto = state.filters.entries.centroCusto === val ? "" : val;
            state.selectedIndex.entries = 0;
            renderCurrentView();
          } else if (act === "open-form") {
            state.selectedIndex[tab] = Number(val);
            setMode("form");
          }
        });
      });
    }

    renderSheetFooter(tab, rows);
  }

  function buildSheetRow(tab, r, idx, isSelected) {
    const cls = isSelected ? "selected" : "";
    if (tab === "entries") {
      const statusCls = r.status === "PAGO" ? "badge-success" : r.status === "PENDENTE" ? "badge-warning" : "badge-danger";
      const tipoCls = r.tipo === "RECEITA" ? "badge-success" : "badge-danger";
      const valCls = r.tipo === "RECEITA" ? "valor-positivo" : "valor-negativo";
      return `<tr class="${cls}" data-idx="${idx}" data-tooltip-key="tipRowSelect">
        <td class="num">${r.id}</td>
        <td>${formatCompetence(r.competencia)}</td>
        <td>${formatDate(r.data_vencimento)}</td>
        <td>${formatDate(r.data_pagamento)}</td>
        <td><span class="status-badge ${tipoCls}">${t("enum" + r.tipo)}</span></td>
        <td><span class="interactive-chip ${statusCls}" data-filter-action="status" data-filter-value="${r.status}" data-tooltip-key="tipCellStatus">${t("enum" + r.status)}</span></td>
        <td title="${escapeHtml(r.descricao)}">${escapeHtml(r.descricao)}</td>
        <td title="${escapeHtml(r.contraparte)}">${escapeHtml(r.contraparte)}</td>
        <td><span class="interactive-chip badge-neutral" data-filter-action="categoria" data-filter-value="${r.categoria_id}" data-tooltip-key="tipCellCategory">${escapeHtml(r.categoria_nome)}</span></td>
        <td><span class="interactive-chip badge-info" data-filter-action="conta" data-filter-value="${r.conta_id}" data-tooltip-key="tipCellAccount">${escapeHtml(r.conta_codigo)}</span></td>
        <td><span class="interactive-chip badge-neutral" data-filter-action="cc" data-filter-value="${escapeHtml(r.centro_custo)}" data-tooltip-key="tipCellCostCenter">${escapeHtml(r.centro_custo)}</span></td>
        <td class="num ${valCls}">${formatCurrency(r.valor)}</td>
        <td><button type="button" class="btn-action" style="height:24px;padding:0 8px;font-size:0.71rem;" data-filter-action="open-form" data-filter-value="${idx}" data-tooltip-key="tipOpenPromptBtn">📋 ${t("btnForm")}</button></td>
      </tr>`;
    }

    if (tab === "accounts") {
      return `<tr class="${cls}" data-idx="${idx}" data-tooltip-key="tipRowSelect">
        <td class="num">${r.id}</td>
        <td><span class="status-badge badge-info">${escapeHtml(r.codigo)}</span></td>
        <td><strong>${escapeHtml(r.nome)}</strong></td>
        <td>${escapeHtml(r.instituicao)}</td>
        <td>${t("enum" + r.tipo_conta)}</td>
        <td class="num">${formatCurrency(r.saldo_inicial)}</td>
        <td class="num valor-positivo">${formatCurrency(r.total_entradas_pagas)}</td>
        <td class="num valor-negativo">${formatCurrency(r.total_saidas_pagas)}</td>
        <td class="num"><strong>${formatCurrency(r.saldo_atual)}</strong></td>
        <td class="num">${formatCurrency(r.saldo_projetado)}</td>
        <td style="display:flex;gap:4px;">
          <button type="button" class="btn-action" style="height:24px;padding:0 8px;font-size:0.71rem;" data-filter-action="conta" data-filter-value="${r.id}" data-tooltip-key="tipSeeAccountEntries">📑 ${t("btnSeeEntries")}</button>
          <button type="button" class="btn-action" style="height:24px;padding:0 8px;font-size:0.71rem;" data-filter-action="open-form" data-filter-value="${idx}" data-tooltip-key="tipOpenPromptBtn">📋</button>
        </td>
      </tr>`;
    }

    const tipoCls = r.tipo === "RECEITA" ? "badge-success" : "badge-danger";
    const classKey = r.classificacao_custo === "RECEITA" ? "enumRECEITA_CAT" : `enum${r.classificacao_custo}`;
    return `<tr class="${cls}" data-idx="${idx}" data-tooltip-key="tipRowSelect">
      <td class="num">${r.ordem_dre}</td>
      <td><span class="status-badge badge-neutral">${escapeHtml(r.codigo)}</span></td>
      <td><strong>${escapeHtml(r.nome)}</strong></td>
      <td><span class="status-badge ${tipoCls}">${t("enum" + r.tipo)}</span></td>
      <td>${t("grp" + r.grupo_dre)}</td>
      <td>${t(classKey)}</td>
      <td class="num">${r.qtd_lancamentos}</td>
      <td class="num">${formatCurrency(r.valor_caixa)}</td>
      <td class="num"><strong>${formatCurrency(r.valor_competencia)}</strong></td>
      <td style="display:flex;gap:4px;">
        <button type="button" class="btn-action" style="height:24px;padding:0 8px;font-size:0.71rem;" data-filter-action="categoria" data-filter-value="${r.id}" data-tooltip-key="tipSeeCategoryEntries">📑 ${t("btnSeeEntries")}</button>
        <button type="button" class="btn-action" style="height:24px;padding:0 8px;font-size:0.71rem;" data-filter-action="open-form" data-filter-value="${idx}" data-tooltip-key="tipOpenPromptBtn">📋</button>
      </td>
    </tr>`;
  }

  function renderSheetFooter(tab, rows) {
    const totals = document.getElementById("sheetTotals");
    const hint = document.getElementById("sheetHint");

    if (tab === "entries") {
      const rec = rows.filter((r) => r.tipo === "RECEITA").reduce((a, b) => a + Number(b.valor), 0);
      const desp = rows.filter((r) => r.tipo === "DESPESA").reduce((a, b) => a + Number(b.valor), 0);
      totals.innerHTML = `
        <span>${t("totRecords")}: <strong>${rows.length}</strong></span>
        <span>${t("totInflows")}: <strong class="valor-positivo">${formatCurrency(rec)}</strong></span>
        <span>${t("totOutflows")}: <strong class="valor-negativo">${formatCurrency(desp)}</strong></span>
        <span>${t("totNet")}: <strong>${formatCurrency(rec - desp)}</strong></span>
      `;
    } else if (tab === "accounts") {
      const ini = rows.reduce((a, b) => a + Number(b.saldo_inicial), 0);
      const cur = rows.reduce((a, b) => a + Number(b.saldo_atual), 0);
      const proj = rows.reduce((a, b) => a + Number(b.saldo_projetado), 0);
      totals.innerHTML = `
        <span>${t("totRecords")}: <strong>${rows.length}</strong></span>
        <span>${t("totInitAll")}: <strong>${formatCurrency(ini)}</strong></span>
        <span>${t("totCurrAll")}: <strong>${formatCurrency(cur)}</strong></span>
        <span>${t("totProjAll")}: <strong>${formatCurrency(proj)}</strong></span>
      `;
    } else {
      const cx = rows.reduce((a, b) => a + Number(b.valor_caixa || 0), 0);
      const cp = rows.reduce((a, b) => a + Number(b.valor_competencia || 0), 0);
      totals.innerHTML = `
        <span>${t("totRecords")}: <strong>${rows.length}</strong></span>
        <span>${t("colCashTotal")}: <strong>${formatCurrency(cx)}</strong></span>
        <span>${t("colAccrualTotal")}: <strong>${formatCurrency(cp)}</strong></span>
      `;
    }
    hint.innerHTML = `<span>${t("tipRowSelect")}</span>`;
  }

  // =========================================================================
  // MODO TELA / FICHA ("TELA PROMPT")
  // =========================================================================
  function renderForm(tab, rows, idx) {
    const body = document.getElementById("formBody");
    const counter = document.getElementById("frmCounter");
    const jump = document.getElementById("frmJumpSelect");

    if (rows.length === 0 || idx < 0) {
      counter.textContent = t("recCounter", { x: 0, y: 0 });
      jump.innerHTML = "";
      body.innerHTML = `<div class="prompt-card"><p>${t("noRecordsFound")}</p></div>`;
      return;
    }

    const r = rows[idx];
    counter.textContent = t("recCounter", { x: idx + 1, y: rows.length });
    jump.innerHTML = rows
      .map((item, i) => {
        const lbl = tab === "entries" ? `#${item.id} — ${item.descricao.slice(0, 34)}` : `${item.codigo} — ${item.nome}`;
        return `<option value="${i}" ${i === idx ? "selected" : ""}>${escapeHtml(lbl)}</option>`;
      })
      .join("");

    if (tab === "entries") {
      const statusCls = r.status === "PAGO" ? "badge-success" : r.status === "PENDENTE" ? "badge-warning" : "badge-danger";
      const valCls = r.tipo === "RECEITA" ? "valor-positivo" : "valor-negativo";
      body.innerHTML = `
        <div class="form-hero-card">
          <div>
            <h3>#${r.id} • ${escapeHtml(r.descricao)}</h3>
            <p>${escapeHtml(r.contraparte)} • ${formatCompetence(r.competencia)}</p>
          </div>
          <div class="form-hero-value">
            <span>${t("enum" + r.tipo)} • <span class="status-badge ${statusCls}">${t("enum" + r.status)}</span></span>
            <strong class="${valCls}">${formatCurrency(r.valor)}</strong>
          </div>
        </div>
        <div class="prompt-sections-grid">
          <div class="prompt-card">
            <h4>${t("secIdentification")}</h4>
            <div class="prompt-fields-grid">
              <div class="prompt-field full"><label>${t("colDescription")}</label><div class="prompt-value-box">${escapeHtml(r.descricao)}</div></div>
              <div class="prompt-field full"><label>${t("colCounterparty")}</label><div class="prompt-value-box">${escapeHtml(r.contraparte)}</div></div>
              <div class="prompt-field"><label>${t("colType")}</label><div class="prompt-value-box">${t("enum" + r.tipo)}</div></div>
              <div class="prompt-field"><label>${t("colStatus")}</label><div class="prompt-value-box"><span class="status-badge ${statusCls}">${t("enum" + r.status)}</span></div></div>
            </div>
          </div>
          <div class="prompt-card">
            <h4>${t("secDatesValues")}</h4>
            <div class="prompt-fields-grid">
              <div class="prompt-field"><label>${t("colCompetence")}</label><div class="prompt-value-box mono">${formatCompetence(r.competencia)}</div></div>
              <div class="prompt-field"><label>${t("colValue")}</label><div class="prompt-value-box mono ${valCls}">${formatCurrency(r.valor)}</div></div>
              <div class="prompt-field"><label>${t("colDueDate")}</label><div class="prompt-value-box mono">${formatDate(r.data_vencimento)}</div></div>
              <div class="prompt-field"><label>${t("colPayDate")}</label><div class="prompt-value-box mono">${formatDate(r.data_pagamento)}</div></div>
              <div class="prompt-field"><label>${t("colMethod")}</label><div class="prompt-value-box mono">${escapeHtml(r.forma_pagamento)}</div></div>
              <div class="prompt-field"><label>${t("colDoc")}</label><div class="prompt-value-box mono">${escapeHtml(r.documento_ref || "—")}</div></div>
            </div>
          </div>
          <div class="prompt-card">
            <h4>${t("secAudit")}</h4>
            <div class="prompt-fields-grid">
              <div class="prompt-field full">
                <label>${t("colAccount")}</label>
                <div class="prompt-value-box">
                  <span>${escapeHtml(r.conta_codigo)} — ${escapeHtml(r.conta_nome)}</span>
                  <button type="button" class="btn-action" style="height:24px;font-size:0.7rem;" id="frmLinkConta">${t("btnSeeEntries")}</button>
                </div>
              </div>
              <div class="prompt-field full">
                <label>${t("colCategory")}</label>
                <div class="prompt-value-box">
                  <span>${escapeHtml(r.categoria_codigo)} — ${escapeHtml(r.categoria_nome)}</span>
                  <button type="button" class="btn-action" style="height:24px;font-size:0.7rem;" id="frmLinkCat">${t("btnSeeEntries")}</button>
                </div>
              </div>
              <div class="prompt-field"><label>${t("colCostCenter")}</label><div class="prompt-value-box">${escapeHtml(r.centro_custo)}</div></div>
              <div class="prompt-field"><label>${t("colDreGroup")}</label><div class="prompt-value-box">${t("grp" + r.grupo_dre)}</div></div>
              <div class="prompt-field full"><label>${t("lblObservation")}</label><div class="prompt-value-box">${escapeHtml(r.observacao || t("noObservation"))}</div></div>
            </div>
          </div>
        </div>
      `;
      document.getElementById("frmLinkConta").addEventListener("click", () => {
        state.filters.entries.contaId = String(r.conta_id);
        state.selectedIndex.entries = 0;
        openModule("entries", "sheet");
      });
      document.getElementById("frmLinkCat").addEventListener("click", () => {
        state.filters.entries.categoriaId = String(r.categoria_id);
        state.selectedIndex.entries = 0;
        openModule("entries", "sheet");
      });
    } else if (tab === "accounts") {
      body.innerHTML = `
        <div class="form-hero-card">
          <div>
            <h3>${escapeHtml(r.codigo)} • ${escapeHtml(r.nome)}</h3>
            <p>${escapeHtml(r.instituicao)} • ${t("enum" + r.tipo_conta)}</p>
          </div>
          <div class="form-hero-value">
            <span>${t("colCurrentBal")}</span>
            <strong>${formatCurrency(r.saldo_atual)}</strong>
          </div>
        </div>
        <div class="prompt-sections-grid">
          <div class="prompt-card">
            <h4>${t("secAccountInfo")}</h4>
            <div class="prompt-fields-grid">
              <div class="prompt-field"><label>${t("colCode")}</label><div class="prompt-value-box mono">${escapeHtml(r.codigo)}</div></div>
              <div class="prompt-field"><label>${t("colAccountType")}</label><div class="prompt-value-box">${t("enum" + r.tipo_conta)}</div></div>
              <div class="prompt-field full"><label>${t("colBank")}</label><div class="prompt-value-box">${escapeHtml(r.instituicao)}</div></div>
              <div class="prompt-field"><label>Agência</label><div class="prompt-value-box mono">${escapeHtml(r.agencia || "—")}</div></div>
              <div class="prompt-field"><label>Conta</label><div class="prompt-value-box mono">${escapeHtml(r.numero_conta || "—")}</div></div>
            </div>
          </div>
          <div class="prompt-card">
            <h4>${t("secAccountBalances")}</h4>
            <div class="prompt-fields-grid">
              <div class="prompt-field"><label>${t("colInitialBal")}</label><div class="prompt-value-box mono">${formatCurrency(r.saldo_inicial)}</div></div>
              <div class="prompt-field"><label>${t("colCurrentBal")}</label><div class="prompt-value-box mono"><strong>${formatCurrency(r.saldo_atual)}</strong></div></div>
              <div class="prompt-field"><label>${t("colInflows")}</label><div class="prompt-value-box mono valor-positivo">${formatCurrency(r.total_entradas_pagas)}</div></div>
              <div class="prompt-field"><label>${t("colOutflows")}</label><div class="prompt-value-box mono valor-negativo">${formatCurrency(r.total_saidas_pagas)}</div></div>
              <div class="prompt-field full">
                <label>${t("colProjectedBal")}</label>
                <div class="prompt-value-box mono">
                  <span>${formatCurrency(r.saldo_projetado)}</span>
                  <button type="button" class="btn-action primary" style="height:24px;font-size:0.7rem;" id="frmAccEntries">📑 ${t("btnSeeEntries")}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
      document.getElementById("frmAccEntries").addEventListener("click", () => {
        state.filters.entries.contaId = String(r.id);
        state.selectedIndex.entries = 0;
        openModule("entries", "sheet");
      });
    } else {
      const classKey = r.classificacao_custo === "RECEITA" ? "enumRECEITA_CAT" : `enum${r.classificacao_custo}`;
      body.innerHTML = `
        <div class="form-hero-card">
          <div>
            <h3>${escapeHtml(r.codigo)} • ${escapeHtml(r.nome)}</h3>
            <p>${t("grp" + r.grupo_dre)} • ${t(classKey)}</p>
          </div>
          <div class="form-hero-value">
            <span>${t("colAccrualTotal")}</span>
            <strong>${formatCurrency(r.valor_competencia)}</strong>
          </div>
        </div>
        <div class="prompt-sections-grid">
          <div class="prompt-card">
            <h4>${t("secCatInfo")}</h4>
            <div class="prompt-fields-grid">
              <div class="prompt-field"><label>${t("colCode")}</label><div class="prompt-value-box mono">${escapeHtml(r.codigo)}</div></div>
              <div class="prompt-field"><label>${t("colDreOrder")}</label><div class="prompt-value-box mono">${r.ordem_dre}</div></div>
              <div class="prompt-field"><label>${t("colType")}</label><div class="prompt-value-box">${t("enum" + r.tipo)}</div></div>
              <div class="prompt-field"><label>${t("colCostClass")}</label><div class="prompt-value-box">${t(classKey)}</div></div>
              <div class="prompt-field full"><label>${t("colDreGroup")}</label><div class="prompt-value-box">${t("grp" + r.grupo_dre)}</div></div>
            </div>
          </div>
          <div class="prompt-card">
            <h4>${t("secCatTotals")}</h4>
            <div class="prompt-fields-grid">
              <div class="prompt-field"><label>${t("colCount")}</label><div class="prompt-value-box mono">${r.qtd_lancamentos}</div></div>
              <div class="prompt-field"><label>${t("colCashTotal")}</label><div class="prompt-value-box mono">${formatCurrency(r.valor_caixa)}</div></div>
              <div class="prompt-field full">
                <label>${t("colAccrualTotal")}</label>
                <div class="prompt-value-box mono">
                  <span>${formatCurrency(r.valor_competencia)}</span>
                  <button type="button" class="btn-action primary" style="height:24px;font-size:0.7rem;" id="frmCatEntries">📑 ${t("btnSeeEntries")}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
      document.getElementById("frmCatEntries").addEventListener("click", () => {
        state.filters.entries.categoriaId = String(r.id);
        state.selectedIndex.entries = 0;
        openModule("entries", "sheet");
      });
    }
  }

  // =========================================================================
  // NAVEGAÇÃO, FILTROS E EXPORTAÇÕES (CSV / EXCEL / IMPRIMIR)
  // =========================================================================
  function moveRecord(action) {
    const tab = state.activeTab;
    const rows = getFilteredRows(tab);
    if (rows.length === 0) return;
    let idx = state.selectedIndex[tab] || 0;
    if (action === "first") idx = 0;
    else if (action === "prev") idx = Math.max(0, idx - 1);
    else if (action === "next") idx = Math.min(rows.length - 1, idx + 1);
    else if (action === "last") idx = rows.length - 1;
    state.selectedIndex[tab] = idx;
    renderCurrentView();
  }

  function clearActiveFilters() {
    const tab = state.activeTab;
    if (tab === "dashboards" && window.verticeDashboard) {
      window.verticeDashboard.clearFilters();
      return;
    }
    if (tab === "entries") {
      state.filters.entries = { busca: "", mesInicio: "1", mesFim: "12", tipo: "", status: "", contaId: "", categoriaId: "", centroCusto: "" };
    } else if (tab === "accounts") {
      state.filters.accounts = { busca: "", tipoConta: "" };
    } else if (tab === "categories") {
      state.filters.categories = { busca: "", tipo: "", grupoDre: "" };
    }
    state.selectedIndex[tab] = 0;
    renderCurrentView();
  }

  function buildExportFilterSummary(tab) {
    const parts = [];
    if (tab === "entries") {
      const f = state.filters.entries;
      parts.push(`${String(f.mesInicio || "1").padStart(2, "0")}–${String(f.mesFim || "12").padStart(2, "0")}/2026`);
      if (f.tipo) parts.push(t("enum" + f.tipo));
      if (f.status) parts.push(t("enum" + f.status));
      if (f.contaId) {
        const c = state.data.contas.find((x) => String(x.id) === String(f.contaId));
        if (c) parts.push(c.codigo);
      }
      if (f.categoriaId) {
        const cat = state.data.categorias.find((x) => String(x.id) === String(f.categoriaId));
        if (cat) parts.push(cat.nome);
      }
      if (f.centroCusto) parts.push(f.centroCusto);
      if (f.busca && f.busca.trim()) parts.push(`"${f.busca.trim()}"`);
    } else if (tab === "accounts") {
      const f = state.filters.accounts;
      if (f.tipoConta) parts.push(t("enum" + f.tipoConta));
      if (f.busca && f.busca.trim()) parts.push(`"${f.busca.trim()}"`);
    } else if (tab === "categories") {
      const f = state.filters.categories;
      if (f.tipo) parts.push(t("enum" + f.tipo));
      if (f.grupoDre) parts.push(t("grp" + f.grupoDre));
      if (f.busca && f.busca.trim()) parts.push(`"${f.busca.trim()}"`);
    }
    return parts.join(" • ");
  }

  async function exportTable(format) {
    const tab = state.activeTab;
    if (tab === "dashboards" && window.verticeDashboard) {
      window.verticeDashboard.exportDre(format);
      return;
    }
    if (tab !== "entries" && tab !== "accounts" && tab !== "categories") return;
    const rows = getFilteredRows(tab);
    const cols = getColumnsSchema(tab).filter((c) => c.key !== "_action");

    if (format === "csv") {
      const header = cols.map((c) => `"${c.label}"`).join(";");
      const body = rows
        .map((r) => cols.map((c) => `"${String(r[c.key] ?? "").replace(/"/g, '""')}"`).join(";"))
        .join("\r\n");
      const blob = new Blob(["\uFEFF" + header + "\r\n" + body], { type: "text/csv;charset=utf-8;" });
      downloadBlob(blob, `vertice_${tab}_2026.csv`);
      return;
    }

    if (window.VERTICE_EXCEL && typeof window.VERTICE_EXCEL.exportTableXlsx === "function") {
      try {
        await window.VERTICE_EXCEL.exportTableXlsx(tab, rows, cols, {
          filterSummary: buildExportFilterSummary(tab),
          lang: getLang(),
        });
      } catch (err) {
        console.error("Erro ao exportar .xlsx:", err);
      }
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // =========================================================================
  // TOOLTIPS GLOBAIS EM 4 IDIOMAS
  // =========================================================================
  function initTooltips() {
    const tipEl = document.getElementById("verticeTooltip");
    let currentTarget = null;

    function show(target) {
      const key = target.getAttribute("data-tooltip-key");
      if (!key) return;
      tipEl.textContent = t(key);
      tipEl.classList.add("visible");
      const rect = target.getBoundingClientRect();
      const tipRect = tipEl.getBoundingClientRect();
      let left = rect.left + rect.width / 2 - tipRect.width / 2;
      let top = rect.bottom + 8;
      if (left < 8) left = 8;
      if (left + tipRect.width > window.innerWidth - 8) left = window.innerWidth - tipRect.width - 8;
      if (top + tipRect.height > window.innerHeight - 8) top = rect.top - tipRect.height - 8;
      tipEl.style.left = `${Math.round(left)}px`;
      tipEl.style.top = `${Math.round(top)}px`;
    }

    function hide() {
      currentTarget = null;
      tipEl.classList.remove("visible");
    }

    document.addEventListener("mouseover", (e) => {
      const target = e.target.closest("[data-tooltip-key]");
      if (target && target !== currentTarget) {
        currentTarget = target;
        show(target);
      }
    });
    document.addEventListener("mouseout", (e) => {
      if (currentTarget && !currentTarget.contains(e.relatedTarget)) hide();
    });
    document.addEventListener("mousedown", hide);
    document.addEventListener("scroll", hide, true);
  }

  // =========================================================================
  // INICIALIZAÇÃO DE EVENTOS
  // =========================================================================
  function initEvents() {
    document.getElementById("brandHomeLink").addEventListener("click", (e) => {
      e.preventDefault();
      switchTab("home");
    });

    document.querySelectorAll(".ribbon-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.getElementById("btnPinRibbon").addEventListener("click", toggleRibbonCollapse);

    // Dropdowns Tema e Idioma
    const themeTrigger = document.getElementById("themeTrigger");
    const themeMenu = document.getElementById("themeMenu");
    const langTrigger = document.getElementById("langTrigger");
    const langMenu = document.getElementById("langMenu");

    themeTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      langMenu.classList.remove("open");
      themeMenu.classList.toggle("open");
    });

    langTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      themeMenu.classList.remove("open");
      langMenu.classList.toggle("open");
    });

    document.addEventListener("click", () => {
      themeMenu.classList.remove("open");
      langMenu.classList.remove("open");
    });

    themeMenu.querySelectorAll(".erp-dropdown-opt").forEach((opt) => {
      opt.addEventListener("click", () => {
        applyTheme(opt.dataset.theme);
        themeMenu.classList.remove("open");
        if (state.activeTab === "dashboards" && window.verticeDashboard) {
          window.verticeDashboard.render();
        }
      });
    });

    langMenu.querySelectorAll(".erp-dropdown-opt").forEach((opt) => {
      opt.addEventListener("click", () => {
        const lang = opt.dataset.lang;
        setLang(lang);
        document.getElementById("currentLangLabel").textContent = LANG_LABELS[lang];
        langMenu.querySelectorAll(".erp-dropdown-opt").forEach((b) => b.classList.toggle("active", b.dataset.lang === lang));
        langMenu.classList.remove("open");
        applyTheme(state.theme);
        applyRibbonState();
        updateConnectionBadge();
        updateHomeStats();
        updateClocks();
        renderCurrentView();
      });
    });

    // Modos e Navegação (Ribbon + Barra)
    document.getElementById("ribBtnSheet").addEventListener("click", () => setMode("sheet"));
    document.getElementById("swBtnSheet").addEventListener("click", () => setMode("sheet"));
    document.getElementById("ribBtnForm").addEventListener("click", () => setMode("form"));
    document.getElementById("swBtnForm").addEventListener("click", () => setMode("form"));
    document.getElementById("frmBtnBackSheet").addEventListener("click", () => setMode("sheet"));

    document.getElementById("ribNavFirst").addEventListener("click", () => moveRecord("first"));
    document.getElementById("frmBtnFirst").addEventListener("click", () => moveRecord("first"));
    document.getElementById("ribNavPrev").addEventListener("click", () => moveRecord("prev"));
    document.getElementById("frmBtnPrev").addEventListener("click", () => moveRecord("prev"));
    document.getElementById("ribNavNext").addEventListener("click", () => moveRecord("next"));
    document.getElementById("frmBtnNext").addEventListener("click", () => moveRecord("next"));
    document.getElementById("ribNavLast").addEventListener("click", () => moveRecord("last"));
    document.getElementById("frmBtnLast").addEventListener("click", () => moveRecord("last"));

    document.getElementById("frmJumpSelect").addEventListener("change", (e) => {
      state.selectedIndex[state.activeTab] = Number(e.target.value);
      renderCurrentView();
    });

    document.getElementById("ribBtnRefresh").addEventListener("click", loadAllData);
    document.getElementById("ribBtnClear").addEventListener("click", clearActiveFilters);
    document.getElementById("ribBtnCsv").addEventListener("click", () => exportTable("csv"));
    document.getElementById("ribBtnExcel").addEventListener("click", () => exportTable("excel"));
    document.getElementById("ribBtnPrint").addEventListener("click", () => window.print());

    // Tela Flutuante de Filtros (abrir/fechar/limpar/arrastar)
    document.getElementById("btnToggleFilters").addEventListener("click", toggleFiltersPanel);
    document.getElementById("btnHeaderClearFilters").addEventListener("click", clearActiveFilters);
    document.getElementById("btnCloseFilters").addEventListener("click", closeFiltersPanel);
    document.getElementById("btnPopClose").addEventListener("click", closeFiltersPanel);
    document.getElementById("btnPopClear").addEventListener("click", clearActiveFilters);

    const dragHandle = document.getElementById("filtersDragHandle");
    const pop = document.getElementById("filtersPopover");
    let draggingPop = false, dStartX = 0, dStartY = 0, origLeft = 0, origTop = 0;
    dragHandle.addEventListener("mousedown", (e) => {
      if (e.target.closest("button")) return;
      draggingPop = true;
      dStartX = e.clientX;
      dStartY = e.clientY;
      origLeft = pop.offsetLeft;
      origTop = pop.offsetTop;
      e.preventDefault();
    });
    window.addEventListener("mousemove", (e) => {
      if (!draggingPop) return;
      const maxL = Math.max(8, window.innerWidth - pop.offsetWidth - 8);
      const maxT = Math.max(8, window.innerHeight - pop.offsetHeight - 8);
      pop.style.left = `${Math.min(maxL, Math.max(8, origLeft + (e.clientX - dStartX)))}px`;
      pop.style.top = `${Math.min(maxT, Math.max(8, origTop + (e.clientY - dStartY)))}px`;
    });
    window.addEventListener("mouseup", () => { draggingPop = false; });
    window.addEventListener("resize", () => {
      if (state.filtersOpen) positionFiltersPanel();
    });

    document.getElementById("btnClockFormat").addEventListener("click", () => {
      state.clock24h = !state.clock24h;
      localStorage.setItem("vertice_clock24", String(state.clock24h));
      updateClocks();
    });

    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (state.theme === "system-auto") applyTheme("system-auto");
    });

    // Atalhos de Teclado
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.filtersOpen) {
        closeFiltersPanel();
        return;
      }
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "SELECT") return;
      const tab = state.activeTab;
      if (tab !== "entries" && tab !== "accounts" && tab !== "categories") return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveRecord("next");
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        moveRecord("prev");
      } else if (e.key === "Enter" && state.modes[tab] === "sheet") {
        e.preventDefault();
        setMode("form");
      } else if (e.altKey && e.key.toLowerCase() === "r") {
        e.preventDefault();
        loadAllData();
      }
    });
  }

  // Bootstrap
  window.verticeApp = {
    switchTab,
    openModule,
    drillDownEntries,
    openEntryById,
    toggleRibbonCollapse,
    isRibbonCollapsed: () => state.ribbonCollapsed,
    getData: () => state.data,
    isOnline: () => state.online,
  };

  document.addEventListener("DOMContentLoaded", () => {
    const lang = getLang();
    document.getElementById("currentLangLabel").textContent = LANG_LABELS[lang] || LANG_LABELS.pt;
    document.querySelectorAll("#langMenu .erp-dropdown-opt").forEach((b) => {
      b.classList.toggle("active", b.dataset.lang === lang);
    });

    applyI18n();
    applyTheme(state.theme);
    applyRibbonState();
    initTooltips();
    initEvents();
    updateClocks();
    setInterval(updateClocks, 1000);
    loadAllData();
  });
})();
