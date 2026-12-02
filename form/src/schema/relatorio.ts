import { z } from 'zod';
import { EIXOS_ESTRATEGICOS, ODS } from '../data/eixos';
import {
  VALORES_IMPACTO,
  GRADE_SOCIAL,
  GRADE_AMBIENTAL,
  GrupoGrade,
} from '../data/grades';

// ─── Tipos auxiliares ────────────────────────────────────────────────────────

const valorImpactoSchema = z.enum(VALORES_IMPACTO);

const itemGradeSchema = z.object({
  aspecto: z.string().min(1),
  coeficiente: z.string().min(1),
  valor: valorImpactoSchema,
});

export type ItemGrade = z.infer<typeof itemGradeSchema>;

/** Recomendação exibida na UI ("Recomendado: até 3.000 caracteres"). */
export const TEXTO_RECOMENDADO = 3000;
/**
 * Teto RÍGIDO de validação (espelha LIMITS.MAX_TEXTO_CAMPO no backend). Mantido
 * em 8.000 e não em 3.000: o sistema está em produção e a planilha pode conter
 * relatórios com 3.000–8.000 caracteres; validar em 3.000 impediria reeditá-los.
 * A orientação de 3.000 é apenas recomendação de UI.
 */
const MAX_TEXTO_LONGO = 8000;
/** Teto de parcerias (espelhado no backend, Dominio.gs). */
export const MAX_PARCERIAS = 50;

const textoObrig = (rotulo: string, max = MAX_TEXTO_LONGO) =>
  z.string().trim()
    .min(1, `${rotulo} é obrigatório`)
    .max(max, `máximo de ${max.toLocaleString('pt-BR')} caracteres`);

const textoOpc = (max = MAX_TEXTO_LONGO) =>
  z.string().trim().max(max, `máximo de ${max.toLocaleString('pt-BR')} caracteres`).optional().default('');

/**
 * Garante que a grade só tem coeficientes conhecidos e, com `exigirCompleta`,
 * uma resposta para cada coeficiente esperado. `NA` conta como resposta.
 * Os itens faltantes viram UMA mensagem com o total (o react-hook-form guarda
 * só o primeiro erro por campo); a grade destaca na tela as linhas sem resposta.
 */
function gradeValida(grupos: GrupoGrade[], exigirCompleta: boolean) {
  const esperados = new Set<string>();
  grupos.forEach((g) => g.coeficientes.forEach((c) => esperados.add(g.aspecto + '::' + c)));
  return (itens: ItemGrade[], ctx: z.RefinementCtx) => {
    const vistos = new Set<string>();
    for (const it of itens) {
      const chave = it.aspecto + '::' + it.coeficiente;
      if (!esperados.has(chave)) {
        ctx.addIssue({ code: 'custom', message: `coeficiente desconhecido: ${it.coeficiente}` });
      }
      vistos.add(chave);
    }
    if (!exigirCompleta) return;
    const faltando = [...esperados].filter((chave) => !vistos.has(chave)).length;
    if (faltando > 0) {
      ctx.addIssue({
        code: 'custom',
        message: `${faltando} item(ns) da grade sem resposta (destacados em vermelho) — marque um valor ou "Não se aplica"`,
      });
    }
  };
}

// ─── Planilha complementar: Parcerias + impactos econômicos detalhados ───────

// Número opcional não-negativo (campo vazio → undefined).
const numOpc = z.preprocess(
  (v) => (v === '' || v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v)) ? undefined : Number(v)),
  z.number().nonnegative('use um número ≥ 0').optional()
);
const pctOpc = z.preprocess(
  (v) => (v === '' || v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v)) ? undefined : Number(v)),
  z.number().min(0).max(100, 'use 0 a 100').optional()
);

const parceriaSchema = z.object({
  instituicao: z.string().trim().min(1, 'informe a instituição').max(300, 'máximo de 300 caracteres'),
  funcao: z.string().trim().max(300, 'máximo de 300 caracteres').optional().default(''),
  valor_investido: numOpc,
  participacao_pct: pctOpc,
});
export type Parceria = z.infer<typeof parceriaSchema>;

// Um bloco = uma aba de cálculo. Todos os campos opcionais (preencha o que se aplica).
const blocoEconSchema = z.object({
  ano: z.string().trim().max(20).optional().default('2025'),
  anterior: numOpc,
  atual: numOpc,
  preco: numOpc,
  custo: numOpc,
  participacao_idr: pctOpc,
  area: numOpc,
  outros_estados_ha: numOpc,
  outros_paises_ha: numOpc,
});
export type BlocoEconValores = z.infer<typeof blocoEconSchema>;

const econDetalheSchema = z.object({
  produtividade: blocoEconSchema,
  reducao_custos: blocoEconSchema,
  expansao: blocoEconSchema,
  agregacao: blocoEconSchema,
});

// ─── Schema principal ────────────────────────────────────────────────────────

/**
 * Monta o schema do relatório. `completo` = envio final (todos os obrigatórios,
 * listas com ≥1 item, grades completas). Sem ele = RASCUNHO: só e-mail e título
 * são exigidos; o resto pode ficar em branco, mas o que foi informado passa
 * pelas mesmas regras de tamanho/formato (espelha validarRascunho no backend).
 */
function criarSchema(completo: boolean) {
  const texto = (rotulo: string, max = MAX_TEXTO_LONGO) =>
    completo ? textoObrig(rotulo, max) : textoOpc(max);
  const lista = <T extends readonly [string, ...string[]]>(opcoes: T, msg: string) =>
    completo ? z.array(z.enum(opcoes)).min(1, msg) : z.array(z.enum(opcoes)).default([]);

  return z.object({
    // Identificação (e-mail e título são obrigatórios até no rascunho)
    email: z.string().trim().email('e-mail inválido').max(254),
    responsavel: texto('Nome do responsável', 200),
    titulo: textoObrig('Título da ação ou tecnologia', 300),
    diretoria_departamento: texto('Diretoria e departamento', 300),
    programa_projeto: texto('Programa/projeto', 300),
    coordenacao_equipe: texto('Coordenação/responsável e equipe'),
    ano_tecnologia: z.string().trim().max(50).optional().default(''),

    // Descrição técnica
    eixos: lista(EIXOS_ESTRATEGICOS, 'selecione ao menos um eixo estratégico'),
    ods: lista(ODS, 'selecione ao menos um ODS'),
    resumo: texto('Resumo descritivo'),
    abrangencia_geografica: texto('Abrangência geográfica'),

    // Impactos gerais
    impactos_gerais: texto('Impactos gerais na cadeia produtiva ou área'),

    // Econômicos (3.000 é recomendação de UI; validação rígida em 8.000)
    econ_produtividade: texto('Incremento de produtividade'),
    econ_reducao_custos: texto('Redução de custos'),
    econ_expansao_area: texto('Expansão da produção em novas áreas'),
    econ_agregacao_valor: texto('Agregação de valor'),
    econ_memoria_calculo: texto('Memória de cálculo'),
    econ_fontes: texto('Fontes de dados'),

    // Planilha complementar — Parcerias e impactos econômicos detalhados (opcional;
    // preencha o que se aplica). Substitui o preenchimento manual da planilha .xlsx.
    parcerias: z.array(parceriaSchema).max(MAX_PARCERIAS, `máximo de ${MAX_PARCERIAS} parcerias`).default([]),
    econ_detalhe: econDetalheSchema,

    // Sociais (texto + grade)
    social_emprego_desc: texto('Aspecto Emprego (descrição)'),
    social_renda_desc: texto('Aspecto Renda (descrição)'),
    social_bemestar_desc: texto('Aspecto Bem-estar e Saúde (descrição)'),
    social_gestao_desc: texto('Aspecto Gestão e Administração (descrição)'),
    social_conclusao: texto('Conclusão dos impactos sociais'),
    grade_social: z.array(itemGradeSchema).default([]).superRefine(gradeValida(GRADE_SOCIAL, completo)),

    // Ambientais (texto + grade)
    amb_eficiencia_desc: texto('Aspecto Eficiência Tecnológica (descrição)'),
    amb_conservacao_desc: texto('Aspecto Conservação Ambiental (descrição)'),
    amb_recuperacao_desc: texto('Aspecto Recuperação Ambiental (descrição)'),
    amb_bemestar_animal_desc: texto('Aspecto Bem-estar e Saúde Animal (descrição)'),
    amb_qualidade_produto_desc: texto('Aspecto Qualidade do Produto (descrição)'),
    amb_conclusao: texto('Conclusão dos impactos ambientais'),
    grade_ambiental: z.array(itemGradeSchema).default([]).superRefine(gradeValida(GRADE_AMBIENTAL, completo)),

    // Publicações
    publicacoes: textoOpc(),
  });
}

/** Relatório completo (envio final). */
export const relatorioSchema = criarSchema(true);
/** Rascunho salvo no servidor: só e-mail e título obrigatórios. */
export const rascunhoSchema = criarSchema(false);

export type Relatorio = z.output<typeof relatorioSchema>;
export type RelatorioInput = z.input<typeof relatorioSchema>;

// Constrói as entradas iniciais da grade (sem valor selecionado ainda).
// O App mantém o estado e só inclui itens já respondidos no submit; a validação
// `gradeValida` exige que todos estejam respondidos no envio final.
export const valoresPadrao: Partial<RelatorioInput> = {
  ano_tecnologia: '',
  eixos: [],
  ods: [],
  grade_social: [],
  grade_ambiental: [],
  parcerias: [],
  econ_detalhe: {
    produtividade: { ano: '2025' },
    reducao_custos: { ano: '2025' },
    expansao: { ano: '2025' },
    agregacao: { ano: '2025' },
  },
  publicacoes: '',
};

/** Parceria totalmente em branco (linha adicionada e ainda não preenchida). */
type ParceriaInput = NonNullable<RelatorioInput['parcerias']>[number];
function parceriaVazia(p: Partial<ParceriaInput>): boolean {
  const vazioTxt = (v: unknown) => v === undefined || v === null || String(v).trim() === '';
  const vazioNum = (v: unknown) => v === undefined || v === null || v === '' || (typeof v === 'number' && Number.isNaN(v));
  return vazioTxt(p.instituicao) && vazioTxt(p.funcao) && vazioNum(p.valor_investido) && vazioNum(p.participacao_pct);
}

/** Remove linhas de parceria em branco (para salvar rascunho sem erro de "instituição"). */
export function semParceriasVazias(valores: RelatorioInput): RelatorioInput {
  return { ...valores, parcerias: (valores.parcerias ?? []).filter((p) => !parceriaVazia(p ?? {})) };
}
