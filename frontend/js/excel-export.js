/**
 * Vértice Financeiro • Exportação Profissional OpenXML (.xlsx via ExcelJS)
 * - Substitui HTML .xls por workbooks reais .xlsx estilizados na paleta Safira & Névoa Nórdica
 * - Banner institucional, subtítulo com contexto/filtros, cabeçalho congelado, AutoFilter
 * - Formatos reais de moeda BRL, datas, inteiros, percentuais, zebra, cores semânticas
 * - Autoajuste inteligente de largura das colunas e fórmulas nativas (=SUM, =SUMIF)
 */
(function () {
  const { t, getLang, formatCompetence } = window.VERTICE_I18N;

  // Paleta Corporativa (ARGB 8 dígitos para OpenXML)
  const COLORS = {
    navyBanner: "FF1E344D",
    navyHeader: "FF26405E",
    subtitleBg: "FFDCE6F1",
    groupBg: "FFE6EFF8",
    subtotalBg: "FFCBDCEB",
    zebraOdd: "FFFFFFFF",
    zebraEven: "FFF2F6FA",
    textDark: "FF10243A",
    textMuted: "FF334155",
    white: "FFFFFFFF",
    borderLight: "FFCBD5E1",
    borderHeader: "FF98B0C8",
    borderDark: "FF1E344D",
    greenFill: "FFD1FAE5",
    greenText: "FF065F46",
    redFill: "FFFEE2E2",
    redText: "FF991B1B",
    amberFill: "FFFEF3C7",
    amberText: "FF92400E",
    blueAccent: "FF0369A1",
  };

  const NUM_FMT = {
    currency: '"R$ "#,##0.00;-"R$ "#,##0.00;"R$ "0.00',
    integer: "#,##0",
    percent: "0.00%",
  };

  function getDateFormat() {
    return getLang() === "en" ? "mm/dd/yyyy" : "dd/mm/yyyy";
  }

  function colLetter(colIdx) {
    let n = colIdx;
    let s = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function sanitizeSheetName(name) {
    const cleaned = String(name || "Planilha").replace(/[\\/*?:\[\]]/g, " ").trim();
    return (cleaned || "Planilha").slice(0, 31);
  }

  function parseIsoDateUtc(isoStr) {
    if (!isoStr) return null;
    const s = String(isoStr).slice(0, 10);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  }

  function formatTimestamp() {
    const langMap = { pt: "pt-BR", en: "en-US", es: "es-ES", de: "de-DE" };
    return new Intl.DateTimeFormat(langMap[getLang()] || "pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date());
  }

  function thinBorder(color = COLORS.borderLight) {
    return {
      top: { style: "thin", color: { argb: color } },
      left: { style: "thin", color: { argb: color } },
      bottom: { style: "thin", color: { argb: color } },
      right: { style: "thin", color: { argb: color } },
    };
  }

  function applyBannerAndSubtitle(ws, colCount, reportTitle, subtitleText) {
    const lastCol = colLetter(colCount);

    // Linha 1: Banner Institucional
    ws.mergeCells(`A1:${lastCol}1`);
    const r1 = ws.getRow(1);
    r1.height = 30;
    const c1 = ws.getCell("A1");
    c1.value = `VÉRTICE CONSULTORIA & ANALYTICS LTDA. — ${reportTitle}`;
    c1.font = { name: "Calibri", size: 13, bold: true, color: { argb: COLORS.white } };
    c1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.navyBanner } };
    c1.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

    // Linha 2: Subtítulo com Data/Hora, Filtros e Regime
    ws.mergeCells(`A2:${lastCol}2`);
    const r2 = ws.getRow(2);
    r2.height = 20;
    const c2 = ws.getCell("A2");
    c2.value = subtitleText;
    c2.font = { name: "Calibri", size: 9.5, italic: true, color: { argb: COLORS.textDark } };
    c2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.subtitleBg } };
    c2.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    for (let i = 1; i <= colCount; i++) {
      ws.getCell(2, i).border = {
        bottom: { style: "thin", color: { argb: COLORS.borderHeader } },
      };
    }

    // Linha 3: Espaçador
    ws.getRow(3).height = 8;
  }

  function applyHeaderRow(ws, headerRowIdx, colSpecs) {
    const row = ws.getRow(headerRowIdx);
    row.height = 26;
    colSpecs.forEach((spec, idx) => {
      const cell = row.getCell(idx + 1);
      cell.value = spec.label;
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.white } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.navyHeader } };
      cell.alignment = {
        vertical: "middle",
        horizontal: spec.headerAlign || spec.align || "left",
        wrapText: true,
      };
      cell.border = thinBorder(COLORS.borderHeader);
    });
  }

  function configureSheetViewAndPrint(ws, colCount, headerRowIdx, enableAutoFilter) {
    ws.views = [{ state: "frozen", ySplit: headerRowIdx, showGridLines: true }];
    if (enableAutoFilter) {
      ws.autoFilter = {
        from: { row: headerRowIdx, column: 1 },
        to: { row: headerRowIdx, column: colCount },
      };
    }
    ws.pageSetup = {
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: `1:${headerRowIdx}`,
    };
  }

  function estimateDisplayLen(val, kind) {
    if (val === null || val === undefined) return 1;
    if (val instanceof Date) return 12;
    if (typeof val === "object" && val.formula !== undefined) {
      val = val.result !== undefined ? val.result : 0;
    }
    if (kind === "currency") {
      const num = Number(val || 0);
      const formatted = Math.abs(num).toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      return (num < 0 ? 4 : 3) + formatted.length + 1;
    }
    if (kind === "percent") {
      return 8;
    }
    if (kind === "int") {
      return String(Math.round(Number(val || 0))).length + 2;
    }
    return String(val).length;
  }

  function autoFitColumns(ws, colSpecs, headerRowIdx, lastRowIdx) {
    colSpecs.forEach((spec, idx) => {
      const colNumber = idx + 1;
      const headerCell = ws.getCell(headerRowIdx, colNumber);
      let maxLen = String(headerCell.value || "").length + 3; // +3 pelo ícone do AutoFilter

      for (let r = headerRowIdx + 1; r <= lastRowIdx; r++) {
        const cell = ws.getCell(r, colNumber);
        if (cell.isMerged) continue;
        const len = estimateDisplayLen(cell.value, spec.kind);
        if (len > maxLen) maxLen = len;
      }

      const padded = maxLen + 3;
      const minW = spec.minWidth || 10;
      const maxW = spec.maxWidth || 44;
      ws.getColumn(colNumber).width = Math.max(minW, Math.min(maxW, padded));
    });
  }

  function createWorkbook() {
    if (typeof window.ExcelJS === "undefined") {
      throw new Error("ExcelJS library is not loaded.");
    }
    const wb = new window.ExcelJS.Workbook();
    wb.creator = "Vértice Consultoria & Analytics";
    wb.lastModifiedBy = "Vértice Financeiro Cloud ERP";
    wb.created = new Date();
    wb.modified = new Date();
    return wb;
  }

  async function saveWorkbook(wb, filename) {
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // =========================================================================
  // 1. EXPORTAÇÃO DE TABELAS (LANÇAMENTOS, CONTAS, CATEGORIAS)
  // =========================================================================
  function getTableColSpec(tab, col) {
    const key = col.key;
    const base = { key, label: col.label, kind: "text", align: "left", minWidth: 12, maxWidth: 42 };

    if (key === "id" || key === "ordem_dre") {
      return { ...base, kind: "int", align: "center", headerAlign: "center", minWidth: 8, maxWidth: 12 };
    }
    if (key === "competencia") {
      return { ...base, kind: "text", align: "center", headerAlign: "center", minWidth: 15, maxWidth: 18 };
    }
    if (key === "data_vencimento" || key === "data_pagamento") {
      return { ...base, kind: "date", align: "center", headerAlign: "center", minWidth: 14, maxWidth: 17 };
    }
    if (key === "tipo" || key === "status" || key === "tipo_conta" || key === "classificacao_custo") {
      return { ...base, kind: "badge", align: "center", headerAlign: "center", minWidth: 14, maxWidth: 20 };
    }
    if (key === "codigo" || key === "conta_codigo") {
      return { ...base, kind: "code", align: "center", headerAlign: "center", minWidth: 13, maxWidth: 18 };
    }
    if (key === "qtd_lancamentos") {
      return { ...base, kind: "int", align: "right", headerAlign: "right", minWidth: 12, maxWidth: 16 };
    }
    if (
      key === "valor" ||
      key === "saldo_inicial" ||
      key === "total_entradas_pagas" ||
      key === "total_saidas_pagas" ||
      key === "saldo_atual" ||
      key === "saldo_projetado" ||
      key === "valor_caixa" ||
      key === "valor_competencia"
    ) {
      return { ...base, kind: "currency", align: "right", headerAlign: "right", minWidth: 19, maxWidth: 25 };
    }
    if (key === "descricao") {
      return { ...base, minWidth: 28, maxWidth: 48 };
    }
    if (key === "contraparte" || key === "categoria_nome" || (tab === "categories" && key === "nome")) {
      return { ...base, minWidth: 24, maxWidth: 38 };
    }
    return base;
  }

  function applySemanticBadgeStyle(cell, rawKey, valueCode) {
    if (rawKey === "tipo") {
      if (valueCode === "RECEITA") {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.greenFill } };
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.greenText } };
      } else if (valueCode === "DESPESA") {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.redFill } };
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.redText } };
      }
    } else if (rawKey === "status") {
      if (valueCode === "PAGO") {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.greenFill } };
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.greenText } };
      } else if (valueCode === "PENDENTE") {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.amberFill } };
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.amberText } };
      } else if (valueCode === "ATRASADO") {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.redFill } };
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.redText } };
      }
    }
  }

  function resolveTableCellValue(tab, colKey, row) {
    const raw = row[colKey];
    if (colKey === "competencia") return formatCompetence(raw);
    if (colKey === "data_vencimento" || colKey === "data_pagamento") return parseIsoDateUtc(raw) || "—";
    if (colKey === "tipo" || colKey === "status" || colKey === "tipo_conta") return raw ? t("enum" + raw) : "—";
    if (colKey === "grupo_dre") return raw ? t("grp" + raw) : "—";
    if (colKey === "classificacao_custo") {
      if (!raw) return "—";
      const k = raw === "RECEITA" ? "enumRECEITA_CAT" : `enum${raw}`;
      return t(k);
    }
    if (
      colKey === "id" ||
      colKey === "ordem_dre" ||
      colKey === "qtd_lancamentos" ||
      colKey === "valor" ||
      colKey === "saldo_inicial" ||
      colKey === "total_entradas_pagas" ||
      colKey === "total_saidas_pagas" ||
      colKey === "saldo_atual" ||
      colKey === "saldo_projetado" ||
      colKey === "valor_caixa" ||
      colKey === "valor_competencia"
    ) {
      return Number(raw || 0);
    }
    return raw !== null && raw !== undefined && raw !== "" ? String(raw) : "—";
  }

  async function exportTableXlsx(tab, rows, cols, metaInfo = {}) {
    const wb = createWorkbook();
    const sheetTitles = {
      entries: t("xlsxSheetEntries"),
      accounts: t("xlsxSheetAccounts"),
      categories: t("xlsxSheetCategories"),
    };
    const reportTitles = {
      entries: t("modEntriesTitle"),
      accounts: t("modAccountsTitle"),
      categories: t("modCategoriesTitle"),
    };

    const ws = wb.addWorksheet(sanitizeSheetName(sheetTitles[tab] || tab), {
      properties: { defaultRowHeight: 20 },
    });

    const colSpecs = cols.map((c) => getTableColSpec(tab, c));
    const colCount = colSpecs.length;
    const headerRowIdx = 4;

    const filterInfo = metaInfo.filterSummary ? metaInfo.filterSummary : t("xlsxAllRecords");
    const subtitle = `${t("xlsxGeneratedAt")}: ${formatTimestamp()}  |  ${t("xlsxRecords")}: ${rows.length}  |  ${t("xlsxFilters")}: ${filterInfo}`;

    applyBannerAndSubtitle(ws, colCount, reportTitles[tab] || tab, subtitle);
    applyHeaderRow(ws, headerRowIdx, colSpecs);

    const dateFmt = getDateFormat();
    const firstDataRow = headerRowIdx + 1;
    let currentRowIdx = firstDataRow;

    rows.forEach((r, idx) => {
      const wsRow = ws.getRow(currentRowIdx);
      wsRow.height = 20;
      const zebraFill = idx % 2 === 0 ? COLORS.zebraOdd : COLORS.zebraEven;

      colSpecs.forEach((spec, cIdx) => {
        const cell = wsRow.getCell(cIdx + 1);
        const val = resolveTableCellValue(tab, spec.key, r);
        cell.value = val;
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: zebraFill } };
        cell.font = { name: "Calibri", size: 10, color: { argb: COLORS.textDark } };
        cell.alignment = { vertical: "middle", horizontal: spec.align };
        cell.border = thinBorder(COLORS.borderLight);

        if (spec.kind === "currency") {
          cell.numFmt = NUM_FMT.currency;
          if (tab === "entries" && spec.key === "valor") {
            const cColor = r.tipo === "RECEITA" ? COLORS.greenText : COLORS.redText;
            cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: cColor } };
          } else if (tab === "accounts" && spec.key === "total_entradas_pagas") {
            cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.greenText } };
          } else if (tab === "accounts" && spec.key === "total_saidas_pagas") {
            cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.redText } };
          } else if (tab === "accounts" && (spec.key === "saldo_atual" || spec.key === "saldo_projetado")) {
            const cColor = spec.key === "saldo_projetado" ? COLORS.blueAccent : COLORS.textDark;
            cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: cColor } };
          }
        } else if (spec.kind === "int") {
          cell.numFmt = NUM_FMT.integer;
        } else if (spec.kind === "date" && val instanceof Date) {
          cell.numFmt = dateFmt;
        } else if (spec.kind === "code") {
          cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.textDark } };
        } else if (spec.kind === "badge") {
          applySemanticBadgeStyle(cell, spec.key, r[spec.key]);
        }
      });

      currentRowIdx++;
    });

    const lastDataRow = rows.length > 0 ? currentRowIdx - 1 : firstDataRow;
    let lastTableRow = lastDataRow;

    // Bloco de Totais / Resumo com fórmulas nativas (=SUM / =SUMIF)
    if (rows.length > 0) {
      if (tab === "entries") {
        const tipoIdx = colSpecs.findIndex((s) => s.key === "tipo") + 1;
        const valIdx = colSpecs.findIndex((s) => s.key === "valor") + 1;
        if (tipoIdx > 0 && valIdx > 0) {
          const tCol = colLetter(tipoIdx);
          const vCol = colLetter(valIdx);
          const lblRec = t("enumRECEITA");
          const lblDesp = t("enumDESPESA");

          const recSum = rows.reduce((a, r) => a + (r.tipo === "RECEITA" ? Number(r.valor || 0) : 0), 0);
          const despSum = rows.reduce((a, r) => a + (r.tipo === "DESPESA" ? Number(r.valor || 0) : 0), 0);
          const netSum = recSum - despSum;

          currentRowIdx++; // linha separadora
          const summaryRows = [
            {
              label: t("xlsxTotalInflows"),
              formula: `SUMIF(${tCol}${firstDataRow}:${tCol}${lastDataRow},"${lblRec}",${vCol}${firstDataRow}:${vCol}${lastDataRow})`,
              result: +recSum.toFixed(2),
              color: COLORS.greenText,
              fill: COLORS.zebraEven,
            },
            {
              label: t("xlsxTotalOutflows"),
              formula: `SUMIF(${tCol}${firstDataRow}:${tCol}${lastDataRow},"${lblDesp}",${vCol}${firstDataRow}:${vCol}${lastDataRow})`,
              result: +despSum.toFixed(2),
              color: COLORS.redText,
              fill: COLORS.zebraEven,
            },
            {
              label: t("xlsxNetBalance"),
              formula: `${vCol}${currentRowIdx}-${vCol}${currentRowIdx + 1}`,
              result: +netSum.toFixed(2),
              color: netSum >= 0 ? COLORS.greenText : COLORS.redText,
              fill: COLORS.subtitleBg,
              isFinal: true,
            },
          ];

          summaryRows.forEach((sr) => {
            const rObj = ws.getRow(currentRowIdx);
            rObj.height = sr.isFinal ? 24 : 21;
            const labelSpanEnd = valIdx - 1;
            if (labelSpanEnd >= 1) {
              if (labelSpanEnd > 1) ws.mergeCells(currentRowIdx, 1, currentRowIdx, labelSpanEnd);
              const lCell = rObj.getCell(1);
              lCell.value = sr.label;
              lCell.alignment = { vertical: "middle", horizontal: "right" };
              lCell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.textDark } };
            }
            for (let c = 1; c <= colCount; c++) {
              const cell = rObj.getCell(c);
              cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: sr.fill } };
              cell.border = sr.isFinal
                ? {
                    top: { style: "medium", color: { argb: COLORS.borderDark } },
                    bottom: { style: "medium", color: { argb: COLORS.borderDark } },
                    left: { style: "thin", color: { argb: COLORS.borderHeader } },
                    right: { style: "thin", color: { argb: COLORS.borderHeader } },
                  }
                : thinBorder(COLORS.borderHeader);
            }
            const vCell = rObj.getCell(valIdx);
            vCell.value = { formula: sr.formula, result: sr.result };
            vCell.numFmt = NUM_FMT.currency;
            vCell.alignment = { vertical: "middle", horizontal: "right" };
            vCell.font = { name: "Calibri", size: sr.isFinal ? 11 : 10, bold: true, color: { argb: sr.color } };
            lastTableRow = currentRowIdx;
            currentRowIdx++;
          });
        }
      } else if (tab === "accounts") {
        const moneyKeys = ["saldo_inicial", "total_entradas_pagas", "total_saidas_pagas", "saldo_atual", "saldo_projetado"];
        const firstMoneyIdx = colSpecs.findIndex((s) => moneyKeys.includes(s.key)) + 1;
        const rObj = ws.getRow(currentRowIdx);
        rObj.height = 24;

        if (firstMoneyIdx > 1) {
          ws.mergeCells(currentRowIdx, 1, currentRowIdx, firstMoneyIdx - 1);
          const lCell = rObj.getCell(1);
          lCell.value = t("xlsxTotalRow");
          lCell.alignment = { vertical: "middle", horizontal: "right" };
          lCell.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: COLORS.textDark } };
        }

        colSpecs.forEach((spec, cIdx) => {
          const colNum = cIdx + 1;
          const cell = rObj.getCell(colNum);
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.subtitleBg } };
          cell.border = {
            top: { style: "medium", color: { argb: COLORS.borderDark } },
            bottom: { style: "medium", color: { argb: COLORS.borderDark } },
            left: { style: "thin", color: { argb: COLORS.borderHeader } },
            right: { style: "thin", color: { argb: COLORS.borderHeader } },
          };
          if (moneyKeys.includes(spec.key)) {
            const L = colLetter(colNum);
            const sumVal = rows.reduce((a, r) => a + Number(r[spec.key] || 0), 0);
            cell.value = { formula: `SUM(${L}${firstDataRow}:${L}${lastDataRow})`, result: +sumVal.toFixed(2) };
            cell.numFmt = NUM_FMT.currency;
            cell.alignment = { vertical: "middle", horizontal: "right" };
            cell.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: COLORS.textDark } };
          }
        });
        lastTableRow = currentRowIdx;
      } else if (tab === "categories") {
        const tipoIdx = colSpecs.findIndex((s) => s.key === "tipo") + 1;
        const qtdIdx = colSpecs.findIndex((s) => s.key === "qtd_lancamentos") + 1;
        const cxIdx = colSpecs.findIndex((s) => s.key === "valor_caixa") + 1;
        const compIdx = colSpecs.findIndex((s) => s.key === "valor_competencia") + 1;
        if (tipoIdx > 0 && cxIdx > 0 && compIdx > 0) {
          const tCol = colLetter(tipoIdx);
          const qCol = colLetter(qtdIdx);
          const cxCol = colLetter(cxIdx);
          const cpCol = colLetter(compIdx);
          const lblRec = t("enumRECEITA");
          const lblDesp = t("enumDESPESA");

          const recQtd = rows.reduce((a, r) => a + (r.tipo === "RECEITA" ? Number(r.qtd_lancamentos || 0) : 0), 0);
          const despQtd = rows.reduce((a, r) => a + (r.tipo === "DESPESA" ? Number(r.qtd_lancamentos || 0) : 0), 0);
          const recCx = rows.reduce((a, r) => a + (r.tipo === "RECEITA" ? Number(r.valor_caixa || 0) : 0), 0);
          const despCx = rows.reduce((a, r) => a + (r.tipo === "DESPESA" ? Number(r.valor_caixa || 0) : 0), 0);
          const recCp = rows.reduce((a, r) => a + (r.tipo === "RECEITA" ? Number(r.valor_competencia || 0) : 0), 0);
          const despCp = rows.reduce((a, r) => a + (r.tipo === "DESPESA" ? Number(r.valor_competencia || 0) : 0), 0);

          currentRowIdx++;
          const rStart = currentRowIdx;
          const catSummary = [
            {
              label: t("xlsxTotalInflows"),
              qF: `SUMIF(${tCol}${firstDataRow}:${tCol}${lastDataRow},"${lblRec}",${qCol}${firstDataRow}:${qCol}${lastDataRow})`,
              qR: recQtd,
              cxF: `SUMIF(${tCol}${firstDataRow}:${tCol}${lastDataRow},"${lblRec}",${cxCol}${firstDataRow}:${cxCol}${lastDataRow})`,
              cxR: +recCx.toFixed(2),
              cpF: `SUMIF(${tCol}${firstDataRow}:${tCol}${lastDataRow},"${lblRec}",${cpCol}${firstDataRow}:${cpCol}${lastDataRow})`,
              cpR: +recCp.toFixed(2),
              color: COLORS.greenText,
              fill: COLORS.zebraEven,
            },
            {
              label: t("xlsxTotalOutflows"),
              qF: `SUMIF(${tCol}${firstDataRow}:${tCol}${lastDataRow},"${lblDesp}",${qCol}${firstDataRow}:${qCol}${lastDataRow})`,
              qR: despQtd,
              cxF: `SUMIF(${tCol}${firstDataRow}:${tCol}${lastDataRow},"${lblDesp}",${cxCol}${firstDataRow}:${cxCol}${lastDataRow})`,
              cxR: +despCx.toFixed(2),
              cpF: `SUMIF(${tCol}${firstDataRow}:${tCol}${lastDataRow},"${lblDesp}",${cpCol}${firstDataRow}:${cpCol}${lastDataRow})`,
              cpR: +despCp.toFixed(2),
              color: COLORS.redText,
              fill: COLORS.zebraEven,
            },
            {
              label: t("xlsxNetBalance"),
              qF: `${qCol}${rStart}+${qCol}${rStart + 1}`,
              qR: recQtd + despQtd,
              cxF: `${cxCol}${rStart}-${cxCol}${rStart + 1}`,
              cxR: +(recCx - despCx).toFixed(2),
              cpF: `${cpCol}${rStart}-${cpCol}${rStart + 1}`,
              cpR: +(recCp - despCp).toFixed(2),
              color: recCx - despCx >= 0 ? COLORS.greenText : COLORS.redText,
              fill: COLORS.subtitleBg,
              isFinal: true,
            },
          ];

          catSummary.forEach((sr) => {
            const rObj = ws.getRow(currentRowIdx);
            rObj.height = sr.isFinal ? 24 : 21;
            const spanEnd = Math.min(qtdIdx, cxIdx) - 1;
            if (spanEnd >= 1) {
              if (spanEnd > 1) ws.mergeCells(currentRowIdx, 1, currentRowIdx, spanEnd);
              const lCell = rObj.getCell(1);
              lCell.value = sr.label;
              lCell.alignment = { vertical: "middle", horizontal: "right" };
              lCell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.textDark } };
            }
            for (let c = 1; c <= colCount; c++) {
              const cell = rObj.getCell(c);
              cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: sr.fill } };
              cell.border = sr.isFinal
                ? {
                    top: { style: "medium", color: { argb: COLORS.borderDark } },
                    bottom: { style: "medium", color: { argb: COLORS.borderDark } },
                    left: { style: "thin", color: { argb: COLORS.borderHeader } },
                    right: { style: "thin", color: { argb: COLORS.borderHeader } },
                  }
                : thinBorder(COLORS.borderHeader);
            }
            const qCell = rObj.getCell(qtdIdx);
            qCell.value = { formula: sr.qF, result: sr.qR };
            qCell.numFmt = NUM_FMT.integer;
            qCell.alignment = { vertical: "middle", horizontal: "right" };
            qCell.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.textDark } };

            const cxCell = rObj.getCell(cxIdx);
            cxCell.value = { formula: sr.cxF, result: sr.cxR };
            cxCell.numFmt = NUM_FMT.currency;
            cxCell.alignment = { vertical: "middle", horizontal: "right" };
            cxCell.font = { name: "Calibri", size: sr.isFinal ? 11 : 10, bold: true, color: { argb: sr.color } };

            const cpCell = rObj.getCell(compIdx);
            cpCell.value = { formula: sr.cpF, result: sr.cpR };
            cpCell.numFmt = NUM_FMT.currency;
            cpCell.alignment = { vertical: "middle", horizontal: "right" };
            cpCell.font = { name: "Calibri", size: sr.isFinal ? 11 : 10, bold: true, color: { argb: sr.color } };

            lastTableRow = currentRowIdx;
            currentRowIdx++;
          });
        }
      }
    }

    configureSheetViewAndPrint(ws, colCount, headerRowIdx, true);
    autoFitColumns(ws, colSpecs, headerRowIdx, lastTableRow);

    await saveWorkbook(wb, `vertice_${tab}_2026.xlsx`);
  }

  // =========================================================================
  // 2. EXPORTAÇÃO DA DRE GERENCIAL (+ ABA FLUXO MENSAL 2026)
  // =========================================================================
  async function exportDreXlsx(dre, fluxo, metaInfo = {}) {
    if (!dre) return;
    const wb = createWorkbook();

    const regime = metaInfo.regime || dre.regime || "CAIXA";
    const regimeLabel = regime === "CAIXA" ? t("regimeCaixa") : t("regimeCompetencia");
    const periodLabel = `${String(metaInfo.mesInicio || 1).padStart(2, "0")}–${String(metaInfo.mesFim || 12).padStart(2, "0")}/2026`;
    const filterParts = [regimeLabel, periodLabel];
    if (metaInfo.contaLabel) filterParts.push(metaInfo.contaLabel);
    if (metaInfo.centroCusto) filterParts.push(metaInfo.centroCusto);
    const filterLine = `${t("xlsxGeneratedAt")}: ${formatTimestamp()}  |  ${t("xlsxFilters")}: ${filterParts.join(" • ")}`;

    // --- ABA 1: DRE GERENCIAL ---
    const wsDre = wb.addWorksheet(sanitizeSheetName(t("xlsxSheetDre")), {
      properties: { defaultRowHeight: 20 },
    });

    const dreColSpecs = [
      { label: t("dreColAccount"), kind: "text", align: "left", headerAlign: "left", minWidth: 46, maxWidth: 60 },
      { label: t("dreColQty"), kind: "int", align: "right", headerAlign: "right", minWidth: 11, maxWidth: 14 },
      { label: t("dreColValue"), kind: "currency", align: "right", headerAlign: "right", minWidth: 21, maxWidth: 26 },
      { label: t("dreColAV"), kind: "percent", align: "right", headerAlign: "right", minWidth: 19, maxWidth: 22 },
    ];

    applyBannerAndSubtitle(wsDre, 4, t("dreTitle"), filterLine);
    applyHeaderRow(wsDre, 4, dreColSpecs);

    let rIdx = 5;
    const pushDreSubtotal = (label, val, pct, isFinal = false) => {
      const row = wsDre.getRow(rIdx);
      row.height = isFinal ? 26 : 23;
      const bg = isFinal ? COLORS.navyBanner : COLORS.subtotalBg;
      const fg = isFinal ? COLORS.white : COLORS.textDark;
      const borders = isFinal
        ? thinBorder(COLORS.navyBanner)
        : {
            top: { style: "thin", color: { argb: COLORS.borderDark } },
            bottom: { style: "thin", color: { argb: COLORS.borderDark } },
            left: { style: "thin", color: { argb: COLORS.borderHeader } },
            right: { style: "thin", color: { argb: COLORS.borderHeader } },
          };

      const c1 = row.getCell(1);
      c1.value = label;
      c1.alignment = { vertical: "middle", horizontal: "left" };

      const c2 = row.getCell(2);
      c2.value = "—";
      c2.alignment = { vertical: "middle", horizontal: "center" };

      const c3 = row.getCell(3);
      c3.value = Number(val || 0);
      c3.numFmt = NUM_FMT.currency;
      c3.alignment = { vertical: "middle", horizontal: "right" };

      const c4 = row.getCell(4);
      c4.value = Number(pct || 0) / 100;
      c4.numFmt = NUM_FMT.percent;
      c4.alignment = { vertical: "middle", horizontal: "right" };

      [c1, c2, c3, c4].forEach((cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
        cell.font = { name: "Calibri", size: isFinal ? 11 : 10.5, bold: true, color: { argb: fg } };
        cell.border = borders;
      });
      rIdx++;
    };

    const renderGroupRows = (grpCode) => {
      const grp = (dre.grupos || []).find((g) => g.codigo === grpCode);
      if (!grp) return;
      const signPrefix = grp.sinal === "-" ? "(-)" : grp.sinal === "+" ? "(+)" : "(+/-)";
      const grpRow = wsDre.getRow(rIdx);
      grpRow.height = 22;
      const grpQty = (grp.linhas || []).reduce((a, l) => a + Number(l.qtd_lancamentos || 0), 0);

      const g1 = grpRow.getCell(1);
      g1.value = `${signPrefix} ${t("grp" + grpCode)}`;
      g1.alignment = { vertical: "middle", horizontal: "left" };

      const g2 = grpRow.getCell(2);
      g2.value = grpQty;
      g2.numFmt = NUM_FMT.integer;
      g2.alignment = { vertical: "middle", horizontal: "right" };

      const g3 = grpRow.getCell(3);
      g3.value = Number(grp.subtotal || 0);
      g3.numFmt = NUM_FMT.currency;
      g3.alignment = { vertical: "middle", horizontal: "right" };

      const g4 = grpRow.getCell(4);
      g4.value = Number(grp.percentual_receita_liquida || 0) / 100;
      g4.numFmt = NUM_FMT.percent;
      g4.alignment = { vertical: "middle", horizontal: "right" };

      [g1, g2, g3, g4].forEach((cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.groupBg } };
        cell.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: COLORS.textDark } };
        cell.border = thinBorder(COLORS.borderHeader);
      });
      rIdx++;

      (grp.linhas || []).forEach((l, idx) => {
        const lRow = wsDre.getRow(rIdx);
        lRow.height = 20;
        const zBg = idx % 2 === 0 ? COLORS.zebraOdd : COLORS.zebraEven;

        const l1 = lRow.getCell(1);
        l1.value = `${l.categoria_codigo} — ${l.categoria_nome}`;
        l1.alignment = { vertical: "middle", horizontal: "left", indent: 2 };

        const l2 = lRow.getCell(2);
        l2.value = Number(l.qtd_lancamentos || 0);
        l2.numFmt = NUM_FMT.integer;
        l2.alignment = { vertical: "middle", horizontal: "right" };

        const l3 = lRow.getCell(3);
        l3.value = Number(l.valor || 0);
        l3.numFmt = NUM_FMT.currency;
        l3.alignment = { vertical: "middle", horizontal: "right" };

        const l4 = lRow.getCell(4);
        l4.value = Number(l.percentual_receita_liquida || 0) / 100;
        l4.numFmt = NUM_FMT.percent;
        l4.alignment = { vertical: "middle", horizontal: "right" };

        [l1, l2, l3, l4].forEach((cell) => {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: zBg } };
          cell.font = { name: "Calibri", size: 10, color: { argb: COLORS.textDark } };
          cell.border = thinBorder(COLORS.borderLight);
        });
        rIdx++;
      });
    };

    renderGroupRows("RECEITA_OPERACIONAL");
    renderGroupRows("IMPOSTOS_SOBRE_RECEITA");
    pushDreSubtotal(t("dreNetRevenue"), dre.receita_liquida, 100.0);
    renderGroupRows("CUSTO_DIRETO");
    pushDreSubtotal(`${t("dreGrossProfit")} (${dre.margem_bruta_pct}%)`, dre.lucro_bruto, dre.margem_bruta_pct);
    renderGroupRows("DESPESA_OPERACIONAL");
    pushDreSubtotal(`${t("dreEbitda")} (${dre.margem_ebitda_pct}%)`, dre.ebitda, dre.margem_ebitda_pct);
    renderGroupRows("RESULTADO_FINANCEIRO");
    pushDreSubtotal(`${t("dreNetIncome")} (${dre.margem_liquida_pct}%)`, dre.lucro_liquido, dre.margem_liquida_pct, true);

    configureSheetViewAndPrint(wsDre, 4, 4, false);
    autoFitColumns(wsDre, dreColSpecs, 4, rIdx - 1);

    // --- ABA 2: FLUXO DE CAIXA MENSAL (quando disponível) ---
    const fluxoItens = (fluxo && fluxo.itens) || [];
    if (fluxoItens.length > 0) {
      const wsFlow = wb.addWorksheet(sanitizeSheetName(t("xlsxSheetCashFlow")), {
        properties: { defaultRowHeight: 20 },
      });
      const flowColSpecs = [
        { label: t("xlsxColMonth"), kind: "text", align: "center", headerAlign: "center", minWidth: 16, maxWidth: 20 },
        { label: t("lblSettledInflows"), kind: "currency", align: "right", headerAlign: "right", minWidth: 20, maxWidth: 24 },
        { label: t("lblSettledOutflows"), kind: "currency", align: "right", headerAlign: "right", minWidth: 20, maxWidth: 24 },
        { label: t("xlsxColMonthlyResult"), kind: "currency", align: "right", headerAlign: "right", minWidth: 20, maxWidth: 24 },
        { label: t("lblRealizedBal"), kind: "currency", align: "right", headerAlign: "right", minWidth: 22, maxWidth: 26 },
        { label: t("lblProjectedBalSeries"), kind: "currency", align: "right", headerAlign: "right", minWidth: 22, maxWidth: 26 },
      ];

      applyBannerAndSubtitle(wsFlow, 6, t("chartFlowTitle"), filterLine);
      applyHeaderRow(wsFlow, 4, flowColSpecs);

      const firstF = 5;
      let fIdx = firstF;
      fluxoItens.forEach((item, idx) => {
        const row = wsFlow.getRow(fIdx);
        row.height = 20;
        const zBg = idx % 2 === 0 ? COLORS.zebraOdd : COLORS.zebraEven;
        const isoMonth = `2026-${String(item.mes_num).padStart(2, "0")}-01`;
        const rec = Number(item.receitas_pagas || 0);
        const desp = Number(item.despesas_pagas || 0);
        const res = +(rec - desp).toFixed(2);

        const c1 = row.getCell(1);
        c1.value = formatCompetence(isoMonth);
        c1.alignment = { vertical: "middle", horizontal: "center" };
        c1.font = { name: "Calibri", size: 10, bold: true, color: { argb: COLORS.textDark } };

        const c2 = row.getCell(2);
        c2.value = rec;
        c2.numFmt = NUM_FMT.currency;
        c2.alignment = { vertical: "middle", horizontal: "right" };
        c2.font = { name: "Calibri", size: 10, color: { argb: COLORS.greenText } };

        const c3 = row.getCell(3);
        c3.value = desp;
        c3.numFmt = NUM_FMT.currency;
        c3.alignment = { vertical: "middle", horizontal: "right" };
        c3.font = { name: "Calibri", size: 10, color: { argb: COLORS.redText } };

        const c4 = row.getCell(4);
        c4.value = { formula: `B${fIdx}-C${fIdx}`, result: res };
        c4.numFmt = NUM_FMT.currency;
        c4.alignment = { vertical: "middle", horizontal: "right" };
        c4.font = { name: "Calibri", size: 10, bold: true, color: { argb: res >= 0 ? COLORS.greenText : COLORS.redText } };

        const c5 = row.getCell(5);
        c5.value = Number(item.saldo_acumulado_realizado || 0);
        c5.numFmt = NUM_FMT.currency;
        c5.alignment = { vertical: "middle", horizontal: "right" };
        c5.font = { name: "Calibri", size: 10, color: { argb: COLORS.textDark } };

        const c6 = row.getCell(6);
        c6.value = Number(item.saldo_acumulado_projetado || 0);
        c6.numFmt = NUM_FMT.currency;
        c6.alignment = { vertical: "middle", horizontal: "right" };
        c6.font = { name: "Calibri", size: 10, color: { argb: COLORS.blueAccent } };

        [c1, c2, c3, c4, c5, c6].forEach((cell) => {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: zBg } };
          cell.border = thinBorder(COLORS.borderLight);
        });
        fIdx++;
      });

      const lastF = fIdx - 1;
      const totRec = fluxoItens.reduce((a, i) => a + Number(i.receitas_pagas || 0), 0);
      const totDesp = fluxoItens.reduce((a, i) => a + Number(i.despesas_pagas || 0), 0);
      const totRes = totRec - totDesp;
      const lastItem = fluxoItens[fluxoItens.length - 1];

      const totRow = wsFlow.getRow(fIdx);
      totRow.height = 24;
      const t1 = totRow.getCell(1);
      t1.value = t("xlsxTotalRow");
      t1.alignment = { vertical: "middle", horizontal: "center" };

      const t2 = totRow.getCell(2);
      t2.value = { formula: `SUM(B${firstF}:B${lastF})`, result: +totRec.toFixed(2) };
      t2.numFmt = NUM_FMT.currency;
      t2.alignment = { vertical: "middle", horizontal: "right" };

      const t3 = totRow.getCell(3);
      t3.value = { formula: `SUM(C${firstF}:C${lastF})`, result: +totDesp.toFixed(2) };
      t3.numFmt = NUM_FMT.currency;
      t3.alignment = { vertical: "middle", horizontal: "right" };

      const t4 = totRow.getCell(4);
      t4.value = { formula: `SUM(D${firstF}:D${lastF})`, result: +totRes.toFixed(2) };
      t4.numFmt = NUM_FMT.currency;
      t4.alignment = { vertical: "middle", horizontal: "right" };

      const t5 = totRow.getCell(5);
      t5.value = { formula: `E${lastF}`, result: Number(lastItem.saldo_acumulado_realizado || 0) };
      t5.numFmt = NUM_FMT.currency;
      t5.alignment = { vertical: "middle", horizontal: "right" };

      const t6 = totRow.getCell(6);
      t6.value = { formula: `F${lastF}`, result: Number(lastItem.saldo_acumulado_projetado || 0) };
      t6.numFmt = NUM_FMT.currency;
      t6.alignment = { vertical: "middle", horizontal: "right" };

      [t1, t2, t3, t4, t5, t6].forEach((cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.subtitleBg } };
        cell.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: COLORS.textDark } };
        cell.border = {
          top: { style: "medium", color: { argb: COLORS.borderDark } },
          bottom: { style: "medium", color: { argb: COLORS.borderDark } },
          left: { style: "thin", color: { argb: COLORS.borderHeader } },
          right: { style: "thin", color: { argb: COLORS.borderHeader } },
        };
      });

      configureSheetViewAndPrint(wsFlow, 6, 4, true);
      autoFitColumns(wsFlow, flowColSpecs, 4, fIdx);
    }

    await saveWorkbook(wb, `vertice_dre_2026_${String(regime).toLowerCase()}.xlsx`);
  }

  window.VERTICE_EXCEL = {
    exportTableXlsx,
    exportDreXlsx,
  };
})();
