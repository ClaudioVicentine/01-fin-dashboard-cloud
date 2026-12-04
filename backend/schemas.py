"""
Esquemas Pydantic v2 de resposta da API Vértice Financeiro.
"""

from datetime import date
from typing import List, Optional
from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str
    database_connected: bool
    schema_name: str
    total_contas: int
    total_categorias: int
    total_lancamentos: int
    api_version: str = "1.0.0"


class EmpresaInfo(BaseModel):
    nome_fantasia: str
    razao_social: str
    segmento: str
    exercicio: int
    data_referencia: date
    moeda: str = "BRL"
    aviso_dados: str


class ContaMeta(BaseModel):
    id: int
    codigo: str
    nome: str
    instituicao: str
    tipo_conta: str
    cor_hex: str


class CategoriaMeta(BaseModel):
    id: int
    codigo: str
    nome: str
    tipo: str
    grupo_dre: str
    classificacao_custo: str
    cor_hex: str


class MetaResponse(BaseModel):
    empresa: EmpresaInfo
    competencias: List[str]
    centros_custo: List[str]
    contas: List[ContaMeta]
    categorias: List[CategoriaMeta]


class ResumoKPIsResponse(BaseModel):
    regime: str = Field(description="CAIXA ou COMPETENCIA")
    mes_inicio: int
    mes_fim: int
    receita_bruta: float
    receita_financeira: float
    receita_total: float
    impostos: float
    receita_liquida: float
    custos_diretos: float
    despesas_operacionais: float
    despesas_financeiras: float
    despesa_total: float
    resultado_liquido: float
    margem_liquida_pct: float
    carga_tributaria_pct: float
    saldo_bancario_atual: float
    saldo_bancario_projetado: float
    a_receber_aberto: float
    a_pagar_aberto: float
    atrasado_receber: float
    atrasado_pagar: float
    qtd_atrasados: int
    qtd_lancamentos: int


class FluxoMensalItem(BaseModel):
    competencia: date
    ano_mes: str
    mes_num: int
    mes_label: str
    receitas_pagas: float
    despesas_pagas: float
    impostos_pagos: float
    resultado_realizado: float
    saldo_acumulado_realizado: float
    receitas_previstas: float
    despesas_previstas: float
    resultado_projetado: float
    saldo_acumulado_projetado: float


class FluxoMensalResponse(BaseModel):
    saldo_inicial_base: float
    itens: List[FluxoMensalItem]


class DRELinha(BaseModel):
    categoria_id: int
    categoria_codigo: str
    categoria_nome: str
    classificacao_custo: str
    cor_hex: str
    valor: float
    percentual_receita_liquida: float
    qtd_lancamentos: int


class DREGrupo(BaseModel):
    codigo: str
    titulo: str
    sinal: str
    subtotal: float
    percentual_receita_liquida: float
    linhas: List[DRELinha]


class DREResponse(BaseModel):
    regime: str
    mes_inicio: int
    mes_fim: int
    receita_bruta: float
    impostos_sobre_receita: float
    receita_liquida: float
    custos_diretos: float
    lucro_bruto: float
    despesas_operacionais: float
    ebitda: float
    receitas_financeiras: float
    despesas_financeiras: float
    resultado_financeiro: float
    lucro_liquido: float
    margem_bruta_pct: float
    margem_ebitda_pct: float
    margem_liquida_pct: float
    grupos: List[DREGrupo]


class CategoriaRankingItem(BaseModel):
    categoria_id: int
    codigo: str
    nome: str
    tipo: str
    grupo_dre: str
    classificacao_custo: str
    cor_hex: str
    valor_total: float
    percentual: float
    qtd_lancamentos: int


class CentroCustoItem(BaseModel):
    centro_custo: str
    receitas: float
    despesas: float
    resultado: float
    qtd_lancamentos: int


class CategoriasDashboardResponse(BaseModel):
    regime: str
    mes_inicio: int
    mes_fim: int
    categorias: List[CategoriaRankingItem]
    centros_custo: List[CentroCustoItem]


class ContaBancariaItem(BaseModel):
    id: int
    codigo: str
    nome: str
    instituicao: str
    tipo_conta: str
    agencia: Optional[str]
    numero_conta: Optional[str]
    moeda: str
    cor_hex: str
    saldo_inicial: float
    total_entradas_pagas: float
    total_saidas_pagas: float
    saldo_atual: float
    entradas_previstas: float
    saidas_previstas: float
    saldo_projetado: float


class ContasResponse(BaseModel):
    total_saldo_inicial: float
    total_saldo_atual: float
    total_saldo_projetado: float
    contas: List[ContaBancariaItem]


class LancamentoItem(BaseModel):
    id: int
    conta_id: int
    conta_codigo: str
    conta_nome: str
    categoria_id: int
    categoria_codigo: str
    categoria_nome: str
    grupo_dre: str
    tipo: str
    descricao: str
    contraparte: str
    centro_custo: str
    competencia: date
    data_vencimento: date
    data_pagamento: Optional[date]
    valor: float
    status: str
    forma_pagamento: str
    documento_ref: Optional[str]


class LancamentosPaginadosResponse(BaseModel):
    total: int
    limit: int
    offset: int
    soma_receitas_filtradas: float
    soma_despesas_filtradas: float
    itens: List[LancamentoItem]
