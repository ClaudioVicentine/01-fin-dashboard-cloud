/**
 * Vértice Financeiro • Motor dos Dashboards Executivos em 4 Telas Focadas
 * - Tela 1: Visão Geral (4 KPIs + Fluxo de Caixa 2026 em tela cheia)
 * - Tela 2: Custos & Centros (3 KPIs + Categorias 50% | Centros de Custo 50%)
 * - Tela 3: Tesouraria & Pendências (4 KPIs + Contas Bancárias 55% | Títulos em Atraso/A Vencer 45%)
 * - Tela 4: DRE Gerencial (3 KPIs de Margem + DRE em tela cheia com cabeçalho fixo)
 * - Filtros em janela flutuante arrastável + Modo Apresentação (recolhe Ribbon)
 */
(function () {
  const { t, getLang, formatCurrency, formatDate } = window.VERTICE_I18N;
  const CFG = window.VERTICE_CONFIG;

  const LOCALE_MAP = { pt: "pt-BR", en: "en-US", es: "es-ES", de: "de-DE" };

  const dashState = {
    activeScreen: "overview", // overview | costs | treasury | dre
    filtersOpen: false,
    regime: "CAIXA", // CAIXA | COMPETENCIA
    mesInicio: 1,
    mesFim: 12,
    contaId: "",
    centroCusto: "",
    collapsedGroups: {},
    charts: {},
    lastPayload: null,
  };

  function getCssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function formatCompactBRL(val) {
    const num = Number(val || 0);
    if (Math.abs(num) >= 1_000_000) return `R$ ${(num / 1_000_000).toFixed(2)}M`;
    if (Math.abs(num) >= 1_000) return `R$ ${(num / 1_000).toFixed(0)}k`;
    return formatCurrency(num);
  }

  function formatMonthShort(mesNum) {
    const dt = new Date(Date.UTC(2026, mesNum - 1, 15));
    const lbl = new Intl.DateTimeFormat(LOCALE_MAP[getLang()] || "pt-BR", {
      month: "short",
      timeZone: "UTC",
    }).format(dt);
    return `${lbl.charAt(0).toUpperCase() + lbl.slice(1)}/26`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // =========================================================================
  // CARREGAMENTO DE DADOS (ONLINE FASTAPI OU FALLBACK OFFLINE IDÊNTICO)
  // =========================================================================
  async function fetchJson(path) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CFG.REQUEST_TIMEOUT_MS || 3500);
    try {
      const resp = await fetch(`${CFG.API_BASE_URL}${path}`, {
        signal: ctrl.signal,
        headers: { Accept: "application/json" },
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function buildQueryParams(includeRegime = true, includeMonths = true) {
    const p = new URLSearchParams();
    if (includeMonths) {
      p.set("mes_inicio", String(dashState.mesInicio));
      p.set("mes_fim", String(dashState.mesFim));
    }
    if (dashState.contaId) p.set("conta_id", String(dashState.contaId));
    if (dashState.centroCusto) p.set("centro_custo", dashState.centroCusto);
    if (includeRegime) p.set("regime", dashState.regime);
    return p.toString();
  }

  function computeOfflineDashboard() {
    const data = window.verticeApp.getData();
    const lancs = data.lancamentos || [];
    const contas = data.contas || [];
    const categorias = data.categorias || [];
    const catMap = Object.fromEntries(categorias.map((c) => [String(c.id), c]));

    const inPeriod = lancs.filter((l) => {
      const m = parseInt(String(l.competencia).slice(5, 7), 10);
      if (m < dashState.mesInicio || m > dashState.mesFim) return false;
      if (dashState.contaId && String(l.conta_id) !== String(dashState.contaId)) return false;
      if (dashState.centroCusto && l.centro_custo !== dashState.centroCusto) return false;
      return true;
    });

    const inRegime = inPeriod.filter((l) => (dashState.regime === "CAIXA" ? l.status === "PAGO" : true));
    const sumWhere = (arr, fn) => arr.reduce((acc, item) => (fn(item) ? acc + Number(item.valor || 0) : acc), 0);

    const receita_bruta = +sumWhere(inRegime, (l) => l.tipo === "RECEITA" && l.grupo_dre === "RECEITA_OPERACIONAL").toFixed(2);
    const receita_financeira = +sumWhere(inRegime, (l) => l.tipo === "RECEITA" && l.grupo_dre === "RESULTADO_FINANCEIRO").toFixed(2);
    const impostos = +sumWhere(inRegime, (l) => l.tipo === "DESPESA" && l.grupo_dre === "IMPOSTOS_SOBRE_RECEITA").toFixed(2);
    const receita_liquida = +(receita_bruta - impostos).toFixed(2);
    const custos_diretos = +sumWhere(inRegime, (l) => l.tipo === "DESPESA" && l.grupo_dre === "CUSTO_DIRETO").toFixed(2);
    const despesas_operacionais = +sumWhere(inRegime, (l) => l.tipo === "DESPESA" && l.grupo_dre === "DESPESA_OPERACIONAL").toFixed(2);
    const despesas_financeiras = +sumWhere(inRegime, (l) => l.tipo === "DESPESA" && l.grupo_dre === "RESULTADO_FINANCEIRO").toFixed(2);
    const despesa_total = +(impostos + custos_diretos + despesas_operacionais + despesas_financeiras).toFixed(2);
    const receita_total = +(receita_bruta + receita_financeira).toFixed(2);
    const resultado_liquido = +(receita_total - despesa_total).toFixed(2);

    const contasFiltradas = dashState.contaId ? contas.filter((c) => String(c.id) === String(dashState.contaId)) : contas;
    const saldo_bancario_atual = +contasFiltradas.reduce((a, c) => a + Number(c.saldo_atual || 0), 0).toFixed(2);
    const saldo_bancario_projetado = +contasFiltradas.reduce((a, c) => a + Number(c.saldo_projetado || 0), 0).toFixed(2);

    const a_receber_aberto = +sumWhere(inPeriod, (l) => l.tipo === "RECEITA" && l.status !== "PAGO").toFixed(2);
    const a_pagar_aberto = +sumWhere(inPeriod, (l) => l.tipo === "DESPESA" && l.status !== "PAGO").toFixed(2);
    const atrasado_receber = +sumWhere(inPeriod, (l) => l.tipo === "RECEITA" && l.status === "ATRASADO").toFixed(2);
    const atrasado_pagar = +sumWhere(inPeriod, (l) => l.tipo === "DESPESA" && l.status === "ATRASADO").toFixed(2);
    const qtd_atrasados = inPeriod.filter((l) => l.status === "ATRASADO").length;

    const resumo = {
      regime: dashState.regime,
      receita_bruta,
      receita_financeira,
      receita_total,
      impostos,
      receita_liquida,
      custos_diretos,
      despesas_operacionais,
      despesas_financeiras,
      despesa_total,
      resultado_liquido,
      margem_liquida_pct: receita_liquida ? +((resultado_liquido / receita_liquida) * 100).toFixed(2) : 0,
      carga_tributaria_pct: receita_bruta ? +((impostos / receita_bruta) * 100).toFixed(2) : 0,
      saldo_bancario_atual,
      saldo_bancario_projetado,
      a_receber_aberto,
      a_pagar_aberto,
      atrasado_receber,
      atrasado_pagar,
      qtd_atrasados,
      qtd_lancamentos: inRegime.length,
    };

    const saldo_inicial_base = dashState.centroCusto
      ? 0
      : +contasFiltradas.reduce((a, c) => a + Number(c.saldo_inicial || 0), 0).toFixed(2);
    let acumReal = saldo_inicial_base;
    let acumProj = saldo_inicial_base;
    const fluxoItens = [];
    for (let m = 1; m <= 12; m++) {
      const mItems = lancs.filter((l) => {
        const lm = parseInt(String(l.competencia).slice(5, 7), 10);
        if (lm !== m) return false;
        if (dashState.contaId && String(l.conta_id) !== String(dashState.contaId)) return false;
        if (dashState.centroCusto && l.centro_custo !== dashState.centroCusto) return false;
        return true;
      });
      const rp = +sumWhere(mItems, (l) => l.tipo === "RECEITA" && l.status === "PAGO").toFixed(2);
      const dp = +sumWhere(mItems, (l) => l.tipo === "DESPESA" && l.status === "PAGO").toFixed(2);
      const rprev = +sumWhere(mItems, (l) => l.tipo === "RECEITA" && l.status !== "PAGO").toFixed(2);
      const dprev = +sumWhere(mItems, (l) => l.tipo === "DESPESA" && l.status !== "PAGO").toFixed(2);
      acumReal = +(acumReal + (rp - dp)).toFixed(2);
      acumProj = +(acumProj + (rp + rprev - (dp + dprev))).toFixed(2);
      fluxoItens.push({
        mes_num: m,
        receitas_pagas: rp,
        despesas_pagas: dp,
        resultado_realizado: +(rp - dp).toFixed(2),
        saldo_acumulado_realizado: acumReal,
        receitas_previstas: rprev,
        despesas_previstas: dprev,
        saldo_acumulado_projetado: acumProj,
      });
    }

    const catAgg = {};
    const ccAgg = {};
    inRegime.forEach((l) => {
      const cKey = String(l.categoria_id);
      if (!catAgg[cKey]) {
        const metaCat = catMap[cKey] || {};
        catAgg[cKey] = {
          categoria_id: Number(l.categoria_id),
          codigo: l.categoria_codigo || metaCat.codigo || "",
          nome: l.categoria_nome || metaCat.nome || "",
          tipo: l.tipo,
          grupo_dre: l.grupo_dre || metaCat.grupo_dre || "",
          classificacao_custo: l.classificacao_custo || metaCat.classificacao_custo || "",
          cor_hex: metaCat.cor_hex || "#6366F1",
          ordem_dre: metaCat.ordem_dre || 99,
          valor_total: 0,
          qtd_lancamentos: 0,
        };
      }
      catAgg[cKey].valor_total = +(catAgg[cKey].valor_total + Number(l.valor || 0)).toFixed(2);
      catAgg[cKey].qtd_lancamentos += 1;

      const cc = l.centro_custo || "Corporativo";
      if (!ccAgg[cc]) ccAgg[cc] = { centro_custo: cc, receitas: 0, despesas: 0, resultado: 0, qtd_lancamentos: 0 };
      if (l.tipo === "RECEITA") ccAgg[cc].receitas = +(ccAgg[cc].receitas + Number(l.valor || 0)).toFixed(2);
      else ccAgg[cc].despesas = +(ccAgg[cc].despesas + Number(l.valor || 0)).toFixed(2);
      ccAgg[cc].resultado = +(ccAgg[cc].receitas - ccAgg[cc].despesas).toFixed(2);
      ccAgg[cc].qtd_lancamentos += 1;
    });

    const catList = Object.values(catAgg).sort((a, b) => b.valor_total - a.valor_total);
    const totalDespCat = sumWhere(catList, (c) => c.tipo === "DESPESA");
    const totalRecCat = sumWhere(catList, (c) => c.tipo === "RECEITA");
    catList.forEach((c) => {
      const base = c.tipo === "RECEITA" ? totalRecCat : totalDespCat;
      c.percentual = base ? +((c.valor_total / base) * 100).toFixed(2) : 0;
    });

    const groupOrder = [
      ["RECEITA_OPERACIONAL", "+"],
      ["IMPOSTOS_SOBRE_RECEITA", "-"],
      ["CUSTO_DIRETO", "-"],
      ["DESPESA_OPERACIONAL", "-"],
      ["RESULTADO_FINANCEIRO", "+/-"],
    ];
    const grupos = groupOrder.map(([codigo, sinal]) => {
      const linhas = catList
        .filter((c) => c.grupo_dre === codigo)
        .sort((a, b) => a.ordem_dre - b.ordem_dre)
        .map((c) => ({
          categoria_id: c.categoria_id,
          categoria_codigo: c.codigo,
          categoria_nome: c.nome,
          cor_hex: c.cor_hex,
          valor: c.valor_total,
          percentual_receita_liquida: receita_liquida ? +((c.valor_total / receita_liquida) * 100).toFixed(2) : 0,
          qtd_lancamentos: c.qtd_lancamentos,
        }));
      const sub = codigo === "RESULTADO_FINANCEIRO"
        ? +(receita_financeira - despesas_financeiras).toFixed(2)
        : +linhas.reduce((a, b) => a + b.valor, 0).toFixed(2);
      return {
        codigo,
        sinal,
        subtotal: sub,
        percentual_receita_liquida: receita_liquida ? +((sub / receita_liquida) * 100).toFixed(2) : 0,
        linhas,
      };
    });

    const lucro_bruto = +(receita_liquida - custos_diretos).toFixed(2);
    const ebitda = +(lucro_bruto - despesas_operacionais).toFixed(2);

    return {
      resumo,
      fluxo: { saldo_inicial_base, itens: fluxoItens },
      dre: {
        regime: dashState.regime,
        receita_bruta,
        impostos_sobre_receita: impostos,
        receita_liquida,
        custos_diretos,
        lucro_bruto,
        despesas_operacionais,
        ebitda,
        resultado_financeiro: +(receita_financeira - despesas_financeiras).toFixed(2),
        lucro_liquido: resultado_liquido,
        margem_bruta_pct: receita_liquida ? +((lucro_bruto / receita_liquida) * 100).toFixed(2) : 0,
        margem_ebitda_pct: receita_liquida ? +((ebitda / receita_liquida) * 100).toFixed(2) : 0,
        margem_liquida_pct: receita_liquida ? +((resultado_liquido / receita_liquida) * 100).toFixed(2) : 0,
        grupos,
      },
      cats: {
        categorias: catList,
        centros_custo: Object.values(ccAgg).sort((a, b) => b.receitas - a.receitas),
      },
      contas: { contas },
    };
  }

  async function loadDashboardPayload() {
    if (window.verticeApp && window.verticeApp.isOnline()) {
      try {
        const qFull = buildQueryParams(true, true);
        const qFlow = buildQueryParams(false, false);
        const qCat = new URLSearchParams({
          mes_inicio: String(dashState.mesInicio),
          mes_fim: String(dashState.mesFim),
          regime: dashState.regime,
        });
        if (dashState.contaId) qCat.set("conta_id", String(dashState.contaId));

        const [resumo, fluxo, dre, cats, contas] = await Promise.all([
          fetchJson(`/dashboard/resumo?${qFull}`),
          fetchJson(`/dashboard/fluxo-mensal?${qFlow}`),
          fetchJson(`/dashboard/dre?${qFull}`),
          fetchJson(`/dashboard/categorias?${qCat.toString()}`),
          fetchJson("/contas"),
        ]);
        return { resumo, fluxo, dre, cats, contas };
      } catch (_err) {
        return computeOfflineDashboard();
      }
    }
    return computeOfflineDashboard();
  }

  // =========================================================================
  // FILTROS FLUTUANTES DO DASHBOARD
  // =========================================================================
  function countActiveDashFilters() {
    let n = 0;
    if (dashState.mesInicio !== 1) n++;
    if (dashState.mesFim !== 12) n++;
    if (dashState.contaId) n++;
    if (dashState.centroCusto) n++;
    return n;
  }

  function syncControlsUI() {
    const data = window.verticeApp.getData();
    const monthOpts = Array.from({ length: 12 }, (_, i) => i + 1)
      .map((m) => `<option value="${m}">${String(m).padStart(2, "0")}/2026</option>`)
      .join("");

    const selIni = document.getElementById("dashFltMesIni");
    const selFim = document.getElementById("dashFltMesFim");
    const selConta = document.getElementById("dashFltConta");
    const selCC = document.getElementById("dashFltCC");

    if (selIni) {
      selIni.innerHTML = monthOpts;
      selIni.value = String(dashState.mesInicio);
    }
    if (selFim) {
      selFim.innerHTML = monthOpts;
      selFim.value = String(dashState.mesFim);
    }
    if (selConta) {
      selConta.innerHTML =
        `<option value="">${t("optAll")}</option>` +
        (data.contas || [])
          .map((c) => `<option value="${c.id}" ${String(dashState.contaId) === String(c.id) ? "selected" : ""}>${escapeHtml(c.codigo)} — ${escapeHtml(c.instituicao)}</option>`)
          .join("");
    }
    if (selCC) {
      selCC.innerHTML =
        `<option value="">${t("optAll")}</option>` +
        (data.centrosCusto || [])
          .map((cc) => `<option value="${escapeHtml(cc)}" ${dashState.centroCusto === cc ? "selected" : ""}>${escapeHtml(cc)}</option>`)
          .join("");
    }

    document.querySelectorAll(".regime-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.regime === dashState.regime);
    });
    document.querySelectorAll(".period-pill").forEach((b) => {
      const m1 = Number(b.dataset.m1);
      const m2 = Number(b.dataset.m2);
      b.classList.toggle("active", dashState.mesInicio === m1 && dashState.mesFim === m2);
    });

    const count = countActiveDashFilters();
    const btnFlt = document.getElementById("dashBtnFilters");
    const btnClr = document.getElementById("dashBtnClear");
    const badge = document.getElementById("dashActiveFiltersCount");
    const liveRange = document.getElementById("dashFltLiveRange");

    if (btnFlt) {
      btnFlt.classList.toggle("is-open", dashState.filtersOpen);
      btnFlt.classList.toggle("has-active", count > 0);
    }
    if (btnClr) btnClr.classList.toggle("has-active", count > 0 || dashState.regime !== "CAIXA");
    if (badge) {
      badge.textContent = String(count);
      badge.style.display = count > 0 ? "inline-flex" : "none";
    }
    if (liveRange) {
      liveRange.textContent = `${String(dashState.mesInicio).padStart(2, "0")}–${String(dashState.mesFim).padStart(2, "0")}/2026`;
    }

    const btnPresent = document.getElementById("dashBtnPresent");
    if (btnPresent && window.verticeApp && typeof window.verticeApp.isRibbonCollapsed === "function") {
      btnPresent.classList.toggle("primary", window.verticeApp.isRibbonCollapsed());
    }
  }

  function positionDashFilters() {
    const pop = document.getElementById("dashFiltersPopover");
    const trigger = document.getElementById("dashBtnFilters");
    if (!pop || !trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popW = Math.min(700, window.innerWidth - 24);
    let left = rect.right - popW;
    if (left < 12) left = 12;
    if (left + popW > window.innerWidth - 12) left = window.innerWidth - popW - 12;
    let top = rect.bottom + 8;
    if (top + 310 > window.innerHeight - 12) top = Math.max(12, window.innerHeight - 330);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function openDashFilters() {
    dashState.filtersOpen = true;
    const pop = document.getElementById("dashFiltersPopover");
    if (pop) pop.classList.add("open");
    positionDashFilters();
    syncControlsUI();
  }

  function closeDashFilters() {
    dashState.filtersOpen = false;
    const pop = document.getElementById("dashFiltersPopover");
    if (pop) pop.classList.remove("open");
    syncControlsUI();
  }

  // =========================================================================
  // RENDERIZAÇÃO POR TELA (4 TELAS FOCADAS)
  // =========================================================================
  function destroyChart(id) {
    if (dashState.charts[id]) {
      dashState.charts[id].destroy();
      delete dashState.charts[id];
    }
  }

  function getChartColors() {
    return {
      textPrimary: getCssVar("--text-primary") || "#10243A",
      textSecondary: getCssVar("--text-secondary") || "#243D59",
      borderSubtle: getCssVar("--border-subtle") || "#98B0C8",
      tipBg: getCssVar("--tooltip-bg") || "#0F1D2E",
      tipText: getCssVar("--tooltip-text") || "#F8FAFC",
      surfaceBg: getCssVar("--bg-surface") || "#DCE6F1",
    };
  }

  function buildCommonTooltip(c) {
    return {
      backgroundColor: c.tipBg,
      titleColor: c.tipText,
      bodyColor: c.tipText,
      borderColor: c.borderSubtle,
      borderWidth: 1,
      padding: 10,
      callbacks: {
        label: (ctx) => {
          const v = ctx.parsed && typeof ctx.parsed === "object" ? (ctx.parsed.y ?? ctx.parsed.x) : ctx.parsed;
          return ` ${ctx.dataset.label || ctx.label}: ${formatCurrency(v)}`;
        },
      },
    };
  }

  // TELA 1: VISÃO GERAL (4 KPIs + Fluxo de Caixa 2026)
  function renderScreenOverview(payload) {
    const { resumo, dre, fluxo } = payload;
    const kpiBox = document.getElementById("dashKpisOverview");
    if (kpiBox) {
      kpiBox.innerHTML = `
        <div class="kpi-card" style="--kpi-accent:#10B981;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiGrossRev")}</span>
            <span class="status-badge badge-success">${dashState.regime === "CAIXA" ? t("regimeCaixa") : t("regimeCompetencia")}</span>
          </div>
          <div class="kpi-value">${formatCurrency(resumo.receita_bruta)}</div>
          <div class="kpi-sub"><span>${t("kpiNetRevSub")}: <strong>${formatCurrency(resumo.receita_liquida)}</strong></span></div>
        </div>

        <div class="kpi-card" style="--kpi-accent:#EF4444;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiTotalExp")}</span>
            <span class="status-badge badge-neutral">${t("kpiTaxBurden")} ${resumo.carga_tributaria_pct}%</span>
          </div>
          <div class="kpi-value">${formatCurrency(resumo.despesa_total)}</div>
          <div class="kpi-sub"><span>${t("grpIMPOSTOS_SOBRE_RECEITA")}: <strong>${formatCurrency(resumo.impostos)}</strong></span></div>
        </div>

        <div class="kpi-card" style="--kpi-accent:#38BDF8;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiNetProfit")}</span>
            <span class="status-badge badge-info">${t("kpiNetMargin")} ${resumo.margem_liquida_pct}%</span>
          </div>
          <div class="kpi-value">${formatCurrency(resumo.resultado_liquido)}</div>
          <div class="kpi-sub"><span>EBITDA: <strong>${formatCurrency(dre.ebitda)}</strong> (${dre.margem_ebitda_pct}%)</span></div>
        </div>

        <div class="kpi-card" style="--kpi-accent:#6366F1;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiBankBal")}</span>
            <span class="status-badge badge-success">3 ${t("statAccounts").split(" ")[0]}</span>
          </div>
          <div class="kpi-value">${formatCurrency(resumo.saldo_bancario_atual)}</div>
          <div class="kpi-sub"><span>${t("kpiProjected")}: <strong>${formatCurrency(resumo.saldo_bancario_projetado)}</strong></span></div>
        </div>
      `;
    }

    if (typeof window.Chart === "undefined") return;
    destroyChart("chartCashFlow");
    const c = getChartColors();
    const fluxoItens = (fluxo && fluxo.itens) || [];
    const flowCtx = document.getElementById("chartCashFlow");
    if (flowCtx) {
      dashState.charts.chartCashFlow = new Chart(flowCtx, {
        data: {
          labels: fluxoItens.map((i) => formatMonthShort(i.mes_num)),
          datasets: [
            {
              type: "bar",
              label: t("lblSettledInflows"),
              data: fluxoItens.map((i) => i.receitas_pagas),
              backgroundColor: "rgba(16, 185, 129, 0.84)",
              borderRadius: 4,
              yAxisID: "y",
              order: 2,
            },
            {
              type: "bar",
              label: t("lblSettledOutflows"),
              data: fluxoItens.map((i) => i.despesas_pagas),
              backgroundColor: "rgba(239, 68, 68, 0.80)",
              borderRadius: 4,
              yAxisID: "y",
              order: 2,
            },
            {
              type: "line",
              label: t("lblRealizedBal"),
              data: fluxoItens.map((i) => i.saldo_acumulado_realizado),
              borderColor: "#0284C7",
              backgroundColor: "#0284C7",
              borderWidth: 2.6,
              tension: 0.25,
              pointRadius: 3.5,
              yAxisID: "y1",
              order: 1,
            },
            {
              type: "line",
              label: t("lblProjectedBalSeries"),
              data: fluxoItens.map((i) => i.saldo_acumulado_projetado),
              borderColor: "#F59E0B",
              backgroundColor: "#F59E0B",
              borderWidth: 2,
              borderDash: [6, 4],
              tension: 0.25,
              pointRadius: 3,
              yAxisID: "y1",
              order: 1,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: "index", intersect: false },
          onClick: (_evt, elements) => {
            if (!elements.length) return;
            const item = fluxoItens[elements[0].index];
            if (item) {
              window.verticeApp.drillDownEntries({
                mesInicio: String(item.mes_num),
                mesFim: String(item.mes_num),
              });
            }
          },
          plugins: {
            legend: { labels: { color: c.textPrimary, font: { size: 11, weight: "600" } } },
            tooltip: buildCommonTooltip(c),
          },
          scales: {
            x: { ticks: { color: c.textSecondary, font: { size: 11 } }, grid: { display: false } },
            y: { position: "left", ticks: { color: c.textSecondary, font: { size: 11 }, callback: (v) => formatCompactBRL(v) }, grid: { color: c.borderSubtle } },
            y1: { position: "right", ticks: { color: c.textSecondary, font: { size: 11 }, callback: (v) => formatCompactBRL(v) }, grid: { drawOnChartArea: false } },
          },
        },
      });
    }
  }

  // TELA 2: CUSTOS & CENTROS (3 KPIs + Despesas por Categoria + Centros de Custo)
  function renderScreenCosts(payload) {
    const { resumo, cats } = payload;
    const kpiBox = document.getElementById("dashKpisCosts");
    if (kpiBox) {
      const pct = (v) => (resumo.receita_bruta ? ((v / resumo.receita_bruta) * 100).toFixed(1) : "0.0");
      kpiBox.innerHTML = `
        <div class="kpi-card" style="--kpi-accent:#EF4444;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiDirectCosts")}</span>
            <span class="status-badge badge-danger">${pct(resumo.custos_diretos)}%</span>
          </div>
          <div class="kpi-value">${formatCurrency(resumo.custos_diretos)}</div>
          <div class="kpi-sub"><span>${t("grpCUSTO_DIRETO")}</span></div>
        </div>

        <div class="kpi-card" style="--kpi-accent:#8B5CF6;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiOpex")}</span>
            <span class="status-badge badge-neutral">${pct(resumo.despesas_operacionais)}%</span>
          </div>
          <div class="kpi-value">${formatCurrency(resumo.despesas_operacionais)}</div>
          <div class="kpi-sub"><span>${t("grpDESPESA_OPERACIONAL")}</span></div>
        </div>

        <div class="kpi-card" style="--kpi-accent:#F59E0B;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiTaxesTotal")}</span>
            <span class="status-badge badge-warning">${resumo.carga_tributaria_pct}%</span>
          </div>
          <div class="kpi-value">${formatCurrency(resumo.impostos)}</div>
          <div class="kpi-sub"><span>${t("kpiTaxBurden")} s/ ${t("kpiGrossRev")}</span></div>
        </div>
      `;
    }

    if (typeof window.Chart === "undefined") return;
    const c = getChartColors();

    destroyChart("chartExpensesCat");
    const expCats = ((cats && cats.categorias) || []).filter((x) => x.tipo === "DESPESA");
    const catCtx = document.getElementById("chartExpensesCat");
    if (catCtx) {
      dashState.charts.chartExpensesCat = new Chart(catCtx, {
        type: "doughnut",
        data: {
          labels: expCats.map((x) => x.nome),
          datasets: [{
            data: expCats.map((x) => x.valor_total),
            backgroundColor: expCats.map((x) => x.cor_hex || "#6366F1"),
            borderColor: c.surfaceBg,
            borderWidth: 2,
            hoverOffset: 8,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "56%",
          onClick: (_evt, elements) => {
            if (!elements.length) return;
            const item = expCats[elements[0].index];
            if (item) {
              window.verticeApp.drillDownEntries({
                categoriaId: String(item.categoria_id),
                mesInicio: String(dashState.mesInicio),
                mesFim: String(dashState.mesFim),
              });
            }
          },
          plugins: {
            legend: { position: "bottom", labels: { color: c.textPrimary, boxWidth: 11, font: { size: 10.5 } } },
            tooltip: {
              backgroundColor: c.tipBg,
              titleColor: c.tipText,
              bodyColor: c.tipText,
              borderColor: c.borderSubtle,
              borderWidth: 1,
              callbacks: {
                label: (ctx) => {
                  const cat = expCats[ctx.dataIndex];
                  return ` ${formatCurrency(ctx.parsed)} (${cat ? cat.percentual : 0}%)`;
                },
              },
            },
          },
        },
      });
    }

    destroyChart("chartCostCenters");
    const ccList = (cats && cats.centros_custo) || [];
    const ccCtx = document.getElementById("chartCostCenters");
    if (ccCtx) {
      dashState.charts.chartCostCenters = new Chart(ccCtx, {
        type: "bar",
        data: {
          labels: ccList.map((x) => x.centro_custo),
          datasets: [
            { label: t("lblRevenues"), data: ccList.map((x) => x.receitas), backgroundColor: "rgba(16, 185, 129, 0.85)", borderRadius: 4 },
            { label: t("lblExpenses"), data: ccList.map((x) => x.despesas), backgroundColor: "rgba(239, 68, 68, 0.80)", borderRadius: 4 },
          ],
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_evt, elements) => {
            if (!elements.length) return;
            const cc = ccList[elements[0].index];
            if (cc) {
              window.verticeApp.drillDownEntries({
                centroCusto: cc.centro_custo,
                mesInicio: String(dashState.mesInicio),
                mesFim: String(dashState.mesFim),
              });
            }
          },
          plugins: {
            legend: { labels: { color: c.textPrimary, font: { size: 11, weight: "600" } } },
            tooltip: buildCommonTooltip(c),
          },
          scales: {
            x: { ticks: { color: c.textSecondary, font: { size: 11 }, callback: (v) => formatCompactBRL(v) }, grid: { color: c.borderSubtle } },
            y: { ticks: { color: c.textPrimary, font: { size: 11, weight: "600" } }, grid: { display: false } },
          },
        },
      });
    }
  }

  // TELA 3: TESOURARIA & PENDÊNCIAS (4 KPIs + Bancos 55% | Lista de Pendências 45%)
  function renderScreenTreasury(payload) {
    const { resumo, contas } = payload;
    const kpiBox = document.getElementById("dashKpisTreasury");
    if (kpiBox) {
      kpiBox.innerHTML = `
        <div class="kpi-card" style="--kpi-accent:#0284C7;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiBankBal")}</span>
            <span class="status-badge badge-success">3 ${t("statAccounts").split(" ")[0]}</span>
          </div>
          <div class="kpi-value">${formatCurrency(resumo.saldo_bancario_atual)}</div>
          <div class="kpi-sub"><span>${t("colInitialBal")}: <strong>${formatCurrency((contas.contas || []).reduce((a, b) => a + Number(b.saldo_inicial || 0), 0))}</strong></span></div>
        </div>

        <div class="kpi-card" style="--kpi-accent:#10B981;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiProjBalance")}</span>
            <span class="status-badge badge-info">${t("kpiProjected")}</span>
          </div>
          <div class="kpi-value">${formatCurrency(resumo.saldo_bancario_projetado)}</div>
          <div class="kpi-sub"><span>Δ: <strong>${formatCurrency(resumo.saldo_bancario_projetado - resumo.saldo_bancario_atual)}</strong></span></div>
        </div>

        <div class="kpi-card kpi-clickable" id="kpiTreReceivable" style="--kpi-accent:#F59E0B;" data-tooltip-key="tipDashKpiReceivable">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiReceivable")}</span>
            <span class="status-badge ${resumo.atrasado_receber > 0 ? "badge-danger" : "badge-warning"}">${formatCurrency(resumo.atrasado_receber)} ${t("kpiOverdueCount")}</span>
          </div>
          <div class="kpi-value">${formatCurrency(resumo.a_receber_aberto)}</div>
          <div class="kpi-sub"><span>${t("chartHintDrill")} ➔</span></div>
        </div>

        <div class="kpi-card kpi-clickable" id="kpiTrePayable" style="--kpi-accent:#EC4899;" data-tooltip-key="tipDashKpiPayable">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiPayable")}</span>
            <span class="status-badge ${resumo.qtd_atrasados > 0 ? "badge-danger" : "badge-neutral"}">${resumo.qtd_atrasados} ${t("kpiOverdueCount")}</span>
          </div>
          <div class="kpi-value">${formatCurrency(resumo.a_pagar_aberto)}</div>
          <div class="kpi-sub"><span>${t("kpiOverdueTitle")}: <strong>${formatCurrency(resumo.atrasado_pagar)}</strong></span></div>
        </div>
      `;

      document.getElementById("kpiTreReceivable").addEventListener("click", () => {
        window.verticeApp.drillDownEntries({
          tipo: "RECEITA",
          status: resumo.atrasado_receber > 0 ? "ATRASADO" : "PENDENTE",
          mesInicio: String(dashState.mesInicio),
          mesFim: String(dashState.mesFim),
        });
      });
      document.getElementById("kpiTrePayable").addEventListener("click", () => {
        window.verticeApp.drillDownEntries({
          tipo: resumo.qtd_atrasados > 0 ? "" : "DESPESA",
          status: resumo.qtd_atrasados > 0 ? "ATRASADO" : "PENDENTE",
          mesInicio: String(dashState.mesInicio),
          mesFim: String(dashState.mesFim),
        });
      });
    }

    // Lista interativa de títulos em aberto (Atrasados no topo, depois próximos vencimentos)
    const listEl = document.getElementById("dashPendingList");
    const badgeEl = document.getElementById("pendingCountBadge");
    const allLancs = (window.verticeApp.getData().lancamentos || []).filter((l) => {
      if (l.status === "PAGO") return false;
      const m = parseInt(String(l.competencia).slice(5, 7), 10);
      if (m < dashState.mesInicio || m > dashState.mesFim) return false;
      if (dashState.contaId && String(l.conta_id) !== String(dashState.contaId)) return false;
      if (dashState.centroCusto && l.centro_custo !== dashState.centroCusto) return false;
      return true;
    });
    allLancs.sort((a, b) => {
      if (a.status !== b.status) return a.status === "ATRASADO" ? -1 : 1;
      return String(a.data_vencimento).localeCompare(String(b.data_vencimento));
    });

    if (badgeEl) badgeEl.textContent = String(allLancs.length);
    if (listEl) {
      if (allLancs.length === 0) {
        listEl.innerHTML = `<div style="padding:1.5rem;text-align:center;color:var(--text-muted);font-size:0.8rem;">${t("pendingEmpty")}</div>`;
      } else {
        listEl.innerHTML = allLancs.map((item) => {
          const isOverdue = item.status === "ATRASADO";
          const stCls = isOverdue ? "badge-danger" : "badge-warning";
          const valCls = item.tipo === "RECEITA" ? "valor-positivo" : "valor-negativo";
          return `
            <div class="pending-item ${isOverdue ? "is-overdue" : "is-pending"}" data-entry-id="${item.id}" data-tooltip-key="tipPendingItem">
              <div class="pending-item-main">
                <div class="pending-item-title">#${item.id} • ${escapeHtml(item.descricao)}</div>
                <div class="pending-item-meta">${escapeHtml(item.contraparte)} • ${t("colDueDate")}: ${formatDate(item.data_vencimento)} • ${escapeHtml(item.conta_codigo)}</div>
              </div>
              <div class="pending-item-right">
                <div class="pending-item-val ${valCls}">${formatCurrency(item.valor)}</div>
                <span class="status-badge ${stCls}" style="margin-top:2px;">${t("enum" + item.status)}</span>
              </div>
            </div>
          `;
        }).join("");

        listEl.querySelectorAll(".pending-item").forEach((el) => {
          el.addEventListener("click", () => {
            window.verticeApp.openEntryById(Number(el.dataset.entryId));
          });
        });
      }
    }

    if (typeof window.Chart === "undefined") return;
    destroyChart("chartBanks");
    const c = getChartColors();
    const contasList = (contas && contas.contas) || [];
    const bankCtx = document.getElementById("chartBanks");
    if (bankCtx) {
      dashState.charts.chartBanks = new Chart(bankCtx, {
        type: "bar",
        data: {
          labels: contasList.map((b) => b.codigo),
          datasets: [
            { label: t("colInitialBal"), data: contasList.map((b) => b.saldo_inicial), backgroundColor: "rgba(148, 163, 184, 0.85)", borderRadius: 4 },
            { label: t("colCurrentBal"), data: contasList.map((b) => b.saldo_atual), backgroundColor: "rgba(14, 165, 233, 0.88)", borderRadius: 4 },
            { label: t("colProjectedBal"), data: contasList.map((b) => b.saldo_projetado), backgroundColor: "rgba(16, 185, 129, 0.85)", borderRadius: 4 },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_evt, elements) => {
            if (!elements.length) return;
            const bank = contasList[elements[0].index];
            if (bank) window.verticeApp.drillDownEntries({ contaId: String(bank.id) });
          },
          plugins: {
            legend: { labels: { color: c.textPrimary, font: { size: 11, weight: "600" } } },
            tooltip: buildCommonTooltip(c),
          },
          scales: {
            x: { ticks: { color: c.textPrimary, font: { size: 11, weight: "700" } }, grid: { display: false } },
            y: { ticks: { color: c.textSecondary, font: { size: 11 }, callback: (v) => formatCompactBRL(v) }, grid: { color: c.borderSubtle } },
          },
        },
      });
    }
  }

  // TELA 4: DRE GERENCIAL (3 KPIs Margem + Tabela DRE Tela Cheia)
  function renderScreenDre(payload) {
    const { dre } = payload;
    const kpiBox = document.getElementById("dashKpisDre");
    if (kpiBox) {
      kpiBox.innerHTML = `
        <div class="kpi-card" style="--kpi-accent:#10B981;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiGrossMargin")}</span>
            <span class="status-badge badge-success">${dre.margem_bruta_pct}%</span>
          </div>
          <div class="kpi-value">${formatCurrency(dre.lucro_bruto)}</div>
          <div class="kpi-sub"><span>${t("kpiNetRevSub")}: <strong>${formatCurrency(dre.receita_liquida)}</strong></span></div>
        </div>

        <div class="kpi-card" style="--kpi-accent:#0284C7;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiEbitdaMargin")}</span>
            <span class="status-badge badge-info">${dre.margem_ebitda_pct}%</span>
          </div>
          <div class="kpi-value">${formatCurrency(dre.ebitda)}</div>
          <div class="kpi-sub"><span>${t("grpDESPESA_OPERACIONAL")}: <strong>${formatCurrency(dre.despesas_operacionais)}</strong></span></div>
        </div>

        <div class="kpi-card" style="--kpi-accent:#6366F1;">
          <div class="kpi-top">
            <span class="kpi-label">${t("kpiNetMarginTitle")}</span>
            <span class="status-badge badge-info">${dre.margem_liquida_pct}%</span>
          </div>
          <div class="kpi-value">${formatCurrency(dre.lucro_liquido)}</div>
          <div class="kpi-sub"><span>${t("grpRESULTADO_FINANCEIRO")}: <strong>${formatCurrency(dre.resultado_financeiro)}</strong></span></div>
        </div>
      `;
    }
    renderDRETable(dre);
  }

  function renderDRETable(dre) {
    const tbody = document.getElementById("dreTableBody");
    if (!tbody || !dre) return;

    const rowsHtml = [];
    const pushSubtotal = (label, val, pct, isFinal = false) => {
      const cls = isFinal ? "dre-final-row" : "dre-subtotal-row";
      rowsHtml.push(`
        <tr class="${cls}">
          <td>${escapeHtml(label)}</td>
          <td class="num">—</td>
          <td class="num">${formatCurrency(val)}</td>
          <td class="num">${Number(pct || 0).toFixed(2)}%</td>
        </tr>
      `);
    };

    const renderGroup = (grpCode) => {
      const grp = (dre.grupos || []).find((g) => g.codigo === grpCode);
      if (!grp) return;
      const collapsed = !!dashState.collapsedGroups[grpCode];
      const arrow = collapsed ? "▶" : "▼";
      const signPrefix = grp.sinal === "-" ? "(-)" : grp.sinal === "+" ? "(+)" : "(+/-)";
      const grpTitle = `${signPrefix} ${t("grp" + grpCode)}`;

      rowsHtml.push(`
        <tr class="dre-group-row" data-dre-group="${grpCode}" data-tooltip-key="tipDashDreRow">
          <td>${arrow} ${escapeHtml(grpTitle)}</td>
          <td class="num">${grp.linhas.reduce((a, l) => a + l.qtd_lancamentos, 0)}</td>
          <td class="num">${formatCurrency(grp.subtotal)}</td>
          <td class="num">${Number(grp.percentual_receita_liquida || 0).toFixed(2)}%</td>
        </tr>
      `);

      if (!collapsed) {
        grp.linhas.forEach((l) => {
          const avPct = Math.min(100, Math.max(0, Math.abs(Number(l.percentual_receita_liquida || 0))));
          rowsHtml.push(`
            <tr class="dre-line-row" data-dre-cat="${l.categoria_id}" data-tooltip-key="tipDashDreRow">
              <td style="padding-left:1.75rem;">
                <span class="dre-cat-dot" style="background:${l.cor_hex};"></span>
                <span style="font-family:var(--font-mono);font-size:0.74rem;opacity:0.8;">${escapeHtml(l.categoria_codigo)}</span>
                — ${escapeHtml(l.categoria_nome)}
              </td>
              <td class="num">${l.qtd_lancamentos}</td>
              <td class="num">${formatCurrency(l.valor)}</td>
              <td class="num">
                <div class="av-bar-wrap">
                  <div class="av-bar-track"><div class="av-bar-fill" style="width:${avPct}%;"></div></div>
                  <span>${Number(l.percentual_receita_liquida || 0).toFixed(2)}%</span>
                </div>
              </td>
            </tr>
          `);
        });
      }
    };

    renderGroup("RECEITA_OPERACIONAL");
    renderGroup("IMPOSTOS_SOBRE_RECEITA");
    pushSubtotal(t("dreNetRevenue"), dre.receita_liquida, 100.0);
    renderGroup("CUSTO_DIRETO");
    pushSubtotal(`${t("dreGrossProfit")} (${dre.margem_bruta_pct}%)`, dre.lucro_bruto, dre.margem_bruta_pct);
    renderGroup("DESPESA_OPERACIONAL");
    pushSubtotal(`${t("dreEbitda")} (${dre.margem_ebitda_pct}%)`, dre.ebitda, dre.margem_ebitda_pct);
    renderGroup("RESULTADO_FINANCEIRO");
    pushSubtotal(`${t("dreNetIncome")} (${dre.margem_liquida_pct}%)`, dre.lucro_liquido, dre.margem_liquida_pct, true);

    tbody.innerHTML = rowsHtml.join("");

    tbody.querySelectorAll("[data-dre-group]").forEach((tr) => {
      tr.addEventListener("click", () => {
        const g = tr.dataset.dreGroup;
        dashState.collapsedGroups[g] = !dashState.collapsedGroups[g];
        renderDRETable(dre);
      });
    });

    tbody.querySelectorAll("[data-dre-cat]").forEach((tr) => {
      tr.addEventListener("click", () => {
        window.verticeApp.drillDownEntries({
          categoriaId: String(tr.dataset.dreCat),
          mesInicio: String(dashState.mesInicio),
          mesFim: String(dashState.mesFim),
        });
      });
    });
  }

  function renderActiveScreenOnly() {
    const payload = dashState.lastPayload;
    if (!payload) return;

    document.querySelectorAll(".dash-subtab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.screen === dashState.activeScreen);
    });
    document.querySelectorAll(".dash-screen").forEach((sc) => {
      sc.classList.toggle("active", sc.id === `dash-screen-${dashState.activeScreen}`);
    });

    if (dashState.activeScreen === "overview") renderScreenOverview(payload);
    else if (dashState.activeScreen === "costs") renderScreenCosts(payload);
    else if (dashState.activeScreen === "treasury") renderScreenTreasury(payload);
    else if (dashState.activeScreen === "dre") renderScreenDre(payload);
  }

  function switchScreen(screen) {
    dashState.activeScreen = screen;
    renderActiveScreenOnly();
  }

  async function exportDre(format) {
    const dre = dashState.lastPayload && dashState.lastPayload.dre;
    const fluxo = dashState.lastPayload && dashState.lastPayload.fluxo;
    if (!dre) return;

    if (format === "csv") {
      const lines = [];
      const addRow = (nome, qtd, val, av) => lines.push([nome, qtd, val, av]);
      (dre.grupos || []).forEach((g) => {
        addRow(t("grp" + g.codigo), g.linhas.reduce((a, l) => a + l.qtd_lancamentos, 0), g.subtotal, g.percentual_receita_liquida);
        g.linhas.forEach((l) => addRow(`  ${l.categoria_codigo} - ${l.categoria_nome}`, l.qtd_lancamentos, l.valor, l.percentual_receita_liquida));
        if (g.codigo === "IMPOSTOS_SOBRE_RECEITA") addRow(t("dreNetRevenue"), "", dre.receita_liquida, 100.0);
        if (g.codigo === "CUSTO_DIRETO") addRow(t("dreGrossProfit"), "", dre.lucro_bruto, dre.margem_bruta_pct);
        if (g.codigo === "DESPESA_OPERACIONAL") addRow(t("dreEbitda"), "", dre.ebitda, dre.margem_ebitda_pct);
      });
      addRow(t("dreNetIncome"), "", dre.lucro_liquido, dre.margem_liquida_pct);

      const filename = `vertice_dre_2026_${dashState.regime.toLowerCase()}.csv`;
      const header = `"${t("dreColAccount")}";"${t("dreColQty")}";"${t("dreColValue")}";"${t("dreColAV")}"`;
      const body = lines.map((r) => r.map((c) => `"${String(c)}"`).join(";")).join("\r\n");
      downloadBlob(new Blob(["\uFEFF" + header + "\r\n" + body], { type: "text/csv;charset=utf-8;" }), filename);
      return;
    }

    if (window.VERTICE_EXCEL && typeof window.VERTICE_EXCEL.exportDreXlsx === "function") {
      try {
        const data = window.verticeApp ? window.verticeApp.getData() : { contas: [] };
        const contaObj = (data.contas || []).find((c) => String(c.id) === String(dashState.contaId));
        await window.VERTICE_EXCEL.exportDreXlsx(dre, fluxo, {
          regime: dashState.regime,
          mesInicio: dashState.mesInicio,
          mesFim: dashState.mesFim,
          contaLabel: contaObj ? contaObj.codigo : "",
          centroCusto: dashState.centroCusto || "",
        });
      } catch (err) {
        console.error("Erro ao exportar DRE .xlsx:", err);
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

  function clearFilters() {
    dashState.regime = "CAIXA";
    dashState.mesInicio = 1;
    dashState.mesFim = 12;
    dashState.contaId = "";
    dashState.centroCusto = "";
    render();
  }

  async function render() {
    const view = document.getElementById("view-dashboards");
    if (!view || !view.classList.contains("active")) return;
    syncControlsUI();
    dashState.lastPayload = await loadDashboardPayload();
    renderActiveScreenOnly();
  }

  function initDashboardEvents() {
    document.querySelectorAll(".dash-subtab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchScreen(btn.dataset.screen));
    });

    document.querySelectorAll(".regime-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        dashState.regime = btn.dataset.regime;
        render();
      });
    });

    document.querySelectorAll(".period-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        dashState.mesInicio = Number(btn.dataset.m1);
        dashState.mesFim = Number(btn.dataset.m2);
        render();
      });
    });

    const selIni = document.getElementById("dashFltMesIni");
    const selFim = document.getElementById("dashFltMesFim");
    const selConta = document.getElementById("dashFltConta");
    const selCC = document.getElementById("dashFltCC");

    if (selIni) {
      selIni.addEventListener("change", (e) => {
        dashState.mesInicio = Number(e.target.value);
        if (dashState.mesInicio > dashState.mesFim) dashState.mesFim = dashState.mesInicio;
        render();
      });
    }
    if (selFim) {
      selFim.addEventListener("change", (e) => {
        dashState.mesFim = Number(e.target.value);
        if (dashState.mesFim < dashState.mesInicio) dashState.mesInicio = dashState.mesFim;
        render();
      });
    }
    if (selConta) {
      selConta.addEventListener("change", (e) => {
        dashState.contaId = e.target.value;
        render();
      });
    }
    if (selCC) {
      selCC.addEventListener("change", (e) => {
        dashState.centroCusto = e.target.value;
        render();
      });
    }

    const btnFlt = document.getElementById("dashBtnFilters");
    const btnClose = document.getElementById("dashBtnCloseFilters");
    const btnPopClose = document.getElementById("dashPopClose");
    const btnPopClear = document.getElementById("dashPopClear");
    const btnClr = document.getElementById("dashBtnClear");
    const btnExpDre = document.getElementById("btnExportDre");
    const btnPresent = document.getElementById("dashBtnPresent");

    if (btnFlt) {
      btnFlt.addEventListener("click", () => {
        if (dashState.filtersOpen) closeDashFilters();
        else openDashFilters();
      });
    }
    if (btnClose) btnClose.addEventListener("click", closeDashFilters);
    if (btnPopClose) btnPopClose.addEventListener("click", closeDashFilters);
    if (btnPopClear) btnPopClear.addEventListener("click", clearFilters);
    if (btnClr) btnClr.addEventListener("click", clearFilters);
    if (btnExpDre) btnExpDre.addEventListener("click", () => exportDre("excel"));
    if (btnPresent) {
      btnPresent.addEventListener("click", () => {
        if (window.verticeApp && window.verticeApp.toggleRibbonCollapse) {
          window.verticeApp.toggleRibbonCollapse();
          syncControlsUI();
        }
      });
    }

    // Arraste da janela flutuante de filtros do Dashboard
    const dragHandle = document.getElementById("dashFiltersDragHandle");
    const pop = document.getElementById("dashFiltersPopover");
    if (dragHandle && pop) {
      let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
      dragHandle.addEventListener("mousedown", (e) => {
        if (e.target.closest("button")) return;
        dragging = true;
        sx = e.clientX;
        sy = e.clientY;
        ox = pop.offsetLeft;
        oy = pop.offsetTop;
        e.preventDefault();
      });
      window.addEventListener("mousemove", (e) => {
        if (!dragging) return;
        const maxL = Math.max(8, window.innerWidth - pop.offsetWidth - 8);
        const maxT = Math.max(8, window.innerHeight - pop.offsetHeight - 8);
        pop.style.left = `${Math.min(maxL, Math.max(8, ox + (e.clientX - sx)))}px`;
        pop.style.top = `${Math.min(maxT, Math.max(8, oy + (e.clientY - sy)))}px`;
      });
      window.addEventListener("mouseup", () => { dragging = false; });
      window.addEventListener("resize", () => {
        if (dashState.filtersOpen) positionDashFilters();
      });
    }

    document.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      if (e.key === "Escape" && dashState.filtersOpen) {
        closeDashFilters();
        return;
      }
      if (tag === "INPUT" || tag === "SELECT") return;
      const view = document.getElementById("view-dashboards");
      if (!view || !view.classList.contains("active")) return;
      const map = { "1": "overview", "2": "costs", "3": "treasury", "4": "dre" };
      if (map[e.key]) {
        e.preventDefault();
        switchScreen(map[e.key]);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", initDashboardEvents);

  window.verticeDashboard = {
    render,
    switchScreen,
    clearFilters,
    exportDre,
    closeFilters: closeDashFilters,
  };
})();
